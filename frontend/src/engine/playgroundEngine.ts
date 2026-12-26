import type {
  AgentExecutionEvent,
  AgentExecutionEventType,
  AgentLiveNodeState,
  AgentMessageRecord,
  AgentTeam,
  ArenaApprovalRequest,
  ArenaChaosEvent,
  ArenaDecisionRecord,
  ArenaForkComparison,
  ArenaResourceBudget,
  ChaosFaultType,
  CustomAgentProfile,
  RaceCausalFactor,
  RaceCrisisEvent,
  RaceLaneId,
  RaceLaneLiveState,
  RaceTradeoffChoice,
  StrategyMetrics,
  StrategyType,
  TeamCollaborationMode,
  TelegraphedCrisis,
  WorkshopSandboxResult,
} from '@/contracts'
import { deepClone } from './clone'
import {
  applyCrisisActionDecision,
  applyRaceTradeoffToMetrics,
  buildDualTelegraphedCrises,
  buildRaceCrisisResolution,
  computeCrisisHitPenalty,
  createInitialResourceBudget,
  createMidRaceCrisis,
  matchDirectInterventionToCrisis,
} from './crisisDirector'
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

export function modelPricingPer1M(modelId: string): {
  input: number
  output: number
  speedFactor: number
  qualityBonus: number
} {
  if (modelId.includes('fast') || modelId.includes('flash') || modelId.includes('groq')) {
    return { input: 0.15, output: 0.6, speedFactor: 0.7, qualityBonus: -3 }
  }
  if (modelId.includes('strong') || modelId.includes('70b')) {
    return { input: 2.5, output: 10.0, speedFactor: 1.28, qualityBonus: 5 }
  }
  return { input: 0.8, output: 2.4, speedFactor: 1.0, qualityBonus: 1 }
}

export function pickPrimaryTool(agent: Pick<CustomAgentProfile, 'skills' | 'custom_tools'>): string {
  if (agent.custom_tools && agent.custom_tools.length > 0) return agent.custom_tools[0]!
  const skill = agent.skills[0]
  switch (skill) {
    case 'web_search':
      return 'web_search'
    case 'browser':
      return 'browser_fetch'
    case 'code_execution':
      return 'python_sandbox'
    case 'file_analysis':
      return 'csv_analyzer'
    default:
      return 'context_synthesizer'
  }
}

function shortGoalSnippet(goal: string): string {
  const cleaned = goal.trim().replace(/[。！？.!?]+$/g, '')
  return cleaned.length <= 26 ? cleaned : `${cleaned.slice(0, 26)}…`
}

function applySkepticismTone(baseText: string, agent: CustomAgentProfile): string {
  const skep = agent.skepticism ?? 50
  if (skep >= 70) {
    return `[强质疑模式 · 质疑度 ${skep}] ${baseText} 重点挑战隐含假设并列出 2 项边界失效风险。`
  }
  if (agent.temperature >= 0.7) {
    return `[高发散探索 · T=${agent.temperature.toFixed(2)}] ${baseText} 同时给出非共识创新替代路线。`
  }
  return baseText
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
  modelOverrides?: Record<string, string>
  initialDirectives?: Array<{ text: string; stance?: string }>
  autoChaosDemo?: boolean
  missionId?: string | null
  crisisPressure?: boolean
}

export interface ArenaCheckpointSnapshot {
  waveIdx: number
  seq: number
  totalTokens: number
  totalCostUsd: number
  simulatedLatencyMs: number
  qualityModifier: number
  agentCalls: number
  errorCount: number
  messageCount: number
  modelOverrides: Record<string, string>
  completedAgentIds: string[]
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
    const debaterB =
      byRole('critic') ?? list.find((m) => m.id !== debaterA.id && m.id !== judge.id) ?? a3
    const evidence =
      byRole('researcher') ?? list.find((m) => m.id !== debaterA.id && m.id !== debaterB.id) ?? a0

    return [
      {
        waveLabel: '证据基线与初始立论',
        agents: [
          {
            agent: evidence,
            taskTitle: `采集「${snippet}」客观基准与正反事实`,
            toolName: pickPrimaryTool(evidence),
            toolOutput: '汇总 4 组行业基准指标、运维复杂度与演进案例数据',
            output: applySkepticismTone(
              `围绕「${snippet}」整理出核心性能指标、团队规模阈值与迁移成本基准，供辩论双方引用。`,
              evidence
            ),
            messageTo: {
              targetId: debaterA.id,
              kind: 'handoff',
              summary: '移交客观基准数据与行业对标清单',
              content: '已完成正反方共用事实底座整理，标注了关键约束与数据置信度。',
            },
            baseTokens: 520,
            baseLatencyMs: 580,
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
            output: applySkepticismTone(
              `正方立论：针对「${snippet}」，推荐分域解耦演进路线以保障高吞吐与独立发布节奏。`,
              debaterA
            ),
            messageTo: {
              targetId: debaterB.id,
              kind: 'debate',
              summary: '提交正方主张：优先扩展性与独立演进能力',
              content: '提出 3 条量化论据，请反方就复杂度与一致性成本展开质询。',
            },
            baseTokens: 640,
            baseLatencyMs: 700,
          },
          {
            agent: debaterB,
            taskTitle: '发起反方质询与隐藏风险揭露',
            toolName: pickPrimaryTool(debaterB),
            toolOutput: '审计出分布式事务开销与初期交付延迟风险 3 项',
            output: applySkepticismTone(
              `反方质询：指出过度拆分将带来分布式排查成本、跨服务延迟与一致性陷阱，建议清晰边界优先。`,
              debaterB
            ),
            messageTo: {
              targetId: debaterA.id,
              kind: 'critique',
              summary:
                (debaterB.skepticism ?? 50) >= 70
                  ? '[强质疑] 反驳正方：初期运维复杂度与一致性成本显著超标'
                  : '质询正方：初期运维复杂度与一致性成本过高',
              content: '列举 3 项反例，要求补充渐进拆分阈值与回滚边界。',
            },
            baseTokens: 630,
            baseLatencyMs: 720,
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
            output: applySkepticismTone(
              `最终裁决：采纳「清晰边界的模块化起步 + 热点域按指标渐进拆分」折中方案，明确 2 条触发拆分的量化红线。`,
              judge
            ),
            messageTo: {
              targetId: debaterA.id,
              kind: 'verdict',
              summary: '发布最终裁决：分阶段模块化演进路线胜出',
              content: '综合正方扩展性诉求与反方复杂度警告，裁定采用双阶段演进方案。',
            },
            baseTokens: 650,
            baseLatencyMs: 680,
          },
        ],
      },
    ]
  }

  if (mode === 'competitive') {
    const contenderA = a1
    const contenderB =
      a2.id !== contenderA.id ? a2 : list.find((m) => m.id !== contenderA.id) ?? a0
    const auditor =
      byRole('critic') ??
      list.find((m) => m.id !== contenderA.id && m.id !== contenderB.id) ??
      a3

    return [
      {
        waveLabel: '双轨并行竞选方案生成',
        agents: [
          {
            agent: contenderA,
            taskTitle: `独立构思方案 A（策略驱动）：${snippet}`,
            toolName: pickPrimaryTool(contenderA),
            toolOutput: '方案 A 生成完毕：侧重分层价值主张与高留存关键路径',
            output: applySkepticismTone(
              `方案 A 主张聚焦高价值客群分层触达与自动化激活引导，预计 30 天转化提升显著。`,
              contenderA
            ),
            messageTo: {
              targetId: auditor.id,
              kind: 'handoff',
              summary: '提交竞选方案 A（策略分层路线）等待审计',
              content: '已附上投入产出比测算与风险假设清单。',
            },
            baseTokens: 610,
            baseLatencyMs: 680,
          },
          {
            agent: contenderB,
            taskTitle: `独立构思方案 B（工程提效）：${snippet}`,
            toolName: pickPrimaryTool(contenderB),
            toolOutput: '方案 B 生成完毕：侧重产品内自动化提醒与低成本触达脚本',
            output: applySkepticismTone(
              `方案 B 主张通过产品内实时埋点触发精准干预流程，开发周期短且边际成本极低。`,
              contenderB
            ),
            messageTo: {
              targetId: auditor.id,
              kind: 'handoff',
              summary: '提交竞选方案 B（低成本工程闭环）等待审计',
              content: '已附上自动化触发规则与可量化实验对照组设计。',
            },
            baseTokens: 590,
            baseLatencyMs: 650,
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
            output: applySkepticismTone(
              `审计结论：方案 B 短期见效与成本控制领先，方案 A 的客群分层指标值得合并吸收。`,
              auditor
            ),
            messageTo: {
              targetId: judge.id,
              kind: 'critique',
              summary: '向 Judge 提交双方案优劣对照审计单',
              content: '标出了两套方案的执行瓶颈、依赖前提与互补融合点。',
            },
            baseTokens: 570,
            baseLatencyMs: 610,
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
            baseTokens: 610,
            baseLatencyMs: 640,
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
            baseTokens: 540,
            baseLatencyMs: 560,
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
            output: applySkepticismTone(
              `前置核查完成：确认核心约束边界与关键验收指标，无阻断性缺口。`,
              worker1
            ),
            messageTo: {
              targetId: a3.id,
              kind: 'handoff',
              summary: '提交前置核查成果进入质量复核',
              content: '已按 Coordinator 要求格式化全部证据条目。',
            },
            baseTokens: 570,
            baseLatencyMs: 630,
          },
          {
            agent: worker2,
            taskTitle: '产出核心实施方案与可执行检查清单',
            toolName: pickPrimaryTool(worker2),
            toolOutput: '生成分步实施脚本、校验命令与回滚触发阈值',
            output: applySkepticismTone(
              `实施成果交付：产出可执行步骤清单、幂等保护机制与一键回退方案。`,
              worker2
            ),
            messageTo: {
              targetId: a3.id,
              kind: 'handoff',
              summary: '提交实施交付包进入 Critic 复核',
              content: '附带核心路径自检日志与边界测试结论。',
            },
            baseTokens: 610,
            baseLatencyMs: 670,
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
            output: applySkepticismTone(
              `复核通过：双分支产出口径统一，风险缓解条款完整，建议 Leader 签发。`,
              a3
            ),
            messageTo: {
              targetId: coord.id,
              kind: 'critique',
              summary: '质量复核通过，移交 Coordinator 最终签发',
              content: '所有关键验收项均达标，可直接汇总归档。',
            },
            baseTokens: 550,
            baseLatencyMs: 590,
          },
          {
            agent: coord,
            taskTitle: '汇总全部下属交付物并签发最终方案',
            toolName: pickPrimaryTool(coord),
            toolOutput: '最终签发报告已归档，覆盖 100% 初始目标要求',
            output: `分层交付完成：已整合调研、实施与复核结论，形成可直接落地的「${snippet}」执行签发包。`,
            baseTokens: 540,
            baseLatencyMs: 540,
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
          output: applySkepticismTone(
            `调研结论：明确「${snippet}」的核心差异化切入点与 3 项关键约束，移交策略规划。`,
            a0
          ),
          messageTo: {
            targetId: a1.id,
            kind: 'handoff',
            summary: `移交调研事实清单给 ${a1.name}`,
            content: '已汇总市场/技术基准与核心机会，请制定分阶段执行策略。',
          },
          baseTokens: 540,
          baseLatencyMs: 580,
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
          output: applySkepticismTone(
            `策略方案：围绕高杠杆切入点确立阶段目标、资源分配与风险止损线，交由 ${a2.name} 落地。`,
            a1
          ),
          messageTo: {
            targetId: a2.id,
            kind: 'handoff',
            summary: `移交策略蓝图给 ${a2.name} 执行落地`,
            content: '包含清晰里程碑与可量化交付标准。',
          },
          baseTokens: 610,
          baseLatencyMs: 660,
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
          output: applySkepticismTone(
            `执行交付：已将策略转化为可执行步骤清单、观测指标与应急回滚方案。`,
            a2
          ),
          messageTo: {
            targetId: a3.id,
            kind: 'handoff',
            summary: `提交执行交付物请 ${a3.name} 审校`,
            content: '已完成落地拆解与自检，请核查潜在漏洞。',
          },
          baseTokens: 590,
          baseLatencyMs: 650,
        },
        {
          agent: a3,
          taskTitle: '端到端质量审查与最终交付签核',
          toolName: pickPrimaryTool(a3),
          toolOutput: '一致性与目标覆盖度核验 95/100，补充 1 条风险监控建议',
          output: applySkepticismTone(
            `协作终审通过：方案完整覆盖「${snippet}」全部核心诉求，风险缓解措施齐备，可以正式交付。`,
            a3
          ),
          messageTo: {
            targetId: a1.id,
            kind: 'critique',
            summary: '质量审校通过并附 1 条上线观测建议',
            content: '整体逻辑闭环完整，建议在首周重点监测核心留存与错误率指标。',
          },
          baseTokens: 570,
          baseLatencyMs: 610,
        },
      ],
    },
  ]
}

