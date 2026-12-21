<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { gsap } from 'gsap'
import {
  Activity,
  Award,
  Bookmark,
  Check,
  Copy,
  FlaskConical,
  History,
  Play,
  Sliders,
  Sparkles,
} from 'lucide-vue-next'
import {
  usePlaygroundStore,
  type AgentExecutionEvent,
  type StrategyMetrics,
  type StrategyType,
} from '@/contracts'
import { STRATEGY_META_LIST } from '@/engine'
import PanelHeader from '@/components/ui/PanelHeader.vue'
import LabButton from '@/components/ui/LabButton.vue'
import EmptyState from '@/components/ui/EmptyState.vue'

const pStore = usePlaygroundStore()

const mainPaneRef = ref<HTMLElement | null>(null)
const inspectedStrategy = ref<StrategyType | null>(null)
const savedFeedbackId = ref<string | null>(null)

let gsapCtx: gsap.Context | null = null
let gsapMm: gsap.MatchMedia | null = null

const comparison = computed(() => pStore.currentComparison)
const results = computed<StrategyMetrics[]>(() => comparison.value?.results ?? [])

const bestMetric = computed<StrategyMetrics | null>(() => {
  if (!comparison.value || !comparison.value.best_strategy) return null
  return (
    comparison.value.results.find((r) => r.strategy === comparison.value!.best_strategy) ??
    null
  )
})

const activeTraceMetric = computed<StrategyMetrics | null>(() => {
  if (results.value.length === 0) return null
  if (inspectedStrategy.value) {
    const found = results.value.find((r) => r.strategy === inspectedStrategy.value)
    if (found) return found
  }
  return bestMetric.value ?? results.value[0] ?? null
})

const maxTimeMs = computed(() =>
  Math.max(1, ...results.value.map((r) => r.execution_time_ms))
)
const maxTokens = computed(() =>
  Math.max(1, ...results.value.map((r) => r.token_consumption))
)
const maxCost = computed(() =>
  Math.max(0.0001, ...results.value.map((r) => r.estimated_cost_usd))
)

function getStrategyColor(strategy: StrategyType): string {
  return (
    STRATEGY_META_LIST.find((m) => m.id === strategy)?.colorToken ??
    'var(--accent-primary)'
  )
}

function getStrategyLabel(strategy: StrategyType): string {
  const m = STRATEGY_META_LIST.find((item) => item.id === strategy)
  return m ? `${m.label} (${m.cnLabel})` : strategy
}

function isAlreadySaved(expId: string, strategy: StrategyType): boolean {
  const targetId = `best_${expId}_${strategy}`
  return pStore.savedBestStrategies.some((item) => item.id === targetId)
}

function handleSaveBest(expId: string, strategy: StrategyType) {
  pStore.saveBestStrategy(expId, strategy)
  savedFeedbackId.value = `${expId}:${strategy}`
  window.setTimeout(() => {
    savedFeedbackId.value = null
  }, 1800)
}

function formatTraceSummary(ev: AgentExecutionEvent): string {
  const p = (ev.payload ?? {}) as Record<string, unknown>
  switch (ev.type) {
    case 'execution.started':
      return `启动策略 ${String(p.strategy ?? '')}（预算 ${String(p.token_budget ?? '')} tok）`
    case 'agent.started':
      return `Wave ${String(p.wave ?? 1)} · 模型 ${String(p.model_id ?? '-')}`
    case 'agent.thinking':
      return `推理中（T=${String(p.temperature ?? '-')}）`
    case 'agent.tool.started':
      return `调用工具 ${String(p.tool_name ?? '')}`
    case 'agent.tool.completed':
      return `工具返回（${String(p.duration_ms ?? 0)}ms）`
    case 'agent.message':
      return typeof p.summary === 'string' ? p.summary : 'Agent 间消息移交'
    case 'agent.completed':
      return `完成 · ${String(p.tokens ?? 0)} tok · ${String(p.latency_ms ?? 0)}ms`
    case 'agent.failed':
      return typeof p.error === 'string' ? p.error : '节点失败'
    case 'execution.completed':
      return `运行完成 · 质量分 ${String(p.quality_score ?? '-')} · 耗时 ${String(p.execution_time_ms ?? 0)}ms`
    case 'execution.failed':
      return `运行受限结束 · 完成度 ${String(p.task_completion_pct ?? 0)}%`
    default:
      return ev.type
  }
}

