import { inject, type InjectionKey } from 'vue'
import type { AppModuleId } from './store'
import type {
  ArenaDecisionRecord,
  ArenaResourceBudget,
  ForkTradeoffPreset,
  MissionBestRecord,
  MissionParetoSnapshot,
  RaceCrisisEvent,
  RaceTradeoffChoice,
  TelegraphedCrisis,
} from './arenaTradeoff'

export type ThemeMode = 'light' | 'dark'

export type AgentRoleArchetype =
  | 'researcher'
  | 'strategist'
  | 'executor'
  | 'critic'
  | 'judge'
  | 'coordinator'

export type AgentSkillId =
  | 'web_search'
  | 'browser'
  | 'code_execution'
  | 'file_analysis'
  | 'custom_tools'

export type AgentLiveStatus =
  | 'idle'
  | 'thinking'
  | 'working'
  | 'communicating'
  | 'waiting'
  | 'completed'
  | 'failed'

export type TeamCollaborationMode =
  | 'collaborative'
  | 'competitive'
  | 'debate'
  | 'hierarchical'

export type StrategyType =
  | 'sequential'
  | 'parallel'
  | 'hierarchical'
  | 'debate'
  | 'supervisor'
  | 'swarm'

/**
 * Canonical §7.1 Agent Execution Event Names (13 exact types).
 */
export type AgentExecutionEventType =
  | 'execution.started'
  | 'execution.completed'
  | 'execution.failed'
  | 'agent.started'
  | 'agent.thinking'
  | 'agent.message'
  | 'agent.tool.started'
  | 'agent.tool.completed'
  | 'agent.waiting'
  | 'agent.completed'
  | 'agent.failed'
  | 'approval.required'
  | 'approval.completed'

export interface AgentExecutionEvent<TPayload = Record<string, unknown>> {
  seq: number
  run_id: string
  ts: number
  type: AgentExecutionEventType
  agent_id?: string | null
  target_agent_id?: string | null
  payload: TPayload
}

export interface CustomAgentProfile {
  id: string
  name: string
  handle: string
  role: AgentRoleArchetype
  avatar_glyph: string
  color_token: string
  description: string
  personality: string
  provider: 'mock' | 'openrouter' | 'groq' | 'gemini'
  model_id: string
  temperature: number
  reasoning_effort: 'low' | 'medium' | 'high'
  skepticism?: number
  skills: AgentSkillId[]
  custom_tools: string[]
  memory_enabled: boolean
  short_term_memory: boolean
  long_term_memory: boolean
  context_window_k: number
  system_instructions: string
  collaboration_rules: string
  response_style: 'concise' | 'analytical' | 'creative' | 'rigorous'
  failure_handling: 'retry' | 'escalate' | 'fallback'
  is_official: boolean
  created_at: number
  last_used_at?: number
}

export interface AgentTeam {
  id: string
  name: string
  description: string
  mode: TeamCollaborationMode
  member_ids: string[]
  leader_id: string
  default_goal: string
  is_official: boolean
  created_at: number
}

export interface AgentMessageRecord {
  id: string
  seq: number
  ts: number
  from_agent_id: string
  to_agent_id: string
  kind: 'handoff' | 'debate' | 'critique' | 'verdict' | 'coordination'
  summary: string
  content: string
}

export interface AgentLiveToolCall {
  id: string
  name: string
  status: 'running' | 'completed' | 'failed'
  duration_ms: number
  output: string
}

export interface AgentLiveNodeState {
  agent_id: string
  status: AgentLiveStatus
  current_task: string
  input: string
  output: string
  tool_calls: AgentLiveToolCall[]
  tokens: number
  latency_ms: number
  error?: string
  upstream_ids: string[]
  downstream_ids: string[]
}

export interface ArenaApprovalRequest {
  id: string
  agent_id: string
  title: string
  detail: string
  status: 'pending' | 'approved' | 'rejected'
  comment?: string
}

export type ArenaRunStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'terminated'

export interface ArenaRunRecord {
  run_id: string
  goal: string
  team_id: string
  team_name: string
  mode: TeamCollaborationMode
  strategy?: StrategyType
  source: 'mock-browser' | 'live-backend'
  status: Exclude<ArenaRunStatus, 'idle'>
  started_at: number
  completed_at?: number
  duration_ms: number
  total_tokens: number
  estimated_cost_usd: number
  quality_score: number
  agent_calls: number
  error_count: number
  final_outcome: string
  message_count: number
}

/* ============================================================================
 * Chaos Sandbox, Live Steering, Scrubber & Fork-Replay
 * ========================================================================== */

