<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { gsap } from 'gsap'
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  GitBranch,
  Layers,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-vue-next'
import {
  useLabStore,
  type FailureInjection,
  type TaskNode,
  type TaskType,
} from '@/contracts'
import PanelHeader from '@/components/ui/PanelHeader.vue'
import LabButton from '@/components/ui/LabButton.vue'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import EmptyState from '@/components/ui/EmptyState.vue'

const store = useLabStore()

const rightPaneRef = ref<HTMLElement | null>(null)
let gsapCtx: gsap.Context | null = null
let gsapMm: gsap.MatchMedia | null = null

// Failure injection form state
const injectTaskId = ref<string>('')
const injectAttempt = ref<number>(1)

// Dynamic task insertion form state
const newTaskTitle = ref<string>('补充边界风险核查与回滚清单')
const newTaskType = ref<TaskType>('review')
const selectedDependsOn = ref<string[]>([])
const insertNotice = ref<string>('')

// Aggregation view mode
const aggViewMode = ref<'sections' | 'merged'>('sections')
const copiedMerged = ref(false)

const planTasks = computed(() => store.currentPlan?.tasks ?? [])

// Sync default task selection when plan changes
watch(
  planTasks,
  (tasks) => {
    if (tasks.length === 0) {
      injectTaskId.value = ''
      selectedDependsOn.value = []
      return
    }
    if (!tasks.some((t) => t.id === injectTaskId.value)) {
      injectTaskId.value = tasks[0]!.id
    }
    // Default upstream dependencies for dynamic insertion: current terminal tasks
    const dependedOn = new Set<string>()
    for (const t of tasks) {
      for (const d of t.depends_on) dependedOn.add(d)
    }
    const terminals = tasks.filter((t) => !dependedOn.has(t.id)).map((t) => t.id)
    selectedDependsOn.value = terminals.length > 0 ? [terminals[0]!] : [tasks[tasks.length - 1]!.id]
  },
  { immediate: true }
)

const failedTasks = computed(() =>
  planTasks.value.filter((t) => store.taskStates[t.id]?.status === 'failed')
)

const retryEventsCount = computed(
  () => store.events.filter((e) => e.type === 'task_retry').length
)

const replanLoopSteps = computed(() => {
  const hasEvalFail = store.events.some((e) => e.type === 'evaluation_failed')
  const replanEvent = store.events.find((e) => e.type === 'replan')
  const insertedEvents = store.events.filter((e) => e.type === 'task_inserted')
  const evalPassedAfter = store.evaluations.some((ev, idx) => ev.passed && idx > 0)
  const anyEvalPassed = store.evaluations.some((ev) => ev.passed)

  if (!hasEvalFail && insertedEvents.length === 0) {
    return null
  }

  const insertedIds = insertedEvents
    .map((e) => e.task_id)
    .filter((id): id is string => Boolean(id))

  return {
    hasEvalFail,
    hasReplan: Boolean(replanEvent),
    insertedIds,
    evalPassedAfter,
    anyEvalPassed,
  }
})

function runReplanPreset() {
  store.loadPreset('eval-replan-demo')
  store.setForceEvalFailOnce(true)
  store.setSeed(77)
  store.startRun()
}

function addFailureInjection() {
  if (!injectTaskId.value) return
  const exists = store.failureInjections.some(
    (item) =>
      item.task_id === injectTaskId.value && item.fail_on_attempt === injectAttempt.value
  )
  if (exists) return

  const next: FailureInjection[] = [
    ...store.failureInjections,
    {
      task_id: injectTaskId.value,
      fail_on_attempt: injectAttempt.value,
      error_message: `注入故障：任务 ${injectTaskId.value} 第 ${injectAttempt.value} 次尝试模拟超时`,
    },
  ]
  store.setFailureInjections(next)
}

function addExhaustRetriesPreset() {
  if (!injectTaskId.value) return
  const taskId = injectTaskId.value
  const filtered = store.failureInjections.filter((item) => item.task_id !== taskId)
  store.setFailureInjections([
    ...filtered,
    { task_id: taskId, fail_on_attempt: 1, error_message: `注入故障：${taskId} 第 1 次失败` },
    { task_id: taskId, fail_on_attempt: 2, error_message: `注入故障：${taskId} 第 2 次失败` },
    { task_id: taskId, fail_on_attempt: 3, error_message: `注入故障：${taskId} 第 3 次失败（超过自动重试上限）` },
  ])
}

