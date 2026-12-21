import type {
  AgentExecutionEvent,
  AgentExecutionEventType,
  AgentMessageRecord,
  AgentTeam,
  ArenaApprovalRequest,
  CustomAgentProfile,
  StrategyMetrics,
  StrategyType,
  TeamCollaborationMode,
} from '@/contracts'
import { deepClone } from './clone'
import { STRATEGY_META_LIST } from './playgroundData'

// ---------------------------------------------------------------------------
// Deterministic Hash & PRNG
// ---------------------------------------------------------------------------

function hashStr(input: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function createSeededRng(seed: number): () => number {
  let state = (seed >>> 0) || 1
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function modelPricingPer1M(modelId: string): { input: number; output: number; speedFactor: number; qualityBonus: number } {
  if (modelId.includes('fast') || modelId.includes('flash') || modelId.includes('groq')) {
    return { input: 0.15, output: 0.6, speedFactor: 0.72, qualityBonus: -3 }
  }
  if (modelId.includes('strong') || modelId.includes('70b')) {
    return { input: 2.5, output: 10.0, speedFactor: 1.28, qualityBonus: 5 }
  }
  return { input: 0.8, output: 2.4, speedFactor: 1.0, qualityBonus: 1 }
}

function pickPrimaryTool(agent: CustomAgentProfile): string {
  if (agent.custom_tools.length > 0) return agent.custom_tools[0]!
  const skill = agent.skills[0]
  switch (skill) {
    case 'web_search':
      return 'web_search_index'
    case 'browser':
      return 'browser_fetch'
    case 'code_execution':
      return 'sandbox_code_exec'
    case 'file_analysis':
      return 'structured_doc_parser'
    default:
      return 'context_synthesizer'
  }
}

function shortGoalSnippet(goal: string): string {
  const cleaned = goal.trim().replace(/[。！？.!?]+$/g, '')
  return cleaned.length <= 26 ? cleaned : `${cleaned.slice(0, 26)}…`
}

// ---------------------------------------------------------------------------
// Arena Live Step Definitions
// ---------------------------------------------------------------------------

export interface ArenaRunParams {
  goal: string
  team: AgentTeam
  members: CustomAgentProfile[]
  mode: TeamCollaborationMode
  speed: number
  requireApproval: boolean
  tokenBudget: number
}

interface ArenaWaveStep {
  waveLabel: string
  agents: Array<{
    agent: CustomAgentProfile
    taskTitle: string
    toolName: string
    toolOutput: string
    output: string
    messageTo?: {
      targetId: string
      kind: AgentMessageRecord['kind']
      summary: string
      content: string
    }
    baseTokens: number
    baseLatencyMs: number
  }>
  approvalBefore?: {
    agentId: string
    title: string
    detail: string
  }
}

function buildArenaWaves(params: ArenaRunParams): ArenaWaveStep[] {
  const { goal, mode, members, team } = params
  const snippet = shortGoalSnippet(goal)
  const list = members.length > 0 ? members : []
  if (list.length === 0) return []

  const byRole = (r: CustomAgentProfile['role']) => list.find((a) => a.role === r)
  const leader = list.find((a) => a.id === team.leader_id) ?? list[0]!

  const a0 = byRole('researcher') ?? list[0]!
  const a1 = byRole('strategist') ?? list[1 % list.length]!
  const a2 = byRole('executor') ?? list[2 % list.length]!
  const a3 = byRole('critic') ?? byRole('judge') ?? list[list.length - 1]!
  const judge = byRole('judge') ?? byRole('critic') ?? leader
  const coord = byRole('coordinator') ?? leader

  if (mode === 'debate') {
    const debaterA = a1
    const debaterB = byRole('critic') ?? list.find((m) => m.id !== debaterA.id && m.id !== judge.id) ?? a3
    const evidence = byRole('researcher') ?? list.find((m) => m.id !== debaterA.id && m.id !== debaterB.id) ?? a0

    return [
      {
        waveLabel: '证据基线与初始立论',
        agents: [
          {
            agent: evidence,
            taskTitle: `采集「${snippet}」客观基准与正反事实`,
            toolName: pickPrimaryTool(evidence),
            toolOutput: '汇总 4 组行业基准指标、运维复杂度与演进案例数据',
            output: `围绕「${snippet}」整理出核心性能指标、团队规模阈值与迁移成本基准，供辩论双方引用。`,
            messageTo: {
              targetId: debaterA.id,
              kind: 'handoff',
              summary: '移交客观基准数据与行业对标清单',
              content: '已完成正反方共用事实底座整理，标注了关键约束与数据置信度。',
            },
            baseTokens: 540,
            baseLatencyMs: 620,
          },
        ],
      },
      {
        waveLabel: '正反双方首轮交锋',
        agents: [
          {
            agent: debaterA,
            taskTitle: '提出正方核心架构主张与长期收益论证',
            toolName: pickPrimaryTool(debaterA),
            toolOutput: '构建多情景收益矩阵：高并发扩展性与团队解耦得分领先',
            output: `正方立论：针对「${snippet}」，推荐分域解耦演进路线以保障高吞吐与独立发布节奏。`,
            messageTo: {
              targetId: debaterB.id,
              kind: 'debate',
              summary: '提交正方主张：优先扩展性与独立演进能力',
              content: '提出 3 条量化论据，请反方就复杂度与一致性成本展开质询。',
            },
            baseTokens: 660,
            baseLatencyMs: 740,
          },
          {
            agent: debaterB,
            taskTitle: '发起反方质询与隐藏风险揭露',
            toolName: pickPrimaryTool(debaterB),
            toolOutput: '审计出分布式事务开销与初期交付延迟风险 3 项',
            output: `反方质询：指出过度拆分将带来分布式排查成本、跨服务延迟与一致性陷阱，建议清晰边界优先。`,
            messageTo: {
              targetId: debaterA.id,
              kind: 'critique',
              summary: '质询正方：初期运维复杂度与一致性成本过高',
              content: '列举 3 项反例，要求补充渐进拆分阈值与回滚边界。',
            },
            baseTokens: 650,
            baseLatencyMs: 760,
          },
        ],
      },
      {
        waveLabel: '反驳收敛与 Judge 最终裁决',
        approvalBefore: {
          agentId: judge.id,
          title: '审批辩论裁决并签发最终架构决策',
          detail: `正反双方已完成核心论点交锋，批准后将由 ${judge.name} 汇总共识并签发「${snippet}」最终裁决报告。`,
        },
        agents: [
          {
            agent: judge,
            taskTitle: '综合正反论据与证据权重输出最终裁决',
            toolName: pickPrimaryTool(judge),
            toolOutput: '完成四维评分（可行性 93 / 风险可控 91 / 长期演进 90 / 成本 88）',
            output: `最终裁决：采纳「清晰边界的模块化起步 + 热点域按指标渐进拆分」折中方案，明确 2 条触发拆分的量化红线。`,
            messageTo: {
              targetId: debaterA.id,
              kind: 'verdict',
              summary: '发布最终裁决：分阶段模块化演进路线胜出',
              content: '综合正方扩展性诉求与反方复杂度警告，裁定采用双阶段演进方案。',
            },
            baseTokens: 680,
            baseLatencyMs: 720,
          },
        ],
      },
    ]
  }

  if (mode === 'competitive') {
    const contenderA = a1
    const contenderB = a2.id !== contenderA.id ? a2 : list.find((m) => m.id !== contenderA.id) ?? a0
    const auditor = byRole('critic') ?? list.find((m) => m.id !== contenderA.id && m.id !== contenderB.id) ?? a3

    return [
      {
        waveLabel: '双轨并行竞选方案生成',
        agents: [
          {
            agent: contenderA,
            taskTitle: `独立构思方案 A（策略驱动）：${snippet}`,
            toolName: pickPrimaryTool(contenderA),
            toolOutput: '方案 A 生成完毕：侧重分层价值主张与高留存关键路径',
            output: `方案 A 主张聚焦高价值客群分层触达与自动化激活引导，预计 30 天转化提升显著。`,
            messageTo: {
              targetId: auditor.id,
              kind: 'handoff',
              summary: '提交竞选方案 A（策略分层路线）等待审计',
              content: '已附上投入产出比测算与风险假设清单。',
            },
            baseTokens: 640,
            baseLatencyMs: 720,
          },
          {
            agent: contenderB,
            taskTitle: `独立构思方案 B（工程提效）：${snippet}`,
            toolName: pickPrimaryTool(contenderB),
            toolOutput: '方案 B 生成完毕：侧重产品内自动化提醒与低成本触达脚本',
            output: `方案 B 主张通过产品内实时埋点触发精准干预流程，开发周期短且边际成本极低。`,
            messageTo: {
              targetId: auditor.id,
              kind: 'handoff',
              summary: '提交竞选方案 B（低成本工程闭环）等待审计',
              content: '已附上自动化触发规则与可量化实验对照组设计。',
            },
            baseTokens: 620,
            baseLatencyMs: 690,
          },
        ],
      },
      {
        waveLabel: '横向质量审计',
        agents: [
          {
            agent: auditor,
            taskTitle: '横向审查方案 A 与方案 B 的可行性与短板',
            toolName: pickPrimaryTool(auditor),
            toolOutput: '双方案交叉审计完成：方案 B 落地周期短 40%，方案 A 上限更高',
            output: `审计结论：方案 B 短期见效与成本控制领先，方案 A 的客群分层指标值得合并吸收。`,
            messageTo: {
              targetId: judge.id,
              kind: 'critique',
              summary: '向 Judge 提交双方案优劣对照审计单',
              content: '标出了两套方案的执行瓶颈、依赖前提与互补融合点。',
            },
            baseTokens: 590,
            baseLatencyMs: 640,
          },
        ],
      },
      {
        waveLabel: 'Judge 择优裁定与融合交付',
        approvalBefore: {
          agentId: judge.id,
          title: '审批胜出方案定稿',
          detail: `已完成方案 A 与方案 B 的竞争评测，批准后由 ${judge.name} 正式公布胜出方案与执行清单。`,
        },
        agents: [
          {
            agent: judge,
            taskTitle: '评选胜出方案并融合关键优点定稿',
            toolName: pickPrimaryTool(judge),
            toolOutput: '胜出评选：方案 B（综合 93 分）领先方案 A（88 分），吸收 A 的分层指标',
            output: `竞赛裁决：方案 B 以更高的 30 天落地确定性与成本效率胜出，并融合方案 A 的客群分层观测指标作为最终交付方案。`,
            messageTo: {
              targetId: contenderB.id,
              kind: 'verdict',
              summary: '公布竞赛结果：方案 B 胜出并进入最终交付',
              content: '确认方案 B 为主干方案，整合方案 A 分层漏斗作为验收基线。',
            },
            baseTokens: 640,
            baseLatencyMs: 680,
          },
        ],
      },
    ]
  }

  if (mode === 'hierarchical') {
    const workers = list.filter((m) => m.id !== coord.id && m.id !== a3.id)
    const worker1 = workers[0] ?? a0
    const worker2 = workers[1] ?? a2

    return [
      {
        waveLabel: 'Coordinator 分层拆解与派发',
        agents: [
          {
            agent: coord,
            taskTitle: `统筹拆解「${snippet}」并下发子任务指令`,
            toolName: pickPrimaryTool(coord),
            toolOutput: '已将目标拆分为并行调研与实施两条战线，分配明确边界',
            output: `指令下发：${worker1.name} 负责前置约束核查，${worker2.name} 负责实施方案构建，完成后交由 ${a3.name} 复核。`,
            messageTo: {
              targetId: worker1.id,
              kind: 'coordination',
              summary: `向 ${worker1.name} 与 ${worker2.name} 派发并行子任务`,
              content: '明确交付时间窗、输出格式与验收红线。',
            },
            baseTokens: 560,
            baseLatencyMs: 580,
          },
        ],
      },
      {
        waveLabel: '下属角色并发执行',
        agents: [
          {
            agent: worker1,
            taskTitle: '执行前置合规/情报核查子任务',
            toolName: pickPrimaryTool(worker1),
            toolOutput: '完成关键合规条款、依赖清单与风险基线整理',
            output: `前置核查完成：确认核心约束边界与关键验收指标，无阻断性缺口。`,
            messageTo: {
              targetId: a3.id,
              kind: 'handoff',
              summary: '提交前置核查成果进入质量复核',
              content: '已按 Coordinator 要求格式化全部证据条目。',
            },
            baseTokens: 590,
            baseLatencyMs: 660,
          },
          {
            agent: worker2,
            taskTitle: '产出核心实施方案与可执行检查清单',
            toolName: pickPrimaryTool(worker2),
            toolOutput: '生成分步实施脚本、校验命令与回滚触发阈值',
            output: `实施成果交付：产出可执行步骤清单、幂等保护机制与一键回退方案。`,
            messageTo: {
              targetId: a3.id,
              kind: 'handoff',
              summary: '提交实施交付包进入 Critic 复核',
              content: '附带核心路径自检日志与边界测试结论。',
            },
            baseTokens: 650,
            baseLatencyMs: 710,
          },
        ],
      },
      {
        waveLabel: 'Critic 复核与 Coordinator 汇总签发',
        approvalBefore: {
          agentId: coord.id,
          title: '审批层级团队最终签发报告',
          detail: `下属分支与质量复核已就绪，批准后由 ${coord.name} 合并签发最终成果。`,
        },
        agents: [
          {
            agent: a3,
            taskTitle: '审查上下游交付物一致性与完备性',
            toolName: pickPrimaryTool(a3),
            toolOutput: '一致性校验 100% 通过，确认回滚路径无遗漏',
            output: `复核通过：双分支产出口径统一，风险缓解条款完整，建议 Leader 签发。`,
            messageTo: {
              targetId: coord.id,
              kind: 'critique',
              summary: '质量复核通过，移交 Coordinator 最终签发',
              content: '所有关键验收项均达标，可直接汇总归档。',
            },
            baseTokens: 570,
            baseLatencyMs: 610,
          },
          {
            agent: coord,
            taskTitle: '汇总全部下属交付物并签发最终方案',
            toolName: pickPrimaryTool(coord),
            toolOutput: '最终签发报告已归档，覆盖 100% 初始目标要求',
            output: `分层交付完成：已整合调研、实施与复核结论，形成可直接落地的「${snippet}」执行签发包。`,
            baseTokens: 560,
            baseLatencyMs: 560,
          },
        ],
      },
    ]
  }

  // Default: collaborative (sequential handoff + critique loop)
  return [
    {
      waveLabel: '情报调研与基准梳理',
      agents: [
        {
          agent: a0,
          taskTitle: `调研「${snippet}」背景现状与关键机会点`,
          toolName: pickPrimaryTool(a0),
          toolOutput: '检索完成：整理 5 项竞品差异、核心用户痛点与可行性指标',
          output: `调研结论：明确「${snippet}」的核心差异化切入点与 3 项关键约束，移交策略规划。`,
          messageTo: {
            targetId: a1.id,
            kind: 'handoff',
            summary: `移交调研事实清单给 ${a1.name}`,
            content: '已汇总市场/技术基准与核心机会，请制定分阶段执行策略。',
          },
          baseTokens: 560,
          baseLatencyMs: 610,
        },
      ],
    },
    {
      waveLabel: '策略蓝图制定',
      agents: [
        {
          agent: a1,
          taskTitle: '制定差异化策略路线与优先级里程碑',
          toolName: pickPrimaryTool(a1),
          toolOutput: '生成三阶段策略路线图与核心 KPI 验收标准',
          output: `策略方案：围绕高杠杆切入点确立阶段目标、资源分配与风险止损线，交由 ${a2.name} 落地。`,
          messageTo: {
            targetId: a2.id,
            kind: 'handoff',
            summary: `移交策略蓝图给 ${a2.name} 执行落地`,
            content: '包含清晰里程碑与可量化交付标准。',
          },
          baseTokens: 640,
          baseLatencyMs: 700,
        },
      ],
    },
    {
      waveLabel: '执行落地与质量审校',
      approvalBefore: {
        agentId: a3.id,
        title: '审批最终协作交付清单',
        detail: `${a2.name} 与 ${a3.name} 即将完成落地交付与最终质量把关，请确认放行。`,
      },
      agents: [
        {
          agent: a2,
          taskTitle: '产出可执行交付方案与落地检查清单',
          toolName: pickPrimaryTool(a2),
          toolOutput: '构建完成：包含执行步骤、责任分工与验收脚本',
          output: `执行交付：已将策略转化为可执行步骤清单、观测指标与应急回滚方案。`,
          messageTo: {
            targetId: a3.id,
            kind: 'handoff',
            summary: `提交执行交付物请 ${a3.name} 审校`,
            content: '已完成落地拆解与自检，请核查潜在漏洞。',
          },
          baseTokens: 620,
          baseLatencyMs: 680,
        },
        {
          agent: a3,
          taskTitle: '端到端质量审查与最终交付签核',
          toolName: pickPrimaryTool(a3),
          toolOutput: '一致性与目标覆盖度核验 95/100，补充 1 条风险监控建议',
          output: `协作终审通过：方案完整覆盖「${snippet}」全部核心诉求，风险缓解措施齐备，可以正式交付。`,
          messageTo: {
            targetId: a1.id,
            kind: 'critique',
            summary: '质量审校通过并附 1 条上线观测建议',
            content: '整体逻辑闭环完整，建议在首周重点监测核心留存与错误率指标。',
          },
          baseTokens: 590,
          baseLatencyMs: 640,
        },
      ],
    },
  ]
}

// ---------------------------------------------------------------------------
// Event-Driven PlaygroundMockEngine
// ---------------------------------------------------------------------------

export class PlaygroundMockEngine {
  private listeners = new Set<(event: AgentExecutionEvent) => void>()
  private timers: Array<ReturnType<typeof setTimeout>> = []
  private paused = false
  private terminated = false
  private awaitingApproval = false
  private runId = ''
  private seq = 0
  private params: ArenaRunParams | null = null
  private waves: ArenaWaveStep[] = []
  private currentWaveIdx = 0
  private totalTokens = 0
  private totalCostUsd = 0
  private agentCalls = 0
  private errorCount = 0
  private messageCount = 0
  private startedWallMs = 0
  private pendingApproval: ArenaApprovalRequest | null = null
  private resumeCallback: (() => void) | null = null

  onEvent(cb: (event: AgentExecutionEvent) => void): () => void {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }

  startArena(params: ArenaRunParams): string {
    this.clearTimers()
    this.paused = false
    this.terminated = false
    this.awaitingApproval = false
    this.pendingApproval = null
    this.resumeCallback = null
    this.seq = 0
    this.currentWaveIdx = 0
    this.totalTokens = 0
    this.totalCostUsd = 0
    this.agentCalls = 0
    this.errorCount = 0
    this.messageCount = 0
    this.startedWallMs = Date.now()

    this.params = deepClone(params)
    this.waves = buildArenaWaves(this.params)
    this.runId = `arena_${Date.now().toString(36)}_${(hashStr(params.goal) & 0xffff).toString(16)}`

    this.emit('execution.started', null, null, {
      goal: this.params.goal,
      team_id: this.params.team.id,
      team_name: this.params.team.name,
      mode: this.params.mode,
      token_budget: this.params.tokenBudget,
      member_ids: this.params.members.map((m) => m.id),
      source: 'mock-browser',
    })

    // Mark downstream agents as waiting initially
    const firstWaveIds = new Set((this.waves[0]?.agents ?? []).map((a) => a.agent.id))
    for (const member of this.params.members) {
      if (!firstWaveIds.has(member.id)) {
        this.emit('agent.waiting', member.id, null, {
          reason: '等待前置阶段 Agent 完成移交',
        })
      }
    }

    this.schedule(180, () => this.executeCurrentWave())
    return this.runId
  }

  pause(): void {
    if (this.terminated || this.paused) return
    this.paused = true
    this.clearTimers()
  }

  resume(): void {
    if (this.terminated || !this.paused) return
    this.paused = false
    if (this.resumeCallback) {
      const fn = this.resumeCallback
      this.resumeCallback = null
      this.schedule(140, fn)
    } else {
      this.schedule(140, () => this.executeCurrentWave())
    }
  }

  terminate(): void {
    if (this.terminated) return
    this.terminated = true
    this.paused = false
    this.awaitingApproval = false
    this.clearTimers()
    this.resumeCallback = null
    this.emit('execution.failed', null, null, {
      reason: '用户主动终止 Arena 协作运行',
      terminated: true,
      duration_ms: Math.max(120, Date.now() - this.startedWallMs),
      total_tokens: this.totalTokens,
      estimated_cost_usd: Number(this.totalCostUsd.toFixed(6)),
      agent_calls: this.agentCalls,
      error_count: this.errorCount,
      message_count: this.messageCount,
    })
  }

  approve(comment = ''): void {
    if (!this.awaitingApproval || !this.pendingApproval || this.terminated) return
    const apr: ArenaApprovalRequest = {
      ...deepClone(this.pendingApproval),
      status: 'approved',
      comment: comment.trim(),
    }
    this.pendingApproval = null
    this.awaitingApproval = false

    this.emit('approval.completed', apr.agent_id, null, {
      approval: apr,
      decision: 'approved',
    })

    this.schedule(180, () => this.runWaveAgents(this.waves[this.currentWaveIdx]!))
  }

  reject(comment = ''): void {
    if (!this.awaitingApproval || !this.pendingApproval || this.terminated) return
    const feedback = comment.trim() || '人工驳回，要求补充风险边界后再定稿'
    const apr: ArenaApprovalRequest = {
      ...deepClone(this.pendingApproval),
      status: 'rejected',
      comment: feedback,
    }
    this.pendingApproval = null
    this.awaitingApproval = false

    this.emit('approval.completed', apr.agent_id, null, {
      approval: apr,
      decision: 'rejected',
    })

    // Append user feedback into the final wave's output so user visibly sees re-evaluation
    const wave = this.waves[this.currentWaveIdx]
    if (wave && wave.agents.length > 0) {
      const target = wave.agents[wave.agents.length - 1]!
      target.output = `${target.output}\n[人工驳回重议补充] 已结合审批意见「${feedback}」补充边界控制与二次核查条款。`
      this.schedule(220, () => this.runWaveAgents(wave))
    }
  }

  reset(): void {
    this.clearTimers()
    this.paused = false
    this.terminated = false
    this.awaitingApproval = false
    this.pendingApproval = null
    this.resumeCallback = null
    this.params = null
    this.waves = []
    this.seq = 0
  }

  dispose(): void {
    this.reset()
    this.listeners.clear()
  }

  // -------------------------------------------------------------------------
  // Wave Execution Choreography
  // -------------------------------------------------------------------------

  private executeCurrentWave(): void {
    if (this.terminated || this.paused || !this.params) return
    if (this.currentWaveIdx >= this.waves.length) {
      this.completeArenaRun()
      return
    }

    const wave = this.waves[this.currentWaveIdx]!
    if (this.params.requireApproval && wave.approvalBefore) {
      const apr: ArenaApprovalRequest = {
        id: `arena_apr_${this.runId}_${this.currentWaveIdx}`,
        agent_id: wave.approvalBefore.agentId,
        title: wave.approvalBefore.title,
        detail: wave.approvalBefore.detail,
        status: 'pending',
      }
      this.pendingApproval = apr
      this.awaitingApproval = true
      this.emit('approval.required', apr.agent_id, null, {
        approval: deepClone(apr),
      })
      return
    }

    this.runWaveAgents(wave)
  }

  private runWaveAgents(wave: ArenaWaveStep): void {
    if (this.terminated || this.paused || !this.params) return

    const params = this.params
    const rng = createSeededRng(hashStr(`${params.goal}:${params.mode}:${this.currentWaveIdx}`))

    // Phase 1: agent.started + agent.thinking for all agents in the wave (true parallel when >= 2)
    for (const item of wave.agents) {
      this.agentCalls += 1
      this.emit('agent.started', item.agent.id, null, {
        task: item.taskTitle,
        wave_label: wave.waveLabel,
        input: `目标：${params.goal}\n阶段：${wave.waveLabel}\n指令：${item.agent.system_instructions}`,
        model_id: item.agent.model_id,
      })
      this.emit('agent.thinking', item.agent.id, null, {
        task: item.taskTitle,
        thought: `正在基于 ${item.agent.model_id}（T=${item.agent.temperature}）分析上下文并准备调用 ${item.toolName}...`,
      })
    }

    // Phase 2: Tool started
    this.schedule(320, () => {
      if (this.terminated || this.paused) return
      for (const item of wave.agents) {
        this.emit('agent.tool.started', item.agent.id, null, {
          tool_id: `tool_${this.seq}_${item.agent.id}`,
          tool_name: item.toolName,
          task: item.taskTitle,
        })
      }

      // Phase 3: Tool completed + inter-agent communication message
      this.schedule(380, () => {
        if (this.terminated || this.paused) return
        let budgetExceeded = false

        for (const item of wave.agents) {
          const pricing = modelPricingPer1M(item.agent.model_id)
          const latencyMs = Math.round(item.baseLatencyMs * pricing.speedFactor * (0.9 + rng() * 0.2))
          const tokens = Math.round(item.baseTokens * (0.92 + rng() * 0.16))
          const cost =
            ((tokens * 0.45) / 1_000_000) * pricing.input +
            ((tokens * 0.55) / 1_000_000) * pricing.output

          this.emit('agent.tool.completed', item.agent.id, null, {
            tool_id: `tool_${this.seq}_${item.agent.id}`,
            tool_name: item.toolName,
            duration_ms: Math.round(latencyMs * 0.55),
            output: item.toolOutput,
            status: 'completed',
          })

          // Check token budget overflow
          if (this.totalTokens + tokens > params.tokenBudget) {
            budgetExceeded = true
            this.errorCount += 1
            this.emit('agent.failed', item.agent.id, null, {
              error: `超出 Arena Token 预算上限（预计 ${this.totalTokens + tokens} > 上限 ${params.tokenBudget}）`,
              tokens,
              latency_ms: latencyMs,
            })
            continue
          }

          this.totalTokens += tokens
          this.totalCostUsd += cost

          if (item.messageTo) {
            this.messageCount += 1
            this.emit('agent.message', item.agent.id, item.messageTo.targetId, {
              kind: item.messageTo.kind,
              summary: item.messageTo.summary,
              content: item.messageTo.content,
            })
          }

          this.emit('agent.completed', item.agent.id, null, {
            task: item.taskTitle,
            output: item.output,
            tokens,
            latency_ms: latencyMs,
            cost_usd: Number(cost.toFixed(6)),
          })
        }

        if (budgetExceeded) {
          this.emit('execution.failed', null, null, {
            reason: `运行因超出 Token 预算（${params.tokenBudget}）而停止，可在顶部调高预算后重试。`,
            duration_ms: Math.max(180, Date.now() - this.startedWallMs),
            total_tokens: this.totalTokens,
            estimated_cost_usd: Number(this.totalCostUsd.toFixed(6)),
            agent_calls: this.agentCalls,
            error_count: this.errorCount,
            message_count: this.messageCount,
          })
          return
        }

        this.currentWaveIdx += 1
        this.schedule(320, () => this.executeCurrentWave())
      })
    })
  }

  private completeArenaRun(): void {
    if (!this.params) return
    const lastWave = this.waves[this.waves.length - 1]
    const finalAgent = lastWave?.agents[lastWave.agents.length - 1]
    const qualityScore =
      this.params.mode === 'debate'
        ? 95
        : this.params.mode === 'competitive'
          ? 93
          : this.params.mode === 'hierarchical'
            ? 92
            : 91

    const outcome =
      finalAgent?.output ||
      `团队「${this.params.team.name}」在 ${this.params.mode} 模式下已完成目标「${this.params.goal}」的协作交付。`

    this.emit('execution.completed', null, null, {
      goal: this.params.goal,
      team_id: this.params.team.id,
      team_name: this.params.team.name,
      mode: this.params.mode,
      duration_ms: Math.max(300, Date.now() - this.startedWallMs),
      total_tokens: this.totalTokens,
      estimated_cost_usd: Number(this.totalCostUsd.toFixed(6)),
      quality_score: qualityScore,
      agent_calls: this.agentCalls,
      error_count: this.errorCount,
      message_count: this.messageCount,
      final_outcome: outcome,
    })
  }

  private schedule(baseMs: number, fn: () => void): void {
    if (this.terminated) return
    this.resumeCallback = fn
    if (this.paused) return
    const speed = Math.max(0.5, Math.min(8, this.params?.speed ?? 2))
    const delay = Math.max(60, Math.round(baseMs / speed))
    const id = setTimeout(() => {
      this.timers = this.timers.filter((t) => t !== id)
      if (!this.paused && !this.terminated) {
        this.resumeCallback = null
        fn()
      }
    }, delay)
    this.timers.push(id)
  }

  private clearTimers(): void {
    for (const id of this.timers) {
      clearTimeout(id)
    }
    this.timers = []
  }

  private emit(
    type: AgentExecutionEventType,
    agentId: string | null,
    targetAgentId: string | null,
    payload: Record<string, unknown>
  ): void {
    this.seq += 1
    const event: AgentExecutionEvent = {
      seq: this.seq,
      run_id: this.runId || 'arena_mock',
      ts: Math.round((Date.now() / 1000) * 1000) / 1000,
      type,
      agent_id: agentId,
      target_agent_id: targetAgentId,
      payload,
    }
    for (const listener of this.listeners) {
      listener(event)
    }
  }
}

// ---------------------------------------------------------------------------
// Deterministic Event-Driven Strategy Comparison Engine
// ---------------------------------------------------------------------------

export interface StrategyBatchParams {
  goal: string
  team: AgentTeam
  members: CustomAgentProfile[]
  strategies: StrategyType[]
  tokenBudget: number
  modelOverride?: string
  temperatureOverride?: number
}

interface StrategyProfileConfig {
  waves: number
  parallelism: number
  callsMultiplier: number
  tokenMultiplier: number
  baseQuality: number
  baseErrorChance: number
  summary: (snippet: string, completedPct: number) => string
}

const STRATEGY_PROFILES: Record<StrategyType, StrategyProfileConfig> = {
  sequential: {
    waves: 4,
    parallelism: 1,
    callsMultiplier: 1.0,
    tokenMultiplier: 0.88,
    baseQuality: 85,
    baseErrorChance: 0.04,
    summary: (s, pct) =>
      pct >= 100
        ? `顺序流水线稳定完成「${s}」，Token 消耗最省但总耗时受串行链路拉长。`
        : `顺序流水线在预算约束下完成 ${pct}%，后半段交付受限。`,
  },
  parallel: {
    waves: 2,
    parallelism: 3,
    callsMultiplier: 1.0,
    tokenMultiplier: 1.02,
    baseQuality: 86,
    baseErrorChance: 0.06,
    summary: (s, pct) =>
      pct >= 100
        ? `并行分治大幅压缩关键路径耗时，最快完成「${s}」交付。`
        : `并行分治提前触达预算边界（完成 ${pct}%），部分汇总分支被截断。`,
  },
  hierarchical: {
    waves: 3,
    parallelism: 2,
    callsMultiplier: 1.25,
    tokenMultiplier: 1.15,
    baseQuality: 91,
    baseErrorChance: 0.03,
    summary: (s, pct) =>
      pct >= 100
        ? `层级指挥在 Leader 拆解与终审保障下高质完成「${s}」，速度与质量均衡。`
        : `层级指挥因协调层开销在 ${pct}% 处触发预算截断。`,
  },
  debate: {
    waves: 4,
    parallelism: 2,
    callsMultiplier: 1.5,
    tokenMultiplier: 1.48,
    baseQuality: 95,
    baseErrorChance: 0.02,
    summary: (s, pct) =>
      pct >= 100
        ? `多方辩论经正反质询与 Judge 裁决产出最高质量结论，但 Token 与耗时开销最高。`
        : `多方辩论因多轮发言开销在 ${pct}% 处触及 Token 上限，建议调高预算。`,
  },
  supervisor: {
    waves: 4,
    parallelism: 1.5,
    callsMultiplier: 1.45,
    tokenMultiplier: 1.32,
    baseQuality: 93,
    baseErrorChance: 0.01,
    summary: (s, pct) =>
      pct >= 100
        ? `监督复核每步动态质检与纠偏，实现最低错误率与高可靠性交付。`
        : `监督复核因高频质检调用在 ${pct}% 处耗尽 Token 预算。`,
  },
  swarm: {
    waves: 3,
    parallelism: 2.2,
    callsMultiplier: 1.2,
    tokenMultiplier: 1.08,
    baseQuality: 89,
    baseErrorChance: 0.05,
    summary: (s, pct) =>
      pct >= 100
        ? `蜂群自主交接兼顾并发响应与灵活路由，在速度与质量间取得高性价比平衡。`
        : `蜂群自主交接在 ${pct}% 处受限于预算上限提前收敛。`,
  },
}

/**
 * Runs each selected strategy deterministically, emitting authentic §7.1 `AgentExecutionEvent`s
 * and deriving every metric strictly from the emitted trace!
 */
export function runStrategyBatch(params: StrategyBatchParams): {
  results: StrategyMetrics[]
  bestStrategy: StrategyType | null
} {
  const snippet = shortGoalSnippet(params.goal)
  const teamMembers = params.members.length > 0 ? params.members : []
  const overrideModel =
    params.modelOverride && params.modelOverride !== 'default'
      ? params.modelOverride
      : null

  const results: StrategyMetrics[] = params.strategies.map((strategy) => {
    const meta = STRATEGY_META_LIST.find((m) => m.id === strategy)
    const profile = STRATEGY_PROFILES[strategy]
    const seed = hashStr(
      `${params.goal}|${params.team.id}|${strategy}|${overrideModel ?? 'team'}|${params.temperatureOverride ?? 'team'}|${params.tokenBudget}`
    )
    const rng = createSeededRng(seed)
    const runId = `strat_${strategy}_${(seed & 0xffff).toString(16)}`
    const events: AgentExecutionEvent[] = []
    let seq = 0
    let simTs = Math.floor(Date.now() / 1000)

    const pushEv = (
      type: AgentExecutionEventType,
      agentId: string | null,
      targetId: string | null,
      payload: Record<string, unknown>
    ) => {
      seq += 1
      simTs += 0.25
      events.push({
        seq,
        run_id: runId,
        ts: Number(simTs.toFixed(3)),
        type,
        agent_id: agentId,
        target_agent_id: targetId,
        payload,
      })
    }

    pushEv('execution.started', null, null, {
      strategy,
      goal: params.goal,
      team_id: params.team.id,
      token_budget: params.tokenBudget,
      model_override: overrideModel ?? 'team-default',
      temperature: params.temperatureOverride,
    })

    const baseCallCount = Math.max(3, Math.round(teamMembers.length * profile.callsMultiplier))
    let totalTokens = 0
    let totalCostUsd = 0
    let criticalPathMs = 0
    let completedCalls = 0
    let failedCalls = 0
    let totalQualityBonus = 0
    const stepsPerWave = Math.max(1, Math.ceil(baseCallCount / profile.waves))

    let callIdx = 0
    for (let wave = 0; wave < profile.waves && callIdx < baseCallCount; wave++) {
      let waveMaxMs = 0
      const waveCalls = Math.min(stepsPerWave, baseCallCount - callIdx)

      for (let w = 0; w < waveCalls; w++) {
        const agent = teamMembers[callIdx % teamMembers.length]!
        const nextAgent = teamMembers[(callIdx + 1) % teamMembers.length]!
        const activeModel = overrideModel ?? agent.model_id
        const activeTemp = params.temperatureOverride ?? agent.temperature
        const pricing = modelPricingPer1M(activeModel)
        totalQualityBonus += pricing.qualityBonus

        const stepTokens = Math.round(
          (580 + rng() * 190) * profile.tokenMultiplier * (1 + (activeTemp - 0.3) * 0.14)
        )
        const stepLatencyMs = Math.round((560 + rng() * 240) * pricing.speedFactor)
        const stepCost =
          ((stepTokens * 0.45) / 1_000_000) * pricing.input +
          ((stepTokens * 0.55) / 1_000_000) * pricing.output

        pushEv('agent.started', agent.id, null, {
          strategy,
          wave: wave + 1,
          model_id: activeModel,
        })
        pushEv('agent.thinking', agent.id, null, {
          model_id: activeModel,
          temperature: activeTemp,
        })
        pushEv('agent.tool.started', agent.id, null, {
          tool_name: pickPrimaryTool(agent),
        })

        // Budget or deterministic error check
        const exceedsBudget = totalTokens + stepTokens > params.tokenBudget
        const tempPenalty = activeTemp > 0.75 ? 0.08 : 0
        const hitsError =
          exceedsBudget || rng() < profile.baseErrorChance + tempPenalty

        if (hitsError) {
          failedCalls += 1
          pushEv('agent.failed', agent.id, null, {
            error: exceedsBudget
              ? `达到 Token 预算上限（${params.tokenBudget}）`
              : `模拟边界异常（温度 ${activeTemp.toFixed(2)}）`,
            latency_ms: stepLatencyMs,
          })
          waveMaxMs = Math.max(waveMaxMs, stepLatencyMs)
          callIdx += 1
          if (exceedsBudget) break
          continue
        }

        totalTokens += stepTokens
        totalCostUsd += stepCost
        completedCalls += 1
        waveMaxMs = Math.max(waveMaxMs, stepLatencyMs)

        pushEv('agent.tool.completed', agent.id, null, {
          tool_name: pickPrimaryTool(agent),
          duration_ms: Math.round(stepLatencyMs * 0.55),
          status: 'completed',
        })

        if (callIdx < baseCallCount - 1) {
          pushEv('agent.message', agent.id, nextAgent.id, {
            kind:
              strategy === 'debate'
                ? 'debate'
                : strategy === 'supervisor'
                  ? 'critique'
                  : 'handoff',
            summary: `${agent.name} → ${nextAgent.name}（${meta?.cnLabel ?? strategy}第 ${wave + 1} 拍）`,
          })
        }

        pushEv('agent.completed', agent.id, null, {
          tokens: stepTokens,
          latency_ms: stepLatencyMs,
          cost_usd: Number(stepCost.toFixed(6)),
        })

        callIdx += 1
      }

      // Parallel waves overlap; sequential waves stack fully
      criticalPathMs +=
        profile.parallelism > 1
          ? Math.round(waveMaxMs * (1 + (waveCalls - 1) * 0.12))
          : waveMaxMs * waveCalls
    }

    const agentCalls = events.filter((e) => e.type === 'agent.started').length
    const completionPct = Math.min(
      100,
      Math.round((completedCalls / Math.max(1, baseCallCount)) * 100)
    )
    const errorRatePct = Number(
      ((failedCalls / Math.max(1, agentCalls)) * 100).toFixed(1)
    )
    const avgQualityBonus = totalQualityBonus / Math.max(1, agentCalls)
    const activeTemp = params.temperatureOverride ?? 0.35
    const tempConsistencyDelta = activeTemp > 0.8 ? -4 : activeTemp < 0.2 ? 1 : 0
    const qualityScore = Math.max(
      40,
      Math.min(
        99,
        Math.round(
          profile.baseQuality +
            avgQualityBonus +
            tempConsistencyDelta -
            (100 - completionPct) * 0.35 -
            failedCalls * 3
        )
      )
    )

    const status = completionPct >= 80 ? 'completed' : 'failed'
    pushEv(
      status === 'completed' ? 'execution.completed' : 'execution.failed',
      null,
      null,
      {
        strategy,
        execution_time_ms: criticalPathMs,
        token_consumption: totalTokens,
        estimated_cost_usd: Number(totalCostUsd.toFixed(6)),
        task_completion_pct: completionPct,
        quality_score: qualityScore,
        agent_calls: agentCalls,
        error_rate_pct: errorRatePct,
      }
    )

    return {
      strategy,
      label: meta ? `${meta.label} · ${meta.cnLabel}` : strategy,
      run_id: runId,
      status,
      execution_time_ms: criticalPathMs,
      token_consumption: totalTokens,
      estimated_cost_usd: Number(totalCostUsd.toFixed(6)),
      task_completion_pct: completionPct,
      quality_score: qualityScore,
      agent_calls: agentCalls,
      error_rate_pct: errorRatePct,
      source: 'mock-browser',
      summary: profile.summary(snippet, completionPct),
      events,
    }
  })

  // Determine recommended Best Strategy (weighted composite: completion + quality + speed + cost efficiency)
  let bestStrategy: StrategyType | null = null
  let bestComposite = -Infinity
  const maxTime = Math.max(1, ...results.map((r) => r.execution_time_ms))
  const maxTokens = Math.max(1, ...results.map((r) => r.token_consumption))

  for (const res of results) {
    const speedNorm = 100 - (res.execution_time_ms / maxTime) * 60
    const costNorm = 100 - (res.token_consumption / maxTokens) * 55
    const composite =
      res.task_completion_pct * 0.35 +
      res.quality_score * 0.4 +
      speedNorm * 0.15 +
      costNorm * 0.1 -
      res.error_rate_pct * 0.4
    if (composite > bestComposite) {
      bestComposite = composite
      bestStrategy = res.strategy
    }
  }

  return { results, bestStrategy }
}
