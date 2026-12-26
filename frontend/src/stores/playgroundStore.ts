import { reactive, watch } from 'vue'
import type {
  AchievementItem,
  ActiveMissionState,
  AgentExecutionEvent,
  AgentLiveNodeState,
  AgentMessageRecord,
  AgentTeam,
  ArenaApprovalRequest,
  ArenaChaosEvent,
  ArenaDecisionRecord,
  ArenaDirective,
  ArenaForkComparison,
  ArenaMetricDelta,
  ArenaResourceBudget,
  ArenaRunRecord,
  ArenaRunStatus,
  ArenaTimelineSnapshot,
  ChallengeItem,
  ChaosFaultType,
  CustomAgentProfile,
  ForkTradeoffPreset,
  LabStore,
  MissionBestRecord,
  MissionConstraint,
  MissionConstraintStatus,
  MissionParetoSnapshot,
  PlaygroundCollections,
  PlaygroundStore,
  RaceCrisisEvent,
  RaceLaneConfig,
  RaceLaneId,
  RaceLaneLiveState,
  RaceTradeoffChoice,
  SavedBestStrategy,
  StrategyExperimentRecord,
  StrategyRaceState,
  StrategyType,
  TeamCollaborationMode,
  TeamSynergyBadge,
  TelegraphedCrisis,
  ThemeMode,
  WorkshopSandboxResult,
} from '@/contracts'
import {
  buildForkPresetOptions,
  computeMissionParetoDebrief,
  createInitialResourceBudget,
} from '@/engine/crisisDirector'
import type { ArenaCheckpointSnapshot } from '@/engine/playgroundEngine'
import {
  DEFAULT_ACHIEVEMENTS,
  DEFAULT_CHALLENGES,
  DISCOVERY_ITEMS,
  OFFICIAL_AGENTS,
  OFFICIAL_TEAMS,
  PlaygroundMockEngine,
  STRATEGY_META_LIST,
  computeTeamSynergiesFromAgents,
  deepClone,
  playCue,
  runConcurrentStrategyRace,
  runDeterministicForkReplay,
  runStrategyBatch,
  runWorkshopSandbox,
} from '@/engine'

const STORAGE_KEY_THEME = 'aol-v1-theme'
const STORAGE_KEY_SOUND = 'aol-v1-sound'
const STORAGE_KEY_PLAYGROUND = 'aol-v1-playground'
const STORAGE_KEY_PLAYGROUND_STATE = 'aol-v1-playground-state'

interface PersistedPlaygroundData {
  customAgents?: CustomAgentProfile[]
  agentUsageMap?: Record<string, number>
  customTeams?: AgentTeam[]
  recentRuns?: ArenaRunRecord[]
  strategyHistory?: StrategyExperimentRecord[]
  savedBestStrategies?: SavedBestStrategy[]
  completedChallenges?: Record<string, number>
  challengeStars?: Record<string, 0 | 1 | 2 | 3>
  challengeBestScores?: Record<string, number>
  missionBestRecords?: Record<string, MissionBestRecord>
  unlockedRewardIds?: string[]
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

function readInitialSound(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(STORAGE_KEY_SOUND) === 'true'
  } catch {
    return false
  }
}

function saveSoundPreference(enabled: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY_SOUND, enabled ? 'true' : 'false')
  } catch {
    // Ignore storage quota errors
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

function loadSavedMissionBestRecords(
  fallback?: Record<string, MissionBestRecord>
): Record<string, MissionBestRecord> {
  if (typeof window === 'undefined') return deepClone(fallback ?? {})
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_PLAYGROUND_STATE)
    if (raw) {
      const parsed = JSON.parse(raw) as {
        missionBestRecords?: Record<string, MissionBestRecord>
      }
      if (parsed && parsed.missionBestRecords && typeof parsed.missionBestRecords === 'object') {
        return deepClone(parsed.missionBestRecords)
      }
    }
  } catch {
    // Ignore storage parse errors
  }
  return deepClone(fallback ?? {})
}

