import { reactive } from 'vue'
import type {
  AgentSpec,
  FailureInjection,
  ModelSpec,
  Plan,
  PresetScenario,
  RoutingPolicy,
  TaskNode,
} from './protocol'
import type { AppModuleId, LabStore, MissionDefinition } from './store'

export const DEFAULT_MISSIONS: MissionDefinition[] = [
  {
    id: 'arch-explore',
    order: 1,
    title: '认识编排核心角色',
    module: 'architecture',
    summary: '梳理 Planner、Router、Scheduler、Worker、Aggregator 与 Evaluator 六个节点的职责边界。',
    concept:
      '大模型编排不是单次 Prompt 调用，而是将“任务拆解 → 能力路由 → 依赖调度 → 并发执行 → 结果聚合 → 质量评估”拆分为职责清晰的确定性状态机节点。当 Evaluator 发现结果不达标时，闭环回退到 Planner / Scheduler 触发重试或重规划。',
    scenario:
      '当团队需要自动化生成一份“季度财报投资备忘录”时，单次对话容易遗漏风险核查或数据交叉验证；通过多节点编排，调研、财务分析、写作与审校各司其职，失败节点可局部重试而不必推倒重来。',
    objective: '在「架构学习」中点击查看至少 3 个核心角色，并播放或单步推进「执行过程讲解」。',
    triggerAction: 'arch_explored',
  },
  {
    id: 'decompose-task',
    order: 2,
    title: '拆解复杂任务并查看结构化 JSON',
    module: 'decomposition',
    summary: '将一句自然语言目标转化为通过 Schema 校验的结构化任务清单与 DAG 图。',
    concept:
      'Planner 节点通过受约束的 Structured Output（Pydantic Schema）输出任务数组，每个子任务明确任务类型、复杂度与前置依赖 depends_on，避免自由文本解析带来的脆弱性。',
    scenario:
      '产品经理输入“为新产品发布制定上线方案”，系统自动拆解为竞品调研、核心卖点提炼、发布节奏规划、营销文案撰写与风险评审 6 个子任务。',
    objective: '在「任务拆解」中选择预设或输入自定义目标执行拆解，并检查右侧结构化 JSON。',
    triggerAction: 'task_decomposed',
  },
  {
    id: 'dag-edit',
    order: 3,
    title: '拖拽节点或调整任务依赖关系',
    module: 'decomposition',
    summary: '直接操作 DAG 节点布局与依赖连线，观察 JSON 与依赖列表的双向同步。',
    concept:
      '有向无环图（DAG）是编排系统的执行契约。修改一条依赖边会直接改变上游数据的传递顺序以及可并行执行的分支集合。',
    scenario:
      '你发现“安全审计”不必等待“宣传文案”完成，只需依赖“架构设计”即可提前并行开展；在画布上删去多余依赖边即可缩短关键路径耗时。',
    objective: '在「任务拆解」中拖拽任意 DAG 节点，或新增 / 删除一条任务依赖边。',
    triggerAction: 'dag_edited',
  },
  {
    id: 'cycle-detect',
    order: 4,
    title: '制造依赖环并观察环检测拒绝提示',
    module: 'decomposition',
    summary: '尝试把下游节点的输出连回上游节点，触发拓扑环检测机制。',
    concept:
      '调度器依赖拓扑排序推进任务。如果任务 A 等待 B、B 又等待 A，就会形成死锁环路。编排系统必须在编辑期与规划期通过 DFS / Kahn 算法实时拦截成环连线并指出完整环路径。',
    scenario:
      '人工调整复杂研发流水线时误将“发布验证”设为了“需求调研”的前置依赖，系统立刻拒绝连线并高亮环路径，防止运行期永久阻塞。',
    objective: '在「任务拆解」中从下游节点拖线连向其上游祖先节点，触发环检测错误提示。',
    triggerAction: 'cycle_detected',
  },
  {
    id: 'route-compare',
    order: 5,
    title: '切换路由策略比较 Agent 与模型分配',
    module: 'scheduler',
    summary: '在 balanced、quality、cost、speed 四种策略间切换，观察模型与路由理由变化。',
    concept:
      '并非所有子任务都需要最昂贵的旗舰模型。Router 依据任务类型、复杂度、Agent 专长与策略偏好，将简单检索路由给快速低价模型，将核心编码或高复杂度推理路由给强能力模型，从而平衡质量、延迟与成本。',
    scenario:
      '同样一份缓存模块开发任务，在 cost 策略下文档整理分配给 mock-fast，而在 quality 策略下关键架构与编码任务全部升级至 mock-strong。',
    objective: '在「智能调度」中切换一次路由策略或调整 Agent/模型配置，观察右侧分配结果与路由理由更新。',
    triggerAction: 'route_compared',
  },
  {
    id: 'parallel-run',
    order: 6,
    title: '观察无依赖分支的并行执行',
    module: 'execution',
    summary: '启动包含多条独立分支的 DAG，观察多个 Worker 同时进入 running 状态。',
    concept:
      'Scheduler 在每个调度节拍扫描所有前置依赖已完成的就绪任务，将其同时派发给多个 Worker 并发执行，显著压缩端到端总延迟。',
    scenario:
      '市场调研与技术选型彼此独立，两者在同一个时间窗口并行推进，完成后再汇合到架构整合任务。',
    objective: '启动一次包含并行分支的运行，并在「执行可视化」或「智能调度」中观察最大并行度 >= 2。',
    triggerAction: 'parallel_observed',
  },
  {
    id: 'pause-step',
    order: 7,
    title: '暂停运行并单步推进调度节拍',
    module: 'scheduler',
    summary: '在运行中按下暂停，通过单步按钮逐个事件观察状态迁移。',
    concept:
      '可控的状态机不仅能全速跑完，还支持冻结在任意调度点上。单步推进将异步并发过程拆解为可逐拍检查的离散事件，便于排查依赖等待与路由决策。',
    scenario:
      '调试复杂多 Agent 流水线时，暂停在首轮任务派发之后，逐拍核对每个任务从 ready → running → completed 的事件载荷与耗时。',
    objective: '在运行过程中执行一次「暂停」，再点击一次「单步」推进调度。',
    triggerAction: 'step_executed',
  },
  {
    id: 'failure-retry',
    order: 8,
    title: '注入任务失败并观察自动重试恢复',
    module: 'evaluation',
    summary: '指定某个任务在首次尝试失败，观察系统自动退避重试或手动重试恢复。',
    concept:
      '真实 LLM API 会遇到限流、超时或格式解析失败。编排层将失败收敛在单个任务节点内，通过 task_failed → task_retry 事件闭环局部重试，避免整条流水线白费。',
    scenario:
      '调用外部模型生成代码模块时第 1 次返回格式异常，调度器保留上游已完成结果，仅对失败节点发起第 2 次重试并最终完成。',
    objective: '在「结果评估」或调度配置中注入一次任务失败并运行，观察到重试事件发生。',
    triggerAction: 'failure_retried',
  },
  {
    id: 'eval-replan',
    order: 9,
    title: '触发评估失败与动态重规划闭环',
    module: 'evaluation',
    summary: '开启首次评估不通过开关，观察 Evaluator 反馈触发动态插入修正任务并再次评估通过。',
    concept:
      'Aggregator 汇总产出后，Evaluator 按结构化评分维度逐项核验。若未达标，系统发出 evaluation_failed 与 replan / task_inserted 事件，在运行中的 DAG 动态追加修正节点并重新聚合评估。',
    scenario:
      '投资备忘录初稿缺少量化风险对冲章节，Evaluator 判定覆盖度不足，系统自动追加一个“补充风险量化分析”修正任务，执行完成后复评通过。',
    objective: '在「结果评估」中触发一次评估失败重规划，观察 DAG 新增修正任务并完成二次评估。',
    triggerAction: 'eval_replanned',
  },
  {
    id: 'inspect-runtime',
    order: 10,
    title: '通过检查抽屉核对真实日志与源码',
    module: 'learning',
    summary: '打开检查抽屉，按组件过滤运行日志，并对照查看仓库中的真实后端源码。',
    concept:
      '可视化只是窗口，真正的工程掌握来自于把界面事件与底层的 LangGraph 状态图、Pydantic Schema、路由函数和调度循环一一对应起来。',
    scenario:
      '定位某次模型选择原因时，在检查抽屉过滤 router 日志，同时切换到关键源码标签核对路由打分逻辑。',
    objective: '点击顶部「检查抽屉」，分别查看「运行日志」与「关键源码」标签页。',
    triggerAction: 'inspector_viewed',
  },
]

