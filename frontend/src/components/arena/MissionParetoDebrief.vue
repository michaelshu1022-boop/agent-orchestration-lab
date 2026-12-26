<script setup lang="ts">
import { computed } from 'vue'
import {
  Award,
  GitFork,
  Zap,
  Shield,
  Sparkles,
  TrendingUp,
} from 'lucide-vue-next'
import { usePlaygroundStore, type ForkTradeoffPreset } from '@/contracts'
import LabButton from '@/components/ui/LabButton.vue'

const pStore = usePlaygroundStore()

const debrief = computed(() =>
  pStore.arenaStatus === 'completed' ? pStore.arenaLastParetoDebrief : null
)

function pctOf(value: number, maxRef: number): number {
  if (maxRef <= 0) return 0
  return Math.max(8, Math.min(100, Math.round((value / maxRef) * 100)))
}

const latencyMax = computed(() =>
  debrief.value
    ? Math.max(debrief.value.latency_ms, debrief.value.baseline_latency_ms, 1000)
    : 1000
)

const costMax = computed(() =>
  debrief.value
    ? Math.max(debrief.value.cost_usd, debrief.value.baseline_cost_usd, 0.002)
    : 0.002
)

function triggerPreset(preset: ForkTradeoffPreset) {
  if (!debrief.value) return
  pStore.applyForkTradeoffPreset(debrief.value.fork_recommended_seq, preset)
}
</script>

