import type {
  ArenaDecisionRecord,
  ArenaResourceBudget,
  ChaosFaultType,
  CrisisActionOption,
  CrisisType,
  CustomAgentProfile,
  ForkTradeoffPreset,
  MissionBestRecord,
  MissionParetoSnapshot,
  ParetoProfile,
  RaceCausalFactor,
  RaceCrisisEvent,
  RaceTradeoffChoice,
  StrategyMetrics,
  TeamCollaborationMode,
  TelegraphedCrisis,
  WorkshopStressReport,
} from '@/contracts'
import { deepClone } from './clone'

// ---------------------------------------------------------------------------
// 1. Scarce Resource Budget Initialization
// ---------------------------------------------------------------------------

export function createInitialResourceBudget(params?: {
  missionId?: string | null
  mode?: TeamCollaborationMode
  autoChaosDemo?: boolean
  tokenBudget?: number
}): ArenaResourceBudget {
  const missionId = params?.missionId ?? null
  const mode = params?.mode ?? 'collaborative'
  const isChaos = missionId === 'ch-self-check-team' || Boolean(params?.autoChaosDemo)

  let slaLimitMs = 4600
  let costLimitUsd = 0.0135

  if (missionId === 'ch-market-3agents') {
    slaLimitMs = 4500
    costLimitUsd = 0.012
  } else if (missionId === 'ch-debate-2agents' || mode === 'debate') {
    slaLimitMs = 4400
    costLimitUsd = 0.015
  } else if (missionId === 'ch-token-budget') {
    slaLimitMs = 4600
    costLimitUsd = 0.008
  } else if (isChaos) {
    slaLimitMs = 4800
    costLimitUsd = 0.013
  } else if (params?.tokenBudget && params.tokenBudget <= 4000) {
    costLimitUsd = 0.009
  }

  return {
    critic_slots_total: 1,
    critic_slots_used: 0,
    critic_assigned_agent_id: null,
    interventions_total: 2,
    interventions_remaining: 2,
    sla_limit_ms: slaLimitMs,
    cost_limit_usd: costLimitUsd,
    checkpoint_saved_wave: null,
    checkpoint_saved_seq: null,
    rollback_count: 0,
  }
}

// ---------------------------------------------------------------------------
// 2. Telegraphed Dual-Front Crisis Generator
// ---------------------------------------------------------------------------

export interface DualCrisisBuildInput {
  runId: string
  waveIndex: number
  waveAgents: CustomAgentProfile[]
  nextWaveAgents: CustomAgentProfile[]
  allMembers: CustomAgentProfile[]
  mode: TeamCollaborationMode
  missionId?: string | null
  autoChaosDemo?: boolean
  modelOverrides: Record<string, string>
}

