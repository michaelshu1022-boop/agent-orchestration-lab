<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  Activity,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  PauseCircle,
  ShieldAlert,
  Wrench,
  BookOpen,
  ListTodo,
  Terminal,
  Database,
  Plus,
  Trash2,
  RefreshCw,
} from 'lucide-vue-next'
import {
  usePersistentStore,
  type IterationRecord,
  type MemoryEntryKind,
  type PersistentRunStatus,
  type PersistentSubtask,
  type PersistentSubtaskStatus,
} from '@/contracts'
import PanelHeader from '@/components/ui/PanelHeader.vue'
import LabButton from '@/components/ui/LabButton.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import PersistentStateMachine from './PersistentStateMachine.vue'
import PersistentConsoleRail from './PersistentConsoleRail.vue'
import PersistentInterventionBar from './PersistentInterventionBar.vue'
import PersistentLearningPanel from './PersistentLearningPanel.vue'

const pStore = usePersistentStore()

type RightTab = 'iteration' | 'plan_memory' | 'learning'
const rightTab = ref<RightTab>('iteration')
const logFilter = ref<'all' | 'alerts'>('all')
const quickNewPlanTitle = ref('')

// Automatically jump to Learning tab when user selects a stage node on the state machine
let initialStageObserved = false
watch(
  () => pStore.selectedStage,
  () => {
    if (!initialStageObserved) {
      initialStageObserved = true
      return
    }
    rightTab.value = 'learning'
  }
)

const STATUS_META: Record<
  PersistentRunStatus,
  { label: string; tone: 'neutral' | 'active' | 'warn' | 'success' | 'danger' }
> = {
  idle: { label: '就绪', tone: 'neutral' },
  running: { label: '运行中', tone: 'active' },
  paused: { label: '已暂停', tone: 'warn' },
  awaiting_approval: { label: '待人工审批', tone: 'warn' },
  recovering: { label: '故障恢复中', tone: 'warn' },
  completed: { label: '已完成', tone: 'success' },
  max_iterations: { label: '达到最大迭代', tone: 'warn' },
  budget_exhausted: { label: '预算耗尽', tone: 'danger' },
  timeout: { label: '超时停止', tone: 'danger' },
  user_terminated: { label: '用户终止', tone: 'danger' },
  failed: { label: '执行失败', tone: 'danger' },
}

const statusMeta = computed(
  () => STATUS_META[pStore.status] ?? STATUS_META.idle
)

const remainingTokens = computed(() =>
  Math.max(0, pStore.config.token_budget - pStore.tokensUsed)
)

const tokenRatio = computed(() => {
  if (pStore.config.token_budget <= 0) return 0
  return Math.min(100, Math.round((pStore.tokensUsed / pStore.config.token_budget) * 100))
})

const elapsedSec = computed(() => (pStore.elapsedMs / 1000).toFixed(1))

const remainingSec = computed(() =>
  Math.max(0, pStore.config.max_duration_sec - pStore.elapsedMs / 1000).toFixed(0)
)

const selectedIterationRecord = computed<IterationRecord | null>(() => {
  if (pStore.iterations.length === 0) return null
  if (pStore.selectedIteration !== null) {
    const found = pStore.iterations.find(
      (rec) => rec.iteration === pStore.selectedIteration
    )
    if (found) return found
  }
  return pStore.iterations[pStore.iterations.length - 1] ?? null
})

const filteredLogs = computed(() => {
  const list =
    logFilter.value === 'alerts'
      ? pStore.logs.filter((l) => l.level === 'warn' || l.level === 'error')
      : pStore.logs
  return [...list].reverse()
})

const MEMORY_KIND_LABELS: Record<MemoryEntryKind, string> = {
  observation: '观察',
  lesson: '反思教训',
  user_guidance: '人工指导',
  plan_change: '计划变更',
  recovery: '故障恢复',
}

const SUBTASK_STATUS_LABELS: Record<PersistentSubtaskStatus, string> = {
  pending: '待办',
  in_progress: '进行中',
  completed: '已完成',
  failed: '失败',
  skipped: '已跳过',
}

const TOOL_STATUS_LABELS: Record<string, string> = {
  success: '成功',
  failed: '失败',
  timeout: '超时',
  retried: '已重试恢复',
}

