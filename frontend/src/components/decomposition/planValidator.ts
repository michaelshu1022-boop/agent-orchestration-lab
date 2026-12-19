import type {
  Plan,
  PlanSource,
  PresetScenario,
  TaskComplexity,
  TaskNode,
  TaskType,
} from '@/contracts'
import { detectCycleInTasks } from '@/components/dag/dagLayout'

export const VALID_TASK_TYPES: readonly TaskType[] = [
  'research',
  'code',
  'analysis',
  'writing',
  'review',
  'planning',
] as const

export const VALID_COMPLEXITIES: readonly TaskComplexity[] = [
  'low',
  'medium',
  'high',
] as const

export const VALID_PLAN_SOURCES: readonly PlanSource[] = ['mock', 'llm'] as const

export interface PlanValidationIssue {
  path: string
  message: string
}

export interface PlanValidationResult {
  valid: boolean
  plan: Plan | null
  issues: PlanValidationIssue[]
  cyclePath: string[] | null
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Validates raw JSON text against the Pydantic `Plan` schema, including field types,
 * enum constraints, duplicate IDs, dangling dependency references, self-loops, and cycles.
 */
export function validatePlanJson(raw: string): PlanValidationResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'JSON 语法无法解析'
    return {
      valid: false,
      plan: null,
      issues: [{ path: '$', message: `JSON 语法错误：${detail}` }],
      cyclePath: null,
    }
  }

  return validatePlanObject(parsed)
}