const STORAGE_KEY_MISSIONS = 'aol-v1-missions'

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
    // Ignore storage quota errors in restricted browsers
  }
}

const DEFAULT_PLAN: Plan = {
  plan_id: 'plan_product_launch_default',
  goal: '为新产品发布制定上线方案',
  source: 'mock',
  tasks: [
    {
      id: 't1',
      title: '市场与竞品上线策略调研',
      description: '梳理同类产品发布节奏、核心渠道与用户痛点。',
      task_type: 'research',
      complexity: 'medium',
      depends_on: [],
      agent_id: 'research',
      model_id: 'mock-fast',
      route_reason: 'research 任务优先分配低延迟检索模型',
    },
    {
      id: 't2',
      title: '核心指标与受众分层分析',
      description: '定义首月留存、转化漏斗与目标客群画像。',
      task_type: 'analysis',
      complexity: 'medium',
      depends_on: [],
      agent_id: 'analyst',
      model_id: 'mock-balanced',
      route_reason: 'analysis 任务匹配均衡分析模型',
    },
    {
      id: 't3',
      title: '分阶段上线里程碑规划',
      description: '结合调研与指标制定灰度发布与全量上线时间线。',
      task_type: 'planning',
      complexity: 'high',
      depends_on: ['t1', 't2'],
      agent_id: 'analyst',
      model_id: 'mock-strong',
      route_reason: '高复杂度规划任务优先使用强推理模型',
    },
    {
      id: 't4',
      title: '撰写发布公告与渠道物料',
      description: '产出官网发布页、客户邮件与社群说明文案。',
      task_type: 'writing',
      complexity: 'medium',
      depends_on: ['t3'],
      agent_id: 'writer',
      model_id: 'mock-balanced',
      route_reason: 'writing 任务路由给写作 Agent 与均衡模型',
    },
  ],
}