function handleSelectRound(iteration: number) {
  pStore.selectIteration(iteration)
  rightTab.value = 'iteration'
}

function formatTime(ts: number): string {
  const d = new Date(ts > 1e12 ? ts : ts * 1000)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

function formatArgs(args: Record<string, unknown>): string {
  try {
    const str = JSON.stringify(args)
    return str.length > 96 ? `${str.slice(0, 95)}…` : str
  } catch {
    return '{}'
  }
}

function handleAddPlanFromRight() {
  const title = quickNewPlanTitle.value.trim()
  if (!title) return
  pStore.addPlanSubtask(title)
  quickNewPlanTitle.value = ''
}

function toggleRightSubtaskStatus(sub: PersistentSubtask) {
  const next: PersistentSubtaskStatus =
    sub.status === 'completed' ? 'pending' : 'completed'
  pStore.updatePlanSubtask(sub.id, { status: next })
}
</script>

<template>
  <section class="persistent-lab">
    <!-- Top Budget & Loop Telemetry Strip -->
    <header class="telemetry-strip">
      <div class="telemetry-strip__left">
        <span class="run-status-pill" :class="`run-status-pill--${statusMeta.tone}`">
          <CheckCircle2 v-if="statusMeta.tone === 'success'" :size="13" />
          <XCircle v-else-if="statusMeta.tone === 'danger'" :size="13" />
          <ShieldAlert v-else-if="pStore.status === 'awaiting_approval'" :size="13" />
          <PauseCircle v-else-if="pStore.status === 'paused'" :size="13" />
          <RefreshCw v-else-if="pStore.status === 'recovering'" :size="13" />
          <Activity v-else :size="13" />
          <span>{{ statusMeta.label }}</span>
        </span>

        <span
          v-if="pStore.exitReason"
          class="exit-reason-text"
          :title="pStore.exitReason"
        >
          {{ pStore.exitReason }}
        </span>
      </div>

      <div class="telemetry-metrics mono-num">
        <div class="metric-cell">
          <span class="metric-k">当前轮次</span>
          <span class="metric-v">
            {{ pStore.iteration }} / {{ pStore.config.max_iterations }}
          </span>
        </div>

        <div class="metric-cell metric-cell--budget">
          <div class="budget-top">
            <span class="metric-k">Token 预算</span>
            <span class="metric-v">
              {{ pStore.tokensUsed }} / {{ pStore.config.token_budget }}
              <span class="metric-sub">(余 {{ remainingTokens }})</span>
            </span>
          </div>
          <div class="budget-track" aria-hidden="true">
            <div
              class="budget-fill"
              :class="{
                'is-warn': tokenRatio >= 75 && tokenRatio < 95,
                'is-danger': tokenRatio >= 95,
              }"
              :style="{ width: `${tokenRatio}%` }"
            />
          </div>
        </div>

        <div class="metric-cell">
          <span class="metric-k">耗时 / 余时</span>
          <span class="metric-v">
            {{ elapsedSec }}s / {{ remainingSec }}s
          </span>
        </div>

        <div class="metric-cell">
          <span class="metric-k">成功 / 失败 / 重试</span>
          <span class="metric-v">
            <span class="c-ok">{{ pStore.successCount }}</span>
            /
            <span class="c-err">{{ pStore.failureCount }}</span>
            /
            <span class="c-warn">{{ pStore.retryCount }}</span>
          </span>
        </div>

        <div class="metric-cell">
          <span class="metric-k">检查点</span>
          <span class="metric-v">{{ pStore.checkpoints.length }}</span>
        </div>
      </div>
    </header>

    <!-- Main 3-Pane Asymmetric Desktop Workbench -->
    <div class="persistent-grid">
      <!-- Left Rail: Presets, Goal, Budget, Transport, Faults & Checkpoints -->
      <PersistentConsoleRail />

      <!-- Center Column: Animated State Machine + HITL Bar + Iteration Timeline + Live Logs -->
      <section class="persistent-center">
        <PersistentStateMachine />
        <PersistentInterventionBar />

        <!-- Iteration Timeline -->
        <div class="timeline-pane">
          <PanelHeader
            title="轮次时间轴 (Iteration Timeline)"
            :meta="`${pStore.iterations.length} 轮记录 · 点击查看详情`"
          />

          <div v-if="pStore.iterations.length > 0" class="timeline-list pane-scroll">
            <button
              v-for="rec in pStore.iterations"
              :key="rec.iteration"
              type="button"
              class="timeline-row"
              :class="{
                'is-selected': selectedIterationRecord?.iteration === rec.iteration,
              }"
              @click="handleSelectRound(rec.iteration)"
            >
              <div class="timeline-row__top">
                <div class="timeline-row__id-group">
                  <span class="round-tag mono-num">R{{ rec.iteration }}</span>
                  <span
                    class="verify-chip"
                    :class="rec.verification_passed ? 'is-pass' : 'is-fail'"
                  >
                    <CheckCircle2 v-if="rec.verification_passed" :size="11" />
                    <XCircle v-else :size="11" />
                    <span class="mono-num">{{ rec.verification_score }}分</span>
                  </span>
                  <span v-if="rec.fault_recovered" class="recovery-chip">
                    <AlertTriangle :size="11" />
                    <span>故障已恢复</span>
                  </span>
                  <span v-if="rec.checkpoint_id" class="cp-mini-chip mono">
                    <Database :size="10" />
                    <span>{{ rec.checkpoint_id }}</span>
                  </span>
                </div>

                <span class="timeline-row__stats mono-num">
                  {{ rec.tool_calls.length }} 工具 · {{ rec.tokens_used }} tok · {{ rec.duration_ms }}ms
                </span>
              </div>

              <p class="timeline-row__summary">{{ rec.action_summary }}</p>

              <div v-if="rec.replan_summary" class="timeline-row__replan">
                <span class="replan-k">下轮修正:</span>
                <span>{{ rec.replan_summary }}</span>
              </div>
            </button>
          </div>

          <div v-else class="timeline-empty">
            <EmptyState
              title="尚未启动持续执行循环"
              description="左侧已预载内置实验，点击「启动」观察 Agent 围绕长期目标执行多轮规划、验证、反思与检查点恢复。"
              action-label="立即启动实验"
              @action="pStore.startRun()"
            />
          </div>
        </div>

        <!-- Bottom Live Execution Logs -->
        <div class="logs-pane">
          <div class="logs-header">
            <div class="logs-header__left">
              <Terminal :size="13" class="logs-icon" />
              <span class="logs-title">实时执行日志</span>
              <span class="logs-count mono-num">{{ filteredLogs.length }}</span>
            </div>
            <div class="logs-filter-group">
              <button
                type="button"
                class="log-filter-btn"
                :class="{ 'is-active': logFilter === 'all' }"
                @click="logFilter = 'all'"
              >
                全部
              </button>
              <button
                type="button"
                class="log-filter-btn"
                :class="{ 'is-active': logFilter === 'alerts' }"
                @click="logFilter = 'alerts'"
              >
                告警与错误
              </button>
            </div>
          </div>

          <div class="logs-scroll pane-scroll">
            <div
              v-for="item in filteredLogs"
              :key="item.seq"
              class="log-row mono"
              :class="`log-row--${item.level}`"
            >
              <span class="log-seq mono-num">#{{ item.seq }}</span>
              <span class="log-time mono-num">{{ formatTime(item.ts) }}</span>
              <span class="log-round mono-num">R{{ item.iteration }}</span>
              <span class="log-role">{{ item.role }}</span>
              <span class="log-msg">{{ item.message }}</span>
            </div>
            <p v-if="filteredLogs.length === 0" class="logs-empty">
              等待持续执行循环产生实时事件日志...
            </p>
          </div>
        </div>
      </section>

      <!-- Right Rail: Tabbed Inspector (Iteration Details | Plan & Memory | Learning & Source) -->
      <aside class="persistent-right">
        <div class="right-tabs" role="tablist" aria-label="右侧详情面板">
          <button
            type="button"
            role="tab"
            class="right-tab"
            :class="{ 'is-active': rightTab === 'iteration' }"
            :aria-selected="rightTab === 'iteration'"
            @click="rightTab = 'iteration'"
          >
            <Wrench :size="13" />
            <span>轮次详情</span>
          </button>
          <button
            type="button"
            role="tab"
            class="right-tab"
            :class="{ 'is-active': rightTab === 'plan_memory' }"
            :aria-selected="rightTab === 'plan_memory'"
            @click="rightTab = 'plan_memory'"
          >
            <ListTodo :size="13" />
            <span>计划与记忆</span>
          </button>
          <button
            type="button"
            role="tab"
            class="right-tab"
            :class="{ 'is-active': rightTab === 'learning' }"
            :aria-selected="rightTab === 'learning'"
            @click="rightTab = 'learning'"
          >
            <BookOpen :size="13" />
            <span>阶段原理与源码</span>
          </button>
        </div>

        <!-- Tab 1: Selected Iteration Record Details -->
        <div v-if="rightTab === 'iteration'" class="right-body pane-scroll">
          <template v-if="selectedIterationRecord">
            <div class="detail-section">
              <div class="detail-head">
                <span class="round-tag mono-num">
                  Round {{ selectedIterationRecord.iteration }}
                </span>
                <span class="detail-meta mono-num">
                  <Clock :size="11" />
                  <span>{{ formatTime(selectedIterationRecord.ts) }}</span>
                  <span>· {{ selectedIterationRecord.tokens_used }} tok</span>
                  <span>· {{ selectedIterationRecord.duration_ms }}ms</span>
                </span>
              </div>
              <p class="detail-summary">
                {{ selectedIterationRecord.action_summary }}
              </p>

              <div
                v-if="selectedIterationRecord.checkpoint_id"
                class="cp-saved-strip mono"
              >
                <Database :size="12" />
                <span>Checkpoint: {{ selectedIterationRecord.checkpoint_id }}</span>
              </div>
            </div>

            <!-- Fault Recovery Highlight -->
            <div
              v-if="selectedIterationRecord.fault_recovered"
              class="detail-section fault-recovery-box"
            >
              <div class="sub-head">
                <AlertTriangle :size="13" class="c-warn" />
                <span>本轮故障恢复记录</span>
              </div>
              <div class="fault-meta mono">
                <span>{{ selectedIterationRecord.fault_recovered.fault_type }}</span>
                <span>· {{ selectedIterationRecord.fault_recovered.checkpoint_id }}</span>
              </div>
              <p class="detail-copy">
                {{ selectedIterationRecord.fault_recovered.summary }}
              </p>
            </div>

            <!-- Tool Calls -->
            <div class="detail-section">
              <div class="sub-head">
                <span>工具调用与返回</span>
                <span class="mono-num">{{ selectedIterationRecord.tool_calls.length }}</span>
              </div>

              <div class="tool-list">
                <div
                  v-for="tc in selectedIterationRecord.tool_calls"
                  :key="tc.id"
                  class="tool-item"
                >
                  <div class="tool-item__top">
                    <code class="tool-name">{{ tc.tool_name }}</code>
                    <span class="tool-status" :class="`tool-status--${tc.status}`">
                      {{ TOOL_STATUS_LABELS[tc.status] ?? tc.status }}
                      <span v-if="tc.attempt > 1" class="mono-num">
                        (#{{ tc.attempt }})
                      </span>
                    </span>
                  </div>
                  <div class="tool-args mono">
                    {{ formatArgs(tc.arguments) }}
                  </div>
                  <p v-if="tc.error" class="tool-error">{{ tc.error }}</p>
                  <p class="tool-output">{{ tc.output }}</p>
                  <span class="tool-dur mono-num">{{ tc.duration_ms }}ms</span>
                </div>
              </div>
            </div>

            <!-- Verification Checks -->
            <div class="detail-section">
              <div class="sub-head">
                <span>验证检查项</span>
                <span
                  class="mono-num"
                  :class="
                    selectedIterationRecord.verification_passed ? 'c-ok' : 'c-err'
                  "
                >
                  {{ selectedIterationRecord.verification_score }} / 100
                </span>
              </div>

              <div class="check-list">
                <div
                  v-for="(chk, idx) in selectedIterationRecord.verification_checks"
                  :key="idx"
                  class="check-row"
                >
                  <CheckCircle2 v-if="chk.passed" :size="13" class="c-ok check-icon" />
                  <XCircle v-else :size="13" class="c-err check-icon" />
                  <div class="check-body">
                    <div class="check-name">{{ chk.name }}</div>
                    <div class="check-detail">{{ chk.detail }}</div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Reflection & Replan -->
            <div class="detail-section">
              <div class="sub-head"><span>反思与重规划</span></div>
              <div class="text-block">
                <span class="text-block__label">Reflection</span>
                <p class="detail-copy">{{ selectedIterationRecord.reflection }}</p>
              </div>
              <div class="text-block">
                <span class="text-block__label">Replanning</span>
                <p class="detail-copy">
                  {{ selectedIterationRecord.replan_summary || '本轮验证通过，无需重规划' }}
                </p>
              </div>
            </div>

            <!-- State Changes -->
            <div
              v-if="selectedIterationRecord.state_changes.length > 0"
              class="detail-section"
            >
              <div class="sub-head"><span>状态变更追踪</span></div>
              <ul class="state-change-list">
                <li
                  v-for="(chg, idx) in selectedIterationRecord.state_changes"
                  :key="idx"
                >
                  {{ chg }}
                </li>
              </ul>
            </div>

            <!-- Plan Snapshot -->
            <div
              v-if="selectedIterationRecord.plan_snapshot.length > 0"
              class="detail-section"
            >
              <div class="sub-head">
                <span>该轮计划快照</span>
                <span class="mono-num">
                  {{ selectedIterationRecord.plan_snapshot.length }}
                </span>
              </div>
              <div class="snap-list">
                <div
                  v-for="item in selectedIterationRecord.plan_snapshot"
                  :key="item.id"
                  class="snap-row"
                >
                  <span class="sub-pill" :class="`sub-pill--${item.status}`">
                    {{ SUBTASK_STATUS_LABELS[item.status] }}
                  </span>
                  <span class="snap-title">{{ item.title }}</span>
                </div>
              </div>
            </div>
          </template>

          <div v-else class="right-empty">
            <p class="empty-copy">
              启动实验后，此处展示每一轮的工具调用、验证结果、反思结论、故障恢复与状态变更记录。
            </p>
          </div>
        </div>

        <!-- Tab 2: Live Plan & Memory -->
        <div v-else-if="rightTab === 'plan_memory'" class="right-body pane-scroll">
          <div class="detail-section">
            <div class="sub-head">
              <span>当前动态计划</span>
              <span class="mono-num">{{ pStore.plan.length }} 子任务</span>
            </div>

            <form class="plan-add-form" @submit.prevent="handleAddPlanFromRight">
              <label class="sr-only" for="right-plan-add">新增计划子任务</label>
              <input
                id="right-plan-add"
                v-model="quickNewPlanTitle"
                type="text"
                class="lab-input plan-add-input"
                placeholder="新增子任务..."
              />
              <LabButton
                type="submit"
                size="sm"
                variant="secondary"
                :disabled="quickNewPlanTitle.trim().length === 0"
              >
                <Plus :size="12" />
                <span>添加</span>
              </LabButton>
            </form>

            <div v-if="pStore.plan.length > 0" class="plan-live-list">
              <div
                v-for="sub in pStore.plan"
                :key="sub.id"
                class="plan-live-row"
              >
                <button
                  type="button"
                  class="sub-pill"
                  :class="`sub-pill--${sub.status}`"
                  title="点击切换完成状态"
                  @click="toggleRightSubtaskStatus(sub)"
                >
                  {{ SUBTASK_STATUS_LABELS[sub.status] }}
                </button>
                <div class="plan-live-content">
                  <div class="plan-live-title">{{ sub.title }}</div>
                  <div v-if="sub.notes" class="plan-live-notes">{{ sub.notes }}</div>
                </div>
                <button
                  type="button"
                  class="plan-del-btn"
                  :aria-label="`删除 ${sub.title}`"
                  @click="pStore.removePlanSubtask(sub.id)"
                >
                  <Trash2 :size="12" />
                </button>
              </div>
            </div>
            <p v-else class="empty-copy">尚未生成计划，启动运行或手动添加子任务。</p>
          </div>

          <div class="detail-section">
            <div class="sub-head">
              <span>长期记忆 (Memory)</span>
              <span class="mono-num">{{ pStore.memory.length }} 条</span>
            </div>

            <div v-if="pStore.memory.length > 0" class="memory-list">
              <div
                v-for="mem in [...pStore.memory].reverse()"
                :key="mem.id"
                class="memory-row"
              >
                <div class="memory-row__top">
                  <span class="mem-kind" :class="`mem-kind--${mem.kind}`">
                    {{ MEMORY_KIND_LABELS[mem.kind] ?? mem.kind }}
                  </span>
                  <span class="memory-meta mono-num">
                    R{{ mem.iteration }} · {{ formatTime(mem.ts) }}
                  </span>
                </div>
                <p class="memory-content">{{ mem.content }}</p>
              </div>
            </div>
            <p v-else class="empty-copy">
              反思教训、人工指导与故障恢复记录将持续沉淀在此处。
            </p>
          </div>
        </div>

        <!-- Tab 3: Stage Principle & Backend Source -->
        <PersistentLearningPanel v-else />
      </aside>
    </div>
  </section>
</template>

<style scoped>
.persistent-lab {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

/* Top Telemetry Strip */
.telemetry-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 44px;
  padding: 6px 14px;
  background-color: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.telemetry-strip__left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.run-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 8px;
  border-radius: var(--radius-control);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  border: 1px solid transparent;
}

.run-status-pill--neutral {
  background-color: var(--status-pending-tint);
  border-color: rgba(122, 133, 153, 0.35);
  color: var(--status-pending);
}

.run-status-pill--active {
  background-color: var(--status-running-tint);
  border-color: rgba(76, 152, 191, 0.45);
  color: var(--status-running);
}

.run-status-pill--warn {
  background-color: var(--status-waiting-tint);
  border-color: rgba(184, 142, 74, 0.45);
  color: #d6ac63;
}

.run-status-pill--success {
  background-color: var(--status-completed-tint);
  border-color: rgba(73, 148, 111, 0.45);
  color: var(--status-completed);
}

.run-status-pill--danger {
  background-color: var(--danger-bg);
  border-color: var(--danger-border);
  color: var(--danger-ink);
}

.exit-reason-text {
  font-size: 12px;
  color: var(--ink-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 260px;
}

.telemetry-metrics {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-shrink: 0;
}

.metric-cell {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.metric-cell--budget {
  min-width: 170px;
}

.budget-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.metric-k {
  font-size: 10.5px;
  color: var(--ink-muted);
  font-family: var(--font-sans);
}

.metric-v {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-primary);
}

.metric-sub {
  font-weight: 400;
  font-size: 11px;
  color: var(--ink-secondary);
}

.budget-track {
  width: 100%;
  height: 4px;
  border-radius: 2px;
  background-color: var(--bg-well);
  overflow: hidden;
  margin-top: 2px;
}

.budget-fill {
  height: 100%;
  background-color: var(--accent-highlight);
  transition: width 180ms ease;
}

.budget-fill.is-warn {
  background-color: var(--status-retrying);
}

.budget-fill.is-danger {
  background-color: var(--status-failed);
}

.c-ok {
  color: var(--status-completed);
}

.c-err {
  color: var(--status-failed);
}

.c-warn {
  color: var(--status-retrying);
}

/* Main 3-Pane Desktop Grid */
.persistent-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 310px minmax(0, 1fr) 360px;
  grid-template-rows: minmax(0, 1fr);
  overflow: hidden;
}

.persistent-center {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

.timeline-pane {
  flex: 1;
  min-height: 150px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.timeline-list {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding-bottom: 12px;
}

.timeline-row {
  width: 100%;
  text-align: left;
  padding: 10px 14px;
  border: none;
  border-bottom: 1px solid var(--border-subtle);
  background: transparent;
  display: flex;
  flex-direction: column;
  gap: 5px;
  transition: background-color var(--transition-fast);
}

.timeline-row:hover {
  background-color: var(--bg-surface);
}

.timeline-row.is-selected {
  background-color: var(--accent-tint);
  box-shadow: inset 2px 0 0 var(--accent-highlight);
}

.timeline-row__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.timeline-row__id-group {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.round-tag {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: 3px;
  background-color: var(--bg-surface);
  border: 1px solid var(--border-active);
  color: var(--ink-primary);
  font-size: 11px;
  font-weight: 600;
}

.verify-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 6px;
  border-radius: 3px;
  font-size: 11px;
  font-weight: 500;
}

.verify-chip.is-pass {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.verify-chip.is-fail {
  background-color: var(--danger-bg);
  color: var(--danger-ink);
}

.recovery-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 6px;
  border-radius: 3px;
  background-color: rgba(199, 132, 64, 0.16);
  color: #df9d58;
  font-size: 10.5px;
}

.cp-mini-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 6px;
  border-radius: 3px;
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  color: var(--ink-muted);
  font-size: 10px;
}

.timeline-row__stats {
  font-size: 11px;
  color: var(--ink-muted);
}

.timeline-row__summary {
  font-size: 12.5px;
  color: var(--ink-primary);
  line-height: 1.45;
}

.timeline-row__replan {
  display: flex;
  align-items: baseline;
  gap: 5px;
  font-size: 11.5px;
  color: var(--ink-secondary);
}

.replan-k {
  color: var(--accent-highlight);
  font-weight: 500;
  flex-shrink: 0;
}

.timeline-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 18px;
}

/* Bottom Logs Panel */
.logs-pane {
  height: 150px;
  min-height: 130px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background-color: var(--bg-well);
  border-top: 1px solid var(--border-subtle);
  overflow: hidden;
}

.logs-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 32px;
  padding: 0 12px;
  background-color: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.logs-header__left {
  display: flex;
  align-items: center;
  gap: 6px;
}

.logs-icon {
  color: var(--accent-highlight);
}

.logs-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-primary);
}

