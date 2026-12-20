<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileJson,
  GitBranch,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  AlertTriangle,
  X,
} from 'lucide-vue-next'
import {
  useLabStore,
  type CycleError,
  type DagEdgeRef,
  type Plan,
  type PresetScenario,
  type TaskComplexity,
  type TaskNode,
  type TaskType,
} from '@/contracts'
import DagCanvas from '@/components/dag/DagCanvas.vue'
import { wouldCreateCycle } from '@/components/dag/dagLayout'
import PanelHeader from '@/components/ui/PanelHeader.vue'
import LabButton from '@/components/ui/LabButton.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import {
  FALLBACK_PRESETS,
  VALID_COMPLEXITIES,
  VALID_TASK_TYPES,
  validatePlanJson,
  type PlanValidationIssue,
} from './planValidator'

const store = useLabStore()

const goalInput = ref(store.currentGoal || store.currentPlan?.goal || '')
const selectedEdge = ref<DagEdgeRef | null>(null)
const cycleError = ref<CycleError | null>(null)
const rightTab = ref<'json' | 'deps'>('json')
const jsonCollapsed = ref(false)
const jsonText = ref('')
const jsonDirty = ref(false)
const jsonIssues = ref<PlanValidationIssue[]>([])
const jsonAppliedBanner = ref(false)
const copyFeedback = ref(false)
const depError = ref<string | null>(null)

const TASK_TYPE_OPTIONS: Array<{ value: TaskType; label: string }> = [
  { value: 'research', label: '调研 (research)' },
  { value: 'code', label: '编码 (code)' },
  { value: 'analysis', label: '分析 (analysis)' },
  { value: 'writing', label: '撰写 (writing)' },
  { value: 'review', label: '审校 (review)' },
  { value: 'planning', label: '规划 (planning)' },
]

const COMPLEXITY_OPTIONS: Array<{ value: TaskComplexity; label: string }> = [
  { value: 'low', label: '低 (low)' },
  { value: 'medium', label: '中 (medium)' },
  { value: 'high', label: '高 (high)' },
]

const availablePresets = computed<PresetScenario[]>(() => {
  const fromStore = store.presets ?? []
  if (fromStore.length >= 4) return fromStore
  const existingIds = new Set(fromStore.map((p) => p.id))
  const merged = [...fromStore]
  for (const fallback of FALLBACK_PRESETS) {
    if (!existingIds.has(fallback.id)) {
      merged.push(fallback)
    }
  }
  return merged
})

const currentTasks = computed<TaskNode[]>(() => store.currentPlan?.tasks ?? [])

const edgeCount = computed(() => {
  const validIds = new Set(currentTasks.value.map((t) => t.id))
  let count = 0
  for (const t of currentTasks.value) {
    for (const dep of t.depends_on) {
      if (validIds.has(dep)) count++
    }
  }
  return count
})

const selectedTask = computed<TaskNode | null>(() => {
  if (!store.selectedTaskId) return null
  return currentTasks.value.find((t) => t.id === store.selectedTaskId) ?? null
})

function clonePlan(plan: Plan): Plan {
  return {
    plan_id: plan.plan_id,
    goal: plan.goal,
    source: plan.source,
    tasks: plan.tasks.map((t) => ({
      ...t,
      depends_on: [...t.depends_on],
    })),
  }
}

function syncJsonFromPlan(plan: Plan | null) {
  if (!plan) {
    jsonText.value = ''
    jsonDirty.value = false
    jsonIssues.value = []
    return
  }
  jsonText.value = JSON.stringify(plan, null, 2)
  jsonDirty.value = false
  jsonIssues.value = []
}

watch(
  () => store.currentPlan,
  (nextPlan) => {
    syncJsonFromPlan(nextPlan)
    if (nextPlan && nextPlan.goal && goalInput.value.trim().length === 0) {
      goalInput.value = nextPlan.goal
    }
  },
  { immediate: true, deep: true }
)

watch(
  () => store.currentGoal,
  (nextGoal) => {
    if (nextGoal && nextGoal !== goalInput.value) {
      goalInput.value = nextGoal
    }
  }
)

