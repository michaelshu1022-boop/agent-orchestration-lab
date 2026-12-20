import { reactive, watch } from 'vue'
import type {
  CheckpointSnapshot,
  EngineKind,
  IterationRecord,
  LabStore,
  MemoryEntry,
  PendingApproval,
  PersistentEvent,
  PersistentFaultType,
  PersistentLogItem,
  PersistentRole,
  PersistentRunConfig,
  PersistentRunStatus,
  PersistentStage,
  PersistentStore,
  PersistentSubtask,
} from '@/contracts'
import {
  PERSISTENT_PRESETS,
  PersistentLiveEngine,
  PersistentMockEngine,
  deepClone,
  getPersistentBundleById,
  type PersistentEngineInterface,
} from '@/engine'

const STORAGE_KEY_PERSISTENT = 'aol-v1-persistent-state'

interface PersistedPersistentState {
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
  memory: MemoryEntry[]
  checkpoints: CheckpointSnapshot[]
  tokensUsed: number
  elapsedMs: number
  successCount: number
  failureCount: number
  retryCount: number
  logs: PersistentLogItem[]
}

function loadSavedPersistentState(): PersistedPersistentState | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_PERSISTENT)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || !parsed.config) return null
    return parsed as PersistedPersistentState
  } catch {
    return null
  }
}

function savePersistentState(snapshot: PersistedPersistentState): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY_PERSISTENT, JSON.stringify(snapshot))
  } catch {
    // Ignore storage quota errors in restricted browsers
  }
}

