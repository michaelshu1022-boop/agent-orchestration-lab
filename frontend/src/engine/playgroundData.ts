import type {
  AchievementItem,
  AgentTeam,
  ChallengeItem,
  CustomAgentProfile,
  DiscoveryFeaturedItem,
  StrategyType,
  TeamSynergyBadge,
} from '@/contracts'

export interface StrategyMetaInfo {
  id: StrategyType
  label: string
  cnLabel: string
  tagline: string
  description: string
  tradeoff: string
  colorToken: string
}

export const STRATEGY_META_LIST: StrategyMetaInfo[] = [
  {
    id: 'sequential',
    label: 'Sequential',
    cnLabel: '顺序流水线',
    tagline: '单链路依次交接，成本最低且上下文连贯',
    description: '每个 Agent 严格等待上游产出后再执行，上下文完整传递，适合低预算与强因果链任务。',
    tradeoff: '耗时随节点线性增长，无法利用并行加速。',
    colorToken: 'var(--agent-researcher)',
  },
  {
    id: 'parallel',
    label: 'Parallel',
    cnLabel: '并行分治',
    tagline: '无依赖分支并发推进，端到端耗时最短',
    description: '将独立子视角同时派发给多个 Agent 并发处理，再统一收敛汇总，显著压缩关键路径延迟。',
    tradeoff: '并发汇总需要额外对齐成本，分支间缺少中途互校。',
    colorToken: 'var(--agent-executor)',
  },
  {
    id: 'hierarchical',
    label: 'Hierarchical',
    cnLabel: '层级指挥',
    tagline: 'Leader 拆解派发与终审收口，适合复杂目标',
    description: '由 Coordinator/Leader 负责任务分解、下属派发、质量抽检与最终整合，职责边界清晰。',
    tradeoff: '协调层引入额外 Token 消耗与一次派发延迟。',
    colorToken: 'var(--agent-coordinator)',
  },
  {
    id: 'debate',
    label: 'Debate',
    cnLabel: '多方辩论',
    tagline: '正反论证交叉质询，Judge 裁决质量最高',
    description: '多角色提出独立论点并互相对抗质询，消除单一视角盲区，最终由 Judge 综合裁定结论。',
    tradeoff: '多轮发言带来较高的 Token 消耗与等待时间。',
    colorToken: 'var(--agent-critic)',
  },
  {
    id: 'supervisor',
    label: 'Supervisor',
    cnLabel: '监督复核',
    tagline: '动态路由与实时纠偏，错误率最低',
    description: 'Supervisor 在每步执行后检查产出质量并决定继续、返工或切换执行者，稳健性突出。',
    tradeoff: '每步插入检查点会增加调用次数与总 Token。',
    colorToken: 'var(--agent-strategist)',
  },
  {
    id: 'swarm',
    label: 'Swarm',
    cnLabel: '蜂群自主交接',
    tagline: '去中心化点对点 Handoff，响应灵活',
    description: 'Agent 根据当前上下文自主决定向下一位擅长角色交接，兼顾并行探索与动态收敛。',
    tradeoff: '路由路径依赖局部判断，需配合预算护栏防发散。',
    colorToken: 'var(--agent-judge)',
  },
]

const BASE_CREATED_TS = 1740000000

