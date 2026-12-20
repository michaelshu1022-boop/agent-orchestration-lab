<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { gsap } from 'gsap'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Cpu,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  StepForward,
} from 'lucide-vue-next'
import {
  useLabStore,
  type DagPacket,
  type RunEvent,
  type TaskNode,
  type TaskRuntimeState,
} from '@/contracts'
import DagCanvas from '@/components/dag/DagCanvas.vue'
import PanelHeader from '@/components/ui/PanelHeader.vue'
import LabButton from '@/components/ui/LabButton.vue'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import EmptyState from '@/components/ui/EmptyState.vue'

const store = useLabStore()

const SPEED_OPTIONS = [0.5, 1, 2, 4] as const

type EventFilterMode = 'all' | 'tasks' | 'control'
const eventFilter = ref<EventFilterMode>('all')
const timelineListRef = ref<HTMLElement | null>(null)
const timelineWrapRef = ref<HTMLElement | null>(null)

let gsapCtx: gsap.Context | null = null
let gsapMm: gsap.MatchMedia | null = null

const tasks = computed<TaskNode[]>(() => store.currentPlan?.tasks ?? [])

const selectedTask = computed<TaskNode | null>(() => {
  if (!tasks.value.length) return null
  if (store.selectedTaskId) {
    const found = tasks.value.find((t) => t.id === store.selectedTaskId)
    if (found) return found
  }
  return tasks.value[0] ?? null
})

const selectedRuntime = computed<TaskRuntimeState | null>(() => {
  if (!selectedTask.value) return null
  return store.taskStates[selectedTask.value.id] ?? null
})

// Compute live animated DAG packets from runtime task states & events
const activePackets = computed<DagPacket[]>(() => {
  const packets: DagPacket[] = []
  const states = store.taskStates
  const taskList = tasks.value

  for (const task of taskList) {
    const targetState = states[task.id]
    if (!targetState) continue

    const isReceiving =
      targetState.status === 'ready' ||
      targetState.status === 'running' ||
      targetState.status === 'retrying'

    if (isReceiving) {
      for (const depId of task.depends_on) {
        const depState = states[depId]
        if (depState?.status === 'completed') {
          packets.push({
            id: `pkt-${depId}-${task.id}-a${targetState.attempt}`,
            fromTaskId: depId,
            toTaskId: task.id,
            status: targetState.status === 'retrying' ? 'retry' : 'active',
          })
        }
      }
    }
  }

  return packets
})

const visibleEvents = computed<RunEvent[]>(() => {
  const base = store.events.filter((e) => e.type !== 'task_token')
  if (eventFilter.value === 'all') return base
  if (eventFilter.value === 'tasks') {
    return base.filter(
      (e) =>
        e.type.startsWith('task_') ||
        e.type === 'agent_routed' ||
        e.type === 'plan_ready'
    )
  }
  return base.filter(
    (e) =>
      e.type.startsWith('aggregation_') ||
      e.type.startsWith('evaluation_') ||
      e.type === 'replan' ||
      e.type === 'task_inserted' ||
      e.type.startsWith('run_')
  )
})

function formatEventTime(ts: number): string {
  const ms = ts > 1e12 ? ts : ts * 1000
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return '--:--:--'
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  const milli = String(date.getMilliseconds()).padStart(3, '0')
  return `${hh}:${mm}:${ss}.${milli}`
}

function getEventTone(type: RunEvent['type']): string {
  if (type === 'task_completed' || type === 'evaluation_completed' || type === 'run_completed') {
    return 'is-completed'
  }
  if (type === 'task_failed' || type === 'evaluation_failed' || type === 'run_failed') {
    return 'is-failed'
  }
  if (type === 'task_retry' || type === 'replan' || type === 'task_inserted') {
    return 'is-retrying'
  }
  if (type === 'task_started' || type === 'task_dispatched' || type === 'run_started') {
    return 'is-running'
  }
  if (type === 'task_waiting' || type === 'run_paused') {
    return 'is-waiting'
  }
  return 'is-neutral'
}

