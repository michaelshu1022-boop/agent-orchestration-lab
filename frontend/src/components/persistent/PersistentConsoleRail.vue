<script setup lang="ts">
import { computed } from 'vue'
import {
  Play,
  Pause,
  Square,
  RotateCcw,
  Zap,
  History,
  ShieldCheck,
  Database,
  Clock,
  AlertTriangle,
} from 'lucide-vue-next'
import {
  usePersistentStore,
  type PersistentFaultType,
} from '@/contracts'
import PanelHeader from '@/components/ui/PanelHeader.vue'
import LabButton from '@/components/ui/LabButton.vue'

const pStore = usePersistentStore()

const SPEED_OPTIONS = [1, 2, 4] as const

const FAULT_TRIGGERS: Array<{
  type: PersistentFaultType
  label: string
}> = [
  { type: 'tool_failure', label: '工具调用失败' },
  { type: 'model_timeout', label: '模型超时' },
  { type: 'task_interrupted', label: '任务中断' },
]

const isActiveRun = computed(
  () =>
    pStore.status === 'running' ||
    pStore.status === 'recovering' ||
    pStore.status === 'awaiting_approval'
)

const canPauseOrResume = computed(
  () =>
    pStore.status === 'running' ||
    pStore.status === 'recovering' ||
    pStore.status === 'paused'
)

const canTerminate = computed(
  () =>
    pStore.status === 'running' ||
    pStore.status === 'paused' ||
    pStore.status === 'recovering' ||
    pStore.status === 'awaiting_approval'
)

function handleGoalInput(event: Event) {
  const value = (event.target as HTMLTextAreaElement).value
  pStore.updateConfig({ goal: value })
}

function handleNumericConfig(
  field: 'max_duration_sec' | 'max_iterations' | 'token_budget',
  event: Event,
  min: number,
  max: number
) {
  const parsed = Number.parseInt((event.target as HTMLInputElement).value, 10)
  if (!Number.isFinite(parsed)) return
  const clamped = Math.min(max, Math.max(min, parsed))
  pStore.updateConfig({ [field]: clamped })
}

function handleToggleApproval() {
  pStore.updateConfig({ require_approval: !pStore.config.require_approval })
}

function handlePauseOrResume() {
  if (pStore.status === 'paused') {
    pStore.resumeRun()
  } else {
    pStore.pauseRun()
  }
}

function formatCheckpointTime(ts: number): string {
  const d = new Date(ts > 1e12 ? ts : ts * 1000)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}
</script>