.logs-count {
  font-size: 11px;
  color: var(--ink-muted);
}

.logs-filter-group {
  display: inline-flex;
  gap: 4px;
}

.log-filter-btn {
  height: 22px;
  padding: 0 7px;
  border-radius: 3px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ink-muted);
  font-size: 11px;
}

.log-filter-btn.is-active {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--ink-primary);
}

.logs-scroll {
  flex: 1;
  padding: 6px 10px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.log-row {
  display: grid;
  grid-template-columns: 36px 56px 26px 96px minmax(0, 1fr);
  gap: 6px;
  align-items: baseline;
  font-size: 11px;
  line-height: 1.45;
  padding: 2px 4px;
  border-radius: 3px;
}

.log-row--warn {
  background-color: rgba(184, 142, 74, 0.08);
}

.log-row--error {
  background-color: rgba(194, 88, 93, 0.1);
}

.log-seq,
.log-time {
  color: var(--ink-muted);
}

.log-round {
  color: var(--accent-highlight);
}

.log-role {
  color: var(--ink-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.log-msg {
  color: var(--ink-primary);
  font-family: var(--font-sans);
  overflow-wrap: anywhere;
}

.log-row--warn .log-msg {
  color: #e2b872;
}

.log-row--error .log-msg {
  color: var(--danger-ink);
}

.logs-empty {
  font-size: 12px;
  color: var(--ink-muted);
  padding: 8px 4px;
}

/* Right Rail Inspector */
.persistent-right {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-panel);
  border-left: 1px solid var(--border-subtle);
}

.right-tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  height: var(--panel-header-height);
  min-height: var(--panel-header-height);
  border-bottom: 1px solid var(--border-subtle);
  background-color: var(--bg-panel);
  flex-shrink: 0;
}

.right-tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  padding: 0 4px;
}