function animateMetricBars() {
  if (!mainPaneRef.value) return
  gsapCtx?.revert()
  gsapMm?.revert()

  gsapMm = gsap.matchMedia()
  gsapMm.add('(prefers-reduced-motion: reduce)', () => {
    gsap.set(mainPaneRef.value!.querySelectorAll('.metric-bar-fill'), {
      scaleX: 1,
      transformOrigin: 'left center',
    })
  })
  gsapMm.add('(prefers-reduced-motion: no-preference)', () => {
    gsapCtx = gsap.context(() => {
      const fills = mainPaneRef.value!.querySelectorAll('.metric-bar-fill')
      if (fills.length > 0) {
        gsap.fromTo(
          fills,
          { scaleX: 0, transformOrigin: 'left center' },
          {
            scaleX: 1,
            duration: 0.36,
            stagger: 0.025,
            ease: 'power2.out',
          }
        )
      }
    }, mainPaneRef.value!)
  })
}

watch(
  () => comparison.value?.id,
  async (id) => {
    if (id) {
      inspectedStrategy.value = comparison.value?.best_strategy ?? results.value[0]?.strategy ?? null
      await nextTick()
      animateMetricBars()
    }
  }
)

onMounted(() => {
  if (comparison.value) {
    inspectedStrategy.value = comparison.value.best_strategy ?? results.value[0]?.strategy ?? null
    animateMetricBars()
  }
})

onUnmounted(() => {
  gsapCtx?.revert()
  gsapMm?.revert()
})
</script>

