<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Play,
  Pause,
  StepForward,
  RotateCcw,
  RefreshCw,
  ArrowRight,
  Cpu,
  Users,
  Sliders,
  Clock,
  KeyRound,
  CheckCircle2,
  AlertCircle,
} from 'lucide-vue-next'
import {
  useLabStore,
  type AgentSpec,
  type DagPacket,
  type ModelSpec,
  type RoutingPolicy,
  type TaskNode,
  type TaskStatus,
} from '@/contracts'
import DagCanvas from '@/components/dag/DagCanvas.vue'
import { computeDagLayout } from '@/components/dag/dagLayout'
import PanelHeader from '@/components/ui/PanelHeader.vue'
import LabButton from '@/components/ui/LabButton.vue'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import { VALID_TASK_TYPES } from '@/components/decomposition/planValidator'

const store = useLabStore()

const configTab = ref<'agents' | 'models'>('agents')

const POLICY_OPTIONS: Array<{
  value: RoutingPolicy
  label: string
  hint: string
}> = [
  {
    value: 'balanced',
    label: '均衡',
    hint: '按任务类型与复杂度折中质量、速度与估算成本。',
  },
  {
    value: 'quality',
    label: '质量优先',
    hint: '优先为复杂分析、编码与审校分配强能力模型。',
  },
  {
    value: 'cost',
    label: '成本优先',
    hint: '在可用模型中优先选择单位 Token 成本最低的档位。',
  },
  {
    value: 'speed',
    label: '速度优先',
    hint: '优先分配低延迟快速模型以压缩关键路径耗时。',
  },
]

const SPEED_OPTIONS = [0.5, 1, 2, 4] as const

const TASK_TYPE_LABELS: Record<string, string> = {
  research: '调研',
  code: '编码',
  analysis: '分析',
  writing: '撰写',
  review: '审校',
  planning: '规划',
}

const COMPLEXITY_LABELS: Record<string, string> = {
  low: '低复杂度',
  medium: '中复杂度',
  high: '高复杂度',
}

const SPEED_TIER_LABELS: Record<ModelSpec['speed_tier'], string> = {
  fast: '快速',
  medium: '中等',
  slow: '较慢',
}

const QUALITY_TIER_LABELS: Record<ModelSpec['quality_tier'], string> = {
  standard: '标准',
  high: '高质量',
  frontier: '旗舰',
}

const RUN_STATUS_LABELS: Record<string, string> = {
  idle: '未启动',
  running: '调度运行中',
  paused: '已暂停',
  completed: '已完成',
  failed: '存在失败',
}

const currentTasks = computed<TaskNode[]>(() => store.currentPlan?.tasks ?? [])

const layoutInfo = computed(() => computeDagLayout(currentTasks.value))

const activePolicyMeta = computed(
  () =>
    POLICY_OPTIONS.find((p) => p.value === store.routingPolicy) ??
    POLICY_OPTIONS[0]!
)

function getTaskStatus(taskId: string): TaskStatus {
  return store.taskStates[taskId]?.status ?? 'pending'
}

function getWaitingOn(taskId: string): string[] {
  return store.taskStates[taskId]?.waiting_on ?? []
}

function getResolvedAgent(task: TaskNode): string {
  return store.taskStates[task.id]?.agent_id || task.agent_id
}

function getResolvedModel(task: TaskNode): string {
  return store.taskStates[task.id]?.model_id || task.model_id
}

const failedTaskIds = computed(() =>
  currentTasks.value
    .filter((t) => getTaskStatus(t.id) === 'failed')
    .map((t) => t.id)
)

const runningCount = computed(
  () =>
    currentTasks.value.filter((t) => getTaskStatus(t.id) === 'running').length
)

const waitingCount = computed(
  () =>
    currentTasks.value.filter(
      (t) =>
        getTaskStatus(t.id) === 'waiting' || getWaitingOn(t.id).length > 0
    ).length
)

const completedCount = computed(
  () =>
    currentTasks.value.filter((t) => getTaskStatus(t.id) === 'completed').length
)

const parallelStageCount = computed(
  () => layoutInfo.value.lanes.filter((lane) => lane.parallelCount > 1).length
)