export function buildDualTelegraphedCrises(
  input: DualCrisisBuildInput
): TelegraphedCrisis[] {
  const { waveIndex, waveAgents, nextWaveAgents, allMembers, mode, missionId, autoChaosDemo } =
    input
  if (allMembers.length === 0) return []

  // Pick Crisis A target: prefer highest temperature / creative agent in current wave
  const primaryPool = waveAgents.length > 0 ? waveAgents : allMembers
  const agentA = [...primaryPool].sort((a, b) => b.temperature - a.temperature)[0]!

  // Pick Crisis B target: MUST be a distinct agent so two different nodes alert on canvas
  const distinctInWave = waveAgents.find((a) => a.id !== agentA.id)
  const distinctInNext = nextWaveAgents.find((a) => a.id !== agentA.id)
  const distinctAny = allMembers.find((a) => a.id !== agentA.id)
  const agentB = distinctInWave ?? distinctInNext ?? distinctAny ?? agentA

  const crisisAId = `crisis_${input.runId}_w${waveIndex}_a`
  const crisisBId = `crisis_${input.runId}_w${waveIndex}_b`

  const isDebateDeadlock = mode === 'debate' && (agentA.skepticism ?? 50) >= 60
  const crisisAType: CrisisType = isDebateDeadlock
    ? 'stance_deadlock'
    : 'hallucination_spike'

  const crisisA: TelegraphedCrisis = {
    id: crisisAId,
    wave_index: waveIndex,
    agent_id: agentA.id,
    agent_name: agentA.name,
    crisis_type: crisisAType,
    title: isDebateDeadlock ? '立场僵局与论据失真预警' : '高温度节点幻觉污染预警',
    headline: isDebateDeadlock
      ? `${agentA.name} 即将输出极端片面立论，可能拖累裁决质量 -15 分`
      : `${agentA.name}（T=${agentA.temperature.toFixed(2)}）推演发散，即将向后续节点注入虚构指标（-15 分）`,
    concept_tag: isDebateDeadlock ? '辩论收敛护栏' : '幻觉拦截 / Critic 审校',
    severity: 'critical',
    status: 'telegraphed',
    predicted_impact: {
      quality_delta: -15,
      latency_delta_ms: 180,
      cost_delta_usd: 0.0004,
      summary: '不干预将污染下游口径，质量 -15 分且触发返工风险',
    },
    actions: [
      {
        id: `${crisisAId}_critic`,
        crisis_id: crisisAId,
        agent_id: agentA.id,
        kind: 'deploy_critic',
        label: '派驻唯一 Critic 审校护盾',
        short_cost_tag: '占 1/1 Critic 席位 · 0 干预点',
        tradeoff_summary: '完整保住质量（+15）且不消耗干预点，但增加 +320ms 审校延迟',
        concept_tag: 'Critic 交叉验证',
        requires_critic_slot: true,
        intervention_cost: 0,
        expected_delta: {
          quality_delta: 15,
          latency_delta_ms: 320,
          cost_delta_usd: 0.0004,
        },
      },
      {
        id: `${crisisAId}_steer`,
        crisis_id: crisisAId,
        agent_id: agentA.id,
        kind: 'steer_directive',
        label: '注入强事实验证指令',
        short_cost_tag: '-1 干预点 · 质量 +9',
        tradeoff_summary: '保留 Critic 席位并挽回大部分质量（+9），消耗 1 干预点与 +220ms',
        concept_tag: '实时定向引导',
        intervention_cost: 1,
        directive_text: '严格核验指标来源并标注置信区间，禁止未经佐证的外推数据',
        directive_stance: '事实核验优先',
        expected_delta: {
          quality_delta: 9,
          latency_delta_ms: 220,
          cost_delta_usd: 0.0002,
        },
      },
      {
        id: `${crisisAId}_accept`,
        crisis_id: crisisAId,
        agent_id: agentA.id,
        kind: 'accept_loss',
        label: '保留资源 · 承受质量冲击',
        short_cost_tag: '0 消耗 · 质量 -15',
        tradeoff_summary: '不消耗 Critic 与干预点、零额外延迟，但本波承受 -15 分质量损失',
        concept_tag: '质量/速度取舍',
        intervention_cost: 0,
        expected_delta: {
          quality_delta: -15,
          latency_delta_ms: 0,
          cost_delta_usd: 0,
        },
      },
    ],
  }

  // Determine Crisis B archetype from mission/demo context
  const isCrashThreat = missionId === 'ch-self-check-team' || Boolean(autoChaosDemo)
  const isBudgetSurge = missionId === 'ch-token-budget'
  const crisisBType: CrisisType = isCrashThreat
    ? 'tool_crash'
    : isBudgetSurge
      ? 'budget_surge'
      : 'rate_limit_storm'

  const crisisBImpact = isCrashThreat
    ? {
        quality_delta: -10,
        latency_delta_ms: 1180,
        cost_delta_usd: 0.0018,
        summary: '工具进程崩溃重派，耗时 +1180ms、质量 -10 分',
      }
    : isBudgetSurge
      ? {
          quality_delta: -2,
          latency_delta_ms: 420,
          cost_delta_usd: 0.0045,
          summary: '长上下文重型调用触发费用暴涨 +$0.0045，逼近预算红线',
        }
      : {
          quality_delta: -3,
          latency_delta_ms: 1250,
          cost_delta_usd: 0.0012,
          summary: '上游 429 限流拥塞退避，关键路径延迟 +1250ms',
        }

  const crisisB: TelegraphedCrisis = {
    id: crisisBId,
    wave_index: distinctInWave ? waveIndex : waveIndex + 1,
    agent_id: agentB.id,
    agent_name: agentB.name,
    crisis_type: crisisBType,
    title: isCrashThreat
      ? '工具进程崩溃超时预警'
      : isBudgetSurge
        ? '重型模型预算暴涨预警'
        : '429 限流风暴预警',
    headline: isCrashThreat
      ? `${agentB.name} 沙盒工具负载异常，即将触发崩溃重试（+1180ms / 质量 -10）`
      : isBudgetSurge
        ? `${agentB.name} 上下文膨胀，即将消耗额外 +$0.0045 超出精益成本红线`
        : `${agentB.name} 主模型通道触发 429 拥塞，直接推进将增加 +1250ms 延迟`,
    concept_tag: isCrashThreat
      ? '检查点容错 / 降级路由'
      : isBudgetSurge
        ? '动态模型路由控费'
        : '限流退避与异构热切换',
    severity: isCrashThreat ? 'critical' : 'high',
    status: 'telegraphed',
    predicted_impact: crisisBImpact,
    actions: [
      {
        id: `${crisisBId}_fast`,
        crisis_id: crisisBId,
        agent_id: agentB.id,
        kind: 'hotswap_fast',
        label: '热切 mock-fast 绕开拥塞/控费',
        short_cost_tag: '-1 干预点 · 损质 -4',
        tradeoff_summary: '立省 -950ms 延迟与 -$0.0022 成本并避开 429/崩溃，但牺牲 -4 分推理深度',
        concept_tag: '模型热降级',
        intervention_cost: 1,
        model_target: 'mock-fast',
        expected_delta: {
          quality_delta: -4,
          latency_delta_ms: -950,
          cost_delta_usd: -0.0022,
        },
      },
      {
        id: `${crisisBId}_ckpt`,
        crisis_id: crisisBId,
        agent_id: agentB.id,
        kind: 'save_checkpoint',
        label: '前置写入检查点（可一键回滚）',
        short_cost_tag: '-1 干预点 · 免上游返工',
        tradeoff_summary: '在当前波前固化状态快照并启用受保护重试，缩短恢复耗时 -480ms、质量 +4',
        concept_tag: 'Checkpoint 断点保护',
        intervention_cost: 1,
        expected_delta: {
          quality_delta: 4,
          latency_delta_ms: -480,
          cost_delta_usd: -0.0008,
        },
      },
      {
        id: `${crisisBId}_strong`,
        crisis_id: crisisBId,
        agent_id: agentB.id,
        kind: 'hotswap_strong',
        label: '热切 mock-strong 强推理硬扛',
        short_cost_tag: '-1 干预点 · +$0.0032',
        tradeoff_summary: '化解错误并额外提质 +5 分，但代价是耗时 +420ms 与成本 +$0.0032',
        concept_tag: '高质重型路由',
        intervention_cost: 1,
        model_target: 'mock-strong',
        expected_delta: {
          quality_delta: 5,
          latency_delta_ms: 420,
          cost_delta_usd: 0.0032,
        },
      },
      {
        id: `${crisisBId}_accept`,
        crisis_id: crisisBId,
        agent_id: agentB.id,
        kind: 'accept_loss',
        label: '保留干预额度 · 承受冲击',
        short_cost_tag: '0 消耗 · 承受惩罚',
        tradeoff_summary: `不消耗干预点，让 ${agentB.name} 承受本轮冲击（${crisisBImpact.summary}）`,
        concept_tag: '资源保留权衡',
        intervention_cost: 0,
        expected_delta: {
          quality_delta: crisisBImpact.quality_delta,
          latency_delta_ms: crisisBImpact.latency_delta_ms,
          cost_delta_usd: crisisBImpact.cost_delta_usd,
        },
      },
    ],
  }

  return [crisisA, crisisB]
}

