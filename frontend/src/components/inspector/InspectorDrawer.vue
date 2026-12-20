<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Terminal, FileCode2, Copy, Check, Filter } from 'lucide-vue-next'
import {
  useLabStore,
  type LogComponent,
  type LogLevel,
  type LogPayload,
  type RunEvent,
} from '@/contracts'
import SlideDrawer from '@/components/ui/SlideDrawer.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import LabButton from '@/components/ui/LabButton.vue'
import { INSPECTOR_SOURCE_FILES, type SourceFileEntry } from './sourceFiles'

const store = useLabStore()

type InspectorTab = 'logs' | 'source'
type ComponentFilter = 'all' | 'planner' | 'router' | 'scheduler' | 'worker' | 'aggregator' | 'evaluator'
type LevelFilter = 'all' | LogLevel

interface NormalizedLogEntry {
  seq: number
  ts: number
  level: LogLevel
  component: LogComponent
  taskId: string | null
  eventType: string
  message: string
}

const activeTab = ref<InspectorTab>('logs')
const componentFilter = ref<ComponentFilter>('all')
const levelFilter = ref<LevelFilter>('all')
const activeSourceId = ref<SourceFileEntry['id']>('workflow')
const copiedId = ref<string | null>(null)

const viewedLogs = ref(false)
const viewedSource = ref(false)

const COMPONENT_FILTERS: Array<{ id: ComponentFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'planner', label: 'planner' },
  { id: 'router', label: 'router' },
  { id: 'scheduler', label: 'scheduler' },
  { id: 'worker', label: 'worker' },
  { id: 'aggregator', label: 'aggregator' },
  { id: 'evaluator', label: 'evaluator' },
]

function inferComponent(event: RunEvent): LogComponent {
  if (event.type === 'log') {
    const payload = event.payload as Partial<LogPayload>
    if (payload.component) return payload.component
  }
  switch (event.type) {
    case 'plan_ready':
    case 'replan':
    case 'task_inserted':
      return 'planner'
    case 'agent_routed':
      return 'router'
    case 'task_ready':
    case 'task_waiting':
    case 'task_dispatched':
    case 'run_paused':
    case 'run_resumed':
      return 'scheduler'
    case 'task_started':
    case 'task_token':
    case 'task_completed':
    case 'task_failed':
    case 'task_retry':
    case 'task_skipped':
      return 'worker'
    case 'aggregation_started':
    case 'aggregation_completed':
      return 'aggregator'
    case 'evaluation_started':
    case 'evaluation_completed':
    case 'evaluation_failed':
      return 'evaluator'
    default:
      return 'system'
  }
}

function inferLevel(event: RunEvent): LogLevel {
  if (event.type === 'log') {
    const payload = event.payload as Partial<LogPayload>
    if (payload.level) return payload.level
  }
  if (
    event.type === 'task_failed' ||
    event.type === 'evaluation_failed' ||
    event.type === 'run_failed'
  ) {
    return 'error'
  }
  if (event.type === 'task_retry' || event.type === 'replan' || event.type === 'run_paused') {
    return 'warn'
  }
  return 'info'
}

function formatEventMessage(event: RunEvent): string {
  const payload = event.payload as Record<string, unknown>
  if (event.type === 'log' && typeof payload.message === 'string') {
    return payload.message
  }
  if (typeof payload.message === 'string') {
    return payload.message
  }
  if (typeof payload.route_reason === 'string') {
    return `分配 ${event.agent_id ?? '-'} / ${event.model_id ?? '-'}：${payload.route_reason}`
  }
  if (typeof payload.feedback === 'string') {
    const score = typeof payload.score === 'number' ? `（${payload.score} 分）` : ''
    return `${event.type}${score}：${payload.feedback}`
  }
  if (typeof payload.reason === 'string') {
    return `${event.type}：${payload.reason}`
  }
  if (typeof payload.error === 'string') {
    return `${event.type}：${payload.error}`
  }
  if (event.type === 'task_completed') {
    const latency = typeof payload.latency_ms === 'number' ? `${payload.latency_ms}ms` : ''
    const tokens = typeof payload.total_tokens === 'number' ? `${payload.total_tokens} tok` : ''
    return `任务完成 ${[latency, tokens].filter(Boolean).join(' · ')}`
  }
  return `${event.type}${event.task_id ? ` [${event.task_id}]` : ''}`
}