function removeFailureInjection(index: number) {
  const next = store.failureInjections.filter((_, i) => i !== index)
  store.setFailureInjections(next)
}

function clearFailureInjections() {
  store.setFailureInjections([])
}

function runWithInjections() {
  if (store.failureInjections.length === 0 && injectTaskId.value) {
    addFailureInjection()
  }
  store.startRun()
}

function toggleDepSelection(taskId: string) {
  if (selectedDependsOn.value.includes(taskId)) {
    selectedDependsOn.value = selectedDependsOn.value.filter((id) => id !== taskId)
  } else {
    selectedDependsOn.value = [...selectedDependsOn.value, taskId]
  }
}

function handleInsertDynamicTask() {
  const title = newTaskTitle.value.trim()
  if (!title) return

  const nextIndex = planTasks.value.length + 1
  const newTask: TaskNode = {
    id: `t_dyn_${nextIndex}`,
    title,
    description: `用户动态插入的 ${newTaskType.value} 任务，依赖 [${selectedDependsOn.value.join(', ') || '无'}]，完成后将重新聚合与评估。`,
    task_type: newTaskType.value,
    complexity: 'medium',
    depends_on: [...selectedDependsOn.value],
    agent_id: '',
    model_id: '',
    route_reason: '',
  }

  store.insertDynamicTask(newTask, [...selectedDependsOn.value])
  insertNotice.value = `已插入任务 ${newTask.id}「${title}」，DAG 与评估流程已更新。`
  window.setTimeout(() => {
    insertNotice.value = ''
  }, 3600)
}

function inspectTaskInVisualizer(taskId: string) {
  store.selectTask(taskId)
  store.setActiveModule('execution')
}

async function copyMergedOutput() {
  if (!store.aggregation?.merged_output) return
  try {
    await navigator.clipboard.writeText(store.aggregation.merged_output)
    copiedMerged.value = true
    window.setTimeout(() => {
      copiedMerged.value = false
    }, 1800)
  } catch {
    // Ignore clipboard unavailability
  }
}

// GSAP reveal for evaluation rubric items with reduced-motion support
function animateLatestEvaluation() {
  if (!rightPaneRef.value) return
  gsapCtx?.revert()
  gsapMm?.revert()

  gsapMm = gsap.matchMedia()
  gsapMm.add('(prefers-reduced-motion: reduce)', () => {
    gsap.set(rightPaneRef.value!.querySelectorAll('.eval-card, .check-row'), {
      autoAlpha: 1,
      y: 0,
    })
  })
  gsapMm.add('(prefers-reduced-motion: no-preference)', () => {
    gsapCtx = gsap.context(() => {
      const latestCard = rightPaneRef.value!.querySelector('.eval-card:last-of-type')
      if (latestCard) {
        gsap.fromTo(
          latestCard,
          { autoAlpha: 0, y: 6 },
          { autoAlpha: 1, y: 0, duration: 0.22, ease: 'power2.out' }
        )
        const rows = latestCard.querySelectorAll('.check-row')
        if (rows.length > 0) {
          gsap.fromTo(
            rows,
            { autoAlpha: 0, y: 6 },
            { autoAlpha: 1, y: 0, duration: 0.22, stagger: 0.04, ease: 'power2.out' }
          )
        }
      }
    }, rightPaneRef.value!)
  })
}

watch(
  () => store.evaluations.length,
  async (len) => {
    if (len > 0) {
      await nextTick()
      animateLatestEvaluation()
    }
  }
)

onMounted(() => {
  if (store.evaluations.length > 0) {
    animateLatestEvaluation()
  }
})

onUnmounted(() => {
  gsapCtx?.revert()
  gsapMm?.revert()
})
</script>

