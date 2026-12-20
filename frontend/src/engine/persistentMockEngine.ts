import type {
  CheckpointSnapshot,
  IterationRecord,
  MemoryEntry,
  PendingApproval,
  PersistentEvent,
  PersistentEventType,
  PersistentFaultInjection,
  PersistentFaultRecovery,
  PersistentFaultType,
  PersistentRole,
  PersistentRunConfig,
  PersistentRunStatus,
  PersistentStage,
  PersistentSubtask,
  ToolCallRecord,
} from '@/contracts'
import { deepClone } from './clone'
import {
  buildCustomGoalBundle,
  getPersistentBundleById,
  type PersistentRoundScript,
  type PersistentScenarioBundle,
} from './persistentPresets'

export interface PersistentEngineInterface {
  readonly kind: 'mock-browser' | 'live-backend'
  start(config: PersistentRunConfig, initialPlan?: PersistentSubtask[]): void
  pause(): void
  resume(): void
  terminate(reason?: string): void
  approve(comment?: string): void
  reject(comment?: string): void
  updatePlan(plan: PersistentSubtask[]): void
  injectGuidance(content: string): void
  triggerFault(faultType: PersistentFaultType, detail?: string): void
  restoreCheckpoint(checkpointId: string, snapshot?: CheckpointSnapshot): void
  reset(): void
  onEvent(cb: (event: PersistentEvent) => void): () => void
  dispose(): void
}

const FAULT_LABELS: Record<PersistentFaultType, string> = {
  tool_failure: '工具调用失败',
  model_timeout: '模型推理超时',
  task_interrupted: '工作节点任务中断',
}

interface ActiveIterationDraft {
  iteration: number
  script: PersistentRoundScript
  stages: PersistentStage[]
  toolCalls: ToolCallRecord[]
  faultRecovered: PersistentFaultRecovery | null
  stateChanges: string[]
  startedAtMs: number
  approvalRejectedComment: string | null
  pendingManualFault: PersistentFaultInjection | null
}

export class PersistentMockEngine implements PersistentEngineInterface {
  readonly kind = 'mock-browser' as const

  private listeners = new Set<(event: PersistentEvent) => void>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private nextAction: (() => void) | null = null

  private runId = ''
  private seq = 0
  private status: PersistentRunStatus = 'idle'
  private config: PersistentRunConfig | null = null
  private bundle: PersistentScenarioBundle | null = null
  private currentStage: PersistentStage = 'goal'
  private currentRole: PersistentRole = 'loop_controller'
  private iteration = 0
  private plan: PersistentSubtask[] = []
  private memory: MemoryEntry[] = []
  private checkpoints: CheckpointSnapshot[] = []
  private pendingApproval: PendingApproval | null = null
  private queuedFaults: PersistentFaultInjection[] = []
  private latestGuidance: string | null = null

  private tokensUsed = 0
  private elapsedMs = 0
  private runStartedWallMs = 0
  private pausedWallMs = 0
  private successCount = 0
  private failureCount = 0
  private retryCount = 0
  private checkpointSeq = 0
  private memorySeq = 0
  private activeDraft: ActiveIterationDraft | null = null

  onEvent(cb: (event: PersistentEvent) => void): () => void {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }

  /**
   * Hydrate internal engine state from persisted localStorage state so
   * `resume()` or `restoreCheckpoint()` works seamlessly after a browser refresh.
   */
  hydrate(snapshot: {
    runId: string | null
    config: PersistentRunConfig
    status: PersistentRunStatus
    iteration: number
    plan: PersistentSubtask[]
    memory: MemoryEntry[]
    checkpoints: CheckpointSnapshot[]
    tokensUsed: number
    elapsedMs: number
    successCount: number
    failureCount: number
    retryCount: number
  }): void {
    this.clearTimer()
    this.runId = snapshot.runId || `prun_${Date.now().toString(36)}`
    this.config = deepClone(snapshot.config)
    this.bundle = this.resolveBundle(this.config)
    this.status = snapshot.status
    this.iteration = snapshot.iteration
    this.plan = deepClone(snapshot.plan)
    this.memory = deepClone(snapshot.memory)
    this.checkpoints = deepClone(snapshot.checkpoints)
    this.tokensUsed = snapshot.tokensUsed
    this.elapsedMs = snapshot.elapsedMs
    this.successCount = snapshot.successCount
    this.failureCount = snapshot.failureCount
    this.retryCount = snapshot.retryCount
    this.checkpointSeq = this.checkpoints.length
    this.memorySeq = this.memory.length
    this.runStartedWallMs = Date.now() - this.elapsedMs
    this.queuedFaults = deepClone(this.config.inject_faults ?? []).filter(
      (f) => f.iteration > this.iteration
    )
    this.activeDraft = null
    this.pendingApproval = null
    this.nextAction = () => this.beginNextIteration()
  }