export const OFFICIAL_AGENTS: CustomAgentProfile[] = [
  {
    id: 'agent-researcher',
    name: 'Researcher',
    handle: '@researcher',
    role: 'researcher',
    avatar_glyph: 'R',
    color_token: '--agent-researcher',
    description: '负责多源情报采集、事实核查与行业基准整理，为团队提供可靠证据底座。',
    personality: '严谨求证、数据驱动、善于提炼结构化事实',
    provider: 'mock',
    model_id: 'mock-fast',
    temperature: 0.25,
    reasoning_effort: 'medium',
    skepticism: 55,
    skills: ['web_search', 'file_analysis'],
    custom_tools: ['market_index_lookup'],
    memory_enabled: true,
    short_term_memory: true,
    long_term_memory: true,
    context_window_k: 64,
    system_instructions: '优先核验数据来源、时间口径与可比基准，输出清晰的分点证据清单。',
    collaboration_rules: '向 Strategist 与 Coordinator 移交时附带置信度与未决假设。',
    response_style: 'analytical',
    failure_handling: 'retry',
    is_official: true,
    created_at: BASE_CREATED_TS,
  },
  {
    id: 'agent-strategist',
    name: 'Strategist',
    handle: '@strategist',
    role: 'strategist',
    avatar_glyph: 'S',
    color_token: '--agent-strategist',
    description: '擅长将复杂目标转化为可执行策略方案、权衡矩阵与优先级路线图。',
    personality: '全局视角、善于权衡取舍、逻辑清晰',
    provider: 'mock',
    model_id: 'mock-strong',
    temperature: 0.45,
    reasoning_effort: 'high',
    skepticism: 62,
    skills: ['file_analysis'],
    custom_tools: ['scenario_matrix_builder'],
    memory_enabled: true,
    short_term_memory: true,
    long_term_memory: true,
    context_window_k: 128,
    system_instructions: '基于调研证据形成多情景策略选项，明确关键假设、收益边界与取舍理由。',
    collaboration_rules: '主动吸收 Critic 的风险挑战，并向 Executor 下发可量化验收指标。',
    response_style: 'analytical',
    failure_handling: 'escalate',
    is_official: true,
    created_at: BASE_CREATED_TS + 10,
  },
  {
    id: 'agent-executor',
    name: 'Executor',
    handle: '@executor',
    role: 'executor',
    avatar_glyph: 'E',
    color_token: '--agent-executor',
    description: '专注落地实施、代码原型、自动化脚本与具体交付物产出。',
    personality: '高效务实、结果导向、关注边界条件',
    provider: 'mock',
    model_id: 'mock-balanced',
    temperature: 0.2,
    reasoning_effort: 'medium',
    skepticism: 32,
    skills: ['code_execution', 'custom_tools'],
    custom_tools: ['sandbox_runner', 'artifact_packer'],
    memory_enabled: true,
    short_term_memory: true,
    long_term_memory: false,
    context_window_k: 64,
    system_instructions: '严格按方案契约交付可运行成果，并附上自测记录与回滚检查点。',
    collaboration_rules: '完成后立即移交 Critic 审查，收到缺陷清单后执行定向修正。',
    response_style: 'concise',
    failure_handling: 'retry',
    is_official: true,
    created_at: BASE_CREATED_TS + 20,
  },
  {
    id: 'agent-critic',
    name: 'Critic',
    handle: '@critic',
    role: 'critic',
    avatar_glyph: 'C',
    color_token: '--agent-critic',
    description: '扮演红队与质量审校角色，主动寻找逻辑漏洞、隐藏成本与异常边界。',
    personality: '审慎敏锐、建设性质疑、零容忍模糊口径',
    provider: 'mock',
    model_id: 'mock-strong',
    temperature: 0.3,
    reasoning_effort: 'high',
    skepticism: 88,
    skills: ['file_analysis', 'code_execution'],
    custom_tools: ['diff_auditor'],
    memory_enabled: true,
    short_term_memory: true,
    long_term_memory: true,
    context_window_k: 64,
    system_instructions: '对每份方案从一致性、覆盖度、可执行性与下行风险四个维度给出逐条审查意见。',
    collaboration_rules: '提出问题时必须给出可落地的修正建议，避免空泛否定。',
    response_style: 'rigorous',
    failure_handling: 'fallback',
    is_official: true,
    created_at: BASE_CREATED_TS + 30,
  },
  {
    id: 'agent-judge',
    name: 'Judge',
    handle: '@judge',
    role: 'judge',
    avatar_glyph: 'J',
    color_token: '--agent-judge',
    description: '在多方案竞争或辩论结束后，依据透明评分标尺做出客观裁决与最终定稿。',
    personality: '中立客观、标尺透明、善于综合共识',
    provider: 'mock',
    model_id: 'mock-strong',
    temperature: 0.15,
    reasoning_effort: 'high',
    skepticism: 78,
    skills: ['file_analysis'],
    custom_tools: ['rubric_scorer'],
    memory_enabled: true,
    short_term_memory: true,
    long_term_memory: true,
    context_window_k: 128,
    system_instructions: '对照原始目标、证据充分度与风险可控性逐项打分，说明胜出理由与保留意见。',
    collaboration_rules: '在各方陈述完毕后出具结构化最终裁决报告。',
    response_style: 'rigorous',
    failure_handling: 'escalate',
    is_official: true,
    created_at: BASE_CREATED_TS + 40,
  },
  {
    id: 'agent-coordinator',
    name: 'Coordinator',
    handle: '@coordinator',
    role: 'coordinator',
    avatar_glyph: 'O',
    color_token: '--agent-coordinator',
    description: '负责多角色协作节奏、依赖对齐、预算看护与跨团队最终成果汇总。',
    personality: '条理清晰、善于统筹调度、关注全局节奏',
    provider: 'mock',
    model_id: 'mock-balanced',
    temperature: 0.3,
    reasoning_effort: 'medium',
    skepticism: 48,
    skills: ['web_search', 'file_analysis'],
    custom_tools: ['dispatch_tracker'],
    memory_enabled: true,
    short_term_memory: true,
    long_term_memory: true,
    context_window_k: 128,
    system_instructions: '拆解明确子任务并监控各角色交付状态，确保预算与交付质量双达标。',
    collaboration_rules: '在关键交付前汇总所有分支结论并按需触发人工审批。',
    response_style: 'concise',
    failure_handling: 'fallback',
    is_official: true,
    created_at: BASE_CREATED_TS + 50,
  },
]