<template>
  <section class="eval-lab" data-testid="evaluation-lab">
    <!-- Left Pane: Experiment Controls + Aggregator Merge View -->
    <div class="eval-left">
      <PanelHeader
        title="聚合与鲁棒性实验台"
        :meta="`${planTasks.length} 个任务 · 重试 ${retryEventsCount} 次`"
      >
        <template #actions>
          <LabButton
            variant="primary"
            size="sm"
            title="载入「评估失败 → 重规划 → 复评通过」预设并运行"
            data-testid="load-replan-preset-btn"
            @click="runReplanPreset"
          >
            <RefreshCw :size="13" />
            <span class="replan-label-full">载入「评估失败 → 重规划 → 复评通过」预设并运行</span>
            <span class="replan-label-short">评估失败 → 重规划预设</span>
          </LabButton>

          <LabButton
            variant="secondary"
            size="sm"
            :disabled="store.runStatus === 'running' || planTasks.length === 0"
            data-testid="eval-start-run-btn"
            @click="store.startRun()"
          >
            <Play :size="13" />
            <span class="run-label-full">运行当前方案</span>
            <span class="run-label-short">运行</span>
          </LabButton>

          <LabButton
            variant="ghost"
            size="sm"
            :disabled="store.runStatus === 'idle' && store.events.length === 0"
            @click="store.resetRun()"
          >
            <RotateCcw :size="13" />
            <span>重置</span>
          </LabButton>
        </template>
      </PanelHeader>

      <!-- Experiment Control Strip -->
      <div class="experiment-strip">
        <!-- Global Eval Toggle + Failed Task Recovery Banner -->
        <div class="strip-top-row">
          <label class="toggle-control">
            <input
              type="checkbox"
              :checked="store.forceEvalFailOnce"
              data-testid="force-eval-fail-checkbox"
              @change="
                store.setForceEvalFailOnce(($event.target as HTMLInputElement).checked)
              "
            />
            <span class="toggle-label">首轮评估强制不通过（演示自动重规划与二次复评）</span>
          </label>

          <div class="run-meta-pills">
            <span class="lab-pill mono-num">Seed {{ store.seed }}</span>
            <span class="lab-pill mono">
              状态:
              {{
                store.runStatus === 'running'
                  ? '执行中'
                  : store.runStatus === 'paused'
                    ? '已暂停'
                    : store.runStatus === 'completed'
                      ? '已完成'
                      : store.runStatus === 'failed'
                        ? '待恢复'
                        : '就绪'
              }}
            </span>
          </div>
        </div>

        <!-- Failed task manual recovery banner -->
        <div v-if="failedTasks.length > 0" class="failed-recovery-bar" data-testid="failed-recovery-bar">
          <div class="failed-recovery-info">
            <AlertTriangle :size="14" class="icon-danger" />
            <span>
              任务
              <strong class="mono">{{ failedTasks.map((t) => t.id).join(', ') }}</strong>
              已达到最大自动重试上限，处于失败态，可手动触发单节点恢复：
            </span>
          </div>
          <div class="failed-recovery-actions">
            <LabButton
              v-for="ft in failedTasks"
              :key="ft.id"
              variant="danger"
              size="sm"
              :data-testid="`manual-retry-${ft.id}`"
              @click="store.retryTask(ft.id)"
            >
              <RefreshCw :size="12" />
              <span>手动重试 {{ ft.id }}</span>
            </LabButton>
          </div>
        </div>

        <!-- Two-column Control Grid (Failure Injection | Dynamic Task Insertion) -->
        <div class="control-split">
          <!-- Column 1: Failure Injection -->
          <div class="control-block">
            <div class="block-head">
              <ShieldAlert :size="14" class="block-icon" />
              <h4>失败注入实验</h4>
              <span class="block-hint">验证自动重试与超限手动恢复</span>
            </div>

            <div class="inline-form-row">
              <label class="lab-field compact-field">
                <span class="lab-label">目标任务</span>
                <select
                  v-model="injectTaskId"
                  class="lab-select mono"
                  data-testid="inject-task-select"
                >
                  <option v-for="t in planTasks" :key="t.id" :value="t.id">
                    {{ t.id }} · {{ t.title }}
                  </option>
                </select>
              </label>

              <label class="lab-field attempt-field">
                <span class="lab-label">失败尝试次</span>
                <select
                  v-model.number="injectAttempt"
                  class="lab-select mono-num"
                  data-testid="inject-attempt-select"
                >
                  <option :value="1">第 1 次</option>
                  <option :value="2">第 2 次</option>
                  <option :value="3">第 3 次</option>
                </select>
              </label>
            </div>

            <div class="action-row">
              <LabButton
                variant="secondary"
                size="sm"
                :disabled="!injectTaskId"
                data-testid="add-injection-btn"
                @click="addFailureInjection"
              >
                <Plus :size="12" />
                <span>添加注入</span>
              </LabButton>

              <LabButton
                variant="ghost"
                size="sm"
                :disabled="!injectTaskId"
                title="对该任务连续注入第 1/2/3 次失败以测试超过重试上限后的手动重试"
                @click="addExhaustRetriesPreset"
              >
                <span>连续注入 3 次（测手动重试）</span>
              </LabButton>

              <LabButton
                variant="primary"
                size="sm"
                :disabled="planTasks.length === 0 || store.runStatus === 'running'"
                data-testid="run-with-injection-btn"
                @click="runWithInjections"
              >
                <Play :size="12" />
                <span>带注入运行</span>
              </LabButton>
            </div>

            <div v-if="store.failureInjections.length > 0" class="chip-list">
              <span
                v-for="(rule, idx) in store.failureInjections"
                :key="`${rule.task_id}-${rule.fail_on_attempt}`"
                class="injection-chip mono"
              >
                {{ rule.task_id }} @ attempt #{{ rule.fail_on_attempt }}
                <button
                  type="button"
                  class="chip-remove"
                  aria-label="移除失败注入规则"
                  @click="removeFailureInjection(idx)"
                >
                  <Trash2 :size="11" />
                </button>
              </span>
              <button
                type="button"
                class="clear-link"
                @click="clearFailureInjections"
              >
                清空
              </button>
            </div>
            <p v-else class="muted-note">
              未配置注入规则。添加后点击「带注入运行」即可观察 task_failed → task_retry 恢复链路。
            </p>
          </div>

          <!-- Column 2: Dynamic Task Insertion -->
          <div class="control-block control-block--right">
            <div class="block-head">
              <GitBranch :size="14" class="block-icon" />
              <h4>动态插入任务</h4>
              <span class="block-hint">实时扩展 DAG 并触发重聚合与复评</span>
            </div>

            <div class="inline-form-row">
              <label class="lab-field compact-field">
                <span class="lab-label">新任务标题</span>
                <input
                  v-model="newTaskTitle"
                  type="text"
                  class="lab-input"
                  placeholder="输入要动态插入的子任务标题"
                  data-testid="dynamic-task-title-input"
                />
              </label>

              <label class="lab-field type-field">
                <span class="lab-label">任务类型</span>
                <select
                  v-model="newTaskType"
                  class="lab-select mono"
                  data-testid="dynamic-task-type-select"
                >
                  <option value="review">review</option>
                  <option value="research">research</option>
                  <option value="analysis">analysis</option>
                  <option value="code">code</option>
                  <option value="writing">writing</option>
                  <option value="planning">planning</option>
                </select>
              </label>
            </div>

            <div class="dep-picker-row">
              <span class="lab-label">依赖上游：</span>
              <div class="dep-chips">
                <button
                  v-for="t in planTasks"
                  :key="t.id"
                  type="button"
                  class="dep-chip mono"
                  :class="{ 'is-selected': selectedDependsOn.includes(t.id) }"
                  @click="toggleDepSelection(t.id)"
                >
                  {{ t.id }}
                </button>
              </div>
            </div>

            <div class="action-row">
              <LabButton
                variant="secondary"
                size="sm"
                :disabled="!newTaskTitle.trim() || planTasks.length === 0"
                data-testid="insert-dynamic-task-btn"
                @click="handleInsertDynamicTask"
              >
                <Plus :size="12" />
                <span>动态插入任务</span>
              </LabButton>
              <span v-if="insertNotice" class="insert-notice">{{ insertNotice }}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Aggregator Output Section -->
      <div class="agg-pane">
        <div class="agg-subbar">
          <div class="agg-subbar-left">
            <Layers :size="14" class="block-icon" />
            <span class="agg-title">Aggregator 拓扑聚合过程</span>
            <span v-if="store.aggregation" class="agg-order mono">
              {{ store.aggregation.source_task_ids.join(' → ') }}
            </span>
          </div>

          <div class="agg-subbar-actions">
            <div class="segmented">
              <button
                type="button"
                class="seg-btn"
                :class="{ 'is-active': aggViewMode === 'sections' }"
                @click="aggViewMode = 'sections'"
              >
                按来源任务分节
              </button>
              <button
                type="button"
                class="seg-btn"
                :class="{ 'is-active': aggViewMode === 'merged' }"
                @click="aggViewMode = 'merged'"
              >
                聚合终稿全文
              </button>
            </div>

            <LabButton
              v-if="store.aggregation && aggViewMode === 'merged'"
              variant="ghost"
              size="sm"
              @click="copyMergedOutput"
            >
              <Check v-if="copiedMerged" :size="12" />
              <Copy v-else :size="12" />
              <span>{{ copiedMerged ? '已复制' : '复制' }}</span>
            </LabButton>
          </div>
        </div>

        <div class="agg-body pane-scroll">
          <div v-if="!store.aggregation" class="empty-wrap">
            <EmptyState
              title="等待 Aggregator 汇总各分支产出"
              description="所有子任务按 DAG 依赖完成后，Aggregator 将按拓扑顺序收集每个 Agent 的产出、标注来源模型并归并为统一交付物。"
              action-label="运行预设观察聚合与评估"
              @action="runReplanPreset"
            />
          </div>

          <div v-else-if="aggViewMode === 'sections'" class="sections-list" data-testid="agg-sections-list">
            <p class="agg-summary-line">{{ store.aggregation.summary }}</p>

            <article
              v-for="sec in store.aggregation.sections"
              :key="`${sec.order}-${sec.task_id}`"
              class="agg-section-row"
            >
              <header class="agg-section-head">
                <div class="agg-section-title-group">
                  <span class="order-index mono-num">{{ String(sec.order).padStart(2, '0') }}</span>
                  <span class="source-id mono">{{ sec.task_id }}</span>
                  <span class="source-title">{{ sec.title }}</span>
                </div>

                <div class="agg-section-meta">
                  <span class="meta-chip mono">{{ sec.agent_id }}</span>
                  <span class="meta-chip mono">{{ sec.model_id }}</span>
                  <StatusBadge
                    v-if="store.taskStates[sec.task_id]"
                    :status="store.taskStates[sec.task_id]!.status"
                    compact
                  />
                  <button
                    type="button"
                    class="jump-task-btn"
                    title="在执行可视化中检查此任务"
                    @click="inspectTaskInVisualizer(sec.task_id)"
                  >
                    <span>检查</span>
                    <ArrowRight :size="11" />
                  </button>
                </div>
              </header>

              <pre class="agg-section-content">{{ sec.content }}</pre>
            </article>
          </div>

          <div v-else class="merged-well-wrap">
            <pre class="lab-code-well merged-pre">{{ store.aggregation.merged_output }}</pre>
          </div>
        </div>
      </div>
    </div>

    <!-- Right Pane: Evaluator Rubric & Replan Loop -->
    <aside ref="rightPaneRef" class="eval-right">
      <PanelHeader
        title="Evaluator 质量评估与重规划闭环"
        :meta="
          store.evaluations.length > 0
            ? `共 ${store.evaluations.length} 轮评估`
            : '待评估'
        "
      />

      <div class="eval-right-body pane-scroll">
        <!-- Replan Loop Trace -->
        <div
          v-if="replanLoopSteps"
          class="replan-trace"
          data-testid="replan-loop-trace"
        >
          <div class="replan-trace-head">
            <RefreshCw :size="13" class="trace-icon" />
            <span>重规划与动态任务闭环轨迹</span>
          </div>

          <ol class="trace-steps">
            <li
              v-if="replanLoopSteps.hasEvalFail"
              class="trace-step is-warn"
            >
              <XCircle :size="13" />
              <span>evaluation_failed（首轮未达准出线）</span>
            </li>
            <li
              v-if="replanLoopSteps.hasReplan"
              class="trace-step is-accent"
            >
              <RefreshCw :size="13" />
              <span>replan（规划修正策略）</span>
            </li>
            <li
              v-if="replanLoopSteps.insertedIds.length > 0"
              class="trace-step is-accent"
            >
              <GitBranch :size="13" />
              <span class="mono">
                task_inserted（{{ replanLoopSteps.insertedIds.join(', ') }}）
              </span>
            </li>
            <li
              class="trace-step"
              :class="replanLoopSteps.evalPassedAfter || replanLoopSteps.anyEvalPassed ? 'is-pass' : 'is-pending'"
            >
              <CheckCircle2 :size="13" />
              <span>
                {{
                  replanLoopSteps.evalPassedAfter || replanLoopSteps.anyEvalPassed
                    ? 'evaluation_completed（二次评估通过）'
                    : '等待重新聚合与复评...'
                }}
              </span>
            </li>
          </ol>
        </div>

        <!-- Empty State when no evaluations yet -->
        <div v-if="store.evaluations.length === 0" class="empty-wrap">
          <EmptyState
            title="尚未生成评估结果"
            description="Evaluator 将从完整性、一致性、目标覆盖度与结构格式四个维度打分；若首轮未通过，将自动重规划并插入修正任务。"
            action-label="运行评估失败 → 重规划预设"
            @action="runReplanPreset"
          />
        </div>

        <!-- Evaluation Rounds -->
        <div v-else class="eval-rounds" data-testid="eval-rounds-list">
          <section
            v-for="(ev, idx) in store.evaluations"
            :key="`eval-round-${ev.iteration ?? idx + 1}-${idx}`"
            class="eval-card"
            :class="ev.passed ? 'is-passed' : 'is-failed'"
          >
            <header class="eval-card-head">
              <div class="eval-round-title">
                <span class="round-tag mono">第 {{ ev.iteration ?? idx + 1 }} 轮评估</span>
                <span
                  class="verdict-pill"
                  :class="ev.passed ? 'is-pass' : 'is-fail'"
                >
                  <CheckCircle2 v-if="ev.passed" :size="12" />
                  <XCircle v-else :size="12" />
                  <span>{{ ev.passed ? '评估通过' : '未通过 · 需重规划' }}</span>
                </span>
              </div>

              <div class="score-readout mono-num">
                <span class="score-value">{{ Math.round(ev.score) }}</span>
                <span class="score-max">/ 100</span>
              </div>
            </header>

            <p class="eval-feedback">{{ ev.feedback }}</p>

            <div class="checks-list">
              <div
                v-for="chk in ev.checks"
                :key="chk.name"
                class="check-row"
                :class="chk.passed ? 'is-pass' : 'is-fail'"
              >
                <div class="check-head">
                  <span class="check-name">
                    <CheckCircle2 v-if="chk.passed" :size="13" class="check-icon" />
                    <XCircle v-else :size="13" class="check-icon" />
                    <span>{{ chk.name }}</span>
                  </span>
                  <span class="check-status mono">
                    {{ chk.passed ? 'PASS' : 'FAIL' }}
                  </span>
                </div>
                <p class="check-detail">{{ chk.detail }}</p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </aside>
  </section>