<template>
  <section class="strategy-lab" data-testid="strategy-lab-view">
    <!-- Left Rail: Strategy Selection & What-if Simulation Controls -->
    <aside class="strategy-rail">
      <PanelHeader title="策略配置与 What-if 模拟" :meta="`已选 ${pStore.selectedStrategies.length}/6`" />

      <!-- Pinned Primary Run Bar -->
      <div class="rail-pinned-cta">
        <LabButton
          variant="primary"
          size="md"
          class="full-width-btn"
          :disabled="pStore.strategyRunning || !pStore.strategyGoal.trim() || pStore.selectedStrategies.length < 2"
          data-testid="run-strategy-compare-btn"
          @click="pStore.runStrategyComparison()"
        >
          <Play :size="14" />
          <span>{{ pStore.strategyRunning ? '正在运行多策略对照...' : '开始多策略对比运行' }}</span>
        </LabButton>

        <div class="rail-engine-note">
          <span class="engine-dot" />
          <span>Mock Engine 真实事件流驱动 · 至少选择 2 种策略</span>
        </div>
      </div>

      <!-- Scrollable Configuration Body -->
      <div class="rail-scroll pane-scroll">
        <!-- Task Goal & Team -->
        <div class="rail-section">
          <label class="lab-field">
            <span class="lab-label">对比实验任务目标</span>
            <textarea
              :value="pStore.strategyGoal"
              rows="3"
              class="lab-textarea"
              placeholder="输入要在多种编排策略下进行对照测试的复杂目标"
              data-testid="strategy-goal-input"
              @input="pStore.setStrategyGoal(($event.target as HTMLTextAreaElement).value)"
            />
          </label>

          <label class="lab-field">
            <span class="lab-label">基准 Agent 团队</span>
            <select
              :value="pStore.strategyTeamId"
              class="lab-select"
              data-testid="strategy-team-select"
              @change="pStore.setStrategyTeamId(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="t in pStore.teams" :key="t.id" :value="t.id">
                {{ t.name }}（{{ t.member_ids.length }} 位成员）
              </option>
            </select>
          </label>
        </div>

        <!-- 6 Strategy Toggle Cards -->
        <div class="rail-section">
          <div class="section-label-row">
            <FlaskConical :size="13" class="section-icon" />
            <span>选择对比编排策略（2–6 种）</span>
          </div>

          <div class="strategy-toggle-list">
            <button
              v-for="meta in STRATEGY_META_LIST"
              :key="meta.id"
              type="button"
              class="strategy-toggle-card"
              :class="{ 'is-selected': pStore.selectedStrategies.includes(meta.id) }"
              :style="{ '--strat-color': meta.colorToken }"
              :data-testid="`strategy-toggle-${meta.id}`"
              @click="pStore.toggleStrategySelection(meta.id)"
            >
              <span class="strat-stripe" />
              <div class="strat-card-body">
                <div class="strat-card-head">
                  <span class="strat-name">{{ meta.label }}</span>
                  <span class="strat-cn">{{ meta.cnLabel }}</span>
                  <span
                    class="strat-check"
                    :class="{ 'is-on': pStore.selectedStrategies.includes(meta.id) }"
                  >
                    <Check v-if="pStore.selectedStrategies.includes(meta.id)" :size="11" />
                  </span>
                </div>
                <p class="strat-tagline">{{ meta.tagline }}</p>
              </div>
            </button>
          </div>
        </div>

        <!-- What-if Simulation Controls -->
        <div class="rail-section rail-section--last">
          <div class="section-label-row">
            <Sliders :size="13" class="section-icon" />
            <span>What-if 边界条件模拟</span>
          </div>

          <label class="lab-field">
            <div class="slider-head">
              <span class="lab-label">Token 预算上限</span>
              <span class="slider-val mono-num">{{ pStore.whatIfTokenBudget.toLocaleString() }} tok</span>
            </div>
            <input
              type="range"
              min="2000"
              max="20000"
              step="500"
              :value="pStore.whatIfTokenBudget"
              class="studio-range"
              data-testid="whatif-budget-range"
              @input="pStore.setWhatIfParams({ tokenBudget: Number(($event.target as HTMLInputElement).value) })"
            />
          </label>

          <label class="lab-field">
            <span class="lab-label">统一模型覆盖 (What-if Model)</span>
            <select
              :value="pStore.whatIfModelOverride"
              class="lab-select mono"
              data-testid="whatif-model-select"
              @change="pStore.setWhatIfParams({ modelOverride: ($event.target as HTMLSelectElement).value })"
            >
              <option value="default">沿用团队角色默认模型</option>
              <option value="mock-fast">mock-fast（低延迟 / 低成本）</option>
              <option value="mock-balanced">mock-balanced（均衡档位）</option>
              <option value="mock-strong">mock-strong（高质量 / 高成本）</option>
            </select>
          </label>

          <label class="lab-field">
            <div class="slider-head">
              <span class="lab-label">推理温度 (Temperature)</span>
              <span class="slider-val mono-num">{{ pStore.whatIfTemperature.toFixed(2) }}</span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              :value="pStore.whatIfTemperature"
              class="studio-range"
              data-testid="whatif-temp-range"
              @input="pStore.setWhatIfParams({ temperature: Number(($event.target as HTMLInputElement).value) })"
            />
          </label>
        </div>
      </div>
    </aside>

    <!-- Right Main Workspace: Charts, 7-Metric Table, Event Trace, History -->
    <div ref="mainPaneRef" class="strategy-main">
      <PanelHeader
        title="多策略评测与执行分析"
        :meta="comparison ? `${comparison.results.length} 种策略 · 预算 ${comparison.token_budget.toLocaleString()} tok` : '尚未运行对比'"
      >
        <template #actions>
          <span class="lab-pill mono">Mock Engine</span>
        </template>
      </PanelHeader>

      <div class="main-scroll pane-scroll">
        <!-- Empty State -->
        <div v-if="!comparison" class="empty-stage">
          <EmptyState
            title="运行你的第一次多策略对照实验"
            description="在左侧选择 2–6 种编排策略并设定 What-if 预算与模型参数，系统将基于统一 §7.1 运行事件流实测速度、Token、成本、完成率与质量得分。"
            action-label="立即运行默认 4 策略对比"
            @action="pStore.runStrategyComparison()"
          />
        </div>

        <template v-else>
          <!-- Recommended Best Strategy Callout -->
          <div
            v-if="bestMetric"
            class="best-banner"
            :style="{ '--best-color': getStrategyColor(bestMetric.strategy) }"
            data-testid="best-strategy-banner"
          >
            <div class="best-left">
              <div class="best-eyebrow">
                <Award :size="14" class="best-icon" />
                <span>综合推荐最佳策略</span>
                <span class="best-pill mono">{{ bestMetric.strategy.toUpperCase() }}</span>
              </div>
              <h2 class="best-title">{{ bestMetric.label }}</h2>
              <p class="best-summary">{{ bestMetric.summary }}</p>
            </div>

            <div class="best-right">
              <div class="best-stats">
                <div class="b-stat">
                  <span class="b-key">质量得分</span>
                  <span class="b-val mono-num">{{ bestMetric.quality_score }} / 100</span>
                </div>
                <div class="b-stat">
                  <span class="b-key">关键路径耗时</span>
                  <span class="b-val mono-num">{{ bestMetric.execution_time_ms }} ms</span>
                </div>
                <div class="b-stat">
                  <span class="b-key">Token 消耗</span>
                  <span class="b-val mono-num">{{ bestMetric.token_consumption.toLocaleString() }}</span>
                </div>
              </div>

              <LabButton
                variant="primary"
                size="sm"
                :disabled="isAlreadySaved(comparison.id, bestMetric.strategy)"
                data-testid="save-best-strategy-btn"
                @click="handleSaveBest(comparison.id, bestMetric.strategy)"
              >
                <Check v-if="isAlreadySaved(comparison.id, bestMetric.strategy) || savedFeedbackId === `${comparison.id}:${bestMetric.strategy}`" :size="13" />
                <Bookmark v-else :size="13" />
                <span>
                  {{
                    isAlreadySaved(comparison.id, bestMetric.strategy)
                      ? '已保存最佳策略'
                      : '保存最佳策略'
                  }}
                </span>
              </LabButton>
            </div>
          </div>

          <!-- Visual Metric Comparison Bar Charts (2x2 clean grid, NOT 3-equal-card) -->
          <div class="charts-grid" data-testid="strategy-metric-charts">
            <div class="chart-panel">
              <div class="chart-head">
                <span class="chart-title">Execution Time (关键路径耗时)</span>
                <span class="chart-unit mono">ms · 越低越快</span>
              </div>
              <div class="bars-stack">
                <div v-for="r in results" :key="`t-${r.strategy}`" class="bar-row">
                  <span class="bar-label mono">{{ r.strategy }}</span>
                  <div class="bar-track">
                    <div
                      class="metric-bar-fill"
                      :style="{
                        width: `${Math.max(8, Math.round((r.execution_time_ms / maxTimeMs) * 100))}%`,
                        backgroundColor: getStrategyColor(r.strategy),
                      }"
                    />
                  </div>
                  <span class="bar-num mono-num">{{ r.execution_time_ms }}ms</span>
                </div>
              </div>
            </div>

            <div class="chart-panel">
              <div class="chart-head">
                <span class="chart-title">Token Consumption (总消耗)</span>
                <span class="chart-unit mono">tokens · 越低越省</span>
              </div>
              <div class="bars-stack">
                <div v-for="r in results" :key="`tok-${r.strategy}`" class="bar-row">
                  <span class="bar-label mono">{{ r.strategy }}</span>
                  <div class="bar-track">
                    <div
                      class="metric-bar-fill"
                      :style="{
                        width: `${Math.max(8, Math.round((r.token_consumption / maxTokens) * 100))}%`,
                        backgroundColor: getStrategyColor(r.strategy),
                      }"
                    />
                  </div>
                  <span class="bar-num mono-num">{{ r.token_consumption.toLocaleString() }}</span>
                </div>
              </div>
            </div>

            <div class="chart-panel">
              <div class="chart-head">
                <span class="chart-title">Quality Score (综合质量分)</span>
                <span class="chart-unit mono">0–100 · 越高越佳</span>
              </div>
              <div class="bars-stack">
                <div v-for="r in results" :key="`q-${r.strategy}`" class="bar-row">
                  <span class="bar-label mono">{{ r.strategy }}</span>
                  <div class="bar-track">
                    <div
                      class="metric-bar-fill"
                      :style="{
                        width: `${r.quality_score}%`,
                        backgroundColor: getStrategyColor(r.strategy),
                      }"
                    />
                  </div>
                  <span class="bar-num mono-num">{{ r.quality_score }}</span>
                </div>
              </div>
            </div>

            <div class="chart-panel">
              <div class="chart-head">
                <span class="chart-title">Estimated Cost (估算成本)</span>
                <span class="chart-unit mono">USD · 示例单价估算</span>
              </div>
              <div class="bars-stack">
                <div v-for="r in results" :key="`c-${r.strategy}`" class="bar-row">
                  <span class="bar-label mono">{{ r.strategy }}</span>
                  <div class="bar-track">
                    <div
                      class="metric-bar-fill"
                      :style="{
                        width: `${Math.max(8, Math.round((r.estimated_cost_usd / maxCost) * 100))}%`,
                        backgroundColor: getStrategyColor(r.strategy),
                      }"
                    />
                  </div>
                  <span class="bar-num mono-num">${{ r.estimated_cost_usd.toFixed(4) }}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- Complete 7-Metric Comparison Table -->
          <div class="matrix-section">
            <div class="section-head-bar">
              <Sparkles :size="14" class="section-icon" />
              <h3>全量 7 维实测指标矩阵</h3>
              <span class="section-sub">点击任一策略行查看对应的 §7.1 真实执行事件轨迹</span>
            </div>

            <div class="table-scroll">
              <table class="metrics-table" data-testid="strategy-metrics-table">
                <thead>
                  <tr>
                    <th>策略</th>
                    <th>状态</th>
                    <th class="num">耗时 (ms)</th>
                    <th class="num">Token</th>
                    <th class="num">估算成本</th>
                    <th class="num">完成率</th>
                    <th class="num">质量分</th>
                    <th class="num">调用数</th>
                    <th class="num">错误率</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="r in results"
                    :key="r.run_id"
                    class="metric-row"
                    :class="{
                      'is-active': activeTraceMetric?.strategy === r.strategy,
                      'is-best': comparison.best_strategy === r.strategy,
                    }"
                    @click="inspectedStrategy = r.strategy"
                  >
                    <td class="strat-col">
                      <span
                        class="strat-dot"
                        :style="{ backgroundColor: getStrategyColor(r.strategy) }"
                      />
                      <span class="strat-col-text">{{ r.label }}</span>
                    </td>
                    <td>
                      <span
                        class="status-chip mono"
                        :class="r.status === 'completed' ? 'is-ok' : 'is-fail'"
                      >
                        {{ r.status === 'completed' ? '完成' : '超限/失败' }}
                      </span>
                    </td>
                    <td class="num mono-num">{{ r.execution_time_ms }}</td>
                    <td class="num mono-num">{{ r.token_consumption.toLocaleString() }}</td>
                    <td class="num mono-num">${{ r.estimated_cost_usd.toFixed(5) }}</td>
                    <td class="num mono-num">{{ r.task_completion_pct }}%</td>
                    <td class="num mono-num strong-num">{{ r.quality_score }}</td>
                    <td class="num mono-num">{{ r.agent_calls }}</td>
                    <td class="num mono-num" :class="{ 'is-warn': r.error_rate_pct > 0 }">
                      {{ r.error_rate_pct }}%
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <!-- Real §7.1 Execution Event Trace Inspector -->
          <div v-if="activeTraceMetric" class="trace-section" data-testid="strategy-trace-panel">
            <div class="section-head-bar">
              <Activity :size="14" class="section-icon" />
              <h3>执行事件轨迹（{{ activeTraceMetric.label }}）</h3>
              <div class="trace-tabs">
                <button
                  v-for="r in results"
                  :key="`tab-${r.strategy}`"
                  type="button"
                  class="trace-tab mono"
                  :class="{ 'is-active': activeTraceMetric.strategy === r.strategy }"
                  @click="inspectedStrategy = r.strategy"
                >
                  {{ r.strategy }}
                </button>
              </div>
            </div>

            <div class="trace-list">
              <div
                v-for="ev in activeTraceMetric.events"
                :key="`${activeTraceMetric.run_id}-${ev.seq}`"
                class="trace-row"
              >
                <span class="tr-seq mono-num">#{{ String(ev.seq).padStart(2, '0') }}</span>
                <span
                  class="tr-type mono"
                  :class="{
                    'is-err': ev.type === 'agent.failed' || ev.type === 'execution.failed',
                    'is-ok': ev.type === 'agent.completed' || ev.type === 'execution.completed',
                    'is-msg': ev.type === 'agent.message',
                  }"
                >
                  {{ ev.type }}
                </span>
                <span class="tr-agent mono">{{ ev.agent_id ?? 'system' }}</span>
                <span class="tr-summary">{{ formatTraceSummary(ev) }}</span>
              </div>
            </div>
          </div>

          <!-- Bottom Asymmetric Split: Experiment History & Saved Best Strategies -->
          <div class="history-split">
            <div class="history-panel">
              <div class="section-head-bar">
                <History :size="14" class="section-icon" />
                <h3>对比实验历史（支持 What-if 克隆）</h3>
              </div>

              <div v-if="pStore.strategyHistory.length === 0" class="muted-empty">
                暂无历史对比记录。
              </div>
              <div v-else class="history-list">
                <div
                  v-for="exp in pStore.strategyHistory"
                  :key="exp.id"
                  class="history-item"
                >
                  <div class="hist-info">
                    <span class="hist-goal">{{ exp.goal }}</span>
                    <span class="hist-meta mono-num">
                      {{ exp.results.length }} 策略 · 预算 {{ exp.token_budget }} · 推荐 {{ exp.best_strategy ?? '-' }}
                    </span>
                  </div>
                  <LabButton
                    variant="secondary"
                    size="sm"
                    @click="pStore.cloneExperimentForWhatIf(exp.id)"
                  >
                    <Copy :size="12" />
                    <span>克隆 What-if</span>
                  </LabButton>
                </div>
              </div>
            </div>

            <div class="history-panel">
              <div class="section-head-bar">
                <Bookmark :size="14" class="section-icon" />
                <h3>已保存的最佳策略配方</h3>
              </div>

              <div v-if="pStore.savedBestStrategies.length === 0" class="muted-empty">
                在上方点击「保存最佳策略」即可将配方收藏至此并解锁 Optimizer 成就。
              </div>
              <div v-else class="history-list">
                <div
                  v-for="saved in pStore.savedBestStrategies"
                  :key="saved.id"
                  class="history-item"
                >
                  <div class="hist-info">
                    <div class="saved-head">
                      <span
                        class="strat-dot"
                        :style="{ backgroundColor: getStrategyColor(saved.strategy) }"
                      />
                      <span class="saved-strat">{{ getStrategyLabel(saved.strategy) }}</span>
                    </div>
                    <span class="hist-goal">{{ saved.goal }}</span>
                    <span class="hist-meta mono-num">
                      质量 {{ saved.score }} · {{ saved.time_ms }}ms · {{ saved.tokens.toLocaleString() }} tok
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </template>
      </div>
    </div>
  </section>