// ---------------------------------------------------------------------------
// 3. Crisis Decision Resolution & Real Causal Side-Effects
// ---------------------------------------------------------------------------

export interface CrisisResolutionOutcome {
  ok: boolean
  error?: string
  updatedBudget: ArenaResourceBudget
  updatedCrisis: TelegraphedCrisis
  decision?: ArenaDecisionRecord
  sideEffects: {
    modelOverride?: { agentId: string; modelId: string }
    directive?: { text: string; stance?: string }
    assignCriticAgentId?: string
    saveCheckpoint?: boolean
    qualityDelta: number
    latencyDeltaMs: number
    costDeltaUsd: number
    neutralizesImpact: boolean
  }
}

export function applyCrisisActionDecision(input: {
  crisis: TelegraphedCrisis
  actionId: string
  budget: ArenaResourceBudget
  seq: number
}): CrisisResolutionOutcome {
  const { crisis, actionId, seq } = input
  const budget = deepClone(input.budget)
  const updatedCrisis = deepClone(crisis)

  const action = updatedCrisis.actions.find((a) => a.id === actionId)
  if (!action) {
    return {
      ok: false,
      error: '未找到对应的应对方案。',
      updatedBudget: budget,
      updatedCrisis,
      sideEffects: {
        qualityDelta: 0,
        latencyDeltaMs: 0,
        costDeltaUsd: 0,
        neutralizesImpact: false,
      },
    }
  }

  if (updatedCrisis.status !== 'telegraphed') {
    return {
      ok: false,
      error: '该危机已经处理完毕。',
      updatedBudget: budget,
      updatedCrisis,
      sideEffects: {
        qualityDelta: 0,
        latencyDeltaMs: 0,
        costDeltaUsd: 0,
        neutralizesImpact: updatedCrisis.status === 'mitigated',
      },
    }
  }

  if (action.requires_critic_slot && budget.critic_slots_used >= budget.critic_slots_total) {
    return {
      ok: false,
      error: 'Critic 审校席位已用尽（1/1），请改用干预点或承受损失。',
      updatedBudget: budget,
      updatedCrisis,
      sideEffects: {
        qualityDelta: 0,
        latencyDeltaMs: 0,
        costDeltaUsd: 0,
        neutralizesImpact: false,
      },
    }
  }

  if (action.intervention_cost > budget.interventions_remaining) {
    return {
      ok: false,
      error: `剩余干预额度不足（剩余 ${budget.interventions_remaining}/${budget.interventions_total}），请改选无消耗方案。`,
      updatedBudget: budget,
      updatedCrisis,
      sideEffects: {
        qualityDelta: 0,
        latencyDeltaMs: 0,
        costDeltaUsd: 0,
        neutralizesImpact: false,
      },
    }
  }

  if (action.requires_critic_slot) {
    budget.critic_slots_used += 1
    budget.critic_assigned_agent_id = action.agent_id
  }
  budget.interventions_remaining = Math.max(
    0,
    budget.interventions_remaining - action.intervention_cost
  )

  const isSacrifice = action.kind === 'accept_loss'
  updatedCrisis.status = isSacrifice ? 'sacrificed' : 'mitigated'
  updatedCrisis.chosen_action_label = action.label
  updatedCrisis.resolution_note = action.tradeoff_summary

  const nowTs = Math.round((Date.now() / 1000) * 1000) / 1000
  const decision: ArenaDecisionRecord = {
    id: `dec_${seq}_${action.id}`,
    seq,
    ts: nowTs,
    crisis_id: updatedCrisis.id,
    agent_id: action.agent_id,
    action_kind: action.kind,
    label: `${updatedCrisis.agent_name} · ${action.label}`,
    concept_tag: action.concept_tag,
    outcome_text: action.tradeoff_summary,
    quality_delta: action.expected_delta.quality_delta,
    latency_delta_ms: action.expected_delta.latency_delta_ms,
    cost_delta_usd: action.expected_delta.cost_delta_usd,
    sacrificed_note: isSacrifice
      ? `放弃拦截「${updatedCrisis.title}」，保留稀缺资源额度`
      : action.expected_delta.quality_delta < 0
        ? `以 ${action.expected_delta.quality_delta} 分质量换取更低延迟与成本`
        : action.expected_delta.latency_delta_ms > 0
          ? `投入 +${action.expected_delta.latency_delta_ms}ms 延迟换取质量保障`
          : undefined,
  }

  // Note: when mitigated, the crisis's predicted penalty is avoided; we apply the action's
  // real tradeoff deltas (e.g. deploy_critic avoids -15 and adds +320ms; hotswap_fast avoids
  // +1250ms and takes -4 quality).
  const appliedQuality =
    action.kind === 'deploy_critic'
      ? 2 // neutralizes -15 completely + small rigor bonus
      : action.kind === 'steer_directive'
        ? -2 // recovers +9 of -15, small residual tradeoff
        : action.kind === 'hotswap_fast'
          ? -4
          : action.kind === 'hotswap_strong'
            ? 5
            : action.kind === 'save_checkpoint'
              ? 2
              : 0 // accept_loss applies full predicted_impact when wave executes

  const appliedLatency =
    isSacrifice
      ? 0
      : action.kind === 'deploy_critic'
        ? 320
        : action.kind === 'steer_directive'
          ? 220
          : action.kind === 'hotswap_fast'
            ? -240
            : action.kind === 'hotswap_strong'
              ? 420
              : action.kind === 'save_checkpoint'
                ? 140
                : 0

  const appliedCost =
    isSacrifice
      ? 0
      : action.kind === 'deploy_critic'
        ? 0.0004
        : action.kind === 'steer_directive'
          ? 0.0002
          : action.kind === 'hotswap_fast'
            ? -0.0012
            : action.kind === 'hotswap_strong'
              ? 0.0032
              : action.kind === 'save_checkpoint'
                ? 0.0003
                : 0

  return {
    ok: true,
    updatedBudget: budget,
    updatedCrisis,
    decision,
    sideEffects: {
      modelOverride: action.model_target
        ? { agentId: action.agent_id, modelId: action.model_target }
        : undefined,
      directive: action.directive_text
        ? { text: action.directive_text, stance: action.directive_stance }
        : undefined,
      assignCriticAgentId: action.requires_critic_slot ? action.agent_id : undefined,
      saveCheckpoint: action.kind === 'save_checkpoint',
      qualityDelta: appliedQuality,
      latencyDeltaMs: appliedLatency,
      costDeltaUsd: appliedCost,
      neutralizesImpact: !isSacrifice,
    },
  }
}