.right-tab:hover {
  color: var(--ink-primary);
  background-color: var(--bg-surface);
}

.right-tab.is-active {
  color: var(--ink-primary);
  border-bottom-color: var(--accent-highlight);
  background-color: var(--bg-well);
}

.right-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding-bottom: 18px;
}

.detail-section {
  padding: 12px 14px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.detail-section:last-child {
  border-bottom: none;
}

.detail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.detail-meta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--ink-muted);
}

.detail-summary {
  font-size: 12.5px;
  color: var(--ink-primary);
  line-height: 1.5;
}

.cp-saved-strip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  color: var(--accent-highlight);
  font-size: 11px;
  align-self: flex-start;
}

.fault-recovery-box {
  background-color: rgba(199, 132, 64, 0.08);
}

.fault-meta {
  font-size: 11px;
  color: #df9d58;
}

.sub-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-primary);
}

.tool-list {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--border-subtle);
}

.tool-item {
  padding: 8px 0;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.tool-item__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.tool-name {
  font-size: 11.5px;
  color: var(--accent-highlight);
  font-weight: 600;
}

.tool-status {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 3px;
}

.tool-status--success {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.tool-status--retried {
  background-color: rgba(199, 132, 64, 0.16);
  color: #df9d58;
}

.tool-status--failed,
.tool-status--timeout {
  background-color: var(--danger-bg);
  color: var(--danger-ink);
}

.tool-args {
  font-size: 11px;
  color: var(--ink-muted);
  background-color: var(--bg-well);
  padding: 4px 6px;
  border-radius: 3px;
  overflow-wrap: anywhere;
}

.tool-error {
  font-size: 11.5px;
  color: var(--danger-ink);
}

.tool-output {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.45;
}

.tool-dur {
  font-size: 10.5px;
  color: var(--ink-muted);
}

.check-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.check-row {
  display: flex;
  align-items: flex-start;
  gap: 7px;
}

.check-icon {
  margin-top: 2px;
  flex-shrink: 0;
}

.check-body {
  min-width: 0;
}

.check-name {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-primary);
}

.check-detail {
  font-size: 11.5px;
  color: var(--ink-secondary);
  line-height: 1.4;
}

.text-block {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.text-block__label {
  font-size: 10.5px;
  font-family: var(--font-mono);
  color: var(--ink-muted);
  text-transform: uppercase;
}

.detail-copy {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.5;
}

.state-change-list {
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--ink-secondary);
}

.snap-list,
.plan-live-list,
.memory-list {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--border-subtle);
}