function defaultAgentForType(taskType: TaskType): string {
  const matched = store.agents.find(
    (a) => a.enabled && a.specialties.includes(taskType)
  )
  if (matched) return matched.id
  const map: Record<TaskType, string> = {
    research: 'research',
    code: 'coder',
    analysis: 'analyst',
    writing: 'writer',
    review: 'critic',
    planning: 'analyst',
  }
  return map[taskType]
}

function defaultModelForComplexity(complexity: TaskComplexity): string {
  if (complexity === 'low') return 'mock-fast'
  if (complexity === 'high') return 'mock-strong'
  return 'mock-balanced'
}

function generateNextTaskId(tasks: TaskNode[]): string {
  const existing = new Set(tasks.map((t) => t.id))
  let idx = tasks.length + 1
  while (existing.has(`t${idx}`)) {
    idx++
  }
  return `t${idx}`
}

async function handleDecompose() {
  const trimmed = goalInput.value.trim()
  if (!trimmed) return
  cycleError.value = null
  depError.value = null
  selectedEdge.value = null
  await store.decomposeGoal(trimmed)
  store.recordAction('task_decomposed', { goal: trimmed })
}

function handleLoadPreset(preset: PresetScenario) {
  cycleError.value = null
  depError.value = null
  selectedEdge.value = null
  goalInput.value = preset.goal
  const existsInStore = store.presets.some((p) => p.id === preset.id)
  if (existsInStore) {
    store.loadPreset(preset.id)
  } else {
    store.updatePlan(clonePlan(preset.plan))
    store.selectTask(preset.plan.tasks[0]?.id ?? null)
  }
  store.recordAction('task_decomposed', { preset_id: preset.id })
}

function commitPlanUpdate(updated: Plan, recordDagEdit = true) {
  store.updatePlan(updated)
  if (recordDagEdit) {
    store.recordAction('dag_edited')
  }
}

function handleAddTask() {
  cycleError.value = null
  depError.value = null
  const basePlan: Plan = store.currentPlan
    ? clonePlan(store.currentPlan)
    : {
        plan_id: `plan_custom_${Date.now()}`,
        goal: goalInput.value.trim() || '自定义任务编排计划',
        source: 'mock',
        tasks: [],
      }

  const nextId = generateNextTaskId(basePlan.tasks)
  const newTask: TaskNode = {
    id: nextId,
    title: `新增子任务 ${nextId.toUpperCase()}`,
    description: '补充该子任务的执行目标、输入边界与预期交付物。',
    task_type: 'analysis',
    complexity: 'medium',
    depends_on: [],
    agent_id: defaultAgentForType('analysis'),
    model_id: defaultModelForComplexity('medium'),
    route_reason: '新建节点默认匹配均衡分析模型',
  }

  basePlan.tasks.push(newTask)
  commitPlanUpdate(basePlan)
  store.selectTask(nextId)
  selectedEdge.value = null
}

function handleDeleteTask(taskId: string) {
  if (!store.currentPlan) return
  cycleError.value = null
  depError.value = null

  const nextPlan = clonePlan(store.currentPlan)
  nextPlan.tasks = nextPlan.tasks
    .filter((t) => t.id !== taskId)
    .map((t) => ({
      ...t,
      depends_on: t.depends_on.filter((dep) => dep !== taskId),
    }))

  if (store.selectedTaskId === taskId) {
    store.selectTask(nextPlan.tasks[0]?.id ?? null)
  }
  if (
    selectedEdge.value &&
    (selectedEdge.value.from === taskId || selectedEdge.value.to === taskId)
  ) {
    selectedEdge.value = null
  }
  commitPlanUpdate(nextPlan)
}

function handleAddEdge(payload: { from: string; to: string }) {
  if (!store.currentPlan) return
  depError.value = null

  const cycleErr = wouldCreateCycle(
    store.currentPlan.tasks,
    payload.from,
    payload.to
  )
  if (cycleErr) {
    handleCycleRejected(cycleErr)
    return
  }

  const nextPlan = clonePlan(store.currentPlan)
  const target = nextPlan.tasks.find((t) => t.id === payload.to)
  if (!target) return
  if (!target.depends_on.includes(payload.from)) {
    target.depends_on.push(payload.from)
    cycleError.value = null
    commitPlanUpdate(nextPlan)
  }
}

