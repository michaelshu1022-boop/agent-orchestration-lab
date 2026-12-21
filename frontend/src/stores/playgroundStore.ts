import { reactive, watch } from 'vue'
import type {
  AchievementItem,
  AgentExecutionEvent,
  AgentLiveNodeState,
  AgentMessageRecord,
  AgentTeam,
  ArenaApprovalRequest,
  ArenaRunRecord,
  ArenaRunStatus,
  ChallengeItem,
  CustomAgentProfile,
  LabStore,
  PlaygroundCollections,
  PlaygroundStore,
  SavedBestStrategy,
  StrategyExperimentRecord,
  StrategyType,
  TeamCollaborationMode,
  ThemeMode,
} from '@/contracts'
import {
  DEFAULT_ACHIEVEMENTS,
  DEFAULT_CHALLENGES,
  DISCOVERY_ITEMS,
  OFFICIAL_AGENTS,
  OFFICIAL_TEAMS,
  PlaygroundMockEngine,
  deepClone,
  runStrategyBatch,
} from '@/engine'

const STORAGE_KEY_THEME = 'aol-v1-theme'
const STORAGE_KEY_PLAYGROUND = 'aol-v1-playground'

interface PersistedPlaygroundData {
  customAgents?: CustomAgentProfile[]
  agentUsageMap?: Record<string, number>
  customTeams?: AgentTeam[]
  recentRuns?: ArenaRunRecord[]
  strategyHistory?: StrategyExperimentRecord[]
  savedBestStrategies?: SavedBestStrategy[]
  completedChallenges?: Record<string, number>
  achievementsState?: Record<
    string,
    { unlocked: boolean; unlocked_at?: number; progress_current: number }
  >
  collections?: PlaygroundCollections
}

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light'
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY_THEME)
    return stored === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

function applyThemeToDom(theme: ThemeMode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY_THEME, theme)
    } catch {
      // Ignore storage quota errors
    }
  }
}

function loadSavedPlayground(): PersistedPlaygroundData | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_PLAYGROUND)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    return parsed as PersistedPlaygroundData
  } catch {
    return null
  }
}

function savePlayground(data: PersistedPlaygroundData): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY_PLAYGROUND, JSON.stringify(data))
  } catch {
    // Ignore storage quota errors
  }
}

function buildInitialNodeStates(
  members: CustomAgentProfile[],
  mode: TeamCollaborationMode,
  leaderId: string
): Record<string, AgentLiveNodeState> {
  const states: Record<string, AgentLiveNodeState> = {}
  members.forEach((m, idx) => {
    const upstream: string[] = []
    const downstream: string[] = []
    if (mode === 'hierarchical') {
      if (m.id === leaderId) {
        members.forEach((other) => {
          if (other.id !== leaderId) downstream.push(other.id)
        })
      } else {
        upstream.push(leaderId)
      }
    } else if (mode === 'competitive' || mode === 'debate') {
      if (m.id === leaderId) {
        members.forEach((other) => {
          if (other.id !== leaderId) upstream.push(other.id)
        })
      } else {
        downstream.push(leaderId)
      }
    } else {
      if (idx > 0) upstream.push(members[idx - 1]!.id)
      if (idx < members.length - 1) downstream.push(members[idx + 1]!.id)
    }

    states[m.id] = {
      agent_id: m.id,
      status: 'idle',
      current_task: '待命中',
      input: '',
      output: '',
      tool_calls: [],
      tokens: 0,
      latency_ms: 0,
      upstream_ids: upstream,
      downstream_ids: downstream,
    }
  })
  return states
}