.snap-row,
.plan-live-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 7px 0;
  border-bottom: 1px solid var(--border-subtle);
}

.snap-title,
.plan-live-title {
  font-size: 12px;
  color: var(--ink-primary);
  line-height: 1.4;
}

.plan-live-content {
  flex: 1;
  min-width: 0;
}

.plan-live-notes {
  font-size: 11px;
  color: var(--ink-muted);
  margin-top: 2px;
}

.sub-pill {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: 3px;
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
  font-size: 10.5px;
  flex-shrink: 0;
}

.sub-pill--completed {
  background-color: var(--status-completed-tint);
  border-color: rgba(73, 148, 111, 0.4);
  color: var(--status-completed);
}

.sub-pill--in_progress {
  background-color: var(--status-running-tint);
  border-color: rgba(76, 152, 191, 0.4);
  color: var(--status-running);
}

.sub-pill--failed {
  background-color: var(--danger-bg);
  border-color: var(--danger-border);
  color: var(--danger-ink);
}

.plan-add-form {
  display: flex;
  gap: 6px;
}

.plan-add-input {
  flex: 1;
  min-width: 0;
  height: 30px;
  padding: 4px 8px;
  font-size: 12px;
}

.plan-del-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: var(--ink-muted);
}

.plan-del-btn:hover {
  background-color: var(--danger-bg);
  color: var(--danger-ink);
}

