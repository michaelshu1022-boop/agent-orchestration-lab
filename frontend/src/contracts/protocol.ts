export type TaskType =
  | 'research'
  | 'code'
  | 'analysis'
  | 'writing'
  | 'review'
  | 'planning'

export type TaskComplexity = 'low' | 'medium' | 'high'

export type PlanSource = 'mock' | 'llm'

export type TaskStatus =
  | 'pending'
  | 'waiting'
  | 'ready'
  | 'running'
  | 'completed'
  | 'failed'
  | 'retrying'
  | 'skipped'

export type RoutingPolicy = 'balanced' | 'quality' | 'cost' | 'speed'

export interface TaskNode {
  id: string
  title: string
  description: string
  task_type: TaskType
  complexity: TaskComplexity
  depends_on: string[]
  agent_id: string
  model_id: string
  route_reason: string
}

export interface Plan {
  plan_id: string
  goal: string
  source: PlanSource
  tasks: TaskNode[]
}

export interface AgentSpec {
  id: string
  name: string
  role: string
  description: string
  enabled: boolean
  specialties: TaskType[]
  allowed_models: string[]
  max_concurrency?: number
}

export interface ModelSpec {
  id: string
  name: string
  provider: string
  base_url?: string
  requires_api_key: boolean
  configured: boolean
  speed_tier: 'fast' | 'medium' | 'slow'
  quality_tier: 'standard' | 'high' | 'frontier'
  input_cost_per_1m_usd: number
  output_cost_per_1m_usd: number
  context_window?: number
  pricing_note: string
  enabled?: boolean
}

export interface FailureInjection {
  task_id: string
  fail_on_attempt: number
  error_message?: string
}

export interface RunConfig {
  agents: AgentSpec[]
  models: ModelSpec[]
  routing_policy: RoutingPolicy
  speed: number
  seed: number
  failure_injection: FailureInjection[]
  max_retries?: number
  force_eval_fail_once?: boolean
}

export type RunEventType =
  | 'run_started'
  | 'plan_ready'
  | 'task_ready'
  | 'task_waiting'
  | 'task_dispatched'
  | 'task_started'
  | 'task_token'
  | 'task_completed'
  | 'task_failed'
  | 'task_retry'
  | 'task_skipped'
  | 'agent_routed'
  | 'aggregation_started'
  | 'aggregation_completed'
  | 'evaluation_started'
  | 'evaluation_completed'
  | 'evaluation_failed'
  | 'replan'
  | 'task_inserted'
  | 'run_paused'
  | 'run_resumed'
  | 'run_completed'
  | 'run_failed'
  | 'log'

export interface RunEvent<TPayload = Record<string, unknown>> {
  seq: number
  run_id: string
  ts: number
  type: RunEventType
  task_id?: string | null
  agent_id?: string | null
  model_id?: string | null
  payload: TPayload
}

export interface TaskCompletedPayload {
  input: string
  output: string
  latency_ms: number
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  cost_usd: number
  cost_is_estimate: boolean
  attempt: number
}

export interface EvaluationCheck {
  name: string
  passed: boolean
  detail: string
  weight?: number
  score?: number
}

export interface EvaluationPayload {
  score: number
  passed: boolean
  checks: EvaluationCheck[]
  feedback: string
  iteration?: number
}

export interface AggregationSection {
  task_id: string
  title: string
  agent_id: string
  model_id: string
  order: number
  content: string
}

export interface AggregationPayload {
  summary: string
  merged_output: string
  sections: AggregationSection[]
  source_task_ids: string[]
}

export interface ReplanPayload {
  reason: string
  strategy?: string
  inserted_tasks: TaskNode[]
  updated_plan?: Plan
}

export type LogComponent =
  | 'planner'
  | 'router'
  | 'scheduler'
  | 'worker'
  | 'aggregator'
  | 'evaluator'
  | 'system'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface LogPayload {
  level: LogLevel
  message: string
  component: LogComponent
  meta?: Record<string, unknown>
}

export type WsCommand =
  | { cmd: 'start'; plan: Plan; config: RunConfig }
  | { cmd: 'pause' }
  | { cmd: 'resume' }
  | { cmd: 'step' }
  | { cmd: 'retry'; task_id: string }
  | { cmd: 'insert_task'; task: TaskNode; depends_on: string[] }
  | { cmd: 'reset' }

export interface ProviderStatus {
  name: string
  configured: boolean
  base_url?: string
  models?: string[]
}

export interface HealthResponse {
  status: string
  mode: 'mock' | 'llm'
  providers: Array<ProviderStatus | string>
}

export interface DecomposeRequest {
  goal: string
  mode?: 'auto' | 'mock' | 'llm'
  seed?: number
}

export interface PresetScenario {
  id: string
  title: string
  category: string
  description: string
  goal: string
  seed: number
  recommended_policy?: RoutingPolicy
  force_eval_fail_once?: boolean
  failure_injection?: FailureInjection[]
  plan: Plan
}