export type ChaosFaultType =
  | 'crash_timeout'
  | 'hallucinate'
  | 'rate_limit'
  | 'budget_cut'

export interface ArenaChaosEvent {
  id: string
  seq: number
  ts: number
  agent_id: string
  fault_type: ChaosFaultType
  detail: string
  recovered: boolean
  recovery_note: string
}

export interface ArenaDirective {
  id: string
  seq: number
  ts: number
  text: string
  stance?: string
}

export interface ArenaTimelineSnapshot {
  seq: number
  ts: number
  event_type: AgentExecutionEventType
  agent_id?: string | null
  label: string
  total_tokens: number
  elapsed_ms: number
  estimated_cost_usd: number
  quality_estimate: number
  node_states: Record<string, AgentLiveNodeState>
}

export interface ArenaForkComparison {
  fork_from_seq: number
  fork_label: string
  baseline_run_id: string
  fork_run_id: string
  baseline_tokens: number
  fork_tokens: number
  baseline_duration_ms: number
  fork_duration_ms: number
  baseline_cost_usd: number
  fork_cost_usd: number
  baseline_quality: number
  fork_quality: number
  baseline_faults: number
  fork_faults: number
  baseline_outcome: string
  fork_outcome: string
  delta_summary: string
}

export interface ArenaMetricDelta {
  id: string
  metric: 'tokens' | 'latency' | 'cost' | 'quality'
  delta_text: string
  tone: 'positive' | 'negative' | 'neutral'
  ts: number
}

/* ============================================================================
 * Strategy Lab & Head-to-Head Live Strategy Race
 * ========================================================================== */

export interface StrategyMetrics {
  strategy: StrategyType
  label: string
  run_id: string
  status: 'idle' | 'running' | 'completed' | 'failed'
  execution_time_ms: number
  token_consumption: number
  estimated_cost_usd: number
  task_completion_pct: number
  quality_score: number
  agent_calls: number
  error_rate_pct: number
  source: 'mock-browser'
  summary: string
  events: AgentExecutionEvent[]
}

export interface StrategyExperimentRecord {
  id: string
  goal: string
  team_id: string
  team_name: string
  created_at: number
  token_budget: number
  temperature_override?: number
  model_override?: string
  results: StrategyMetrics[]
  best_strategy: StrategyType | null
}

export interface SavedBestStrategy {
  id: string
  goal: string
  strategy: StrategyType
  score: number
  tokens: number
  time_ms: number
  saved_at: number
}

export type RaceLaneId = 'A' | 'B'

export interface RaceLaneConfig {
  lane: RaceLaneId
  label: string
  strategy: StrategyType
  team_id: string
}

export interface RaceLaneLiveState {
  lane: RaceLaneId
  label: string
  strategy: StrategyType
  team_id: string
  team_name: string
  status: 'idle' | 'running' | 'completed' | 'failed'
  progress_pct: number
  current_step_label: string
  active_agent_name: string
  execution_time_ms: number
  token_consumption: number
  estimated_cost_usd: number
  quality_score: number
  agent_calls: number
  error_count: number
  events: AgentExecutionEvent[]
  summary: string
}

export interface RaceCausalFactor {
  factor: string
  winner_value: string
  loser_value: string
  impact: string
}

export interface StrategyRaceState {
  race_id: string | null
  goal: string
  status: 'idle' | 'running' | 'completed'
  laneA: RaceLaneLiveState
  laneB: RaceLaneLiveState
  winner: RaceLaneId | 'tie' | null
  winner_headline: string
  causal_diff: RaceCausalFactor[]
  started_at?: number
  completed_at?: number
}

/* ============================================================================
 * Playable Mission & Challenge Loop
 * ========================================================================== */

export type MissionConstraintType =
  | 'max_cost_usd'
  | 'max_latency_ms'
  | 'min_quality'
  | 'survive_injected_crash'
  | 'beat_baseline'
  | 'min_agents'
  | 'require_debate'
  | 'require_custom_agent'

export interface MissionConstraint {
  id: string
  type: MissionConstraintType
  label: string
  target: number | boolean
  unit?: string
}

export interface MissionConstraintStatus {
  id: string
  label: string
  status: 'pending' | 'pass' | 'fail'
  current_text: string
  target_text: string
}

export interface MissionUnlockReward {
  id: string
  title: string
  kind: 'chaos_preset' | 'pro_archetype' | 'strategy_recipe'
  description: string
}

