import { inject, type InjectionKey } from 'vue'
import type { EngineKind } from './engine'

export type PersistentStage =
  | 'goal'
  | 'planning'
  | 'execution'
  | 'verification'
  | 'reflection'
  | 'replanning'

export type PersistentRole =
  | 'planner'
  | 'executor'
  | 'evaluator'
  | 'memory'
  | 'checkpoint'
  | 'loop_controller'

export type PersistentRunStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'awaiting_approval'
  | 'recovering'
  | 'completed'
  | 'max_iterations'
  | 'budget_exhausted'
  | 'timeout'
  | 'user_terminated'
  | 'failed'

export type PersistentFaultType =
  | 'tool_failure'
  | 'model_timeout'
  | 'task_interrupted'

export type PersistentSubtaskStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'failed'
  | 'skipped'

export interface PersistentSubtask {
  id: string
  title: string
  status: PersistentSubtaskStatus
  notes: string
}

export interface ToolCallRecord {
  id: string
  tool_name: string
  arguments: Record<string, unknown>
  status: 'success' | 'failed' | 'timeout' | 'retried'
  output: string
  duration_ms: number
  attempt: number
  error?: string | null
}

export interface PersistentVerificationCheck {
  name: string
  passed: boolean
  detail: string
}

export type MemoryEntryKind =
  | 'observation'
  | 'lesson'
  | 'user_guidance'
  | 'plan_change'
  | 'recovery'

export interface MemoryEntry {
  id: string
  iteration: number
  kind: MemoryEntryKind
  content: string
  ts: number
}

export interface PendingApproval {
  approval_id: string
  iteration: number
  action_title: string
  action_detail: string
  risk_level: 'medium' | 'high'
  status: 'pending' | 'approved' | 'rejected'
  comment?: string
}

export interface PersistentFaultInjection {
  iteration: number
  fault_type: PersistentFaultType
  detail?: string
}

export interface PersistentFaultRecovery {
  fault_type: PersistentFaultType
  checkpoint_id: string
  summary: string
}

export interface IterationRecord {
  iteration: number
  stages: PersistentStage[]
  plan_snapshot: PersistentSubtask[]
  action_summary: string
  tool_calls: ToolCallRecord[]
  verification_passed: boolean
  verification_checks: PersistentVerificationCheck[]
  verification_score: number
  reflection: string
  replan_summary: string
  fault_recovered?: PersistentFaultRecovery | null
  checkpoint_id?: string | null
  tokens_used: number
  duration_ms: number
  state_changes: string[]
  ts: number
}

export interface CheckpointSnapshot {
  checkpoint_id: string
  run_id: string
  iteration: number
  stage: PersistentStage
  reason: string
  tokens_used: number
  elapsed_ms: number
  plan: PersistentSubtask[]
  memory_count: number
  created_at: number
}

export interface PersistentRunConfig {
  goal: string
  preset_id?: string | null
  max_duration_sec: number
  max_iterations: number
  token_budget: number
  speed: number
  require_approval: boolean
  inject_faults: PersistentFaultInjection[]
  mode: 'mock' | 'llm'
}

export interface PersistentRunState {
  run_id: string
  status: PersistentRunStatus
  exit_reason: string
  current_stage: PersistentStage
  current_role: PersistentRole
  iteration: number
  config: PersistentRunConfig
  plan: PersistentSubtask[]
  iterations: IterationRecord[]
  memory: MemoryEntry[]
  checkpoints: CheckpointSnapshot[]
  pending_approval: PendingApproval | null
  tokens_used: number
  elapsed_ms: number
  success_count: number
  failure_count: number
  retry_count: number
  created_at: number
  updated_at: number
}

export type PersistentEventType =
  | 'run_started'
  | 'stage_changed'
  | 'plan_updated'
  | 'tool_called'
  | 'verification_done'
  | 'reflection_done'
  | 'replan_done'
  | 'fault_detected'
  | 'checkpoint_saved'
  | 'checkpoint_restored'
  | 'approval_requested'
  | 'approval_resolved'
  | 'guidance_added'
  | 'iteration_completed'
  | 'run_paused'
  | 'run_resumed'
  | 'run_ended'
  | 'log'

export interface PersistentEvent<TPayload = Record<string, unknown>> {
  seq: number
  run_id: string
  ts: number
  type: PersistentEventType
  stage: PersistentStage
  role: PersistentRole
  iteration: number
  payload: TPayload
}

export interface PersistentPreset {
  id: string
  title: string
  category: string
  description: string
  goal: string
  recommended_config: PersistentRunConfig
}

export interface PersistentLogItem {
  seq: number
  ts: number
  iteration: number
  stage: PersistentStage
  role: PersistentRole
  level: 'info' | 'warn' | 'error'
  message: string
}

export type PersistentWsCommand =
  | { cmd: 'start'; config: PersistentRunConfig }
  | { cmd: 'pause' }
  | { cmd: 'resume' }
  | { cmd: 'terminate'; reason?: string }
  | { cmd: 'approve'; approval_id?: string; comment?: string }
  | { cmd: 'reject'; approval_id?: string; comment?: string }
  | { cmd: 'update_plan'; plan: PersistentSubtask[] }
  | { cmd: 'inject_guidance'; content: string }
  | { cmd: 'inject_fault'; fault_type: PersistentFaultType; detail?: string }
  | { cmd: 'restore_checkpoint'; checkpoint_id: string }
  | { cmd: 'reset' }

export interface PersistentStore {
  presets: PersistentPreset[]
  activePresetId: string
  config: PersistentRunConfig
  runId: string | null
  status: PersistentRunStatus
  exitReason: string
  currentStage: PersistentStage
  currentRole: PersistentRole
  iteration: number
  plan: PersistentSubtask[]
  iterations: IterationRecord[]
  selectedIteration: number | null
  selectedStage: PersistentStage
  memory: MemoryEntry[]
  checkpoints: CheckpointSnapshot[]
  pendingApproval: PendingApproval | null
  events: PersistentEvent[]
  logs: PersistentLogItem[]
  tokensUsed: number
  elapsedMs: number
  successCount: number
  failureCount: number
  retryCount: number
  engineKind: EngineKind

  loadPreset(presetId: string): void
  updateConfig(patch: Partial<PersistentRunConfig>): void
  startRun(): void
  pauseRun(): void
  resumeRun(): void
  terminateRun(reason?: string): void
  resetRun(): void
  approveAction(comment?: string): void
  rejectAction(comment?: string): void
  updatePlanSubtask(id: string, patch: Partial<PersistentSubtask>): void
  addPlanSubtask(title: string): void
  removePlanSubtask(id: string): void
  injectGuidance(content: string): void
  triggerFault(faultType: PersistentFaultType): void
  restoreCheckpoint(checkpointId: string): void
  selectIteration(iteration: number | null): void
  selectStage(stage: PersistentStage): void
}

export const PERSISTENT_STORE_KEY: InjectionKey<PersistentStore> =
  Symbol('PersistentStore')

export function usePersistentStore(): PersistentStore {
  const store = inject(PERSISTENT_STORE_KEY)
  if (!store) {
    throw new Error(
      'PersistentStore is not provided in the current Vue component tree.'
    )
  }
  return store
}