const activePackets = computed<DagPacket[]>(() => {
  if (store.runStatus === 'idle') return []
  const packets: DagPacket[] = []
  for (const task of currentTasks.value) {
    const status = getTaskStatus(task.id)
    if (status !== 'running' && status !== 'ready' && status !== 'retrying') {
      continue
    }
    for (const dep of task.depends_on) {
      if (getTaskStatus(dep) === 'completed') {
        packets.push({
          id: `sched-pkt-${dep}-${task.id}`,
          fromTaskId: dep,
          toTaskId: task.id,
          status: status === 'retrying' ? 'retry' : 'active',
        })
      }
    }
  }
  return packets
})

function handleSelectPolicy(policy: RoutingPolicy) {
  store.setRoutingPolicy(policy)
  store.recomputeRouting()
  store.recordAction('route_compared', { policy })
}

function handleToggleAgentEnabled(agent: AgentSpec) {
  store.updateAgent(agent.id, { enabled: !agent.enabled })
  store.recomputeRouting()
  store.recordAction('route_compared', { agent_id: agent.id, enabled: !agent.enabled })
}

function handleToggleAgentSpecialty(
  agent: AgentSpec,
  taskType: (typeof VALID_TASK_TYPES)[number]
) {
  const exists = agent.specialties.includes(taskType)
  const nextSpecialties = exists
    ? agent.specialties.filter((t) => t !== taskType)
    : [...agent.specialties, taskType]
  store.updateAgent(agent.id, { specialties: nextSpecialties })
  store.recomputeRouting()
  store.recordAction('route_compared', { agent_id: agent.id })
}

function handleToggleAgentModel(agent: AgentSpec, modelId: string) {
  const exists = agent.allowed_models.includes(modelId)
  const nextModels = exists
    ? agent.allowed_models.filter((m) => m !== modelId)
    : [...agent.allowed_models, modelId]
  store.updateAgent(agent.id, { allowed_models: nextModels })
  store.recomputeRouting()
  store.recordAction('route_compared', { agent_id: agent.id, model_id: modelId })
}

function handleToggleModelEnabled(model: ModelSpec) {
  const currentlyEnabled = model.enabled !== false
  store.updateModel(model.id, { enabled: !currentlyEnabled })
  store.recomputeRouting()
  store.recordAction('route_compared', { model_id: model.id })
}

function handleModelPriceChange(
  model: ModelSpec,
  field: 'input_cost_per_1m_usd' | 'output_cost_per_1m_usd',
  event: Event
) {
  const raw = (event.target as HTMLInputElement).value
  const parsed = Number.parseFloat(raw)
  if (!Number.isFinite(parsed) || parsed < 0) return
  store.updateModel(model.id, { [field]: parsed })
  store.recomputeRouting()
  store.recordAction('route_compared', { model_id: model.id, field })
}

function handleStart() {
  if (currentTasks.value.length === 0) return
  store.recomputeRouting()
  store.startRun()
}

function handlePauseOrResume() {
  if (store.runStatus === 'running') {
    store.pauseRun()
  } else if (store.runStatus === 'paused') {
    store.resumeRun()
  }
}

function handleStep() {
  if (currentTasks.value.length === 0) return
  store.stepRun()
  store.recordAction('step_executed')
}

function handleRetryFailed() {
  const selectedIsFailed =
    store.selectedTaskId && failedTaskIds.value.includes(store.selectedTaskId)
  const targetId = selectedIsFailed
    ? store.selectedTaskId
    : failedTaskIds.value[0]
  if (targetId) {
    store.retryTask(targetId)
  }
}

function handleReset() {
  store.resetRun()
}