export function createPersistentStore(labStore: LabStore): PersistentStore {
  const defaultPreset = PERSISTENT_PRESETS[0]!
  const defaultBundle = getPersistentBundleById(defaultPreset.id)!
  const saved = loadSavedPersistentState()

  // Safely restore status on reload (never resume running autonomously without user click)
  let restoredStatus: PersistentRunStatus = saved?.status ?? 'idle'
  let restoredExitReason = saved?.exitReason ?? ''
  const restoredLogs: PersistentLogItem[] = Array.isArray(saved?.logs)
    ? deepClone(saved.logs.slice(-150))
    : []

  if (
    restoredStatus === 'running' ||
    restoredStatus === 'recovering' ||
    restoredStatus === 'awaiting_approval'
  ) {
    restoredStatus = 'paused'
    restoredExitReason = '页面刷新后已从本地持久化状态安全暂停，可检查检查点或点击「恢复」继续。'
    restoredLogs.push({
      seq: (restoredLogs[restoredLogs.length - 1]?.seq ?? 0) + 1,
      ts: Math.round((Date.now() / 1000) * 1000) / 1000,
      iteration: saved?.iteration ?? 0,
      stage: saved?.currentStage ?? 'goal',
      role: 'checkpoint',
      level: 'info',
      message: restoredExitReason,
    })
  }

  const initialPresetId = saved?.activePresetId || defaultPreset.id
  const initialConfig: PersistentRunConfig = saved?.config
    ? deepClone(saved.config)
    : deepClone(defaultPreset.recommended_config)
  const initialPlan: PersistentSubtask[] =
    saved?.plan && Array.isArray(saved.plan) && saved.plan.length > 0
      ? deepClone(saved.plan)
      : deepClone(defaultBundle.initial_plan)

  const mockEngine = new PersistentMockEngine()
  let liveEngine: PersistentLiveEngine | null = null
  let activeEngine: PersistentEngineInterface = mockEngine
  let unsubscribeEngine: (() => void) | null = null
  let elapsedTicker: ReturnType<typeof setInterval> | null = null
  let lastTickWallMs = 0

  function stopElapsedTicker(): void {
    if (elapsedTicker !== null) {
      clearInterval(elapsedTicker)
      elapsedTicker = null
    }
  }

  function startElapsedTicker(): void {
    stopElapsedTicker()
    lastTickWallMs = Date.now()
    elapsedTicker = setInterval(() => {
      if (store.status === 'running' || store.status === 'recovering') {
        const now = Date.now()
        store.elapsedMs += Math.max(0, now - lastTickWallMs)
        lastTickWallMs = now
      } else {
        stopElapsedTicker()
      }
    }, 250)
  }

  function persistSnapshot(): void {
    savePersistentState({
      activePresetId: store.activePresetId,
      config: deepClone(store.config),
      runId: store.runId,
      status: store.status,
      exitReason: store.exitReason,
      currentStage: store.currentStage,
      currentRole: store.currentRole,
      iteration: store.iteration,
      plan: deepClone(store.plan),
      iterations: deepClone(store.iterations),
      memory: deepClone(store.memory),
      checkpoints: deepClone(store.checkpoints),
      tokensUsed: store.tokensUsed,
      elapsedMs: store.elapsedMs,
      successCount: store.successCount,
      failureCount: store.failureCount,
      retryCount: store.retryCount,
      logs: deepClone(store.logs.slice(-150)),
    })
  }

  function appendLog(
    level: 'info' | 'warn' | 'error',
    message: string,
    stage: PersistentStage = store.currentStage,
    role: PersistentRole = store.currentRole,
    iteration: number = store.iteration,
    seq?: number,
    ts?: number
  ): void {
    store.logs.push({
      seq: seq ?? (store.logs[store.logs.length - 1]?.seq ?? 0) + 1,
      ts: ts ?? Math.round((Date.now() / 1000) * 1000) / 1000,
      iteration,
      stage,
      role,
      level,
      message,
    })
    if (store.logs.length > 300) {
      store.logs.splice(0, store.logs.length - 300)
    }
  }

  function appendMemoryUnique(entry: MemoryEntry): void {
    if (!entry?.id) return
    if (!store.memory.some((m) => m.id === entry.id)) {
      store.memory.push(deepClone(entry))
    }
  }

  function appendCheckpointUnique(cp: CheckpointSnapshot): void {
    if (!cp?.checkpoint_id) return
    if (!store.checkpoints.some((c) => c.checkpoint_id === cp.checkpoint_id)) {
      store.checkpoints.push(deepClone(cp))
    }
  }

  function handleEvent(event: PersistentEvent): void {
    store.events.push(event)
    if (event.run_id && event.run_id !== 'persistent_session') {
      store.runId = event.run_id
    }

    const p = (event.payload ?? {}) as Record<string, unknown>

    switch (event.type) {
      case 'run_started': {
        store.status = 'running'
        store.exitReason = ''
        store.currentStage = event.stage
        store.currentRole = event.role
        store.iteration = event.iteration
        store.pendingApproval = null
        if (Array.isArray(p.plan)) {
          store.plan = deepClone(p.plan as PersistentSubtask[])
        }
        startElapsedTicker()
        break
      }

      case 'stage_changed': {
        store.currentStage = event.stage
        store.currentRole = event.role
        if (event.iteration > 0) {
          store.iteration = event.iteration
        }
        if (store.status === 'idle') {
          store.status = 'running'
        }
        break
      }

      case 'plan_updated': {
        if (Array.isArray(p.plan)) {
          store.plan = deepClone(p.plan as PersistentSubtask[])
        }
        break
      }

      case 'tool_called': {
        const tc = p.tool_call as { status?: string } | undefined
        if (tc?.status === 'success' || tc?.status === 'retried') {
          store.successCount += 1
        }
        break
      }

      case 'fault_detected': {
        store.status = 'recovering'
        store.currentStage = event.stage
        store.currentRole = 'checkpoint'
        if (typeof p.failure_count === 'number') {
          store.failureCount = p.failure_count
        } else {
          store.failureCount += 1
        }
        break
      }

      case 'checkpoint_saved': {
        const cp = p.checkpoint as CheckpointSnapshot | undefined
        if (cp) {
          appendCheckpointUnique(cp)
        }
        break
      }

      case 'checkpoint_restored': {
        const cp = p.checkpoint as CheckpointSnapshot | undefined
        if (cp) {
          appendCheckpointUnique(cp)
        }
        if (typeof p.retry_count === 'number') {
          store.retryCount = p.retry_count
          store.status = 'running'
        } else if (store.status === 'recovering') {
          store.retryCount += 1
          store.status = 'running'
        } else if (cp) {
          // Manual checkpoint restore
          store.iteration = cp.iteration
          store.currentStage = cp.stage
          store.currentRole = 'checkpoint'
          store.plan = deepClone(cp.plan)
          store.tokensUsed = cp.tokens_used
          store.elapsedMs = cp.elapsed_ms
          store.pendingApproval = null
          store.status = 'paused'
          store.exitReason = ''
          stopElapsedTicker()
        }
        if (Array.isArray(p.plan)) {
          store.plan = deepClone(p.plan as PersistentSubtask[])
        }
        if (typeof p.tokens_used === 'number') {
          store.tokensUsed = p.tokens_used
        }
        if (typeof p.elapsed_ms === 'number') {
          store.elapsedMs = p.elapsed_ms
        }
        break
      }

      case 'approval_requested': {
        const apr = p.approval as PendingApproval | undefined
        if (apr) {
          store.pendingApproval = deepClone(apr)
        }
        store.status = 'awaiting_approval'
        stopElapsedTicker()
        break
      }

      case 'approval_resolved': {
        store.pendingApproval = null
        if (store.status === 'awaiting_approval') {
          store.status = 'running'
          startElapsedTicker()
        }
        break
      }

      case 'guidance_added': {
        const entry = p.entry as MemoryEntry | undefined
        if (entry) {
          appendMemoryUnique(entry)
        }
        break
      }

      case 'reflection_done': {
        const entry = p.memory_entry as MemoryEntry | undefined
        if (entry) {
          appendMemoryUnique(entry)
        }
        break
      }

      case 'iteration_completed': {
        const rec = p.record as IterationRecord | undefined
        if (rec) {
          const existingIdx = store.iterations.findIndex((i) => i.iteration === rec.iteration)
          if (existingIdx >= 0) {
            store.iterations[existingIdx] = deepClone(rec)
          } else {
            store.iterations.push(deepClone(rec))
          }
          // Auto-focus latest round unless user manually pinned an earlier iteration
          if (
            store.selectedIteration === null ||
            store.selectedIteration === rec.iteration - 1
          ) {
            store.selectedIteration = rec.iteration
          }
        }
        if (typeof p.tokens_used === 'number') store.tokensUsed = p.tokens_used
        if (typeof p.elapsed_ms === 'number') store.elapsedMs = Math.max(store.elapsedMs, p.elapsed_ms)
        if (typeof p.success_count === 'number') store.successCount = p.success_count
        if (typeof p.failure_count === 'number') store.failureCount = p.failure_count
        if (typeof p.retry_count === 'number') store.retryCount = p.retry_count
        break
      }

      case 'run_paused': {
        store.status = 'paused'
        stopElapsedTicker()
        break
      }

      case 'run_resumed': {
        store.status = 'running'
        startElapsedTicker()
        break
      }

      case 'run_ended': {
        stopElapsedTicker()
        const endStatus = p.status as PersistentRunStatus | undefined
        store.status = endStatus ?? 'completed'
        store.exitReason = typeof p.exit_reason === 'string' ? p.exit_reason : ''
        store.pendingApproval = null
        if (typeof p.tokens_used === 'number') store.tokensUsed = p.tokens_used
        if (typeof p.elapsed_ms === 'number') store.elapsedMs = Math.max(store.elapsedMs, p.elapsed_ms)
        if (typeof p.success_count === 'number') store.successCount = p.success_count
        if (typeof p.failure_count === 'number') store.failureCount = p.failure_count
        if (typeof p.retry_count === 'number') store.retryCount = p.retry_count
        break
      }

      case 'log': {
        const level =
          p.level === 'warn' || p.level === 'error' ? p.level : 'info'
        const message = typeof p.message === 'string' ? p.message : ''
        if (message) {
          appendLog(level, message, event.stage, event.role, event.iteration, event.seq, event.ts)
        }
        break
      }

      default:
        break
    }

    persistSnapshot()
  }

  function bindEngine(engine: PersistentEngineInterface): void {
    if (unsubscribeEngine) {
      unsubscribeEngine()
      unsubscribeEngine = null
    }
    activeEngine = engine
    unsubscribeEngine = engine.onEvent(handleEvent)
  }

  function switchToMock(reason?: string): void {
    if (liveEngine) {
      liveEngine.dispose()
      liveEngine = null
    }
    bindEngine(mockEngine)
    store.engineKind = 'mock-browser'
    if (reason) {
      appendLog('warn', reason, store.currentStage, 'loop_controller', store.iteration)
      if (store.status === 'running' || store.status === 'recovering') {
        store.status = 'paused'
        stopElapsedTicker()
      }
      persistSnapshot()
    }
  }

  function syncEngineWithLabStore(): void {
    if (labStore.engineKind === 'live-backend' && labStore.backendConnected) {
      if (liveEngine) {
        liveEngine.dispose()
      }
      liveEngine = new PersistentLiveEngine({
        baseUrl: labStore.backendUrl,
        onConnectionLost(reason) {
          switchToMock(reason)
        },
      })
      bindEngine(liveEngine)
      store.engineKind = 'live-backend'
    } else {
      switchToMock()
    }
  }

  const store: PersistentStore = reactive({
    presets: deepClone(PERSISTENT_PRESETS),
    activePresetId: initialPresetId,
    config: initialConfig,
    runId: saved?.runId ?? null,
    status: restoredStatus,
    exitReason: restoredExitReason,
    currentStage: saved?.currentStage ?? 'goal',
    currentRole: saved?.currentRole ?? 'loop_controller',
    iteration: saved?.iteration ?? 0,
    plan: initialPlan,
    iterations: Array.isArray(saved?.iterations) ? deepClone(saved.iterations) : [],
    selectedIteration:
      Array.isArray(saved?.iterations) && saved.iterations.length > 0
        ? saved.iterations[saved.iterations.length - 1]!.iteration
        : null,
    selectedStage: saved?.currentStage ?? 'goal',
    memory: Array.isArray(saved?.memory) ? deepClone(saved.memory) : [],
    checkpoints: Array.isArray(saved?.checkpoints) ? deepClone(saved.checkpoints) : [],
    pendingApproval: null,
    events: [],
    logs: restoredLogs,
    tokensUsed: saved?.tokensUsed ?? 0,
    elapsedMs: saved?.elapsedMs ?? 0,
    successCount: saved?.successCount ?? 0,
    failureCount: saved?.failureCount ?? 0,
    retryCount: saved?.retryCount ?? 0,
    engineKind: 'mock-browser' as EngineKind,

    loadPreset(presetId: string) {
      const bundle = getPersistentBundleById(presetId)
      if (!bundle) return

      stopElapsedTicker()
      activeEngine.reset()

      store.activePresetId = bundle.preset.id
      store.config = deepClone(bundle.preset.recommended_config)
      store.runId = null
      store.status = 'idle'
      store.exitReason = ''
      store.currentStage = 'goal'
      store.currentRole = 'loop_controller'
      store.iteration = 0
      store.plan = deepClone(bundle.initial_plan)
      store.iterations = []
      store.selectedIteration = null
      store.selectedStage = 'goal'
      store.memory = []
      store.checkpoints = []
      store.pendingApproval = null
      store.events = []
      store.logs = []
      store.tokensUsed = 0
      store.elapsedMs = 0
      store.successCount = 0
      store.failureCount = 0
      store.retryCount = 0
      persistSnapshot()
    },

    updateConfig(patch: Partial<PersistentRunConfig>) {
      const merged = {
        ...deepClone(store.config),
        ...deepClone(patch),
      }
      store.config = merged
      persistSnapshot()
    },

    startRun() {
      const goal = store.config.goal.trim()
      if (!goal) return

      stopElapsedTicker()
      store.runId = null
      store.status = 'running'
      store.exitReason = ''
      store.currentStage = 'goal'
      store.currentRole = 'loop_controller'
      store.iteration = 0
      store.iterations = []
      store.selectedIteration = null
      store.memory = []
      store.checkpoints = []
      store.pendingApproval = null
      store.events = []
      store.logs = []
      store.tokensUsed = 0
      store.elapsedMs = 0
      store.successCount = 0
      store.failureCount = 0
      store.retryCount = 0

      // Reset subtask statuses to pending before a fresh start
      const freshPlan: PersistentSubtask[] = store.plan.map((st) => ({
        ...deepClone(st),
        status: 'pending',
      }))
      store.plan = freshPlan

      persistSnapshot()
      activeEngine.start(deepClone(store.config), freshPlan)
    },

    pauseRun() {
      if (store.status !== 'running' && store.status !== 'recovering') return
      activeEngine.pause()
    },

    resumeRun() {
      if (store.status !== 'paused') return
      activeEngine.resume()
    },

    terminateRun(reason?: string) {
      activeEngine.terminate(reason || '用户主动强制终止持续执行任务')
    },

    resetRun() {
      stopElapsedTicker()
      activeEngine.reset()

      const bundle = getPersistentBundleById(store.activePresetId)
      store.runId = null
      store.status = 'idle'
      store.exitReason = ''
      store.currentStage = 'goal'
      store.currentRole = 'loop_controller'
      store.iteration = 0
      store.plan = bundle
        ? deepClone(bundle.initial_plan)
        : store.plan.map((s) => ({ ...deepClone(s), status: 'pending' }))
      store.iterations = []
      store.selectedIteration = null
      store.memory = []
      store.checkpoints = []
      store.pendingApproval = null
      store.events = []
      store.logs = []
      store.tokensUsed = 0
      store.elapsedMs = 0
      store.successCount = 0
      store.failureCount = 0
      store.retryCount = 0
      persistSnapshot()
    },

    approveAction(comment?: string) {
      if (store.status !== 'awaiting_approval') return
      activeEngine.approve(comment)
    },

    rejectAction(comment?: string) {
      if (store.status !== 'awaiting_approval') return
      activeEngine.reject(comment)
    },

    updatePlanSubtask(id: string, patch: Partial<PersistentSubtask>) {
      const target = store.plan.find((s) => s.id === id)
      if (!target) return
      Object.assign(target, deepClone(patch))
      persistSnapshot()
      if (
        store.status === 'running' ||
        store.status === 'paused' ||
        store.status === 'awaiting_approval'
      ) {
        activeEngine.updatePlan(deepClone(store.plan))
      }
    },

    addPlanSubtask(title: string) {
      const trimmed = title.trim()
      if (!trimmed) return
      const nextId = `st_u${store.plan.length + 1}`
      store.plan.push({
        id: nextId,
        title: trimmed,
        status: 'pending',
        notes: '由用户手动追加的子任务',
      })
      persistSnapshot()
      if (
        store.status === 'running' ||
        store.status === 'paused' ||
        store.status === 'awaiting_approval'
      ) {
        activeEngine.updatePlan(deepClone(store.plan))
      }
    },

    removePlanSubtask(id: string) {
      if (store.plan.length <= 1) return
      store.plan = store.plan.filter((s) => s.id !== id)
      persistSnapshot()
      if (
        store.status === 'running' ||
        store.status === 'paused' ||
        store.status === 'awaiting_approval'
      ) {
        activeEngine.updatePlan(deepClone(store.plan))
      }
    },

    injectGuidance(content: string) {
      const trimmed = content.trim()
      if (!trimmed) return
      if (
        store.status === 'running' ||
        store.status === 'paused' ||
        store.status === 'awaiting_approval' ||
        store.status === 'recovering'
      ) {
        activeEngine.injectGuidance(trimmed)
      } else {
        const entry: MemoryEntry = {
          id: `mem_u_${Date.now().toString(36)}`,
          iteration: store.iteration,
          kind: 'user_guidance',
          content: trimmed,
          ts: Math.round((Date.now() / 1000) * 1000) / 1000,
        }
        appendMemoryUnique(entry)
        appendLog('info', `已记录人工指导：「${trimmed}」`, store.currentStage, 'memory')
        persistSnapshot()
      }
    },

    triggerFault(faultType: PersistentFaultType) {
      if (
        store.status === 'running' ||
        store.status === 'paused' ||
        store.status === 'awaiting_approval' ||
        store.status === 'recovering'
      ) {
        activeEngine.triggerFault(faultType)
      } else {
        // Queue for next run's iteration 1 if currently idle
        const nextFaults = deepClone(store.config.inject_faults ?? [])
        nextFaults.push({
          iteration: 1,
          fault_type: faultType,
          detail: `用户预置故障注入（${faultType}）`,
        })
        store.config = { ...deepClone(store.config), inject_faults: nextFaults }
        appendLog(
          'warn',
          `已为下次启动预置故障注入：${faultType}（第 1 轮触发检查点保存与恢复）。`,
          store.currentStage,
          'checkpoint'
        )
        persistSnapshot()
      }
    },

    restoreCheckpoint(checkpointId: string) {
      const target = store.checkpoints.find((c) => c.checkpoint_id === checkpointId)
      if (!target) return
      activeEngine.restoreCheckpoint(checkpointId, deepClone(target))
    },

    selectIteration(iteration: number | null) {
      store.selectedIteration = iteration
    },

    selectStage(stage: PersistentStage) {
      store.selectedStage = stage
    },
  })

  // Hydrate browser mock engine with any saved state so resume/restore works after reload
  if (saved) {
    mockEngine.hydrate({
      runId: store.runId,
      config: deepClone(store.config),
      status: store.status,
      iteration: store.iteration,
      plan: deepClone(store.plan),
      memory: deepClone(store.memory),
      checkpoints: deepClone(store.checkpoints),
      tokensUsed: store.tokensUsed,
      elapsedMs: store.elapsedMs,
      successCount: store.successCount,
      failureCount: store.failureCount,
      retryCount: store.retryCount,
    })
  }

  bindEngine(mockEngine)

  // Track live backend connection status reactively without probing on startup
  watch(
    () => [labStore.engineKind, labStore.backendConnected, labStore.backendUrl] as const,
    () => {
      syncEngineWithLabStore()
    }
  )

  return store
}