function summarizeEvent(event: RunEvent): string {
  const p = (event.payload ?? {}) as Record<string, unknown>
  switch (event.type) {
    case 'run_started':
      return `启动编排运行（策略 ${String(p.routing_policy ?? store.routingPolicy)}，共 ${String(p.task_count ?? tasks.value.length)} 个任务）`
    case 'plan_ready':
      return 'DAG 计划就绪并通过依赖校验'
    case 'agent_routed':
      return `路由至 ${event.agent_id ?? '-'} / ${event.model_id ?? '-'}${typeof p.route_reason === 'string' ? ` · ${p.route_reason}` : ''}`
    case 'task_waiting': {
      const deps = Array.isArray(p.waiting_on) ? p.waiting_on.join(', ') : ''
      return deps ? `等待上游依赖完成：[${deps}]` : '等待上游依赖'
    }
    case 'task_ready':
      return `前置依赖已满足，进入就绪队列${typeof p.wave_size === 'number' && p.wave_size > 1 ? `（并行波次 ${p.wave_size}）` : ''}`
    case 'task_dispatched':
      return `派发给 ${event.agent_id ?? 'worker'}（第 ${String(p.attempt ?? 1)} 次尝试）`
    case 'task_started':
      return `开始执行（${event.model_id ?? '-'}）`
    case 'task_completed': {
      const lat = typeof p.latency_ms === 'number' ? `${p.latency_ms}ms` : ''
      const tok = typeof p.total_tokens === 'number' ? `${p.total_tokens} tok` : ''
      return `执行完成 ${[lat, tok].filter(Boolean).join(' · ')}`
    }
    case 'task_failed':
      return typeof p.error === 'string' ? p.error : '任务执行失败'
    case 'task_retry':
      return `准备第 ${String(p.attempt ?? 2)} 次重试${typeof p.reason === 'string' ? `：${p.reason}` : ''}`
    case 'aggregation_started':
      return `开始聚合 ${String(p.task_count ?? '')} 个子任务产出`
    case 'aggregation_completed':
      return typeof p.summary === 'string' ? p.summary : '结果聚合完成'
    case 'evaluation_started':
      return `开始第 ${String(p.iteration ?? p.round ?? 1)} 轮质量评估`
    case 'evaluation_failed':
      return typeof p.feedback === 'string'
        ? p.feedback
        : `评估未通过（${String(p.score ?? '')} 分）`
    case 'evaluation_completed':
      return typeof p.feedback === 'string'
        ? p.feedback
        : `评估通过（${String(p.score ?? '')} 分）`
    case 'replan':
      return typeof p.reason === 'string' ? `触发重规划：${p.reason}` : '触发自动重规划'
    case 'task_inserted': {
      const taskObj = p.task as { title?: string } | undefined
      return `动态插入任务 ${event.task_id ?? ''} ${taskObj?.title ? `「${taskObj.title}」` : ''}`
    }
    case 'run_paused':
      return '调度器已暂停'
    case 'run_resumed':
      return '调度器已恢复连续运行'
    case 'run_completed':
      return `编排运行完成（评估得分 ${String(p.score ?? '-')}）`
    case 'run_failed':
      return typeof p.reason === 'string' ? p.reason : '编排运行终止于失败状态'
    case 'log':
      return typeof p.message === 'string' ? p.message : '运行日志'
    default:
      return event.type
  }
}

function handleEventRowClick(event: RunEvent) {
  if (event.task_id) {
    store.selectTask(event.task_id)
  }
}

function animateLatestEventRow() {
  if (!timelineListRef.value || !timelineWrapRef.value) return
  const latestRow = timelineListRef.value.lastElementChild as HTMLElement | null
  if (!latestRow) return

  // Auto-scroll smoothly if user is near bottom
  const scroller = timelineListRef.value
  const distanceFromBottom =
    scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight
  if (distanceFromBottom < 120) {
    scroller.scrollTop = scroller.scrollHeight
  }

  gsapMm?.revert()
  gsapMm = gsap.matchMedia()
  gsapMm.add('(prefers-reduced-motion: reduce)', () => {
    gsap.set(latestRow, { autoAlpha: 1, y: 0 })
  })
  gsapMm.add('(prefers-reduced-motion: no-preference)', () => {
    gsapCtx?.add(() => {
      gsap.fromTo(
        latestRow,
        { autoAlpha: 0, y: 6 },
        { autoAlpha: 1, y: 0, duration: 0.2, ease: 'power2.out' }
      )
    })
  })
}

