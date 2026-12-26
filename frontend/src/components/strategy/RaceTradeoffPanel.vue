<script setup lang="ts">
import { computed } from 'vue'
import {
  AlertTriangle,
  ArrowLeftRight,
  Scale,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-vue-next'
import {
  usePlaygroundStore,
  type RaceLaneId,
  type RaceTradeoffChoice,
} from '@/contracts'
import LabButton from '@/components/ui/LabButton.vue'

const pStore = usePlaygroundStore()

const TRADEOFF_OPTIONS: Array<{
  value: RaceTradeoffChoice
  label: string
  hint: string
  testKey: string
}> = [
  {
    value: 'none',
    label: '均衡默认',
    hint: '沿用赛道基础配置，不额外倾斜指标',
    testKey: 'none',
  },
  {
    value: 'fast_cut',
    label: '降级提速保费',
    hint: '延迟大幅下降、成本大降，牺牲少量质量',
    testKey: 'fast',
  },
  {
    value: 'strong_push',
    label: '强模型保质量',
    hint: '推理质量显著提升，延迟与成本同步上升',
    testKey: 'strong',
  },
  {
    value: 'critic_guard',
    label: 'Critic 守质防幻觉',
    hint: '抗住中段幻觉危机、小幅加时保稳健',
    testKey: 'critic',
  },
]

const CHOICE_LABELS: Record<RaceTradeoffChoice, string> = {
  none: '均衡默认',
  fast_cut: '降级提速保费',
  strong_push: '强模型保质量',
  critic_guard: 'Critic 守质防幻觉',
}

const race = computed(() => pStore.strategyRace)
const laneA = computed(() => race.value.laneA)
const laneB = computed(() => race.value.laneB)

function getLaneChoice(lane: RaceLaneId): RaceTradeoffChoice {
  return lane === 'A' ? pStore.raceLaneATradeoff : pStore.raceLaneBTradeoff
}

function getChoiceHint(choice: RaceTradeoffChoice): string {
  return TRADEOFF_OPTIONS.find((o) => o.value === choice)?.hint ?? ''
}

interface DimensionDiff {
  id: string
  label: string
  aValueText: string
  bValueText: string
  aPct: number
  bPct: number
  winner: 'A' | 'B' | 'tie'
  deltaBadge: string
  sacrificeNote: string
}

const dimensionDiffs = computed<DimensionDiff[]>(() => {
  if (race.value.status !== 'completed') return []
  const a = laneA.value
  const b = laneB.value

  const maxCost = Math.max(a.estimated_cost_usd, b.estimated_cost_usd, 0.0001)
  const costDiff = a.estimated_cost_usd - b.estimated_cost_usd
  const costWinner: 'A' | 'B' | 'tie' =
    Math.abs(costDiff) < 0.00005 ? 'tie' : costDiff < 0 ? 'A' : 'B'

  const maxLat = Math.max(a.execution_time_ms, b.execution_time_ms, 1)
  const latDiff = a.execution_time_ms - b.execution_time_ms
  const latWinner: 'A' | 'B' | 'tie' =
    Math.abs(latDiff) < 10 ? 'tie' : latDiff < 0 ? 'A' : 'B'

  const qualDiff = a.quality_score - b.quality_score
  const qualWinner: 'A' | 'B' | 'tie' =
    Math.abs(qualDiff) < 1 ? 'tie' : qualDiff > 0 ? 'A' : 'B'

  return [
    {
      id: 'cost',
      label: '估算成本 (越低越优)',
      aValueText: `$${a.estimated_cost_usd.toFixed(4)}`,
      bValueText: `$${b.estimated_cost_usd.toFixed(4)}`,
      aPct: Math.max(8, Math.round((a.estimated_cost_usd / maxCost) * 100)),
      bPct: Math.max(8, Math.round((b.estimated_cost_usd / maxCost) * 100)),
      winner: costWinner,
      deltaBadge:
        costWinner === 'tie'
          ? '成本持平'
          : `Lane ${costWinner} 省 $${Math.abs(costDiff).toFixed(4)}`,
      sacrificeNote:
        costWinner === 'A'
          ? 'Lane B 为更高模型投入付出了额外费用'
          : costWinner === 'B'
            ? 'Lane A 承担了更高的 Token 单价支出'
            : '两赛道费用消耗基本接近',
    },
    {
      id: 'latency',
      label: '执行延迟 (越低越优)',
      aValueText: `${a.execution_time_ms}ms`,
      bValueText: `${b.execution_time_ms}ms`,
      aPct: Math.max(8, Math.round((a.execution_time_ms / maxLat) * 100)),
      bPct: Math.max(8, Math.round((b.execution_time_ms / maxLat) * 100)),
      winner: latWinner,
      deltaBadge:
        latWinner === 'tie'
          ? '耗时持平'
          : `Lane ${latWinner} 快 ${Math.abs(latDiff)}ms`,
      sacrificeNote:
        latWinner === 'A'
          ? 'Lane B 牺牲了响应速度换取深度处理'
          : latWinner === 'B'
            ? 'Lane A 在延迟维度付出更多等待时间'
            : '两赛道端到端完成速度接近',
    },
    {
      id: 'quality',
      label: '输出质量 (越高越优)',
      aValueText: `${a.quality_score}/100`,
      bValueText: `${b.quality_score}/100`,
      aPct: Math.max(8, Math.min(100, a.quality_score)),
      bPct: Math.max(8, Math.min(100, b.quality_score)),
      winner: qualWinner,
      deltaBadge:
        qualWinner === 'tie'
          ? '质量持平'
          : `Lane ${qualWinner} 高 +${Math.abs(qualDiff)} 分`,
      sacrificeNote:
        qualWinner === 'A'
          ? 'Lane B 为降本提速牺牲了部分输出深度'
          : qualWinner === 'B'
            ? 'Lane A 在质量与幻觉防护上让步更多'
            : '两赛道最终交付质量处于同一梯队',
    },
  ]
})

function handleFlipAndRematch() {
  const curA = pStore.raceLaneATradeoff
  const curB = pStore.raceLaneBTradeoff
  if (curA === 'fast_cut' && curB === 'strong_push') {
    pStore.setRaceTradeoff('A', 'strong_push')
    pStore.setRaceTradeoff('B', 'critic_guard')
  } else if (curA === 'strong_push' && curB === 'critic_guard') {
    pStore.setRaceTradeoff('A', 'critic_guard')
    pStore.setRaceTradeoff('B', 'fast_cut')
  } else {
    pStore.setRaceTradeoff('A', 'fast_cut')
    pStore.setRaceTradeoff('B', 'strong_push')
  }
  pStore.startStrategyRace()
}
</script>

<template>
  <section class="tradeoff-panel" data-testid="race-tradeoff-panel">
    <!-- Pre-race / Mid-race Dual-Lane Tradeoff Directive Selector -->
    <div class="tradeoff-header">
      <div class="tradeoff-header__left">
        <Scale :size="14" class="accent-icon" />
        <span class="tradeoff-title">双赛道权衡指令 (赛前 / 赛中可随时切换)</span>
      </div>
      <span class="tradeoff-sub">50% 进度将遭遇双重危机，各赛道按指令决定保质量还是保速保费</span>
    </div>

    <div class="lanes-tradeoff-grid">
      <div
        v-for="laneId in (['A', 'B'] as const)"
        :key="laneId"
        class="lane-directive-box"
        :class="laneId === 'A' ? 'is-lane-a' : 'is-lane-b'"
      >
        <div class="lane-directive-head">
          <span class="lane-pill mono" :class="laneId === 'A' ? 'is-a' : 'is-b'">
            LANE {{ laneId }}
          </span>
          <span class="lane-hint">{{ getChoiceHint(getLaneChoice(laneId)) }}</span>
        </div>

        <div class="directive-btn-row" role="radiogroup" :aria-label="`赛道 ${laneId} 权衡指令`">
          <button
            v-for="opt in TRADEOFF_OPTIONS"
            :key="opt.value"
            type="button"
            role="radio"
            class="directive-choice-btn"
            :class="{ 'is-active': getLaneChoice(laneId) === opt.value }"
            :aria-checked="getLaneChoice(laneId) === opt.value"
            :title="opt.hint"
            :data-testid="`race-lane-${laneId.toLowerCase()}-${opt.testKey}`"
            @click="pStore.setRaceTradeoff(laneId, opt.value)"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
    </div>

    <!-- 50% Mid-Race Dual Crisis Banner -->
    <div
      v-if="pStore.raceCrisis"
      class="mid-crisis-card"
      :class="pStore.raceCrisis.status === 'resolved' ? 'is-resolved' : 'is-active'"
      data-testid="race-mid-crisis-card"
    >
      <div class="mid-crisis__head">
        <div class="mid-crisis__title-row">
          <AlertTriangle
            v-if="pStore.raceCrisis.status !== 'resolved'"
            :size="14"
            class="crisis-warn-icon"
          />
          <ShieldCheck v-else :size="14" class="crisis-ok-icon" />
          <span class="crisis-pct-pill mono-num">
            {{ pStore.raceCrisis.triggered_at_pct }}% 中段危机
          </span>
          <strong class="mid-crisis__title">{{ pStore.raceCrisis.title }}</strong>
        </div>

        <div class="mid-crisis__choices">
          <span class="lane-choice-tag is-a">
            A: {{ CHOICE_LABELS[pStore.raceCrisis.lane_a_choice] }}
          </span>
          <span class="lane-choice-tag is-b">
            B: {{ CHOICE_LABELS[pStore.raceCrisis.lane_b_choice] }}
          </span>
        </div>
      </div>

      <p class="mid-crisis__detail">{{ pStore.raceCrisis.detail }}</p>
      <p v-if="pStore.raceCrisis.resolution_summary" class="mid-crisis__resolution">
        <Sparkles :size="12" class="res-icon" />
        <span>{{ pStore.raceCrisis.resolution_summary }}</span>
      </p>
    </div>

    <!-- Post-Race 3-Dimension Cost / Latency / Quality Tradeoff Card -->
    <div
      v-if="race.status === 'completed' && dimensionDiffs.length > 0"
      class="post-tradeoff-card"
      data-testid="race-post-tradeoff-card"
    >
      <div class="post-tradeoff__head">
        <div class="post-tradeoff__title-group">
          <Zap :size="13" class="accent-icon" />
          <strong>三维度得失与牺牲对照 (Cost / Latency / Quality)</strong>
        </div>

        <LabButton
          size="sm"
          variant="secondary"
          data-testid="race-flip-rematch-btn"
          @click="handleFlipAndRematch"
        >
          <ArrowLeftRight :size="12" />
          <span>切换另一套权衡再赛一局</span>
        </LabButton>
      </div>

      <div class="dim-compare-grid">
        <div v-for="dim in dimensionDiffs" :key="dim.id" class="dim-box">
          <div class="dim-box__top">
            <span class="dim-label">{{ dim.label }}</span>
            <span
              class="dim-delta-pill mono"
              :class="dim.winner === 'A' ? 'is-a' : dim.winner === 'B' ? 'is-b' : 'is-tie'"
            >
              {{ dim.deltaBadge }}
            </span>
          </div>

          <div class="dim-bars">
            <div class="dim-bar-row">
              <span class="dim-lane mono">A</span>
              <div class="dim-track">
                <div class="dim-fill is-a" :style="{ width: `${dim.aPct}%` }" />
              </div>
              <span class="dim-val mono-num">{{ dim.aValueText }}</span>
            </div>
            <div class="dim-bar-row">
              <span class="dim-lane mono">B</span>
              <div class="dim-track">
                <div class="dim-fill is-b" :style="{ width: `${dim.bPct}%` }" />
              </div>
              <span class="dim-val mono-num">{{ dim.bValueText }}</span>
            </div>
          </div>

          <p class="dim-sacrifice">{{ dim.sacrificeNote }}</p>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.tradeoff-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border-radius: var(--radius-card);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-card);
}