/**
 * Matches direct canvas hot-swap or toolbar directive injection against an active
 * telegraphed crisis so direct steering resolves the crisis naturally too.
 */
export function matchDirectInterventionToCrisis(
  crises: TelegraphedCrisis[],
  kind: 'hotswap' | 'directive',
  payload: { agentId?: string; modelId?: string }
): { crisisId: string; actionId: string } | null {
  const open = crises.filter((c) => c.status === 'telegraphed')
  if (open.length === 0) return null

  if (kind === 'hotswap' && payload.agentId && payload.modelId) {
    const targetCrisis =
      open.find((c) => c.agent_id === payload.agentId) ??
      open.find((c) => c.crisis_type !== 'hallucination_spike')
    if (!targetCrisis) return null
    const preferredKind = payload.modelId.includes('fast')
      ? 'hotswap_fast'
      : payload.modelId.includes('strong')
        ? 'hotswap_strong'
        : 'hotswap_fast'
    const action = targetCrisis.actions.find((a) => a.kind === preferredKind)
    if (action) return { crisisId: targetCrisis.id, actionId: action.id }
  }

  if (kind === 'directive') {
    const targetCrisis =
      open.find((c) => c.crisis_type === 'hallucination_spike' || c.crisis_type === 'stance_deadlock') ??
      open[0]
    if (!targetCrisis) return null
    const action = targetCrisis.actions.find((a) => a.kind === 'steer_directive')
    if (action) return { crisisId: targetCrisis.id, actionId: action.id }
  }

  return null
}