</template>

<style scoped>
.eval-lab {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 410px;
  grid-template-rows: minmax(0, 1fr);
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

.eval-left {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  max-height: 100%;
  overflow: hidden;
  border-right: 1px solid var(--border-subtle);
  background-color: var(--bg-panel);
}

.eval-right {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  max-height: 100%;
  overflow: hidden;
  background-color: var(--bg-panel);
}

/* Top Experiment Control Strip */
.experiment-strip {
  display: flex;
  flex-direction: column;
  border-bottom: 1px solid var(--border-subtle);
  background-color: var(--bg-panel);
  flex-shrink: 0;
}

.strip-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 14px;
  border-bottom: 1px solid var(--border-subtle);
  background-color: var(--bg-well);
  flex-wrap: wrap;
}

.toggle-control {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  user-select: none;
}

.toggle-control input[type='checkbox'] {
  accent-color: var(--accent-primary);
  width: 14px;
  height: 14px;
  margin: 0;
}

.toggle-label {
  font-size: 12.5px;
  color: var(--ink-primary);
  font-weight: 500;
}

.run-meta-pills {
  display: flex;
  align-items: center;
  gap: 6px;
}

.failed-recovery-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 14px;
  background-color: var(--danger-bg);
  border-bottom: 1px solid var(--danger-border);
  font-size: 12.5px;
  color: var(--ink-primary);
}