<template>
  <aside class="console-rail">
    <PanelHeader
      title="任务控制台"
      :meta="`${pStore.presets.length} 内置实验`"
    />

    <!-- Pinned Control Deck: Always Above the Fold at 1280x800 and 1440x900 -->
    <div class="console-pinned-deck">
      <div class="transport-grid">
        <LabButton
          variant="primary"
          size="sm"
          :disabled="isActiveRun || pStore.config.goal.trim().length === 0"
          @click="pStore.startRun()"
        >
          <Play :size="13" />
          <span>启动</span>
        </LabButton>

        <LabButton
          variant="secondary"
          size="sm"
          :disabled="!canPauseOrResume"
          @click="handlePauseOrResume"
        >
          <Play v-if="pStore.status === 'paused'" :size="13" />
          <Pause v-else :size="13" />
          <span>{{ pStore.status === 'paused' ? '恢复' : '暂停' }}</span>
        </LabButton>

        <LabButton
          variant="danger"
          size="sm"
          :disabled="!canTerminate"
          @click="pStore.terminateRun('用户通过任务控制台终止执行')"
        >
          <Square :size="12" />
          <span>终止</span>
        </LabButton>

        <LabButton
          variant="ghost"
          size="sm"
          @click="pStore.resetRun()"
        >
          <RotateCcw :size="13" />
          <span>重置</span>
        </LabButton>
      </div>

      <div class="speed-approval-row">
        <div class="speed-chips" role="group" aria-label="执行倍速">
          <span class="mini-label">倍速</span>
          <button
            v-for="spd in SPEED_OPTIONS"
            :key="spd"
            type="button"
            class="speed-chip mono-num"
            :class="{ 'is-active': pStore.config.speed === spd }"
            @click="pStore.updateConfig({ speed: spd })"
          >
            {{ spd }}×
          </button>
        </div>

        <button
          type="button"
          class="approval-toggle"
          :class="{ 'is-on': pStore.config.require_approval }"
          :aria-pressed="pStore.config.require_approval"
          @click="handleToggleApproval"
        >
          <ShieldCheck :size="12" />
          <span>关键操作审批</span>
        </button>
      </div>
    </div>

    <div class="console-scroll pane-scroll">
      <!-- Section 1: 3 Built-in Experiments -->
      <div class="rail-section">
        <div class="section-head">
          <span>内置持续执行实验</span>
          <span class="section-hint">一键载入</span>
        </div>

        <div class="preset-list">
          <button
            v-for="preset in pStore.presets"
            :key="preset.id"
            type="button"
            class="preset-row"
            :class="{ 'is-active': pStore.activePresetId === preset.id }"
            @click="pStore.loadPreset(preset.id)"
          >
            <div class="preset-row__top">
              <span class="preset-row__title">{{ preset.title }}</span>
              <span class="preset-row__cat">{{ preset.category }}</span>
            </div>
            <p class="preset-row__desc">{{ preset.description }}</p>
          </button>
        </div>
      </div>

      <!-- Section 2: Long-term Goal & Loop Guards -->
      <div class="rail-section">
        <div class="section-head">
          <span>长期目标与运行护栏</span>
          <span class="section-hint">预算与退出条件</span>
        </div>

        <div class="lab-field">
          <label class="lab-label" for="persistent-goal-input">长期目标</label>
          <textarea
            id="persistent-goal-input"
            class="lab-textarea goal-textarea"
            rows="3"
            :value="pStore.config.goal"
            placeholder="输入需要 Agent 长期持续推进的目标..."
            @input="handleGoalInput"
          />
        </div>

        <div class="guard-grid">
          <div class="lab-field">
            <label class="lab-label" for="cfg-max-duration">时长上限 (s)</label>
            <input
              id="cfg-max-duration"
              type="number"
              min="10"
              max="3600"
              step="10"
              class="lab-input compact-num mono-num"
              :value="pStore.config.max_duration_sec"
              @change="handleNumericConfig('max_duration_sec', $event, 10, 3600)"
            />
          </div>

          <div class="lab-field">
            <label class="lab-label" for="cfg-max-iter">最大轮次</label>
            <input
              id="cfg-max-iter"
              type="number"
              min="1"
              max="20"
              step="1"
              class="lab-input compact-num mono-num"
              :value="pStore.config.max_iterations"
              @change="handleNumericConfig('max_iterations', $event, 1, 20)"
            />
          </div>

          <div class="lab-field">
            <label class="lab-label" for="cfg-token-budget">Token 预算</label>
            <input
              id="cfg-token-budget"
              type="number"
              min="1000"
              max="200000"
              step="1000"
              class="lab-input compact-num mono-num"
              :value="pStore.config.token_budget"
              @change="handleNumericConfig('token_budget', $event, 1000, 200000)"
            />
          </div>
        </div>
      </div>

      <!-- Section 3: Fault Simulation & Recovery -->
      <div class="rail-section">
        <div class="section-head">
          <span class="head-with-icon">
            <AlertTriangle :size="12" class="icon-warn" />
            <span>故障模拟与恢复</span>
          </span>
          <span class="section-hint">触发检查点落盘</span>
        </div>

        <div class="fault-btn-row">
          <button
            v-for="fault in FAULT_TRIGGERS"
            :key="fault.type"
            type="button"
            class="fault-trigger-btn"
            @click="pStore.triggerFault(fault.type)"
          >
            <Zap :size="11" />
            <span>{{ fault.label }}</span>
          </button>
        </div>
      </div>

      <!-- Section 4: Saved Checkpoints -->
      <div class="rail-section">
        <div class="cp-block">
          <div class="section-head">
            <span class="head-with-icon">
              <Database :size="12" class="icon-accent" />
              <span>已保存检查点 (Checkpoints)</span>
            </span>
            <span class="mono-num">{{ pStore.checkpoints.length }}</span>
          </div>

          <div v-if="pStore.checkpoints.length > 0" class="cp-list">
            <div
              v-for="cp in pStore.checkpoints"
              :key="cp.checkpoint_id"
              class="cp-row"
            >
              <div class="cp-row__top">
                <code class="cp-id">{{ cp.checkpoint_id }}</code>
                <span class="cp-meta mono-num">
                  R{{ cp.iteration }} · {{ cp.stage }}
                </span>
              </div>
              <p class="cp-reason">{{ cp.reason }}</p>
              <div class="cp-row__bottom">
                <span class="cp-stats mono-num">
                  <Clock :size="11" />
                  <span>{{ formatCheckpointTime(cp.created_at) }}</span>
                  <span>· {{ cp.tokens_used }} tok</span>
                </span>
                <LabButton
                  size="sm"
                  variant="secondary"
                  class="cp-restore-btn"
                  @click="pStore.restoreCheckpoint(cp.checkpoint_id)"
                >
                  <History :size="12" />
                  <span>从检查点恢复</span>
                </LabButton>
              </div>
            </div>
          </div>

          <p v-else class="cp-empty">
            每轮结束或遇到故障时将自动持久化检查点，刷新页面后仍可恢复。
          </p>
        </div>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.console-rail {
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

.console-pinned-deck {
  flex-shrink: 0;
  padding: 10px 13px;
  background-color: var(--bg-well);
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.console-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  display: flex;
  flex-direction: column;
  padding-bottom: 20px;
}

.rail-section {
  padding: 12px 13px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.rail-section:last-child {
  border-bottom: none;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.head-with-icon {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.icon-warn {
  color: var(--status-retrying);
}

.icon-accent {
  color: var(--accent-highlight);
}

.section-hint {
  font-size: 11px;
  font-weight: 400;
  color: var(--ink-muted);
}

.preset-list {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--border-subtle);
}

.preset-row {
  display: flex;
  flex-direction: column;
  gap: 3px;
  width: 100%;
  text-align: left;
  padding: 8px 7px;
  border: none;
  border-bottom: 1px solid var(--border-subtle);
  background: transparent;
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
  gap: 6px;
}

.preset-row__title {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink-primary);
  line-height: 1.35;
}

.preset-row__cat {
  font-size: 10.5px;
  color: var(--accent-highlight);
  white-space: nowrap;
  flex-shrink: 0;
}

.preset-row__desc {
  font-size: 11.5px;
  color: var(--ink-secondary);
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.goal-textarea {
  font-size: 12.5px;
  min-height: 66px;
}

.guard-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.compact-num {
  padding: 5px 7px;
  font-size: 12px;
}

.speed-approval-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}

.speed-chips {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
}

.mini-label {
  font-size: 10.5px;
  color: var(--ink-muted);
  padding: 0 5px;
}

.speed-chip {
  height: 22px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: 3px;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 11px;
}

.speed-chip.is-active {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--ink-primary);
}

.approval-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 8px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-well);
  color: var(--ink-muted);
  font-size: 11px;
  font-weight: 500;
}