/**
 * Real penalty applied during wave execution when a crisis was ignored or sacrificed.
 */
export function computeCrisisHitPenalty(crisis: TelegraphedCrisis): {
  qualityDelta: number
  latencyDeltaMs: number
  costDeltaUsd: number
  triggersCrashEvent: boolean
  chaosFault: ChaosFaultType
  summary: string
} {
  const triggersCrashEvent = crisis.crisis_type === 'tool_crash'
  const chaosFault: ChaosFaultType =
    crisis.crisis_type === 'hallucination_spike' || crisis.crisis_type === 'stance_deadlock'
      ? 'hallucinate'
      : crisis.crisis_type === 'tool_crash'
        ? 'crash_timeout'
        : crisis.crisis_type === 'budget_surge'
          ? 'budget_cut'
          : 'rate_limit'

  return {
    qualityDelta: crisis.predicted_impact.quality_delta,
    latencyDeltaMs: crisis.predicted_impact.latency_delta_ms,
    costDeltaUsd: crisis.predicted_impact.cost_delta_usd,
    triggersCrashEvent,
    chaosFault,
    summary: `危机命中「${crisis.title}」：${crisis.predicted_impact.summary}`,
  }
}

// ---------------------------------------------------------------------------
// 4. Mission Pareto Debrief & Historical Best Tracker
// ---------------------------------------------------------------------------

