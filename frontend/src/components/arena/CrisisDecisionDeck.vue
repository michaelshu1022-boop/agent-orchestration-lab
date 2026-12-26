<script setup lang="ts">
import { computed } from 'vue'
import {
  AlertTriangle,
  Shield,
  ShieldCheck,
  ShieldOff,
  BookmarkCheck,
  RotateCcw,
  Play,
  Zap,
  Clock,
  DollarSign,
  CheckCircle2,
  XCircle,
} from 'lucide-vue-next'
import {
  usePlaygroundStore,
  type CrisisActionOption,
  type TelegraphedCrisis,
} from '@/contracts'
import LabButton from '@/components/ui/LabButton.vue'

const pStore = usePlaygroundStore()

const budget = computed(() => pStore.arenaResourceBudget)
const criticRemaining = computed(() =>
  Math.max(0, budget.value.critic_slots_total - budget.value.critic_slots_used)
)

const isVisible = computed(
  () =>
    pStore.arenaTelegraphedCrises.length > 0 ||
    pStore.arenaDecisionLog.length > 0
)

const unresolvedCount = computed(
  () =>
    pStore.arenaTelegraphedCrises.filter((c) => c.status === 'telegraphed')
      .length
)

const recentDecisions = computed(() =>
  [...pStore.arenaDecisionLog].slice(-3).reverse()
)

const slaNearLimit = computed(
  () =>
    budget.value.sla_limit_ms > 0 &&
    pStore.arenaLiveLatencyMs >= budget.value.sla_limit_ms * 0.85
)

const costNearLimit = computed(
  () =>
    budget.value.cost_limit_usd > 0 &&
    pStore.arenaLiveCostUsd >= budget.value.cost_limit_usd * 0.85
)

const canSaveCheckpoint = computed(
  () =>
    pStore.arenaStatus === 'running' ||
    pStore.arenaStatus === 'paused' ||
    pStore.arenaAwaitingCrisis
)

const canRollback = computed(
  () =>
    budget.value.checkpoint_saved_wave !== null &&
    (pStore.arenaStatus === 'running' ||
      pStore.arenaStatus === 'paused' ||
      pStore.arenaStatus === 'completed' ||
      pStore.arenaStatus === 'failed' ||
      pStore.arenaAwaitingCrisis)
)

function getDisabledReason(action: CrisisActionOption): string | null {
  if (action.requires_critic_slot && criticRemaining.value <= 0) {
    return 'Critic 席位已用尽'
  }
  if (action.intervention_cost > budget.value.interventions_remaining) {
    return `需要 ${action.intervention_cost} 干预额`
  }
  return null
}

function statusLabel(status: TelegraphedCrisis['status']): string {
  if (status === 'telegraphed') return '待抉择'
  if (status === 'mitigated') return '已化解'
  if (status === 'sacrificed') return '战略放弃'
  return '已命中'
}

function formatSigned(val: number, unit: string): string {
  if (Math.abs(val) < 0.00001) return ''
  if (unit === '$') {
    return `${val > 0 ? '+$' : '-$'}${Math.abs(val).toFixed(4)}`
  }
  return `${val > 0 ? '+' : ''}${Math.round(val)}${unit}`
}
</script>