.approval-toggle.is-on {
  background-color: var(--status-waiting-tint);
  border-color: rgba(184, 142, 74, 0.45);
  color: #d6ac63;
}

.transport-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.fault-btn-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.fault-trigger-btn {
  flex: 1 1 82px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 29px;
  padding: 0 7px;
  border-radius: var(--radius-control);
  border: 1px solid rgba(199, 132, 64, 0.38);
  background-color: rgba(199, 132, 64, 0.11);
  color: #e3a35f;
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast);
}

.fault-trigger-btn:hover {
  background-color: rgba(199, 132, 64, 0.18);
  border-color: rgba(199, 132, 64, 0.6);
}

.cp-block {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding-top: 4px;
}

.cp-list {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--border-subtle);
}

.cp-row {
  padding: 8px 2px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.cp-row__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.cp-id {
  font-size: 11px;
  color: var(--accent-highlight);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cp-meta {
  font-size: 10.5px;
  color: var(--ink-muted);
  white-space: nowrap;
}

.cp-reason {
  font-size: 11.5px;
  color: var(--ink-secondary);
  line-height: 1.4;
}

.cp-row__bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.cp-stats {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10.5px;
  color: var(--ink-muted);
}

.cp-restore-btn {
  height: 24px;
  padding: 0 7px;
  font-size: 11px;
}

.cp-empty {
  font-size: 11.5px;
  color: var(--ink-muted);
  line-height: 1.45;
}
</style>