export function computeMissionParetoDebrief(input: {
  runId: string
  missionId: string | null
  costUsd: number
  latencyMs: number
  quality: number
  budget: ArenaResourceBudget
  decisions: ArenaDecisionRecord[]
  crises: TelegraphedCrisis[]
  existingBest?: MissionBestRecord | null
  forkRecommendedSeq: number
}): {
  snapshot: MissionParetoSnapshot
  updatedBest: MissionBestRecord | null
} {
  const {
    runId,
    missionId,
    costUsd,
    latencyMs,
    quality,
    budget,
    decisions,
    crises,
    existingBest,
    forkRecommendedSeq,
  } = input

  // Deterministic unoptimized baseline for comparison
  const baselineCostUsd = Number((budget.cost_limit_usd * 1.05).toFixed(6))
  const baselineLatencyMs = Math.round(budget.sla_limit_ms * 1.06)
  const baselineQuality = 86

  const crisesMitigated = crises.filter((c) => c.status === 'mitigated').length
  const crisesSacrificed = crises.filter(
    (c) => c.status === 'sacrificed' || c.status === 'hit'
  ).length

  let profile: ParetoProfile = 'balanced_optimal'
  let profileLabel = '帕累托均衡路线'

  if (quality >= 92 && costUsd <= budget.cost_limit_usd && latencyMs <= budget.sla_limit_ms) {
    profile = 'balanced_optimal'
    profileLabel = '帕累托均衡最优'
  } else if (quality >= 92) {
    profile = 'quality_first'
    profileLabel = '质量优先路线'
  } else if (costUsd <= budget.cost_limit_usd * 0.72) {
    profile = 'cost_first'
    profileLabel = '成本精益路线'
  } else if (latencyMs <= budget.sla_limit_ms * 0.8) {
    profile = 'speed_first'
    profileLabel = '速度优先路线'
  } else {
    profile = quality >= 88 ? 'quality_first' : 'speed_first'
    profileLabel = quality >= 88 ? '质量偏重路线' : '耗时优先路线'
  }

  let replayHint = ''
  if (quality < 92) {
    replayHint = `当前质量 ${quality} 分（${profileLabel}）。若想冲刺质量 >= 92 拿 3★，建议从帧 #${forkRecommendedSeq} 分叉并改派 Critic 护盾或启用「质量优先」预设。`
  } else if (costUsd > budget.cost_limit_usd * 0.85) {
    replayHint = `质量已达 ${quality} 分，但成本 $${costUsd.toFixed(4)} 偏紧。可从帧 #${forkRecommendedSeq} 分叉对非核心节点热切 mock-fast，同时保住质量并压低费用。`
  } else if (latencyMs > budget.sla_limit_ms * 0.85) {
    replayHint = `质量与成本俱佳，但总耗时 ${latencyMs}ms 接近 SLA 红线。可从帧 #${forkRecommendedSeq} 分叉启用「速度/控费」预设跳过冗余等待。`
  } else {
    replayHint = `你已进入三维帕累托前沿（$${costUsd.toFixed(4)} / ${latencyMs}ms / ${quality} 分）。可尝试从帧 #${forkRecommendedSeq} 分叉冲击更低成本或极限延迟纪录。`
  }

  const isNewCostBest = !existingBest || costUsd < existingBest.best_cost_usd
  const isNewLatencyBest = !existingBest || latencyMs < existingBest.best_latency_ms
  const isNewQualityBest = !existingBest || quality > existingBest.best_quality

  const updatedBest: MissionBestRecord | null = missionId
    ? {
        mission_id: missionId,
        best_cost_usd: existingBest
          ? Number(Math.min(existingBest.best_cost_usd, costUsd).toFixed(6))
          : Number(costUsd.toFixed(6)),
        best_latency_ms: existingBest
          ? Math.min(existingBest.best_latency_ms, latencyMs)
          : latencyMs,
        best_quality: existingBest
          ? Math.max(existingBest.best_quality, quality)
          : quality,
        attempts: (existingBest?.attempts ?? 0) + 1,
        last_profile: profile,
      }
    : null

  const snapshot: MissionParetoSnapshot = {
    run_id: runId,
    mission_id: missionId,
    cost_usd: Number(costUsd.toFixed(6)),
    latency_ms: latencyMs,
    quality,
    baseline_cost_usd: baselineCostUsd,
    baseline_latency_ms: baselineLatencyMs,
    baseline_quality: baselineQuality,
    decisions_count: decisions.length,
    crises_mitigated: crisesMitigated,
    crises_sacrificed: crisesSacrificed,
    fork_recommended_seq: Math.max(1, forkRecommendedSeq),
    pareto_profile: profile,
    profile_label: profileLabel,
    replay_hint: replayHint,
    is_new_cost_best: isNewCostBest,
    is_new_latency_best: isNewLatencyBest,
    is_new_quality_best: isNewQualityBest,
  }

  return { snapshot, updatedBest }
}

// ---------------------------------------------------------------------------
// 5. Fork-Replay Tradeoff Presets
// ---------------------------------------------------------------------------

export function buildForkPresetOptions(preset: ForkTradeoffPreset): {
  modelOverride?: string
  directive?: string
  faultType?: ChaosFaultType | null
  label: string
  conceptTag: string
} {
  if (preset === 'speed_cost') {
    return {
      modelOverride: 'mock-fast',
      directive: '精简上下文输出、优先控制成本与响应延迟',
      faultType: null,
      label: '速度/控费分叉预设',
      conceptTag: '轻量路由压缩成本',
    }
  }
  if (preset === 'quality_guard') {
    return {
      modelOverride: 'mock-strong',
      directive: '采用严格推理与量化依据校核，优先保障最终质量分',
      faultType: null,
      label: '高质量深度推理分叉预设',
      conceptTag: '重型模型提质',
    }
  }
  return {
    modelOverride: 'mock-balanced',
    directive: '启用 Critic 交叉核验护盾，逐项拦截幻觉与口径冲突',
    faultType: null,
    label: 'Critic 护盾均衡分叉预设',
    conceptTag: 'Critic 幻觉护盾',
  }
}