// ---------------------------------------------------------------------------
// Event-Driven PlaygroundMockEngine (with Chaos, Hot-Swap, Directives & Demo)
// ---------------------------------------------------------------------------

export class PlaygroundMockEngine {
  private listeners = new Set<(event: AgentExecutionEvent) => void>()
  private chaosListeners = new Set<(chaos: ArenaChaosEvent) => void>()
  private crisisListeners = new Set<
    (payload: {
      crises: TelegraphedCrisis[]
      awaiting: boolean
      budget: ArenaResourceBudget
    }) => void
  >()
  private decisionListeners = new Set<(record: ArenaDecisionRecord) => void>()
  private rollbackListeners = new Set<(snapshot: ArenaCheckpointSnapshot) => void>()
  private timers: Array<ReturnType<typeof setTimeout>> = []
  private paused = false
  private terminated = false
  private awaitingApproval = false
  private awaitingCrisis = false
  private runId = ''
  private seq = 0
  private params: ArenaRunParams | null = null
  private waves: ArenaWaveStep[] = []
  private currentWaveIdx = 0

  private totalTokens = 0
  private totalCostUsd = 0
  private simulatedLatencyMs = 0
  private qualityModifier = 0
  private agentCalls = 0
  private errorCount = 0
  private messageCount = 0
  private activeBudget = 6000
  private modelOverrides: Record<string, string> = {}
  private pendingDirectives: Array<{ text: string; stance?: string }> = []
  private queuedChaos: Array<{ agentId: string; faultType: ChaosFaultType }> = []
  private chaosCount = 0
  private telegraphedCrises: TelegraphedCrisis[] = []
  private crisisTriggeredWaves = new Set<number>()
  private resourceBudget: ArenaResourceBudget = createInitialResourceBudget()
  private checkpointSnapshot: ArenaCheckpointSnapshot | null = null
  private completedAgentIds = new Set<string>()

  private pendingApproval: ArenaApprovalRequest | null = null
  private resumeCallback: (() => void) | null = null

  onEvent(cb: (event: AgentExecutionEvent) => void): () => void {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }

  onChaos(cb: (chaos: ArenaChaosEvent) => void): () => void {
    this.chaosListeners.add(cb)
    return () => {
      this.chaosListeners.delete(cb)
    }
  }

  onCrisisChange(
    cb: (payload: {
      crises: TelegraphedCrisis[]
      awaiting: boolean
      budget: ArenaResourceBudget
    }) => void
  ): () => void {
    this.crisisListeners.add(cb)
    return () => {
      this.crisisListeners.delete(cb)
    }
  }

  onDecision(cb: (record: ArenaDecisionRecord) => void): () => void {
    this.decisionListeners.add(cb)
    return () => {
      this.decisionListeners.delete(cb)
    }
  }

  onRollback(cb: (snapshot: ArenaCheckpointSnapshot) => void): () => void {
    this.rollbackListeners.add(cb)
    return () => {
      this.rollbackListeners.delete(cb)
    }
  }

  startArena(params: ArenaRunParams): string {
    this.clearTimers()
    this.paused = false
    this.terminated = false
    this.awaitingApproval = false
    this.awaitingCrisis = false
    this.pendingApproval = null
    this.resumeCallback = null
    this.seq = 0
    this.currentWaveIdx = 0
    this.totalTokens = 0
    this.totalCostUsd = 0
    this.simulatedLatencyMs = 0
    this.qualityModifier = 0
    this.agentCalls = 0
    this.errorCount = 0
    this.messageCount = 0
    this.chaosCount = 0
    this.queuedChaos = []
    this.telegraphedCrises = []
    this.crisisTriggeredWaves.clear()
    this.checkpointSnapshot = null
    this.completedAgentIds.clear()

    this.params = deepClone(params)
    this.resourceBudget = createInitialResourceBudget({
      missionId: this.params.missionId,
      mode: this.params.mode,
      autoChaosDemo: this.params.autoChaosDemo,
      tokenBudget: this.params.tokenBudget,
    })
    this.emitCrisisState()
    this.activeBudget = this.params.tokenBudget
    this.modelOverrides = { ...(params.modelOverrides ?? {}) }
    this.pendingDirectives = deepClone(params.initialDirectives ?? [])
    this.waves = buildArenaWaves(this.params)
    this.runId = `arena_${Date.now().toString(36)}_${(hashStr(params.goal) & 0xffff).toString(16)}`

    // If launched via 1-click 30s Live Chaos Demo, pre-queue a deterministic dramatic crash + steering!
    if (params.autoChaosDemo && this.waves.length >= 2) {
      const targetWaveAgent =
        this.waves[Math.min(2, this.waves.length - 1)]?.agents[0]?.agent ??
        this.params.members[0]
      if (targetWaveAgent) {
        this.queuedChaos.push({
          agentId: targetWaveAgent.id,
          faultType: 'crash_timeout',
        })
      }
      this.pendingDirectives.push({
        text: '在故障恢复后优先保证核心指标可验证且严格控制成本',
        stance: '混沌韧性优先',
      })
    }

    this.emit('execution.started', null, null, {
      goal: this.params.goal,
      team_id: this.params.team.id,
      team_name: this.params.team.name,
      mode: this.params.mode,
      token_budget: this.activeBudget,
      member_ids: this.params.members.map((m) => m.id),
      source: 'mock-browser',
      chaos_demo: Boolean(params.autoChaosDemo),
    })

    const firstWaveIds = new Set((this.waves[0]?.agents ?? []).map((a) => a.agent.id))
    for (const member of this.params.members) {
      if (!firstWaveIds.has(member.id)) {
        this.emit('agent.waiting', member.id, null, {
          reason: '等待前置阶段 Agent 完成移交',
        })
      }
    }

    this.schedule(160, () => this.executeCurrentWave())
    return this.runId
  }