const DEFAULT_PRESETS: PresetScenario[] = [
  {
    id: 'product-launch',
    title: '新产品发布上线方案',
    category: '产品规划',
    description: '包含并行调研分析、里程碑制定与发布物料撰写的典型 DAG。',
    goal: DEFAULT_PLAN.goal,
    seed: 42,
    recommended_policy: 'balanced',
    plan: DEFAULT_PLAN,
  },
]

const DEFAULT_AGENTS: AgentSpec[] = [
  {
    id: 'research',
    name: 'Research Agent',
    role: '信息调研',
    description: '擅长背景资料收集、竞品对比与事实核查。',
    enabled: true,
    specialties: ['research'],
    allowed_models: ['mock-fast', 'mock-balanced', 'mock-strong'],
  },
  {
    id: 'coder',
    name: 'Coder Agent',
    role: '工程实现',
    description: '擅长接口设计、核心代码实现与单元测试。',
    enabled: true,
    specialties: ['code'],
    allowed_models: ['mock-balanced', 'mock-strong'],
  },
  {
    id: 'analyst',
    name: 'Analyst Agent',
    role: '数据分析与规划',
    description: '擅长结构化分析、指标建模与路径规划。',
    enabled: true,
    specialties: ['analysis', 'planning'],
    allowed_models: ['mock-balanced', 'mock-strong'],
  },
  {
    id: 'writer',
    name: 'Writer Agent',
    role: '内容撰写',
    description: '擅长文档组织、对外沟通材料与总结报告。',
    enabled: true,
    specialties: ['writing'],
    allowed_models: ['mock-fast', 'mock-balanced'],
  },
  {
    id: 'critic',
    name: 'Critic Agent',
    role: '质量审校',
    description: '擅长逻辑校验、风险识别与补缺修正。',
    enabled: true,
    specialties: ['review'],
    allowed_models: ['mock-balanced', 'mock-strong'],
  },
]

const DEFAULT_MODELS: ModelSpec[] = [
  {
    id: 'mock-fast',
    name: 'Mock Fast',
    provider: 'mock',
    requires_api_key: false,
    configured: true,
    speed_tier: 'fast',
    quality_tier: 'standard',
    input_cost_per_1m_usd: 0.15,
    output_cost_per_1m_usd: 0.6,
    context_window: 32000,
    pricing_note: '示例配置，可修改',
    enabled: true,
  },
  {
    id: 'mock-balanced',
    name: 'Mock Balanced',
    provider: 'mock',
    requires_api_key: false,
    configured: true,
    speed_tier: 'medium',
    quality_tier: 'high',
    input_cost_per_1m_usd: 0.8,
    output_cost_per_1m_usd: 2.4,
    context_window: 64000,
    pricing_note: '示例配置，可修改',
    enabled: true,
  },
  {
    id: 'mock-strong',
    name: 'Mock Strong',
    provider: 'mock',
    requires_api_key: false,
    configured: true,
    speed_tier: 'slow',
    quality_tier: 'frontier',
    input_cost_per_1m_usd: 2.5,
    output_cost_per_1m_usd: 10.0,
    context_window: 128000,
    pricing_note: '示例配置，可修改',
    enabled: true,
  },
]