.failed-recovery-info {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.icon-danger {
  color: var(--danger-ink);
  flex-shrink: 0;
}

.failed-recovery-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.control-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
}

.control-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 11px 14px;
  min-width: 0;
}

.control-block--right {
  border-left: 1px solid var(--border-subtle);
}

.block-head {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.block-head h4 {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
  white-space: nowrap;
}

.block-hint {
  font-size: 11.5px;
  color: var(--ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.block-icon {
  color: var(--accent-highlight);
  flex-shrink: 0;
}

.inline-form-row {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  min-width: 0;
}

.compact-field {
  flex: 1;
  min-width: 0;
}

.attempt-field {
  width: 96px;
  flex-shrink: 0;
}

.type-field {
  width: 112px;
  flex-shrink: 0;
}

.action-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.chip-list {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.injection-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 7px;
  border-radius: var(--radius-control);
  background-color: var(--status-failed-tint);
  border: 1px solid var(--danger-border);
  color: var(--danger-ink);
  font-size: 11.5px;
}

.chip-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  padding: 0;
  color: inherit;
  opacity: 0.75;
}

.chip-remove:hover {
  opacity: 1;
}

.clear-link {
  background: transparent;
  border: none;
  font-size: 11.5px;
  color: var(--ink-secondary);
  padding: 2px 4px;
}

.clear-link:hover {
  color: var(--ink-primary);
}

.muted-note {
  font-size: 11.5px;
  color: var(--ink-muted);
  line-height: 1.45;
}

.dep-picker-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.dep-chips {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.dep-chip {
  height: 22px;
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

.dep-chip:hover {
  border-color: var(--border-active);
  color: var(--ink-primary);
}

.dep-chip.is-selected {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--ink-primary);
}

.insert-notice {
  font-size: 11.5px;
  color: var(--status-completed);
}

/* Aggregator Pane */
.agg-pane {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  background-color: var(--bg-canvas);
}

.agg-subbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--border-subtle);
  background-color: var(--bg-panel);
  flex-shrink: 0;
}

.agg-subbar-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.agg-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
  white-space: nowrap;
}