  start(config: PersistentRunConfig, initialPlan?: PersistentSubtask[]): void {
    this.clearTimer()
    this.seq = 0
    this.checkpointSeq = 0
    this.memorySeq = 0
    this.iteration = 0
    this.tokensUsed = 0
    this.elapsedMs = 0
    this.successCount = 0
    this.failureCount = 0
    this.retryCount = 0
    this.memory = []
    this.checkpoints = []
    this.pendingApproval = null
    this.activeDraft = null
    this.latestGuidance = null

    this.config = deepClone(config)
    this.bundle = this.resolveBundle(this.config)
    this.runId = `prun_${Date.now().toString(36)}`
    this.runStartedWallMs = Date.now()
    this.pausedWallMs = 0
    this.queuedFaults = deepClone(this.config.inject_faults ?? [])
    this.plan =
      initialPlan && initialPlan.length > 0
        ? deepClone(initialPlan)
        : deepClone(this.bundle.initial_plan)

    this.status = 'running'
    this.currentStage = 'goal'
    this.currentRole = 'loop_controller'

    this.emit('run_started', 'goal', 'loop_controller', 0, {
      config: deepClone(this.config),
      plan: deepClone(this.plan),
    })

    this.emitLog(
      'goal',
      'loop_controller',
      0,
      'info',
      `启动持续执行循环：目标「${this.config.goal}」，上限 ${this.config.max_iterations} 轮 / ${this.config.token_budget} tokens / ${this.config.max_duration_sec}s。`
    )

    this.emit('stage_changed', 'goal', 'loop_controller', 0, {
      from_stage: 'goal',
      to_stage: 'goal',
      summary: '目标校验与预算边界初始化完成',
    })

    this.saveCheckpointInternal('goal', '初始化任务目标与初始计划基线')

    this.schedule(260, () => this.beginNextIteration())
  }

  pause(): void {
    if (this.status !== 'running' && this.status !== 'recovering') return
    this.clearTimer()
    this.status = 'paused'
    this.pausedWallMs = Date.now()
    this.emit('run_paused', this.currentStage, 'loop_controller', this.iteration, {
      reason: '用户手动暂停持续执行循环',
      elapsed_ms: this.elapsedMs,
    })
    this.emitLog(
      this.currentStage,
      'loop_controller',
      this.iteration,
      'warn',
      '持续执行已暂停，可检查状态、修改计划、注入指导或点击「恢复」继续。'
    )
  }

  resume(): void {
    if (this.status !== 'paused') return
    if (this.pausedWallMs > 0) {
      // Do not penalize timeout clock while paused
      this.runStartedWallMs += Date.now() - this.pausedWallMs
      this.pausedWallMs = 0
    }
    this.status = 'running'
    this.emit('run_resumed', this.currentStage, 'loop_controller', this.iteration, {
      reason: '用户恢复持续执行循环',
    })
    this.emitLog(
      this.currentStage,
      'loop_controller',
      this.iteration,
      'info',
      '持续执行已恢复，继续推进当前阶段。'
    )

    const action = this.nextAction ?? (() => this.beginNextIteration())
    this.schedule(160, action)
  }

  terminate(reason = '用户主动强制终止持续执行任务'): void {
    if (
      this.status === 'idle' ||
      this.status === 'completed' ||
      this.status === 'user_terminated' ||
      this.status === 'max_iterations' ||
      this.status === 'budget_exhausted' ||
      this.status === 'timeout'
    ) {
      return
    }
    this.clearTimer()
    this.nextAction = null
    if (this.pendingApproval && this.pendingApproval.status === 'pending') {
      this.pendingApproval.status = 'rejected'
      this.pendingApproval.comment = reason
      this.emit('approval_resolved', this.currentStage, 'loop_controller', this.iteration, {
        approval: deepClone(this.pendingApproval),
      })
      this.pendingApproval = null
    }
    this.updateElapsed()
    this.saveCheckpointInternal(this.currentStage, '用户强制终止前自动保存状态快照')
    this.finishRun('user_terminated', reason)
  }