watch(
  () => visibleEvents.value.length,
  async (newLen, oldLen) => {
    if (newLen > (oldLen ?? 0)) {
      await nextTick()
      animateLatestEventRow()
    }
  }
)

onMounted(() => {
  if (timelineWrapRef.value) {
    gsapCtx = gsap.context(() => {}, timelineWrapRef.value)
  }
})

onUnmounted(() => {
  gsapCtx?.revert()
  gsapMm?.revert()
})
</script>

<template>
  <section class="exec-visualizer" data-testid="execution-visualizer">
    <!-- Top Telemetry & Transport Strip -->
    <header class="telemetry-strip">
      <div class="telemetry-metrics" data-testid="telemetry-metrics">
        <div class="metric-cell">
          <span class="metric-label">任务完成</span>
          <span class="metric-value mono-num">
            {{ store.metrics.completedCount }} / {{ store.metrics.totalTasks }}
          </span>
        </div>

        <div class="metric-cell">
          <span class="metric-label">失败数</span>
          <span
            class="metric-value mono-num"
            :class="{ 'is-danger': store.metrics.failedCount > 0 }"
          >
            {{ store.metrics.failedCount }}
          </span>
        </div>

        <div class="metric-cell">
          <span class="metric-label">当前 / 最大并行度</span>
          <span
            class="metric-value mono-num"
            :class="{ 'is-accent': store.metrics.maxParallelism >= 2 }"
          >
            {{ store.metrics.runningCount }} / {{ store.metrics.maxParallelism }}
          </span>
        </div>

        <div class="metric-cell">
          <span class="metric-label">总 Token</span>
          <span class="metric-value mono-num">
            {{ store.metrics.totalTokens.toLocaleString() }}
          </span>
        </div>

        <div class="metric-cell">
          <span class="metric-label">累计耗时</span>
          <span class="metric-value mono-num">
            {{ store.metrics.totalLatencyMs }} ms
          </span>
        </div>

        <div class="metric-cell">
          <span class="metric-label">估算成本</span>
          <span class="metric-value mono-num">
            ${{ store.metrics.totalCostUsd.toFixed(5) }}
            <span class="estimate-tag">估算</span>
          </span>
        </div>
      </div>

      <div class="transport-bar">
        <LabButton
          variant="primary"
          size="sm"
          :disabled="store.runStatus === 'running' || tasks.length === 0"
          data-testid="exec-start-btn"
          @click="store.startRun()"
        >
          <Play :size="13" />
          <span>开始</span>
        </LabButton>

        <LabButton
          v-if="store.runStatus === 'running'"
          variant="secondary"
          size="sm"
          data-testid="exec-pause-btn"
          @click="store.pauseRun()"
        >
          <Pause :size="13" />
          <span>暂停</span>
        </LabButton>

        <LabButton
          v-else-if="store.runStatus === 'paused'"
          variant="secondary"
          size="sm"
          data-testid="exec-resume-btn"
          @click="store.resumeRun()"
        >
          <Play :size="13" />
          <span>继续</span>
        </LabButton>

        <LabButton
          variant="secondary"
          size="sm"
          :disabled="tasks.length === 0 || store.runStatus === 'completed'"
          data-testid="exec-step-btn"
          @click="store.stepRun()"
        >
          <StepForward :size="13" />
          <span>单步</span>
        </LabButton>

        <LabButton
          variant="ghost"
          size="sm"
          :disabled="store.runStatus === 'idle' && store.events.length === 0"
          data-testid="exec-reset-btn"
          @click="store.resetRun()"
        >
          <RotateCcw :size="13" />
          <span>重置</span>
        </LabButton>

        <div class="speed-group" role="group" aria-label="播放速度">
          <button
            v-for="spd in SPEED_OPTIONS"
            :key="spd"
            type="button"
            class="speed-chip mono-num"
            :class="{ 'is-active': store.speed === spd }"
            @click="store.setSpeed(spd)"
          >
            {{ spd }}×
          </button>
        </div>

        <LabButton
          variant="ghost"
          size="sm"
          @click="store.setActiveModule('evaluation')"
        >
          <span>结果评估</span>
          <ArrowRight :size="12" />
        </LabButton>
      </div>
    </header>

    <!-- Main Asymmetric Split: DAG + Timeline on Left | Selected Task Detail on Right -->
    <div class="exec-body">
      <div class="exec-left">
        <!-- Left-Top: Live Animated Readonly DAG Canvas -->
        <div class="dag-stage">
          <DagCanvas
            :tasks="tasks"
            :readonly="true"
            :show-parallel-lanes="true"
            :task-states="store.taskStates"
            :selected-task-id="store.selectedTaskId"
            :active-packets="activePackets"
            :is-paused="store.runStatus === 'paused'"
            :speed="store.speed"
            @select-task="(id) => store.selectTask(id)"
          />
        </div>

        <!-- Left-Bottom: Live Chronological Event Timeline -->
        <section ref="timelineWrapRef" class="timeline-pane">
          <PanelHeader
            title="实时事件流时间轴"
            :meta="`${visibleEvents.length} 条事件`"
          >
            <template #actions>
              <div class="timeline-filters">
                <button
                  type="button"
                  class="filter-pill"
                  :class="{ 'is-active': eventFilter === 'all' }"
                  @click="eventFilter = 'all'"
                >
                  全部
                </button>
                <button
                  type="button"
                  class="filter-pill"
                  :class="{ 'is-active': eventFilter === 'tasks' }"
                  @click="eventFilter = 'tasks'"
                >
                  任务调度
                </button>
                <button
                  type="button"
                  class="filter-pill"
                  :class="{ 'is-active': eventFilter === 'control' }"
                  @click="eventFilter = 'control'"
                >
                  聚合与评估
                </button>
              </div>
            </template>
          </PanelHeader>

          <div
            ref="timelineListRef"
            class="timeline-stream pane-scroll"
            data-testid="event-timeline"
          >
            <div v-if="visibleEvents.length === 0" class="timeline-empty">
              <Activity :size="14" class="empty-icon" />
              <span>点击顶部「开始」或「单步」后，调度器、Worker 与评估器事件将按序号实时呈现。</span>
            </div>

            <button
              v-for="ev in visibleEvents"
              :key="`${ev.seq}-${ev.type}`"
              type="button"
              class="timeline-row"
              :class="{
                'is-clickable': Boolean(ev.task_id),
                'is-selected': Boolean(ev.task_id && ev.task_id === store.selectedTaskId),
              }"
              @click="handleEventRowClick(ev)"
            >
              <span class="ev-seq mono-num">#{{ String(ev.seq).padStart(3, '0') }}</span>
              <span class="ev-time mono-num">{{ formatEventTime(ev.ts) }}</span>
              <span class="ev-type mono" :class="getEventTone(ev.type)">
                {{ ev.type }}
              </span>
              <span v-if="ev.task_id" class="ev-task mono">{{ ev.task_id }}</span>
              <span v-else class="ev-task is-empty mono">--</span>
              <span class="ev-summary">{{ summarizeEvent(ev) }}</span>
            </button>
          </div>
        </section>
      </div>

      <!-- Right Rail: Selected Task / Agent Execution Inspector -->
      <aside class="exec-right" data-testid="task-inspector">
        <PanelHeader
          title="任务 / Agent 执行详情"
          :meta="selectedTask ? selectedTask.id : '未选中'"
        >
          <template #actions>
            <StatusBadge
              v-if="selectedRuntime"
              :status="selectedRuntime.status"
              compact
            />
          </template>
        </PanelHeader>

        <div class="inspector-body pane-scroll">
          <div v-if="!selectedTask" class="empty-wrap">
            <EmptyState
              title="未选择任务节点"
              description="点击左侧 DAG 中的任意节点或事件流中的任务条目，即可查看该节点的输入、输出、Token 与耗时详情。"
            />
          </div>

          <template v-else>
            <!-- Task Header Summary -->
            <div class="detail-section">
              <div class="detail-title-row">
                <span class="task-id-pill mono">{{ selectedTask.id }}</span>
                <span class="task-type-pill mono">{{ selectedTask.task_type }}</span>
                <span class="task-type-pill mono">{{ selectedTask.complexity }}</span>
              </div>
              <h2 class="detail-title">{{ selectedTask.title }}</h2>
              <p class="detail-desc">{{ selectedTask.description }}</p>
            </div>

            <!-- Failed Banner + Manual Retry -->
            <div
              v-if="selectedRuntime?.status === 'failed'"
              class="failed-detail-box"
              data-testid="inspector-failed-box"
            >
              <div class="failed-detail-head">
                <AlertTriangle :size="14" class="icon-danger" />
                <span>任务执行失败</span>
              </div>
              <p class="failed-detail-msg">
                {{ selectedRuntime.error || '节点执行异常，可点击下方按钮手动重试。' }}
              </p>
              <LabButton
                variant="danger"
                size="sm"
                data-testid="inspector-retry-btn"
                @click="store.retryTask(selectedTask.id)"
              >
                <RefreshCw :size="12" />
                <span>重试此任务</span>
              </LabButton>
            </div>

            <!-- Structured Telemetry Grid -->
            <div class="detail-section">
              <div class="kv-grid">
                <div class="kv-cell">
                  <span class="kv-key">分配 Agent</span>
                  <span class="kv-val mono">
                    <Cpu :size="12" class="kv-icon" />
                    {{ selectedRuntime?.agent_id || selectedTask.agent_id || '-' }}
                  </span>
                </div>

                <div class="kv-cell">
                  <span class="kv-key">执行模型</span>
                  <span class="kv-val mono">
                    {{ selectedRuntime?.model_id || selectedTask.model_id || '-' }}
                  </span>
                </div>

                <div class="kv-cell">
                  <span class="kv-key">尝试次数</span>
                  <span class="kv-val mono-num">
                    #{{ selectedRuntime?.attempt ?? 1 }}
                  </span>
                </div>

                <div class="kv-cell">
                  <span class="kv-key">执行耗时</span>
                  <span class="kv-val mono-num">
                    {{
                      selectedRuntime?.latency_ms !== undefined
                        ? `${selectedRuntime.latency_ms} ms`
                        : '--'
                    }}
                  </span>
                </div>

                <div class="kv-cell kv-cell--wide">
                  <span class="kv-key">Token 用量 (Prompt / Completion / Total)</span>
                  <span class="kv-val mono-num">
                    {{
                      selectedRuntime?.total_tokens !== undefined
                        ? `${selectedRuntime.prompt_tokens ?? 0} / ${selectedRuntime.completion_tokens ?? 0} / ${selectedRuntime.total_tokens}`
                        : '--'
                    }}
                  </span>
                </div>

                <div class="kv-cell kv-cell--wide">
                  <span class="kv-key">估算成本</span>
                  <span class="kv-val mono-num">
                    <template v-if="selectedRuntime?.cost_usd !== undefined">
                      ${{ selectedRuntime.cost_usd.toFixed(6) }}
                      <span class="estimate-tag">估算</span>
                    </template>
                    <template v-else>--</template>
                  </span>
                </div>
              </div>
            </div>

            <!-- Dependencies & Route Reason -->
            <div class="detail-section">
              <div class="sub-label">前置依赖</div>
              <div v-if="selectedTask.depends_on.length > 0" class="dep-link-row">
                <button
                  v-for="depId in selectedTask.depends_on"
                  :key="depId"
                  type="button"
                  class="dep-jump-chip mono"
                  @click="store.selectTask(depId)"
                >
                  {{ depId }}
                </button>
              </div>
              <span v-else class="muted-text">无前置依赖（根节点，可立即并行派发）</span>

              <div v-if="selectedRuntime?.waiting_on.length" class="waiting-line">
                <span class="sub-label">当前等待</span>
                <span class="waiting-val mono">
                  {{ selectedRuntime.waiting_on.join(', ') }}
                </span>
              </div>

              <div class="sub-label sub-label--spaced">路由理由</div>
              <p class="route-reason-text">
                {{ selectedTask.route_reason || '默认均衡策略路由' }}
              </p>
            </div>

            <!-- Input Payload -->
            <div class="detail-section">
              <div class="sub-label">输入上下文 (Input)</div>
              <pre
                v-if="selectedRuntime?.input"
                class="lab-code-well io-well"
                data-testid="inspector-input-well"
              >{{ selectedRuntime.input }}</pre>
              <div v-else-if="selectedRuntime?.status === 'running'" class="io-skeleton">
                <div class="lab-skeleton skel-line" />
                <div class="lab-skeleton skel-line skel-short" />
              </div>
              <p v-else class="muted-text">
                任务运行完成后，将在此展示传递给 Worker 的完整输入与上游上下文。
              </p>
            </div>

            <!-- Output Payload -->
            <div class="detail-section detail-section--last">
              <div class="sub-label">节点产出 (Output)</div>
              <pre
                v-if="selectedRuntime?.output"
                class="lab-code-well io-well"
                data-testid="inspector-output-well"
              >{{ selectedRuntime.output }}</pre>
              <div v-else-if="selectedRuntime?.status === 'running'" class="io-skeleton">
                <div class="lab-skeleton skel-line" />
                <div class="lab-skeleton skel-line" />
                <div class="lab-skeleton skel-line skel-short" />
              </div>
              <p v-else class="muted-text">
                尚未产生输出。启动运行后可实时查看该 Agent 的结构化产出。
              </p>
            </div>
          </template>
        </div>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.exec-visualizer {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

/* Top Telemetry & Transport Strip */
.telemetry-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 14px;
  background-color: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
  flex-wrap: wrap;
}