.agg-order {
  font-size: 11.5px;
  color: var(--accent-highlight);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.agg-subbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.segmented {
  display: inline-flex;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  padding: 2px;
}

.seg-btn {
  height: 24px;
  padding: 0 9px;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 11.5px;
  font-weight: 500;
  transition:
    background-color var(--transition-fast),
    color var(--transition-fast);
}

.seg-btn.is-active {
  background-color: var(--bg-active);
  color: var(--ink-primary);
}

.agg-body {
  flex: 1;
  padding: 14px;
}

.empty-wrap {
  padding: 16px 4px;
}

.sections-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.agg-summary-line {
  font-size: 12.5px;
  color: var(--ink-secondary);
  padding: 8px 12px;
  background-color: var(--bg-panel);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-panel);
}

.agg-section-row {
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-panel);
  background-color: var(--bg-panel);
  overflow: hidden;
}

.agg-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
}

.agg-section-title-group {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.order-index {
  font-size: 11px;
  color: var(--ink-muted);
}

.source-id {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--accent-highlight);
}

.source-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.agg-section-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.meta-chip {
  font-size: 11px;
  padding: 2px 6px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  color: var(--ink-secondary);
}

.jump-task-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 22px;
  padding: 0 7px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-button);
  background-color: var(--bg-panel);
  color: var(--ink-secondary);
  font-size: 11px;
}