function formatContextWindow(tokens?: number): string {
  if (!tokens) return '-'
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}K`
  return `${tokens}`
}
</script>

<template>
  <section class="scheduler-lab">
    <!-- Left Rail: Routing Policy, Agents & Models -->
    <aside class="sched-rail sched-rail--left">
      <PanelHeader title="策略、Agent 与模型" :meta="`${store.agents.filter((a) => a.enabled).length}/${store.agents.length} 启用`" />

      <!-- Routing Policy Selector (Always Visible) -->
      <div class="policy-section">
        <div class="section-label-row">
          <Sliders :size="13" class="section-icon" />
          <span>路由策略</span>
        </div>

        <div class="policy-segmented" role="radiogroup" aria-label="路由策略">
          <button
            v-for="opt in POLICY_OPTIONS"
            :key="opt.value"
            type="button"
            role="radio"
            class="policy-btn"
            :class="{ 'is-active': store.routingPolicy === opt.value }"
            :aria-checked="store.routingPolicy === opt.value"
            @click="handleSelectPolicy(opt.value)"
          >
            {{ opt.label }}
          </button>
        </div>

        <p class="policy-hint">{{ activePolicyMeta.hint }}</p>
      </div>

      <!-- Sub-tabs: Agents vs Models -->
      <div class="subtabs-bar" role="tablist" aria-label="资源配置标签">
        <button
          type="button"
          role="tab"
          class="subtab-btn"
          :class="{ 'is-active': configTab === 'agents' }"
          :aria-selected="configTab === 'agents'"
          @click="configTab = 'agents'"
        >
          <Users :size="13" />
          <span>Agent 配置 ({{ store.agents.length }})</span>
        </button>
        <button
          type="button"
          role="tab"
          class="subtab-btn"
          :class="{ 'is-active': configTab === 'models' }"
          :aria-selected="configTab === 'models'"
          @click="configTab = 'models'"
        >
          <Cpu :size="13" />
          <span>模型配置 ({{ store.models.length }})</span>
        </button>
      </div>

      <!-- Agent Config List -->
      <div v-if="configTab === 'agents'" class="config-scroll pane-scroll">
        <div
          v-for="agent in store.agents"
          :key="agent.id"
          class="config-item"
          :class="{ 'is-disabled': !agent.enabled }"
        >
          <div class="config-item__head">
            <div class="config-item__title-wrap">
              <span class="config-item__name">{{ agent.name }}</span>
              <span class="config-item__role">{{ agent.role }}</span>
            </div>

            <button
              type="button"
              class="toggle-pill"
              :class="{ 'is-on': agent.enabled }"
              :aria-pressed="agent.enabled"
              @click="handleToggleAgentEnabled(agent)"
            >
              <span class="toggle-pill__dot" />
              <span>{{ agent.enabled ? '已启用' : '已禁用' }}</span>
            </button>
          </div>

          <p class="config-item__desc">{{ agent.description }}</p>

          <div class="config-block">
            <span class="config-block__label">擅长任务类型</span>
            <div class="chip-grid">
              <button
                v-for="tt in VALID_TASK_TYPES"
                :key="tt"
                type="button"
                class="toggle-chip"
                :class="{ 'is-selected': agent.specialties.includes(tt) }"
                @click="handleToggleAgentSpecialty(agent, tt)"
              >
                {{ TASK_TYPE_LABELS[tt] }}
              </button>
            </div>
          </div>

          <div class="config-block">
            <span class="config-block__label">允许调用模型</span>
            <div class="chip-grid">
              <button
                v-for="model in store.models"
                :key="model.id"
                type="button"
                class="toggle-chip mono"
                :class="{
                  'is-selected': agent.allowed_models.includes(model.id),
                }"
                @click="handleToggleAgentModel(agent, model.id)"
              >
                {{ model.id }}
              </button>
            </div>
            <p
              v-if="agent.enabled && agent.allowed_models.length === 0"
              class="lab-error-text"
            >
              未勾选可用模型，路由器将回退至全局可用模型。
            </p>
          </div>
        </div>
      </div>

      <!-- Model Config List -->
      <div v-else class="config-scroll pane-scroll">
        <div
          v-for="model in store.models"
          :key="model.id"
          class="config-item"
          :class="{ 'is-disabled': model.enabled === false }"
        >
          <div class="config-item__head">
            <div class="config-item__title-wrap">
              <span class="config-item__name">{{ model.name }}</span>
              <span class="config-item__id mono">{{ model.id }}</span>
            </div>

            <button
              type="button"
              class="toggle-pill"
              :class="{ 'is-on': model.enabled !== false }"
              :aria-pressed="model.enabled !== false"
              @click="handleToggleModelEnabled(model)"
            >
              <span class="toggle-pill__dot" />
              <span>{{ model.enabled !== false ? '可用' : '停用' }}</span>
            </button>
          </div>

          <div class="model-meta-row">
            <span class="meta-tag mono">{{ model.provider }}</span>
            <span class="meta-tag">
              速度 {{ SPEED_TIER_LABELS[model.speed_tier] }}
            </span>
            <span class="meta-tag">
              能力 {{ QUALITY_TIER_LABELS[model.quality_tier] }}
            </span>
            <span v-if="model.context_window" class="meta-tag mono-num">
              {{ formatContextWindow(model.context_window) }} ctx
            </span>
          </div>

          <div class="model-key-row">
            <span
              class="key-badge"
              :class="
                !model.requires_api_key
                  ? 'key-badge--local'
                  : model.configured
                    ? 'key-badge--ready'
                    : 'key-badge--missing'
              "
            >
              <CheckCircle2 v-if="!model.requires_api_key || model.configured" :size="12" />
              <KeyRound v-else :size="12" />
              <span>
                {{
                  !model.requires_api_key
                    ? '无需 API Key（内置 Mock）'
                    : model.configured
                      ? '后端已配置 Key'
                      : '需后端环境变量 Key（缺省自动回退 Mock）'
                }}
              </span>
            </span>
          </div>

          <div class="pricing-box">
            <div class="pricing-box__head">
              <span class="config-block__label">单价 ($ / 1M tokens)</span>
              <span class="pricing-note-tag">
                {{ model.pricing_note || '示例配置，可修改' }}
              </span>
            </div>
            <div class="pricing-inputs">
              <label class="price-field">
                <span>输入</span>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  class="price-input mono-num"
                  :value="model.input_cost_per_1m_usd"
                  @change="
                    handleModelPriceChange(
                      model,
                      'input_cost_per_1m_usd',
                      $event
                    )
                  "
                />
              </label>
              <label class="price-field">
                <span>输出</span>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  class="price-input mono-num"
                  :value="model.output_cost_per_1m_usd"
                  @change="
                    handleModelPriceChange(
                      model,
                      'output_cost_per_1m_usd',
                      $event
                    )
                  "
                />
              </label>
            </div>
          </div>
        </div>
      </div>
    </aside>

    <!-- Center Pane: Run Transport Bar & Live Scheduling DAG -->
    <section class="sched-center">
      <PanelHeader
        title="并行与依赖调度视图"
        :meta="`${RUN_STATUS_LABELS[store.runStatus] ?? store.runStatus} · ${layoutInfo.lanes.length} 阶段 (${parallelStageCount} 并行波次)`"
      >
        <template #actions>
          <LabButton
            size="sm"
            variant="secondary"
            @click="store.setActiveModule('execution')"
          >
            <span>前往执行可视化</span>
            <ArrowRight :size="13" />
          </LabButton>
        </template>
      </PanelHeader>

      <!-- Run Control Transport Strip -->
      <div class="transport-bar">
        <div class="transport-controls">
          <LabButton
            variant="primary"
            size="sm"
            :disabled="
              store.runStatus === 'running' || currentTasks.length === 0
            "
            @click="handleStart"
          >
            <Play :size="13" />
            <span>开始</span>
          </LabButton>

          <LabButton
            variant="secondary"
            size="sm"
            :disabled="
              store.runStatus !== 'running' && store.runStatus !== 'paused'
            "
            @click="handlePauseOrResume"
          >
            <Play v-if="store.runStatus === 'paused'" :size="13" />
            <Pause v-else :size="13" />
            <span>{{ store.runStatus === 'paused' ? '继续' : '暂停' }}</span>
          </LabButton>

          <LabButton
            variant="secondary"
            size="sm"
            :disabled="currentTasks.length === 0"
            @click="handleStep"
          >
            <StepForward :size="13" />
            <span>单步</span>
          </LabButton>

          <LabButton
            variant="danger"
            size="sm"
            :disabled="failedTaskIds.length === 0"
            @click="handleRetryFailed"
          >
            <RefreshCw :size="13" />
            <span>
              重试失败任务{{
                failedTaskIds.length > 0 ? ` (${failedTaskIds.length})` : ''
              }}
            </span>
          </LabButton>

          <LabButton variant="ghost" size="sm" @click="handleReset">
            <RotateCcw :size="13" />
            <span>重置</span>
          </LabButton>
        </div>

        <div class="speed-group" role="group" aria-label="调度执行速度">
          <span class="speed-label">倍速</span>
          <button
            v-for="spd in SPEED_OPTIONS"
            :key="spd"
            type="button"
            class="speed-btn mono-num"
            :class="{ 'is-active': store.speed === spd }"
            @click="store.setSpeed(spd)"
          >
            {{ spd }}×
          </button>
        </div>
      </div>

      <!-- Live Telemetry & Visual Semantics Strip -->
      <div class="sched-telemetry-strip">
        <div class="telemetry-stats">
          <span class="stat-item">
            <span class="stat-label">运行中</span>
            <span class="stat-value stat-value--running mono-num">
              {{ runningCount }}
            </span>
          </span>
          <span class="stat-item">
            <span class="stat-label">等待依赖</span>
            <span class="stat-value stat-value--waiting mono-num">
              {{ waitingCount }}
            </span>
          </span>
          <span class="stat-item">
            <span class="stat-label">已完成</span>
            <span class="stat-value stat-value--done mono-num">
              {{ completedCount }}/{{ currentTasks.length }}
            </span>
          </span>
          <span class="stat-item">
            <span class="stat-label">最大并行度</span>
            <span class="stat-value mono-num">
              {{ store.metrics.maxParallelism }}
            </span>
          </span>
        </div>

        <div class="legend-inline">
          <span class="legend-chip">
            <span class="legend-swatch legend-swatch--active" />
            <span>并行/活跃流</span>
          </span>
          <span class="legend-chip">
            <span class="legend-swatch legend-swatch--serial" />
            <span>串行依赖</span>
          </span>
          <span class="legend-chip">
            <span class="legend-swatch legend-swatch--waiting" />
            <span>依赖等待</span>
          </span>
        </div>
      </div>

      <!-- Readonly Parallel-Lane DAG Canvas -->
      <div class="sched-canvas-wrap">
        <DagCanvas
          v-if="currentTasks.length > 0"
          :key="store.currentPlan?.plan_id ?? 'sched-empty'"
          :tasks="currentTasks"
          :readonly="true"
          :selected-task-id="store.selectedTaskId"
          :task-states="store.taskStates"
          :active-packets="activePackets"
          :is-paused="store.runStatus === 'paused'"
          :speed="store.speed"
          :show-parallel-lanes="true"
          @select-task="store.selectTask($event)"
        />
        <div v-else class="center-empty">
          <EmptyState
            title="暂无可调度的任务计划"
            description="请先前往任务拆解实验室生成或加载一个任务 DAG，再在此配置路由策略并运行调度。"
            action-label="前往任务拆解"
            @action="store.setActiveModule('decomposition')"
          />
        </div>
      </div>
    </section>

    <!-- Right Rail: Per-Task Routing Assignments & Rationales -->
    <aside class="sched-rail sched-rail--right">
      <PanelHeader
        title="任务路由分配与理由"
        :meta="`策略: ${activePolicyMeta.label}`"
      />

      <div v-if="currentTasks.length > 0" class="route-list pane-scroll">
        <div
          v-for="task in currentTasks"
          :key="task.id"
          class="route-row"
          :class="{ 'is-selected': store.selectedTaskId === task.id }"
          @click="store.selectTask(task.id)"
        >
          <div class="route-row__top">
            <div class="route-row__identity">
              <span class="route-row__id mono">{{ task.id }}</span>
              <span class="route-row__stage mono-num">
                S{{ layoutInfo.depths[task.id] ?? 0 }}
              </span>
              <span class="route-row__title">{{ task.title }}</span>
            </div>
            <StatusBadge :status="getTaskStatus(task.id)" compact />
          </div>

          <div class="route-row__tags">
            <span class="meta-tag">
              {{ TASK_TYPE_LABELS[task.task_type] ?? task.task_type }}
            </span>
            <span class="meta-tag">
              {{ COMPLEXITY_LABELS[task.complexity] ?? task.complexity }}
            </span>
            <span
              v-if="task.depends_on.length === 0"
              class="meta-tag meta-tag--parallel"
            >
              首轮可并行
            </span>
            <span v-else class="meta-tag mono">
              依赖 {{ task.depends_on.join(', ') }}
            </span>
          </div>

          <div class="route-assignment">
            <div class="assignment-pair">
              <span class="assignment-k">Agent</span>
              <code class="assignment-v">{{ getResolvedAgent(task) }}</code>
            </div>
            <div class="assignment-pair">
              <span class="assignment-k">Model</span>
              <code class="assignment-v assignment-v--accent">
                {{ getResolvedModel(task) }}
              </code>
            </div>
          </div>

          <div v-if="getWaitingOn(task.id).length > 0" class="waiting-banner">
            <Clock :size="12" />
            <span class="mono">
              等待上游任务完成：{{ getWaitingOn(task.id).join(', ') }}
            </span>
          </div>

          <div
            v-if="getTaskStatus(task.id) === 'failed'"
            class="failed-action-row"
          >
            <span class="failed-msg">
              <AlertCircle :size="12" />
              <span>{{ store.taskStates[task.id]?.error || '任务执行失败' }}</span>
            </span>
            <LabButton
              size="sm"
              variant="danger"
              @click.stop="store.retryTask(task.id)"
            >
              <RefreshCw :size="12" />
              <span>重试</span>
            </LabButton>
          </div>

          <p class="route-reason">
            <span class="route-reason__prefix">路由理由：</span>
            <span>{{ task.route_reason || '依据当前策略与 Agent 能力自动分配' }}</span>
          </p>
        </div>
      </div>

      <div v-else class="rail-empty">
        <p class="empty-hint">暂无任务路由信息。</p>
      </div>
    </aside>
  </section>
</template>

<style scoped>
.scheduler-lab {
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr) 330px;
  grid-template-rows: minmax(0, 1fr);
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

.sched-rail {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-panel);
}

.sched-rail--left {
  border-right: 1px solid var(--border-subtle);
}

.sched-rail--right {
  border-left: 1px solid var(--border-subtle);
}

/* Policy Switcher */
.policy-section {
  padding: 12px 14px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex-shrink: 0;
}

.section-label-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.section-icon {
  color: var(--accent-highlight);
}

.policy-segmented {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
  padding: 3px;
  border-radius: var(--radius-panel);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
}

.policy-btn {
  height: 28px;
  padding: 0 4px;
  border: 1px solid transparent;
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--ink-secondary);
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  transition:
    background-color var(--transition-fast),
    color var(--transition-fast),
    border-color var(--transition-fast);
}

.policy-btn:hover {
  color: var(--ink-primary);
  background-color: var(--bg-surface);
}

.policy-btn.is-active {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--ink-primary);
}

.policy-hint {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.45;
}

/* Left Rail Subtabs */
.subtabs-bar {
  display: grid;
  grid-template-columns: 1fr 1fr;
  border-bottom: 1px solid var(--border-subtle);
  background-color: var(--bg-panel);
  flex-shrink: 0;
}

.subtab-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 34px;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 500;
}

.subtab-btn:hover {
  color: var(--ink-primary);
  background-color: var(--bg-surface);
}

.subtab-btn.is-active {
  color: var(--ink-primary);
  border-bottom-color: var(--accent-highlight);
  background-color: var(--bg-well);
}

.config-scroll {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.config-item {
  padding: 12px 14px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.config-item.is-disabled {
  opacity: 0.62;
}

.config-item__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.config-item__title-wrap {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.config-item__name {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-primary);
}

.config-item__role,
.config-item__id {
  font-size: 11px;
  color: var(--ink-muted);
}

.config-item__desc {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.45;
}

.toggle-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 8px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-button);
  background-color: var(--bg-well);
  color: var(--ink-muted);
  font-size: 11px;
  font-weight: 500;
  flex-shrink: 0;
}

.toggle-pill.is-on {
  background-color: var(--status-completed-tint);
  border-color: rgba(73, 148, 111, 0.42);
  color: var(--status-completed);
}

.toggle-pill__dot {
  width: 6px;
  height: 6px;
  border-radius: var(--radius-full);
  background-color: currentColor;
}

.config-block {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.config-block__label {
  font-size: 11px;
  color: var(--ink-muted);
}

.chip-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.toggle-chip {
  height: 24px;
  padding: 0 7px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
  font-size: 11px;
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast),
    color var(--transition-fast);
}

.toggle-chip:hover {
  border-color: var(--border-active);
  color: var(--ink-primary);
}

.toggle-chip.is-selected {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--ink-primary);
}

/* Model Meta & Pricing */
.model-meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.meta-tag {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  color: var(--ink-secondary);
  font-size: 11px;
  white-space: nowrap;
}

.meta-tag--parallel {
  color: var(--status-ready);
  background-color: var(--status-ready-tint);
  border-color: rgba(79, 145, 158, 0.35);
}

.model-key-row {
  display: flex;
  align-items: center;
}

.key-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 7px;
  border-radius: var(--radius-control);
  font-size: 11px;
  line-height: 1.3;
}

.key-badge--local {
  background-color: var(--status-ready-tint);
  color: var(--status-ready);
}

.key-badge--ready {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.key-badge--missing {
  background-color: var(--status-waiting-tint);
  color: var(--status-waiting);
}

.pricing-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 4px;
}

.pricing-box__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.pricing-note-tag {
  font-size: 10.5px;
  color: var(--status-waiting);
}

.pricing-inputs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.price-field {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--ink-secondary);
}

.price-input {
  width: 100%;
  min-width: 0;
  height: 26px;
  padding: 0 7px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-well);
  color: var(--ink-primary);
  font-size: 12px;
}

.price-input:focus {
  outline: none;
  border-color: var(--accent-highlight);
}

/* Center Pane */
.sched-center {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

.transport-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 12px;
  background-color: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.transport-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.speed-group {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
}

.speed-label {
  font-size: 11px;
  color: var(--ink-muted);
  padding: 0 6px;
}

.speed-btn {
  height: 24px;
  padding: 0 7px;
  border: 1px solid transparent;
  border-radius: 3px;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 11.5px;
}

.speed-btn:hover {
  color: var(--ink-primary);
  background-color: var(--bg-surface);
}

.speed-btn.is-active {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--ink-primary);
}

.sched-telemetry-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding: 7px 12px;
  background-color: var(--bg-well);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.telemetry-stats {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px;
}

.stat-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
}

.stat-label {
  color: var(--ink-muted);
}

.stat-value {
  color: var(--ink-primary);
  font-weight: 600;
}

.stat-value--running {
  color: var(--status-running);
}

.stat-value--waiting {
  color: var(--status-waiting);
}

.stat-value--done {
  color: var(--status-completed);
}

.legend-inline {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 11px;
  color: var(--ink-muted);
}

.legend-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.legend-swatch {
  width: 14px;
  height: 2px;
  display: inline-block;
}

.legend-swatch--active {
  background-color: var(--accent-highlight);
}

.legend-swatch--serial {
  background-color: var(--border-active);
}

.legend-swatch--waiting {
  border-top: 2px dashed var(--status-waiting);
  height: 0;
}

.sched-canvas-wrap {
  flex: 1;
  min-height: 0;
  position: relative;
}

.center-empty {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

/* Right Rail: Routing Assignments */
.route-list {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.route-row {
  padding: 12px 14px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
  cursor: pointer;
  transition: background-color var(--transition-fast);
}

.route-row:hover {
  background-color: var(--bg-surface);
}

.route-row.is-selected {
  background-color: var(--accent-tint);
  box-shadow: inset 2px 0 0 var(--accent-highlight);
}

.route-row__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.route-row__identity {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.route-row__id {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--accent-highlight);
  flex-shrink: 0;
}

.route-row__stage {
  font-size: 10.5px;
  color: var(--ink-muted);
  padding: 1px 5px;
  border-radius: 3px;
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.route-row__title {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.route-row__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.route-assignment {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  padding: 6px 8px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
}

.assignment-pair {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.assignment-k {
  font-size: 10.5px;
  color: var(--ink-muted);
}

.assignment-v {
  font-size: 11.5px;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.assignment-v--accent {
  color: var(--accent-highlight);
}

.waiting-banner {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: var(--radius-control);
  background-color: var(--status-waiting-tint);
  border: 1px solid rgba(184, 142, 74, 0.36);
  color: #d6ac63;
  font-size: 11.5px;
}

.failed-action-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--radius-control);
  background-color: var(--danger-bg);
  border: 1px solid var(--danger-border);
}

.failed-msg {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--danger-ink);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.route-reason {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.48;
}

.route-reason__prefix {
  color: var(--ink-muted);
}

.rail-empty {
  padding: 20px 14px;
}

.empty-hint {
  font-size: 12.5px;
  color: var(--ink-muted);
}

@media (max-width: 1180px) {
  .scheduler-lab {
    grid-template-columns: 290px minmax(0, 1fr) 300px;
  }
}

@media (max-width: 960px) {
  .scheduler-lab {
    grid-template-columns: 1fr;
    grid-template-rows: auto;
    height: auto;
    overflow: visible;
  }

  .sched-rail,
  .sched-center {
    height: auto;
    max-height: none;
    overflow: visible;
  }

  .sched-rail--left,
  .sched-rail--right {
    border-left: none;
    border-right: none;
    border-bottom: 1px solid var(--border-subtle);
  }

  .sched-canvas-wrap {
    height: 400px;
  }

  .policy-btn,
  .subtab-btn {
    min-height: 44px;
  }
}
</style>