  injectChaos(agentId: string, faultType: ChaosFaultType): void {
    if (!this.params || this.terminated) return

    if (faultType === 'budget_cut') {
      const prev = this.activeBudget
      this.activeBudget = Math.max(1200, Math.round(this.activeBudget * 0.55))
      this.chaosCount += 1
      this.qualityModifier -= 3
      const detail = `突发预算削减：上限由 ${prev} 降至 ${this.activeBudget} tokens（-45%），后续节点将压缩输出长度。`
      const recoveryNote = '已启用精简上下文模式，在缩减后的预算内继续推进。'
      this.emitChaos({
        id: `chaos_${this.runId}_${this.chaosCount}`,
        seq: this.seq + 1,
        ts: Math.round((Date.now() / 1000) * 1000) / 1000,
        agent_id: agentId,
        fault_type: 'budget_cut',
        detail,
        recovered: true,
        recovery_note: recoveryNote,
      })
      this.emit('agent.message', agentId, this.params.team.leader_id || agentId, {
        kind: 'coordination',
        summary: `[混沌注入] 预算削减 -45% -> ${this.activeBudget} tok`,
        content: detail,
        chaos_fault: 'budget_cut',
      })
      return
    }

    // Queue for immediate trigger on the next active/scheduled agent step
    this.queuedChaos.push({ agentId, faultType })
  }

  hotSwapModel(agentId: string, modelId: string): void {
    this.modelOverrides[agentId] = modelId
    if (!this.params || this.terminated) return
    if (this.awaitingCrisis) {
      const matched = matchDirectInterventionToCrisis(this.telegraphedCrises, 'hotswap', {
        agentId,
        modelId,
      })
      if (matched) {
        const res = this.resolveCrisisAction(matched.crisisId, matched.actionId)
        if (res.ok) return
      }
    }
    const agent = this.params.members.find((m) => m.id === agentId)
    const targetId = this.params.team.leader_id || agentId
    this.emit('agent.message', agentId, targetId, {
      kind: 'coordination',
      summary: `[热切换模型] ${agent?.name ?? agentId} 已切换至 ${modelId}`,
      content: `运行中动态模型热切换生效：后续推理与成本计算立即按 ${modelId} 参数执行。`,
      model_override: modelId,
    })
  }

  injectDirective(text: string, stance?: string): void {
    const trimmed = text.trim()
    if (!trimmed) return
    this.pendingDirectives.push({ text: trimmed, stance })
    if (!this.params || this.terminated) return
    if (this.awaitingCrisis) {
      const matched = matchDirectInterventionToCrisis(this.telegraphedCrises, 'directive', {})
      if (matched) {
        const res = this.resolveCrisisAction(matched.crisisId, matched.actionId)
        if (res.ok) return
      }
    }
    const leaderId = this.params.team.leader_id || this.params.members[0]?.id || null
    const targetId =
      this.params.members.find((m) => m.id !== leaderId)?.id ?? leaderId
    if (leaderId && targetId) {
      this.emit('agent.message', leaderId, targetId, {
        kind: 'coordination',
        summary: stance ? `[人工引导 · ${stance}] ${trimmed}` : `[人工引导] ${trimmed}`,
        content: `已将用户实时转向指令写入共享上下文，下一拍 Agent 将立即采纳执行。`,
      })
    }
  }

  resolveCrisisAction(crisisId: string, actionId: string): { ok: boolean; error?: string } {
    if (!this.params || this.terminated) {
      return { ok: false, error: '当前没有活动运行会话。' }
    }
    const idx = this.telegraphedCrises.findIndex((c) => c.id === crisisId)
    if (idx < 0) return { ok: false, error: '未找到对应预警危机。' }

    const res = applyCrisisActionDecision({
      crisis: this.telegraphedCrises[idx]!,
      actionId,
      budget: this.resourceBudget,
      seq: this.seq + 1,
    })
    if (!res.ok) return { ok: false, error: res.error }

    this.resourceBudget = res.updatedBudget
    this.telegraphedCrises[idx] = res.updatedCrisis

    const fx = res.sideEffects
    if (fx.modelOverride) {
      this.modelOverrides[fx.modelOverride.agentId] = fx.modelOverride.modelId
    }
    if (fx.directive) {
      this.pendingDirectives.push(fx.directive)
    }
    if (fx.saveCheckpoint) {
      this.saveCheckpoint(false)
    }
    this.qualityModifier += fx.qualityDelta
    this.simulatedLatencyMs = Math.max(0, this.simulatedLatencyMs + fx.latencyDeltaMs)
    this.totalCostUsd = Math.max(0, Number((this.totalCostUsd + fx.costDeltaUsd).toFixed(6)))

    const leaderId = this.params.team.leader_id || res.updatedCrisis.agent_id
    this.messageCount += 1
    this.emit('agent.message', res.updatedCrisis.agent_id, leaderId, {
      kind: 'coordination',
      summary: `[危机裁决] ${res.updatedCrisis.chosen_action_label ?? res.updatedCrisis.title}`,
      content: res.updatedCrisis.resolution_note ?? '',
      crisis_id: res.updatedCrisis.id,
      status: res.updatedCrisis.status,
    })

    if (res.decision) {
      this.emitDecision(res.decision)
    }
    this.emitCrisisState()

    const allHandled = this.telegraphedCrises.every((c) => c.status !== 'telegraphed')
    if (this.awaitingCrisis && allHandled) {
      this.schedule(240, () => this.continuePastCrises())
    }
    return { ok: true }
  }

  continuePastCrises(): void {
    if (!this.awaitingCrisis || this.terminated || !this.params) return
    this.clearTimers()
    this.awaitingCrisis = false
    this.emitCrisisState()
    this.executeCurrentWave()
  }

  saveCheckpoint(recordDecision = true): boolean {
    if (!this.params) return false
    const snap: ArenaCheckpointSnapshot = {
      waveIdx: this.currentWaveIdx,
      seq: this.seq,
      totalTokens: this.totalTokens,
      totalCostUsd: Number(this.totalCostUsd.toFixed(6)),
      simulatedLatencyMs: this.simulatedLatencyMs,
      qualityModifier: this.qualityModifier,
      agentCalls: this.agentCalls,
      errorCount: this.errorCount,
      messageCount: this.messageCount,
      modelOverrides: { ...this.modelOverrides },
      completedAgentIds: [...this.completedAgentIds],
    }
    this.checkpointSnapshot = snap
    this.resourceBudget = {
      ...this.resourceBudget,
      checkpoint_saved_wave: snap.waveIdx,
      checkpoint_saved_seq: snap.seq,
    }
    const leaderId = this.params.team.leader_id || this.params.members[0]?.id || 'coordinator'
    this.emit('agent.message', leaderId, leaderId, {
      kind: 'coordination',
      summary: `[检查点存档] 已固化第 ${snap.waveIdx + 1} 波前状态（帧 #${snap.seq}）`,
      content: `已保存上游 ${snap.completedAgentIds.length} 个已完成节点与累计指标，故障后可一键回滚免返工。`,
    })
    if (recordDecision) {
      this.emitDecision({
        id: `dec_ckpt_${this.seq}`,
        seq: this.seq,
        ts: Math.round((Date.now() / 1000) * 1000) / 1000,
        agent_id: leaderId,
        action_kind: 'save_checkpoint',
        label: `保存检查点（Wave ${snap.waveIdx + 1} / #${snap.seq}）`,
        concept_tag: 'Checkpoint 断点保护',
        outcome_text: '已固化上游已完成成果，后续故障可一键回滚免重跑上游。',
        quality_delta: 0,
        latency_delta_ms: 0,
        cost_delta_usd: 0,
      })
    }
    this.emitCrisisState()
    return true
  }