</template>

<style scoped>
.strategy-lab {
  display: grid;
  grid-template-columns: 330px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

.strategy-rail {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-panel);
  border-right: 1px solid var(--border-subtle);
}

.rail-pinned-cta {
  padding: 12px 14px;
  border-bottom: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex-shrink: 0;
}

.full-width-btn {
  width: 100%;
}

.rail-engine-note {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--ink-secondary);
}

.engine-dot {
  width: 6px;
  height: 6px;
  border-radius: var(--radius-full);
  background-color: var(--status-completed);
  flex-shrink: 0;
}

.rail-scroll {
  flex: 1;
  padding: 0 14px 20px;
}

.rail-section {
  padding: 14px 0;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.rail-section--last {
  border-bottom: none;
}

.section-label-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-primary);
}

.section-icon {
  color: var(--accent-primary);
  flex-shrink: 0;
}

.strategy-toggle-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.strategy-toggle-card {
  position: relative;
  display: flex;
  align-items: stretch;
  text-align: left;
  padding: 0;
  border-radius: var(--radius-panel);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  overflow: hidden;
  transition:
    border-color var(--transition-fast),
    background-color var(--transition-fast);
}

.strategy-toggle-card:hover {
  border-color: var(--border-active);
}

.strategy-toggle-card.is-selected {
  border-color: var(--accent-border);
  box-shadow: var(--shadow-card);
}