function handleDeleteEdge(payload: { from: string; to: string }) {
  if (!store.currentPlan) return
  cycleError.value = null
  depError.value = null

  const nextPlan = clonePlan(store.currentPlan)
  const target = nextPlan.tasks.find((t) => t.id === payload.to)
  if (!target) return
  target.depends_on = target.depends_on.filter((dep) => dep !== payload.from)

  if (
    selectedEdge.value?.from === payload.from &&
    selectedEdge.value?.to === payload.to
  ) {
    selectedEdge.value = null
  }
  commitPlanUpdate(nextPlan)
}

function handleMoveNode(_payload: { taskId: string; x: number; y: number }) {
  store.recordAction('dag_edited')
}

function handleCycleRejected(err: CycleError) {
  cycleError.value = err
  depError.value = err.message
  store.recordAction('cycle_detected', { path: err.path })
}

function updateSelectedTaskField<K extends keyof TaskNode>(
  field: K,
  value: TaskNode[K]
) {
  if (!store.currentPlan || !store.selectedTaskId) return
  const nextPlan = clonePlan(store.currentPlan)
  const target = nextPlan.tasks.find((t) => t.id === store.selectedTaskId)
  if (!target) return

  target[field] = value
  if (field === 'task_type' && (VALID_TASK_TYPES as readonly string[]).includes(String(value))) {
    target.agent_id = defaultAgentForType(value as TaskType)
  }
  if (field === 'complexity' && (VALID_COMPLEXITIES as readonly string[]).includes(String(value))) {
    target.model_id = defaultModelForComplexity(value as TaskComplexity)
  }
  commitPlanUpdate(nextPlan)
}

function handleJsonInput(event: Event) {
  const el = event.target as HTMLTextAreaElement
  jsonText.value = el.value
  jsonDirty.value = true
  jsonAppliedBanner.value = false
}

function handleValidateAndApplyJson() {
  const result = validatePlanJson(jsonText.value)
  jsonIssues.value = result.issues

  if (result.cyclePath) {
    const cycleErr: CycleError = {
      from: result.cyclePath[0] ?? '',
      to: result.cyclePath[1] ?? '',
      path: result.cyclePath,
      message: `拒绝成环：${result.cyclePath.join(' → ')}`,
    }
    cycleError.value = cycleErr
    store.recordAction('cycle_detected', { path: result.cyclePath })
  }

  if (!result.valid || !result.plan) {
    jsonAppliedBanner.value = false
    return
  }

  cycleError.value = null
  depError.value = null
  jsonDirty.value = false
  jsonAppliedBanner.value = true
  goalInput.value = result.plan.goal
  commitPlanUpdate(result.plan)
  store.recomputeRouting()

  window.setTimeout(() => {
    jsonAppliedBanner.value = false
  }, 2400)
}

function handleResetJson() {
  syncJsonFromPlan(store.currentPlan)
  jsonAppliedBanner.value = false
}

async function handleCopyJson() {
  try {
    await navigator.clipboard.writeText(jsonText.value)
    copyFeedback.value = true
    window.setTimeout(() => {
      copyFeedback.value = false
    }, 1800)
  } catch {
    copyFeedback.value = false
  }
}

function candidateDepsForTask(task: TaskNode): TaskNode[] {
  return currentTasks.value.filter(
    (other) => other.id !== task.id && !task.depends_on.includes(other.id)
  )
}

function handleDepDropdownAdd(taskId: string, event: Event) {
  const select = event.target as HTMLSelectElement
  const depId = select.value
  select.value = ''
  if (!depId) return
  handleAddEdge({ from: depId, to: taskId })
}

function goToScheduler() {
  store.recomputeRouting()
  store.setActiveModule('scheduler')
}
</script>