.jump-task-btn:hover {
  background-color: var(--bg-active);
  color: var(--ink-primary);
}

.agg-section-content {
  padding: 10px 12px;
  font-family: var(--font-sans);
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--ink-secondary);
  white-space: pre-wrap;
  word-break: break-word;
}

.merged-well-wrap {
  display: flex;
  flex-direction: column;
}

.merged-pre {
  white-space: pre-wrap;
  word-break: break-word;
}

/* Right Pane: Evaluator */
.eval-right-body {
  flex: 1;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.replan-trace {
  border: 1px solid var(--accent-border);
  border-radius: var(--radius-panel);
  background-color: var(--bg-well);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.replan-trace-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-primary);
}

.trace-icon {
  color: var(--accent-highlight);
}

.trace-steps {
  list-style: none;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.trace-step {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  color: var(--ink-secondary);
}

.trace-step.is-warn {
  color: var(--status-failed);
}

.trace-step.is-accent {
  color: var(--accent-highlight);
}

.trace-step.is-pass {
  color: var(--status-completed);
}

.trace-step.is-pending {
  color: var(--ink-muted);
}

.eval-rounds {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.eval-card {
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-panel);
  background-color: var(--bg-well);
  overflow: hidden;
}

.eval-card.is-passed {
  border-color: color-mix(in srgb, var(--status-completed) 42%, var(--border-subtle));
}

.eval-card.is-failed {
  border-color: color-mix(in srgb, var(--status-failed) 45%, var(--border-subtle));
}

.eval-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  background-color: var(--bg-surface);
  border-bottom: 1px solid var(--border-subtle);
}

