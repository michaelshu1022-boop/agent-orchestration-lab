import { inject, type InjectionKey } from 'vue'
import type { EngineKind } from './engine'
import type {
  AgentSpec,
  AggregationPayload,
  EvaluationPayload,
  FailureInjection,
  ModelSpec,
  Plan,
  PresetScenario,
  RoutingPolicy,
  RunEvent,
  TaskNode,
  TaskStatus,
} from './protocol'

export type AppModuleId =
  | 'dashboard'
  | 'arena'
  | 'strategy'
  | 'workshop'
  | 'discovery'
  | 'architecture'
  | 'decomposition'
  | 'scheduler'
  | 'execution'
  | 'evaluation'
  | 'persistent'
  | 'learning'

export type RunStatus = 'idle' | 'running' | 'paused' | 'completed' | 'failed'

export interface TaskRuntimeState {
  task_id: string
  status: TaskStatus
  attempt: number
  agent_id: string
  model_id: string
  waiting_on: string[]
  input?: string
  output?: string
  latency_ms?: number
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
  cost_usd?: number
  cost_is_estimate?: boolean
  error?: string
  started_at?: number
  completed_at?: number
}

export interface RunMetrics {
  completedCount: number
  failedCount: number
  runningCount: number
  totalTasks: number
  totalTokens: number
  totalLatencyMs: number
  totalCostUsd: number
  maxParallelism: number
}

export interface MissionDefinition {
  id: string
  order: number
  title: string
  module: AppModuleId
  summary: string
  concept: string
  scenario: string
  objective: string
  triggerAction: string
}

export interface LabStore {
  // Navigation
  activeModule: AppModuleId
  setActiveModule(module: AppModuleId): void

  // Engine & Backend connection
  engineKind: EngineKind
  backendUrl: string
  backendConnected: boolean
  backendStatusMessage: string
  connectBackend(url: string): Promise<boolean>
  disconnectBackend(): void

  // Plans & Presets
  presets: PresetScenario[]
  currentGoal: string
  currentPlan: Plan | null
  selectedTaskId: string | null
  isDecomposing: boolean
  decomposeGoal(goal: string): Promise<Plan | null>
  loadPreset(presetId: string): void
  updatePlan(plan: Plan): void
  selectTask(taskId: string | null): void

  // Scheduler & Routing config
  agents: AgentSpec[]
  models: ModelSpec[]
  routingPolicy: RoutingPolicy
  speed: number
  seed: number
  failureInjections: FailureInjection[]
  forceEvalFailOnce: boolean
  setRoutingPolicy(policy: RoutingPolicy): void
  updateAgent(agentId: string, patch: Partial<AgentSpec>): void
  updateModel(modelId: string, patch: Partial<ModelSpec>): void
  setSpeed(speed: number): void
  setSeed(seed: number): void
  setFailureInjections(injections: FailureInjection[]): void
  setForceEvalFailOnce(enabled: boolean): void
  recomputeRouting(): void

  // Execution state
  runStatus: RunStatus
  runId: string | null
  events: RunEvent[]
  taskStates: Record<string, TaskRuntimeState>
  aggregation: AggregationPayload | null
  evaluations: EvaluationPayload[]
  metrics: RunMetrics
  startRun(): void
  pauseRun(): void
  resumeRun(): void
  stepRun(): void
  retryTask(taskId: string): void
  insertDynamicTask(task: TaskNode, dependsOn: string[]): void
  resetRun(): void

  // Drawers
  inspectorOpen: boolean
  settingsOpen: boolean
  setInspectorOpen(open: boolean): void
  setSettingsOpen(open: boolean): void

  // Guided Learning Missions
  missions: MissionDefinition[]
  completedMissionIds: string[]
  recordAction(action: string, meta?: Record<string, unknown>): void
  resetMissionProgress(): void
}

export const LAB_STORE_KEY: InjectionKey<LabStore> = Symbol('LabStore')

export function useLabStore(): LabStore {
  const store = inject(LAB_STORE_KEY)
  if (!store) {
    throw new Error('LabStore is not provided in the current Vue component tree.')
  }
  return store
}