  approve(comment = ''): void {
    if (this.status !== 'awaiting_approval' || !this.pendingApproval) return
    const approval = this.pendingApproval
    approval.status = 'approved'
    approval.comment = comment.trim()
    this.pendingApproval = null

    if (this.pausedWallMs > 0) {
      this.runStartedWallMs += Date.now() - this.pausedWallMs
      this.pausedWallMs = 0
    }

    this.status = 'running'
    this.emit('approval_resolved', 'execution', 'loop_controller', this.iteration, {
      approval: deepClone(approval),
    })

    const note = approval.comment
      ? `人工审批通过「${approval.action_title}」，备注：${approval.comment}`
      : `人工审批通过「${approval.action_title}」，放行关键执行操作。`
    this.addMemory('user_guidance', note)
    this.emitLog('execution', 'loop_controller', this.iteration, 'info', note)
    this.activeDraft?.stateChanges.push(`人工审批通过：${approval.action_title}`)

    this.schedule(220, () => this.runExecutionTools())
  }

  reject(comment = ''): void {
    if (this.status !== 'awaiting_approval' || !this.pendingApproval) return
    const approval = this.pendingApproval
    approval.status = 'rejected'
    approval.comment = comment.trim() || '人工拒绝当前高风险操作，要求调整方案'
    this.pendingApproval = null

    if (this.pausedWallMs > 0) {
      this.runStartedWallMs += Date.now() - this.pausedWallMs
      this.pausedWallMs = 0
    }

    this.status = 'running'
    this.emit('approval_resolved', 'execution', 'loop_controller', this.iteration, {
      approval: deepClone(approval),
    })

    const note = `人工拒绝「${approval.action_title}」：${approval.comment}`
    this.addMemory('user_guidance', note)
    this.emitLog('execution', 'loop_controller', this.iteration, 'warn', note)

    if (this.activeDraft) {
      this.activeDraft.approvalRejectedComment = approval.comment
      this.activeDraft.stateChanges.push(`人工拒绝关键操作，转入反思与计划重排：${approval.comment}`)
    }

    this.schedule(240, () => this.runVerificationStage())
  }

  updatePlan(plan: PersistentSubtask[]): void {
    this.plan = deepClone(plan)
    this.emit('plan_updated', this.currentStage, 'planner', this.iteration, {
      plan: deepClone(this.plan),
      source: 'user',
    })
    const msg = `人工调整当前计划（共 ${this.plan.length} 个子任务）`
    this.addMemory('plan_change', msg)
    this.activeDraft?.stateChanges.push(msg)
    this.emitLog(this.currentStage, 'planner', this.iteration, 'info', msg)
  }

  injectGuidance(content: string): void {
    const trimmed = content.trim()
    if (!trimmed) return
    this.latestGuidance = trimmed
    const entry = this.addMemory('user_guidance', trimmed)
    this.emit('guidance_added', this.currentStage, 'memory', this.iteration, {
      entry: deepClone(entry),
      content: trimmed,
    })
    this.activeDraft?.stateChanges.push(`注入人工补充信息：${trimmed}`)
    this.emitLog(
      this.currentStage,
      'memory',
      this.iteration,
      'info',
      `已写入 Memory 人工指导：「${trimmed}」，将在本轮/下轮规划与反思中采纳。`
    )
  }

  triggerFault(faultType: PersistentFaultType, detail?: string): void {
    const msg =
      detail?.trim() ||
      `手动触发「${FAULT_LABELS[faultType]}」故障，用于验证检查点保存与自动恢复闭环`
    const targetIteration = Math.max(1, this.iteration || 1)
    const rule: PersistentFaultInjection = {
      iteration: targetIteration,
      fault_type: faultType,
      detail: msg,
    }

    if (this.activeDraft && this.currentStage === 'execution' && !this.activeDraft.faultRecovered) {
      this.activeDraft.pendingManualFault = rule
    } else {
      this.queuedFaults.push({
        iteration: this.iteration + 1,
        fault_type: faultType,
        detail: msg,
      })
    }

    this.emitLog(
      this.currentStage,
      'checkpoint',
      this.iteration,
      'warn',
      `已排入故障注入：${FAULT_LABELS[faultType]}（将在最近一次执行阶段触发检查点落盘与恢复）。`
    )
  }