<template>
  <section
    v-if="debrief"
    class="pareto-debrief"
    data-testid="mission-pareto-debrief"
    aria-label="帕累托三维度复盘与分叉复玩"
  >
    <header class="debrief-head">
      <div class="debrief-title-group">
        <TrendingUp :size="14" class="debrief-icon" />
        <strong class="debrief-title">帕累托三维度复盘</strong>
        <span class="profile-pill">{{ debrief.profile_label }}</span>
      </div>

      <div class="debrief-stats mono-num">
        <span>化解危机 {{ debrief.crises_mitigated }}</span>
        <span>·</span>
        <span>战略放弃 {{ debrief.crises_sacrificed }}</span>
        <span>·</span>
        <span>决策 {{ debrief.decisions_count }} 次</span>
      </div>
    </header>

    <!-- Quality / Latency / Cost vs Baseline Bars -->
    <div class="pareto-bars mono-num">
      <!-- Quality -->
      <div class="metric-row">
        <div class="metric-head">
          <span class="metric-name">质量评分</span>
          <span v-if="debrief.is_new_quality_best" class="best-badge">
            <Award :size="10" />
            <span>新质量最佳</span>
          </span>
          <span class="metric-val">
            {{ debrief.quality }}/100
            <small class="metric-base">(基线 {{ debrief.baseline_quality }})</small>
          </span>
        </div>
        <div class="dual-track">
          <div
            class="bar-base"
            :style="{ width: `${pctOf(debrief.baseline_quality, 100)}%` }"
          />
          <div
            class="bar-cur bar-cur--quality"
            :style="{ width: `${pctOf(debrief.quality, 100)}%` }"
          />
        </div>
      </div>

      <!-- Latency -->
      <div class="metric-row">
        <div class="metric-head">
          <span class="metric-name">端到端延迟</span>
          <span v-if="debrief.is_new_latency_best" class="best-badge">
            <Award :size="10" />
            <span>新延迟最佳</span>
          </span>
          <span class="metric-val">
            {{ debrief.latency_ms }}ms
            <small class="metric-base">(基线 {{ debrief.baseline_latency_ms }}ms)</small>
          </span>
        </div>
        <div class="dual-track">
          <div
            class="bar-base"
            :style="{ width: `${pctOf(debrief.baseline_latency_ms, latencyMax)}%` }"
          />
          <div
            class="bar-cur bar-cur--latency"
            :style="{ width: `${pctOf(debrief.latency_ms, latencyMax)}%` }"
          />
        </div>
      </div>

      <!-- Cost -->
      <div class="metric-row">
        <div class="metric-head">
          <span class="metric-name">估算成本</span>
          <span v-if="debrief.is_new_cost_best" class="best-badge">
            <Award :size="10" />
            <span>新成本最佳</span>
          </span>
          <span class="metric-val">
            ${{ debrief.cost_usd.toFixed(4) }}
            <small class="metric-base">
              (基线 ${{ debrief.baseline_cost_usd.toFixed(4) }})
            </small>
          </span>
        </div>
        <div class="dual-track">
          <div
            class="bar-base"
            :style="{ width: `${pctOf(debrief.baseline_cost_usd, costMax)}%` }"
          />
          <div
            class="bar-cur bar-cur--cost"
            :style="{ width: `${pctOf(debrief.cost_usd, costMax)}%` }"
          />
        </div>
      </div>
    </div>

    <!-- Actionable Replay Hint + 3 One-Click Fork Presets -->
    <div class="debrief-replay">
      <p class="replay-hint">
        <GitFork :size="12" class="hint-icon" />
        <span>
          <strong>复玩建议 (从 #{{ debrief.fork_recommended_seq }} 分叉)：</strong>
          {{ debrief.replay_hint }}
        </span>
      </p>

      <div class="fork-preset-row">
        <LabButton
          size="sm"
          variant="secondary"
          data-testid="pareto-fork-speed-btn"
          @click="triggerPreset('speed_cost')"
        >
          <Zap :size="12" />
          <span>降级提速保成本</span>
        </LabButton>

        <LabButton
          size="sm"
          variant="secondary"
          data-testid="pareto-fork-quality-btn"
          @click="triggerPreset('quality_guard')"
        >
          <Sparkles :size="12" />
          <span>强模型保质量</span>
        </LabButton>

        <LabButton
          size="sm"
          variant="primary"
          data-testid="pareto-fork-critic-btn"
          @click="triggerPreset('critic_shield')"
        >
          <Shield :size="12" />
          <span>派驻 Critic 防幻觉</span>
        </LabButton>
      </div>
    </div>
  </section>
</template>

<style scoped>
.pareto-debrief {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 14px;
  background-color: var(--bg-surface);
  border-top: 1px solid var(--border-subtle);
}

.debrief-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.debrief-title-group {
  display: flex;
  align-items: center;
  gap: 7px;
}

.debrief-icon {
  color: var(--accent-primary);
}

.debrief-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.profile-pill {
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background-color: var(--accent-tint);
  border: 1px solid var(--accent-border);
  color: var(--accent-primary);
}

.debrief-stats {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--ink-muted);
}

.pareto-bars {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.metric-row {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 10px;
  border-radius: var(--radius-panel);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
}

.metric-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  flex-wrap: wrap;
}

.metric-name {
  font-family: var(--font-sans);
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.best-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-family: var(--font-sans);
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background-color: var(--agent-judge-soft);
  color: var(--agent-judge);
}

.metric-val {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-primary);
  margin-left: auto;
}

.metric-base {
  font-size: 10px;
  font-weight: 400;
  color: var(--ink-muted);
}

.dual-track {
  position: relative;
  height: 8px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  overflow: hidden;
}

.bar-base {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  background-color: var(--border-active);
  opacity: 0.42;
}

.bar-cur {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  border-radius: var(--radius-pill);
  transition: width 240ms ease;
}

.bar-cur--quality {
  background-color: var(--status-completed);
}

.bar-cur--latency {
  background-color: var(--agent-researcher);
}

.bar-cur--cost {
  background-color: var(--accent-primary);
}

.debrief-replay {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding-top: 2px;
}

.replay-hint {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  flex: 1;
  min-width: 240px;
  font-size: 11.5px;
  color: var(--ink-secondary);
  line-height: 1.45;
}

.replay-hint strong {
  color: var(--ink-primary);
}

.hint-icon {
  color: var(--accent-primary);
  flex-shrink: 0;
  margin-top: 2px;
}

.fork-preset-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
</style>