.strat-stripe {
  width: 4px;
  flex-shrink: 0;
  background-color: var(--strat-color);
  opacity: 0.45;
}

.strategy-toggle-card.is-selected .strat-stripe {
  opacity: 1;
}

.strat-card-body {
  flex: 1;
  min-width: 0;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.strat-card-head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.strat-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.strat-cn {
  font-size: 11.5px;
  color: var(--ink-secondary);
}

.strat-check {
  margin-left: auto;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  border: 1px solid var(--border-button);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ink-on-accent);
  background-color: transparent;
}

.strat-check.is-on {
  background-color: var(--accent-primary);
  border-color: var(--accent-primary);
}

.strat-tagline {
  font-size: 11.5px;
  color: var(--ink-muted);
  line-height: 1.4;
}

.slider-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.slider-val {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-primary);
}

.studio-range {
  width: 100%;
  accent-color: var(--accent-primary);
  cursor: pointer;
}

/* Right Main Workspace */
.strategy-main {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

.main-scroll {
  flex: 1;
  padding: 16px 18px 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.empty-stage {
  padding: 36px 24px;
}

/* Best Strategy Banner */
.best-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 16px;
  border-radius: var(--radius-card);
  border: 1px solid var(--border-subtle);
  border-left: 4px solid var(--best-color);
  background-color: var(--bg-surface);
  box-shadow: var(--shadow-card);
  flex-wrap: wrap;
}

.best-left {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1;
}

.best-eyebrow {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.best-icon {
  color: var(--best-color);
}

.best-pill {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background-color: var(--accent-tint);
  color: var(--accent-primary);
}

.best-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--ink-primary);
}