  restoreCheckpoint(checkpointId: string, externalSnapshot?: CheckpointSnapshot): void {
    const found =
      this.checkpoints.find((c) => c.checkpoint_id === checkpointId) ?? externalSnapshot
    if (!found) return

    this.clearTimer()
    this.pendingApproval = null
    this.activeDraft = null
    this.iteration = found.iteration
    this.currentStage = found.stage
    this.currentRole = 'checkpoint'
    this.plan = deepClone(found.plan)
    this.tokensUsed = found.tokens_used
    this.elapsedMs = found.elapsed_ms
    this.runStartedWallMs = Date.now() - this.elapsedMs
    this.pausedWallMs = Date.now()
    this.status = 'paused'
    this.nextAction = () => this.beginNextIteration()

    const msg = `已从检查点 ${found.checkpoint_id}（第 ${found.iteration} 轮 · ${found.stage}）恢复计划与预算状态，可点击「恢复」继续执行。`
    this.addMemory('recovery', msg)
    this.emit('checkpoint_restored', found.stage, 'checkpoint', found.iteration, {
      checkpoint: deepClone(found),
      plan: deepClone(this.plan),
      tokens_used: this.tokensUsed,
      elapsed_ms: this.elapsedMs,
      reason: msg,
    })
    this.emitLog(found.stage, 'checkpoint', found.iteration, 'info', msg)
  }

  reset(): void {
    this.clearTimer()
    this.nextAction = null
    this.status = 'idle'
    this.runId = ''
    this.seq = 0
    this.iteration = 0
    this.currentStage = 'goal'
    this.currentRole = 'loop_controller'
    this.tokensUsed = 0
    this.elapsedMs = 0
    this.successCount = 0
    this.failureCount = 0
    this.retryCount = 0
    this.memory = []
    this.checkpoints = []
    this.pendingApproval = null
    this.activeDraft = null
    this.queuedFaults = []
    this.latestGuidance = null
  }

  dispose(): void {
    this.reset()
    this.listeners.clear()
  }

  // -------------------------------------------------------------------------
  // Persistent Execution Loop Stages
  // -------------------------------------------------------------------------

  private resolveBundle(config: PersistentRunConfig): PersistentScenarioBundle {
    if (config.preset_id) {
      const presetBundle = getPersistentBundleById(config.preset_id)
      if (presetBundle && presetBundle.preset.goal === config.goal.trim()) {
        return presetBundle
      }
    }
    return buildCustomGoalBundle(config.goal, config.require_approval)
  }

  private getRoundScript(roundNumber: number): PersistentRoundScript {
    const bundle = this.bundle ?? buildCustomGoalBundle(this.config?.goal ?? '', false)
    const idx = Math.min(roundNumber - 1, bundle.rounds.length - 1)
    return deepClone(bundle.rounds[Math.max(0, idx)]!)
  }

  private updateElapsed(): void {
    if (this.runStartedWallMs > 0) {
      this.elapsedMs = Math.max(this.elapsedMs, Date.now() - this.runStartedWallMs)
    }
  }

  private checkExitGuardBeforeIteration(): boolean {
    if (!this.config) return true
    this.updateElapsed()

    if (this.elapsedMs >= this.config.max_duration_sec * 1000) {
      this.saveCheckpointInternal(this.currentStage, '达到最大执行时长前保存最终快照')
      this.finishRun(
        'timeout',
        `达到执行时长上限（${this.config.max_duration_sec}s），Loop Controller 安全退出并保留检查点。`
      )
      return true
    }

    if (this.tokensUsed >= this.config.token_budget) {
      this.saveCheckpointInternal(this.currentStage, '达到 Token 预算上限前保存最终快照')
      this.finishRun(
        'budget_exhausted',
        `Token 消耗（${this.tokensUsed}）已达到预算上限（${this.config.token_budget}），Loop Controller 主动熔断停止。`
      )
      return true
    }

    if (this.iteration >= this.config.max_iterations) {
      this.saveCheckpointInternal(this.currentStage, '达到最大迭代轮次保存最终快照')
      this.finishRun(
        'max_iterations',
        `已达到最大迭代轮次上限（${this.config.max_iterations} 轮），未在限定轮次内全部收敛，安全停止。`
      )
      return true
    }

    return false
  }