export const OFFICIAL_TEAMS: AgentTeam[] = [
  {
    id: 'team-product-lab',
    name: '全栈研究与交付小组',
    description: '经典协作闭环：Researcher 采集情报 → Strategist 制定方案 → Executor 落地执行 → Critic 质量把关。',
    mode: 'collaborative',
    member_ids: [
      'agent-researcher',
      'agent-strategist',
      'agent-executor',
      'agent-critic',
    ],
    leader_id: 'agent-strategist',
    default_goal: '调研 AI 编程助手细分市场格局，制定 Q3 产品差异化发布方案并输出执行检查清单',
    is_official: true,
    created_at: BASE_CREATED_TS,
  },
  {
    id: 'team-debate-council',
    name: '双视角架构辩论团',
    description: '对抗式深度论证：Strategist 与 Critic 围绕核心技术路线展开多轮辩论，Researcher 补充证据，Judge 最终裁决。',
    mode: 'debate',
    member_ids: [
      'agent-strategist',
      'agent-critic',
      'agent-researcher',
      'agent-judge',
    ],
    leader_id: 'agent-judge',
    default_goal: '辩论高并发实时分析平台应采用「事件溯源微服务」还是「模块化单体」架构，并给出最终裁决',
    is_official: true,
    created_at: BASE_CREATED_TS + 100,
  },
  {
    id: 'team-speed-compete',
    name: '双轨方案竞技组',
    description: '并行方案竞速：Strategist 与 Executor 各自独立产出竞选方案，Critic 快速审计后由 Judge 评选最优解。',
    mode: 'competitive',
    member_ids: [
      'agent-executor',
      'agent-strategist',
      'agent-critic',
      'agent-judge',
    ],
    leader_id: 'agent-judge',
    default_goal: '为中型 SaaS 团队设计 30 天低成本客户留存提升方案，两套独立方案并行竞赛择优',
    is_official: true,
    created_at: BASE_CREATED_TS + 200,
  },
  {
    id: 'team-exec-hierarchy',
    name: '分层指挥交付团队',
    description: '层级指令模式：Coordinator 统筹拆解并下发指令，Researcher 与 Executor 并发交付，Critic 复核后由 Coordinator 汇总签发。',
    mode: 'hierarchical',
    member_ids: [
      'agent-coordinator',
      'agent-researcher',
      'agent-executor',
      'agent-critic',
    ],
    leader_id: 'agent-coordinator',
    default_goal: '完成多区域数据合规迁移方案：拆解合规调研、迁移脚本与一致性验收并输出签发报告',
    is_official: true,
    created_at: BASE_CREATED_TS + 300,
  },
]