.best-summary {
  font-size: 12.5px;
  color: var(--ink-secondary);
  line-height: 1.45;
}

.best-right {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-shrink: 0;
}

.best-stats {
  display: flex;
  align-items: center;
  gap: 14px;
}

.b-stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.b-key {
  font-size: 11px;
  color: var(--ink-muted);
}

.b-val {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-primary);
}

/* 2x2 Metric Charts Grid */
.charts-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.chart-panel {
  padding: 12px 14px;
  border-radius: var(--radius-card);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  box-shadow: var(--shadow-card);
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.chart-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.chart-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.chart-unit {
  font-size: 11px;
  color: var(--ink-muted);
}

.bars-stack {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.bar-row {
  display: grid;
  grid-template-columns: 82px minmax(0, 1fr) 68px;
  gap: 8px;
  align-items: center;
}

.bar-label {
  font-size: 11.5px;
  color: var(--ink-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bar-track {
  height: 9px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-well);
  overflow: hidden;
}

.metric-bar-fill {
  height: 100%;
  border-radius: var(--radius-pill);
}

.bar-num {
  text-align: right;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

/* 7-Metric Table */
.matrix-section,
.trace-section,
.history-panel {
  border-radius: var(--radius-card);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  box-shadow: var(--shadow-card);
  overflow: hidden;
}

.section-head-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--border-subtle);
  background-color: var(--bg-panel);
  flex-wrap: wrap;
}

.section-head-bar h3 {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.section-sub {
  font-size: 11.5px;
  color: var(--ink-muted);
  margin-left: auto;
}

.table-scroll {
  overflow-x: auto;
}

.metrics-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.metrics-table th {
  text-align: left;
  padding: 8px 12px;
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-muted);
  border-bottom: 1px solid var(--border-subtle);
  white-space: nowrap;
}

.metrics-table th.num,
.metrics-table td.num {
  text-align: right;
}

.metric-row {
  cursor: pointer;
  border-bottom: 1px solid var(--border-subtle);
  transition: background-color var(--transition-fast);
}

.metric-row:last-child {
  border-bottom: none;
}

.metric-row:hover {
  background-color: var(--bg-well);
}

.metric-row.is-active {
  background-color: var(--accent-tint);
}

.metrics-table td {
  padding: 9px 12px;
  color: var(--ink-primary);
  white-space: nowrap;
}

.strat-col {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
}

.strat-dot {
  width: 8px;
  height: 8px;
  border-radius: var(--radius-full);
  flex-shrink: 0;
}

.strong-num {
  font-weight: 700;
}

.is-warn {
  color: var(--status-failed);
}

.status-chip {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  font-weight: 500;
}

.status-chip.is-ok {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.status-chip.is-fail {
  background-color: var(--status-failed-tint);
  color: var(--status-failed);
}

/* Trace Inspector */
.trace-tabs {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.trace-tab {
  height: 24px;
  padding: 0 8px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  color: var(--ink-secondary);
  font-size: 11px;
}

.trace-tab.is-active {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--accent-primary);
  font-weight: 600;
}

.trace-list {
  max-height: 210px;
  overflow-y: auto;
  background-color: var(--bg-well);
}

.trace-row {
  display: grid;
  grid-template-columns: 36px 146px 128px minmax(0, 1fr);
  gap: 8px;
  align-items: center;
  padding: 6px 14px;
  border-bottom: 1px solid var(--border-subtle);
  font-size: 11.5px;
}

.trace-row:last-child {
  border-bottom: none;
}

.tr-seq {
  color: var(--ink-muted);
}

.tr-type {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  color: var(--ink-secondary);
  width: fit-content;
}

.tr-type.is-ok {
  color: var(--status-completed);
  background-color: var(--status-completed-tint);
}

.tr-type.is-err {
  color: var(--status-failed);
  background-color: var(--status-failed-tint);
}

.tr-type.is-msg {
  color: var(--accent-primary);
  background-color: var(--accent-tint);
}

.tr-agent {
  color: var(--ink-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tr-summary {
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* History & Saved Split */
.history-split {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  gap: 12px;
}

.muted-empty {
  padding: 14px;
  font-size: 12px;
  color: var(--ink-muted);
}

.history-list {
  display: flex;
  flex-direction: column;
}

.history-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--border-subtle);
}

.history-item:last-child {
  border-bottom: none;
}

.hist-info {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.saved-head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.saved-strat {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-primary);
}

.hist-goal {
  font-size: 12px;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hist-meta {
  font-size: 11px;
  color: var(--ink-muted);
}

@media (max-width: 1360px) {
  .strategy-lab {
    grid-template-columns: 304px minmax(0, 1fr);
  }
}

@media (max-width: 1120px) {
  .charts-grid,
  .history-split {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