export function validatePlanObject(input: unknown): PlanValidationResult {
  const issues: PlanValidationIssue[] = []

  if (!isPlainObject(input)) {
    return {
      valid: false,
      plan: null,
      issues: [{ path: '$', message: '顶层结构必须是 JSON 对象' }],
      cyclePath: null,
    }
  }

  const plan_id = input.plan_id
  if (typeof plan_id !== 'string' || plan_id.trim().length === 0) {
    issues.push({ path: 'plan_id', message: '必须是非空字符串' })
  }

  const goal = input.goal
  if (typeof goal !== 'string' || goal.trim().length === 0) {
    issues.push({ path: 'goal', message: '必须是非空字符串' })
  }

  const source = input.source
  if (
    typeof source !== 'string' ||
    !(VALID_PLAN_SOURCES as readonly string[]).includes(source)
  ) {
    issues.push({
      path: 'source',
      message: `无效枚举值 "${String(source)}"，仅允许：mock, llm`,
    })
  }

  const rawTasks = input.tasks
  if (!Array.isArray(rawTasks) || rawTasks.length === 0) {
    issues.push({ path: 'tasks', message: '必须包含至少 1 个任务节点的数组' })
    return { valid: false, plan: null, issues, cyclePath: null }
  }

  const seenIds = new Set<string>()
  const normalizedTasks: TaskNode[] = []

  rawTasks.forEach((item, index) => {
    const prefix = `tasks[${index}]`
    if (!isPlainObject(item)) {
      issues.push({ path: prefix, message: '任务项必须是 JSON 对象' })
      return
    }

    const id = item.id
    if (typeof id !== 'string' || id.trim().length === 0) {
      issues.push({ path: `${prefix}.id`, message: '必须是非空字符串' })
    } else if (seenIds.has(id)) {
      issues.push({ path: `${prefix}.id`, message: `任务 ID "${id}" 重复` })
    } else {
      seenIds.add(id)
    }

    const title = item.title
    if (typeof title !== 'string' || title.trim().length === 0) {
      issues.push({ path: `${prefix}.title`, message: '必须是非空字符串' })
    }

    const description = item.description
    if (typeof description !== 'string') {
      issues.push({ path: `${prefix}.description`, message: '必须是字符串' })
    }

    const task_type = item.task_type
    if (
      typeof task_type !== 'string' ||
      !(VALID_TASK_TYPES as readonly string[]).includes(task_type)
    ) {
      issues.push({
        path: `${prefix}.task_type`,
        message: `无效枚举值 "${String(task_type)}"，允许值：${VALID_TASK_TYPES.join(', ')}`,
      })
    }

    const complexity = item.complexity
    if (
      typeof complexity !== 'string' ||
      !(VALID_COMPLEXITIES as readonly string[]).includes(complexity)
    ) {
      issues.push({
        path: `${prefix}.complexity`,
        message: `无效枚举值 "${String(complexity)}"，允许值：${VALID_COMPLEXITIES.join(', ')}`,
      })
    }

    const depends_on = item.depends_on
    const validDeps: string[] = []
    if (!Array.isArray(depends_on)) {
      issues.push({ path: `${prefix}.depends_on`, message: '必须是字符串数组' })
    } else {
      const localDepSet = new Set<string>()
      depends_on.forEach((dep, depIdx) => {
        if (typeof dep !== 'string' || dep.trim().length === 0) {
          issues.push({
            path: `${prefix}.depends_on[${depIdx}]`,
            message: '依赖任务 ID 必须是非空字符串',
          })
          return
        }
        if (typeof id === 'string' && dep === id) {
          issues.push({
            path: `${prefix}.depends_on[${depIdx}]`,
            message: `不能依赖自身 "${id}"`,
          })
          return
        }
        if (!localDepSet.has(dep)) {
          localDepSet.add(dep)
          validDeps.push(dep)
        }
      })
    }

    const agent_id = item.agent_id
    if (typeof agent_id !== 'string' || agent_id.trim().length === 0) {
      issues.push({ path: `${prefix}.agent_id`, message: '必须是非空字符串' })
    }

    const model_id = item.model_id
    if (typeof model_id !== 'string' || model_id.trim().length === 0) {
      issues.push({ path: `${prefix}.model_id`, message: '必须是非空字符串' })
    }

    const route_reason = item.route_reason
    if (route_reason !== undefined && typeof route_reason !== 'string') {
      issues.push({ path: `${prefix}.route_reason`, message: '必须是字符串' })
    }

    if (
      typeof id === 'string' &&
      typeof title === 'string' &&
      typeof description === 'string' &&
      typeof task_type === 'string' &&
      typeof complexity === 'string' &&
      typeof agent_id === 'string' &&
      typeof model_id === 'string'
    ) {
      normalizedTasks.push({
        id: id.trim(),
        title: title.trim(),
        description,
        task_type: task_type as TaskType,
        complexity: complexity as TaskComplexity,
        depends_on: validDeps,
        agent_id: agent_id.trim(),
        model_id: model_id.trim(),
        route_reason: typeof route_reason === 'string' ? route_reason : '',
      })
    }
  })

  // Cross-reference validation for depends_on
  rawTasks.forEach((item, index) => {
    if (!isPlainObject(item) || !Array.isArray(item.depends_on)) return
    item.depends_on.forEach((dep, depIdx) => {
      if (typeof dep === 'string' && dep.trim().length > 0 && !seenIds.has(dep)) {
        issues.push({
          path: `tasks[${index}].depends_on[${depIdx}]`,
          message: `引用了不存在的任务 ID "${dep}"`,
        })
      }
    })
  })

  // Cycle detection over normalized tasks
  let cyclePath: string[] | null = null
  if (normalizedTasks.length > 0) {
    cyclePath = detectCycleInTasks(normalizedTasks)
    if (cyclePath) {
      const targetId = cyclePath[cyclePath.length - 1]
      const targetIdx = normalizedTasks.findIndex((t) => t.id === targetId)
      const pathLabel =
        targetIdx >= 0 ? `tasks[${targetIdx}].depends_on` : 'tasks'
      issues.push({
        path: pathLabel,
        message: `存在依赖环：${cyclePath.join(' → ')}`,
      })
    }
  }

  if (issues.length > 0) {
    return { valid: false, plan: null, issues, cyclePath }
  }

  return {
    valid: true,
    plan: {
      plan_id: (plan_id as string).trim(),
      goal: (goal as string).trim(),
      source: source as PlanSource,
      tasks: normalizedTasks,
    },
    issues: [],
    cyclePath: null,
  }
}

/**
 * Fallback rich presets used only if the provided store has fewer than 4 presets.
 */