  private beginNextIteration(): void {
    if (this.status !== 'running' || !this.config) return
    if (this.checkExitGuardBeforeIteration()) return

    this.iteration += 1
    const script = this.getRoundScript(this.iteration)

    this.activeDraft = {
      iteration: this.iteration,
      script,
      stages: ['planning'],
      toolCalls: [],
      faultRecovered: null,
      stateChanges: [],
      startedAtMs: Date.now(),
      approvalRejectedComment: null,
      pendingManualFault: null,
    }

    // Stage 1: Planning
    this.transitionStage('planning', 'planner', `第 ${this.iteration} 轮规划：确定本轮执行行动与子任务目标`)

    // Mark next pending subtask as in_progress if none is active
    const hasInProgress = this.plan.some((s) => s.status === 'in_progress')
    if (!hasInProgress) {
      const nextPending = this.plan.find((s) => s.status === 'pending')
      if (nextPending) {
        nextPending.status = 'in_progress'
        this.activeDraft.stateChanges.push(`启动子任务 ${nextPending.id}「${nextPending.title}」`)
      }
    }

    if (this.latestGuidance) {
      this.activeDraft.stateChanges.push(`已吸收人工指导：「${this.latestGuidance}」`)
    }

    this.emit('plan_updated', 'planning', 'planner', this.iteration, {
      plan: deepClone(this.plan),
      source: 'planner',
    })
    this.emitLog(
      'planning',
      'planner',
      this.iteration,
      'info',
      `第 ${this.iteration} 轮规划完成：${script.action_summary}`
    )

    this.schedule(360, () => this.runExecutionStage())
  }

  private runExecutionStage(): void {
    if (this.status !== 'running' || !this.config || !this.activeDraft) return
    const draft = this.activeDraft
    draft.stages.push('execution')
    this.transitionStage('execution', 'executor', `第 ${this.iteration} 轮执行：调用工具并推进当前子任务`)

    // Check if an approval gate is required before executing this round's actions
    if (this.config.require_approval && draft.script.approval_gate) {
      const gate = draft.script.approval_gate
      const approval: PendingApproval = {
        approval_id: `apr_${this.runId}_${this.iteration}`,
        iteration: this.iteration,
        action_title: gate.action_title,
        action_detail: gate.action_detail,
        risk_level: gate.risk_level,
        status: 'pending',
        comment: '',
      }
      this.pendingApproval = approval
      this.status = 'awaiting_approval'
      this.pausedWallMs = Date.now()
      this.nextAction = () => this.runExecutionTools()

      this.emit('approval_requested', 'execution', 'loop_controller', this.iteration, {
        approval: deepClone(approval),
      })
      this.emitLog(
        'execution',
        'loop_controller',
        this.iteration,
        'warn',
        `触发人工介入审批门控（${gate.risk_level.toUpperCase()}）：${gate.action_title}`
      )
      return
    }

    this.schedule(260, () => this.runExecutionTools())
  }

  private runExecutionTools(): void {
    if (this.status !== 'running' || !this.config || !this.activeDraft) return
    const draft = this.activeDraft

    // Check for scheduled or manually triggered fault on this iteration
    const faultIdx = this.queuedFaults.findIndex((f) => f.iteration === this.iteration)
    const activeFault =
      draft.pendingManualFault ?? (faultIdx >= 0 ? this.queuedFaults.splice(faultIdx, 1)[0] : null)
    draft.pendingManualFault = null

    if (activeFault && !draft.faultRecovered) {
      this.handleFaultAndRecover(activeFault)
      return
    }

    // Execute all tool calls in this round script
    draft.script.tool_calls.forEach((tc, idx) => {
      const record: ToolCallRecord = {
        id: `tc_${this.iteration}_${idx + 1}`,
        tool_name: tc.tool_name,
        arguments: deepClone(tc.arguments),
        status: draft.faultRecovered && idx === 0 ? 'retried' : 'success',
        output: tc.output,
        duration_ms: tc.duration_ms,
        attempt: draft.faultRecovered && idx === 0 ? 2 : 1,
        error: null,
      }
      draft.toolCalls.push(record)
      this.successCount += 1

      this.emit('tool_called', 'execution', 'executor', this.iteration, {
        tool_call: deepClone(record),
      })
      this.emitLog(
        'execution',
        'executor',
        this.iteration,
        'info',
        `调用工具 ${record.tool_name}（${record.status}，${record.duration_ms}ms）：${record.output}`
      )
    })

    // Apply subtask updates from script
    for (const upd of draft.script.subtask_updates) {
      const target = this.plan.find((s) => s.id === upd.id)
      if (target) {
        target.status = upd.status
        target.notes = upd.notes
        draft.stateChanges.push(`子任务 ${target.id} 状态更新为 ${upd.status}`)
      }
    }

    this.emit('plan_updated', 'execution', 'executor', this.iteration, {
      plan: deepClone(this.plan),
      source: 'executor',
    })

    // Update token budget usage
    this.tokensUsed += draft.script.tokens_delta
    this.updateElapsed()

    this.schedule(380, () => this.runVerificationStage())
  }