export const DEFAULT_CHALLENGES: ChallengeItem[] = [
  {
    id: 'ch-market-3agents',
    title: '三角色协同市场研究',
    description: '使用至少 3 个不同职能 Agent 在 Arena 完成一次高质且低成本的市场研究协作。',
    objective: '在 Agent Arena 启动 >= 3 名成员的团队，达成高质量且成本 <= $0.015。',
    requirements: ['团队成员数量 >= 3', '综合质量分 >= 85', '估算成本 <= $0.015'],
    evaluation_criteria: '完成一次 >= 3 名成员的 Arena 运行并满足质量与成本约束。',
    tradeoff_dilemma: '全员强模型稳拿高质但易超 $0.015 红线；轻量化省钱却要防第 1 波幻觉污染。',
    category: 'daily',
    target_module: 'arena',
    preset_action: 'arena:team-product-lab',
    completed: false,
    stars: 0,
    constraints: [
      { id: 'c-agents', type: 'min_agents', label: '团队成员数', target: 3, unit: '名' },
      { id: 'c-qual', type: 'min_quality', label: '综合质量分', target: 85, unit: '分' },
      { id: 'c-cost', type: 'max_cost_usd', label: '估算成本', target: 0.015, unit: 'USD' },
    ],
    star_thresholds: {
      two_star: '质量 >= 90 且成本 <= $0.012',
      three_star: '质量 >= 93 且成本 <= $0.009',
    },
    reward: {
      id: 'reward-pro-quant-researcher',
      title: '高阶量化研究员模板',
      kind: 'pro_archetype',
      description: '解锁擅长多源基准对齐与低幻觉验证的高阶 Researcher 配置模板。',
    },
  },
  {
    id: 'ch-debate-2agents',
    title: '多视角辩论与 Judge 裁决',
    description: '在 Debate 模式下组织正反方展开交叉论证，并在限定延迟内由 Judge 输出高分裁决。',
    objective: '以 Debate 模式完成辩论并满足质量 >= 88、总耗时 <= 6500ms。',
    requirements: ['协作模式为 Debate', '综合质量分 >= 88', '总耗时 <= 6500ms'],
    evaluation_criteria: '完成 Debate 模式运行且质量与延迟约束全部通过。',
    tradeoff_dilemma: '派 Critic 护盾保住裁决分 (+15) 会拉长延迟；不拦截则面临立场僵局失分。',
    category: 'daily',
    target_module: 'arena',
    preset_action: 'arena:team-debate-council',
    completed: false,
    stars: 0,
    constraints: [
      { id: 'c-debate', type: 'require_debate', label: 'Debate 辩论模式', target: true },
      { id: 'c-qual', type: 'min_quality', label: '裁决质量分', target: 88, unit: '分' },
      { id: 'c-lat', type: 'max_latency_ms', label: '总执行耗时', target: 6500, unit: 'ms' },
    ],
    star_thresholds: {
      two_star: '质量 >= 92 且耗时 <= 4500ms',
      three_star: '质量 >= 95 且耗时 <= 3200ms',
    },
    reward: {
      id: 'reward-red-blue-debate',
      title: '红蓝对抗辩论脚本',
      kind: 'chaos_preset',
      description: '解锁双视角深度质询与幻觉自检辩论实验预设。',
    },
  },
  {
    id: 'ch-parallel-speed',
    title: '双轨竞速：击败 Sequential 基准',
    description: '在 Strategy Lab 的双轨实时竞速中，使用 Parallel 等策略击败 Sequential 基准线并控制耗时。',
    objective: '在 Head-to-Head Live Race 中击败 Sequential 基准且耗时 <= 2600ms。',
    requirements: ['参与双轨实时竞速', '胜出并击败基准策略', '胜出赛道耗时 <= 2600ms'],
    evaluation_criteria: '在 Strategy Lab 完成双轨竞速并满足胜出与耗时约束。',
    tradeoff_dilemma: '中段 429 冲击下选「切轻量抢速」压低耗时但损质 -5，选「强模型冲质」又可能超 2600ms。',
    category: 'daily',
    target_module: 'strategy',
    preset_action: 'strategy:race-parallel-vs-sequential',
    completed: false,
    stars: 0,
    constraints: [
      { id: 'c-beat', type: 'beat_baseline', label: '击败 Sequential 基准', target: true },
      { id: 'c-lat', type: 'max_latency_ms', label: '胜出赛道耗时', target: 2600, unit: 'ms' },
    ],
    star_thresholds: {
      two_star: '耗时 <= 2200ms 且质量 >= 86',
      three_star: '耗时 <= 1850ms 且质量 >= 89',
    },
    reward: {
      id: 'reward-low-latency-recipe',
      title: '低延迟并行配方',
      kind: 'strategy_recipe',
      description: '解锁针对实时响应场景优化的 Parallel + Fast Model 组合配方。',
    },
  },
  {
    id: 'ch-token-budget',
    title: '精益成本控管极限挑战',
    description: '通过热切换轻量模型或约束预算，在估算成本 <= $0.008 内完成高质量 Arena 协作。',
    objective: '完成一次 Arena 团队协作，估算成本 <= $0.008 且质量分 >= 80。',
    requirements: ['估算成本 <= $0.008', '综合质量分 >= 80', '可运行中热切换模型优化成本'],
    evaluation_criteria: '在成本 <= $0.008 与质量 >= 80 约束下完成 Arena 运行。',
    tradeoff_dilemma: '预算暴涨预警来袭时，必须在热切 mock-fast 压成本与保住 80 分质量底线之间精准取舍。',
    category: 'stage',
    target_module: 'arena',
    preset_action: 'arena:low-budget',
    completed: false,
    stars: 0,
    constraints: [
      { id: 'c-cost', type: 'max_cost_usd', label: '估算成本上限', target: 0.008, unit: 'USD' },
      { id: 'c-qual', type: 'min_quality', label: '最低质量分', target: 80, unit: '分' },
    ],
    star_thresholds: {
      two_star: '成本 <= $0.005 且质量 >= 86',
      three_star: '成本 <= $0.003 且质量 >= 89',
    },
    reward: {
      id: 'reward-lean-cost-recipe',
      title: '极致成本控制配方',
      kind: 'strategy_recipe',
      description: '解锁低预算高性价比的多角色模型混排配方。',
    },
  },
  {
    id: 'ch-self-check-team',
    title: '混沌压测：注入崩溃并成功自愈',
    description: '在 Arena 运行期间主动注入崩溃/超时故障（或运行 30s 混沌演示），验证团队自愈存活。',
    objective: '在运行中触发至少 1 次混沌崩溃注入并最终成功完成（质量 >= 82）。',
    requirements: ['运行期间注入故障（崩溃/超时）', '团队触发恢复并成功完成', '综合质量分 >= 82'],
    evaluation_criteria: '经历至少 1 次注入崩溃后成功完成运行且质量 >= 82。',
    tradeoff_dilemma: '工具崩溃与幻觉双线来袭：有限 2 点干预额度要决定先保 Critic 质量还是先写 Checkpoint 防返工。',
    category: 'stage',
    target_module: 'arena',
    preset_action: 'arena:chaos-survival',
    completed: false,
    stars: 0,
    constraints: [
      { id: 'c-crash', type: 'survive_injected_crash', label: '经历崩溃注入并存活', target: true },
      { id: 'c-qual', type: 'min_quality', label: '恢复后质量分', target: 82, unit: '分' },
    ],
    star_thresholds: {
      two_star: '存活且质量 >= 88',
      three_star: '存活且质量 >= 92 无降级损失',
    },
    reward: {
      id: 'reward-chaos-suite',
      title: '混沌工程压测套件',
      kind: 'chaos_preset',
      description: '解锁多故障组合压测与韧性恢复演练预设。',
    },
  },
  {
    id: 'ch-custom-agent',
    title: '工坊打造并沙盒实测专属角色',
    description: '在 Agent Workshop 调节质疑度、模型与技能，完成 5 步创建并进行 1-Click 沙盒试跑。',
    objective: '创建自定义 Agent Profile 并运行 1-Click 沙盒试跑验证韧性。',
    requirements: ['完成 5 步创建并保存角色', '调节质疑度与容错策略', '执行 1-Click 沙盒试跑'],
    evaluation_criteria: '创建至少 1 个自定义角色并完成沙盒试跑或 Arena 实战。',
    tradeoff_dilemma: '调高温度与强模型能拉升创意上限，但会放大幻觉风险与费用；容错策略决定崩溃存活率。',
    category: 'stage',
    target_module: 'workshop',
    preset_action: 'workshop:create',
    completed: false,
    stars: 0,
    constraints: [
      { id: 'c-custom', type: 'require_custom_agent', label: '创建自定义角色并试跑', target: true },
    ],
    star_thresholds: {
      two_star: '创建角色并运行沙盒试跑',
      three_star: '创建角色并通过崩溃压力沙盒测试',
    },
    reward: {
      id: 'reward-custom-tuning-pack',
      title: '自定义角色高级调优包',
      kind: 'pro_archetype',
      description: '解锁高质疑度审校与多技能组合的进阶调优参数预设。',
    },
  },
]

