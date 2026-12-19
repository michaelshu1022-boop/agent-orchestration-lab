import type {
  AgentSpec,
  ModelSpec,
  Plan,
  RoutingPolicy,
  TaskComplexity,
  TaskNode,
  TaskType,
} from '@/contracts'

export const DEFAULT_AGENTS: AgentSpec[] = [
  {
    id: 'research',
    name: 'Research Agent',
    role: '信息调研与事实核查',
    description: '擅长背景资料收集、行业基准对照与关键约束梳理。',
    enabled: true,
    specialties: ['research', 'planning'],
    allowed_models: [
      'mock-fast',
      'mock-balanced',
      'mock-strong',
      'openrouter/free',
      'groq/llama-3.3-70b',
      'gemini/gemini-2.5-flash',
      'openrouter-free',
      'groq-llama',
      'gemini-flash',
    ],
    max_concurrency: 3,
  },
  {
    id: 'coder',
    name: 'Coder Agent',
    role: '架构设计与工程实现',
    description: '擅长模块设计、核心编码、基准测试脚本与技术就绪检查。',
    enabled: true,
    specialties: ['code', 'review'],
    allowed_models: [
      'mock-strong',
      'mock-balanced',
      'mock-fast',
      'openrouter/free',
      'groq/llama-3.3-70b',
      'gemini/gemini-2.5-flash',
      'openrouter-free',
      'groq-llama',
      'gemini-flash',
    ],
    max_concurrency: 2,
  },
  {
    id: 'analyst',
    name: 'Analyst Agent',
    role: '数据分析与路径规划',
    description: '擅长指标拆解、定量建模、预算评估与分阶段规划。',
    enabled: true,
    specialties: ['analysis', 'planning'],
    allowed_models: [
      'mock-balanced',
      'mock-strong',
      'mock-fast',
      'openrouter/free',
      'groq/llama-3.3-70b',
      'gemini/gemini-2.5-flash',
      'openrouter-free',
      'groq-llama',
      'gemini-flash',
    ],
    max_concurrency: 3,
  },
  {
    id: 'writer',
    name: 'Writer Agent',
    role: '文档撰写与内容整合',
    description: '擅长结构化备忘录、发布物料、操作手册与可读性校准。',
    enabled: true,
    specialties: ['writing'],
    allowed_models: [
      'mock-fast',
      'mock-balanced',
      'mock-strong',
      'openrouter/free',
      'groq/llama-3.3-70b',
      'gemini/gemini-2.5-flash',
      'openrouter-free',
      'groq-llama',
      'gemini-flash',
    ],
    max_concurrency: 3,
  },
  {
    id: 'critic',
    name: 'Critic Agent',
    role: '质量审校与风险复核',
    description: '擅长跨分支一致性检查、合规审查与评估失败后的缺陷修正。',
    enabled: true,
    specialties: ['review', 'analysis'],
    allowed_models: [
      'mock-balanced',
      'mock-strong',
      'mock-fast',
      'openrouter/free',
      'groq/llama-3.3-70b',
      'gemini/gemini-2.5-flash',
      'openrouter-free',
      'groq-llama',
      'gemini-flash',
    ],
    max_concurrency: 2,
  },
]