  private handleFaultAndRecover(fault: PersistentFaultInjection): void {
    if (!this.activeDraft) return
    const draft = this.activeDraft
    const firstTool = draft.script.tool_calls[0]
    const toolName = firstTool?.tool_name ?? 'runtime_worker'
    const faultDetail = fault.detail?.trim() || `${FAULT_LABELS[fault.fault_type]}（自动触发恢复）`

    this.failureCount += 1
    this.status = 'recovering'

    const failedRecord: ToolCallRecord = {
      id: `tc_${this.iteration}_fault`,
      tool_name: toolName,
      arguments: deepClone(firstTool?.arguments ?? {}),
      status: fault.fault_type === 'model_timeout' ? 'timeout' : 'failed',
      output: '',
      duration_ms: fault.fault_type === 'model_timeout' ? 8000 : 320,
      attempt: 1,
      error: faultDetail,
    }
    draft.toolCalls.push(failedRecord)

    this.emit('tool_called', 'execution', 'executor', this.iteration, {
      tool_call: deepClone(failedRecord),
    })

    this.emit('fault_detected', 'execution', 'checkpoint', this.iteration, {
      fault_type: fault.fault_type,
      detail: faultDetail,
      tool_name: toolName,
      failure_count: this.failureCount,
    })

    this.emitLog(
      'execution',
      'checkpoint',
      this.iteration,
      'error',
      `检测到${FAULT_LABELS[fault.fault_type]}：${faultDetail}`
    )

    // Save Checkpoint immediately before recovery
    const cp = this.saveCheckpointInternal(
      'execution',
      `故障恢复前保存检查点（${FAULT_LABELS[fault.fault_type]}）`
    )
    draft.stateChanges.push(`触发${FAULT_LABELS[fault.fault_type]}并落盘检查点 ${cp.checkpoint_id}`)

    // Recover from saved Checkpoint and retry
    this.schedule(460, () => {
      if (this.status !== 'recovering' || !this.activeDraft) return
      this.retryCount += 1
      this.status = 'running'

      const recoverySummary = `已从检查点 ${cp.checkpoint_id} 恢复上下文并切换退避/隔离策略重试 ${toolName}`
      draft.faultRecovered = {
        fault_type: fault.fault_type,
        checkpoint_id: cp.checkpoint_id,
        summary: recoverySummary,
      }
      draft.stateChanges.push(recoverySummary)
      this.addMemory('recovery', recoverySummary)

      this.emit('checkpoint_restored', 'execution', 'checkpoint', this.iteration, {
        checkpoint: deepClone(cp),
        reason: recoverySummary,
        retry_count: this.retryCount,
      })
      this.emitLog('execution', 'checkpoint', this.iteration, 'warn', recoverySummary)

      this.schedule(280, () => this.runExecutionTools())
    })
  }

  private runVerificationStage(): void {
    if (this.status !== 'running' || !this.config || !this.activeDraft) return
    const draft = this.activeDraft
    draft.stages.push('verification')
    this.transitionStage('verification', 'evaluator', `第 ${this.iteration} 轮验证：检查阶段产出与目标完成度`)

    const rejectedByHuman = Boolean(draft.approvalRejectedComment)
    const checks = rejectedByHuman
      ? [
          {
            name: '人工审批门控',
            passed: false,
            detail: `关键操作被人工拒绝：${draft.approvalRejectedComment}`,
          },
          ...draft.script.verification_checks.slice(0, 2).map((c) => ({
            ...c,
            passed: false,
          })),
        ]
      : deepClone(draft.script.verification_checks)

    const passed = rejectedByHuman ? false : draft.script.verification_passed
    const score = rejectedByHuman ? 54 : draft.script.verification_score

    this.emit('verification_done', 'verification', 'evaluator', this.iteration, {
      passed,
      score,
      checks,
    })
    this.emitLog(
      'verification',
      'evaluator',
      this.iteration,
      passed ? 'info' : 'warn',
      `第 ${this.iteration} 轮验证${passed ? '通过' : '未通过'}（得分 ${score}/100）。`
    )

    draft.stateChanges.push(`验证评分 ${score}/100（${passed ? '通过' : '需继续修正'}）`)

    this.schedule(340, () => this.runReflectionStage(passed, score, checks))
  }