// ---------------------------------------------------------------------------
// 6. Strategy Race Mid-Race Crisis & Tradeoff Modifiers
// ---------------------------------------------------------------------------

export function createMidRaceCrisis(
  choiceA: RaceTradeoffChoice,
  choiceB: RaceTradeoffChoice
): RaceCrisisEvent {
  return {
    id: `race_crisis_${Date.now().toString(36)}`,
    title: '中段 429 抖动 + 预算收紧冲击',
    detail: '竞速推进至 50% 时主通道出现限流拥塞与预算告警，双方赛道按各自权衡策略即时响应。',
    triggered_at_pct: 50,
    status: 'telegraphed',
    lane_a_choice: choiceA,
    lane_b_choice: choiceB,
  }
}

const RACE_CHOICE_LABELS: Record<RaceTradeoffChoice, string> = {
  none: '无干预硬扛',
  fast_cut: '切 mock-fast 抢速控费',
  strong_push: '加码 mock-strong 冲质',
  critic_guard: '开启 Critic 拦截护盾',
}

export function applyRaceTradeoffToMetrics(
  metric: StrategyMetrics,
  choice: RaceTradeoffChoice
): StrategyMetrics {
  const next = deepClone(metric)
  if (choice === 'none') {
    next.execution_time_ms = Math.round(next.execution_time_ms + 460)
    next.quality_score = Math.max(45, next.quality_score - 3)
    next.estimated_cost_usd = Number((next.estimated_cost_usd + 0.0008).toFixed(6))
    next.summary = `${next.summary}（中段未干预，承受 +460ms 限流延迟与 -3 质量损耗）`
  } else if (choice === 'fast_cut') {
    next.execution_time_ms = Math.max(520, Math.round(next.execution_time_ms - 640))
    next.token_consumption = Math.max(400, Math.round(next.token_consumption * 0.78))
    next.estimated_cost_usd = Number(
      Math.max(0.0005, next.estimated_cost_usd * 0.68).toFixed(6)
    )
    next.quality_score = Math.max(50, next.quality_score - 5)
    next.summary = `${next.summary}（中段热切 mock-fast：省 640ms 与 32% 成本，牺牲 5 分质量）`
  } else if (choice === 'strong_push') {
    next.execution_time_ms = Math.round(next.execution_time_ms + 420)
    next.token_consumption = Math.round(next.token_consumption * 1.16)
    next.estimated_cost_usd = Number((next.estimated_cost_usd + 0.0028).toFixed(6))
    next.quality_score = Math.min(99, next.quality_score + 6)
    next.summary = `${next.summary}（中段加码 mock-strong：质量 +6 分，代价 +420ms 与 +$0.0028）`
  } else if (choice === 'critic_guard') {
    next.execution_time_ms = Math.round(next.execution_time_ms + 240)
    next.estimated_cost_usd = Number((next.estimated_cost_usd + 0.0009).toFixed(6))
    next.quality_score = Math.min(99, next.quality_score + 4)
    next.error_rate_pct = 0
    next.summary = `${next.summary}（中段启用 Critic 护盾：错误清零且质量 +4，增加 +240ms）`
  }
  return next
}

export function buildRaceCrisisResolution(
  crisis: RaceCrisisEvent,
  choiceA: RaceTradeoffChoice,
  choiceB: RaceTradeoffChoice
): { resolvedCrisis: RaceCrisisEvent; causalFactor: RaceCausalFactor } {
  const labelA = RACE_CHOICE_LABELS[choiceA]
  const labelB = RACE_CHOICE_LABELS[choiceB]
  const resolvedCrisis: RaceCrisisEvent = {
    ...crisis,
    status: 'resolved',
    lane_a_choice: choiceA,
    lane_b_choice: choiceB,
    resolution_summary: `赛道 A 采用「${labelA}」，赛道 B 采用「${labelB}」，中段 429 与预算冲击已结算。`,
  }
  const causalFactor: RaceCausalFactor = {
    factor: '中段危机权衡策略（50% 节点）',
    winner_value: `A: ${labelA}`,
    loser_value: `B: ${labelB}`,
    impact:
      choiceA === choiceB
        ? `双赛道均执行「${labelA}」，胜负主要由底层编排拓扑决定`
        : `差异化中段决策（${labelA} vs ${labelB}）直接改写了后半程速度、质量与成本曲线`,
  }
  return { resolvedCrisis, causalFactor }
}