/**
 * Dynamically computes Team Synergy, Conflict & Resilience badges from real member traits.
 */
export function computeTeamSynergiesFromAgents(
  members: CustomAgentProfile[]
): TeamSynergyBadge[] {
  const badges: TeamSynergyBadge[] = []
  if (members.length === 0) return badges

  const hasRole = (role: CustomAgentProfile['role']) =>
    members.some((m) => m.role === role)
  const avgSkepticism =
    members.reduce((acc, m) => acc + (m.skepticism ?? 50), 0) / members.length
  const maxTemp = Math.max(...members.map((m) => m.temperature))
  const maxSkepticism = Math.max(...members.map((m) => m.skepticism ?? 50))
  const strongCount = members.filter((m) => m.model_id.includes('strong')).length
  const resilientAll = members.every(
    (m) => m.failure_handling === 'retry' || m.failure_handling === 'fallback'
  )

  if (hasRole('researcher') && hasRole('strategist')) {
    badges.push({
      id: 'syn-evidence-strategy',
      kind: 'synergy',
      title: '证据驱动策略',
      detail: 'Researcher 提供事实底座与基准，Strategist 直接基于证据制定路线。',
      impact_tag: '+6 质量',
    })
  }

  if (hasRole('critic') || avgSkepticism >= 72) {
    badges.push({
      id: 'res-skeptic-shield',
      kind: 'resilience',
      title: '强质疑防线',
      detail: `团队平均质疑度 ${Math.round(avgSkepticism)}，可自动拦截幻觉注入与口径矛盾。`,
      impact_tag: '幻觉拦截',
    })
  }

  if (maxTemp >= 0.65 && maxSkepticism >= 75) {
    badges.push({
      id: 'conf-creative-critic',
      kind: 'conflict',
      title: '创意张力 × 严苛审校',
      detail: '高温度发散与高质疑审校并存，激发更深辩论并提升上限，但会增加耗时。',
      impact_tag: '+质量 / +耗时',
    })
  }

  if (strongCount >= 2) {
    badges.push({
      id: 'syn-heavy-reasoning',
      kind: 'synergy',
      title: '重型推理阵容',
      detail: `${strongCount} 位成员配置 mock-strong 模型，复杂推理准确率更高但单次成本更高。`,
      impact_tag: '+质量 / 高成本',
    })
  }

  if (resilientAll) {
    badges.push({
      id: 'res-auto-heal',
      kind: 'resilience',
      title: '故障自愈配置',
      detail: '全部成员均启用 retry/fallback 容错策略，面对崩溃或限流可自动恢复。',
      impact_tag: '抗崩溃存活',
    })
  }

  if (badges.length === 0) {
    badges.push({
      id: 'syn-balanced-crew',
      kind: 'synergy',
      title: '均衡协作编队',
      detail: '成员模型与性格配置均衡，适合快速验证常规协作流程。',
      impact_tag: '均衡基线',
    })
  }

  return badges
}