<template>
  <section class="decomp-lab">
    <!-- Left Rail: Goal, Presets & Selected Node Quick Editor -->
    <aside class="decomp-rail decomp-rail--left">
      <PanelHeader title="目标与预设" :meta="`${availablePresets.length} 预设`" />

      <div class="rail-body pane-scroll">
        <!-- Goal Input Section -->
        <div class="rail-section">
          <div class="lab-field">
            <label class="lab-label" for="decomp-goal-input">复杂任务目标</label>
            <textarea
              id="decomp-goal-input"
              v-model="goalInput"
              class="lab-textarea"
              rows="3"
              placeholder="输入需要拆解的复杂目标，例如：为一个开源库设计并实现缓存模块"
            />
          </div>
          <div class="goal-actions">
            <LabButton
              variant="primary"
              size="md"
              class="goal-submit-btn"
              :disabled="store.isDecomposing || goalInput.trim().length === 0"
              @click="handleDecompose"
            >
              <Sparkles :size="14" />
              <span>{{ store.isDecomposing ? '正在拆解任务...' : '开始拆解' }}</span>
            </LabButton>
          </div>
          <div v-if="store.isDecomposing" class="decompose-skeleton" aria-hidden="true">
            <div class="lab-skeleton skeleton-line" />
            <div class="lab-skeleton skeleton-line skeleton-line--short" />
          </div>
        </div>

        <!-- Preset Scenarios Section -->
        <div class="rail-section">
          <div class="section-caption">
            <span>高质量预设场景</span>
            <span class="mono-num">{{ availablePresets.length }}</span>
          </div>

          <div class="preset-list">
            <button
              v-for="preset in availablePresets"
              :key="preset.id"
              type="button"
              class="preset-row"
              :class="{
                'is-active': store.currentPlan?.goal === preset.goal,
              }"
              @click="handleLoadPreset(preset)"
            >
              <div class="preset-row__top">
                <span class="preset-row__title">{{ preset.title }}</span>
                <span class="preset-row__cat">{{ preset.category }}</span>
              </div>
              <p class="preset-row__desc">{{ preset.description }}</p>
            </button>
          </div>
        </div>

        <!-- Free Experiment & Selected Task Quick Editor -->
        <div class="rail-section">
          <div class="section-caption">
            <span>自由实验与节点属性</span>
            <LabButton size="sm" variant="secondary" @click="handleAddTask">
              <Plus :size="13" />
              <span>新增空白任务</span>
            </LabButton>
          </div>

          <div v-if="selectedTask" class="node-editor">
            <div class="node-editor__head">
              <span class="lab-pill mono">{{ selectedTask.id }}</span>
              <LabButton
                size="sm"
                variant="danger"
                @click="handleDeleteTask(selectedTask.id)"
              >
                <Trash2 :size="13" />
                <span>删除节点</span>
              </LabButton>
            </div>

            <div class="lab-field">
              <label class="lab-label" for="node-title-input">任务标题</label>
              <input
                id="node-title-input"
                type="text"
                class="lab-input"
                :value="selectedTask.title"
                @input="
                  updateSelectedTaskField(
                    'title',
                    ($event.target as HTMLInputElement).value
                  )
                "
              />
            </div>

            <div class="lab-field">
              <label class="lab-label" for="node-desc-input">任务说明</label>
              <textarea
                id="node-desc-input"
                class="lab-textarea"
                rows="2"
                :value="selectedTask.description"
                @input="
                  updateSelectedTaskField(
                    'description',
                    ($event.target as HTMLTextAreaElement).value
                  )
                "
              />
            </div>

            <div class="node-editor__grid">
              <div class="lab-field">
                <label class="lab-label" for="node-type-select">任务类型</label>
                <select
                  id="node-type-select"
                  class="lab-select"
                  :value="selectedTask.task_type"
                  @change="
                    updateSelectedTaskField(
                      'task_type',
                      ($event.target as HTMLSelectElement).value as TaskType
                    )
                  "
                >
                  <option
                    v-for="opt in TASK_TYPE_OPTIONS"
                    :key="opt.value"
                    :value="opt.value"
                  >
                    {{ opt.label }}
                  </option>
                </select>
              </div>

              <div class="lab-field">
                <label class="lab-label" for="node-complexity-select">复杂度</label>
                <select
                  id="node-complexity-select"
                  class="lab-select"
                  :value="selectedTask.complexity"
                  @change="
                    updateSelectedTaskField(
                      'complexity',
                      ($event.target as HTMLSelectElement).value as TaskComplexity
                    )
                  "
                >
                  <option
                    v-for="opt in COMPLEXITY_OPTIONS"
                    :key="opt.value"
                    :value="opt.value"
                  >
                    {{ opt.label }}
                  </option>
                </select>
              </div>
            </div>
          </div>

          <p v-else class="rail-hint">
            点击画布中的任意节点可编辑其标题、类型与复杂度，或从节点右侧输出端口拖向目标左侧输入端口创建依赖边。
          </p>
        </div>
      </div>
    </aside>

    <!-- Center Pane: Interactive Pure SVG DAG Canvas -->
    <section class="decomp-center">
      <PanelHeader
        title="交互式 DAG 画布"
        :meta="`${currentTasks.length} 节点 · ${edgeCount} 依赖边`"
      >
        <template #actions>
          <LabButton
            variant="primary"
            size="sm"
            :disabled="currentTasks.length === 0"
            @click="goToScheduler"
          >
            <span>送入调度实验室</span>
            <ArrowRight :size="14" />
          </LabButton>
        </template>
      </PanelHeader>

      <div class="decomp-canvas-wrap">
        <DagCanvas
          v-if="store.currentPlan"
          :key="store.currentPlan.plan_id"
          :tasks="currentTasks"
          :readonly="false"
          :selected-task-id="store.selectedTaskId"
          :selected-edge="selectedEdge"
          :cycle-error="cycleError"
          @select-task="
            (id) => {
              store.selectTask(id)
              if (id !== null) selectedEdge = null
            }
          "
          @select-edge="
            (edge) => {
              selectedEdge = edge
              if (edge !== null) store.selectTask(null)
            }
          "
          @add-edge="handleAddEdge"
          @delete-edge="handleDeleteEdge"
          @add-task="handleAddTask"
          @delete-task="handleDeleteTask"
          @move-node="handleMoveNode"
          @cycle-rejected="handleCycleRejected"
        />
        <div v-else class="center-empty">
          <EmptyState
            title="尚未生成任务拆解计划"
            description="在左侧输入复杂任务目标或选择一个预设场景，系统将输出符合 Pydantic Schema 的 DAG 结构。"
            action-label="加载首个预设"
            @action="availablePresets[0] && handleLoadPreset(availablePresets[0])"
          />
        </div>
      </div>

      <footer class="canvas-guide-bar">
        <span>拖拽节点调整布局</span>
        <span class="guide-sep" aria-hidden="true">/</span>
        <span>从右端口拖至目标左端口新增依赖（自动环检测）</span>
        <span class="guide-sep" aria-hidden="true">/</span>
        <span>点选连线后按 Delete 删除</span>
      </footer>
    </section>

    <!-- Right Rail: Structured JSON & Dependency List -->
    <aside class="decomp-rail decomp-rail--right">
      <div class="right-tabs-header" role="tablist" aria-label="计划视图切换">
        <button
          type="button"
          role="tab"
          class="rail-tab"
          :class="{ 'is-active': rightTab === 'json' }"
          :aria-selected="rightTab === 'json'"
          @click="rightTab = 'json'"
        >
          <FileJson :size="14" />
          <span>结构化 JSON</span>
        </button>
        <button
          type="button"
          role="tab"
          class="rail-tab"
          :class="{ 'is-active': rightTab === 'deps' }"
          :aria-selected="rightTab === 'deps'"
          @click="rightTab = 'deps'"
        >
          <GitBranch :size="14" />
          <span>依赖关系列表</span>
        </button>
      </div>

      <!-- Tab 1: Structured JSON Editor + Strict Schema Validator -->
      <div v-if="rightTab === 'json'" class="right-tab-panel">
        <div class="json-toolbar">
          <div class="json-toolbar__left">
            <button
              type="button"
              class="collapse-toggle"
              @click="jsonCollapsed = !jsonCollapsed"
            >
              <ChevronRight v-if="jsonCollapsed" :size="14" />
              <ChevronDown v-else :size="14" />
              <span>{{ jsonCollapsed ? '展开编辑' : '折叠编辑' }}</span>
            </button>
            <span
              class="schema-status"
              :class="
                jsonIssues.length > 0
                  ? 'schema-status--error'
                  : jsonDirty
                    ? 'schema-status--dirty'
                    : 'schema-status--ok'
              "
            >
              {{
                jsonIssues.length > 0
                  ? `${jsonIssues.length} 处错误`
                  : jsonDirty
                    ? '待校验'
                    : 'Schema 已校验'
              }}
            </span>
          </div>

          <div class="json-toolbar__actions">
            <LabButton size="sm" variant="ghost" @click="handleCopyJson">
              <Check v-if="copyFeedback" :size="13" />
              <Copy v-else :size="13" />
              <span>{{ copyFeedback ? '已复制' : '复制 JSON' }}</span>
            </LabButton>
            <LabButton
              v-if="jsonDirty"
              size="sm"
              variant="ghost"
              title="恢复为当前画布状态"
              @click="handleResetJson"
            >
              <RotateCcw :size="13" />
            </LabButton>
            <LabButton
              size="sm"
              variant="primary"
              @click="handleValidateAndApplyJson"
            >
              <span>校验并应用</span>
            </LabButton>
          </div>
        </div>

        <div v-if="jsonAppliedBanner" class="json-success-bar">
          <Check :size="14" />
          <span>Schema 校验通过，DAG 与依赖列表已同步更新。</span>
        </div>

        <div v-if="jsonIssues.length > 0" class="json-error-list" role="alert">
          <div class="json-error-list__title">
            <AlertTriangle :size="14" />
            <span>Pydantic Plan 校验未通过</span>
          </div>
          <ul>
            <li v-for="(issue, idx) in jsonIssues" :key="idx">
              <code class="issue-path">{{ issue.path }}</code>
              <span>{{ issue.message }}</span>
            </li>
          </ul>
        </div>

        <div v-if="jsonCollapsed" class="json-collapsed-summary pane-scroll">
          <div class="summary-kv">
            <span class="summary-k">plan_id</span>
            <code class="summary-v">{{ store.currentPlan?.plan_id ?? '-' }}</code>
          </div>
          <div class="summary-kv">
            <span class="summary-k">source</span>
            <code class="summary-v">{{ store.currentPlan?.source ?? '-' }}</code>
          </div>
          <div class="summary-kv">
            <span class="summary-k">tasks</span>
            <code class="summary-v mono-num">{{ currentTasks.length }} items</code>
          </div>
          <p class="rail-hint">点击左上角「展开编辑」可查看或修改完整 JSON。</p>
        </div>

        <div v-else class="json-editor-wrap">
          <label class="sr-only" for="plan-json-editor">结构化 Plan JSON 编辑器</label>
          <textarea
            id="plan-json-editor"
            class="json-textarea mono"
            :value="jsonText"
            spellcheck="false"
            @input="handleJsonInput"
          />
        </div>
      </div>

      <!-- Tab 2: Dependency List (Immediate Sync + Cycle Detection) -->
      <div v-else class="right-tab-panel pane-scroll">
        <div v-if="depError" class="dep-error-bar" role="alert">
          <AlertTriangle :size="14" />
          <span class="mono">{{ depError }}</span>
          <button
            type="button"
            class="dep-error-close"
            aria-label="关闭依赖错误提示"
            @click="depError = null"
          >
            <X :size="13" />
          </button>
        </div>

        <div v-if="currentTasks.length > 0" class="dep-list">
          <div
            v-for="task in currentTasks"
            :key="task.id"
            class="dep-row"
            :class="{ 'is-selected': store.selectedTaskId === task.id }"
            @click="store.selectTask(task.id)"
          >
            <div class="dep-row__head">
              <span class="dep-row__id mono">{{ task.id }}</span>
              <span class="dep-row__title">{{ task.title }}</span>
            </div>

            <div class="dep-row__chips">
              <span
                v-if="task.depends_on.length === 0"
                class="dep-root-badge"
              >
                无前置依赖（首轮可并行）
              </span>

              <span
                v-for="dep in task.depends_on"
                :key="dep"
                class="dep-chip mono"
              >
                <span>{{ dep }}</span>
                <button
                  type="button"
                  class="dep-chip__remove"
                  :aria-label="`移除 ${task.id} 对 ${dep} 的依赖`"
                  @click.stop="handleDeleteEdge({ from: dep, to: task.id })"
                >
                  <X :size="11" />
                </button>
              </span>

              <select
                v-if="candidateDepsForTask(task).length > 0"
                class="dep-add-select"
                :aria-label="`为 ${task.id} 添加前置依赖`"
                @click.stop
                @change="handleDepDropdownAdd(task.id, $event)"
              >
                <option value="">+ 添加依赖</option>
                <option
                  v-for="cand in candidateDepsForTask(task)"
                  :key="cand.id"
                  :value="cand.id"
                >
                  {{ cand.id }} · {{ cand.title }}
                </option>
              </select>
            </div>
          </div>
        </div>

        <div v-else class="dep-empty">
          <p class="rail-hint">暂无任务节点。</p>
        </div>
      </div>
    </aside>
  </section>