/**
 * Temporary placeholder store used only before Workstream D's real labStore.ts is integrated.
 */
export function createPlaceholderStore(): LabStore {
  const store: LabStore = reactive({
    activeModule: 'architecture' as AppModuleId,
    setActiveModule(module: AppModuleId) {
      store.activeModule = module
    },

    engineKind: 'mock-browser' as const,
    backendUrl: 'http://127.0.0.1:8000',
    backendConnected: false,
    backendStatusMessage: '当前使用浏览器内置 Mock Engine，无需配置后端或 API Key。',
    async connectBackend(url: string) {
      store.backendUrl = url.trim() || 'http://127.0.0.1:8000'
      store.backendConnected = false
      store.engineKind = 'mock-browser'
      store.backendStatusMessage = '后端连接模块待集成（当前保持 Mock Engine 运行）。'
      return false
    },
    disconnectBackend() {
      store.backendConnected = false
      store.engineKind = 'mock-browser'
      store.backendStatusMessage = '已切回浏览器内置 Mock Engine。'
    },

    presets: DEFAULT_PRESETS,
    currentGoal: DEFAULT_PLAN.goal,
    currentPlan: DEFAULT_PLAN,
    selectedTaskId: DEFAULT_PLAN.tasks[0]?.id ?? null,
    isDecomposing: false,
    async decomposeGoal(goal: string) {
      store.currentGoal = goal
      return store.currentPlan
    },
    loadPreset(presetId: string) {
      const found = store.presets.find((p) => p.id === presetId)
      if (found) {
        store.currentGoal = found.goal
        store.currentPlan = JSON.parse(JSON.stringify(found.plan)) as Plan
      }
    },
    updatePlan(plan: Plan) {
      store.currentPlan = plan
    },
    selectTask(taskId: string | null) {
      store.selectedTaskId = taskId
    },

    agents: DEFAULT_AGENTS,
    models: DEFAULT_MODELS,
    routingPolicy: 'balanced' as RoutingPolicy,
    speed: 1,
    seed: 42,
    failureInjections: [] as FailureInjection[],
    forceEvalFailOnce: false,
    setRoutingPolicy(policy: RoutingPolicy) {
      store.routingPolicy = policy
    },
    updateAgent(agentId: string, patch: Partial<AgentSpec>) {
      const target = store.agents.find((a) => a.id === agentId)
      if (target) Object.assign(target, patch)
    },
    updateModel(modelId: string, patch: Partial<ModelSpec>) {
      const target = store.models.find((m) => m.id === modelId)
      if (target) Object.assign(target, patch)
    },
    setSpeed(speed: number) {
      store.speed = speed
    },
    setSeed(seed: number) {
      store.seed = seed
    },
    setFailureInjections(injections: FailureInjection[]) {
      store.failureInjections = injections
    },
    setForceEvalFailOnce(enabled: boolean) {
      store.forceEvalFailOnce = enabled
    },
    recomputeRouting() {
      // No-op in placeholder store
    },

    runStatus: 'idle' as const,
    runId: null,
    events: [],
    taskStates: {},
    aggregation: null,
    evaluations: [],
    metrics: {
      completedCount: 0,
      failedCount: 0,
      runningCount: 0,
      totalTasks: DEFAULT_PLAN.tasks.length,
      totalTokens: 0,
      totalLatencyMs: 0,
      totalCostUsd: 0,
      maxParallelism: 0,
    },
    startRun() {
      store.runStatus = 'running'
    },
    pauseRun() {
      store.runStatus = 'paused'
    },
    resumeRun() {
      store.runStatus = 'running'
    },
    stepRun() {
      // No-op in placeholder store
    },
    retryTask(_taskId: string) {
      // No-op in placeholder store
    },
    insertDynamicTask(_task: TaskNode, _dependsOn: string[]) {
      // No-op in placeholder store
    },
    resetRun() {
      store.runStatus = 'idle'
      store.events = []
    },

    inspectorOpen: false,
    settingsOpen: false,
    setInspectorOpen(open: boolean) {
      store.inspectorOpen = open
    },
    setSettingsOpen(open: boolean) {
      store.settingsOpen = open
    },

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

  return store
}