.memory-row {
  padding: 8px 0;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.memory-row__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.mem-kind {
  font-size: 10.5px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: 3px;
  background-color: var(--bg-well);
  color: var(--ink-secondary);
}

.mem-kind--lesson {
  background-color: var(--accent-tint);
  color: var(--accent-highlight);
}

.mem-kind--user_guidance {
  background-color: var(--status-waiting-tint);
  color: #d6ac63;
}

.mem-kind--recovery {
  background-color: rgba(199, 132, 64, 0.16);
  color: #df9d58;
}

.mem-kind--plan_change {
  background-color: var(--status-ready-tint);
  color: var(--status-ready);
}

.memory-meta {
  font-size: 10.5px;
  color: var(--ink-muted);
}

.memory-content {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.45;
}

.right-empty {
  padding: 18px 14px;
}

.empty-copy {
  font-size: 12px;
  color: var(--ink-muted);
  line-height: 1.5;
}

/* Calibrated desktop track widths for 1280x800 zero horizontal overflow */
@media (max-width: 1360px) {
  .persistent-grid {
    grid-template-columns: 294px minmax(0, 1fr) 340px;
  }

  .telemetry-metrics {
    gap: 12px;
  }

  .metric-cell--budget {
    min-width: 150px;
  }

  .exit-reason-text {
    max-width: 180px;
  }
}

@media (max-height: 840px) {
  .logs-pane {
    height: 126px;
    min-height: 112px;
  }
}
</style>