<template>
  <section
    v-if="isVisible"
    class="crisis-deck"
    :class="{ 'is-awaiting': pStore.arenaAwaitingCrisis }"
    data-testid="crisis-decision-deck"
    aria-label="危机预告与稀缺资源决策台"
  >
    <!-- Scarce Resource Bar -->
    <div class="resource-bar">
      <div class="resource-meters mono-num">
        <span
          class="res-pill"
          :class="criticRemaining > 0 ? 'res-pill--critic' : 'res-pill--spent'"
          title="每局有限的 Critic 深度审校席位，无法同时保护两条危机分支"
        >
          <Shield :size="11" />
          <span class="res-label">Critic 席位</span>
          <strong>{{ criticRemaining }}/{{ budget.critic_slots_total }}</strong>
        </span>

        <span
          class="res-pill"
          :class="
            budget.interventions_remaining > 0
              ? 'res-pill--accent'
              : 'res-pill--spent'
          "
          title="本局剩余战术干预点数"
        >
          <Zap :size="11" />
          <span class="res-label">干预额度</span>
          <span class="pip-row" aria-hidden="true">
            <span
              v-for="idx in budget.interventions_total"
              :key="idx"
              class="pip"
              :class="{ 'is-lit': idx <= budget.interventions_remaining }"
            />
          </span>
          <strong>
            {{ budget.interventions_remaining }}/{{ budget.interventions_total }}
          </strong>
        </span>

        <span
          class="res-pill"
          :class="{ 'res-pill--warn': slaNearLimit }"
        >
          <Clock :size="11" />
          <span class="res-label">SLA</span>
          <strong>
            {{ pStore.arenaLiveLatencyMs }}/{{ budget.sla_limit_ms }}ms
          </strong>
        </span>

        <span
          class="res-pill"
          :class="{ 'res-pill--warn': costNearLimit }"
        >
          <DollarSign :size="11" />
          <span class="res-label">成本</span>
          <strong>
            ${{ pStore.arenaLiveCostUsd.toFixed(4) }}/${{
              budget.cost_limit_usd.toFixed(4)
            }}
          </strong>
        </span>

        <span class="res-pill res-pill--cp">
          <BookmarkCheck :size="11" />
          <span class="res-label">Checkpoint</span>
          <strong>
            {{
              budget.checkpoint_saved_wave !== null
                ? `Wave ${budget.checkpoint_saved_wave + 1} · #${budget.checkpoint_saved_seq ?? '-'}`
                : '未存档'
            }}
          </strong>
        </span>
      </div>

      <div class="checkpoint-actions">
        <LabButton
          size="sm"
          variant="secondary"
          data-testid="arena-checkpoint-btn"
          :disabled="!canSaveCheckpoint"
          @click="pStore.saveArenaCheckpoint()"
        >
          <BookmarkCheck :size="12" />
          <span>保存检查点</span>
        </LabButton>

        <LabButton
          size="sm"
          variant="ghost"
          data-testid="arena-rollback-btn"
          :disabled="!canRollback"
          @click="pStore.rollbackArenaToCheckpoint()"
        >
          <RotateCcw :size="12" />
          <span>回滚检查点</span>
        </LabButton>
      </div>
    </div>

    <!-- Telegraphed Dual-Front Crises -->
    <div v-if="pStore.arenaTelegraphedCrises.length > 0" class="crisis-stage">
      <div v-if="pStore.arenaAwaitingCrisis" class="crisis-alert-head">
        <div class="alert-title-wrap">
          <AlertTriangle :size="14" class="alert-icon" />
          <strong>双线危机预告 · 资源无法全保，请做取舍</strong>
          <span class="unresolved-pill mono-num">
            待决策 {{ unresolvedCount }}/{{ pStore.arenaTelegraphedCrises.length }}
          </span>
        </div>

        <LabButton
          size="sm"
          variant="primary"
          data-testid="crisis-continue-btn"
          @click="pStore.continuePastArenaCrises()"
        >
          <Play :size="12" />
          <span>
            {{
              unresolvedCount > 0
                ? '继续执行 (承受未处理危机)'
                : '确认策略并继续执行'
            }}
          </span>
        </LabButton>
      </div>

      <div class="crisis-grid">
        <article
          v-for="crisis in pStore.arenaTelegraphedCrises"
          :key="crisis.id"
          class="crisis-card"
          :class="`is-${crisis.status}`"
          data-testid="crisis-card"
        >
          <header class="crisis-card__head">
            <div class="crisis-card__meta">
              <span class="agent-tag">{{ crisis.agent_name }}</span>
              <span class="concept-tag">{{ crisis.concept_tag }}</span>
            </div>
            <span class="crisis-status" :class="`is-${crisis.status}`">
              <CheckCircle2 v-if="crisis.status === 'mitigated'" :size="11" />
              <XCircle
                v-else-if="crisis.status === 'hit' || crisis.status === 'sacrificed'"
                :size="11"
              />
              <AlertTriangle v-else :size="11" />
              <span>{{ statusLabel(crisis.status) }}</span>
            </span>
          </header>

          <div class="crisis-card__title">{{ crisis.title }}</div>
          <div class="crisis-impact mono">
            预计冲击: {{ crisis.predicted_impact.summary }}
          </div>

          <div
            v-if="crisis.status === 'telegraphed'"
            class="action-list"
          >
            <button
              v-for="action in crisis.actions"
              :key="action.id"
              type="button"
              class="action-btn"
              :class="{
                'is-critic': action.requires_critic_slot,
                'is-accept': action.kind === 'accept_loss',
              }"
              data-testid="crisis-action-btn"
              :disabled="Boolean(getDisabledReason(action))"
              :title="getDisabledReason(action) ?? action.tradeoff_summary"
              @click="pStore.resolveArenaCrisis(crisis.id, action.id)"
            >
              <div class="action-btn__top">
                <span class="action-label">{{ action.label }}</span>
                <span class="action-cost mono">
                  {{ getDisabledReason(action) ?? action.short_cost_tag }}
                </span>
              </div>
              <span class="action-summary">{{ action.tradeoff_summary }}</span>
            </button>
          </div>

          <div v-else class="crisis-resolved-box">
            <ShieldCheck
              v-if="crisis.status === 'mitigated'"
              :size="13"
              class="resolved-icon-ok"
            />
            <ShieldOff v-else :size="13" class="resolved-icon-warn" />
            <div class="resolved-copy">
              <strong>{{ crisis.chosen_action_label ?? statusLabel(crisis.status) }}</strong>
              <span v-if="crisis.resolution_note">{{ crisis.resolution_note }}</span>
            </div>
          </div>
        </article>
      </div>
    </div>

    <!-- Recent Decision Causality Strip -->
    <div v-if="recentDecisions.length > 0" class="decision-strip">
      <div
        v-for="rec in recentDecisions"
        :key="rec.id"
        class="decision-row"
      >
        <span class="decision-concept">[{{ rec.concept_tag }}]</span>
        <span class="decision-label">{{ rec.label }}</span>
        <span class="decision-arrow" aria-hidden="true">-&gt;</span>
        <span class="decision-outcome">{{ rec.outcome_text }}</span>
        <div class="decision-deltas mono-num">
          <span
            v-if="formatSigned(rec.quality_delta, '分')"
            class="d-chip"
            :class="rec.quality_delta > 0 ? 'is-pos' : 'is-neg'"
          >
            质量 {{ formatSigned(rec.quality_delta, '分') }}
          </span>
          <span
            v-if="formatSigned(rec.latency_delta_ms, 'ms')"
            class="d-chip"
            :class="rec.latency_delta_ms < 0 ? 'is-pos' : 'is-neg'"
          >
            {{ formatSigned(rec.latency_delta_ms, 'ms') }}
          </span>
          <span
            v-if="formatSigned(rec.cost_delta_usd, '$')"
            class="d-chip"
            :class="rec.cost_delta_usd < 0 ? 'is-pos' : 'is-neg'"
          >
            {{ formatSigned(rec.cost_delta_usd, '$') }}
          </span>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.crisis-deck {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 12px;
  background-color: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
}

