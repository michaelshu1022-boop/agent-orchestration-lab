import { reactive } from 'vue'
import {
  DEFAULT_MISSIONS,
  type AgentSpec,
  type AggregationPayload,
  type AppModuleId,
  type EngineKind,
  type EvaluationCheck,
  type EvaluationPayload,
  type FailureInjection,
  type LabStore,
  type ModelSpec,
  type OrchestrationEngine,
  type Plan,
  type RoutingPolicy,
  type RunConfig,
  type RunEvent,
  type RunMetrics,
  type RunStatus,
  type TaskNode,
  type TaskRuntimeState,
} from '@/contracts'
import {
  DEFAULT_AGENTS,
  DEFAULT_MODELS,
  LiveBackendEngine,
  MockBrowserEngine,
  PRESET_SCENARIOS,
  deepClone,
  routePlan,
  routeTaskNode,
} from '@/engine'

const STORAGE_KEY_MISSIONS = 'aol-v1-missions'
const STORAGE_KEY_STATE = 'aol-v1-state'

interface PersistedLabState {
  currentGoal?: string
  currentPlan?: Plan | null
  routingPolicy?: RoutingPolicy
  seed?: number
  backendUrl?: string
}

function loadSavedMissions(): string[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_MISSIONS)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function saveMissions(ids: string[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY_MISSIONS, JSON.stringify(ids))
  } catch {
    // Ignore storage quota errors
  }
}

function loadSavedState(): PersistedLabState | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_STATE)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    return parsed as PersistedLabState
  } catch {
    return null
  }
}

function saveState(state: PersistedLabState): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY_STATE, JSON.stringify(state))
  } catch {
    // Ignore storage quota errors
  }
}

function createInitialTaskStates(plan: Plan | null): Record<string, TaskRuntimeState> {
  const states: Record<string, TaskRuntimeState> = {}
  if (!plan) return states
  for (const task of plan.tasks) {
    states[task.id] = {
      task_id: task.id,
      status: 'pending',
      attempt: 1,
      agent_id: task.agent_id,
      model_id: task.model_id,
      waiting_on: [...task.depends_on],
    }
  }
  return states
}

function createEmptyMetrics(totalTasks: number): RunMetrics {
  return {
    completedCount: 0,
    failedCount: 0,
    runningCount: 0,
    totalTasks,
    totalTokens: 0,
    totalLatencyMs: 0,
    totalCostUsd: 0,
    maxParallelism: 0,
  }
}

function parseEvaluationPayload(
  payload: Record<string, unknown>,
  fallbackPassed: boolean,
  fallbackIteration: number
): EvaluationPayload {
  const rawChecks = Array.isArray(payload.checks) ? payload.checks : []
  const checks: EvaluationCheck[] = rawChecks
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .map((c) => ({
      name: String(c.name ?? '检查项'),
      passed: Boolean(c.passed),
      detail: String(c.detail ?? ''),
      weight: typeof c.weight === 'number' ? c.weight : undefined,
      score: typeof c.score === 'number' ? c.score : undefined,
    }))

  const iteration =
    typeof payload.iteration === 'number'
      ? payload.iteration
      : typeof payload.round === 'number'
        ? payload.round
        : fallbackIteration

  return {
    score: typeof payload.score === 'number' ? payload.score : fallbackPassed ? 90 : 60,
    passed: typeof payload.passed === 'boolean' ? payload.passed : fallbackPassed,
    checks,
    feedback: typeof payload.feedback === 'string' ? payload.feedback : '',
    iteration,
  }
}