.tradeoff-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.tradeoff-header__left {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.accent-icon {
  color: var(--accent-primary);
  flex-shrink: 0;
}

.tradeoff-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.tradeoff-sub {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.lanes-tradeoff-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.lane-directive-box {
  padding: 9px 10px;
  border-radius: var(--radius-panel);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.lane-directive-head {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.lane-pill {
  font-size: 10px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  flex-shrink: 0;
}

.lane-pill.is-a {
  background-color: var(--agent-strategist-soft);
  color: var(--agent-strategist);
}

.lane-pill.is-b {
  background-color: var(--agent-executor-soft);
  color: var(--agent-executor);
}

.lane-hint {
  font-size: 11px;
  color: var(--ink-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.directive-btn-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
}

.directive-choice-btn {
  height: 27px;
  padding: 0 5px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  color: var(--ink-secondary);
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition:
    border-color var(--transition-fast),
    background-color var(--transition-fast),
    color var(--transition-fast);
}

.directive-choice-btn:hover {
  border-color: var(--border-active);
  color: var(--ink-primary);
}

.directive-choice-btn.is-active {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--accent-primary);
  font-weight: 600;
}

/* Mid-Race Dual Crisis Banner */
.mid-crisis-card {
  padding: 10px 12px;
  border-radius: var(--radius-panel);
  border: 1px solid var(--status-waiting);
  background-color: var(--status-waiting-tint);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.mid-crisis-card.is-resolved {
  border-color: var(--border-subtle);
  background-color: var(--bg-well);
}

.mid-crisis__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.mid-crisis__title-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.crisis-warn-icon {
  color: var(--status-waiting);
  flex-shrink: 0;
}

.crisis-ok-icon {
  color: var(--status-completed);
  flex-shrink: 0;
}

.crisis-pct-pill {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-surface);
  color: var(--status-waiting);
}

.mid-crisis-card.is-resolved .crisis-pct-pill {
  color: var(--status-completed);
}

.mid-crisis__title {
  font-size: 12.5px;
  color: var(--ink-primary);
}

.mid-crisis__choices {
  display: flex;
  align-items: center;
  gap: 5px;
}

.lane-choice-tag {
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
}

.lane-choice-tag.is-a {
  background-color: var(--agent-strategist-soft);
  color: var(--agent-strategist);
}

.lane-choice-tag.is-b {
  background-color: var(--agent-executor-soft);
  color: var(--agent-executor);
}

.mid-crisis__detail {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.45;
}

.mid-crisis__resolution {
  display: flex;
  align-items: flex-start;
  gap: 5px;
  font-size: 11.5px;
  color: var(--ink-primary);
  line-height: 1.45;
}

.res-icon {
  color: var(--accent-primary);
  margin-top: 2px;
  flex-shrink: 0;
}

/* Post-Race 3-Dimension Tradeoff Comparison */
.post-tradeoff-card {
  padding-top: 10px;
  border-top: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.post-tradeoff__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.post-tradeoff__title-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--ink-primary);
}

.dim-compare-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.dim-box {
  padding: 9px 10px;
  border-radius: var(--radius-panel);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.dim-box__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.dim-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-primary);
}

.dim-delta-pill {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  white-space: nowrap;
}

.dim-delta-pill.is-a {
  background-color: var(--agent-strategist-soft);
  color: var(--agent-strategist);
}

.dim-delta-pill.is-b {
  background-color: var(--agent-executor-soft);
  color: var(--agent-executor);
}

.dim-delta-pill.is-tie {
  background-color: var(--bg-surface);
  color: var(--ink-muted);
}

.dim-bars {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.dim-bar-row {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr) 58px;
  align-items: center;
  gap: 6px;
  font-size: 10.5px;
}

.dim-lane {
  color: var(--ink-muted);
  font-weight: 600;
}

.dim-track {
  height: 6px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-surface);
  overflow: hidden;
}

.dim-fill {
  height: 100%;
  border-radius: var(--radius-pill);
}

.dim-fill.is-a {
  background-color: var(--agent-strategist);
}

.dim-fill.is-b {
  background-color: var(--agent-executor);
}

.dim-val {
  text-align: right;
  color: var(--ink-primary);
  font-weight: 600;
}

.dim-sacrifice {
  font-size: 11px;
  color: var(--ink-secondary);
  line-height: 1.4;
}

@media (max-width: 1320px) {
  .directive-btn-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