export const FALLBACK_PRESETS: PresetScenario[] = [
  {
    id: 'product-launch',
    title: '新产品发布上线方案',
    category: '产品规划',
    description: '包含并行竞品调研与指标建模、发布里程碑规划与渠道物料撰写的标准 DAG。',
    goal: '为新产品发布制定上线方案',
    seed: 42,
    recommended_policy: 'balanced',
    plan: {
      plan_id: 'plan_product_launch',
      goal: '为新产品发布制定上线方案',
      source: 'mock',
      tasks: [
        {
          id: 't1',
          title: '竞品发布节奏与渠道调研',
          description: '调研同类产品的首发渠道、定价策略与用户反馈痛点。',
          task_type: 'research',
          complexity: 'medium',
          depends_on: [],
          agent_id: 'research',
          model_id: 'mock-fast',
          route_reason: 'research 任务优先低延迟检索模型',
        },
        {
          id: 't2',
          title: '目标客群与核心转化指标建模',
          description: '定义首周激活率、留存漏斗与关键 North Star 指标。',
          task_type: 'analysis',
          complexity: 'medium',
          depends_on: [],
          agent_id: 'analyst',
          model_id: 'mock-balanced',
          route_reason: 'analysis 任务路由给均衡分析模型',
        },
        {
          id: 't3',
          title: '灰度与全量上线里程碑规划',
          description: '整合调研结论与目标指标，制定 T-14 至 T+7 发布检查清单。',
          task_type: 'planning',
          complexity: 'high',
          depends_on: ['t1', 't2'],
          agent_id: 'analyst',
          model_id: 'mock-strong',
          route_reason: '高复杂度规划任务优先使用强推理模型',
        },
        {
          id: 't4',
          title: '撰写官网发布页与邮件物料',
          description: '围绕核心卖点编写公告正文、FAQ 与用户邮件通知。',
          task_type: 'writing',
          complexity: 'medium',
          depends_on: ['t3'],
          agent_id: 'writer',
          model_id: 'mock-balanced',
          route_reason: 'writing 任务匹配写作 Agent 与均衡模型',
        },
        {
          id: 't5',
          title: '上线预案风险与回滚审校',
          description: '核查流量峰值应急措施、监控告警与回滚触发阈值。',
          task_type: 'review',
          complexity: 'high',
          depends_on: ['t3', 't4'],
          agent_id: 'critic',
          model_id: 'mock-strong',
          route_reason: '审校与风控任务分配给 Critic 与强模型',
        },
      ],
    },
  },
  {
    id: 'earnings-memo',
    title: '季度财报分析与投资备忘录',
    category: '金融分析',
    description: '并行提取营收利润数据与行业对比，经估值分析后撰写并交叉核验投资备忘录。',
    goal: '分析一家公司的季度财报并写投资备忘录',
    seed: 108,
    recommended_policy: 'quality',
    plan: {
      plan_id: 'plan_earnings_memo',
      goal: '分析一家公司的季度财报并写投资备忘录',
      source: 'mock',
      tasks: [
        {
          id: 't1',
          title: '整理季度财报关键口径与附注',
          description: '提取营收增速、毛利率、经营现金流与指引变化。',
          task_type: 'research',
          complexity: 'medium',
          depends_on: [],
          agent_id: 'research',
          model_id: 'mock-fast',
          route_reason: '财报事实抽取适合快速模型并行处理',
        },
        {
          id: 't2',
          title: '同业竞争格局与行业增速对标',
          description: '对比核心竞争对手的同期增速与市场份额变动。',
          task_type: 'research',
          complexity: 'medium',
          depends_on: [],
          agent_id: 'research',
          model_id: 'mock-fast',
          route_reason: '独立背景检索任务与财报抽取并行',
        },
        {
          id: 't3',
          title: '盈利质量与敏感性估值测算',
          description: '构建关键驱动因子拆分与悲观/中性/乐观情景区间。',
          task_type: 'analysis',
          complexity: 'high',
          depends_on: ['t1', 't2'],
          agent_id: 'analyst',
          model_id: 'mock-strong',
          route_reason: '高复杂度财务建模分配强推理模型',
        },
        {
          id: 't4',
          title: '起草投资备忘录与核心论点',
          description: '组织投资逻辑、催化剂、关键风险与跟踪指标。',
          task_type: 'writing',
          complexity: 'medium',
          depends_on: ['t3'],
          agent_id: 'writer',
          model_id: 'mock-balanced',
          route_reason: '结构化写作由 Writer 与均衡模型完成',
        },
        {
          id: 't5',
          title: '论点一致性与风险盲点复核',
          description: '核查数据引用口径是否一致，补充潜在下行风险提示。',
          task_type: 'review',
          complexity: 'high',
          depends_on: ['t4'],
          agent_id: 'critic',
          model_id: 'mock-strong',
          route_reason: '高严谨度复核路由给 Critic 强模型',
        },
      ],
    },
  },
  {
    id: 'oss-cache-module',
    title: '开源库缓存模块设计与实现',
    category: '软件工程',
    description: '涵盖接口规范、并发淘汰算法编码、基准测试脚本与文档审校的研发流水线。',
    goal: '为一个开源库设计并实现缓存模块',
    seed: 73,
    recommended_policy: 'balanced',
    plan: {
      plan_id: 'plan_oss_cache',
      goal: '为一个开源库设计并实现缓存模块',
      source: 'mock',
      tasks: [
        {
          id: 't1',
          title: '调研主流缓存淘汰策略与 API 风格',
          description: '对比 LRU、TinyLFU、TTL 过期与并发安全实践。',
          task_type: 'research',
          complexity: 'low',
          depends_on: [],
          agent_id: 'research',
          model_id: 'mock-fast',
          route_reason: '低复杂度调研任务选用低成本快速模型',
        },
        {
          id: 't2',
          title: '设计缓存接口与数据结构方案',
          description: '定义泛型接口、容量上限、回调钩子与并发锁粒度。',
          task_type: 'planning',
          complexity: 'high',
          depends_on: ['t1'],
          agent_id: 'analyst',
          model_id: 'mock-strong',
          route_reason: '架构接口设计需要强推理能力',
        },
        {
          id: 't3',
          title: '实现核心 LRU + TTL 缓存代码',
          description: '编写线程安全的核心存储与惰性/定期清理逻辑。',
          task_type: 'code',
          complexity: 'high',
          depends_on: ['t2'],
          agent_id: 'coder',
          model_id: 'mock-strong',
          route_reason: '高复杂度核心编码任务路由给 Coder 强模型',
        },
        {
          id: 't4',
          title: '编写单元测试与并发基准用例',
          description: '覆盖边界容量、过期清理、命中率统计与并发竞争测试。',
          task_type: 'code',
          complexity: 'medium',
          depends_on: ['t2'],
          agent_id: 'coder',
          model_id: 'mock-balanced',
          route_reason: '测试脚本可与核心代码并行规划执行',
        },
        {
          id: 't5',
          title: '编写 README 使用示例与变更说明',
          description: '整理安装方式、配置参数表与性能调优建议。',
          task_type: 'writing',
          complexity: 'low',
          depends_on: ['t3'],
          agent_id: 'writer',
          model_id: 'mock-fast',
          route_reason: '文档整理任务使用快速低价模型',
        },
        {
          id: 't6',
          title: '代码审查与边界缺陷验证',
          description: '综合代码与测试结果审查内存泄漏与并发死锁风险。',
          task_type: 'review',
          complexity: 'high',
          depends_on: ['t3', 't4', 't5'],
          agent_id: 'critic',
          model_id: 'mock-strong',
          route_reason: '汇总三路产物进行严格工程审校',
        },
      ],
    },
  },
  {
    id: 'cross-border-trip',
    title: '制定跨境深度旅行计划',
    category: '综合规划',
    description: '并行查询签证交通与目的地区域攻略，再汇总成逐日行程与预算清册。',
    goal: '制定一次跨境旅行计划',
    seed: 19,
    recommended_policy: 'cost',
    plan: {
      plan_id: 'plan_cross_border_trip',
      goal: '制定一次跨境旅行计划',
      source: 'mock',
      tasks: [
        {
          id: 't1',
          title: '核查签证政策与跨境航班方案',
          description: '梳理入境材料清单、转机衔接与保险要求。',
          task_type: 'research',
          complexity: 'low',
          depends_on: [],
          agent_id: 'research',
          model_id: 'mock-fast',
          route_reason: '政策与航班信息查询优先低成本模型',
        },
        {
          id: 't2',
          title: '筛选目的地区域路线与住宿区域',
          description: '按交通便利度筛选城市动线、景点预约与酒店片区。',
          task_type: 'research',
          complexity: 'medium',
          depends_on: [],
          agent_id: 'research',
          model_id: 'mock-fast',
          route_reason: '与签证核查无依赖关系，可并行执行',
        },
        {
          id: 't3',
          title: '测算分项预算与汇率缓冲区间',
          description: '汇总机酒、城际交通、餐饮与应急备用金预算。',
          task_type: 'analysis',
          complexity: 'medium',
          depends_on: ['t1', 't2'],
          agent_id: 'analyst',
          model_id: 'mock-balanced',
          route_reason: '预算分析匹配 Analyst 均衡模型',
        },
        {
          id: 't4',
          title: '编排逐日行程表与备选雨天方案',
          description: '按地理顺序串联每日时段安排并标注预约截止时间。',
          task_type: 'planning',
          complexity: 'medium',
          depends_on: ['t1', 't2'],
          agent_id: 'analyst',
          model_id: 'mock-balanced',
          route_reason: '行程编排与预算测算可并行推进',
        },
        {
          id: 't5',
          title: '输出便携行程手册与行前清单',
          description: '整合成一份可直接打印使用的行程总表与检查项。',
          task_type: 'writing',
          complexity: 'low',
          depends_on: ['t3', 't4'],
          agent_id: 'writer',
          model_id: 'mock-fast',
          route_reason: '最终排版整理使用低成本快速模型',
        },
      ],
    },
  },
]