.telemetry-metrics {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}

.metric-cell {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding-right: 14px;
  border-right: 1px solid var(--border-subtle);
}

.metric-cell:last-child {
  border-right: none;
  padding-right: 0;
}

.metric-label {
  font-size: 11px;
  color: var(--ink-muted);
  line-height: 1.25;
}

.metric-value {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-primary);
  line-height: 1.3;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.metric-value.is-danger {
  color: var(--status-failed);
}

.metric-value.is-accent {
  color: var(--accent-highlight);
}

.estimate-tag {
  font-family: var(--font-sans);
  font-size: 10px;
  font-weight: 500;
  padding: 1px 5px;
  border-radius: 3px;
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  color: var(--ink-secondary);
}

.transport-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.speed-group {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  padding: 2px;
}

.speed-chip {
  height: 24px;
  padding: 0 7px;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 11.5px;
  transition:
    background-color var(--transition-fast),
    color var(--transition-fast);
}

.speed-chip:hover {
  color: var(--ink-primary);
}

.speed-chip.is-active {
  background-color: var(--accent-tint);
  color: var(--ink-primary);
}

/* Main Split */
.exec-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 390px;
  grid-template-rows: minmax(0, 1fr);
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.exec-left {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  max-height: 100%;
  overflow: hidden;
  border-right: 1px solid var(--border-subtle);
}