.crisis-deck.is-awaiting {
  background-color: color-mix(in srgb, var(--status-retrying) 6%, var(--bg-panel));
  border-bottom-color: color-mix(in srgb, var(--status-retrying) 36%, var(--border-subtle));
}

.resource-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.resource-meters {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.res-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 8px;
  border-radius: var(--radius-control);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  font-size: 11px;
  color: var(--ink-secondary);
  white-space: nowrap;
}

.res-pill strong {
  color: var(--ink-primary);
  font-weight: 600;
}

.res-label {
  font-family: var(--font-sans);
  font-size: 10.5px;
}

.res-pill--critic {
  border-color: color-mix(in srgb, var(--agent-critic) 40%, var(--border-subtle));
  background-color: var(--agent-critic-soft);
  color: var(--agent-critic);
}

.res-pill--critic strong {
  color: var(--agent-critic);
}

.res-pill--accent {
  border-color: var(--accent-border);
  background-color: var(--accent-tint);
  color: var(--accent-primary);
}

.res-pill--accent strong {
  color: var(--accent-primary);
}

.res-pill--spent {
  opacity: 0.72;
}

.res-pill--warn {
  border-color: color-mix(in srgb, var(--status-failed) 45%, var(--border-subtle));
  background-color: var(--status-failed-tint);
  color: var(--status-failed);
}