</template>

<style scoped>
.decomp-lab {
  display: grid;
  grid-template-columns: 310px minmax(0, 1fr) 370px;
  grid-template-rows: minmax(0, 1fr);
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

.decomp-rail {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-height: 100%;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  background-color: var(--bg-panel);
}

.decomp-rail--left {
  border-right: 1px solid var(--border-subtle);
}

.decomp-rail--right {
  border-left: 1px solid var(--border-subtle);
}

.rail-body {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.rail-section {
  padding: 14px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.rail-section:last-child {
  border-bottom: none;
}

.goal-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.goal-submit-btn {
  width: 100%;
}

.decompose-skeleton {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.skeleton-line {
  height: 10px;
  width: 100%;
}

.skeleton-line--short {
  width: 68%;
}

.section-caption {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.preset-list {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--border-subtle);
}

.preset-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
  text-align: left;
  padding: 10px 8px;
  border: none;
  border-bottom: 1px solid var(--border-subtle);
  background-color: transparent;
  transition: background-color var(--transition-fast);
}

.preset-row:hover {
  background-color: var(--bg-surface);
}

.preset-row.is-active {
  background-color: var(--accent-tint);
  box-shadow: inset 2px 0 0 var(--accent-highlight);
}

.preset-row__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.preset-row__title {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-primary);
}

.preset-row__cat {
  font-size: 11px;
  color: var(--accent-highlight);
  white-space: nowrap;
}

.preset-row__desc {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.45;
}

.node-editor {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.node-editor__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.node-editor__grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.rail-hint {
  font-size: 12.5px;
  color: var(--ink-muted);
  line-height: 1.5;
}

/* Center Canvas Column */
.decomp-center {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

.decomp-canvas-wrap {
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

.canvas-guide-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 7px 14px;
  background-color: var(--bg-panel);
  border-top: 1px solid var(--border-subtle);
  font-size: 11.5px;
  color: var(--ink-muted);
  flex-shrink: 0;
}

.guide-sep {
  color: var(--border-active);
}

/* Right Rail Tabs */
.right-tabs-header {
  display: grid;
  grid-template-columns: 1fr 1fr;
  height: var(--panel-header-height);
  min-height: var(--panel-header-height);
  border-bottom: 1px solid var(--border-subtle);
  background-color: var(--bg-panel);
  flex-shrink: 0;
}

.rail-tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
  transition:
    color var(--transition-fast),
    border-color var(--transition-fast),
    background-color var(--transition-fast);
}

.rail-tab:hover {
  color: var(--ink-primary);
  background-color: var(--bg-surface);
}

.rail-tab.is-active {
  color: var(--ink-primary);
  border-bottom-color: var(--accent-highlight);
  background-color: var(--bg-well);
}

.right-tab-panel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.json-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-subtle);
  background-color: var(--bg-panel);
  flex-wrap: wrap;
}

.json-toolbar__left,
.json-toolbar__actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.collapse-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: none;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 12px;
  padding: 4px 6px;
  border-radius: var(--radius-control);
}