export function createPlaygroundStore(labStore: LabStore): PlaygroundStore {
  const saved = loadSavedPlayground()
  const initialTheme = readInitialTheme()
  applyThemeToDom(initialTheme)

  // Merge official + saved custom agents
  const officialAgents = deepClone(OFFICIAL_AGENTS)
  const usageMap = saved?.agentUsageMap ?? {}
  for (const ag of officialAgents) {
    if (usageMap[ag.id]) ag.last_used_at = usageMap[ag.id]
  }
  const savedCustomAgents = Array.isArray(saved?.customAgents)
    ? deepClone(saved.customAgents)
    : []
  const initialAgents: CustomAgentProfile[] = [...officialAgents, ...savedCustomAgents]

  // Merge official + saved custom teams
  const officialTeams = deepClone(OFFICIAL_TEAMS)
  const savedCustomTeams = Array.isArray(saved?.customTeams)
    ? deepClone(saved.customTeams)
    : []
  const initialTeams: AgentTeam[] = [...officialTeams, ...savedCustomTeams]
  const defaultTeam = initialTeams[0]!

  // Restore challenges & achievements
  const initialChallenges: ChallengeItem[] = deepClone(DEFAULT_CHALLENGES).map((ch) => {
    const completedAt = saved?.completedChallenges?.[ch.id]
    if (completedAt) {
      return { ...ch, completed: true, completed_at: completedAt }
    }
    return ch
  })

  const initialAchievements: AchievementItem[] = deepClone(DEFAULT_ACHIEVEMENTS).map((ach) => {
    const st = saved?.achievementsState?.[ach.id]
    if (st) {
      return {
        ...ach,
        unlocked: Boolean(st.unlocked),
        unlocked_at: st.unlocked_at,
        progress_current: Math.min(ach.progress_target, st.progress_current ?? 0),
      }
    }
    return ach
  })

  const initialCollections: PlaygroundCollections = saved?.collections
    ? {
        agent_ids: [...(saved.collections.agent_ids ?? [])],
        team_ids: [...(saved.collections.team_ids ?? [])],
        workflow_ids: [...(saved.collections.workflow_ids ?? [])],
        strategy_ids: [...(saved.collections.strategy_ids ?? [])],
        experiment_ids: [...(saved.collections.experiment_ids ?? [])],
      }
    : {
        agent_ids: ['agent-researcher', 'agent-strategist'],
        team_ids: ['team-product-lab'],
        workflow_ids: [],
        strategy_ids: [],
        experiment_ids: [],
      }

  const engine = new PlaygroundMockEngine()
  let activeArenaStartedAt = 0

  function persistAll(): void {
    const customAgents = store.agents.filter((a) => !a.is_official)
    const agentUsageMap: Record<string, number> = {}
    for (const a of store.agents) {
      if (a.last_used_at) agentUsageMap[a.id] = a.last_used_at
    }
    const customTeams = store.teams.filter((t) => !t.is_official)

    const completedChallenges: Record<string, number> = {}
    for (const ch of store.challenges) {
      if (ch.completed) completedChallenges[ch.id] = ch.completed_at ?? Date.now()
    }

    const achievementsState: PersistedPlaygroundData['achievementsState'] = {}
    for (const ach of store.achievements) {
      achievementsState[ach.id] = {
        unlocked: ach.unlocked,
        unlocked_at: ach.unlocked_at,
        progress_current: ach.progress_current,
      }
    }

    savePlayground({
      customAgents: deepClone(customAgents),
      agentUsageMap,
      customTeams: deepClone(customTeams),
      recentRuns: deepClone(store.recentRuns.slice(0, 20)),
      strategyHistory: deepClone(store.strategyHistory.slice(0, 12)),
      savedBestStrategies: deepClone(store.savedBestStrategies.slice(0, 20)),
      completedChallenges,
      achievementsState,
      collections: deepClone(store.collections),
    })
  }

  function completeChallenge(challengeId: string): void {
    const ch = store.challenges.find((c) => c.id === challengeId)
    if (ch && !ch.completed) {
      ch.completed = true
      ch.completed_at = Date.now()
      persistAll()
    }
  }

  function advanceAchievement(achievementId: string, delta = 1): void {
    const ach = store.achievements.find((a) => a.id === achievementId)
    if (!ach) return
    ach.progress_current = Math.min(ach.progress_target, ach.progress_current + delta)
    if (!ach.unlocked && ach.progress_current >= ach.progress_target) {
      ach.unlocked = true
      ach.unlocked_at = Date.now()
    }
    persistAll()
  }

  function getActiveTeam(): AgentTeam {
    return store.teams.find((t) => t.id === store.activeTeamId) ?? store.teams[0]!
  }

  function getTeamMembers(team: AgentTeam): CustomAgentProfile[] {
    const resolved = team.member_ids
      .map((id) => store.agents.find((a) => a.id === id))
      .filter((a): a is CustomAgentProfile => Boolean(a))
    return resolved.length > 0 ? resolved : store.agents.slice(0, 3)
  }

  function handleArenaEvent(event: AgentExecutionEvent): void {
    store.arenaEvents.push(event)
    const p = (event.payload ?? {}) as Record<string, unknown>

    const ensureNode = (agentId: string): AgentLiveNodeState => {
      let node = store.arenaNodeStates[agentId]
      if (!node) {
        node = {
          agent_id: agentId,
          status: 'idle',
          current_task: '',
          input: '',
          output: '',
          tool_calls: [],
          tokens: 0,
          latency_ms: 0,
          upstream_ids: [],
          downstream_ids: [],
        }
        store.arenaNodeStates[agentId] = node
      }
      return node
    }

    switch (event.type) {
      case 'execution.started': {
        store.arenaStatus = 'running'
        store.arenaRunId = event.run_id
        store.arenaOutcome = ''
        store.arenaApproval = null
        activeArenaStartedAt = Date.now()
        break
      }

      case 'agent.waiting': {
        if (event.agent_id) {
          const node = ensureNode(event.agent_id)
          node.status = 'waiting'
          node.current_task =
            typeof p.reason === 'string' ? p.reason : '等待上游 Agent 移交'
        }
        break
      }

      case 'agent.started': {
        if (event.agent_id) {
          const node = ensureNode(event.agent_id)
          node.status = 'thinking'
          node.current_task = typeof p.task === 'string' ? p.task : '分析任务中'
          if (typeof p.input === 'string') node.input = p.input
          node.error = undefined
          const ag = store.agents.find((a) => a.id === event.agent_id)
          if (ag) ag.last_used_at = Date.now()
        }
        break
      }

      case 'agent.thinking': {
        if (event.agent_id) {
          const node = ensureNode(event.agent_id)
          node.status = 'thinking'
          if (typeof p.task === 'string') node.current_task = p.task
        }
        break
      }

      case 'agent.tool.started': {
        if (event.agent_id) {
          const node = ensureNode(event.agent_id)
          node.status = 'working'
          const toolId =
            typeof p.tool_id === 'string' ? p.tool_id : `tool_${event.seq}`
          node.tool_calls.push({
            id: toolId,
            name: typeof p.tool_name === 'string' ? p.tool_name : 'tool',
            status: 'running',
            duration_ms: 0,
            output: '执行中...',
          })
        }
        break
      }

      case 'agent.tool.completed': {
        if (event.agent_id) {
          const node = ensureNode(event.agent_id)
          const lastTool = node.tool_calls[node.tool_calls.length - 1]
          if (lastTool) {
            lastTool.status = 'completed'
            lastTool.duration_ms =
              typeof p.duration_ms === 'number' ? p.duration_ms : 220
            lastTool.output = typeof p.output === 'string' ? p.output : '完成'
          }
        }
        break
      }

      case 'agent.message': {
        if (event.agent_id && event.target_agent_id) {
          const sender = ensureNode(event.agent_id)
          sender.status = 'communicating'
          const kind =
            p.kind === 'debate' ||
            p.kind === 'critique' ||
            p.kind === 'verdict' ||
            p.kind === 'coordination'
              ? p.kind
              : 'handoff'
          const msg: AgentMessageRecord = {
            id: `msg_${event.run_id}_${event.seq}`,
            seq: event.seq,
            ts: event.ts,
            from_agent_id: event.agent_id,
            to_agent_id: event.target_agent_id,
            kind,
            summary: typeof p.summary === 'string' ? p.summary : '移交上下文',
            content: typeof p.content === 'string' ? p.content : '',
          }
          store.arenaMessages.push(msg)
        }
        break
      }

      case 'agent.completed': {
        if (event.agent_id) {
          const node = ensureNode(event.agent_id)
          node.status = 'completed'
          if (typeof p.output === 'string') node.output = p.output
          if (typeof p.tokens === 'number') node.tokens += p.tokens
          if (typeof p.latency_ms === 'number') node.latency_ms += p.latency_ms
        }
        break
      }

      case 'agent.failed': {
        if (event.agent_id) {
          const node = ensureNode(event.agent_id)
          node.status = 'failed'
          node.error = typeof p.error === 'string' ? p.error : 'Agent 执行异常'
        }
        break
      }

      case 'approval.required': {
        const apr = p.approval as ArenaApprovalRequest | undefined
        if (apr) {
          store.arenaApproval = deepClone(apr)
        }
        store.arenaStatus = 'awaiting_approval'
        break
      }

      case 'approval.completed': {
        store.arenaApproval = null
        if (store.arenaStatus === 'awaiting_approval') {
          store.arenaStatus = 'running'
        }
        break
      }

      case 'execution.completed': {
        store.arenaStatus = 'completed'
        store.arenaApproval = null
        const outcome =
          typeof p.final_outcome === 'string' ? p.final_outcome : '协作任务已完成。'
        store.arenaOutcome = outcome

        const team = getActiveTeam()
        const members = getTeamMembers(team)
        const totalTokens = typeof p.total_tokens === 'number' ? p.total_tokens : 0
        const record: ArenaRunRecord = {
          run_id: event.run_id,
          goal: store.arenaGoal,
          team_id: team.id,
          team_name: team.name,
          mode: store.arenaMode,
          source: 'mock-browser',
          status: 'completed',
          started_at: activeArenaStartedAt || Date.now(),
          completed_at: Date.now(),
          duration_ms: typeof p.duration_ms === 'number' ? p.duration_ms : 1200,
          total_tokens: totalTokens,
          estimated_cost_usd:
            typeof p.estimated_cost_usd === 'number' ? p.estimated_cost_usd : 0,
          quality_score: typeof p.quality_score === 'number' ? p.quality_score : 92,
          agent_calls: typeof p.agent_calls === 'number' ? p.agent_calls : members.length,
          error_count: typeof p.error_count === 'number' ? p.error_count : 0,
          final_outcome: outcome,
          message_count:
            typeof p.message_count === 'number'
              ? p.message_count
              : store.arenaMessages.length,
        }
        store.recentRuns.unshift(record)
        if (store.recentRuns.length > 20) store.recentRuns.pop()

        // Evaluate real Challenges & Achievements!
        advanceAchievement('ach-experimenter', 1)
        if (members.length >= 3) {
          completeChallenge('ch-market-3agents')
        }
        if (store.arenaMode === 'debate') {
          completeChallenge('ch-debate-2agents')
          advanceAchievement('ach-debate-master', 1)
        }
        if (store.arenaTokenBudget <= 3500 && totalTokens <= store.arenaTokenBudget) {
          completeChallenge('ch-token-budget')
        }
        if (
          !team.is_official &&
          members.some((m) => m.role === 'critic' || m.role === 'judge')
        ) {
          completeChallenge('ch-self-check-team')
        }
        persistAll()
        break
      }

      case 'execution.failed': {
        const terminated = Boolean(p.terminated)
        store.arenaStatus = terminated ? 'terminated' : 'failed'
        store.arenaApproval = null
        store.arenaOutcome =
          typeof p.reason === 'string' ? p.reason : '协作运行异常中止。'

        const team = getActiveTeam()
        const record: ArenaRunRecord = {
          run_id: event.run_id,
          goal: store.arenaGoal,
          team_id: team.id,
          team_name: team.name,
          mode: store.arenaMode,
          source: 'mock-browser',
          status: terminated ? 'terminated' : 'failed',
          started_at: activeArenaStartedAt || Date.now(),
          completed_at: Date.now(),
          duration_ms: typeof p.duration_ms === 'number' ? p.duration_ms : 600,
          total_tokens: typeof p.total_tokens === 'number' ? p.total_tokens : 0,
          estimated_cost_usd:
            typeof p.estimated_cost_usd === 'number' ? p.estimated_cost_usd : 0,
          quality_score: 0,
          agent_calls: typeof p.agent_calls === 'number' ? p.agent_calls : 0,
          error_count: typeof p.error_count === 'number' ? p.error_count : 1,
          final_outcome: store.arenaOutcome,
          message_count:
            typeof p.message_count === 'number'
              ? p.message_count
              : store.arenaMessages.length,
        }
        store.recentRuns.unshift(record)
        if (store.recentRuns.length > 20) store.recentRuns.pop()
        persistAll()
        break
      }

      default:
        break
    }
  }

  engine.onEvent(handleArenaEvent)

  const initialMembers = defaultTeam.member_ids
    .map((id) => initialAgents.find((a) => a.id === id))
    .filter((a): a is CustomAgentProfile => Boolean(a))

  const store: PlaygroundStore = reactive({
    // Theme, Command Palette & Navigation Chrome
    theme: initialTheme,
    commandPaletteOpen: false,
    sidebarCollapsed: false,

    setTheme(t: ThemeMode) {
      store.theme = t
      applyThemeToDom(t)
    },

    toggleTheme() {
      store.setTheme(store.theme === 'light' ? 'dark' : 'light')
    },

    setCommandPaletteOpen(v: boolean) {
      store.commandPaletteOpen = v
    },

    setSidebarCollapsed(v: boolean) {
      store.sidebarCollapsed = v
    },

    // Agents & Workshop
    agents: initialAgents,

    createAgent(draft) {
      const created: CustomAgentProfile = {
        ...deepClone(draft),
        id: `agent_custom_${Date.now().toString(36)}`,
        is_official: false,
        created_at: Math.floor(Date.now() / 1000),
      }
      store.agents.push(created)
      if (!store.collections.agent_ids.includes(created.id)) {
        store.collections.agent_ids.push(created.id)
      }
      completeChallenge('ch-custom-agent')
      advanceAchievement('ach-first-agent', 1)
      persistAll()
      return created
    },

    updateAgentProfile(id, patch) {
      const target = store.agents.find((a) => a.id === id)
      if (!target) return
      Object.assign(target, deepClone(patch))
      persistAll()
    },

    deleteAgentProfile(id) {
      const target = store.agents.find((a) => a.id === id)
      if (!target || target.is_official) return
      store.agents = store.agents.filter((a) => a.id !== id)
      store.collections.agent_ids = store.collections.agent_ids.filter((x) => x !== id)
      for (const team of store.teams) {
        team.member_ids = team.member_ids.filter((mid) => mid !== id)
      }
      persistAll()
    },

    toggleFavoriteAgent(id) {
      store.toggleCollection('agent_ids', id)
    },

    // Teams & Agent Arena
    teams: initialTeams,
    activeTeamId: defaultTeam.id,
    arenaGoal: defaultTeam.default_goal,
    arenaMode: defaultTeam.mode,
    arenaSpeed: 2,
    arenaRequireApproval: false,
    arenaTokenBudget: 6000,
    arenaStatus: 'idle' as ArenaRunStatus,
    arenaRunId: null as string | null,
    arenaEvents: [] as AgentExecutionEvent[],
    arenaMessages: [] as AgentMessageRecord[],
    arenaNodeStates: buildInitialNodeStates(
      initialMembers,
      defaultTeam.mode,
      defaultTeam.leader_id
    ),
    selectedArenaAgentId: initialMembers[0]?.id ?? null,
    arenaApproval: null as ArenaApprovalRequest | null,
    arenaOutcome: '',

    selectTeam(teamId) {
      const found = store.teams.find((t) => t.id === teamId)
      if (!found) return
      engine.reset()
      store.activeTeamId = found.id
      store.arenaMode = found.mode
      store.arenaGoal = found.default_goal
      store.arenaStatus = 'idle'
      store.arenaRunId = null
      store.arenaEvents = []
      store.arenaMessages = []
      store.arenaApproval = null
      store.arenaOutcome = ''
      const members = getTeamMembers(found)
      store.arenaNodeStates = buildInitialNodeStates(members, found.mode, found.leader_id)
      store.selectedArenaAgentId = members[0]?.id ?? null
    },

    createTeam(draft) {
      const created: AgentTeam = {
        ...deepClone(draft),
        id: `team_custom_${Date.now().toString(36)}`,
        is_official: false,
        created_at: Math.floor(Date.now() / 1000),
      }
      store.teams.push(created)
      if (!store.collections.team_ids.includes(created.id)) {
        store.collections.team_ids.push(created.id)
      }
      advanceAchievement('ach-team-builder', 1)
      store.selectTeam(created.id)
      persistAll()
      return created
    },

    updateTeam(teamId, patch) {
      const target = store.teams.find((t) => t.id === teamId)
      if (!target) return
      Object.assign(target, deepClone(patch))
      if (store.activeTeamId === teamId && store.arenaStatus === 'idle') {
        const members = getTeamMembers(target)
        store.arenaNodeStates = buildInitialNodeStates(
          members,
          store.arenaMode,
          target.leader_id
        )
      }
      persistAll()
    },

    setArenaGoal(goal) {
      store.arenaGoal = goal
    },

    setArenaMode(mode) {
      store.arenaMode = mode
      if (store.arenaStatus === 'idle') {
        const team = getActiveTeam()
        const members = getTeamMembers(team)
        store.arenaNodeStates = buildInitialNodeStates(members, mode, team.leader_id)
      }
    },

    setArenaSpeed(speed) {
      store.arenaSpeed = Math.max(0.5, Math.min(8, speed))
    },

    setArenaRequireApproval(v) {
      store.arenaRequireApproval = Boolean(v)
    },

    setArenaTokenBudget(budget) {
      store.arenaTokenBudget = Math.max(1000, Math.min(50000, Math.round(budget)))
    },

    selectArenaAgent(agentId) {
      store.selectedArenaAgentId = agentId
    },

    startArenaRun() {
      const goal = store.arenaGoal.trim()
      if (!goal) return
      const team = getActiveTeam()
      const members = getTeamMembers(team)

      store.arenaEvents = []
      store.arenaMessages = []
      store.arenaApproval = null
      store.arenaOutcome = ''
      store.arenaStatus = 'running'
      store.arenaNodeStates = buildInitialNodeStates(
        members,
        store.arenaMode,
        team.leader_id
      )
      store.selectedArenaAgentId = members[0]?.id ?? null

      engine.startArena({
        goal,
        team: deepClone(team),
        members: deepClone(members),
        mode: store.arenaMode,
        speed: store.arenaSpeed,
        requireApproval: store.arenaRequireApproval,
        tokenBudget: store.arenaTokenBudget,
      })
    },

    pauseArenaRun() {
      if (store.arenaStatus !== 'running') return
      engine.pause()
      store.arenaStatus = 'paused'
    },

    resumeArenaRun() {
      if (store.arenaStatus !== 'paused') return
      store.arenaStatus = 'running'
      engine.resume()
    },

    terminateArenaRun() {
      if (
        store.arenaStatus === 'idle' ||
        store.arenaStatus === 'completed' ||
        store.arenaStatus === 'terminated'
      ) {
        return
      }
      engine.terminate()
    },

    approveArenaStep(comment) {
      if (store.arenaStatus !== 'awaiting_approval') return
      engine.approve(comment)
    },

    rejectArenaStep(comment) {
      if (store.arenaStatus !== 'awaiting_approval') return
      engine.reject(comment)
    },

    resetArenaRun() {
      engine.reset()
      const team = getActiveTeam()
      const members = getTeamMembers(team)
      store.arenaStatus = 'idle'
      store.arenaRunId = null
      store.arenaEvents = []
      store.arenaMessages = []
      store.arenaApproval = null
      store.arenaOutcome = ''
      store.arenaNodeStates = buildInitialNodeStates(
        members,
        store.arenaMode,
        team.leader_id
      )
    },

    // Strategy Lab & What-if Simulation
    strategyGoal: '制定企业级 AI 客服系统 90 天落地路线图，兼顾响应延迟、幻觉控制与运维成本',
    strategyTeamId: defaultTeam.id,
    selectedStrategies: ['sequential', 'parallel', 'hierarchical', 'debate'] as StrategyType[],
    whatIfTokenBudget: 9000,
    whatIfModelOverride: 'default',
    whatIfTemperature: 0.35,
    strategyRunning: false,
    currentComparison:
      Array.isArray(saved?.strategyHistory) && saved.strategyHistory.length > 0
        ? deepClone(saved.strategyHistory[0]!)
        : null,
    strategyHistory: Array.isArray(saved?.strategyHistory)
      ? deepClone(saved.strategyHistory)
      : [],
    savedBestStrategies: Array.isArray(saved?.savedBestStrategies)
      ? deepClone(saved.savedBestStrategies)
      : [],

    setStrategyGoal(goal) {
      store.strategyGoal = goal
    },

    setStrategyTeamId(teamId) {
      if (store.teams.some((t) => t.id === teamId)) {
        store.strategyTeamId = teamId
      }
    },

    toggleStrategySelection(s) {
      if (store.selectedStrategies.includes(s)) {
        if (store.selectedStrategies.length <= 2) return
        store.selectedStrategies = store.selectedStrategies.filter((item) => item !== s)
      } else {
        store.selectedStrategies = [...store.selectedStrategies, s]
      }
    },

    setWhatIfParams(patch) {
      if (typeof patch.tokenBudget === 'number' && Number.isFinite(patch.tokenBudget)) {
        store.whatIfTokenBudget = Math.max(1500, Math.min(30000, Math.round(patch.tokenBudget)))
      }
      if (typeof patch.modelOverride === 'string') {
        store.whatIfModelOverride = patch.modelOverride
      }
      if (typeof patch.temperature === 'number' && Number.isFinite(patch.temperature)) {
        store.whatIfTemperature = Math.max(0, Math.min(1, Number(patch.temperature.toFixed(2))))
      }
    },

    async runStrategyComparison() {
      const goal = store.strategyGoal.trim()
      if (!goal || store.selectedStrategies.length < 2 || store.strategyRunning) return

      store.strategyRunning = true
      try {
        // Brief realistic tick so button/transition feedback feels responsive
        await new Promise((resolve) => setTimeout(resolve, 180))

        const team =
          store.teams.find((t) => t.id === store.strategyTeamId) ?? store.teams[0]!
        const members = getTeamMembers(team)

        const { results, bestStrategy } = runStrategyBatch({
          goal,
          team: deepClone(team),
          members: deepClone(members),
          strategies: [...store.selectedStrategies],
          tokenBudget: store.whatIfTokenBudget,
          modelOverride: store.whatIfModelOverride,
          temperatureOverride: store.whatIfTemperature,
        })

        const experiment: StrategyExperimentRecord = {
          id: `exp_${Date.now().toString(36)}`,
          goal,
          team_id: team.id,
          team_name: team.name,
          created_at: Date.now(),
          token_budget: store.whatIfTokenBudget,
          temperature_override: store.whatIfTemperature,
          model_override: store.whatIfModelOverride,
          results,
          best_strategy: bestStrategy,
        }

        store.currentComparison = experiment
        store.strategyHistory.unshift(deepClone(experiment))
        if (store.strategyHistory.length > 12) store.strategyHistory.pop()

        advanceAchievement('ach-experimenter', 1)
        if (store.selectedStrategies.includes('parallel')) {
          completeChallenge('ch-parallel-speed')
        }
        persistAll()
      } finally {
        store.strategyRunning = false
      }
    },

    cloneExperimentForWhatIf(expId) {
      const exp = store.strategyHistory.find((e) => e.id === expId)
      if (!exp) return
      store.strategyGoal = exp.goal
      store.strategyTeamId = exp.team_id
      store.selectedStrategies = exp.results.map((r) => r.strategy)
      store.whatIfTokenBudget = exp.token_budget
      store.whatIfModelOverride = exp.model_override ?? 'default'
      store.whatIfTemperature = exp.temperature_override ?? 0.35
      store.currentComparison = deepClone(exp)
    },

    saveBestStrategy(expId, strategy) {
      const exp =
        store.currentComparison?.id === expId
          ? store.currentComparison
          : store.strategyHistory.find((e) => e.id === expId)
      if (!exp) return
      const metric = exp.results.find((r) => r.strategy === strategy)
      if (!metric) return

      const entry: SavedBestStrategy = {
        id: `best_${exp.id}_${strategy}`,
        goal: exp.goal,
        strategy,
        score: metric.quality_score,
        tokens: metric.token_consumption,
        time_ms: metric.execution_time_ms,
        saved_at: Date.now(),
      }

      if (!store.savedBestStrategies.some((s) => s.id === entry.id)) {
        store.savedBestStrategies.unshift(entry)
      }
      if (!store.collections.strategy_ids.includes(entry.id)) {
        store.collections.strategy_ids.push(entry.id)
      }
      advanceAchievement('ach-optimizer', 1)
      persistAll()
    },

    // History, Discovery, Challenges, Achievements & Collections
    recentRuns: Array.isArray(saved?.recentRuns) ? deepClone(saved.recentRuns) : [],
    challenges: initialChallenges,
    achievements: initialAchievements,
    collections: initialCollections,
    discoveryItems: deepClone(DISCOVERY_ITEMS),

    toggleCollection(kind, id) {
      const list = store.collections[kind]
      if (list.includes(id)) {
        store.collections[kind] = list.filter((item) => item !== id)
      } else {
        store.collections[kind] = [...list, id]
      }
      persistAll()
    },

    launchChallenge(challengeId) {
      const ch = store.challenges.find((c) => c.id === challengeId)
      if (!ch) return

      if (ch.preset_action === 'arena:team-product-lab') {
        store.selectTeam('team-product-lab')
        store.setArenaTokenBudget(6000)
        labStore.setActiveModule('arena')
      } else if (ch.preset_action === 'arena:team-debate-council') {
        store.selectTeam('team-debate-council')
        store.setArenaMode('debate')
        labStore.setActiveModule('arena')
      } else if (ch.preset_action === 'arena:low-budget') {
        store.selectTeam('team-product-lab')
        store.setArenaTokenBudget(3500)
        labStore.setActiveModule('arena')
      } else if (ch.preset_action === 'arena:new-team') {
        labStore.setActiveModule('arena')
      } else if (ch.preset_action === 'strategy:parallel-vs-sequential') {
        store.selectedStrategies = ['sequential', 'parallel', 'hierarchical', 'debate']
        labStore.setActiveModule('strategy')
      } else if (ch.preset_action === 'workshop:create') {
        labStore.setActiveModule('workshop')
      } else {
        labStore.setActiveModule(ch.target_module)
      }
    },

    launchDiscoveryItem(itemId) {
      const item = store.discoveryItems.find((d) => d.id === itemId)
      if (!item) return
      const payload = item.payload

      if (item.target_module === 'arena') {
        if (typeof payload.teamId === 'string') {
          store.selectTeam(payload.teamId)
        }
        if (
          payload.mode === 'collaborative' ||
          payload.mode === 'competitive' ||
          payload.mode === 'debate' ||
          payload.mode === 'hierarchical'
        ) {
          store.setArenaMode(payload.mode)
        }
        if (typeof payload.goal === 'string') {
          store.setArenaGoal(payload.goal)
        }
        labStore.setActiveModule('arena')
        return
      }

      if (item.target_module === 'strategy') {
        if (Array.isArray(payload.strategies)) {
          store.selectedStrategies = payload.strategies.filter(
            (s): s is StrategyType => typeof s === 'string'
          )
        }
        if (typeof payload.goal === 'string') {
          store.setStrategyGoal(payload.goal)
        }
        if (typeof payload.tokenBudget === 'number') {
          store.setWhatIfParams({ tokenBudget: payload.tokenBudget })
        }
        if (typeof payload.modelOverride === 'string') {
          store.setWhatIfParams({ modelOverride: payload.modelOverride })
        }
        labStore.setActiveModule('strategy')
        return
      }

      if (item.target_module === 'decomposition' && typeof payload.presetId === 'string') {
        labStore.loadPreset(payload.presetId)
        labStore.setActiveModule('decomposition')
        return
      }

      labStore.setActiveModule(item.target_module)
    },

    recordPlaygroundMetric(event, _meta) {
      if (event === 'architect_completed') {
        advanceAchievement('ach-architect', 1)
        advanceAchievement('ach-experimenter', 1)
      } else if (event === 'experiment_completed') {
        advanceAchievement('ach-experimenter', 1)
      }
    },
  })

  // Automatically unlock Architect + increment Experimenter when a DAG workflow completes
  watch(
    () => labStore.runStatus,
    (next, prev) => {
      if (next === 'completed' && prev !== 'completed') {
        advanceAchievement('ach-architect', 1)
        advanceAchievement('ach-experimenter', 1)
      }
    }
  )

  return store
}