function savePlaygroundStateExt(missionBestRecords: Record<string, MissionBestRecord>): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      STORAGE_KEY_PLAYGROUND_STATE,
      JSON.stringify({ missionBestRecords })
    )
  } catch {
    // Ignore storage quota errors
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

function createInitialRaceLane(
  lane: RaceLaneId,
  strategy: StrategyType,
  team: AgentTeam
): RaceLaneLiveState {
  const meta = STRATEGY_META_LIST.find((m) => m.id === strategy)
  return {
    lane,
    label: meta ? `${meta.label} · ${meta.cnLabel}` : strategy,
    strategy,
    team_id: team.id,
    team_name: team.name,
    status: 'idle',
    progress_pct: 0,
    current_step_label: '等待发车',
    active_agent_name: '-',
    execution_time_ms: 0,
    token_consumption: 0,
    estimated_cost_usd: 0,
    quality_score: 0,
    agent_calls: 0,
    error_count: 0,
    events: [],
    summary: '',
  }
}

function createEmptyWorkshopSandbox(): WorkshopSandboxResult {
  return {
    running: false,
    events: [],
    sample_message: '',
    tool_used: '',
    tokens: 0,
    latency_ms: 0,
    estimated_cost_usd: 0,
    chaos_survived: true,
    resilience_note: '',
  }
}

function formatConstraintTarget(c: MissionConstraint): string {
  if (typeof c.target === 'boolean') return '需达成'
  if (c.type === 'max_cost_usd') return `<= $${c.target}`
  if (c.type === 'max_latency_ms') return `<= ${c.target}ms`
  return `>= ${c.target}${c.unit ? c.unit : ''}`
}

export function createPlaygroundStore(labStore: LabStore): PlaygroundStore {
  const saved = loadSavedPlayground()
  const initialTheme = readInitialTheme()
  const initialSound = readInitialSound()
  applyThemeToDom(initialTheme)

  const officialAgents = deepClone(OFFICIAL_AGENTS)
  const usageMap = saved?.agentUsageMap ?? {}
  for (const ag of officialAgents) {
    if (usageMap[ag.id]) ag.last_used_at = usageMap[ag.id]
  }
  const savedCustomAgents = Array.isArray(saved?.customAgents)
    ? deepClone(saved.customAgents)
    : []
  const initialAgents: CustomAgentProfile[] = [...officialAgents, ...savedCustomAgents]

  const officialTeams = deepClone(OFFICIAL_TEAMS)
  const savedCustomTeams = Array.isArray(saved?.customTeams)
    ? deepClone(saved.customTeams)
    : []
  const initialTeams: AgentTeam[] = [...officialTeams, ...savedCustomTeams]
  const defaultTeam = initialTeams[0]!

  const initialChallenges: ChallengeItem[] = deepClone(DEFAULT_CHALLENGES).map((ch) => {
    const completedAt = saved?.completedChallenges?.[ch.id]
    const savedStars = saved?.challengeStars?.[ch.id]
    const savedBest = saved?.challengeBestScores?.[ch.id]
    return {
      ...ch,
      completed: Boolean(completedAt),
      completed_at: completedAt,
      stars: savedStars ?? (completedAt ? 1 : 0),
      best_score: savedBest,
    }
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

  const initialUnlockedRewards: string[] = Array.isArray(saved?.unlockedRewardIds)
    ? [...saved.unlockedRewardIds]
    : []

  const initialMissionBestRecords: Record<string, MissionBestRecord> =
    loadSavedMissionBestRecords(saved?.missionBestRecords)

  const engine = new PlaygroundMockEngine()
  let activeArenaStartedAt = 0
  let sandboxRanWithChaos = false
  let sandboxCreatedAgentCount = savedCustomAgents.length
  let deltaSeq = 0

  function persistAll(): void {
    const customAgents = store.agents.filter((a) => !a.is_official)
    const agentUsageMap: Record<string, number> = {}
    for (const a of store.agents) {
      if (a.last_used_at) agentUsageMap[a.id] = a.last_used_at
    }
    const customTeams = store.teams.filter((t) => !t.is_official)

    const completedChallenges: Record<string, number> = {}
    const challengeStars: Record<string, 0 | 1 | 2 | 3> = {}
    const challengeBestScores: Record<string, number> = {}
    for (const ch of store.challenges) {
      if (ch.completed) completedChallenges[ch.id] = ch.completed_at ?? Date.now()
      if (ch.stars) challengeStars[ch.id] = ch.stars
      if (ch.best_score !== undefined) challengeBestScores[ch.id] = ch.best_score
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
      challengeStars,
      challengeBestScores,
      missionBestRecords: deepClone(store.missionBestRecords),
      unlockedRewardIds: [...store.unlockedRewardIds],
      achievementsState,
      collections: deepClone(store.collections),
    })
    savePlaygroundStateExt(deepClone(store.missionBestRecords))
  }

  function pushLiveDelta(
    metric: ArenaMetricDelta['metric'],
    deltaText: string,
    tone: ArenaMetricDelta['tone']
  ): void {
    deltaSeq += 1
    store.arenaLiveDeltas.unshift({
      id: `delta_${deltaSeq}`,
      metric,
      delta_text: deltaText,
      tone,
      ts: Date.now(),
    })
    if (store.arenaLiveDeltas.length > 6) {
      store.arenaLiveDeltas.pop()
    }
  }

  function recordArenaSnapshot(event: AgentExecutionEvent, label: string): void {
    const snapshot: ArenaTimelineSnapshot = {
      seq: event.seq,
      ts: event.ts,
      event_type: event.type,
      agent_id: event.agent_id ?? null,
      label,
      total_tokens: store.arenaLiveTokens,
      elapsed_ms: store.arenaLiveLatencyMs,
      estimated_cost_usd: store.arenaLiveCostUsd,
      quality_estimate: store.arenaLiveQuality,
      node_states: deepClone(store.arenaNodeStates),
    }
    store.arenaSnapshots.push(snapshot)
  }

  function completeChallengeWithStars(
    challengeId: string,
    stars: 1 | 2 | 3 = 1,
    score?: number
  ): void {
    const ch = store.challenges.find((c) => c.id === challengeId)
    if (!ch) return
    const prevStars = ch.stars ?? 0
    ch.completed = true
    ch.completed_at = ch.completed_at ?? Date.now()
    ch.stars = (Math.max(prevStars, stars) as 1 | 2 | 3)
    if (score !== undefined) {
      ch.best_score = Math.max(ch.best_score ?? 0, score)
    }
    if (ch.reward && !store.unlockedRewardIds.includes(ch.reward.id)) {
      store.unlockedRewardIds.push(ch.reward.id)
    }
    persistAll()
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

  function handleChaosEvent(chaos: ArenaChaosEvent): void {
    store.arenaChaosLog.push(deepClone(chaos))
    playCue('chaos', store.soundEnabled)
    if (chaos.fault_type === 'hallucinate') {
      const penalty = chaos.recovered ? -4 : -14
      store.arenaLiveQuality = Math.max(40, store.arenaLiveQuality + penalty)
      pushLiveDelta('quality', `${penalty} 分`, 'negative')
    } else if (chaos.fault_type === 'rate_limit') {
      store.arenaLiveLatencyMs += 650
      pushLiveDelta('latency', '+650ms', 'negative')
    } else if (chaos.fault_type === 'budget_cut') {
      store.arenaTokenBudget = Math.max(1200, Math.round(store.arenaTokenBudget * 0.55))
      pushLiveDelta('tokens', '预算 -45%', 'negative')
    }
    store.evaluateActiveMission()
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
        store.arenaScrubSeq = null
        store.arenaLiveTokens = 0
        store.arenaLiveCostUsd = 0
        store.arenaLiveLatencyMs = 0
        store.arenaLiveQuality = 88
        activeArenaStartedAt = Date.now()
        recordArenaSnapshot(event, '启动协作运行')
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
          recordArenaSnapshot(event, `${ag?.name ?? event.agent_id} 开始思考`)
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
          recordArenaSnapshot(event, `工具 ${String(p.tool_name ?? '')} 完成`)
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
          playCue('message', store.soundEnabled)
          recordArenaSnapshot(event, `消息: ${msg.summary.slice(0, 18)}`)
        }
        break
      }

      case 'agent.completed': {
        if (event.agent_id) {
          const node = ensureNode(event.agent_id)
          node.status = 'completed'
          if (typeof p.output === 'string') node.output = p.output
          const tok = typeof p.tokens === 'number' ? p.tokens : 0
          const lat = typeof p.latency_ms === 'number' ? p.latency_ms : 0
          const cost = typeof p.cost_usd === 'number' ? p.cost_usd : 0
          node.tokens += tok
          node.latency_ms += lat
          store.arenaLiveTokens += tok
          store.arenaLiveLatencyMs += lat
          store.arenaLiveCostUsd = Number((store.arenaLiveCostUsd + cost).toFixed(6))
          if (tok > 0) pushLiveDelta('tokens', `+${tok} tok`, 'neutral')
          if (lat > 0) pushLiveDelta('latency', `+${lat}ms`, 'neutral')
          if (cost > 0) pushLiveDelta('cost', `+$${cost.toFixed(4)}`, 'neutral')
          recordArenaSnapshot(event, `${event.agent_id} 完成 (+${tok} tok)`)
        }
        break
      }

      case 'agent.failed': {
        if (event.agent_id) {
          const node = ensureNode(event.agent_id)
          node.status = 'failed'
          node.error = typeof p.error === 'string' ? p.error : 'Agent 执行异常'
          pushLiveDelta('quality', '故障告警', 'negative')
          recordArenaSnapshot(event, `${event.agent_id} 触发故障`)
        }
        break
      }

      case 'approval.required': {
        const apr = p.approval as ArenaApprovalRequest | undefined
        if (apr) {
          store.arenaApproval = deepClone(apr)
        }
        store.arenaStatus = 'awaiting_approval'
        recordArenaSnapshot(event, '等待人工审批')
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
        store.chaosDemoActive = false
        store.arenaApproval = null
        const outcome =
          typeof p.final_outcome === 'string' ? p.final_outcome : '协作任务已完成。'
        store.arenaOutcome = outcome

        const team = getActiveTeam()
        const members = getTeamMembers(team)
        const totalTokens = typeof p.total_tokens === 'number' ? p.total_tokens : store.arenaLiveTokens
        const durationMs = typeof p.duration_ms === 'number' ? p.duration_ms : store.arenaLiveLatencyMs
        const costUsd = typeof p.estimated_cost_usd === 'number' ? p.estimated_cost_usd : store.arenaLiveCostUsd
        const qualityScore = typeof p.quality_score === 'number' ? p.quality_score : 92

        store.arenaLiveTokens = totalTokens
        store.arenaLiveLatencyMs = durationMs
        store.arenaLiveCostUsd = costUsd
        store.arenaLiveQuality = qualityScore
        pushLiveDelta('quality', `终评 ${qualityScore} 分`, 'positive')
        recordArenaSnapshot(event, `运行完成 (${qualityScore} 分)`)
        playCue('complete', store.soundEnabled)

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
          duration_ms: durationMs,
          total_tokens: totalTokens,
          estimated_cost_usd: costUsd,
          quality_score: qualityScore,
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

        // Passive challenge & achievement updates even without explicit Mission HUD
        advanceAchievement('ach-experimenter', 1)
        if (members.length >= 3 && qualityScore >= 85 && costUsd <= 0.015) {
          const stars: 1 | 2 | 3 =
            qualityScore >= 93 && costUsd <= 0.009
              ? 3
              : qualityScore >= 90 && costUsd <= 0.012
                ? 2
                : 1
          completeChallengeWithStars('ch-market-3agents', stars, qualityScore)
        }
        if (store.arenaMode === 'debate') {
          advanceAchievement('ach-debate-master', 1)
          if (qualityScore >= 88 && durationMs <= 6500) {
            const stars: 1 | 2 | 3 =
              qualityScore >= 95 && durationMs <= 3200
                ? 3
                : qualityScore >= 92 && durationMs <= 4500
                  ? 2
                  : 1
            completeChallengeWithStars('ch-debate-2agents', stars, qualityScore)
          }
        }
        if (costUsd <= 0.008 && qualityScore >= 80) {
          const stars: 1 | 2 | 3 =
            costUsd <= 0.003 && qualityScore >= 89
              ? 3
              : costUsd <= 0.005 && qualityScore >= 86
                ? 2
                : 1
          completeChallengeWithStars('ch-token-budget', stars, qualityScore)
        }
        const survivedCrash = store.arenaChaosLog.some(
          (c) => c.fault_type === 'crash_timeout' && c.recovered
        )
        if (survivedCrash && qualityScore >= 82) {
          const stars: 1 | 2 | 3 =
            qualityScore >= 92 ? 3 : qualityScore >= 88 ? 2 : 1
          completeChallengeWithStars('ch-self-check-team', stars, qualityScore)
        }

        // Compute Pareto Debrief & update persisted MissionBestRecord
        const missionId = store.activeMission?.mission_id ?? null
        const firstCrisisDecisionSeq =
          store.arenaDecisionLog.find((d) => Boolean(d.crisis_id))?.seq ??
          store.arenaSnapshots[Math.min(3, Math.max(0, store.arenaSnapshots.length - 1))]?.seq ??
          1
        const { snapshot: paretoSnap, updatedBest } = computeMissionParetoDebrief({
          runId: event.run_id,
          missionId,
          costUsd,
          latencyMs: durationMs,
          quality: qualityScore,
          budget: store.arenaResourceBudget,
          decisions: store.arenaDecisionLog,
          crises: store.arenaTelegraphedCrises,
          existingBest: missionId ? store.missionBestRecords[missionId] ?? null : null,
          forkRecommendedSeq: firstCrisisDecisionSeq,
        })
        store.arenaLastParetoDebrief = paretoSnap
        if (missionId && updatedBest) {
          store.missionBestRecords = {
            ...store.missionBestRecords,
            [missionId]: updatedBest,
          }
        }

        store.evaluateActiveMission()
        persistAll()
        break
      }

      case 'execution.failed': {
        const terminated = Boolean(p.terminated)
        store.arenaStatus = terminated ? 'terminated' : 'failed'
        store.chaosDemoActive = false
        store.arenaApproval = null
        store.arenaOutcome =
          typeof p.reason === 'string' ? p.reason : '协作运行异常中止。'
        recordArenaSnapshot(event, terminated ? '已终止' : '运行失败')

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
          duration_ms: typeof p.duration_ms === 'number' ? p.duration_ms : store.arenaLiveLatencyMs,
          total_tokens: typeof p.total_tokens === 'number' ? p.total_tokens : store.arenaLiveTokens,
          estimated_cost_usd:
            typeof p.estimated_cost_usd === 'number' ? p.estimated_cost_usd : store.arenaLiveCostUsd,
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
        store.evaluateActiveMission()
        persistAll()
        break
      }

      default:
        break
    }

    if (store.activeMission && store.arenaStatus === 'running') {
      store.evaluateActiveMission()
    }
  }

  engine.onEvent(handleArenaEvent)
  engine.onChaos(handleChaosEvent)
  engine.onCrisisChange(({ crises, awaiting, budget }) => {
    const wasAwaiting = store.arenaAwaitingCrisis
    store.arenaTelegraphedCrises = crises
    store.arenaAwaitingCrisis = awaiting
    store.arenaResourceBudget = budget
    if (awaiting && !wasAwaiting) {
      playCue('chaos', store.soundEnabled)
      pushLiveDelta('quality', '双线危机预警', 'negative')
    }
  })
  engine.onDecision((record: ArenaDecisionRecord) => {
    store.arenaDecisionLog.push(record)
    if (record.quality_delta !== 0) {
      pushLiveDelta(
        'quality',
        `${record.quality_delta > 0 ? '+' : ''}${record.quality_delta} 分`,
        record.quality_delta > 0 ? 'positive' : 'negative'
      )
    }
    if (record.latency_delta_ms !== 0) {
      pushLiveDelta(
        'latency',
        `${record.latency_delta_ms > 0 ? '+' : ''}${record.latency_delta_ms}ms`,
        record.latency_delta_ms < 0 ? 'positive' : 'neutral'
      )
    }
  })
  engine.onRollback((snap: ArenaCheckpointSnapshot) => {
    store.arenaStatus = 'paused'
    store.arenaAwaitingCrisis = false
    store.arenaApproval = null
    store.arenaLiveTokens = snap.totalTokens
    store.arenaLiveCostUsd = snap.totalCostUsd
    store.arenaLiveLatencyMs = snap.simulatedLatencyMs
    store.arenaActiveModelOverrides = { ...snap.modelOverrides }
    const completedSet = new Set(snap.completedAgentIds)
    for (const [aid, node] of Object.entries(store.arenaNodeStates)) {
      if (!completedSet.has(aid)) {
        node.status = 'waiting'
        node.current_task = `已回滚至 Wave ${snap.waveIdx + 1}，待调优续跑`
        node.error = undefined
      }
    }
    pushLiveDelta('latency', `回滚至 #${snap.seq}`, 'positive')
  })

  const initialMembers = defaultTeam.member_ids
    .map((id) => initialAgents.find((a) => a.id === id))
    .filter((a): a is CustomAgentProfile => Boolean(a))

  const defaultRaceGoal =
    '制定企业级 AI 客服系统 90 天落地路线图，兼顾响应延迟、幻觉控制与运维成本'

  const store: PlaygroundStore = reactive({
    // Theme, Audio, Command Palette & Navigation Chrome
    theme: initialTheme,
    soundEnabled: initialSound,
    commandPaletteOpen: false,
    sidebarCollapsed: false,

    setTheme(t: ThemeMode) {
      store.theme = t
      applyThemeToDom(t)
    },

    toggleTheme() {
      store.setTheme(store.theme === 'light' ? 'dark' : 'light')
    },

    toggleSound() {
      store.soundEnabled = !store.soundEnabled
      saveSoundPreference(store.soundEnabled)
      if (store.soundEnabled) {
        playCue('swap', true)
      }
    },

    setCommandPaletteOpen(v: boolean) {
      store.commandPaletteOpen = v
    },

    setSidebarCollapsed(v: boolean) {
      store.sidebarCollapsed = v
    },

    // Agents & Workshop
    agents: initialAgents,
    workshopSandbox: createEmptyWorkshopSandbox(),

    createAgent(draft) {
      const created: CustomAgentProfile = {
        ...deepClone(draft),
        id: `agent_custom_${Date.now().toString(36)}`,
        is_official: false,
        created_at: Math.floor(Date.now() / 1000),
      }
      store.agents.push(created)
      sandboxCreatedAgentCount += 1
      if (!store.collections.agent_ids.includes(created.id)) {
        store.collections.agent_ids.push(created.id)
      }
      completeChallengeWithStars(
        'ch-custom-agent',
        sandboxRanWithChaos ? 3 : store.workshopSandbox.sample_message ? 2 : 1,
        92
      )
      advanceAchievement('ach-first-agent', 1)
      store.evaluateActiveMission()
      playCue('star', store.soundEnabled)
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

    computeTeamSynergies(memberIds: string[]): TeamSynergyBadge[] {
      const resolved = memberIds
        .map((id) => store.agents.find((a) => a.id === id))
        .filter((a): a is CustomAgentProfile => Boolean(a))
      return computeTeamSynergiesFromAgents(resolved)
    },

    async runWorkshopSandboxTest(draft, injectChaos = false) {
      store.workshopSandbox = {
        ...createEmptyWorkshopSandbox(),
        running: true,
      }
      playCue('start', store.soundEnabled)
      const result = await runWorkshopSandbox(deepClone(draft), injectChaos)
      store.workshopSandbox = result
      if (injectChaos && result.chaos_survived) {
        sandboxRanWithChaos = true
      }
      playCue(result.chaos_survived ? 'complete' : 'chaos', store.soundEnabled)
      if (sandboxCreatedAgentCount > 0) {
        completeChallengeWithStars(
          'ch-custom-agent',
          injectChaos && result.chaos_survived ? 3 : 2,
          95
        )
      }
      store.evaluateActiveMission()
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
    arenaChaosLog: [] as ArenaChaosEvent[],
    arenaDirectives: [] as ArenaDirective[],
    arenaSnapshots: [] as ArenaTimelineSnapshot[],
    arenaScrubSeq: null as number | null,
    arenaForkComparison: null as ArenaForkComparison | null,
    arenaLiveDeltas: [] as ArenaMetricDelta[],
    arenaActiveModelOverrides: {} as Record<string, string>,
    arenaLiveTokens: 0,
    arenaLiveCostUsd: 0,
    arenaLiveLatencyMs: 0,
    arenaLiveQuality: 0,
    chaosDemoActive: false,
    arenaCrisisPressure: true,
    arenaTelegraphedCrises: [] as TelegraphedCrisis[],
    arenaAwaitingCrisis: false,
    arenaResourceBudget: createInitialResourceBudget(),
    arenaDecisionLog: [] as ArenaDecisionRecord[],
    arenaLastParetoDebrief: null as MissionParetoSnapshot | null,
    missionBestRecords: initialMissionBestRecords,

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
      store.arenaChaosLog = []
      store.arenaDirectives = []
      store.arenaSnapshots = []
      store.arenaScrubSeq = null
      store.arenaForkComparison = null
      store.arenaLiveDeltas = []
      store.arenaActiveModelOverrides = {}
      store.arenaLiveTokens = 0
      store.arenaLiveCostUsd = 0
      store.arenaLiveLatencyMs = 0
      store.arenaLiveQuality = 0
      store.chaosDemoActive = false
      store.arenaTelegraphedCrises = []
      store.arenaAwaitingCrisis = false
      store.arenaDecisionLog = []
      store.arenaLastParetoDebrief = null
      store.arenaResourceBudget = createInitialResourceBudget({
        missionId: store.activeMission?.mission_id ?? null,
        mode: found.mode,
        tokenBudget: store.arenaTokenBudget,
      })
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
      store.arenaChaosLog = []
      store.arenaSnapshots = []
      store.arenaScrubSeq = null
      store.arenaForkComparison = null
      store.arenaLiveDeltas = []
      store.arenaLiveTokens = 0
      store.arenaLiveCostUsd = 0
      store.arenaLiveLatencyMs = 0
      store.arenaLiveQuality = 88
      store.arenaTelegraphedCrises = []
      store.arenaAwaitingCrisis = false
      store.arenaDecisionLog = []
      store.arenaLastParetoDebrief = null
      store.arenaStatus = 'running'
      store.arenaNodeStates = buildInitialNodeStates(
        members,
        store.arenaMode,
        team.leader_id
      )
      store.selectedArenaAgentId = members[0]?.id ?? null

      playCue('start', store.soundEnabled)

      engine.startArena({
        goal,
        team: deepClone(team),
        members: deepClone(members),
        mode: store.arenaMode,
        speed: store.arenaSpeed,
        requireApproval: store.arenaRequireApproval,
        tokenBudget: store.arenaTokenBudget,
        modelOverrides: deepClone(store.arenaActiveModelOverrides),
        initialDirectives: store.arenaDirectives.map((d) => ({
          text: d.text,
          stance: d.stance,
        })),
        autoChaosDemo: false,
        missionId: store.activeMission?.mission_id ?? null,
        crisisPressure: store.arenaCrisisPressure,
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
      store.chaosDemoActive = false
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
      store.arenaChaosLog = []
      store.arenaDirectives = []
      store.arenaSnapshots = []
      store.arenaScrubSeq = null
      store.arenaForkComparison = null
      store.arenaLiveDeltas = []
      store.arenaLiveTokens = 0
      store.arenaLiveCostUsd = 0
      store.arenaLiveLatencyMs = 0
      store.arenaLiveQuality = 0
      store.chaosDemoActive = false
      store.arenaTelegraphedCrises = []
      store.arenaAwaitingCrisis = false
      store.arenaDecisionLog = []
      store.arenaLastParetoDebrief = null
      store.arenaResourceBudget = createInitialResourceBudget({
        missionId: store.activeMission?.mission_id ?? null,
        mode: store.arenaMode,
        tokenBudget: store.arenaTokenBudget,
      })
      store.arenaNodeStates = buildInitialNodeStates(
        members,
        store.arenaMode,
        team.leader_id
      )
    },

    injectArenaChaos(agentId: string, faultType: ChaosFaultType) {
      const targetId =
        agentId ||
        store.selectedArenaAgentId ||
        getActiveTeam().member_ids[0] ||
        'agent-executor'
      if (store.arenaStatus === 'idle') {
        store.startArenaRun()
      }
      engine.injectChaos(targetId, faultType)
    },

    hotSwapArenaModel(agentId: string, modelId: string) {
      store.arenaActiveModelOverrides = {
        ...store.arenaActiveModelOverrides,
        [agentId]: modelId,
      }
      playCue('swap', store.soundEnabled)
      pushLiveDelta('cost', `热切换 ${modelId}`, 'neutral')
      engine.hotSwapModel(agentId, modelId)
    },

    injectArenaDirective(text: string, stance?: string) {
      const trimmed = text.trim()
      if (!trimmed) return
      const dir: ArenaDirective = {
        id: `dir_${Date.now().toString(36)}`,
        seq: store.arenaEvents.length + 1,
        ts: Math.round((Date.now() / 1000) * 1000) / 1000,
        text: trimmed,
        stance,
      }
      store.arenaDirectives.push(dir)
      pushLiveDelta('quality', stance ? `指令: ${stance}` : '已注入指令', 'positive')
      engine.injectDirective(trimmed, stance)
    },

    scrubArenaTimeline(seq: number | null) {
      store.arenaScrubSeq = seq
    },

    forkAndReplayFromSeq(seq, options) {
      const team = getActiveTeam()
      const members = getTeamMembers(team)
      const baseline = {
        runId: store.arenaRunId || 'baseline_run',
        tokens: Math.max(1, store.arenaLiveTokens || 2200),
        durationMs: Math.max(1, store.arenaLiveLatencyMs || 2400),
        costUsd: store.arenaLiveCostUsd || 0.006,
        quality: store.arenaLiveQuality || 90,
        faults: store.arenaChaosLog.length,
        outcome: store.arenaOutcome || '基线协作运行已完成。',
      }

      const result = runDeterministicForkReplay({
        forkFromSeq: seq,
        goal: store.arenaGoal,
        team: deepClone(team),
        members: deepClone(members),
        mode: store.arenaMode,
        tokenBudget: store.arenaTokenBudget,
        baseline,
        options,
      })

      store.arenaForkComparison = result.comparison
      store.arenaScrubSeq = null
      playCue('complete', store.soundEnabled)
    },

    clearForkComparison() {
      store.arenaForkComparison = null
    },

    launchChaosDemo() {
      labStore.setActiveModule('arena')
      store.selectTeam('team-product-lab')
      store.setArenaSpeed(2)
      store.setArenaRequireApproval(false)
      store.setArenaTokenBudget(6500)
      store.chaosDemoActive = true

      const team = getActiveTeam()
      const members = getTeamMembers(team)
      store.arenaStatus = 'running'
      store.arenaNodeStates = buildInitialNodeStates(
        members,
        store.arenaMode,
        team.leader_id
      )
      store.selectedArenaAgentId = members[0]?.id ?? null
      playCue('start', store.soundEnabled)

      engine.startArena({
        goal: store.arenaGoal,
        team: deepClone(team),
        members: deepClone(members),
        mode: store.arenaMode,
        speed: store.arenaSpeed,
        requireApproval: false,
        tokenBudget: store.arenaTokenBudget,
        modelOverrides: {},
        autoChaosDemo: true,
        missionId: store.activeMission?.mission_id ?? null,
        crisisPressure: store.arenaCrisisPressure,
      })
    },

    setArenaCrisisPressure(v: boolean) {
      store.arenaCrisisPressure = Boolean(v)
    },

    resolveArenaCrisis(crisisId: string, actionId: string) {
      const targetCrisis = store.arenaTelegraphedCrises.find((c) => c.id === crisisId)
      const chosenAction = targetCrisis?.actions.find((a) => a.id === actionId)
      const res = engine.resolveCrisisAction(crisisId, actionId)
      if (!res.ok) return
      if (chosenAction?.model_target) {
        store.arenaActiveModelOverrides = {
          ...store.arenaActiveModelOverrides,
          [chosenAction.agent_id]: chosenAction.model_target,
        }
      }
      playCue(chosenAction?.kind === 'accept_loss' ? 'chaos' : 'swap', store.soundEnabled)
    },

    continuePastArenaCrises() {
      engine.continuePastCrises()
    },

    saveArenaCheckpoint() {
      if (engine.saveCheckpoint(true)) {
        playCue('swap', store.soundEnabled)
      }
    },

    rollbackArenaToCheckpoint() {
      if (engine.rollbackToCheckpoint()) {
        playCue('swap', store.soundEnabled)
      }
    },

    applyForkTradeoffPreset(seq: number, preset: ForkTradeoffPreset) {
      const cfg = buildForkPresetOptions(preset)
      store.forkAndReplayFromSeq(seq, {
        modelOverride: cfg.modelOverride,
        directive: cfg.directive,
        faultType: cfg.faultType,
      })
      const cmp = store.arenaForkComparison
      store.arenaDecisionLog.push({
        id: `dec_fork_${Date.now().toString(36)}`,
        seq,
        ts: Math.round((Date.now() / 1000) * 1000) / 1000,
        agent_id: getActiveTeam().leader_id || 'coordinator',
        action_kind: 'fork_replay',
        label: `从 #${seq} 分叉 · ${cfg.label}`,
        concept_tag: cfg.conceptTag,
        outcome_text: cmp?.delta_summary ?? '已完成分叉重演对比。',
        quality_delta: cmp ? cmp.fork_quality - cmp.baseline_quality : 0,
        latency_delta_ms: cmp ? cmp.fork_duration_ms - cmp.baseline_duration_ms : 0,
        cost_delta_usd: cmp
          ? Number((cmp.fork_cost_usd - cmp.baseline_cost_usd).toFixed(6))
          : 0,
      })
    },

    // Strategy Lab, What-if & Head-to-Head Live Race
    strategyGoal: defaultRaceGoal,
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

    strategyRace: {
      race_id: null,
      goal: defaultRaceGoal,
      status: 'idle',
      laneA: createInitialRaceLane('A', 'parallel', defaultTeam),
      laneB: createInitialRaceLane('B', 'sequential', defaultTeam),
      winner: null,
      winner_headline: '',
      causal_diff: [],
    } as StrategyRaceState,
    raceCrisis: null as RaceCrisisEvent | null,
    raceLaneATradeoff: 'none' as RaceTradeoffChoice,
    raceLaneBTradeoff: 'none' as RaceTradeoffChoice,

    setStrategyGoal(goal) {
      store.strategyGoal = goal
      store.strategyRace.goal = goal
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
      playCue('start', store.soundEnabled)
      try {
        await new Promise((resolve) => setTimeout(resolve, 160))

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
          completeChallengeWithStars('ch-parallel-speed', 2, 90)
        }
        playCue('complete', store.soundEnabled)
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
      playCue('star', store.soundEnabled)
      persistAll()
    },

    setRaceLaneConfig(lane: RaceLaneId, patch: Partial<RaceLaneConfig>) {
      const targetLane = lane === 'A' ? store.strategyRace.laneA : store.strategyRace.laneB
      if (patch.strategy) {
        targetLane.strategy = patch.strategy
        const meta = STRATEGY_META_LIST.find((m) => m.id === patch.strategy)
        targetLane.label = meta ? `${meta.label} · ${meta.cnLabel}` : patch.strategy
      }
      if (patch.team_id) {
        const team = store.teams.find((t) => t.id === patch.team_id)
        if (team) {
          targetLane.team_id = team.id
          targetLane.team_name = team.name
        }
      }
      if (patch.label) {
        targetLane.label = patch.label
      }
    },

    setRaceTradeoff(lane: RaceLaneId, choice: RaceTradeoffChoice) {
      if (lane === 'A') {
        store.raceLaneATradeoff = choice
      } else {
        store.raceLaneBTradeoff = choice
      }
      if (store.raceCrisis) {
        store.raceCrisis = {
          ...store.raceCrisis,
          lane_a_choice: store.raceLaneATradeoff,
          lane_b_choice: store.raceLaneBTradeoff,
        }
      }
      playCue('swap', store.soundEnabled)
    },

    async startStrategyRace() {
      if (store.strategyRace.status === 'running') return
      const goal = store.strategyGoal.trim() || defaultRaceGoal
      const teamA =
        store.teams.find((t) => t.id === store.strategyRace.laneA.team_id) ??
        store.teams[0]!
      const teamB =
        store.teams.find((t) => t.id === store.strategyRace.laneB.team_id) ??
        store.teams[0]!

      store.strategyRace.race_id = `race_${Date.now().toString(36)}`
      store.strategyRace.goal = goal
      store.strategyRace.status = 'running'
      store.strategyRace.winner = null
      store.strategyRace.winner_headline = ''
      store.strategyRace.causal_diff = []
      store.strategyRace.started_at = Date.now()
      store.strategyRace.completed_at = undefined
      store.raceCrisis = null

      playCue('start', store.soundEnabled)

      const { winner, winnerHeadline, causalDiff, resolvedCrisis } =
        await runConcurrentStrategyRace({
          goal,
          tokenBudget: store.whatIfTokenBudget,
          modelOverride: store.whatIfModelOverride,
          temperatureOverride: store.whatIfTemperature,
          laneA: {
            strategy: store.strategyRace.laneA.strategy,
            team: deepClone(teamA),
            members: deepClone(getTeamMembers(teamA)),
          },
          laneB: {
            strategy: store.strategyRace.laneB.strategy,
            team: deepClone(teamB),
            members: deepClone(getTeamMembers(teamB)),
          },
          getMidRaceTradeoff: () => ({
            laneA: store.raceLaneATradeoff,
            laneB: store.raceLaneBTradeoff,
          }),
          onRaceCrisis(cr) {
            store.raceCrisis = cr
          },
          onLaneUpdate(lane, patch) {
            const target = lane === 'A' ? store.strategyRace.laneA : store.strategyRace.laneB
            Object.assign(target, patch)
          },
        })

      store.raceCrisis = resolvedCrisis

      store.strategyRace.status = 'completed'
      store.strategyRace.winner = winner
      store.strategyRace.winner_headline = winnerHeadline
      store.strategyRace.causal_diff = causalDiff
      store.strategyRace.completed_at = Date.now()

      advanceAchievement('ach-experimenter', 1)
      playCue('complete', store.soundEnabled)

      // Check race mission completion passively too
      const winLane =
        winner === 'B' ? store.strategyRace.laneB : store.strategyRace.laneA
      const beatSeq =
        winner !== 'tie' &&
        ((winner === 'A' && store.strategyRace.laneB.strategy === 'sequential') ||
          (winner === 'B' && store.strategyRace.laneA.strategy === 'sequential') ||
          winLane.strategy === 'parallel')
      if (beatSeq && winLane.execution_time_ms <= 2600) {
        const stars: 1 | 2 | 3 =
          winLane.execution_time_ms <= 1850 && winLane.quality_score >= 89
            ? 3
            : winLane.execution_time_ms <= 2200 && winLane.quality_score >= 86
              ? 2
              : 1
        completeChallengeWithStars('ch-parallel-speed', stars, winLane.quality_score)
      }

      store.evaluateActiveMission()
      persistAll()
    },

    resetStrategyRace() {
      const teamA =
        store.teams.find((t) => t.id === store.strategyRace.laneA.team_id) ?? defaultTeam
      const teamB =
        store.teams.find((t) => t.id === store.strategyRace.laneB.team_id) ?? defaultTeam
      store.strategyRace = {
        race_id: null,
        goal: store.strategyGoal,
        status: 'idle',
        laneA: createInitialRaceLane('A', store.strategyRace.laneA.strategy, teamA),
        laneB: createInitialRaceLane('B', store.strategyRace.laneB.strategy, teamB),
        winner: null,
        winner_headline: '',
        causal_diff: [],
      }
      store.raceCrisis = null
    },

    // Playable Missions, History, Discovery, Challenges, Achievements & Collections
    activeMission: null as ActiveMissionState | null,
    unlockedRewardIds: initialUnlockedRewards,
    recentRuns: Array.isArray(saved?.recentRuns) ? deepClone(saved.recentRuns) : [],
    challenges: initialChallenges,
    achievements: initialAchievements,
    collections: initialCollections,
    discoveryItems: deepClone(DISCOVERY_ITEMS),

    startMission(challengeId: string) {
      const ch = store.challenges.find((c) => c.id === challengeId)
      if (!ch) return

      const initialConstraintStates: MissionConstraintStatus[] = (ch.constraints ?? []).map(
        (c) => ({
          id: c.id,
          label: c.label,
          status: 'pending',
          current_text: '待执行',
          target_text: formatConstraintTarget(c),
        })
      )

      store.activeMission = {
        mission_id: ch.id,
        title: ch.title,
        target_module: ch.target_module,
        status: 'active',
        constraints: initialConstraintStates,
        stars_earned: 0,
        summary: ch.objective,
        reward_unlocked: null,
      }

      // Configure target workspace cleanly for the mission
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
        // Help users see immediate cost optimization potential via fast models
        store.arenaActiveModelOverrides = { 'agent-strategist': 'mock-balanced' }
        labStore.setActiveModule('arena')
      } else if (ch.preset_action === 'arena:chaos-survival' || ch.preset_action === 'arena:new-team') {
        store.selectTeam('team-product-lab')
        store.setArenaTokenBudget(6000)
        labStore.setActiveModule('arena')
      } else if (
        ch.preset_action === 'strategy:race-parallel-vs-sequential' ||
        ch.preset_action === 'strategy:parallel-vs-sequential'
      ) {
        store.setRaceLaneConfig('A', { strategy: 'parallel' })
        store.setRaceLaneConfig('B', { strategy: 'sequential' })
        store.resetStrategyRace()
        labStore.setActiveModule('strategy')
      } else if (ch.preset_action === 'workshop:create') {
        labStore.setActiveModule('workshop')
      } else {
        labStore.setActiveModule(ch.target_module)
      }

      playCue('start', store.soundEnabled)
    },

    abandonMission() {
      store.activeMission = null
    },

    evaluateActiveMission() {
      const active = store.activeMission
      if (!active) return
      const ch = store.challenges.find((c) => c.id === active.mission_id)
      if (!ch || !ch.constraints) return

      const team = getActiveTeam()
      const members = getTeamMembers(team)
      const arenaDone = store.arenaStatus === 'completed'
      const arenaFailed = store.arenaStatus === 'failed' || store.arenaStatus === 'terminated'
      const raceDone = store.strategyRace.status === 'completed'
      const winLane =
        store.strategyRace.winner === 'B'
          ? store.strategyRace.laneB
          : store.strategyRace.laneA

      const evaluated: MissionConstraintStatus[] = ch.constraints.map((c) => {
        const targetText = formatConstraintTarget(c)
        switch (c.type) {
          case 'min_agents': {
            const count = members.length
            const pass = count >= Number(c.target)
            return {
              id: c.id,
              label: c.label,
              status: pass ? 'pass' : 'fail',
              current_text: `${count} 名`,
              target_text: targetText,
            }
          }
          case 'require_debate': {
            const pass = store.arenaMode === 'debate' && arenaDone
            return {
              id: c.id,
              label: c.label,
              status: pass ? 'pass' : arenaFailed ? 'fail' : 'pending',
              current_text: store.arenaMode,
              target_text: 'debate',
            }
          }
          case 'max_cost_usd': {
            const cost = store.arenaLiveCostUsd
            const hasRun = store.arenaEvents.length > 0
            const pass = hasRun && cost <= Number(c.target) && arenaDone
            const fail = hasRun && (cost > Number(c.target) || arenaFailed)
            return {
              id: c.id,
              label: c.label,
              status: pass ? 'pass' : fail ? 'fail' : 'pending',
              current_text: hasRun ? `$${cost.toFixed(4)}` : '$0.0000',
              target_text: targetText,
            }
          }
          case 'max_latency_ms': {
            const isRaceMission = ch.target_module === 'strategy'
            const ms = isRaceMission
              ? winLane.execution_time_ms
              : store.arenaLiveLatencyMs
            const finished = isRaceMission ? raceDone : arenaDone
            const failed = isRaceMission ? false : arenaFailed
            const pass = finished && ms <= Number(c.target)
            const fail = (finished && ms > Number(c.target)) || failed
            return {
              id: c.id,
              label: c.label,
              status: pass ? 'pass' : fail ? 'fail' : 'pending',
              current_text: ms > 0 ? `${ms}ms` : '--',
              target_text: targetText,
            }
          }
          case 'min_quality': {
            const q = store.arenaLiveQuality
            const pass = arenaDone && q >= Number(c.target)
            const fail = (arenaDone && q < Number(c.target)) || arenaFailed
            return {
              id: c.id,
              label: c.label,
              status: pass ? 'pass' : fail ? 'fail' : 'pending',
              current_text: q > 0 ? `${q} 分` : '--',
              target_text: targetText,
            }
          }
          case 'survive_injected_crash': {
            const hadCrash = store.arenaChaosLog.some(
              (ev) => ev.fault_type === 'crash_timeout' && ev.recovered
            )
            const pass = hadCrash && arenaDone
            const fail = arenaFailed || (arenaDone && !hadCrash)
            return {
              id: c.id,
              label: c.label,
              status: pass ? 'pass' : fail ? 'fail' : 'pending',
              current_text: hadCrash ? '已自愈存活' : '待注入崩溃',
              target_text: '注入崩溃并存活',
            }
          }
          case 'beat_baseline': {
            const beat =
              raceDone &&
              store.strategyRace.winner !== 'tie' &&
              ((store.strategyRace.winner === 'A' &&
                store.strategyRace.laneB.strategy === 'sequential') ||
                (store.strategyRace.winner === 'B' &&
                  store.strategyRace.laneA.strategy === 'sequential') ||
                winLane.strategy === 'parallel')
            return {
              id: c.id,
              label: c.label,
              status: beat ? 'pass' : raceDone ? 'fail' : 'pending',
              current_text: raceDone
                ? `胜者: 赛道 ${store.strategyRace.winner ?? '-'}`
                : '待发车',
              target_text: '击败 Sequential',
            }
          }
          case 'require_custom_agent': {
            const hasCustom = store.agents.some((a) => !a.is_official)
            const tested = Boolean(store.workshopSandbox.sample_message)
            const pass = hasCustom && tested
            return {
              id: c.id,
              label: c.label,
              status: pass ? 'pass' : 'pending',
              current_text: hasCustom
                ? tested
                  ? '已创建并试跑'
                  : '已创建，待沙盒试跑'
                : '待创建角色',
              target_text: '创建并试跑',
            }
          }
        }
      })

      active.constraints = evaluated

      const allPassed = evaluated.length > 0 && evaluated.every((c) => c.status === 'pass')
      const anyFailed = evaluated.some((c) => c.status === 'fail')

      if (allPassed) {
        let stars: 1 | 2 | 3 = 1
        if (ch.id === 'ch-market-3agents') {
          stars =
            store.arenaLiveQuality >= 93 && store.arenaLiveCostUsd <= 0.009
              ? 3
              : store.arenaLiveQuality >= 90 && store.arenaLiveCostUsd <= 0.012
                ? 2
                : 1
        } else if (ch.id === 'ch-debate-2agents') {
          stars =
            store.arenaLiveQuality >= 95 && store.arenaLiveLatencyMs <= 3200
              ? 3
              : store.arenaLiveQuality >= 92 && store.arenaLiveLatencyMs <= 4500
                ? 2
                : 1
        } else if (ch.id === 'ch-parallel-speed') {
          stars =
            winLane.execution_time_ms <= 1850 && winLane.quality_score >= 89
              ? 3
              : winLane.execution_time_ms <= 2200 && winLane.quality_score >= 86
                ? 2
                : 1
        } else if (ch.id === 'ch-token-budget') {
          stars =
            store.arenaLiveCostUsd <= 0.003 && store.arenaLiveQuality >= 89
              ? 3
              : store.arenaLiveCostUsd <= 0.005 && store.arenaLiveQuality >= 86
                ? 2
                : 1
        } else if (ch.id === 'ch-self-check-team') {
          stars =
            store.arenaLiveQuality >= 92 ? 3 : store.arenaLiveQuality >= 88 ? 2 : 1
        } else if (ch.id === 'ch-custom-agent') {
          stars = sandboxRanWithChaos ? 3 : 2
        }

        const wasAlreadyPassed = active.status === 'passed'
        active.status = 'passed'
        active.stars_earned = stars
        active.summary = `任务通关！获得 ${stars}/3 星评级${ch.reward ? `，已解锁奖励「${ch.reward.title}」` : ''}。`
        active.reward_unlocked = ch.reward ?? null
        completeChallengeWithStars(ch.id, stars, store.arenaLiveQuality || winLane.quality_score || 92)
        if (!wasAlreadyPassed) {
          playCue('star', store.soundEnabled)
        }
      } else if (anyFailed) {
        active.status = 'failed'
        active.summary = '部分任务约束未达标，可调整模型/策略或注入指令后重新运行。'
      } else {
        active.status = 'active'
      }
    },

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
      store.startMission(challengeId)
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