.res-pill--warn strong {
  color: var(--status-failed);
}

.pip-row {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.pip {
  width: 7px;
  height: 7px;
  border-radius: 2px;
  border: 1px solid currentColor;
  opacity: 0.35;
}

.pip.is-lit {
  background-color: currentColor;
  opacity: 1;
}

.checkpoint-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.crisis-stage {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.crisis-alert-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 6px 10px;
  border-radius: var(--radius-panel);
  background-color: var(--status-retrying-tint);
  border: 1px solid color-mix(in srgb, var(--status-retrying) 42%, transparent);
}

.alert-title-wrap {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  color: var(--ink-primary);
}

.alert-icon {
  color: var(--status-retrying);
  flex-shrink: 0;
}

.unresolved-pill {
  font-size: 10.5px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-surface);
  color: var(--status-retrying);
}

.crisis-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.crisis-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 10px;
  border-radius: var(--radius-panel);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-card);
  min-width: 0;
}

.crisis-card.is-telegraphed {
  border-color: color-mix(in srgb, var(--status-retrying) 52%, var(--border-subtle));
}

.crisis-card.is-mitigated {
  border-color: color-mix(in srgb, var(--status-completed) 42%, var(--border-subtle));
}

.crisis-card.is-hit,
.crisis-card.is-sacrificed {
  border-color: color-mix(in srgb, var(--status-failed) 38%, var(--border-subtle));
}

.crisis-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.crisis-card__meta {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.agent-tag {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-primary);
  padding: 1px 6px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
}

.concept-tag {
  font-size: 10px;
  font-weight: 500;
  color: var(--accent-primary);
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background-color: var(--accent-tint);
  white-space: nowrap;
}

.crisis-status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10.5px;
  font-weight: 600;
  white-space: nowrap;
}

.crisis-status.is-telegraphed {
  color: var(--status-retrying);
}

.crisis-status.is-mitigated {
  color: var(--status-completed);
}

.crisis-status.is-hit,
.crisis-status.is-sacrificed {
  color: var(--status-failed);
}

.crisis-card__title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
  line-height: 1.3;
}

.crisis-impact {
  font-size: 11px;
  color: var(--status-failed);
  background-color: var(--status-failed-tint);
  padding: 3px 7px;
  border-radius: var(--radius-control);
}

.action-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.action-btn {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 6px 8px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-button);
  background-color: var(--bg-canvas);
  text-align: left;
  transition:
    border-color var(--transition-fast),
    background-color var(--transition-fast);
}

.action-btn:hover:not(:disabled) {
  border-color: var(--accent-primary);
  background-color: var(--accent-tint);
}

.action-btn.is-critic:hover:not(:disabled) {
  border-color: var(--agent-critic);
  background-color: var(--agent-critic-soft);
}

.action-btn.is-accept {
  background-color: var(--bg-well);
}

.action-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.action-btn__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.action-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.action-cost {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  color: var(--ink-secondary);
  white-space: nowrap;
}

.action-summary {
  font-size: 10.5px;
  color: var(--ink-secondary);
  line-height: 1.35;
}

.crisis-resolved-box {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 6px 8px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  font-size: 11px;
}

.resolved-icon-ok {
  color: var(--status-completed);
  flex-shrink: 0;
  margin-top: 2px;
}

.resolved-icon-warn {
  color: var(--status-retrying);
  flex-shrink: 0;
  margin-top: 2px;
}

.resolved-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  color: var(--ink-secondary);
}

.resolved-copy strong {
  color: var(--ink-primary);
}

.decision-strip {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 4px;
  border-top: 1px solid var(--border-subtle);
}

.decision-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 11px;
  color: var(--ink-secondary);
}

.decision-concept {
  font-weight: 600;
  color: var(--accent-primary);
}

.decision-label {
  font-weight: 600;
  color: var(--ink-primary);
}

.decision-arrow {
  color: var(--ink-muted);
}

.decision-outcome {
  flex: 1;
  min-width: 140px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.decision-deltas {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.d-chip {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 5px;
  border-radius: var(--radius-control);
}

.d-chip.is-pos {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.d-chip.is-neg {
  background-color: var(--status-failed-tint);
  color: var(--status-failed);
}
</style>