export interface ChallengeItem {
  id: string
  title: string
  description: string
  objective: string
  requirements: string[]
  evaluation_criteria: string
  category: 'daily' | 'stage'
  target_module: AppModuleId
  preset_action: string
  completed: boolean
  completed_at?: number
  constraints?: MissionConstraint[]
  star_thresholds?: { two_star: string; three_star: string }
  reward?: MissionUnlockReward
  stars?: 0 | 1 | 2 | 3
  best_score?: number
  tradeoff_dilemma?: string
}

export interface ActiveMissionState {
  mission_id: string
  title: string
  target_module: AppModuleId
  status: 'active' | 'passed' | 'failed'
  constraints: MissionConstraintStatus[]
  stars_earned: 0 | 1 | 2 | 3
  summary: string
  reward_unlocked?: MissionUnlockReward | null
}

/* ============================================================================
 * Workshop-to-Arena Coupling (Synergy & Live Sandbox)
 * ========================================================================== */

export interface TeamSynergyBadge {
  id: string
  kind: 'synergy' | 'conflict' | 'resilience'
  title: string
  detail: string
  impact_tag: string
}

export interface WorkshopSandboxResult {
  running: boolean
  events: AgentExecutionEvent[]
  sample_message: string
  tool_used: string
  tokens: number
  latency_ms: number
  estimated_cost_usd: number
  chaos_survived: boolean
  resilience_note: string
}

/* ============================================================================
 * Achievements, Collections & Discovery
 * ========================================================================== */

export interface AchievementItem {
  id: string
  title: string
  description: string
  criteria: string
  unlocked: boolean
  unlocked_at?: number
  progress_current: number
  progress_target: number
}

export interface PlaygroundCollections {
  agent_ids: string[]
  team_ids: string[]
  workflow_ids: string[]
  strategy_ids: string[]
  experiment_ids: string[]
}

export interface DiscoveryFeaturedItem {
  id: string
  kind: 'experiment' | 'template' | 'recipe' | 'community'
  title: string
  subtitle: string
  description: string
  tags: string[]
  runtime_status: 'mock-ready' | 'preview-no-backend'
  target_module: AppModuleId
  payload: Record<string, unknown>
}

/* ============================================================================
 * PlaygroundStore Contract
 * ========================================================================== */

export interface PlaygroundStore {
  // Theme, Audio, Command Palette & Navigation Chrome
  theme: ThemeMode
  soundEnabled: boolean
  commandPaletteOpen: boolean
  sidebarCollapsed: boolean
  setTheme(t: ThemeMode): void
  toggleTheme(): void
  toggleSound(): void
  setCommandPaletteOpen(v: boolean): void
  setSidebarCollapsed(v: boolean): void

  // Agents & Workshop
  agents: CustomAgentProfile[]
  createAgent(
    draft: Omit<CustomAgentProfile, 'id' | 'created_at' | 'is_official'>
  ): CustomAgentProfile
  updateAgentProfile(id: string, patch: Partial<CustomAgentProfile>): void
  deleteAgentProfile(id: string): void
  toggleFavoriteAgent(id: string): void
  computeTeamSynergies(memberIds: string[]): TeamSynergyBadge[]
  workshopSandbox: WorkshopSandboxResult
  runWorkshopSandboxTest(
    draft: Omit<CustomAgentProfile, 'id' | 'created_at' | 'is_official'>,
    injectChaos?: boolean
  ): Promise<void>