.dag-stage {
  flex: 1;
  min-height: 240px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

/* Bottom Event Timeline */
.timeline-pane {
  height: 210px;
  min-height: 210px;
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--border-subtle);
  background-color: var(--bg-panel);
  flex-shrink: 0;
}

.timeline-filters {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.filter-pill {
  height: 24px;
  padding: 0 8px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  color: var(--ink-secondary);
  font-size: 11px;
  font-weight: 500;
}

.filter-pill.is-active {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--ink-primary);
}

.timeline-stream {
  flex: 1;
  background-color: var(--bg-well);
}

.timeline-empty {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 16px 14px;
  font-size: 12px;
  color: var(--ink-muted);
}

.empty-icon {
  color: var(--accent-highlight);
  flex-shrink: 0;
}

.timeline-row {
  width: 100%;
  display: grid;
  grid-template-columns: 44px 86px 136px 56px minmax(0, 1fr);
  gap: 8px;
  align-items: center;
  text-align: left;
  padding: 6px 14px;
  border: none;
  border-bottom: 1px solid rgba(36, 42, 54, 0.7);
  background: transparent;
  font-size: 11.5px;
  color: var(--ink-primary);
  cursor: default;
}

.timeline-row.is-clickable {
  cursor: pointer;
}

.timeline-row.is-clickable:hover {
  background-color: var(--bg-surface);
}

