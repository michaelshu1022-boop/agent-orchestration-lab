/* ============================================================================
 * Arena Tradeoff, Telegraphed Dual Crises, Resource Scarcity & Pareto Debrief
 * ========================================================================== */

export type CrisisType =
  | 'hallucination_spike'
  | 'rate_limit_storm'
  | 'tool_crash'
  | 'budget_surge'
  | 'stance_deadlock'

export type CrisisActionKind =
  | 'deploy_critic'
  | 'hotswap_fast'
  | 'hotswap_strong'
  | 'steer_directive'
  | 'save_checkpoint'
  | 'rollback_wave'
  | 'accept_loss'

export type ParetoProfile =
  | 'quality_first'
  | 'speed_first'
  | 'cost_first'
  | 'balanced_optimal'

export type ForkTradeoffPreset =
  | 'speed_cost'
  | 'quality_guard'
  | 'critic_shield'

export interface CrisisActionOption {
  id: string
  crisis_id: string
  agent_id: string
  kind: CrisisActionKind
  label: string
  short_cost_tag: string
  tradeoff_summary: string
  concept_tag: string
  requires_critic_slot?: boolean
  intervention_cost: number
  model_target?: string
  directive_text?: string
  directive_stance?: string
  expected_delta: {
    quality_delta: number
    latency_delta_ms: number
    cost_delta_usd: number
  }
}

export interface TelegraphedCrisis {
  id: string
  wave_index: number
  agent_id: string
  agent_name: string
  crisis_type: CrisisType
  title: string
  headline: string
  concept_tag: string
  severity: 'high' | 'critical'
  status: 'telegraphed' | 'mitigated' | 'hit' | 'sacrificed'
  predicted_impact: {
    quality_delta: number
    latency_delta_ms: number
    cost_delta_usd: number
    summary: string
  }
  resolution_note?: string
  chosen_action_label?: string
  actions: CrisisActionOption[]
}

export interface ArenaResourceBudget {
  critic_slots_total: number
  critic_slots_used: number
  critic_assigned_agent_id: string | null
  interventions_total: number
  interventions_remaining: number
  sla_limit_ms: number
  cost_limit_usd: number
  checkpoint_saved_wave: number | null
  checkpoint_saved_seq: number | null
  rollback_count: number
}

export interface ArenaDecisionRecord {
  id: string
  seq: number
  ts: number
  crisis_id?: string
  agent_id: string
  action_kind:
    | CrisisActionKind
    | 'approval_approve'
    | 'approval_reject'
    | 'fork_replay'
  label: string
  concept_tag: string
  outcome_text: string
  quality_delta: number
  latency_delta_ms: number
  cost_delta_usd: number
  sacrificed_note?: string
}

export interface MissionBestRecord {
  mission_id: string
  best_cost_usd: number
  best_latency_ms: number
  best_quality: number
  attempts: number
  last_profile: ParetoProfile
}

export interface MissionParetoSnapshot {
  run_id: string
  mission_id: string | null
  cost_usd: number
  latency_ms: number
  quality: number
  baseline_cost_usd: number
  baseline_latency_ms: number
  baseline_quality: number
  decisions_count: number
  crises_mitigated: number
  crises_sacrificed: number
  fork_recommended_seq: number
  pareto_profile: ParetoProfile
  profile_label: string
  replay_hint: string
  is_new_cost_best: boolean
  is_new_latency_best: boolean
  is_new_quality_best: boolean
}

export type RaceTradeoffChoice =
  | 'none'
  | 'fast_cut'
  | 'strong_push'
  | 'critic_guard'

export interface RaceCrisisEvent {
  id: string
  title: string
  detail: string
  triggered_at_pct: number
  status: 'telegraphed' | 'resolved'
  lane_a_choice: RaceTradeoffChoice
  lane_b_choice: RaceTradeoffChoice
  resolution_summary?: string
}

export interface WorkshopStressReport {
  projected_cost_usd: number
  projected_latency_ms: number
  projected_quality: number
  hallucination_defense: 'strong' | 'medium' | 'weak'
  rate_limit_resilience: 'strong' | 'medium' | 'weak'
  saves_summary: string
  sacrifices_summary: string
  recommended_role_fit: string
}