export const DEFAULT_ACHIEVEMENTS: AchievementItem[] = [
  {
    id: 'ach-first-agent',
    title: 'First Agent',
    description: '在 Agent Workshop 创建并保存你的第一个自定义 Agent 角色。',
    criteria: '创建 1 个自定义 Agent Profile',
    unlocked: false,
    progress_current: 0,
    progress_target: 1,
  },
  {
    id: 'ach-team-builder',
    title: 'Team Builder',
    description: '在 Agent Arena 组建并保存你的第一个自定义多 Agent 团队。',
    criteria: '创建 1 个自定义 Agent Team',
    unlocked: false,
    progress_current: 0,
    progress_target: 1,
  },
  {
    id: 'ach-experimenter',
    title: 'Experimenter',
    description: '跨 Arena、Strategy Lab 与工程实验室累计完成 10 次真实实验运行。',
    criteria: '累计完成 10 次编排或策略实验',
    unlocked: false,
    progress_current: 0,
    progress_target: 10,
  },
  {
    id: 'ach-debate-master',
    title: 'Debate Master',
    description: '成功完成一次多 Agent Debate 辩论运行并产出 Judge 裁决。',
    criteria: '完成 1 次 Debate 模式运行',
    unlocked: false,
    progress_current: 0,
    progress_target: 1,
  },
  {
    id: 'ach-optimizer',
    title: 'Optimizer',
    description: '在 Strategy Lab 完成多策略对比实验并保存最佳策略配方。',
    criteria: '保存 1 个策略实验室最佳策略',
    unlocked: false,
    progress_current: 0,
    progress_target: 1,
  },
  {
    id: 'ach-architect',
    title: 'Architect',
    description: '在工作流 DAG 执行或持续执行实验室完成一次完整多节点编排运行。',
    criteria: '完成 1 次 DAG 执行或持续执行闭环',
    unlocked: false,
    progress_current: 0,
    progress_target: 1,
  },
]