const normalizedLogs = computed<NormalizedLogEntry[]>(() => {
  return store.events
    .filter((ev) => ev.type !== 'task_token')
    .map((ev) => ({
      seq: ev.seq,
      ts: ev.ts,
      level: inferLevel(ev),
      component: inferComponent(ev),
      taskId: ev.task_id ?? null,
      eventType: ev.type,
      message: formatEventMessage(ev),
    }))
})

const filteredLogs = computed(() => {
  return normalizedLogs.value.filter((entry) => {
    if (componentFilter.value !== 'all' && entry.component !== componentFilter.value) {
      return false
    }
    if (levelFilter.value !== 'all' && entry.level !== levelFilter.value) {
      return false
    }
    return true
  })
})

const currentSource = computed<SourceFileEntry>(
  () =>
    INSPECTOR_SOURCE_FILES.find((f) => f.id === activeSourceId.value) ??
    INSPECTOR_SOURCE_FILES[0]
)

const sourceLines = computed(() => currentSource.value.code.split('\n'))

function formatTimestamp(ts: number): string {
  const ms = ts > 1e12 ? ts : ts * 1000
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return '--:--:--'
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  const milli = String(date.getMilliseconds()).padStart(3, '0')
  return `${hh}:${mm}:${ss}.${milli}`
}

function checkInspectorMission() {
  if (viewedLogs.value && viewedSource.value) {
    store.recordAction('inspector_viewed')
  }
}

function switchTab(tab: InspectorTab) {
  activeTab.value = tab
  if (tab === 'logs') viewedLogs.value = true
  if (tab === 'source') viewedSource.value = true
  checkInspectorMission()
}

watch(
  () => store.inspectorOpen,
  (isOpen) => {
    if (isOpen) {
      if (activeTab.value === 'logs') viewedLogs.value = true
      if (activeTab.value === 'source') viewedSource.value = true
      checkInspectorMission()
    }
  },
  { immediate: true }
)

async function copyCurrentSource() {
  try {
    await navigator.clipboard.writeText(currentSource.value.code)
    copiedId.value = currentSource.value.id
    window.setTimeout(() => {
      if (copiedId.value === currentSource.value.id) {
        copiedId.value = null
      }
    }, 1800)
  } catch {
    // Clipboard unavailable in restricted context
  }
}

function jumpToScheduler() {
  store.setInspectorOpen(false)
  store.setActiveModule('scheduler')
}
</script>

