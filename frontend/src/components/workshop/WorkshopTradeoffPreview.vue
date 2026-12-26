<script setup lang="ts">
import { computed } from 'vue'
import { ShieldAlert, ShieldCheck, Scale, Compass } from 'lucide-vue-next'
import type { CustomAgentProfile, WorkshopStressReport } from '@/contracts'
import { evaluateWorkshopStressTradeoff } from '@/engine/crisisDirector'

const props = defineProps<{
  draft: Omit<CustomAgentProfile, 'id' | 'created_at' | 'is_official'>
}>()

const report = computed<WorkshopStressReport>(() =>
  evaluateWorkshopStressTradeoff(props.draft)
)

const TIER_LABELS: Record<'strong' | 'medium' | 'weak', string> = {
  strong: '强',
  medium: '中',
  weak: '弱',
}
</script>

<template>
  <div class="stress-preview" data-testid="workshop-tradeoff-preview">
    <div class="stress-preview__head">
      <div class="stress-title-group">
        <Scale :size="12" class="stress-icon" />
        <span>双线危机压测预估</span>
      </div>
      <span class="stress-sub">幻觉污染 + 429 限流</span>
    </div>

    <!-- Projected Cost / Latency / Quality -->
    <div class="stress-metrics mono-num">
      <div class="sm-cell">
        <span class="sm-k">预测成本</span>
        <span class="sm-v">${{ report.projected_cost_usd.toFixed(4) }}</span>
      </div>
      <div class="sm-cell">
        <span class="sm-k">预测延迟</span>
        <span class="sm-v">{{ report.projected_latency_ms }}ms</span>
      </div>
      <div class="sm-cell">
        <span class="sm-k">预测质量</span>
        <span class="sm-v">{{ report.projected_quality }}/100</span>
      </div>
    </div>

    <!-- Defense & Resilience Badges -->
    <div class="defense-badges">
      <span
        class="def-pill"
        :class="`def-pill--${report.hallucination_defense}`"
      >
        <ShieldCheck v-if="report.hallucination_defense === 'strong'" :size="11" />
        <ShieldAlert v-else :size="11" />
        <span>幻觉防线：{{ TIER_LABELS[report.hallucination_defense] }}</span>
      </span>

      <span
        class="def-pill"
        :class="`def-pill--${report.rate_limit_resilience}`"
      >
        <ShieldCheck v-if="report.rate_limit_resilience === 'strong'" :size="11" />
        <ShieldAlert v-else :size="11" />
        <span>限流韧性：{{ TIER_LABELS[report.rate_limit_resilience] }}</span>
      </span>
    </div>

    <!-- Explicit Saves / Sacrifices / Role Fit -->
    <div class="tradeoff-lines">
      <div class="tf-line">
        <span class="tf-tag tf-tag--save">保住了</span>
        <span class="tf-text">{{ report.saves_summary }}</span>
      </div>
      <div class="tf-line">
        <span class="tf-tag tf-tag--loss">牺牲了</span>
        <span class="tf-text">{{ report.sacrifices_summary }}</span>
      </div>
      <div class="tf-fit">
        <Compass :size="11" class="fit-icon" />
        <span>{{ report.recommended_role_fit }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.stress-preview {
  padding: 10px;
  border-radius: var(--radius-panel);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.stress-preview__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.stress-title-group {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.stress-icon {
  color: var(--accent-primary);
}

.stress-sub {
  font-size: 10px;
  color: var(--ink-muted);
}

.stress-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.sm-cell {
  padding: 5px 7px;
  border-radius: var(--radius-control);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.sm-k {
  font-size: 9.5px;
  color: var(--ink-muted);
  font-family: var(--font-sans);
}

.sm-v {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.defense-badges {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.def-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 24px;
  padding: 0 7px;
  border-radius: var(--radius-pill);
  font-size: 10.5px;
  font-weight: 600;
}

.def-pill--strong {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.def-pill--medium {
  background-color: var(--status-waiting-tint);
  color: var(--status-waiting);
}

.def-pill--weak {
  background-color: var(--status-failed-tint);
  color: var(--status-failed);
}

.tradeoff-lines {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 11px;
  line-height: 1.45;
}

.tf-line {
  display: flex;
  align-items: flex-start;
  gap: 6px;
}

.tf-tag {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 5px;
  border-radius: 3px;
  flex-shrink: 0;
  margin-top: 1px;
}

.tf-tag--save {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.tf-tag--loss {
  background-color: var(--status-retrying-tint);
  color: var(--status-retrying);
}

.tf-text {
  color: var(--ink-secondary);
}

.tf-fit {
  display: flex;
  align-items: flex-start;
  gap: 5px;
  padding-top: 4px;
  border-top: 1px solid var(--border-subtle);
  color: var(--ink-muted);
  font-size: 10.5px;
}

.fit-icon {
  color: var(--accent-primary);
  margin-top: 2px;
  flex-shrink: 0;
}
</style>