.timeline-row.is-selected {
  background-color: var(--accent-tint);
}

.ev-seq,
.ev-time {
  color: var(--ink-muted);
  font-size: 11px;
}

.ev-type {
  font-size: 11px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: 3px;
  width: fit-content;
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  color: var(--ink-secondary);
}

.ev-type.is-completed {
  color: var(--status-completed);
  background-color: var(--status-completed-tint);
  border-color: color-mix(in srgb, var(--status-completed) 38%, transparent);
}

.ev-type.is-failed {
  color: var(--status-failed);
  background-color: var(--status-failed-tint);
  border-color: color-mix(in srgb, var(--status-failed) 40%, transparent);
}

.ev-type.is-retrying {
  color: var(--status-retrying);
  background-color: var(--status-retrying-tint);
  border-color: color-mix(in srgb, var(--status-retrying) 40%, transparent);
}

.ev-type.is-running {
  color: var(--status-running);
  background-color: var(--status-running-tint);
  border-color: color-mix(in srgb, var(--status-running) 40%, transparent);
}

.ev-type.is-waiting {
  color: var(--status-waiting);
  background-color: var(--status-waiting-tint);
  border-color: color-mix(in srgb, var(--status-waiting) 40%, transparent);
}

.ev-task {
  font-size: 11px;
  color: var(--accent-highlight);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ev-task.is-empty {
  color: var(--ink-muted);
}

.ev-summary {
  color: var(--ink-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Right Rail Inspector */
.exec-right {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  max-height: 100%;
  overflow: hidden;
  background-color: var(--bg-panel);
}

.inspector-body {
  flex: 1;
  padding: 0 14px;
}

.empty-wrap {
  padding: 16px 0;
}

.detail-section {
  padding: 12px 0;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.detail-section--last {
  border-bottom: none;
  padding-bottom: 18px;
}

.detail-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.task-id-pill {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--accent-highlight);
  padding: 2px 7px;
  border-radius: var(--radius-control);
  background-color: var(--accent-tint);
  border: 1px solid var(--accent-border);
}

.task-type-pill {
  font-size: 11px;
  color: var(--ink-secondary);
  padding: 2px 6px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
}

.detail-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
  line-height: 1.4;
}

.detail-desc {
  font-size: 12.5px;
  color: var(--ink-secondary);
  line-height: 1.5;
}

.failed-detail-box {
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: var(--radius-panel);
  background-color: var(--danger-bg);
  border: 1px solid var(--danger-border);
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: flex-start;
}

.failed-detail-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--danger-ink);
}