<template>
  <SlideDrawer
    :open="store.inspectorOpen"
    title="底层运行检查抽屉"
    subtitle="实时事件日志与仓库真实后端源码对照"
    width="680px"
    @close="store.setInspectorOpen(false)"
  >
    <!-- Top Tabs -->
    <div class="inspector-tabs" role="tablist" aria-label="检查抽屉标签页">
      <button
        type="button"
        role="tab"
        class="inspector-tab"
        :class="{ 'is-active': activeTab === 'logs' }"
        :aria-selected="activeTab === 'logs'"
        data-testid="inspector-tab-logs"
        @click="switchTab('logs')"
      >
        <Terminal :size="14" />
        <span>运行日志</span>
        <span class="tab-count mono-num">{{ normalizedLogs.length }}</span>
      </button>

      <button
        type="button"
        role="tab"
        class="inspector-tab"
        :class="{ 'is-active': activeTab === 'source' }"
        :aria-selected="activeTab === 'source'"
        data-testid="inspector-tab-source"
        @click="switchTab('source')"
      >
        <FileCode2 :size="14" />
        <span>关键源码</span>
        <span class="tab-count mono-num">{{ INSPECTOR_SOURCE_FILES.length }}</span>
      </button>
    </div>

    <!-- Logs Tab -->
    <div v-if="activeTab === 'logs'" class="tab-panel">
      <div class="filter-bar">
        <div class="component-chips">
          <Filter :size="13" class="filter-icon" />
          <button
            v-for="comp in COMPONENT_FILTERS"
            :key="comp.id"
            type="button"
            class="filter-chip"
            :class="{ 'is-active': componentFilter === comp.id }"
            @click="componentFilter = comp.id"
          >
            {{ comp.label }}
          </button>
        </div>

        <label class="level-filter">
          <span class="sr-only">按日志级别筛选</span>
          <select v-model="levelFilter" class="lab-select level-select">
            <option value="all">全部级别</option>
            <option value="info">INFO</option>
            <option value="warn">WARN</option>
            <option value="error">ERROR</option>
            <option value="debug">DEBUG</option>
          </select>
        </label>
      </div>

      <div class="log-stream pane-scroll">
        <div v-if="filteredLogs.length === 0" class="empty-wrap">
          <EmptyState
            title="暂无匹配的运行日志"
            :description="
              normalizedLogs.length === 0
                ? '启动一次任务编排运行后，planner、router、scheduler、worker、aggregator 与 evaluator 的实时日志将汇聚于此。'
                : '当前筛选条件下没有日志条目，可切换组件或日志级别查看。'
            "
            :action-label="normalizedLogs.length === 0 ? '前往智能调度并运行' : undefined"
            @action="jumpToScheduler"
          />
        </div>

        <div v-else class="log-table">
          <div
            v-for="entry in filteredLogs"
            :key="`${entry.seq}-${entry.eventType}`"
            class="log-row"
            :class="`is-level-${entry.level}`"
          >
            <span class="log-seq mono-num">#{{ String(entry.seq).padStart(3, '0') }}</span>
            <span class="log-ts mono-num">{{ formatTimestamp(entry.ts) }}</span>
            <span class="log-comp mono">{{ entry.component }}</span>
            <span class="log-level mono">{{ entry.level.toUpperCase() }}</span>
            <span class="log-msg">
              <span v-if="entry.taskId" class="log-task mono">[{{ entry.taskId }}]</span>
              {{ entry.message }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- Source Tab -->
    <div v-else class="tab-panel">
      <div class="source-subtabs">
        <button
          v-for="src in INSPECTOR_SOURCE_FILES"
          :key="src.id"
          type="button"
          class="source-subtab"
          :class="{ 'is-active': activeSourceId === src.id }"
          :data-source-id="src.id"
          @click="activeSourceId = src.id"
        >
          {{ src.label }}
        </button>
      </div>

      <div class="source-meta-bar">
        <div class="source-meta-text">
          <code class="source-path">{{ currentSource.filePath }}</code>
          <span class="source-lines mono-num">{{ sourceLines.length }} lines</span>
        </div>
        <LabButton variant="secondary" size="sm" @click="copyCurrentSource">
          <Check v-if="copiedId === currentSource.id" :size="13" />
          <Copy v-else :size="13" />
          <span>{{ copiedId === currentSource.id ? '已复制' : '复制源码' }}</span>
        </LabButton>
      </div>

      <p class="source-summary">{{ currentSource.summary }}</p>

      <div class="source-viewer pane-scroll">
        <table class="code-table">
          <tbody>
            <tr v-for="(line, idx) in sourceLines" :key="idx">
              <td class="line-no mono-num">{{ idx + 1 }}</td>
              <td class="line-code"><code>{{ line || ' ' }}</code></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </SlideDrawer>
</template>

<style scoped>
.inspector-tabs {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 0 14px;
  border-bottom: 1px solid var(--border-subtle);
  background-color: var(--bg-panel);
  flex-shrink: 0;
}

.inspector-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 40px;
  padding: 0 12px;
  border: none;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 13px;
  font-weight: 500;
  transition: color var(--transition-fast);
}