export const DEFAULT_MODELS: ModelSpec[] = [
  {
    id: 'mock-fast',
    name: 'Mock Fast (轻量模拟)',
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
    name: 'Mock Balanced (均衡模拟)',
    provider: 'mock',
    requires_api_key: false,
    configured: true,
    speed_tier: 'medium',
    quality_tier: 'high',
    input_cost_per_1m_usd: 0.8,
    output_cost_per_1m_usd: 2.4,
    context_window: 128000,
    pricing_note: '示例配置，可修改',
    enabled: true,
  },
  {
    id: 'mock-strong',
    name: 'Mock Strong (强推理模拟)',
    provider: 'mock',
    requires_api_key: false,
    configured: true,
    speed_tier: 'slow',
    quality_tier: 'frontier',
    input_cost_per_1m_usd: 2.5,
    output_cost_per_1m_usd: 10.0,
    context_window: 200000,
    pricing_note: '示例配置，可修改',
    enabled: true,
  },
  {
    id: 'openrouter/free',
    name: 'OpenRouter Free (Llama 3.3 70B)',
    provider: 'openrouter',
    base_url: 'https://openrouter.ai/api/v1',
    requires_api_key: true,
    configured: false,
    speed_tier: 'medium',
    quality_tier: 'high',
    input_cost_per_1m_usd: 0.0,
    output_cost_per_1m_usd: 0.0,
    context_window: 131072,
    pricing_note: '示例配置，可修改',
    enabled: true,
  },
  {
    id: 'groq/llama-3.3-70b',
    name: 'Groq Llama 3.3 70B',
    provider: 'groq',
    base_url: 'https://api.groq.com/openai/v1',
    requires_api_key: true,
    configured: false,
    speed_tier: 'fast',
    quality_tier: 'high',
    input_cost_per_1m_usd: 0.59,
    output_cost_per_1m_usd: 0.79,
    context_window: 128000,
    pricing_note: '示例配置，可修改',
    enabled: true,
  },
  {
    id: 'gemini/gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    provider: 'gemini',
    base_url: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    requires_api_key: true,
    configured: false,
    speed_tier: 'fast',
    quality_tier: 'high',
    input_cost_per_1m_usd: 0.15,
    output_cost_per_1m_usd: 0.6,
    context_window: 1048576,
    pricing_note: '示例配置，可修改',
    enabled: true,
  },
]

const QUALITY_SCORE: Record<ModelSpec['quality_tier'], number> = {
  standard: 72,
  high: 86,
  frontier: 96,
}

const SPEED_SCORE: Record<ModelSpec['speed_tier'], number> = {
  fast: 95,
  medium: 78,
  slow: 58,
}

const POLICY_LABELS: Record<RoutingPolicy, string> = {
  balanced: '均衡策略 (balanced)',
  quality: '质量优先 (quality)',
  cost: '成本优先 (cost)',
  speed: '速度优先 (speed)',
}

const COMPLEXITY_LABELS: Record<TaskComplexity, string> = {
  low: '低复杂度',
  medium: '中复杂度',
  high: '高复杂度',
}

const TASK_TYPE_LABELS: Record<TaskType, string> = {
  research: '调研',
  code: '编码',
  analysis: '分析',
  writing: '写作',
  review: '评审',
  planning: '规划',
}

function selectAgentForTask(
  task: TaskNode,
  agents: AgentSpec[]
): { agent: AgentSpec; matchNote: string } {
  const pool = agents.length > 0 ? agents : DEFAULT_AGENTS
  const enabledAgents = pool.filter((a) => a.enabled)
  const candidates = enabledAgents.length > 0 ? enabledAgents : pool

  // 1. Primary specialty match (first item in specialties)
  const primary = candidates.find((a) => a.specialties[0] === task.task_type)
  if (primary) {
    return {
      agent: primary,
      matchNote: `${primary.name} 主攻${TASK_TYPE_LABELS[task.task_type]}任务`,
    }
  }

  // 2. Secondary specialty match
  const secondary = candidates.find((a) => a.specialties.includes(task.task_type))
  if (secondary) {
    return {
      agent: secondary,
      matchNote: `${secondary.name} 兼任${TASK_TYPE_LABELS[task.task_type]}职责`,
    }
  }

  // 3. Fallback to first enabled agent
  const fallback = candidates[0]!
  return {
    agent: fallback,
    matchNote: `无启用中的专属 Agent，回退至 ${fallback.name}`,
  }
}