  private runReflectionStage(
    passed: boolean,
    score: number,
    checks: PersistentRoundScript['verification_checks']
  ): void {
    if (this.status !== 'running' || !this.activeDraft) return
    const draft = this.activeDraft
    draft.stages.push('reflection')
    this.transitionStage('reflection', 'memory', `第 ${this.iteration} 轮反思：提炼经验教训并写入长期 Memory`)

    let reflection = draft.approvalRejectedComment
      ? `收到人工拒绝反馈「${draft.approvalRejectedComment}」，暂停高风险变更并重新评估低风险替代路径。`
      : draft.script.reflection

    if (this.latestGuidance) {
      reflection = `${reflection}（已结合人工补充信息：${this.latestGuidance}）`
    }

    const lessonEntry = this.addMemory(passed ? 'observation' : 'lesson', reflection)
    this.emit('reflection_done', 'reflection', 'memory', this.iteration, {
      reflection,
      memory_entry: deepClone(lessonEntry),
    })
    this.emitLog('reflection', 'memory', this.iteration, 'info', `反思写入记忆：${reflection}`)

    this.schedule(340, () => this.runReplanningStage(passed, score, checks, reflection))
  }

  private runReplanningStage(
    passed: boolean,
    score: number,
    checks: PersistentRoundScript['verification_checks'],
    reflection: string
  ): void {
    if (this.status !== 'running' || !this.config || !this.activeDraft) return
    const draft = this.activeDraft
    draft.stages.push('replanning')
    this.transitionStage('replanning', 'planner', `第 ${this.iteration} 轮重规划：根据验证与记忆调整下轮策略`)

    let replanSummary = draft.approvalRejectedComment
      ? `根据人工拒绝意见「${draft.approvalRejectedComment}」调整计划，改用更稳妥的渐进方案继续推进。`
      : draft.script.replan_summary

    if (this.latestGuidance && !passed) {
      replanSummary = `${replanSummary} 同时优先落实人工指导「${this.latestGuidance}」。`
      this.latestGuidance = null
    }

    // Optionally append a dynamic subtask from the scenario script on replanning
    if (
      draft.script.added_subtask &&
      !this.plan.some((s) => s.id === draft.script.added_subtask!.id)
    ) {
      const added = deepClone(draft.script.added_subtask)
      this.plan.push(added)
      draft.stateChanges.push(`重规划新增子任务 ${added.id}「${added.title}」`)
      this.emit('plan_updated', 'replanning', 'planner', this.iteration, {
        plan: deepClone(this.plan),
        source: 'replan',
      })
    }

    this.emit('replan_done', 'replanning', 'planner', this.iteration, {
      replan_summary: replanSummary,
      plan: deepClone(this.plan),
    })
    this.emitLog('replanning', 'planner', this.iteration, 'info', replanSummary)

    // Save end-of-iteration checkpoint
    const cp = this.saveCheckpointInternal(
      'replanning',
      `第 ${this.iteration} 轮结束检查点（评分 ${score}/100）`
    )

    this.updateElapsed()
    const record: IterationRecord = {
      iteration: this.iteration,
      stages: [...draft.stages],
      plan_snapshot: deepClone(this.plan),
      action_summary: draft.script.action_summary,
      tool_calls: deepClone(draft.toolCalls),
      verification_passed: passed,
      verification_checks: deepClone(checks),
      verification_score: score,
      reflection,
      replan_summary: replanSummary,
      fault_recovered: draft.faultRecovered ? deepClone(draft.faultRecovered) : null,
      checkpoint_id: cp.checkpoint_id,
      tokens_used: draft.script.tokens_delta,
      duration_ms: Math.max(220, Date.now() - draft.startedAtMs),
      state_changes: [...draft.stateChanges],
      ts: Math.round((Date.now() / 1000) * 1000) / 1000,
    }

    this.emit('iteration_completed', 'replanning', 'loop_controller', this.iteration, {
      record: deepClone(record),
      tokens_used: this.tokensUsed,
      elapsed_ms: this.elapsedMs,
      success_count: this.successCount,
      failure_count: this.failureCount,
      retry_count: this.retryCount,
    })

    this.activeDraft = null

    // Loop Controller exit evaluation
    if (passed) {
      this.finishRun(
        'completed',
        `第 ${this.iteration} 轮验证全部通过（评分 ${score}/100），长期目标达成并安全收敛。`
      )
      return
    }

    if (this.checkExitGuardBeforeIteration()) {
      return
    }

    // Loop back to Planning/Execution for next iteration
    this.schedule(380, () => this.beginNextIteration())
  }