.inspector-tab:hover,
.inspector-tab.is-active {
  color: var(--ink-primary);
}

.inspector-tab.is-active::after {
  content: '';
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: 0;
  height: 2px;
  background-color: var(--accent-primary);
}

.tab-count {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  color: var(--ink-muted);
}

.tab-panel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.filter-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--border-subtle);
  flex-wrap: wrap;
  flex-shrink: 0;
}

.component-chips {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.filter-icon {
  color: var(--ink-muted);
  margin-right: 2px;
}

.filter-chip {
  height: 24px;
  padding: 0 8px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  color: var(--ink-secondary);
  font-family: var(--font-mono);
  font-size: 11px;
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast),
    color var(--transition-fast);
}

.filter-chip:hover {
  background-color: var(--bg-active);
  color: var(--ink-primary);
}

.filter-chip.is-active {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--ink-primary);
}

.level-select {
  height: 26px;
  padding: 0 8px;
  font-size: 11.5px;
  width: auto;
}

.log-stream {
  flex: 1;
  background-color: var(--bg-well);
}

.empty-wrap {
  padding: 24px 16px;
}

.log-table {
  display: flex;
  flex-direction: column;
}

.log-row {
  display: grid;
  grid-template-columns: 44px 86px 82px 46px minmax(0, 1fr);
  gap: 8px;
  align-items: baseline;
  padding: 7px 14px;
  border-bottom: 1px solid rgba(36, 42, 54, 0.7);
  font-size: 12px;
  line-height: 1.45;
}

.log-row:hover {
  background-color: rgba(23, 27, 36, 0.7);
}

.log-seq {
  color: var(--ink-muted);
  font-size: 11px;
}

.log-ts {
  color: var(--ink-muted);
  font-size: 11px;
}

.log-comp {
  color: var(--accent-highlight);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.log-level {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.log-row.is-level-warn .log-level {
  color: var(--status-retrying);
}

.log-row.is-level-error .log-level {
  color: var(--status-failed);
}

.log-msg {
  color: var(--ink-primary);
  word-break: break-word;
}

.log-task {
  color: var(--status-ready);
  margin-right: 6px;
  font-size: 11.5px;
}

/* Source Tab */
.source-subtabs {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--border-subtle);
  flex-wrap: wrap;
  flex-shrink: 0;
}

.source-subtab {
  height: 28px;
  padding: 0 10px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 500;
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast),
    color var(--transition-fast);
}

.source-subtab:hover {
  background-color: var(--bg-active);
  color: var(--ink-primary);
}

.source-subtab.is-active {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--ink-primary);
}

.source-meta-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px 6px;
  flex-shrink: 0;
}

.source-meta-text {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.source-path {
  font-size: 12px;
  color: var(--accent-highlight);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.source-lines {
  font-size: 11px;
  color: var(--ink-muted);
  white-space: nowrap;
}

.source-summary {
  padding: 0 14px 10px;
  font-size: 12.5px;
  color: var(--ink-secondary);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.source-viewer {
  flex: 1;
  background-color: var(--bg-well);
  padding: 8px 0;
}

.code-table {
  width: 100%;
  border-collapse: collapse;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.55;
}

.line-no {
  width: 48px;
  padding: 0 12px 0 10px;
  text-align: right;
  color: var(--ink-muted);
  user-select: none;
  vertical-align: top;
}

.line-code {
  padding: 0 14px 0 6px;
  color: var(--ink-primary);
  white-space: pre;
}

@media (max-width: 640px) {
  .log-row {
    grid-template-columns: 40px 70px minmax(0, 1fr);
  }

  .log-ts,
  .log-level {
    display: none;
  }
}
</style>
