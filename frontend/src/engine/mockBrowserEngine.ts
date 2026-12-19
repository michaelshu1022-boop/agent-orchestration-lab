import type {
  AggregationPayload,
  AggregationSection,
  EvaluationCheck,
  EvaluationPayload,
  LogComponent,
  LogLevel,
  ModelSpec,
  OrchestrationEngine,
  Plan,
  RunConfig,
  RunEvent,
  RunEventType,
  TaskCompletedPayload,
  TaskNode,
  TaskStatus,
} from '@/contracts'
import { deepClone } from './clone'
import { PRESET_SCENARIOS } from './presets'
import { DEFAULT_AGENTS, DEFAULT_MODELS, routePlan, routeTaskNode } from './router'

// ---------------------------------------------------------------------------
// Deterministic Seeded PRNG (Mulberry32)
// ---------------------------------------------------------------------------

function hashString(input: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function createRng(seed: number): () => number {
  let state = (seed >>> 0) || 1
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function randInt(rng: () => number, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min
}

// ---------------------------------------------------------------------------
// DAG Topological Helpers
// ---------------------------------------------------------------------------

function topologicalOrder(tasks: TaskNode[]): TaskNode[] {
  const byId = new Map<string, TaskNode>()
  const inDegree = new Map<string, number>()
  const dependents = new Map<string, string[]>()

  for (const t of tasks) {
    byId.set(t.id, t)
    inDegree.set(t.id, 0)
    dependents.set(t.id, [])
  }

  for (const t of tasks) {
    for (const dep of t.depends_on) {
      if (byId.has(dep) && dep !== t.id) {
        inDegree.set(t.id, (inDegree.get(t.id) ?? 0) + 1)
        dependents.get(dep)!.push(t.id)
      }
    }
  }

  const queue: string[] = []
  for (const t of tasks) {
    if ((inDegree.get(t.id) ?? 0) === 0) {
      queue.push(t.id)
    }
  }

  const ordered: TaskNode[] = []
  while (queue.length > 0) {
    const current = queue.shift()!
    const node = byId.get(current)
    if (node) ordered.push(node)
    for (const nextId of dependents.get(current) ?? []) {
      const nextDeg = (inDegree.get(nextId) ?? 1) - 1
      inDegree.set(nextId, nextDeg)
      if (nextDeg === 0) {
        queue.push(nextId)
      }
    }
  }

  // Append any unvisited nodes defensively
  for (const t of tasks) {
    if (!ordered.some((o) => o.id === t.id)) {
      ordered.push(t)
    }
  }
  return ordered
}

function findTerminalTaskIds(tasks: TaskNode[]): string[] {
  const dependedOn = new Set<string>()
  for (const t of tasks) {
    for (const dep of t.depends_on) {
      dependedOn.add(dep)
    }
  }
  const terminals = tasks.filter((t) => !dependedOn.has(t.id)).map((t) => t.id)
  if (terminals.length > 0) return terminals
  return tasks.length > 0 ? [tasks[tasks.length - 1]!.id] : []
}

// ---------------------------------------------------------------------------
// Topic-Aware Deterministic Goal Decomposition
// ---------------------------------------------------------------------------

function extractTopicSnippet(goal: string): string {
  const cleaned = goal.trim().replace(/[。！？.!?]+$/g, '')
  if (cleaned.length <= 18) return cleaned
  return `${cleaned.slice(0, 18)}…`
}

type GoalDomain = 'engineering' | 'finance' | 'launch' | 'travel' | 'research' | 'generic'

function detectDomain(goal: string): GoalDomain {
  const lower = goal.toLowerCase()
  if (/(缓存|开源|代码|系统|架构|接口|api|sdk|库|微服务|算法|前端|后端|重构|数据库|部署|测试|cache|service|code|langgraph|agent)/i.test(lower)) {
    return 'engineering'
  }
  if (/(财报|投资|估值|股票|营收|利润|财务|基金|商业模式|现金流|memo|earnings|finance|valuation)/i.test(lower)) {
    return 'finance'
  }
  if (/(产品|上线|发布|营销|增长|推广|运营|活动|品牌|获客|launch|gtm|go-to-market)/i.test(lower)) {
    return 'launch'
  }
  if (/(旅行|旅游|出差|行程|机票|签证|酒店|跨境|攻略|出行|trip|travel|itinerary)/i.test(lower)) {
    return 'travel'
  }
  if (/(调研|报告|论文|综述|白皮书|竞品|对比|研究|评估|趋势|research|report|survey)/i.test(lower)) {
    return 'research'
  }
  return 'generic'
}

export function decomposeGoalDeterministically(goal: string, seed = 42): Plan {
  const trimmed = goal.trim() || '制定复杂任务的自动化多 Agent 编排方案'

  // Check exact match with built-in presets
  const exactPreset = PRESET_SCENARIOS.find((p) => p.goal === trimmed)
  if (exactPreset && seed === exactPreset.seed) {
    return deepClone(exactPreset.plan)
  }

  const combinedSeed = (hashString(trimmed) ^ ((seed >>> 0) * 2654435761)) >>> 0
  const rng = createRng(combinedSeed)
  const domain = detectDomain(trimmed)
  const topic = extractTopicSnippet(trimmed)
  const planId = `plan_${combinedSeed.toString(16).slice(0, 8)}`
  const includeExtraBranch = rng() > 0.45

  let tasks: TaskNode[] = []

  if (domain === 'engineering') {
    tasks = [
      {
        id: 't1',
        title: `「${topic}」需求边界与约束调研`,
        description: `梳理「${trimmed}」的功能边界、性能目标、兼容性约束与现有生态方案。`,
        task_type: 'research',
        complexity: 'low',
        depends_on: [],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't2',
        title: '核心接口契约与架构规划',
        description: `为「${topic}」定义数据结构、模块职责拆分、状态边界与错误处理规范。`,
        task_type: 'planning',
        complexity: 'high',
        depends_on: ['t1'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't3',
        title: '核心模块代码实现',
        description: `依据架构规划实现「${topic}」的主流程逻辑、并发安全控制与边界兜底。`,
        task_type: 'code',
        complexity: 'high',
        depends_on: ['t2'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't4',
        title: '自动化测试与基准压测脚本',
        description: `针对「${topic}」编写单元测试、异常注入用例与吞吐/延迟基准评估脚本。`,
        task_type: 'code',
        complexity: 'medium',
        depends_on: ['t2'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't5',
        title: '代码质量与边界风险审查',
        description: '核查并发竞争条件、资源释放、异常处理路径与测试覆盖完整性。',
        task_type: 'review',
        complexity: 'high',
        depends_on: ['t3', 't4'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't6',
        title: '开发集成文档与变更说明',
        description: `输出「${topic}」的快速接入示例、配置项说明与线上观测指标建议。`,
        task_type: 'writing',
        complexity: 'low',
        depends_on: ['t3'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
    ]
    if (includeExtraBranch) {
      tasks.push({
        id: 't7',
        title: '上线验收与发布清单终审',
        description: '交叉确认文档示例、压测数据与代码审查整改项已全部闭环。',
        task_type: 'review',
        complexity: 'medium',
        depends_on: ['t5', 't6'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      })
    }
  } else if (domain === 'finance') {
    tasks = [
      {
        id: 't1',
        title: `「${topic}」财务报表与核心指标抓取`,
        description: `整理「${trimmed}」涉及的营收、毛利、现金流、费用率与管理层指引。`,
        task_type: 'research',
        complexity: 'low',
        depends_on: [],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't2',
        title: '行业竞争格局与同行对标调研',
        description: '对比主要可比公司的增长质量、市场份额变化与估值中枢。',
        task_type: 'research',
        complexity: 'medium',
        depends_on: [],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't3',
        title: '盈利预测与多情景估值分析',
        description: '建立基准/乐观/谨慎三档敏感性模型，测算安全边际与目标估值区间。',
        task_type: 'analysis',
        complexity: 'high',
        depends_on: ['t1', 't2'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't4',
        title: '核心下行风险与假设压力测试',
        description: '识别利润率波动、客户集中度与宏观周期冲击下的关键风险指标。',
        task_type: 'review',
        complexity: 'medium',
        depends_on: ['t3'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't5',
        title: `撰写「${topic}」投资分析备忘录`,
        description: '组织投资论点、财务证据链、估值锚点与仓位/止损建议。',
        task_type: 'writing',
        complexity: 'medium',
        depends_on: ['t3', 't4'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't6',
        title: '口径一致性与结论复核',
        description: '复核全文数据口径、引用来源与逻辑闭环，出具最终评审意见。',
        task_type: 'review',
        complexity: 'high',
        depends_on: ['t5'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
    ]
  } else if (domain === 'launch') {
    tasks = [
      {
        id: 't1',
        title: `「${topic}」市场竞品与渠道基准调研`,
        description: `调研「${trimmed}」相关竞品的发布打法、定价策略与用户反馈焦点。`,
        task_type: 'research',
        complexity: 'low',
        depends_on: [],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't2',
        title: '目标用户分层与转化指标拆解',
        description: '建立种子用户画像、核心转化漏斗与首周留存观测基线。',
        task_type: 'analysis',
        complexity: 'medium',
        depends_on: [],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't3',
        title: '分阶段上线节奏与风险预案规划',
        description: '制定灰度放量计划、跨团队里程碑与异常回滚触发阈值。',
        task_type: 'planning',
        complexity: 'high',
        depends_on: ['t1', 't2'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't4',
        title: '撰写发布文案与外部传播物料',
        description: '产出官网公告、客户邮件、版本变更说明与常见问题解答。',
        task_type: 'writing',
        complexity: 'medium',
        depends_on: ['t3'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't5',
        title: '发布就绪检查与观测告警配置',
        description: '核查流量切换开关、核心指标看板与异常告警响应清单。',
        task_type: 'code',
        complexity: 'medium',
        depends_on: ['t3'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't6',
        title: '上线总方案一致性终审',
        description: '对齐运营时间线、文案承诺与技术保障边界，完成发布签核。',
        task_type: 'review',
        complexity: 'medium',
        depends_on: ['t4', 't5'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
    ]
  } else if (domain === 'travel') {
    tasks = [
      {
        id: 't1',
        title: `「${topic}」目的地政策与入境合规调研`,
        description: `核查「${trimmed}」涉及的签证材料、交通规则、季节气候与当地注意事项。`,
        task_type: 'research',
        complexity: 'low',
        depends_on: [],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't2',
        title: '交通换乘与整体预算结构分析',
        description: '比较机票/铁路班次、住宿区位性价比与应急弹性预算分配。',
        task_type: 'analysis',
        complexity: 'medium',
        depends_on: [],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't3',
        title: '按日动线与预约窗口编排',
        description: '综合交通耗时与开放时间生成每日行程主线及雨天备选路线。',
        task_type: 'planning',
        complexity: 'high',
        depends_on: ['t1', 't2'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't4',
        title: '行前打包清单与应急指南撰写',
        description: '汇总证件副本、通信支付准备、延误应急处理与当地联络方式。',
        task_type: 'writing',
        complexity: 'low',
        depends_on: ['t3'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't5',
        title: '行程衔接与预算上限复核',
        description: '校验每日体力负荷、换乘预留缓冲与总支出是否符合目标约束。',
        task_type: 'review',
        complexity: 'medium',
        depends_on: ['t4'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
    ]
  } else if (domain === 'research') {
    tasks = [
      {
        id: 't1',
        title: `「${topic}」核心资料与文献收集`,
        description: `收集与「${trimmed}」相关的权威报告、行业案例与最新进展。`,
        task_type: 'research',
        complexity: 'medium',
        depends_on: [],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't2',
        title: '评价维度与对比框架设计',
        description: '明确分析维度、关键量化指标与横向对比口径。',
        task_type: 'planning',
        complexity: 'medium',
        depends_on: [],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't3',
        title: '多维度交叉分析与洞察提炼',
        description: '依据资料库与评价框架输出结构化对比结论与趋势判断。',
        task_type: 'analysis',
        complexity: 'high',
        depends_on: ['t1', 't2'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't4',
        title: `撰写「${topic}」专题分析报告`,
        description: '将分析洞察整理为含执行摘要、数据支撑与行动建议的完整文档。',
        task_type: 'writing',
        complexity: 'medium',
        depends_on: ['t3'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't5',
        title: '论据严谨性与结论复核',
        description: '核查事实引用一致性、推论逻辑与目标问题覆盖度。',
        task_type: 'review',
        complexity: 'medium',
        depends_on: ['t4'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
    ]
  } else {
    tasks = [
      {
        id: 't1',
        title: `「${topic}」背景信息与关键约束调研`,
        description: `梳理「${trimmed}」的背景条件、利益相关方需求与可参考先例。`,
        task_type: 'research',
        complexity: 'low',
        depends_on: [],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't2',
        title: `「${topic}」风险点与成功标准分析`,
        description: '识别执行瓶颈、量化验收指标与资源投入边界。',
        task_type: 'analysis',
        complexity: 'medium',
        depends_on: [],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't3',
        title: '分阶段执行蓝图与里程碑规划',
        description: '综合背景与约束拆解关键路径、阶段产出与协作分工。',
        task_type: 'planning',
        complexity: 'high',
        depends_on: ['t1', 't2'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't4',
        title: `撰写「${topic}」完整实施方案`,
        description: '产出结构清晰、可直接执行的详细方案与关键检查清单。',
        task_type: 'writing',
        complexity: 'medium',
        depends_on: ['t3'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
      {
        id: 't5',
        title: '方案完备性与可行性审查',
        description: '对照初始目标逐项检查遗漏环节、逻辑漏洞与落地风险。',
        task_type: 'review',
        complexity: 'medium',
        depends_on: ['t4'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      },
    ]
    if (includeExtraBranch) {
      tasks.splice(4, 0, {
        id: 't4b',
        title: '量化验收指标与监控清单校验',
        description: `为「${topic}」补充可量化的阶段检查点与异常应对策略。`,
        task_type: 'analysis',
        complexity: 'medium',
        depends_on: ['t3'],
        agent_id: '',
        model_id: '',
        route_reason: '',
      })
      tasks[5]!.depends_on = ['t4', 't4b']
    }
  }

  return routePlan(
    {
      plan_id: planId,
      goal: trimmed,
      source: 'mock',
      tasks,
    },
    DEFAULT_AGENTS,
    DEFAULT_MODELS,
    'balanced'
  )
}

// ---------------------------------------------------------------------------
// Internal Execution Structures
// ---------------------------------------------------------------------------

interface InternalTaskTracker {
  status: TaskStatus
  attempt: number
  input: string
  output: string
  latencyMs: number
  promptTokens: number
  completionTokens: number
  totalTokens: number
  costUsd: number
}

interface InFlightTimer {
  taskId: string
  timerId: ReturnType<typeof setTimeout> | null
  remainingMs: number
  startedAtMs: number
  durationMs: number
}

type EnginePhase =
  | 'idle'
  | 'scheduling'
  | 'aggregating'
  | 'evaluating'
  | 'replanning'
  | 'completed'
  | 'failed'

export class MockBrowserEngine implements OrchestrationEngine {
  readonly kind = 'mock-browser' as const

  private listeners = new Set<(event: RunEvent) => void>()
  private defaultSeed = 42

  // Active run state
  private runId = ''
  private seq = 0
  private plan: Plan | null = null
  private config: RunConfig | null = null
  private rng: () => number = createRng(42)
  private trackers = new Map<string, InternalTaskTracker>()
  private inFlight = new Map<string, InFlightTimer>()
  private phaseTimer: ReturnType<typeof setTimeout> | null = null
  private phase: EnginePhase = 'idle'
  private paused = false
  private evalRound = 0
  private replanCount = 0
  private aggregatedForTaskCount = 0
  private evaluatedForRound = 0
  private lastFailedChecks: string[] = []
  private lastEvalFeedback = ''

  setDefaultSeed(seed: number): void {
    this.defaultSeed = seed
  }

  setSpeed(speed: number): void {
    if (this.config) {
      this.config.speed = Math.max(0.25, Math.min(10, speed))
    }
  }

  async decompose(goal: string, seed?: number): Promise<Plan> {
    const useSeed = seed ?? this.defaultSeed
    // Brief realistic async tick so UI loading states feel responsive without delay
    await new Promise((resolve) => setTimeout(resolve, 120))
    return decomposeGoalDeterministically(goal, useSeed)
  }

  onEvent(cb: (event: RunEvent) => void): () => void {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }

  start(plan: Plan, config: RunConfig): void {
    this.clearAllTimers()
    this.seq = 0
    this.evalRound = 0
    this.replanCount = 0
    this.aggregatedForTaskCount = 0
    this.evaluatedForRound = 0
    this.lastFailedChecks = []
    this.lastEvalFeedback = ''
    this.paused = false
    this.trackers.clear()
    this.inFlight.clear()

    const seed = Number.isFinite(config.seed) ? config.seed : 42
    this.rng = createRng((seed ^ hashString(plan.goal)) >>> 0)
    this.runId = `run_${Date.now().toString(36)}_${(seed >>> 0).toString(16)}`

    const agents = config.agents.length > 0 ? config.agents : DEFAULT_AGENTS
    const models = config.models.length > 0 ? config.models : DEFAULT_MODELS
    this.config = {
      ...config,
      agents: deepClone(agents),
      models: deepClone(models),
      failure_injection: deepClone(config.failure_injection ?? []),
      speed: Math.max(0.25, Math.min(10, config.speed || 1)),
      max_retries: config.max_retries ?? 2,
    }

    const routed = routePlan(deepClone(plan), agents, models, this.config.routing_policy)
    this.plan = routed

    for (const task of routed.tasks) {
      this.trackers.set(task.id, {
        status: task.depends_on.length === 0 ? 'pending' : 'waiting',
        attempt: 1,
        input: '',
        output: '',
        latencyMs: 0,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        costUsd: 0,
      })
    }

    // Beat 0: Run start, plan ready, router decisions, initial waiting states
    this.emit('run_started', {
      payload: {
        plan_id: routed.plan_id,
        goal: routed.goal,
        task_count: routed.tasks.length,
        routing_policy: this.config.routing_policy,
        seed,
        speed: this.config.speed,
      },
    })

    this.emitLog(
      'planner',
      `已接收目标「${routed.goal}」，DAG 校验通过（共 ${routed.tasks.length} 个子任务，无依赖环）。`
    )

    this.emit('plan_ready', {
      payload: { plan: deepClone(routed) },
    })

    this.emitLog(
      'router',
      `按策略 ${this.config.routing_policy} 完成 ${routed.tasks.length} 个任务的 Agent 与模型路由。`
    )

    for (const task of routed.tasks) {
      this.emit('agent_routed', {
        task_id: task.id,
        agent_id: task.agent_id,
        model_id: task.model_id,
        payload: {
          task_type: task.task_type,
          complexity: task.complexity,
          routing_policy: this.config.routing_policy,
          route_reason: task.route_reason,
        },
      })
    }

    for (const task of routed.tasks) {
      if (task.depends_on.length > 0) {
        this.emit('task_waiting', {
          task_id: task.id,
          agent_id: task.agent_id,
          model_id: task.model_id,
          payload: { waiting_on: [...task.depends_on] },
        })
      }
    }

    this.phase = 'scheduling'
    this.scheduleNextPhaseTick(120)
  }

  pause(): void {
    if (!this.plan || this.phase === 'idle' || this.phase === 'completed') return
    if (this.paused) return
    this.paused = true
    this.freezeTimers()
    this.emit('run_paused', { payload: { reason: 'user_pause' } })
    this.emitLog('scheduler', '已暂停调度，等待继续或单步推进指令。')
  }

  resume(): void {
    if (!this.plan || this.phase === 'idle' || this.phase === 'completed') return
    if (!this.paused) return
    this.paused = false
    this.emit('run_resumed', { payload: { reason: 'user_resume' } })
    this.emitLog('scheduler', '已恢复连续调度。')
    this.unfreezeTimersOrAdvance()
  }

  step(): void {
    if (!this.plan || this.phase === 'idle' || this.phase === 'completed') return

    if (!this.paused) {
      this.paused = true
      this.freezeTimers()
      this.emit('run_paused', { payload: { reason: 'single_step_mode' } })
    }

    this.emitLog('scheduler', '单步执行：放行 1 个离散调度节拍。')
    this.advanceOneDiscreteBeat()
  }

  retry(taskId: string): void {
    if (!this.plan || !this.config) return
    const task = this.plan.tasks.find((t) => t.id === taskId)
    const tracker = this.trackers.get(taskId)
    if (!task || !tracker) return
    if (tracker.status !== 'failed') return

    tracker.attempt += 1
    tracker.status = 'retrying'

    this.emit('task_retry', {
      task_id: task.id,
      agent_id: task.agent_id,
      model_id: task.model_id,
      payload: {
        attempt: tracker.attempt,
        max_retries: this.config.max_retries ?? 2,
        reason: '用户手动触发失败任务重试',
        manual: true,
      },
    })
    this.emitLog(
      'scheduler',
      `手动恢复任务 ${task.id}（第 ${tracker.attempt} 次尝试），重新加入调度队列。`,
      'info',
      task.id,
      task.agent_id,
      task.model_id
    )

    if (this.phase === 'failed') {
      this.phase = 'scheduling'
    }

    if (!this.paused) {
      this.scheduleNextPhaseTick(120)
    }
  }

  insertTask(task: TaskNode, dependsOn: string[]): void {
    if (!this.plan || !this.config) return

    const existingIds = new Set(this.plan.tasks.map((t) => t.id))
    let safeId = task.id.trim() || `t_dyn_${this.plan.tasks.length + 1}`
    let suffix = 1
    while (existingIds.has(safeId)) {
      safeId = `${task.id.trim() || 't_dyn'}_${suffix++}`
    }

    const validDeps = dependsOn.filter((d) => existingIds.has(d) && d !== safeId)
    const candidate: TaskNode = {
      ...task,
      id: safeId,
      depends_on: validDeps,
    }
    const routed = routeTaskNode(
      candidate,
      this.config.agents,
      this.config.models,
      this.config.routing_policy
    )

    this.plan.tasks.push(routed)

    const unsatisfied = validDeps.filter(
      (depId) => this.trackers.get(depId)?.status !== 'completed'
    )
    this.trackers.set(routed.id, {
      status: unsatisfied.length === 0 ? 'pending' : 'waiting',
      attempt: 1,
      input: '',
      output: '',
      latencyMs: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      costUsd: 0,
    })

    // Invalidate previous aggregation/evaluation so the inserted task triggers a new round
    this.aggregatedForTaskCount = 0

    this.emit('task_inserted', {
      task_id: routed.id,
      agent_id: routed.agent_id,
      model_id: routed.model_id,
      payload: {
        task: deepClone(routed),
        depends_on: [...validDeps],
        source: 'manual',
        updated_plan: deepClone(this.plan),
      },
    })

    this.emit('agent_routed', {
      task_id: routed.id,
      agent_id: routed.agent_id,
      model_id: routed.model_id,
      payload: {
        task_type: routed.task_type,
        complexity: routed.complexity,
        routing_policy: this.config.routing_policy,
        route_reason: routed.route_reason,
      },
    })

    this.emitLog(
      'planner',
      `动态插入任务 ${routed.id}「${routed.title}」，依赖 [${validDeps.join(', ') || '无'}]，路由至 ${routed.agent_id}/${routed.model_id}。`,
      'info',
      routed.id,
      routed.agent_id,
      routed.model_id
    )

    if (unsatisfied.length > 0) {
      this.emit('task_waiting', {
        task_id: routed.id,
        agent_id: routed.agent_id,
        model_id: routed.model_id,
        payload: { waiting_on: unsatisfied },
      })
    }

    if (this.phase === 'completed' || this.phase === 'failed') {
      this.phase = 'scheduling'
    }

    if (!this.paused) {
      this.scheduleNextPhaseTick(150)
    }
  }

  reset(): void {
    this.clearAllTimers()
    this.plan = null
    this.config = null
    this.trackers.clear()
    this.inFlight.clear()
    this.phase = 'idle'
    this.paused = false
    this.seq = 0
    this.evalRound = 0
    this.replanCount = 0
    this.aggregatedForTaskCount = 0
    this.evaluatedForRound = 0
  }

  dispose(): void {
    this.reset()
    this.listeners.clear()
  }

  // -------------------------------------------------------------------------
  // Core Scheduler & Phase Execution
  // -------------------------------------------------------------------------

  private getSpeed(): number {
    return this.config?.speed ?? 1
  }

  private scaledDelay(baseMs: number): number {
    return Math.max(40, Math.round(baseMs / this.getSpeed()))
  }

  private clearAllTimers(): void {
    if (this.phaseTimer !== null) {
      clearTimeout(this.phaseTimer)
      this.phaseTimer = null
    }
    for (const entry of this.inFlight.values()) {
      if (entry.timerId !== null) {
        clearTimeout(entry.timerId)
        entry.timerId = null
      }
    }
  }

  private freezeTimers(): void {
    if (this.phaseTimer !== null) {
      clearTimeout(this.phaseTimer)
      this.phaseTimer = null
    }
    const now = Date.now()
    for (const entry of this.inFlight.values()) {
      if (entry.timerId !== null) {
        clearTimeout(entry.timerId)
        entry.timerId = null
        const elapsed = now - entry.startedAtMs
        entry.remainingMs = Math.max(30, entry.remainingMs - elapsed)
      }
    }
  }

  private unfreezeTimersOrAdvance(): void {
    if (this.inFlight.size > 0) {
      const now = Date.now()
      for (const entry of this.inFlight.values()) {
        if (entry.timerId === null) {
          entry.startedAtMs = now
          entry.timerId = setTimeout(() => {
            this.finishInFlightTask(entry.taskId)
          }, entry.remainingMs)
        }
      }
    } else {
      this.scheduleNextPhaseTick(100)
    }
  }

  private scheduleNextPhaseTick(baseMs: number): void {
    if (this.paused) return
    if (this.phaseTimer !== null) {
      clearTimeout(this.phaseTimer)
    }
    this.phaseTimer = setTimeout(() => {
      this.phaseTimer = null
      if (!this.paused) {
        this.runContinuousStep()
      }
    }, this.scaledDelay(baseMs))
  }

  private getReadyTasks(): TaskNode[] {
    if (!this.plan) return []
    const ready: TaskNode[] = []
    for (const task of this.plan.tasks) {
      const tracker = this.trackers.get(task.id)
      if (!tracker) continue
      if (
        tracker.status !== 'pending' &&
        tracker.status !== 'waiting' &&
        tracker.status !== 'retrying'
      ) {
        continue
      }
      const allDepsDone = task.depends_on.every(
        (depId) => this.trackers.get(depId)?.status === 'completed'
      )
      if (allDepsDone) {
        ready.push(task)
      }
    }
    return ready
  }

  private runContinuousStep(): void {
    if (!this.plan || this.paused) return

    if (this.phase === 'scheduling') {
      const readyTasks = this.getReadyTasks()
      if (readyTasks.length > 0) {
        this.dispatchWave(readyTasks)
        return
      }
      if (this.inFlight.size > 0) {
        return
      }
      this.evaluateSchedulingCompletion()
      return
    }

    if (this.phase === 'aggregating') {
      this.runAggregationBeat()
      if (!this.paused) {
        this.scheduleNextPhaseTick(240)
      }
      return
    }

    if (this.phase === 'evaluating') {
      this.runEvaluationBeat()
      if (!this.paused && this.phase === 'replanning') {
        this.scheduleNextPhaseTick(260)
      }
      return
    }

    if (this.phase === 'replanning') {
      this.runReplanBeat()
      if (!this.paused) {
        this.scheduleNextPhaseTick(180)
      }
    }
  }

  private advanceOneDiscreteBeat(): void {
    if (!this.plan) return

    // 1. If any task is currently running, complete the earliest-finishing one
    if (this.inFlight.size > 0) {
      let earliest: InFlightTimer | null = null
      for (const entry of this.inFlight.values()) {
        if (!earliest || entry.remainingMs < earliest.remainingMs) {
          earliest = entry
        }
      }
      if (earliest) {
        this.finishInFlightTask(earliest.taskId)
        return
      }
    }

    // 2. If scheduling, dispatch ready wave or transition to aggregation/failed
    if (this.phase === 'scheduling') {
      const readyTasks = this.getReadyTasks()
      if (readyTasks.length > 0) {
        this.dispatchWave(readyTasks)
        return
      }
      this.evaluateSchedulingCompletion()
      // If transitioned to aggregating, run aggregation on next step (or immediately if no events emitted)
      if (this.phase === 'aggregating') {
        this.runAggregationBeat()
      }
      return
    }

    // 3. Aggregation beat
    if (this.phase === 'aggregating') {
      this.runAggregationBeat()
      return
    }

    // 4. Evaluation beat
    if (this.phase === 'evaluating') {
      this.runEvaluationBeat()
      return
    }

    // 5. Replan beat
    if (this.phase === 'replanning') {
      this.runReplanBeat()
    }
  }

  private dispatchWave(readyTasks: TaskNode[]): void {
    if (!this.plan || !this.config) return

    for (const task of readyTasks) {
      const tracker = this.trackers.get(task.id)!
      tracker.status = 'ready'
      this.emit('task_ready', {
        task_id: task.id,
        agent_id: task.agent_id,
        model_id: task.model_id,
        payload: { wave_size: readyTasks.length },
      })
    }

    const idList = readyTasks.map((t) => t.id).join(', ')
    this.emitLog(
      'scheduler',
      readyTasks.length > 1
        ? `调度节拍：并行派发 ${readyTasks.length} 个独立任务 (${idList})。`
        : `调度节拍：派发 1 个就绪任务 (${idList})。`
    )

    // Launch all ready tasks concurrently in the same wave
    for (const task of readyTasks) {
      const tracker = this.trackers.get(task.id)!
      tracker.status = 'running'
      this.emit('task_dispatched', {
        task_id: task.id,
        agent_id: task.agent_id,
        model_id: task.model_id,
        payload: {
          attempt: tracker.attempt,
          depends_on: [...task.depends_on],
        },
      })
      this.emit('task_started', {
        task_id: task.id,
        agent_id: task.agent_id,
        model_id: task.model_id,
        payload: { attempt: tracker.attempt },
      })

      const baseDurationMs = this.computeTaskDurationMs(task)
      const durationMs = this.scaledDelay(baseDurationMs)
      const entry: InFlightTimer = {
        taskId: task.id,
        timerId: null,
        remainingMs: durationMs,
        startedAtMs: Date.now(),
        durationMs: baseDurationMs,
      }

      if (!this.paused) {
        entry.timerId = setTimeout(() => {
          this.finishInFlightTask(task.id)
        }, durationMs)
      }
      this.inFlight.set(task.id, entry)
    }
  }

  private computeTaskDurationMs(task: TaskNode): number {
    const model = this.findModel(task.model_id)
    const tierBase =
      model?.speed_tier === 'fast'
        ? 520
        : model?.speed_tier === 'slow'
          ? 980
          : 740
    const complexityDelta =
      task.complexity === 'high' ? 180 : task.complexity === 'low' ? -80 : 40
    const jitter = randInt(this.rng, 40, 220)
    return Math.max(360, tierBase + complexityDelta + jitter)
  }

  private finishInFlightTask(taskId: string): void {
    const entry = this.inFlight.get(taskId)
    if (entry?.timerId !== null && entry?.timerId !== undefined) {
      clearTimeout(entry.timerId)
    }
    this.inFlight.delete(taskId)

    if (!this.plan || !this.config) return
    const task = this.plan.tasks.find((t) => t.id === taskId)
    const tracker = this.trackers.get(taskId)
    if (!task || !tracker) return

    // Check deterministic failure injection
    const injectedRule = this.config.failure_injection.find(
      (rule) => rule.task_id === task.id && rule.fail_on_attempt === tracker.attempt
    )

    if (injectedRule) {
      const maxRetries = this.config.max_retries ?? 2
      const willRetry = tracker.attempt <= maxRetries
      const errorMsg =
        injectedRule.error_message?.trim() ||
        `注入故障：模拟上游模型限流或超时（第 ${tracker.attempt} 次尝试失败）`

      tracker.status = 'failed'
      this.emit('task_failed', {
        task_id: task.id,
        agent_id: task.agent_id,
        model_id: task.model_id,
        payload: {
          error: errorMsg,
          attempt: tracker.attempt,
          injected: true,
          will_retry: willRetry,
        },
      })
      this.emitLog(
        'worker',
        `任务 ${task.id} 第 ${tracker.attempt} 次执行失败：${errorMsg}`,
        'warn',
        task.id,
        task.agent_id,
        task.model_id
      )

      if (willRetry) {
        tracker.attempt += 1
        tracker.status = 'retrying'
        this.emit('task_retry', {
          task_id: task.id,
          agent_id: task.agent_id,
          model_id: task.model_id,
          payload: {
            attempt: tracker.attempt,
            max_retries: maxRetries,
            reason: errorMsg,
          },
        })
        this.emitLog(
          'scheduler',
          `任务 ${task.id} 触发自动退避重试（第 ${tracker.attempt}/${maxRetries + 1} 次尝试）。`,
          'warn',
          task.id,
          task.agent_id,
          task.model_id
        )
      }

      if (!this.paused) {
        this.scheduleNextPhaseTick(220)
      }
      return
    }

    // Normal completion: build deterministic input, output, tokens, cost
    const inputText = this.buildTaskInput(task)
    const outputText = this.buildTaskOutput(task, tracker.attempt)
    const promptTokens = Math.max(96, Math.round(inputText.length * 1.15) + randInt(this.rng, 18, 56))
    const completionTokens = Math.max(
      128,
      Math.round(outputText.length * 1.25) + randInt(this.rng, 32, 95)
    )
    const totalTokens = promptTokens + completionTokens
    const model = this.findModel(task.model_id)
    const inputRate = model?.input_cost_per_1m_usd ?? 0.8
    const outputRate = model?.output_cost_per_1m_usd ?? 2.4
    const costUsd = Number(
      (
        (promptTokens / 1_000_000) * inputRate +
        (completionTokens / 1_000_000) * outputRate
      ).toFixed(6)
    )
    const latencyMs = entry?.durationMs ?? this.computeTaskDurationMs(task)

    tracker.status = 'completed'
    tracker.input = inputText
    tracker.output = outputText
    tracker.latencyMs = latencyMs
    tracker.promptTokens = promptTokens
    tracker.completionTokens = completionTokens
    tracker.totalTokens = totalTokens
    tracker.costUsd = costUsd

    const payload: TaskCompletedPayload = {
      input: inputText,
      output: outputText,
      latency_ms: latencyMs,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: totalTokens,
      cost_usd: costUsd,
      cost_is_estimate: true,
      attempt: tracker.attempt,
    }

    this.emit('task_completed', {
      task_id: task.id,
      agent_id: task.agent_id,
      model_id: task.model_id,
      payload: payload as unknown as Record<string, unknown>,
    })

    this.emitLog(
      'worker',
      `任务 ${task.id} 完成（${task.agent_id}/${task.model_id}，${latencyMs}ms，${totalTokens} tokens）。`,
      'info',
      task.id,
      task.agent_id,
      task.model_id
    )

    // Update waiting tasks' remaining dependencies and kick next wave
    this.refreshWaitingStates()

    if (!this.paused) {
      this.scheduleNextPhaseTick(120)
    }
  }

  private refreshWaitingStates(): void {
    if (!this.plan) return
    for (const task of this.plan.tasks) {
      const tracker = this.trackers.get(task.id)
      if (!tracker || tracker.status !== 'waiting') continue
      const remaining = task.depends_on.filter(
        (depId) => this.trackers.get(depId)?.status !== 'completed'
      )
      if (remaining.length > 0 && remaining.length < task.depends_on.length) {
        this.emit('task_waiting', {
          task_id: task.id,
          agent_id: task.agent_id,
          model_id: task.model_id,
          payload: { waiting_on: remaining },
        })
      }
    }
  }

  private evaluateSchedulingCompletion(): void {
    if (!this.plan) return
    const failedTasks = this.plan.tasks.filter(
      (t) => this.trackers.get(t.id)?.status === 'failed'
    )
    if (failedTasks.length > 0) {
      this.phase = 'failed'
      const ids = failedTasks.map((t) => t.id)
      const msg = `任务 ${ids.join(', ')} 超过最大自动重试次数，流程暂停于失败态，可点击「重试此任务」恢复执行。`
      this.emitLog('scheduler', msg, 'error')
      this.emit('run_failed', {
        payload: {
          reason: msg,
          recoverable: true,
          failed_task_ids: ids,
        },
      })
      return
    }

    const allCompleted = this.plan.tasks.every(
      (t) => this.trackers.get(t.id)?.status === 'completed'
    )
    if (allCompleted) {
      this.phase = 'aggregating'
      if (!this.paused) {
        this.scheduleNextPhaseTick(180)
      }
    }
  }

  private runAggregationBeat(): void {
    if (!this.plan) return
    const ordered = topologicalOrder(this.plan.tasks)

    this.emit('aggregation_started', {
      payload: { task_count: ordered.length },
    })
    this.emitLog(
      'aggregator',
      `开始按拓扑依赖顺序聚合 ${ordered.length} 个子任务产出。`
    )

    const sections: AggregationSection[] = ordered.map((task, idx) => {
      const tracker = this.trackers.get(task.id)
      return {
        task_id: task.id,
        title: task.title,
        agent_id: task.agent_id,
        model_id: task.model_id,
        order: idx + 1,
        content: tracker?.output || '（无输出内容）',
      }
    })

    const sourceIds = ordered.map((t) => t.id)
    const summary = `已按拓扑顺序归并 ${ordered.length} 个子任务输出（${sourceIds.join(' → ')}）。`
    const mergedOutput = [
      `# 编排聚合成果：${this.plan.goal}`,
      '',
      ...sections.map(
        (sec) =>
          `## ${sec.order}. ${sec.title}（来源：${sec.task_id} / ${sec.agent_id} / ${sec.model_id}）\n${sec.content}`
      ),
    ].join('\n\n')

    const payload: AggregationPayload = {
      summary,
      merged_output: mergedOutput,
      sections,
      source_task_ids: sourceIds,
    }

    this.aggregatedForTaskCount = ordered.length

    this.emit('aggregation_completed', {
      payload: payload as unknown as Record<string, unknown>,
    })
    this.emitLog('aggregator', summary)

    this.phase = 'evaluating'
  }

  private runEvaluationBeat(): void {
    if (!this.plan || !this.config) return

    this.evalRound += 1
    const round = this.evalRound
    const totalTasks = this.plan.tasks.length
    const completedTasks = this.plan.tasks.filter(
      (t) => this.trackers.get(t.id)?.status === 'completed'
    ).length

    this.emit('evaluation_started', {
      payload: { round, iteration: round },
    })
    this.emitLog('evaluator', `启动第 ${round} 轮综合质量评估（共 4 项评分维度）。`)

    const shouldFailOnce = Boolean(this.config.force_eval_fail_once && round === 1)

    if (shouldFailOnce) {
      const checks: EvaluationCheck[] = [
        {
          name: '完整性',
          passed: true,
          detail: `全部 ${completedTasks}/${totalTasks} 个子任务均已产出有效内容。`,
          weight: 25,
          score: 25,
        },
        {
          name: '一致性',
          passed: false,
          detail: '跨分支结论存在口径偏差：缺少针对边界异常与风险回退条件的统一复核结论。',
          weight: 25,
          score: 12,
        },
        {
          name: '目标覆盖度',
          passed: false,
          detail: `对目标「${extractTopicSnippet(this.plan.goal)}」的验收标准与闭环校验覆盖不足，需要补充修正节点。`,
          weight: 25,
          score: 11,
        },
        {
          name: '结构格式',
          passed: true,
          detail: '聚合产物按拓扑顺序清晰分节，包含任务来源与模型元数据。',
          weight: 25,
          score: 24,
        },
      ]
      const score = 64
      const feedback =
        '第 1 轮评估未通过（64/100）：「一致性」与「目标覆盖度」未达准出线，建议触发重规划并动态插入修正复核任务。'

      this.lastFailedChecks = checks.filter((c) => !c.passed).map((c) => c.name)
      this.lastEvalFeedback = feedback
      this.evaluatedForRound = round

      const payload: EvaluationPayload = {
        score,
        passed: false,
        checks,
        feedback,
        iteration: round,
      }

      this.emit('evaluation_failed', {
        payload: { ...payload, round },
      })
      this.emitLog('evaluator', feedback, 'warn')
      this.phase = 'replanning'
      return
    }

    const hasFixTask = this.plan.tasks.some((t) => t.id.startsWith('t_fix_'))
    const finalScore = hasFixTask ? 94 : 92
    const checks: EvaluationCheck[] = [
      {
        name: '完整性',
        passed: true,
        detail: `全部 ${completedTasks}/${totalTasks} 个子任务按依赖闭环完成，无缺失环节。`,
        weight: 25,
        score: 24,
      },
      {
        name: '一致性',
        passed: true,
        detail: hasFixTask
          ? '重规划修正任务已对齐跨分支口径与风险回退边界，前后论证一致。'
          : '各上游分支输出与下游汇总结论保持一致，无逻辑冲突。',
        weight: 25,
        score: hasFixTask ? 24 : 23,
      },
      {
        name: '目标覆盖度',
        passed: true,
        detail: `方案完整覆盖「${extractTopicSnippet(this.plan.goal)}」的核心诉求与可验证交付标准。`,
        weight: 25,
        score: 23,
      },
      {
        name: '结构格式',
        passed: true,
        detail: '输出严格按拓扑依赖顺序分节归并，结构规范、可直接交付。',
        weight: 25,
        score: 23,
      },
    ]

    const feedback = hasFixTask
      ? `第 ${round} 轮复评通过（${finalScore}/100）：新增修正任务成功补齐一致性和目标覆盖度缺口，满足交付准出标准。`
      : `第 ${round} 轮评估通过（${finalScore}/100）：四项核心维度均达标，可以交付最终聚合成果。`

    this.evaluatedForRound = round

    const payload: EvaluationPayload = {
      score: finalScore,
      passed: true,
      checks,
      feedback,
      iteration: round,
    }

    this.emit('evaluation_completed', {
      payload: { ...payload, round },
    })
    this.emitLog('evaluator', feedback)

    this.phase = 'completed'
    this.emit('run_completed', {
      payload: {
        score: finalScore,
        passed: true,
        total_tasks: totalTasks,
        rounds: round,
        aggregated_tasks: this.aggregatedForTaskCount,
        evaluated_round: this.evaluatedForRound,
      },
    })
    this.emitLog('scheduler', `编排运行全部完成（共 ${totalTasks} 个任务，评估得分 ${finalScore}）。`)
  }

  private runReplanBeat(): void {
    if (!this.plan || !this.config) return

    this.replanCount += 1
    const fixId = `t_fix_${this.replanCount}`
    const terminalIds = findTerminalTaskIds(this.plan.tasks)
    const failedNames =
      this.lastFailedChecks.length > 0
        ? this.lastFailedChecks.join('、')
        : '一致性、目标覆盖度'

    const rawFixTask: TaskNode = {
      id: fixId,
      title: `重规划修正与复核（第 ${this.replanCount} 轮）`,
      description: `针对评估未通过项（${failedNames}）补充缺失论据、统一跨分支口径并验证验收条款。`,
      task_type: 'review',
      complexity: 'medium',
      depends_on: terminalIds,
      agent_id: 'critic',
      model_id: 'mock-balanced',
      route_reason: '',
    }

    const fixTask = routeTaskNode(
      rawFixTask,
      this.config.agents,
      this.config.models,
      this.config.routing_policy
    )

    this.plan.tasks.push(fixTask)
    this.trackers.set(fixTask.id, {
      status: 'pending',
      attempt: 1,
      input: '',
      output: '',
      latencyMs: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      costUsd: 0,
    })

    this.emit('replan', {
      task_id: fixTask.id,
      agent_id: fixTask.agent_id,
      model_id: fixTask.model_id,
      payload: {
        round: this.replanCount,
        reason: this.lastEvalFeedback || '首轮评估未通过，触发自动重规划。',
        strategy: 'insert_review_fix_task',
        inserted_tasks: [deepClone(fixTask)],
        updated_plan: deepClone(this.plan),
      },
    })

    this.emit('task_inserted', {
      task_id: fixTask.id,
      agent_id: fixTask.agent_id,
      model_id: fixTask.model_id,
      payload: {
        task: deepClone(fixTask),
        depends_on: [...fixTask.depends_on],
        source: 'replan',
        updated_plan: deepClone(this.plan),
      },
    })

    this.emitLog(
      'planner',
      `触发第 ${this.replanCount} 轮重规划：插入任务 ${fixTask.id}「${fixTask.title}」，依赖 [${fixTask.depends_on.join(', ')}]，路由至 ${fixTask.agent_id}/${fixTask.model_id}。`,
      'warn',
      fixTask.id,
      fixTask.agent_id,
      fixTask.model_id
    )

    this.phase = 'scheduling'
  }

  // -------------------------------------------------------------------------
  // Content Generation Helpers
  // -------------------------------------------------------------------------

  private findModel(modelId: string): ModelSpec | undefined {
    return (
      this.config?.models.find((m) => m.id === modelId) ??
      DEFAULT_MODELS.find((m) => m.id === modelId)
    )
  }

  private buildTaskInput(task: TaskNode): string {
    const goal = this.plan?.goal ?? ''
    const upstreamLines =
      task.depends_on.length === 0
        ? ['无前置依赖（根节点，可直接并行派发）']
        : task.depends_on.map((depId) => {
            const depOutput = this.trackers.get(depId)?.output ?? ''
            const firstLine = depOutput.split('\n')[0] || depId
            return `- [${depId}] ${firstLine}`
          })

    return [
      `总目标：${goal}`,
      `当前子任务：${task.title}（${task.task_type} / ${task.complexity}）`,
      `任务说明：${task.description}`,
      `上游上下文：\n${upstreamLines.join('\n')}`,
    ].join('\n')
  }

  private buildTaskOutput(task: TaskNode, attempt: number): string {
    const goal = this.plan?.goal ?? ''
    const retryBadge = attempt > 1 ? `（第 ${attempt} 次尝试恢复完成）` : ''
    const upstreamNote =
      task.depends_on.length > 0
        ? `结合上游 ${task.depends_on.map((d) => `[${d}]`).join('、')} 产出`
        : '基于初始目标输入'

    const bodyByType: Record<TaskNode['task_type'], string[]> = {
      research: [
        `- 1. ${upstreamNote}完成「${task.title}」背景与基准调研，识别出 3 项关键约束与通行方案。`,
        `- 2. 核心发现：围绕「${extractTopicSnippet(goal)}」，需优先明确依赖边界与可验证量化指标。`,
        `- 3. 下游参考：整理结构化事实清单与关键风险假设，支撑后续分析与规划。`,
      ],
      code: [
        `- 1. ${upstreamNote}完成「${task.title}」的模块设计与核心逻辑实现。`,
        `- 2. 结构要点：显式隔离状态边界，内置幂等保护与异常降级路径，降低级联故障风险。`,
        `- 3. 验证摘要：覆盖主干路径与关键边界用例，预估核心操作 P95 延迟可控。`,
      ],
      analysis: [
        `- 1. ${upstreamNote}对「${task.title}」完成定量指标拆解与多情景敏感性评估。`,
        `- 2. 核心判断：基线方案可行性高，主要瓶颈集中在高负载与跨分支收敛节点。`,
        `- 3. 权衡建议：在质量、时延与预算间设置明确止损阈值，便于下游落地。`,
      ],
      planning: [
        `- 1. ${upstreamNote}形成「${task.title}」的分阶段里程碑与关键路径排期。`,
        `- 2. 协作划分：明确各阶段准入/准出检查点与并行推进窗口，压缩端到端耗时。`,
        `- 3. 应急预案：为高风险切换节点配置可回退检查点与责任边界。`,
      ],
      writing: [
        `- 1. ${upstreamNote}整合「${task.title}」的结构化交付材料。`,
        `- 2. 文档编排：包含执行摘要、分步操作指引、量化检查清单与沟通模板。`,
        `- 3. 口径校准：统一关键术语与指标定义，确保执行方与评审方均可直接使用。`,
      ],
      review: [
        `- 1. 由 Critic Agent ${upstreamNote}执行「${task.title}」逐项一致性与覆盖度核查。`,
        task.id.startsWith('t_fix_')
          ? '- 2. 修正结论：已补齐跨分支口径对齐说明、异常回退触发条件与闭环验收清单。'
          : '- 2. 核查结论：主要逻辑链路自洽，关键风险点均已关联对应缓解与回退措施。',
        '- 3. 准出意见：满足当前阶段质量门槛，可提交 Aggregator 与 Evaluator 汇总验证。',
      ],
    }

    const lines = [`【${task.title}】产出摘要${retryBadge}`, ...bodyByType[task.task_type]]
    if (task.depends_on.length > 0) {
      lines.push('上游引用：')
      for (const depId of task.depends_on) {
        const depTitle = this.plan?.tasks.find((t) => t.id === depId)?.title ?? depId
        lines.push(`  - 引用 ${depId}：${depTitle}`)
      }
    }
    return lines.join('\n')
  }

  // -------------------------------------------------------------------------
  // Event Emission Helpers
  // -------------------------------------------------------------------------

  private emit(
    type: RunEventType,
    opts: {
      task_id?: string | null
      agent_id?: string | null
      model_id?: string | null
      payload?: Record<string, unknown>
    } = {}
  ): void {
    this.seq += 1
    const event: RunEvent = {
      seq: this.seq,
      run_id: this.runId || 'run_mock',
      ts: Math.round((Date.now() / 1000) * 10000) / 10000,
      type,
      task_id: opts.task_id ?? null,
      agent_id: opts.agent_id ?? null,
      model_id: opts.model_id ?? null,
      payload: opts.payload ?? {},
    }
    for (const listener of this.listeners) {
      listener(event)
    }
  }

  private emitLog(
    component: LogComponent,
    message: string,
    level: LogLevel = 'info',
    taskId?: string | null,
    agentId?: string | null,
    modelId?: string | null
  ): void {
    this.emit('log', {
      task_id: taskId ?? null,
      agent_id: agentId ?? null,
      model_id: modelId ?? null,
      payload: {
        level,
        message,
        component,
      },
    })
  }
}