.eval-round-title {
  display: flex;
  align-items: center;
  gap: 8px;
}

.round-tag {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-primary);
}

.verdict-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 7px;
  border-radius: var(--radius-control);
  font-size: 11px;
  font-weight: 500;
}

.verdict-pill.is-pass {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
  border: 1px solid color-mix(in srgb, var(--status-completed) 40%, transparent);
}

.verdict-pill.is-fail {
  background-color: var(--status-failed-tint);
  color: var(--status-failed);
  border: 1px solid color-mix(in srgb, var(--status-failed) 40%, transparent);
}

.score-readout {
  display: flex;
  align-items: baseline;
  gap: 2px;
}

.score-value {
  font-size: 18px;
  font-weight: 600;
  color: var(--ink-primary);
}

.score-max {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.eval-feedback {
  padding: 9px 12px;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--ink-secondary);
  border-bottom: 1px solid var(--border-subtle);
}

.checks-list {
  display: flex;
  flex-direction: column;
}

.check-row {
  padding: 9px 12px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.check-row:last-child {
  border-bottom: none;
}

.check-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.check-name {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.check-row.is-pass .check-icon,
.check-row.is-pass .check-status {
  color: var(--status-completed);
}

.check-row.is-fail .check-icon,
.check-row.is-fail .check-status {
  color: var(--status-failed);
}

.check-status {
  font-size: 10.5px;
  font-weight: 600;
}

.check-detail {
  font-size: 12px;
  line-height: 1.45;
  color: var(--ink-secondary);
  padding-left: 19px;
}

.replan-label-short,
.run-label-short {
  display: none;
}

@media (max-width: 1420px) {
  .replan-label-full,
  .run-label-full {
    display: none;
  }

  .replan-label-short,
  .run-label-short {
    display: inline;
  }
}

@media (max-width: 1360px) {
  .eval-lab {
    grid-template-columns: minmax(0, 1fr) 368px;
  }
}

@media (max-width: 1180px) {
  .eval-lab {
    grid-template-columns: minmax(0, 1fr) 350px;
  }

  .control-split {
    grid-template-columns: minmax(0, 1fr);
  }

  .control-block--right {
    border-left: none;
    border-top: 1px solid var(--border-subtle);
  }
}

@media (max-width: 960px) {
  .eval-lab {
    grid-template-columns: minmax(0, 1fr);
    overflow: visible;
  }

  .eval-left {
    border-right: none;
    border-bottom: 1px solid var(--border-subtle);
  }
}
</style>