function scoreModelForTask(
  model: ModelSpec,
  task: TaskNode,
  policy: RoutingPolicy
): number {
  const quality = QUALITY_SCORE[model.quality_tier] ?? 80
  const speed = SPEED_SCORE[model.speed_tier] ?? 75
  const blendedCost = model.input_cost_per_1m_usd * 0.4 + model.output_cost_per_1m_usd * 0.6
  // Cost score: 100 at $0, ~95 at $0.4/1M, ~60 at $4/1M, ~25 at $10/1M
  const costScore = Math.max(10, 100 - Math.min(90, blendedCost * 11))

  if (policy === 'quality') {
    const complexityBoost =
      task.complexity === 'high' && model.quality_tier === 'frontier' ? 8 : 0
    return quality * 0.78 + speed * 0.12 + costScore * 0.1 + complexityBoost
  }

  if (policy === 'cost') {
    const cheapBonus = blendedCost <= 0.5 ? 6 : 0
    return costScore * 0.74 + speed * 0.16 + quality * 0.1 + cheapBonus
  }

  if (policy === 'speed') {
    const fastBonus = model.speed_tier === 'fast' ? 8 : 0
    return speed * 0.76 + costScore * 0.14 + quality * 0.1 + fastBonus
  }

  // balanced policy: match tier cleanly to complexity and task_type
  if (task.complexity === 'high') {
    const strongAffinity =
      model.quality_tier === 'frontier'
        ? 14
        : model.quality_tier === 'high'
          ? 6
          : -8
    return quality * 0.58 + speed * 0.22 + costScore * 0.2 + strongAffinity
  }

  if (task.complexity === 'low') {
    const fastAffinity =
      model.speed_tier === 'fast' ? 14 : model.speed_tier === 'medium' ? 4 : -10
    return speed * 0.44 + costScore * 0.36 + quality * 0.2 + fastAffinity
  }

  // medium complexity
  const mediumAffinity =
    model.quality_tier === 'high' && model.speed_tier === 'medium'
      ? 12
      : model.quality_tier === 'high'
        ? 8
        : task.task_type === 'code' && model.quality_tier === 'frontier'
          ? 6
          : 0
  return quality * 0.44 + speed * 0.28 + costScore * 0.28 + mediumAffinity
}

function selectModelForTask(
  task: TaskNode,
  agent: AgentSpec,
  models: ModelSpec[],
  policy: RoutingPolicy
): { model: ModelSpec; score: number; fallbackNote: string | null } {
  const pool = models.length > 0 ? models : DEFAULT_MODELS
  const enabledModels = pool.filter((m) => m.enabled !== false)
  const usableModels = enabledModels.filter(
    (m) => !m.requires_api_key || m.configured
  )

  const allowedSet = new Set(agent.allowed_models)
  const allowedUsable =
    allowedSet.size > 0
      ? usableModels.filter((m) => allowedSet.has(m.id))
      : usableModels

  let candidates = allowedUsable
  let fallbackNote: string | null = null

  if (candidates.length === 0) {
    if (usableModels.length > 0) {
      candidates = usableModels
      fallbackNote = '该 Agent 允许模型未就绪，回退至可用模型池'
    } else if (enabledModels.length > 0) {
      candidates = enabledModels
      fallbackNote = '当前无已配置 Key 模型，回退至已启用模型'
    } else {
      candidates = pool
      fallbackNote = '所有模型均被禁用，临时回退至默认模型'
    }
  }

  // Deterministic tie-breaking by score descending, then original order
  let best = candidates[0]!
  let bestScore = scoreModelForTask(best, task, policy)

  for (let i = 1; i < candidates.length; i++) {
    const candidate = candidates[i]!
    const candidateScore = scoreModelForTask(candidate, task, policy)
    if (candidateScore > bestScore + 1e-6) {
      best = candidate
      bestScore = candidateScore
    }
  }

  return { model: best, score: Math.round(bestScore * 10) / 10, fallbackNote }
}

export function routeTaskNode(
  task: TaskNode,
  agents: AgentSpec[],
  models: ModelSpec[],
  policy: RoutingPolicy
): TaskNode {
  const { agent, matchNote } = selectAgentForTask(task, agents)
  const { model, score, fallbackNote } = selectModelForTask(task, agent, models, policy)

  const reasonParts = [
    matchNote,
    `${COMPLEXITY_LABELS[task.complexity]}，按${POLICY_LABELS[policy]}选定 ${model.id}（综合分 ${score.toFixed(1)}）`,
  ]
  if (fallbackNote) {
    reasonParts.push(fallbackNote)
  }

  return {
    ...task,
    depends_on: [...task.depends_on],
    agent_id: agent.id,
    model_id: model.id,
    route_reason: reasonParts.join('；'),
  }
}

/**
 * Pure deterministic client-side routing function.
 * Respects agent enabled/specialties/allowed_models, model enabled/configured/tiers/cost,
 * and routing_policy (balanced / quality / cost / speed).
 */
export function routePlan(
  plan: Plan,
  agents: AgentSpec[],
  models: ModelSpec[],
  policy: RoutingPolicy
): Plan {
  return {
    ...plan,
    tasks: plan.tasks.map((task) => routeTaskNode(task, agents, models, policy)),
  }
}