export function createLabStore(): LabStore {
  const saved = loadSavedState()
  const defaultPreset = PRESET_SCENARIOS[0]!

  const initialAgents = deepClone(DEFAULT_AGENTS)
  const initialModels = deepClone(DEFAULT_MODELS)
  const initialPolicy: RoutingPolicy =
    saved?.routingPolicy === 'balanced' ||
    saved?.routingPolicy === 'quality' ||
    saved?.routingPolicy === 'cost' ||
    saved?.routingPolicy === 'speed'
      ? saved.routingPolicy
      : 'balanced'
  const initialSeed =
    typeof saved?.seed === 'number' && Number.isFinite(saved.seed)
      ? Math.max(0, Math.floor(saved.seed))
      : defaultPreset.seed

  const initialPlan: Plan =
    saved?.currentPlan && Array.isArray(saved.currentPlan.tasks) && saved.currentPlan.tasks.length > 0
      ? deepClone(saved.currentPlan)
      : deepClone(defaultPreset.plan)

  const initialGoal =
    typeof saved?.currentGoal === 'string' && saved.currentGoal.trim().length > 0
      ? saved.currentGoal
      : initialPlan.goal

  // Engine instances (Default is strictly browser Mock; ZERO network calls on startup!)
  const mockEngine = new MockBrowserEngine()
  mockEngine.setDefaultSeed(initialSeed)

  let liveEngine: LiveBackendEngine | null = null
  let activeEngine: OrchestrationEngine = mockEngine
  let unsubscribeEngine: (() => void) | null = null
  let sawEvalFailureInCurrentRun = false

  function persistStateSnapshot(): void {
    saveState({
      currentGoal: store.currentGoal,
      currentPlan: store.currentPlan ? deepClone(store.currentPlan) : null,
      routingPolicy: store.routingPolicy,
      seed: store.seed,
      backendUrl: store.backendUrl,
    })
  }

  function recomputeMetrics(): void {
    const taskList = store.currentPlan?.tasks ?? []
    const states = Object.values(store.taskStates)

    let completedCount = 0
    let failedCount = 0
    let runningCount = 0
    let totalTokens = 0
    let totalLatencyMs = 0
    let totalCostUsd = 0

    for (const st of states) {
      if (st.status === 'completed') {
        completedCount += 1
        totalTokens += st.total_tokens ?? 0
        totalLatencyMs += st.latency_ms ?? 0
        totalCostUsd += st.cost_usd ?? 0
      } else if (st.status === 'failed') {
        failedCount += 1
      } else if (st.status === 'running') {
        runningCount += 1
      }
    }

    const maxParallelism = Math.max(store.metrics.maxParallelism, runningCount)
    store.metrics = {
      completedCount,
      failedCount,
      runningCount,
      totalTasks: Math.max(taskList.length, states.length),
      totalTokens,
      totalLatencyMs,
      totalCostUsd: Number(totalCostUsd.toFixed(6)),
      maxParallelism,
    }

    if (maxParallelism >= 2) {
      store.recordAction('parallel_observed', { maxParallelism })
    }
  }

  function ensureTaskRuntime(
    taskId: string,
    agentId?: string | null,
    modelId?: string | null
  ): TaskRuntimeState {
    let existing = store.taskStates[taskId]
    if (!existing) {
      const planTask = store.currentPlan?.tasks.find((t) => t.id === taskId)
      existing = {
        task_id: taskId,
        status: 'pending',
        attempt: 1,
        agent_id: agentId ?? planTask?.agent_id ?? '',
        model_id: modelId ?? planTask?.model_id ?? '',
        waiting_on: planTask ? [...planTask.depends_on] : [],
      }
      store.taskStates[taskId] = existing
    } else {
      if (agentId) existing.agent_id = agentId
      if (modelId) existing.model_id = modelId
    }
    return existing
  }

  function syncPlanFromPayload(updatedPlan: Plan): void {
    store.currentPlan = deepClone(updatedPlan)
    for (const task of updatedPlan.tasks) {
      if (!store.taskStates[task.id]) {
        store.taskStates[task.id] = {
          task_id: task.id,
          status: 'pending',
          attempt: 1,
          agent_id: task.agent_id,
          model_id: task.model_id,
          waiting_on: [...task.depends_on],
        }
      }
    }
    persistStateSnapshot()
  }

  function handleRunEvent(event: RunEvent): void {
    store.events.push(event)
    if (event.run_id && event.run_id !== 'session') {
      store.runId = event.run_id
    }

    const payload = (event.payload ?? {}) as Record<string, unknown>

    switch (event.type) {
      case 'run_started': {
        sawEvalFailureInCurrentRun = false
        store.runStatus = 'running'
        store.aggregation = null
        store.evaluations = []
        store.taskStates = createInitialTaskStates(store.currentPlan)
        store.metrics = createEmptyMetrics(store.currentPlan?.tasks.length ?? 0)
        break
      }

      case 'plan_ready': {
        const planData = payload.plan as Plan | undefined
        if (planData && Array.isArray(planData.tasks)) {
          syncPlanFromPayload(planData)
        }
        break
      }

      case 'agent_routed': {
        if (event.task_id) {
          const rt = ensureTaskRuntime(event.task_id, event.agent_id, event.model_id)
          if (event.agent_id) rt.agent_id = event.agent_id
          if (event.model_id) rt.model_id = event.model_id

          const planTask = store.currentPlan?.tasks.find((t) => t.id === event.task_id)
          if (planTask) {
            if (event.agent_id) planTask.agent_id = event.agent_id
            if (event.model_id) planTask.model_id = event.model_id
            if (typeof payload.route_reason === 'string') {
              planTask.route_reason = payload.route_reason
            }
          }
        }
        break
      }

      case 'task_waiting': {
        if (event.task_id) {
          const rt = ensureTaskRuntime(event.task_id, event.agent_id, event.model_id)
          rt.status = 'waiting'
          if (Array.isArray(payload.waiting_on)) {
            rt.waiting_on = payload.waiting_on.filter((x): x is string => typeof x === 'string')
          }
        }
        break
      }

      case 'task_ready': {
        if (event.task_id) {
          const rt = ensureTaskRuntime(event.task_id, event.agent_id, event.model_id)
          rt.status = 'ready'
          rt.waiting_on = []
        }
        break
      }

      case 'task_dispatched': {
        if (event.task_id) {
          const rt = ensureTaskRuntime(event.task_id, event.agent_id, event.model_id)
          if (typeof payload.attempt === 'number') rt.attempt = payload.attempt
          rt.waiting_on = []
        }
        break
      }

      case 'task_started': {
        if (event.task_id) {
          const rt = ensureTaskRuntime(event.task_id, event.agent_id, event.model_id)
          rt.status = 'running'
          rt.started_at = event.ts
          rt.error = undefined
          if (typeof payload.attempt === 'number') rt.attempt = payload.attempt
        }
        break
      }

      case 'task_completed': {
        if (event.task_id) {
          const rt = ensureTaskRuntime(event.task_id, event.agent_id, event.model_id)
          rt.status = 'completed'
          rt.completed_at = event.ts
          rt.waiting_on = []
          rt.error = undefined
          if (typeof payload.input === 'string') rt.input = payload.input
          if (typeof payload.output === 'string') rt.output = payload.output
          if (typeof payload.latency_ms === 'number') rt.latency_ms = payload.latency_ms
          if (typeof payload.prompt_tokens === 'number') rt.prompt_tokens = payload.prompt_tokens
          if (typeof payload.completion_tokens === 'number') {
            rt.completion_tokens = payload.completion_tokens
          }
          if (typeof payload.total_tokens === 'number') rt.total_tokens = payload.total_tokens
          if (typeof payload.cost_usd === 'number') rt.cost_usd = payload.cost_usd
          rt.cost_is_estimate =
            typeof payload.cost_is_estimate === 'boolean' ? payload.cost_is_estimate : true
          if (typeof payload.attempt === 'number') rt.attempt = payload.attempt
        }
        break
      }

      case 'task_failed': {
        if (event.task_id) {
          const rt = ensureTaskRuntime(event.task_id, event.agent_id, event.model_id)
          rt.status = 'failed'
          rt.error = typeof payload.error === 'string' ? payload.error : '任务执行失败'
          if (typeof payload.attempt === 'number') rt.attempt = payload.attempt
        }
        break
      }

      case 'task_retry': {
        if (event.task_id) {
          const rt = ensureTaskRuntime(event.task_id, event.agent_id, event.model_id)
          rt.status = 'retrying'
          if (typeof payload.attempt === 'number') rt.attempt = payload.attempt
          if (store.runStatus === 'failed') {
            store.runStatus = 'running'
          }
          store.recordAction('failure_retried', { taskId: event.task_id })
        }
        break
      }

      case 'task_skipped': {
        if (event.task_id) {
          const rt = ensureTaskRuntime(event.task_id, event.agent_id, event.model_id)
          rt.status = 'skipped'
        }
        break
      }

      case 'aggregation_completed': {
        const rawSections = Array.isArray(payload.sections) ? payload.sections : []
        const sections = rawSections
          .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
          .map((s, idx) => ({
            task_id: String(s.task_id ?? ''),
            title: String(s.title ?? ''),
            agent_id: String(s.agent_id ?? ''),
            model_id: String(s.model_id ?? ''),
            order: typeof s.order === 'number' ? s.order : idx + 1,
            content: String(s.content ?? ''),
          }))

        const agg: AggregationPayload = {
          summary: typeof payload.summary === 'string' ? payload.summary : '',
          merged_output: typeof payload.merged_output === 'string' ? payload.merged_output : '',
          sections,
          source_task_ids: Array.isArray(payload.source_task_ids)
            ? payload.source_task_ids.filter((id): id is string => typeof id === 'string')
            : sections.map((s) => s.task_id),
        }
        store.aggregation = agg
        break
      }

      case 'evaluation_failed': {
        sawEvalFailureInCurrentRun = true
        const evalResult = parseEvaluationPayload(payload, false, store.evaluations.length + 1)
        store.evaluations.push(evalResult)
        break
      }

      case 'evaluation_completed': {
        const evalResult = parseEvaluationPayload(payload, true, store.evaluations.length + 1)
        store.evaluations.push(evalResult)
        break
      }

      case 'replan': {
        const updatedPlan = (payload.updated_plan ?? payload.plan) as Plan | undefined
        if (updatedPlan && Array.isArray(updatedPlan.tasks)) {
          syncPlanFromPayload(updatedPlan)
        } else if (Array.isArray(payload.inserted_tasks) && store.currentPlan) {
          for (const rawTask of payload.inserted_tasks) {
            const t = rawTask as TaskNode
            if (t?.id && !store.currentPlan.tasks.some((item) => item.id === t.id)) {
              store.currentPlan.tasks.push(deepClone(t))
              ensureTaskRuntime(t.id, t.agent_id, t.model_id)
            }
          }
          persistStateSnapshot()
        }
        store.recordAction('eval_replanned', { taskId: event.task_id })
        break
      }

      case 'task_inserted': {
        const updatedPlan = (payload.updated_plan ?? payload.plan) as Plan | undefined
        if (updatedPlan && Array.isArray(updatedPlan.tasks)) {
          syncPlanFromPayload(updatedPlan)
        } else if (payload.task && typeof payload.task === 'object' && store.currentPlan) {
          const inserted = deepClone(payload.task as TaskNode)
          if (!store.currentPlan.tasks.some((t) => t.id === inserted.id)) {
            store.currentPlan.tasks.push(inserted)
          }
          ensureTaskRuntime(inserted.id, inserted.agent_id, inserted.model_id)
          persistStateSnapshot()
        }
        if (store.runStatus === 'completed' || store.runStatus === 'failed') {
          store.runStatus = 'running'
        }
        if (payload.source === 'replan' || sawEvalFailureInCurrentRun) {
          store.recordAction('eval_replanned', { taskId: event.task_id })
        }
        break
      }

      case 'run_paused': {
        store.runStatus = 'paused'
        break
      }

      case 'run_resumed': {
        store.runStatus = 'running'
        break
      }

      case 'run_completed': {
        store.runStatus = 'completed'
        break
      }

      case 'run_failed': {
        store.runStatus = 'failed'
        break
      }

      default:
        break
    }

    recomputeMetrics()
  }

  function bindActiveEngine(engine: OrchestrationEngine): void {
    if (unsubscribeEngine) {
      unsubscribeEngine()
      unsubscribeEngine = null
    }
    activeEngine = engine
    unsubscribeEngine = engine.onEvent(handleRunEvent)
  }

  function fallbackToMock(message: string): void {
    if (liveEngine) {
      liveEngine.dispose()
      liveEngine = null
    }
    bindActiveEngine(mockEngine)
    store.engineKind = 'mock-browser'
    store.backendConnected = false
    store.backendStatusMessage = message
    if (store.runStatus === 'running') {
      store.runStatus = 'idle'
    }
  }

  const store: LabStore = reactive({
    // Navigation (Studio Dashboard landing)
    activeModule: 'dashboard' as AppModuleId,
    setActiveModule(module: AppModuleId) {
      store.activeModule = module
    },

    // Engine & Backend connection (default Mock; ZERO network probes on startup)
    engineKind: 'mock-browser' as EngineKind,
    backendUrl: saved?.backendUrl?.trim() || 'http://127.0.0.1:8000',
    backendConnected: false,
    backendStatusMessage: '当前使用浏览器内置 Mock Engine，无需配置后端或 API Key。',

    async connectBackend(url: string): Promise<boolean> {
      const normalizedUrl = url.trim().replace(/\/+$/, '') || 'http://127.0.0.1:8000'
      store.backendUrl = normalizedUrl
      persistStateSnapshot()

      const candidate = new LiveBackendEngine({
        baseUrl: normalizedUrl,
        onConnectionLost(reason) {
          fallbackToMock(reason)
        },
      })
      candidate.setDefaultContext(store.seed, store.routingPolicy)

      try {
        const health = await candidate.checkHealth()
        // Optionally sync model registry from backend (keeps configured Key status accurate)
        try {
          const remoteModels = await candidate.fetchModels()
          if (remoteModels.length > 0) {
            store.models = remoteModels
            // Ensure agents' allowed_models can route to backend model IDs seamlessly
            const remoteIds = remoteModels.map((m) => m.id)
            for (const agent of store.agents) {
              const merged = Array.from(new Set([...agent.allowed_models, ...remoteIds]))
              agent.allowed_models = merged
            }
          }
        } catch {
          // Non-fatal: keep existing models
        }

        if (liveEngine) {
          liveEngine.dispose()
        }
        mockEngine.reset()
        liveEngine = candidate
        bindActiveEngine(liveEngine)

        store.engineKind = 'live-backend'
        store.backendConnected = true
        const providerCount = Array.isArray(health.providers)
          ? health.providers.filter(
              (p) => typeof p === 'object' && p !== null && 'configured' in p && p.configured
            ).length
          : 0
        const modeLabel = health.mode === 'llm' ? '真实模型模式' : '后端 Mock 模式'
        store.backendStatusMessage = `已连接后端（${modeLabel}，就绪提供方 ${providerCount} 个），事件流由 FastAPI + LangGraph 驱动。`
        store.recomputeRouting()
        return true
      } catch (err) {
        candidate.dispose()
        const detail = err instanceof Error ? err.message : '连接失败'
        fallbackToMock(`连接后端失败（${detail}），已平滑保持浏览器 Mock Engine 运行。`)
        return false
      }
    },

    disconnectBackend() {
      fallbackToMock('已断开后端连接并切回浏览器内置 Mock Engine。')
      // Restore default browser models
      store.models = deepClone(DEFAULT_MODELS)
      store.recomputeRouting()
    },

    // Plans & Presets
    presets: deepClone(PRESET_SCENARIOS),
    currentGoal: initialGoal,
    currentPlan: initialPlan,
    selectedTaskId: initialPlan.tasks[0]?.id ?? null,
    isDecomposing: false,

    async decomposeGoal(goal: string): Promise<Plan | null> {
      const cleaned = goal.trim()
      if (!cleaned) return null
      store.currentGoal = cleaned
      store.isDecomposing = true
      mockEngine.setDefaultSeed(store.seed)
      liveEngine?.setDefaultContext(store.seed, store.routingPolicy)

      try {
        let rawPlan: Plan
        if (activeEngine.kind === 'live-backend' && liveEngine) {
          try {
            rawPlan = await liveEngine.decompose(cleaned, store.seed)
          } catch (err) {
            const detail = err instanceof Error ? err.message : '请求失败'
            fallbackToMock(`后端拆解异常（${detail}），已自动回退浏览器 Mock Engine 完成拆解。`)
            rawPlan = await mockEngine.decompose(cleaned, store.seed)
          }
        } else {
          rawPlan = await mockEngine.decompose(cleaned, store.seed)
        }

        const routed = routePlan(rawPlan, store.agents, store.models, store.routingPolicy)
        store.resetRun()
        store.currentPlan = routed
        store.selectedTaskId = routed.tasks[0]?.id ?? null
        store.taskStates = createInitialTaskStates(routed)
        store.metrics = createEmptyMetrics(routed.tasks.length)
        persistStateSnapshot()
        store.recordAction('task_decomposed', { goal: cleaned, taskCount: routed.tasks.length })
        return routed
      } finally {
        store.isDecomposing = false
      }
    },

    loadPreset(presetId: string) {
      const alias = presetId === 'replan-demo' ? 'eval-replan-demo' : presetId
      const found = store.presets.find((p) => p.id === alias)
      if (!found) return

      store.resetRun()
      store.currentGoal = found.goal
      store.seed = found.seed
      mockEngine.setDefaultSeed(found.seed)
      if (found.recommended_policy) {
        store.routingPolicy = found.recommended_policy
      }
      store.forceEvalFailOnce = Boolean(found.force_eval_fail_once)
      store.failureInjections = deepClone(found.failure_injection ?? [])

      const routed = routePlan(
        deepClone(found.plan),
        store.agents,
        store.models,
        store.routingPolicy
      )
      store.currentPlan = routed
      store.selectedTaskId = routed.tasks[0]?.id ?? null
      store.taskStates = createInitialTaskStates(routed)
      store.metrics = createEmptyMetrics(routed.tasks.length)
      persistStateSnapshot()
    },

    updatePlan(plan: Plan) {
      const cloned = deepClone(plan)
      store.currentPlan = cloned
      store.currentGoal = cloned.goal
      if (store.selectedTaskId && !cloned.tasks.some((t) => t.id === store.selectedTaskId)) {
        store.selectedTaskId = cloned.tasks[0]?.id ?? null
      }
      if (store.runStatus === 'idle') {
        store.taskStates = createInitialTaskStates(cloned)
        store.metrics = createEmptyMetrics(cloned.tasks.length)
      }
      persistStateSnapshot()
    },

    selectTask(taskId: string | null) {
      store.selectedTaskId = taskId
    },

    // Scheduler & Routing config
    agents: initialAgents,
    models: initialModels,
    routingPolicy: initialPolicy,
    speed: 1,
    seed: initialSeed,
    failureInjections: [] as FailureInjection[],
    forceEvalFailOnce: false,

    setRoutingPolicy(policy: RoutingPolicy) {
      store.routingPolicy = policy
      liveEngine?.setDefaultContext(store.seed, policy)
      store.recomputeRouting()
      persistStateSnapshot()
      store.recordAction('route_compared', { policy })
    },

    updateAgent(agentId: string, patch: Partial<AgentSpec>) {
      const target = store.agents.find((a) => a.id === agentId)
      if (!target) return
      Object.assign(target, patch)
      store.recomputeRouting()
    },

    updateModel(modelId: string, patch: Partial<ModelSpec>) {
      const target = store.models.find((m) => m.id === modelId)
      if (!target) return
      Object.assign(target, patch)
      store.recomputeRouting()
    },

    setSpeed(speed: number) {
      const safe = Math.max(0.25, Math.min(4, Number.isFinite(speed) ? speed : 1))
      store.speed = safe
      mockEngine.setSpeed(safe)
    },

    setSeed(seed: number) {
      const safe = Number.isFinite(seed) ? Math.max(0, Math.floor(seed)) : 42
      store.seed = safe
      mockEngine.setDefaultSeed(safe)
      liveEngine?.setDefaultContext(safe, store.routingPolicy)
      persistStateSnapshot()
    },

    setFailureInjections(injections: FailureInjection[]) {
      store.failureInjections = deepClone(injections)
    },

    setForceEvalFailOnce(enabled: boolean) {
      store.forceEvalFailOnce = Boolean(enabled)
    },

    recomputeRouting() {
      if (!store.currentPlan) return
      const routed = routePlan(
        store.currentPlan,
        store.agents,
        store.models,
        store.routingPolicy
      )
      store.currentPlan = routed
      for (const task of routed.tasks) {
        const rt = store.taskStates[task.id]
        if (rt && (rt.status === 'pending' || rt.status === 'waiting')) {
          rt.agent_id = task.agent_id
          rt.model_id = task.model_id
        }
      }
      persistStateSnapshot()
    },

    // Execution state
    runStatus: 'idle' as RunStatus,
    runId: null as string | null,
    events: [] as RunEvent[],
    taskStates: createInitialTaskStates(initialPlan),
    aggregation: null as AggregationPayload | null,
    evaluations: [] as EvaluationPayload[],
    metrics: createEmptyMetrics(initialPlan.tasks.length),

    startRun() {
      if (!store.currentPlan || store.currentPlan.tasks.length === 0) return

      // Ensure latest routing applied before launch
      store.recomputeRouting()

      const planToRun = deepClone(store.currentPlan)
      const config: RunConfig = {
        agents: deepClone(store.agents),
        models: deepClone(store.models),
        routing_policy: store.routingPolicy,
        speed: store.speed,
        seed: store.seed,
        failure_injection: deepClone(store.failureInjections),
        max_retries: 2,
        force_eval_fail_once: store.forceEvalFailOnce,
      }

      sawEvalFailureInCurrentRun = false
      store.events = []
      store.aggregation = null
      store.evaluations = []
      store.taskStates = createInitialTaskStates(planToRun)
      store.metrics = createEmptyMetrics(planToRun.tasks.length)
      store.runStatus = 'running'

      activeEngine.start(planToRun, config)
    },

    pauseRun() {
      if (store.runStatus !== 'running') return
      activeEngine.pause()
    },

    resumeRun() {
      if (store.runStatus !== 'paused') return
      activeEngine.resume()
    },

    stepRun() {
      if (store.runStatus === 'idle') {
        store.startRun()
        activeEngine.pause()
        activeEngine.step()
        store.recordAction('step_executed')
        return
      }
      if (store.runStatus === 'paused' || store.runStatus === 'running') {
        activeEngine.step()
        store.recordAction('step_executed')
      }
    },

    retryTask(taskId: string) {
      if (!taskId) return
      activeEngine.retry(taskId)
    },

    insertDynamicTask(task: TaskNode, dependsOn: string[]) {
      if (!store.currentPlan) return

      if (store.runStatus === 'idle' && !store.runId) {
        // Not running yet: mutate plan directly so user sees the task immediately
        const existingIds = new Set(store.currentPlan.tasks.map((t) => t.id))
        let safeId = task.id.trim() || `t_dyn_${store.currentPlan.tasks.length + 1}`
        let suffix = 1
        while (existingIds.has(safeId)) {
          safeId = `${task.id.trim() || 't_dyn'}_${suffix++}`
        }
        const validDeps = dependsOn.filter((d) => existingIds.has(d) && d !== safeId)
        const routed = routeTaskNode(
          { ...task, id: safeId, depends_on: validDeps },
          store.agents,
          store.models,
          store.routingPolicy
        )
        store.currentPlan.tasks.push(routed)
        store.taskStates[routed.id] = {
          task_id: routed.id,
          status: 'pending',
          attempt: 1,
          agent_id: routed.agent_id,
          model_id: routed.model_id,
          waiting_on: [...validDeps],
        }
        store.selectedTaskId = routed.id
        recomputeMetrics()
        persistStateSnapshot()
        return
      }

      activeEngine.insertTask(deepClone(task), [...dependsOn])
    },

    resetRun() {
      activeEngine.reset()
      sawEvalFailureInCurrentRun = false
      store.runStatus = 'idle'
      store.runId = null
      store.events = []
      store.aggregation = null
      store.evaluations = []
      store.taskStates = createInitialTaskStates(store.currentPlan)
      store.metrics = createEmptyMetrics(store.currentPlan?.tasks.length ?? 0)
    },

    // Drawers
    inspectorOpen: false,
    settingsOpen: false,
    setInspectorOpen(open: boolean) {
      store.inspectorOpen = open
    },
    setSettingsOpen(open: boolean) {
      store.settingsOpen = open
    },

    // Guided Learning Missions
    missions: DEFAULT_MISSIONS,
    completedMissionIds: loadSavedMissions(),
    recordAction(action: string) {
      const matched = store.missions.find((m) => m.triggerAction === action)
      if (matched && !store.completedMissionIds.includes(matched.id)) {
        store.completedMissionIds.push(matched.id)
        saveMissions(store.completedMissionIds)
      }
    },
    resetMissionProgress() {
      store.completedMissionIds = []
      saveMissions([])
    },
  })

  bindActiveEngine(mockEngine)

  return store
}