  // Teams & Agent Arena (Live Simulation + Chaos + Steering + Scrubber + Fork)
  teams: AgentTeam[]
  activeTeamId: string
  arenaGoal: string
  arenaMode: TeamCollaborationMode
  arenaSpeed: number
  arenaRequireApproval: boolean
  arenaTokenBudget: number
  arenaStatus: ArenaRunStatus
  arenaRunId: string | null
  arenaEvents: AgentExecutionEvent[]
  arenaMessages: AgentMessageRecord[]
  arenaNodeStates: Record<string, AgentLiveNodeState>
  selectedArenaAgentId: string | null
  arenaApproval: ArenaApprovalRequest | null
  arenaOutcome: string
  arenaChaosLog: ArenaChaosEvent[]
  arenaDirectives: ArenaDirective[]
  arenaSnapshots: ArenaTimelineSnapshot[]
  arenaScrubSeq: number | null
  arenaForkComparison: ArenaForkComparison | null
  arenaLiveDeltas: ArenaMetricDelta[]
  arenaActiveModelOverrides: Record<string, string>
  arenaLiveTokens: number
  arenaLiveCostUsd: number
  arenaLiveLatencyMs: number
  arenaLiveQuality: number
  chaosDemoActive: boolean
  arenaCrisisPressure: boolean
  arenaTelegraphedCrises: TelegraphedCrisis[]
  arenaAwaitingCrisis: boolean
  arenaResourceBudget: ArenaResourceBudget
  arenaDecisionLog: ArenaDecisionRecord[]
  arenaLastParetoDebrief: MissionParetoSnapshot | null
  missionBestRecords: Record<string, MissionBestRecord>
  selectTeam(teamId: string): void
  createTeam(
    draft: Omit<AgentTeam, 'id' | 'created_at' | 'is_official'>
  ): AgentTeam
  updateTeam(teamId: string, patch: Partial<AgentTeam>): void
  setArenaGoal(goal: string): void
  setArenaMode(mode: TeamCollaborationMode): void
  setArenaSpeed(speed: number): void
  setArenaRequireApproval(v: boolean): void
  setArenaTokenBudget(budget: number): void
  selectArenaAgent(agentId: string | null): void
  startArenaRun(): void
  pauseArenaRun(): void
  resumeArenaRun(): void
  terminateArenaRun(): void
  approveArenaStep(comment?: string): void
  rejectArenaStep(comment?: string): void
  resetArenaRun(): void
  injectArenaChaos(agentId: string, faultType: ChaosFaultType): void
  hotSwapArenaModel(agentId: string, modelId: string): void
  injectArenaDirective(text: string, stance?: string): void
  scrubArenaTimeline(seq: number | null): void
  forkAndReplayFromSeq(
    seq: number,
    options?: {
      modelOverride?: string
      directive?: string
      faultType?: ChaosFaultType | null
    }
  ): void
  clearForkComparison(): void
  launchChaosDemo(): void
  setArenaCrisisPressure(v: boolean): void
  resolveArenaCrisis(crisisId: string, actionId: string): void
  continuePastArenaCrises(): void
  saveArenaCheckpoint(): void
  rollbackArenaToCheckpoint(): void
  applyForkTradeoffPreset(seq: number, preset: ForkTradeoffPreset): void

  // Strategy Lab, What-if Simulation & Head-to-Head Live Race
  strategyGoal: string
  strategyTeamId: string
  selectedStrategies: StrategyType[]
  whatIfTokenBudget: number
  whatIfModelOverride: string
  whatIfTemperature: number
  strategyRunning: boolean
  currentComparison: StrategyExperimentRecord | null
  strategyHistory: StrategyExperimentRecord[]
  savedBestStrategies: SavedBestStrategy[]
  strategyRace: StrategyRaceState
  raceCrisis: RaceCrisisEvent | null
  raceLaneATradeoff: RaceTradeoffChoice
  raceLaneBTradeoff: RaceTradeoffChoice
  setStrategyGoal(goal: string): void
  setStrategyTeamId(teamId: string): void
  toggleStrategySelection(s: StrategyType): void
  setWhatIfParams(patch: {
    tokenBudget?: number
    modelOverride?: string
    temperature?: number
  }): void
  runStrategyComparison(): Promise<void>
  cloneExperimentForWhatIf(expId: string): void
  saveBestStrategy(expId: string, strategy: StrategyType): void
  setRaceLaneConfig(lane: RaceLaneId, patch: Partial<RaceLaneConfig>): void
  setRaceTradeoff(lane: RaceLaneId, choice: RaceTradeoffChoice): void
  startStrategyRace(): Promise<void>
  resetStrategyRace(): void

  // Playable Missions, History, Discovery, Challenges, Achievements & Collections
  activeMission: ActiveMissionState | null
  unlockedRewardIds: string[]
  startMission(challengeId: string): void
  abandonMission(): void
  evaluateActiveMission(): void
  recentRuns: ArenaRunRecord[]
  challenges: ChallengeItem[]
  achievements: AchievementItem[]
  collections: PlaygroundCollections
  discoveryItems: DiscoveryFeaturedItem[]
  toggleCollection(kind: keyof PlaygroundCollections, id: string): void
  launchChallenge(challengeId: string): void
  launchDiscoveryItem(itemId: string): void
  recordPlaygroundMetric(event: string, meta?: Record<string, unknown>): void
}

export const PLAYGROUND_STORE_KEY: InjectionKey<PlaygroundStore> =
  Symbol('PlaygroundStore')

export function usePlaygroundStore(): PlaygroundStore {
  const store = inject(PLAYGROUND_STORE_KEY)
  if (!store) {
    throw new Error(
      'PlaygroundStore is not provided in the current Vue component tree.'
    )
  }
  return store
}