// ---------------------------------------------------------------------------
// 7. Workshop Real-Time Stress Tradeoff Preview
// ---------------------------------------------------------------------------

export function evaluateWorkshopStressTradeoff(
  draft: Pick<
    CustomAgentProfile,
    | 'role'
    | 'model_id'
    | 'temperature'
    | 'reasoning_effort'
    | 'skepticism'
    | 'skills'
    | 'failure_handling'
    | 'context_window_k'
  >
): WorkshopStressReport {
  const isFast = draft.model_id.includes('fast') || draft.model_id.includes('flash')
  const isStrong = draft.model_id.includes('strong') || draft.model_id.includes('70b')
  const skep = draft.skepticism ?? 50
  const effortFactor =
    draft.reasoning_effort === 'high'
      ? 1.24
      : draft.reasoning_effort === 'low'
        ? 0.82
        : 1.0

  const baseTokens = Math.round(
    (480 + draft.skills.length * 55 + draft.context_window_k * 0.6) * effortFactor
  )
  const inRate = isFast ? 0.15 : isStrong ? 2.5 : 0.8
  const outRate = isFast ? 0.6 : isStrong ? 10.0 : 2.4
  const projectedCostUsd = Number(
    (
      ((baseTokens * 0.45) / 1_000_000) * inRate +
      ((baseTokens * 0.55) / 1_000_000) * outRate
    ).toFixed(5)
  )

  const speedMult = isFast ? 0.68 : isStrong ? 1.32 : 1.0
  const projectedLatencyMs = Math.round(520 * speedMult * effortFactor)

  const baseQuality = isStrong ? 92 : isFast ? 81 : 87
  const skepBonus = skep >= 70 ? 4 : skep >= 45 ? 1 : -2
  const tempPenalty = draft.temperature >= 0.75 ? -5 : draft.temperature <= 0.25 ? 2 : 0
  const projectedQuality = Math.max(
    60,
    Math.min(98, Math.round(baseQuality + skepBonus + tempPenalty))
  )

  const hallucinationDefense: 'strong' | 'medium' | 'weak' =
    skep >= 70 && draft.temperature <= 0.5
      ? 'strong'
      : draft.temperature >= 0.72 && skep < 55
        ? 'weak'
        : 'medium'

  const rateLimitResilience: 'strong' | 'medium' | 'weak' =
    draft.failure_handling === 'fallback' || isFast
      ? 'strong'
      : draft.failure_handling === 'retry'
        ? 'medium'
        : 'weak'

  const savesSummary = isFast
    ? '单步成本压低约 70%、响应速度提升约 32%，擅长高频并发与预算紧张任务。'
    : isStrong
      ? '复杂推理与高质疑审校上限更高，显著降低幻觉漏检率。'
      : '在成本、延迟与推理深度间保持均衡，适合大多数通用编排节点。'

  const sacrificesSummary = isFast
    ? '牺牲部分深度推理质量，面对高复杂度辩论或审校任务时容易遗漏边界条件。'
    : isStrong
      ? '牺牲单次费用与响应延迟，在高并发 429 场景下更容易触及 SLA 或成本红线。'
      : draft.temperature >= 0.7
        ? '较高温度提升创意发散，但显著抬高幻觉污染风险，需配对 Critic 防线。'
        : '无极端单项长板，极限低成本或极限高质场景需配合热切换策略。'

  const roleFitMap: Record<CustomAgentProfile['role'], string> = {
    researcher: '推荐作为首波情报底座节点，搭配低温度 + mock-fast 控费提速。',
    strategist: '推荐作为核心策略/辩论节点，高推理强度下收益最大。',
    executor: '推荐承担落地执行与工具调用，建议启用 fallback/retry 抵御工具崩溃。',
    critic: '推荐配置高质疑度（>= 75）与低温度，作为团队唯一幻觉防线。',
    judge: '推荐置于末波终审节点，用强模型保障最终裁决质量。',
    coordinator: '推荐居中统筹拆解与检查点守护，均衡模型性价比最高。',
  }

  return {
    projected_cost_usd: projectedCostUsd,
    projected_latency_ms: projectedLatencyMs,
    projected_quality: projectedQuality,
    hallucination_defense: hallucinationDefense,
    rate_limit_resilience: rateLimitResilience,
    saves_summary: savesSummary,
    sacrifices_summary: sacrificesSummary,
    recommended_role_fit: roleFitMap[draft.role],
  }
}