.icon-danger {
  color: var(--danger-ink);
}

.failed-detail-msg {
  font-size: 12px;
  color: var(--ink-primary);
  line-height: 1.45;
}

.kv-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.kv-cell {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 7px 9px;
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-control);
  min-width: 0;
}

.kv-cell--wide {
  grid-column: span 2;
}

.kv-key {
  font-size: 11px;
  color: var(--ink-muted);
}

.kv-val {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-primary);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kv-icon {
  color: var(--accent-highlight);
  flex-shrink: 0;
}

.sub-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.sub-label--spaced {
  margin-top: 4px;
}

.dep-link-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.dep-jump-chip {
  height: 22px;
  padding: 0 7px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-button);
  background-color: var(--bg-surface);
  color: var(--accent-highlight);
  font-size: 11.5px;
}

.dep-jump-chip:hover {
  background-color: var(--bg-active);
}

.waiting-line {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
}

.waiting-val {
  font-size: 11.5px;
  color: var(--status-waiting);
}

.route-reason-text {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.5;
}

.io-well {
  max-height: 190px;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 12px;
  padding: 10px 11px;
}

.io-skeleton {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-panel);
  background-color: var(--bg-well);
}

.skel-line {
  height: 11px;
  width: 100%;
}

.skel-short {
  width: 64%;
}

.muted-text {
  font-size: 12px;
  color: var(--ink-muted);
  line-height: 1.45;
}

@media (max-width: 1180px) {
  .exec-body {
    grid-template-columns: minmax(0, 1fr) 340px;
  }
}

@media (max-width: 960px) {
  .exec-body {
    grid-template-columns: minmax(0, 1fr);
    overflow: visible;
  }

  .exec-left {
    border-right: none;
    border-bottom: 1px solid var(--border-subtle);
  }

  .dag-stage {
    min-height: 340px;
  }

  .timeline-row {
    grid-template-columns: 40px 110px 46px minmax(0, 1fr);
  }

  .ev-time {
    display: none;
  }
}
</style>