  private finishRun(status: PersistentRunStatus, exitReason: string): void {
    this.clearTimer()
    this.nextAction = null
    this.status = status
    this.updateElapsed()

    this.emit('run_ended', this.currentStage, 'loop_controller', this.iteration, {
      status,
      exit_reason: exitReason,
      tokens_used: this.tokensUsed,
      elapsed_ms: this.elapsedMs,
      success_count: this.successCount,
      failure_count: this.failureCount,
      retry_count: this.retryCount,
    })

    this.emitLog(
      this.currentStage,
      'loop_controller',
      this.iteration,
      status === 'completed' ? 'info' : 'warn',
      `持续执行结束 [${status}]：${exitReason}`
    )
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private transitionStage(stage: PersistentStage, role: PersistentRole, summary: string): void {
    const prev = this.currentStage
    this.currentStage = stage
    this.currentRole = role
    this.emit('stage_changed', stage, role, this.iteration, {
      from_stage: prev,
      to_stage: stage,
      summary,
    })
  }

  private saveCheckpointInternal(stage: PersistentStage, reason: string): CheckpointSnapshot {
    this.checkpointSeq += 1
    this.updateElapsed()
    const cp: CheckpointSnapshot = {
      checkpoint_id: `cp_${String(this.checkpointSeq).padStart(2, '0')}_r${this.iteration}`,
      run_id: this.runId,
      iteration: this.iteration,
      stage,
      reason,
      tokens_used: this.tokensUsed,
      elapsed_ms: this.elapsedMs,
      plan: deepClone(this.plan),
      memory_count: this.memory.length,
      created_at: Math.round((Date.now() / 1000) * 1000) / 1000,
    }
    this.checkpoints.push(cp)
    this.emit('checkpoint_saved', stage, 'checkpoint', this.iteration, {
      checkpoint: deepClone(cp),
    })
    return cp
  }

  private addMemory(kind: MemoryEntry['kind'], content: string): MemoryEntry {
    this.memorySeq += 1
    const entry: MemoryEntry = {
      id: `mem_${this.memorySeq}`,
      iteration: this.iteration,
      kind,
      content,
      ts: Math.round((Date.now() / 1000) * 1000) / 1000,
    }
    this.memory.push(entry)
    return entry
  }

  private schedule(baseMs: number, fn: () => void): void {
    this.clearTimer()
    this.nextAction = fn
    if (this.status !== 'running' && this.status !== 'recovering') return
    const speed = Math.max(0.5, Math.min(10, this.config?.speed ?? 2))
    const delay = Math.max(70, Math.round(baseMs / speed))
    this.timer = setTimeout(() => {
      this.timer = null
      fn()
    }, delay)
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  private emit(
    type: PersistentEventType,
    stage: PersistentStage,
    role: PersistentRole,
    iteration: number,
    payload: Record<string, unknown>
  ): void {
    this.seq += 1
    const event: PersistentEvent = {
      seq: this.seq,
      run_id: this.runId || 'prun_mock',
      ts: Math.round((Date.now() / 1000) * 1000) / 1000,
      type,
      stage,
      role,
      iteration,
      payload,
    }
    for (const listener of this.listeners) {
      listener(event)
    }
  }

  private emitLog(
    stage: PersistentStage,
    role: PersistentRole,
    iteration: number,
    level: 'info' | 'warn' | 'error',
    message: string
  ): void {
    this.emit('log', stage, role, iteration, { level, message })
  }
}