  rollbackToCheckpoint(): boolean {
    if (!this.params || !this.checkpointSnapshot) return false
    const snap = deepClone(this.checkpointSnapshot)
    this.clearTimers()
    this.terminated = false
    this.awaitingApproval = false
    this.awaitingCrisis = false
    this.pendingApproval = null
    this.paused = true
    this.resumeCallback = null

    this.currentWaveIdx = snap.waveIdx
    this.totalTokens = snap.totalTokens
    this.totalCostUsd = snap.totalCostUsd
    this.simulatedLatencyMs = snap.simulatedLatencyMs
    this.qualityModifier = snap.qualityModifier
    this.agentCalls = snap.agentCalls
    this.errorCount = snap.errorCount
    this.messageCount = snap.messageCount
    this.modelOverrides = { ...snap.modelOverrides }
    this.completedAgentIds = new Set(snap.completedAgentIds)
    this.resourceBudget = {
      ...this.resourceBudget,
      rollback_count: this.resourceBudget.rollback_count + 1,
    }

    const leaderId = this.params.team.leader_id || this.params.members[0]?.id || 'coordinator'
    this.emit('agent.message', leaderId, leaderId, {
      kind: 'coordination',
      summary: `[检查点回滚] 已回到 Wave ${snap.waveIdx + 1}（帧 #${snap.seq}），上游免返工`,
      content: `已恢复上游 ${snap.completedAgentIds.length} 个已完成节点并暂停，请调整模型或指令后点击继续。`,
    })
    this.emitRollback(snap)
    this.emitDecision({
      id: `dec_rb_${this.seq}`,
      seq: this.seq,
      ts: Math.round((Date.now() / 1000) * 1000) / 1000,
      agent_id: leaderId,
      action_kind: 'rollback_wave',
      label: `回滚至检查点（Wave ${snap.waveIdx + 1}）`,
      concept_tag: '检查点回滚免返工',
      outcome_text: `跳过已完成的 ${snap.completedAgentIds.length} 个上游节点，保留累计成果并等待调优续跑。`,
      quality_delta: 0,
      latency_delta_ms: -420,
      cost_delta_usd: -0.001,
    })
    this.emitCrisisState()
    return true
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
    this.awaitingCrisis = false
    this.clearTimers()
    this.resumeCallback = null
    this.emitCrisisState()
    this.emit('execution.failed', null, null, {
      reason: '用户主动终止 Arena 协作运行',
      terminated: true,
      duration_ms: Math.max(120, this.simulatedLatencyMs),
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
    this.emitDecision({
      id: `dec_apr_${this.seq}`,
      seq: this.seq,
      ts: Math.round((Date.now() / 1000) * 1000) / 1000,
      agent_id: apr.agent_id,
      action_kind: 'approval_approve',
      label: '快速批准放行',
      concept_tag: '审批门控 · 速度优先',
      outcome_text: '免除二次复核延迟，直接进入终审交付阶段。',
      quality_delta: 0,
      latency_delta_ms: 0,
      cost_delta_usd: 0,
      sacrificed_note: '跳过二次边界复核，放弃 +6 分质检增益',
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

    this.qualityModifier += 6
    this.simulatedLatencyMs += 460
    this.totalCostUsd = Number((this.totalCostUsd + 0.0008).toFixed(6))

    this.emit('approval.completed', apr.agent_id, null, {
      approval: apr,
      decision: 'rejected',
      quality_delta: 6,
      latency_delta_ms: 460,
      cost_delta_usd: 0.0008,
    })
    this.emitDecision({
      id: `dec_rej_${this.seq}`,
      seq: this.seq,
      ts: Math.round((Date.now() / 1000) * 1000) / 1000,
      agent_id: apr.agent_id,
      action_kind: 'approval_reject',
      label: '驳回重议 · 深度复核',
      concept_tag: '人工审批闭环',
      outcome_text: `补充风险边界条款，质量 +6 分（代价 +460ms / +$0.0008）。`,
      quality_delta: 6,
      latency_delta_ms: 460,
      cost_delta_usd: 0.0008,
      sacrificed_note: '投入 +460ms 复核耗时与 $0.0008 成本',
    })

    const wave = this.waves[this.currentWaveIdx]
    if (wave && wave.agents.length > 0) {
      const target = wave.agents[wave.agents.length - 1]!
      target.output = `${target.output}\n[人工驳回重议补充] 已结合审批意见「${feedback}」补充边界控制与二次核查条款。`
      this.schedule(200, () => this.runWaveAgents(wave))
    }
  }

  reset(): void {
    this.clearTimers()
    this.paused = false
    this.terminated = false
    this.awaitingApproval = false
    this.awaitingCrisis = false
    this.pendingApproval = null
    this.resumeCallback = null
    this.params = null
    this.waves = []
    this.queuedChaos = []
    this.pendingDirectives = []
    this.telegraphedCrises = []
    this.crisisTriggeredWaves.clear()
    this.checkpointSnapshot = null
    this.completedAgentIds.clear()
    this.resourceBudget = createInitialResourceBudget()
    this.seq = 0
    this.emitCrisisState()
  }

  dispose(): void {
    this.reset()
    this.listeners.clear()
    this.chaosListeners.clear()
    this.crisisListeners.clear()
    this.decisionListeners.clear()
    this.rollbackListeners.clear()
  }

  // -------------------------------------------------------------------------
  // Wave Execution Choreography
  // -------------------------------------------------------------------------

  private getEffectiveModel(agent: CustomAgentProfile): string {
    return this.modelOverrides[agent.id] || agent.model_id
  }

  private executeCurrentWave(): void {
    if (this.terminated || this.paused || this.awaitingCrisis || !this.params) return
    if (this.currentWaveIdx >= this.waves.length) {
      this.completeArenaRun()
      return
    }

    const wave = this.waves[this.currentWaveIdx]!

    // Telegraph dual-front crisis right before Wave 1 so players face real scarce-resource tradeoffs
    const shouldTelegraph =
      this.params.crisisPressure !== false &&
      this.currentWaveIdx === 1 &&
      !this.crisisTriggeredWaves.has(1) &&
      this.waves.length >= 2

    if (shouldTelegraph) {
      this.crisisTriggeredWaves.add(1)
      const nextWave = this.waves[this.currentWaveIdx + 1]
      this.telegraphedCrises = buildDualTelegraphedCrises({
        runId: this.runId,
        waveIndex: this.currentWaveIdx,
        waveAgents: wave.agents.map((a) => a.agent),
        nextWaveAgents: (nextWave?.agents ?? []).map((a) => a.agent),
        allMembers: this.params.members,
        mode: this.params.mode,
        missionId: this.params.missionId,
        autoChaosDemo: this.params.autoChaosDemo,
        modelOverrides: this.modelOverrides,
      })
      if (this.telegraphedCrises.length > 0) {
        this.awaitingCrisis = true
        this.clearTimers()
        const leaderId = this.params.team.leader_id || this.params.members[0]?.id || null
        for (const cr of this.telegraphedCrises) {
          this.messageCount += 1
          this.emit('agent.message', cr.agent_id, leaderId ?? cr.agent_id, {
            kind: 'critique',
            summary: `[危机预警] ${cr.title}`,
            content: cr.headline,
            crisis_id: cr.id,
          })
        }
        this.emitCrisisState()
        return
      }
    }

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
    const directive = this.pendingDirectives.shift() ?? null

    // Phase 1: agent.started + agent.thinking
    for (const item of wave.agents) {
      const activeModel = this.getEffectiveModel(item.agent)
      this.agentCalls += 1
      this.emit('agent.started', item.agent.id, null, {
        task: item.taskTitle,
        wave_label: wave.waveLabel,
        input: `目标：${params.goal}\n阶段：${wave.waveLabel}${directive ? `\n人工实时指令：${directive.text}` : ''}\n指令：${item.agent.system_instructions}`,
        model_id: activeModel,
      })
      this.emit('agent.thinking', item.agent.id, null, {
        task: item.taskTitle,
        thought: `基于 ${activeModel}（T=${item.agent.temperature} / 质疑度 ${item.agent.skepticism ?? 50}）分析上下文并准备调用 ${item.toolName}...`,
      })
    }

    // Phase 2: Tool started
    this.schedule(300, () => {
      if (this.terminated || this.paused) return
      for (const item of wave.agents) {
        this.emit('agent.tool.started', item.agent.id, null, {
          tool_id: `tool_${this.seq}_${item.agent.id}`,
          tool_name: item.toolName,
          task: item.taskTitle,
        })
      }

      // Phase 3: Chaos check + Tool completed + Inter-agent messages + agent.completed
      this.schedule(360, () => {
        if (this.terminated || this.paused) return
        let budgetExceeded = false
        let waveMaxLatency = 0

        for (const item of wave.agents) {
          let activeModel = this.getEffectiveModel(item.agent)
          let pricing = modelPricingPer1M(activeModel)
          const skillFactor = 1 + Math.max(0, item.agent.skills.length - 1) * 0.04
          const tempFactor = 1 + (item.agent.temperature - 0.3) * 0.12

          let latencyMs = Math.round(
            item.baseLatencyMs * pricing.speedFactor * (0.9 + rng() * 0.18)
          )
          let tokens = Math.round(item.baseTokens * skillFactor * tempFactor * (0.94 + rng() * 0.12))
          // If budget was cut, compress token footprint
          if (this.activeBudget < params.tokenBudget) {
            tokens = Math.round(tokens * 0.78)
          }

          let outputText = item.output
          if (directive) {
            outputText = `${outputText}\n[已响应人工指令${directive.stance ? ` · ${directive.stance}` : ''}] ${directive.text}`
            this.qualityModifier += 2
          }

          // Apply real impact of any unmitigated / sacrificed telegraphed crisis targeting this agent
          const hittingCrisis = this.telegraphedCrises.find(
            (c) =>
              c.agent_id === item.agent.id &&
              (c.status === 'telegraphed' || c.status === 'sacrificed')
          )
          if (hittingCrisis) {
            const penalty = computeCrisisHitPenalty(hittingCrisis)
            hittingCrisis.status = 'hit'
            hittingCrisis.resolution_note = penalty.summary
            this.qualityModifier += penalty.qualityDelta
            latencyMs = Math.max(120, latencyMs + penalty.latencyDeltaMs)
            this.totalCostUsd = Number((this.totalCostUsd + penalty.costDeltaUsd).toFixed(6))
            this.chaosCount += 1
            if (penalty.triggersCrashEvent) {
              this.errorCount += 1
              this.emit('agent.failed', item.agent.id, null, {
                error: penalty.summary,
                chaos_fault: 'crash_timeout',
                latency_ms: penalty.latencyDeltaMs,
              })
            }
            this.emitChaos({
              id: `chaos_crisis_${this.runId}_${this.chaosCount}`,
              seq: this.seq + 1,
              ts: Math.round((Date.now() / 1000) * 1000) / 1000,
              agent_id: item.agent.id,
              fault_type: penalty.chaosFault,
              detail: penalty.summary,
              recovered: !penalty.triggersCrashEvent,
              recovery_note: '未拦截的预警危机已在本波真实生效。',
            })
            outputText = `[危机命中 · ${hittingCrisis.title}] ${outputText}`
            this.emitCrisisState()
          }

          // Check if a queued chaos fault targets this agent (or first agent in wave)
          const matchingChaosIdx = this.queuedChaos.findIndex(
            (c) => c.agentId === item.agent.id || c.agentId === '*'
          )
          const fallbackChaosIdx =
            matchingChaosIdx >= 0
              ? matchingChaosIdx
              : this.queuedChaos.length > 0 && item === wave.agents[0]
                ? 0
                : -1

          if (fallbackChaosIdx >= 0) {
            const fault = this.queuedChaos.splice(fallbackChaosIdx, 1)[0]!
            this.chaosCount += 1

            if (fault.faultType === 'crash_timeout') {
              this.errorCount += 1
              const failDetail = `注入混沌故障：${item.agent.name} 调用 ${item.toolName} 发生崩溃/超时`
              this.emit('agent.failed', item.agent.id, null, {
                error: failDetail,
                chaos_fault: 'crash_timeout',
                latency_ms: 360,
              })

              // Apply trait-coupled failure_handling recovery
              const handling = item.agent.failure_handling
              let recoveryNote = ''
              let recoveryLatency = 420
              if (handling === 'fallback') {
                activeModel = 'mock-fast'
                pricing = modelPricingPer1M(activeModel)
                recoveryLatency = 280
                recoveryNote = `触发 fallback 策略：自动降级切换至 mock-fast 并在 +${recoveryLatency}ms 后完成自愈。`
                this.qualityModifier -= 2
              } else if (handling === 'escalate') {
                recoveryLatency = 520
                recoveryNote = `触发 escalate 策略：上报 Leader 接管并重派，+${recoveryLatency}ms 后完成恢复。`
                this.qualityModifier += 1
              } else {
                recoveryLatency = 410
                recoveryNote = `触发 retry 策略：保留上游上下文并指数退避重试，+${recoveryLatency}ms 后恢复成功。`
              }
              latencyMs += recoveryLatency
              this.agentCalls += 1

              this.emitChaos({
                id: `chaos_${this.runId}_${this.chaosCount}`,
                seq: this.seq,
                ts: Math.round((Date.now() / 1000) * 1000) / 1000,
                agent_id: item.agent.id,
                fault_type: 'crash_timeout',
                detail: failDetail,
                recovered: true,
                recovery_note: recoveryNote,
              })

              this.emit('agent.started', item.agent.id, null, {
                task: `[故障恢复重试] ${item.taskTitle}`,
                model_id: activeModel,
              })
              outputText = `[崩溃自愈 · ${handling}] ${outputText}`
            } else if (fault.faultType === 'hallucinate') {
              const hasSkepticShield = params.members.some(
                (m) =>
                  m.role === 'critic' ||
                  m.role === 'judge' ||
                  (m.skepticism ?? 50) >= 65
              )
              const detail = `注入幻觉/矛盾：${item.agent.name} 输出未经核验的虚构指标（增长 340%）。`
              const recoveryNote = hasSkepticShield
                ? '团队强质疑防线（Critic / 高质疑度角色）实时拦截矛盾并纠正口径（质量回补 +10）。'
                : '团队缺少高质疑度审校角色，幻觉直接拉低交付质量（-14 分）。'

              this.qualityModifier += hasSkepticShield ? -4 : -14
              this.emitChaos({
                id: `chaos_${this.runId}_${this.chaosCount}`,
                seq: this.seq + 1,
                ts: Math.round((Date.now() / 1000) * 1000) / 1000,
                agent_id: item.agent.id,
                fault_type: 'hallucinate',
                detail,
                recovered: hasSkepticShield,
                recovery_note: recoveryNote,
              })

              const shieldAgent =
                params.members.find(
                  (m) => m.id !== item.agent.id && (m.role === 'critic' || m.role === 'judge' || (m.skepticism ?? 50) >= 65)
                ) ?? item.agent

              this.messageCount += 1
              this.emit('agent.message', shieldAgent.id, item.agent.id, {
                kind: 'critique',
                summary: hasSkepticShield
                  ? `[幻觉拦截] ${shieldAgent.name} 纠正了 ${item.agent.name} 的矛盾指标`
                  : `[幻觉告警] ${item.agent.name} 产出了未经核验的异常数据`,
                content: recoveryNote,
                chaos_fault: 'hallucinate',
              })
              outputText = hasSkepticShield
                ? `[幻觉已纠正] ${outputText}`
                : `[含未核验风险] ${outputText}`
            } else if (fault.faultType === 'rate_limit') {
              const detail = `注入 429 限流抖动：${item.agent.name} 触发 API 速率限制，进入退避等待（+650ms）。`
              const recoveryNote = '退避窗口结束后重试成功，未丢失任务状态。'
              latencyMs += 650
              this.emit('agent.waiting', item.agent.id, null, {
                reason: 'HTTP 429 速率限制退避等待 (+650ms)',
              })
              this.emitChaos({
                id: `chaos_${this.runId}_${this.chaosCount}`,
                seq: this.seq,
                ts: Math.round((Date.now() / 1000) * 1000) / 1000,
                agent_id: item.agent.id,
                fault_type: 'rate_limit',
                detail,
                recovered: true,
                recovery_note: recoveryNote,
              })
              outputText = `[429 退避恢复] ${outputText}`
            }
          }

          const cost =
            ((tokens * 0.45) / 1_000_000) * pricing.input +
            ((tokens * 0.55) / 1_000_000) * pricing.output

          this.emit('agent.tool.completed', item.agent.id, null, {
            tool_id: `tool_${this.seq}_${item.agent.id}`,
            tool_name: item.toolName,
            duration_ms: Math.round(latencyMs * 0.52),
            output: item.toolOutput,
            status: 'completed',
          })

          if (this.totalTokens + tokens > this.activeBudget) {
            budgetExceeded = true
            this.errorCount += 1
            this.emit('agent.failed', item.agent.id, null, {
              error: `超出 Arena Token 预算上限（预计 ${this.totalTokens + tokens} > 上限 ${this.activeBudget}）`,
              tokens,
              latency_ms: latencyMs,
            })
            continue
          }

          this.totalTokens += tokens
          this.totalCostUsd += cost
          waveMaxLatency = Math.max(waveMaxLatency, latencyMs)
          this.qualityModifier += Math.round(pricing.qualityBonus * 0.4)

          if (item.messageTo) {
            this.messageCount += 1
            this.emit('agent.message', item.agent.id, item.messageTo.targetId, {
              kind: item.messageTo.kind,
              summary: directive
                ? `${item.messageTo.summary}（已融合人工指令）`
                : item.messageTo.summary,
              content: item.messageTo.content,
            })
          }

          this.completedAgentIds.add(item.agent.id)
          this.emit('agent.completed', item.agent.id, null, {
            task: item.taskTitle,
            output: outputText,
            tokens,
            latency_ms: latencyMs,
            cost_usd: Number(cost.toFixed(6)),
            model_id: activeModel,
          })
        }

        this.simulatedLatencyMs += waveMaxLatency

        if (budgetExceeded) {
          this.emit('execution.failed', null, null, {
            reason: `运行因超出 Token 预算（${this.activeBudget}）而停止，可在顶部调高预算或热切换轻量模型后重试。`,
            duration_ms: Math.max(200, this.simulatedLatencyMs),
            total_tokens: this.totalTokens,
            estimated_cost_usd: Number(this.totalCostUsd.toFixed(6)),
            agent_calls: this.agentCalls,
            error_count: this.errorCount,
            message_count: this.messageCount,
          })
          return
        }

        this.currentWaveIdx += 1
        this.schedule(300, () => this.executeCurrentWave())
      })
    })
  }

  private completeArenaRun(): void {
    if (!this.params) return
    const lastWave = this.waves[this.waves.length - 1]
    const finalAgent = lastWave?.agents[lastWave.agents.length - 1]
    const baseQuality =
      this.params.mode === 'debate'
        ? 93
        : this.params.mode === 'competitive'
          ? 91
          : this.params.mode === 'hierarchical'
            ? 90
            : 89

    const qualityScore = Math.max(
      55,
      Math.min(99, baseQuality + this.qualityModifier)
    )

    const outcome =
      finalAgent?.output ||
      `团队「${this.params.team.name}」在 ${this.params.mode} 模式下已完成目标「${this.params.goal}」的协作交付。`

    this.emit('execution.completed', null, null, {
      goal: this.params.goal,
      team_id: this.params.team.id,
      team_name: this.params.team.name,
      mode: this.params.mode,
      duration_ms: Math.max(400, this.simulatedLatencyMs),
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
    const delay = Math.max(55, Math.round(baseMs / speed))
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

  private emitChaos(chaos: ArenaChaosEvent): void {
    for (const listener of this.chaosListeners) {
      listener(chaos)
    }
  }

  private emitCrisisState(): void {
    const payload = {
      crises: deepClone(this.telegraphedCrises),
      awaiting: this.awaitingCrisis,
      budget: deepClone(this.resourceBudget),
    }
    for (const listener of this.crisisListeners) {
      listener(payload)
    }
  }

  private emitDecision(record: ArenaDecisionRecord): void {
    const cloned = deepClone(record)
    for (const listener of this.decisionListeners) {
      listener(cloned)
    }
  }

  private emitRollback(snapshot: ArenaCheckpointSnapshot): void {
    const cloned = deepClone(snapshot)
    for (const listener of this.rollbackListeners) {
      listener(cloned)
    }
  }
}

// ---------------------------------------------------------------------------
// Deterministic Fork & Replay Engine
// ---------------------------------------------------------------------------

export interface ForkReplayInput {
  forkFromSeq: number
  goal: string
  team: AgentTeam
  members: CustomAgentProfile[]
  mode: TeamCollaborationMode
  tokenBudget: number
  baseline: {
    runId: string
    tokens: number
    durationMs: number
    costUsd: number
    quality: number
    faults: number
    outcome: string
  }
  options?: {
    modelOverride?: string
    directive?: string
    faultType?: ChaosFaultType | null
  }
}

export function runDeterministicForkReplay(input: ForkReplayInput): {
  comparison: ArenaForkComparison
  forkEvents: AgentExecutionEvent[]
  forkMessages: AgentMessageRecord[]
  forkNodeStates: Record<string, AgentLiveNodeState>
  forkOutcome: string
} {
  const opt = input.options ?? {}
  const forkRunId = `fork_${Date.now().toString(36)}`
  const waves = buildArenaWaves({
    goal: input.goal,
    team: input.team,
    members: input.members,
    mode: input.mode,
    speed: 4,
    requireApproval: false,
    tokenBudget: input.tokenBudget,
  })

  const rng = createSeededRng(
    hashStr(
      `${input.goal}|${input.forkFromSeq}|${opt.modelOverride ?? 'none'}|${opt.directive ?? ''}|${opt.faultType ?? ''}`
    )
  )

  const forkEvents: AgentExecutionEvent[] = []
  const forkMessages: AgentMessageRecord[] = []
  const forkNodeStates: Record<string, AgentLiveNodeState> = {}
  let seq = 0
  let simTs = Math.floor(Date.now() / 1000)

  const pushEv = (
    type: AgentExecutionEventType,
    agentId: string | null,
    targetId: string | null,
    payload: Record<string, unknown>
  ) => {
    seq += 1
    simTs += 0.2
    forkEvents.push({
      seq,
      run_id: forkRunId,
      ts: Number(simTs.toFixed(3)),
      type,
      agent_id: agentId,
      target_agent_id: targetId,
      payload,
    })
  }

  for (const m of input.members) {
    forkNodeStates[m.id] = {
      agent_id: m.id,
      status: 'idle',
      current_task: '分叉重演待命',
      input: '',
      output: '',
      tool_calls: [],
      tokens: 0,
      latency_ms: 0,
      upstream_ids: [],
      downstream_ids: [],
    }
  }

  pushEv('execution.started', null, null, {
    goal: input.goal,
    fork_from_seq: input.forkFromSeq,
    model_override: opt.modelOverride ?? 'default',
    directive: opt.directive ?? '',
    fault_type: opt.faultType ?? null,
  })

  let totalTokens = 0
  let totalCostUsd = 0
  let totalDurationMs = 0
  let faultCount = 0
  let qualityDelta = 0

  waves.forEach((wave, waveIdx) => {
    let waveMaxMs = 0
    for (const item of wave.agents) {
      const activeModel =
        opt.modelOverride && opt.modelOverride !== 'default'
          ? opt.modelOverride
          : item.agent.model_id
      const pricing = modelPricingPer1M(activeModel)
      const isCostDirective = Boolean(opt.directive && /(成本|精简|预算|fast|省)/i.test(opt.directive))
      const tokenFactor = isCostDirective ? 0.8 : 1.0
      const tokens = Math.round(item.baseTokens * tokenFactor * (0.94 + rng() * 0.12))
      let latencyMs = Math.round(item.baseLatencyMs * pricing.speedFactor * (0.92 + rng() * 0.15))

      pushEv('agent.started', item.agent.id, null, {
        task: item.taskTitle,
        model_id: activeModel,
      })
      pushEv('agent.tool.started', item.agent.id, null, {
        tool_name: item.toolName,
      })

      if (opt.faultType && waveIdx === 1 && item === wave.agents[0]) {
        faultCount += 1
        latencyMs += opt.faultType === 'rate_limit' ? 620 : 410
        qualityDelta -= opt.faultType === 'hallucinate' ? 5 : 2
        pushEv('agent.failed', item.agent.id, null, {
          error: `分叉重演注入故障：${opt.faultType}`,
        })
      }

      const cost =
        ((tokens * 0.45) / 1_000_000) * pricing.input +
        ((tokens * 0.55) / 1_000_000) * pricing.output
      totalTokens += tokens
      totalCostUsd += cost
      waveMaxMs = Math.max(waveMaxMs, latencyMs)
      qualityDelta += Math.round(pricing.qualityBonus * 0.55)

      pushEv('agent.tool.completed', item.agent.id, null, {
        tool_name: item.toolName,
        duration_ms: Math.round(latencyMs * 0.5),
        output: item.toolOutput,
      })

      const outText = opt.directive
        ? `[分叉重演 · 采纳指令「${opt.directive}」] ${item.output}`
        : `[分叉重演 · ${activeModel}] ${item.output}`

      if (item.messageTo) {
        pushEv('agent.message', item.agent.id, item.messageTo.targetId, {
          kind: item.messageTo.kind,
          summary: `[分叉] ${item.messageTo.summary}`,
          content: item.messageTo.content,
        })
        forkMessages.push({
          id: `fmsg_${forkRunId}_${seq}`,
          seq,
          ts: Number(simTs.toFixed(3)),
          from_agent_id: item.agent.id,
          to_agent_id: item.messageTo.targetId,
          kind: item.messageTo.kind,
          summary: `[分叉] ${item.messageTo.summary}`,
          content: item.messageTo.content,
        })
      }

      pushEv('agent.completed', item.agent.id, null, {
        tokens,
        latency_ms: latencyMs,
        cost_usd: Number(cost.toFixed(6)),
        output: outText,
      })

      const st = forkNodeStates[item.agent.id]!
      st.status = 'completed'
      st.current_task = item.taskTitle
      st.output = outText
      st.tokens += tokens
      st.latency_ms += latencyMs
      st.tool_calls.push({
        id: `ft_${seq}`,
        name: item.toolName,
        status: 'completed',
        duration_ms: Math.round(latencyMs * 0.5),
        output: item.toolOutput,
      })
    }
    totalDurationMs += waveMaxMs
  })

  if (opt.directive) qualityDelta += 3
  const baseQual =
    input.mode === 'debate' ? 93 : input.mode === 'competitive' ? 91 : 89
  const forkQuality = Math.max(58, Math.min(99, baseQual + qualityDelta))
  const forkOutcome =
    waves[waves.length - 1]?.agents[0]?.output ??
    `分叉重演完成（基于 Event #${input.forkFromSeq}）。`

  pushEv('execution.completed', null, null, {
    duration_ms: totalDurationMs,
    total_tokens: totalTokens,
    estimated_cost_usd: Number(totalCostUsd.toFixed(6)),
    quality_score: forkQuality,
    final_outcome: forkOutcome,
  })

  const dTokens = totalTokens - input.baseline.tokens
  const dMs = totalDurationMs - input.baseline.durationMs
  const dQual = forkQuality - input.baseline.quality
  const parts: string[] = []
  parts.push(`耗时 ${dMs <= 0 ? `${dMs}ms` : `+${dMs}ms`}`)
  parts.push(`Token ${dTokens <= 0 ? dTokens : `+${dTokens}`}`)
  parts.push(`质量 ${dQual >= 0 ? `+${dQual}` : dQual} 分`)

  const labelParts: string[] = []
  if (opt.modelOverride && opt.modelOverride !== 'default') {
    labelParts.push(`模型=${opt.modelOverride}`)
  }
  if (opt.directive) labelParts.push(`指令「${opt.directive.slice(0, 12)}」`)
  if (opt.faultType) labelParts.push(`故障=${opt.faultType}`)

  const comparison: ArenaForkComparison = {
    fork_from_seq: input.forkFromSeq,
    fork_label: labelParts.length > 0 ? labelParts.join(' · ') : '同配置重演对比',
    baseline_run_id: input.baseline.runId,
    fork_run_id: forkRunId,
    baseline_tokens: input.baseline.tokens,
    fork_tokens: totalTokens,
    baseline_duration_ms: input.baseline.durationMs,
    fork_duration_ms: totalDurationMs,
    baseline_cost_usd: Number(input.baseline.costUsd.toFixed(6)),
    fork_cost_usd: Number(totalCostUsd.toFixed(6)),
    baseline_quality: input.baseline.quality,
    fork_quality: forkQuality,
    baseline_faults: input.baseline.faults,
    fork_faults: faultCount,
    baseline_outcome: input.baseline.outcome,
    fork_outcome: forkOutcome,
    delta_summary: `自 Event #${input.forkFromSeq} 分叉后：${parts.join(' · ')}。`,
  }

  return { comparison, forkEvents, forkMessages, forkNodeStates, forkOutcome }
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
    baseQuality: 87,
    baseErrorChance: 0.04,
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
    baseQuality: 90,
    baseErrorChance: 0.03,
    summary: (s, pct) =>
      pct >= 100
        ? `蜂群自主交接兼顾并发响应与灵活路由，在速度与质量间取得高性价比平衡。`
        : `蜂群自主交接在 ${pct}% 处受限于预算上限提前收敛。`,
  },
}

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
        const stepLatencyMs = Math.round((540 + rng() * 220) * pricing.speedFactor)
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

// ---------------------------------------------------------------------------
// Concurrent Head-to-Head Live Strategy Race (Lane A vs Lane B)
// ---------------------------------------------------------------------------

export interface StrategyRaceRunnerInput {
  goal: string
  tokenBudget: number
  modelOverride?: string
  temperatureOverride?: number
  laneA: { strategy: StrategyType; team: AgentTeam; members: CustomAgentProfile[] }
  laneB: { strategy: StrategyType; team: AgentTeam; members: CustomAgentProfile[] }
  midRaceTradeoff?: { laneA: RaceTradeoffChoice; laneB: RaceTradeoffChoice }
  getMidRaceTradeoff?: () => { laneA: RaceTradeoffChoice; laneB: RaceTradeoffChoice }
  onRaceCrisis?: (crisis: RaceCrisisEvent) => void
  onLaneUpdate: (lane: RaceLaneId, patch: Partial<RaceLaneLiveState>) => void
}

export async function runConcurrentStrategyRace(input: StrategyRaceRunnerInput): Promise<{
  winner: RaceLaneId | 'tie'
  winnerHeadline: string
  causalDiff: RaceCausalFactor[]
  resolvedCrisis: RaceCrisisEvent
}> {
  const batchA = runStrategyBatch({
    goal: input.goal,
    team: input.laneA.team,
    members: input.laneA.members,
    strategies: [input.laneA.strategy],
    tokenBudget: input.tokenBudget,
    modelOverride: input.modelOverride,
    temperatureOverride: input.temperatureOverride,
  })
  const batchB = runStrategyBatch({
    goal: input.goal,
    team: input.laneB.team,
    members: input.laneB.members,
    strategies: [input.laneB.strategy],
    tokenBudget: input.tokenBudget,
    modelOverride: input.modelOverride,
    temperatureOverride: input.temperatureOverride,
  })

  const rawMetricA = batchA.results[0]!
  const rawMetricB = batchB.results[0]!
  const initialTradeoff = input.getMidRaceTradeoff?.() ??
    input.midRaceTradeoff ?? { laneA: 'none' as RaceTradeoffChoice, laneB: 'none' as RaceTradeoffChoice }

  let midCrisis = createMidRaceCrisis(initialTradeoff.laneA, initialTradeoff.laneB)
  let midCrisisTriggered = false
  let finalMetricA = applyRaceTradeoffToMetrics(rawMetricA, initialTradeoff.laneA)
  let finalMetricB = applyRaceTradeoffToMetrics(rawMetricB, initialTradeoff.laneB)

  const resolveMidCrisisIfNeeded = () => {
    if (midCrisisTriggered) return
    midCrisisTriggered = true
    const live = input.getMidRaceTradeoff?.() ?? initialTradeoff
    midCrisis = createMidRaceCrisis(live.laneA, live.laneB)
    input.onRaceCrisis?.(deepClone(midCrisis))
    finalMetricA = applyRaceTradeoffToMetrics(rawMetricA, live.laneA)
    finalMetricB = applyRaceTradeoffToMetrics(rawMetricB, live.laneB)
  }

  const replayLane = async (
    lane: RaceLaneId,
    rawMetric: StrategyMetrics,
    members: CustomAgentProfile[]
  ) => {
    const events = rawMetric.events
    const totalSteps = Math.max(1, events.length)
    const getMetric = () => (lane === 'A' ? finalMetricA : finalMetricB)
    const totalVisualMs = Math.max(900, Math.min(2400, Math.round(getMetric().execution_time_ms * 0.65)))
    const stepDelay = Math.max(35, Math.round(totalVisualMs / totalSteps))

    const streamed: AgentExecutionEvent[] = []
    let accTokens = 0
    let accCost = 0
    let accTime = 0
    let accCalls = 0
    let accErrors = 0

    input.onLaneUpdate(lane, {
      status: 'running',
      progress_pct: 4,
      current_step_label: '初始化赛道',
      active_agent_name: members[0]?.name ?? 'Agent',
      execution_time_ms: 0,
      token_consumption: 0,
      estimated_cost_usd: 0,
      quality_score: 0,
      agent_calls: 0,
      error_count: 0,
      events: [],
      summary: '',
    })

    for (let i = 0; i < events.length; i++) {
      await new Promise((resolve) => setTimeout(resolve, stepDelay))
      const ev = events[i]!
      streamed.push(ev)
      const p = (ev.payload ?? {}) as Record<string, unknown>
      const agName =
        members.find((m) => m.id === ev.agent_id)?.name ??
        (ev.agent_id || 'Orchestrator')

      const pct = Math.min(98, Math.round(((i + 1) / totalSteps) * 100))
      if (pct >= 50) {
        resolveMidCrisisIfNeeded()
      }
      const metric = getMetric()

      if (ev.type === 'agent.started') accCalls += 1
      if (ev.type === 'agent.failed') accErrors += 1
      if (ev.type === 'agent.completed') {
        accTokens += typeof p.tokens === 'number' ? p.tokens : 0
        accCost += typeof p.cost_usd === 'number' ? p.cost_usd : 0
        accTime = Math.min(
          metric.execution_time_ms,
          accTime + Math.round((typeof p.latency_ms === 'number' ? p.latency_ms : 300) * 0.7)
        )
      }

      const stepLabel =
        ev.type === 'agent.tool.started'
          ? `调用 ${String(p.tool_name ?? 'tool')}`
          : ev.type === 'agent.message'
            ? 'Agent 移交通信'
            : ev.type === 'agent.completed'
              ? '节点完成'
              : ev.type === 'agent.failed'
                ? '异常触发'
                : '推理推进'

      input.onLaneUpdate(lane, {
        progress_pct: pct,
        active_agent_name: agName,
        current_step_label: stepLabel,
        execution_time_ms: accTime,
        token_consumption: accTokens,
        estimated_cost_usd: Number(accCost.toFixed(6)),
        quality_score: Math.round((metric.quality_score * pct) / 100),
        agent_calls: accCalls,
        error_count: accErrors,
        events: [...streamed],
      })
    }

    const finalM = getMetric()
    input.onLaneUpdate(lane, {
      status: finalM.status === 'completed' ? 'completed' : 'failed',
      progress_pct: 100,
      current_step_label: finalM.status === 'completed' ? '冲线完成' : '受限结束',
      execution_time_ms: finalM.execution_time_ms,
      token_consumption: finalM.token_consumption,
      estimated_cost_usd: finalM.estimated_cost_usd,
      quality_score: finalM.quality_score,
      agent_calls: finalM.agent_calls,
      error_count: accErrors,
      events: [...streamed],
      summary: finalM.summary,
    })
  }

  // True concurrent head-to-head execution!
  await Promise.all([
    replayLane('A', rawMetricA, input.laneA.members),
    replayLane('B', rawMetricB, input.laneB.members),
  ])
  resolveMidCrisisIfNeeded()

  const liveFinalChoices = input.getMidRaceTradeoff?.() ?? initialTradeoff
  const { resolvedCrisis, causalFactor } = buildRaceCrisisResolution(
    midCrisis,
    liveFinalChoices.laneA,
    liveFinalChoices.laneB
  )
  input.onRaceCrisis?.(deepClone(resolvedCrisis))

  const metricA = finalMetricA
  const metricB = finalMetricB

  const maxTime = Math.max(1, metricA.execution_time_ms, metricB.execution_time_ms)
  const maxTok = Math.max(1, metricA.token_consumption, metricB.token_consumption)
  const scoreLane = (m: StrategyMetrics) =>
    m.task_completion_pct * 0.32 +
    m.quality_score * 0.38 +
    (100 - (m.execution_time_ms / maxTime) * 60) * 0.2 +
    (100 - (m.token_consumption / maxTok) * 55) * 0.1 -
    m.error_rate_pct * 0.4

  const scoreA = scoreLane(metricA)
  const scoreB = scoreLane(metricB)
  const winner: RaceLaneId | 'tie' =
    Math.abs(scoreA - scoreB) < 0.8 ? 'tie' : scoreA > scoreB ? 'A' : 'B'

  const winM = winner === 'B' ? metricB : metricA
  const loseM = winner === 'B' ? metricA : metricB
  const timeDeltaMs = loseM.execution_time_ms - winM.execution_time_ms
  const qualDelta = winM.quality_score - loseM.quality_score
  const tokDelta = loseM.token_consumption - winM.token_consumption

  const winnerHeadline =
    winner === 'tie'
      ? `赛道 A（${metricA.label}）与赛道 B（${metricB.label}）综合表现难分伯仲。`
      : `赛道 ${winner}（${winM.label}）胜出：${timeDeltaMs > 0 ? `快 ${timeDeltaMs}ms` : `质量领先 ${qualDelta >= 0 ? `+${qualDelta}` : qualDelta} 分`}，综合得分 ${Math.max(scoreA, scoreB).toFixed(1)} vs ${Math.min(scoreA, scoreB).toFixed(1)}。`

  const causalDiff: RaceCausalFactor[] = [
    causalFactor,
    {
      factor: '关键路径耗时与并行度',
      winner_value: `${winM.execution_time_ms} ms`,
      loser_value: `${loseM.execution_time_ms} ms`,
      impact:
        timeDeltaMs > 0
          ? `胜出方并行波次压缩延迟 ${timeDeltaMs}ms（快 ${Math.round((timeDeltaMs / Math.max(1, loseM.execution_time_ms)) * 100)}%）`
          : `胜出方多投入 ${Math.abs(timeDeltaMs)}ms 换取更高推理深度`,
    },
    {
      factor: '综合质量与审校深度',
      winner_value: `${winM.quality_score} / 100`,
      loser_value: `${loseM.quality_score} / 100`,
      impact:
        qualDelta >= 0
          ? `胜出方质量高出 +${qualDelta} 分，验证与结论一致性更稳健`
          : `胜出方以更低成本/耗时弥补 ${Math.abs(qualDelta)} 分质量差`,
    },
    {
      factor: 'Token 消耗与估算成本',
      winner_value: `${winM.token_consumption.toLocaleString()} tok ($${winM.estimated_cost_usd.toFixed(4)})`,
      loser_value: `${loseM.token_consumption.toLocaleString()} tok ($${loseM.estimated_cost_usd.toFixed(4)})`,
      impact:
        tokDelta >= 0
          ? `胜出方节省 ${tokDelta.toLocaleString()} tokens，单位预算产出更高`
          : `胜出方多消耗 ${Math.abs(tokDelta).toLocaleString()} tokens 用于额外协作/审校轮次`,
    },
    {
      factor: '调度调用数与错误率',
      winner_value: `${winM.agent_calls} 次 · 错误 ${winM.error_rate_pct}%`,
      loser_value: `${loseM.agent_calls} 次 · 错误 ${loseM.error_rate_pct}%`,
      impact:
        winM.error_rate_pct <= loseM.error_rate_pct
          ? '胜出方执行稳定性更优，无额外失败重试损耗'
          : '双方均保持在可控异常率范围内完成交付',
    },
  ]

  return { winner, winnerHeadline, causalDiff, resolvedCrisis }
}

// ---------------------------------------------------------------------------
// Workshop 1-Click Single-Agent Sandbox Test
// ---------------------------------------------------------------------------

export async function runWorkshopSandbox(
  draft: Omit<CustomAgentProfile, 'id' | 'created_at' | 'is_official'>,
  injectChaos = false
): Promise<WorkshopSandboxResult> {
  const runId = `sbx_${Date.now().toString(36)}`
  const toolName = pickPrimaryTool(draft)
  const pricing = modelPricingPer1M(draft.model_id)
  const skep = draft.skepticism ?? 50
  const events: AgentExecutionEvent[] = []
  let seq = 0
  const nowSec = () => Math.round((Date.now() / 1000) * 1000) / 1000

  const emit = (type: AgentExecutionEventType, payload: Record<string, unknown>) => {
    seq += 1
    events.push({
      seq,
      run_id: runId,
      ts: nowSec(),
      type,
      agent_id: draft.handle || draft.name,
      target_agent_id: null,
      payload,
    })
  }

  emit('execution.started', { mode: 'workshop-sandbox', chaos: injectChaos })
  emit('agent.started', { model_id: draft.model_id, skepticism: skep })
  emit('agent.thinking', { temperature: draft.temperature, style: draft.response_style })
  emit('agent.tool.started', { tool_name: toolName })

  await new Promise((resolve) => setTimeout(resolve, 260))

  let chaosSurvived = true
  let resilienceNote = '常规沙盒测试通过，工具调用与输出口径稳定。'
  let latencyMs = Math.round(420 * pricing.speedFactor)

  if (injectChaos) {
    emit('agent.failed', {
      error: `沙盒注入故障：${toolName} 发生模拟崩溃/超时`,
      chaos_fault: 'crash_timeout',
    })
    await new Promise((resolve) => setTimeout(resolve, 240))

    if (draft.failure_handling === 'retry') {
      latencyMs += 360
      chaosSurvived = true
      resilienceNote = '容错策略 retry 生效：自动重试后成功恢复，保持原模型输出质量。'
      emit('agent.started', { retry: true, model_id: draft.model_id })
    } else if (draft.failure_handling === 'fallback') {
      latencyMs += 240
      chaosSurvived = true
      resilienceNote = '容错策略 fallback 生效：平滑降级至轻量模型兜底并存活完成。'
      emit('agent.started', { fallback: true, model_id: 'mock-fast' })
    } else {
      latencyMs += 480
      chaosSurvived = skep >= 50 || draft.skills.length >= 2
      resilienceNote = chaosSurvived
        ? '容错策略 escalate 生效：向 Leader 上报异常并在协助下恢复存活。'
        : '容错策略 escalate 未配置备用技能，建议切换为 retry 或 fallback 以提升自愈率。'
    }
  }

  emit('agent.tool.completed', {
    tool_name: toolName,
    duration_ms: Math.round(latencyMs * 0.5),
    status: 'completed',
  })

  const tokens = Math.round(
    (460 + draft.skills.length * 45) * (1 + (draft.temperature - 0.3) * 0.15)
  )
  const costUsd = Number(
    (
      ((tokens * 0.45) / 1_000_000) * pricing.input +
      ((tokens * 0.55) / 1_000_000) * pricing.output
    ).toFixed(6)
  )

  const tonePrefix =
    skep >= 75
      ? `[强质疑 · ${draft.response_style}] 慢着——当前方案存在两项未经验证的成本与边界假设：`
      : skep >= 45
        ? `[平衡审慎 · ${draft.response_style}] 基于 ${toolName} 返回结果，建议优先验证以下关键假设：`
        : `[高效推进 · ${draft.response_style}] 已通过 ${toolName} 快速产出可执行交付路径：`

  const sampleMessage = `${tonePrefix} 围绕「${draft.description || draft.role}」完成结构化推演（模型 ${draft.model_id} · T=${draft.temperature.toFixed(2)}），${injectChaos ? '并在崩溃压测中完成容错验证。' : '输出符合团队协作规范。'}`

  emit('agent.completed', {
    tokens,
    latency_ms: latencyMs,
    cost_usd: costUsd,
    output: sampleMessage,
  })
  emit('execution.completed', { chaos_survived: chaosSurvived })

  return {
    running: false,
    events,
    sample_message: sampleMessage,
    tool_used: toolName,
    tokens,
    latency_ms: latencyMs,
    estimated_cost_usd: costUsd,
    chaos_survived: chaosSurvived,
    resilience_note: resilienceNote,
  }
}