export const DISCOVERY_ITEMS: DiscoveryFeaturedItem[] = [
  {
    id: 'disc-exp-debate-arch',
    kind: 'experiment',
    title: '双视角架构辩论实验',
    subtitle: 'Agent Arena · Debate Mode',
    description: '让 Strategist 与 Critic 就微服务 vs 模块化单体展开多轮交锋，实时观察消息包流动与 Judge 裁决。',
    tags: ['Debate', '4 Agents', 'Mock Ready'],
    runtime_status: 'mock-ready',
    target_module: 'arena',
    payload: {
      teamId: 'team-debate-council',
      mode: 'debate',
      goal: '辩论高并发实时分析平台应采用「事件溯源微服务」还是「模块化单体」架构，并给出最终裁决',
    },
  },
  {
    id: 'disc-exp-strategy-6way',
    kind: 'recipe',
    title: '六大编排策略全维度对照',
    subtitle: 'Strategy Lab · What-if Benchmark',
    description: '在同一目标下并行评测 Sequential、Parallel、Hierarchical、Debate、Supervisor 与 Swarm 的速度、成本与质量权衡。',
    tags: ['6 Strategies', 'What-if', 'Metrics'],
    runtime_status: 'mock-ready',
    target_module: 'strategy',
    payload: {
      strategies: ['sequential', 'parallel', 'hierarchical', 'debate', 'supervisor', 'swarm'],
      goal: '制定企业级 AI 客服系统 90 天落地路线图，兼顾响应延迟、幻觉控制与运维成本',
    },
  },
  {
    id: 'disc-tpl-product-dag',
    kind: 'template',
    title: '新产品发布并行 DAG 模板',
    subtitle: 'Task Decomposition · 6-Node DAG',
    description: '载入包含市场调研、指标建模、技术就绪与一致性评审的经典 6 节点有向无环图，支持拖拽与环检测。',
    tags: ['DAG', 'Parallel', 'Pydantic JSON'],
    runtime_status: 'mock-ready',
    target_module: 'decomposition',
    payload: { presetId: 'product-launch' },
  },
  {
    id: 'disc-tpl-persistent-vue',
    kind: 'template',
    title: '持续执行：Vue 项目自动测试修复',
    subtitle: 'Persistent Execution Lab · Checkpoint Loop',
    description: '体验 7 阶段持续执行闭环，观察工具故障检查点恢复、人工审批门控与预算边界控制。',
    tags: ['Persistent', 'Checkpoint', 'HITL'],
    runtime_status: 'mock-ready',
    target_module: 'persistent',
    payload: { persistentPresetId: 'vue-auto-dev' },
  },
  {
    id: 'disc-recipe-low-cost',
    kind: 'recipe',
    title: '精益低成本并行配方',
    subtitle: 'Strategy Recipe · Budget-First',
    description: '在 4500 Token 严格预算与 mock-fast 模型覆盖下对比 Sequential、Parallel 与 Swarm 的性价比上限。',
    tags: ['Cost Optimization', 'mock-fast', 'Recipe'],
    runtime_status: 'mock-ready',
    target_module: 'strategy',
    payload: {
      strategies: ['sequential', 'parallel', 'swarm'],
      tokenBudget: 4500,
      modelOverride: 'mock-fast',
      goal: '在有限预算内汇总本周云原生与 AI 基础设施动态并提炼 5 条工程行动项',
    },
  },
  {
    id: 'disc-comm-redteam-pack',
    kind: 'community',
    title: '社区示例：安全红蓝对抗评测组',
    subtitle: '本地示例 · 社区后端待接入 Runtime',
    description: '示例社区配方：由双 Critic 红队与 Executor 防御方在 Competitive 模式下测试 Prompt 注入防御策略（当前在本地 Mock 中预览运行）。',
    tags: ['Community Preview', 'Competitive', 'Local Demo'],
    runtime_status: 'preview-no-backend',
    target_module: 'arena',
    payload: {
      teamId: 'team-speed-compete',
      mode: 'competitive',
      goal: '对比两套企业知识库 RAG 越权防护方案，评估拦截率与误杀率并由 Judge 选出胜出架构',
    },
  },
]