.collapse-toggle:hover {
  background-color: var(--bg-surface);
  color: var(--ink-primary);
}

.schema-status {
  font-size: 11px;
  font-weight: 500;
  padding: 2px 7px;
  border-radius: var(--radius-control);
  border: 1px solid transparent;
}

.schema-status--ok {
  color: var(--status-completed);
  background-color: var(--status-completed-tint);
  border-color: rgba(73, 148, 111, 0.35);
}

.schema-status--dirty {
  color: var(--status-waiting);
  background-color: var(--status-waiting-tint);
  border-color: rgba(184, 142, 74, 0.35);
}

.schema-status--error {
  color: var(--danger-ink);
  background-color: var(--danger-bg);
  border-color: var(--danger-border);
}

.json-success-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  font-size: 12px;
  color: var(--status-completed);
  background-color: var(--status-completed-tint);
  border-bottom: 1px solid rgba(73, 148, 111, 0.32);
}

.json-error-list {
  padding: 10px 12px;
  background-color: var(--danger-bg);
  border-bottom: 1px solid var(--danger-border);
  color: var(--danger-ink);
  font-size: 12px;
  max-height: 170px;
  overflow-y: auto;
}

.json-error-list__title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  margin-bottom: 6px;
}

.json-error-list ul {
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.issue-path {
  display: inline-block;
  margin-right: 6px;
  padding: 0 5px;
  border-radius: 3px;
  background-color: rgba(11, 13, 17, 0.45);
  color: var(--ink-primary);
  font-size: 11.5px;
}

.json-editor-wrap {
  flex: 1;
  min-height: 0;
  display: flex;
  padding: 10px 12px;
  background-color: var(--bg-well);
}

.json-textarea {
  width: 100%;
  height: 100%;
  min-height: 280px;
  resize: none;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-panel);
  background-color: var(--bg-canvas);
  color: var(--ink-primary);
  font-size: 12px;
  line-height: 1.55;
  padding: 10px 12px;
  tab-size: 2;
}

.json-textarea:focus {
  outline: none;
  border-color: var(--accent-highlight);
}

.json-collapsed-summary {
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.summary-kv {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border-subtle);
  font-size: 12.5px;
}

.summary-k {
  color: var(--ink-secondary);
}

.summary-v {
  color: var(--ink-primary);
}

/* Dependency List Tab */
.dep-error-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  background-color: var(--danger-bg);
  border-bottom: 1px solid var(--danger-border);
  color: var(--danger-ink);
  font-size: 12px;
}

.dep-error-close {
  margin-left: auto;
  border: none;
  background: transparent;
  color: var(--danger-ink);
  padding: 2px;
}

.dep-list {
  display: flex;
  flex-direction: column;
}

.dep-row {
  padding: 11px 14px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
  cursor: pointer;
  transition: background-color var(--transition-fast);
}

.dep-row:hover {
  background-color: var(--bg-surface);
}

.dep-row.is-selected {
  background-color: var(--accent-tint);
  box-shadow: inset 2px 0 0 var(--accent-highlight);
}

.dep-row__head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.dep-row__id {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--accent-highlight);
  flex-shrink: 0;
}

.dep-row__title {
  font-size: 13px;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dep-row__chips {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.dep-root-badge {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.dep-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 6px 0 8px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  border: 1px solid var(--border-active);
  color: var(--ink-primary);
  font-size: 11.5px;
}

.dep-chip__remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: var(--ink-secondary);
}

.dep-chip__remove:hover {
  background-color: var(--danger-bg);
  color: var(--danger-ink);
}

.dep-add-select {
  height: 26px;
  max-width: 170px;
  padding: 0 6px;
  border-radius: var(--radius-control);
  border: 1px dashed var(--border-active);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
  font-size: 11.5px;
}

.dep-add-select:focus {
  outline: none;
  border-color: var(--accent-highlight);
  color: var(--ink-primary);
}

.dep-empty {
  padding: 18px 14px;
}

@media (max-width: 1180px) {
  .decomp-lab {
    grid-template-columns: 280px minmax(0, 1fr) 330px;
  }
}

@media (max-width: 960px) {
  .decomp-lab {
    grid-template-columns: 1fr;
    grid-template-rows: auto;
    height: auto;
    overflow: visible;
  }

  .decomp-rail,
  .decomp-center {
    height: auto;
    max-height: none;
    overflow: visible;
  }

  .decomp-rail--left,
  .decomp-rail--right {
    border-left: none;
    border-right: none;
    border-bottom: 1px solid var(--border-subtle);
  }

  .decomp-canvas-wrap {
    height: 400px;
  }

  .preset-row,
  .rail-tab {
    min-height: 44px;
  }

  .dep-chip__remove {
    width: 28px;
    height: 28px;
  }
}
</style>
