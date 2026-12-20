<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  ShieldAlert,
  Check,
  X,
  OctagonX,
  MessageSquarePlus,
  ListChecks,
  Plus,
  Trash2,
  ChevronDown,
  ChevronRight,
} from 'lucide-vue-next'
import {
  usePersistentStore,
  type PersistentSubtask,
  type PersistentSubtaskStatus,
} from '@/contracts'
import LabButton from '@/components/ui/LabButton.vue'

const pStore = usePersistentStore()

const approvalComment = ref('')
const guidanceText = ref('')
const newSubtaskTitle = ref('')
const drawerMode = ref<'closed' | 'guidance' | 'plan'>('closed')

const hasPendingApproval = computed(
  () => pStore.pendingApproval?.status === 'pending'
)

const isInterruptible = computed(
  () =>
    pStore.status === 'running' ||
    pStore.status === 'paused' ||
    pStore.status === 'recovering' ||
    pStore.status === 'awaiting_approval'
)

function handleApprove() {
  pStore.approveAction(approvalComment.value.trim() || undefined)
  approvalComment.value = ''
}

function handleReject() {
  pStore.rejectAction(
    approvalComment.value.trim() || '请先补充更安全的替代方案再继续'
  )
  approvalComment.value = ''
}

function handleInjectGuidance() {
  const content = guidanceText.value.trim()
  if (!content) return
  pStore.injectGuidance(content)
  guidanceText.value = ''
}

function handleAddSubtask() {
  const title = newSubtaskTitle.value.trim()
  if (!title) return
  pStore.addPlanSubtask(title)
  newSubtaskTitle.value = ''
}

function cycleSubtaskStatus(subtask: PersistentSubtask) {
  const nextMap: Record<PersistentSubtaskStatus, PersistentSubtaskStatus> = {
    pending: 'completed',
    in_progress: 'completed',
    completed: 'pending',
    failed: 'pending',
    skipped: 'pending',
  }
  pStore.updatePlanSubtask(subtask.id, { status: nextMap[subtask.status] })
}

function toggleDrawer(mode: 'guidance' | 'plan') {
  drawerMode.value = drawerMode.value === mode ? 'closed' : mode
}

const SUBTASK_STATUS_LABELS: Record<PersistentSubtaskStatus, string> = {
  pending: '待办',
  in_progress: '进行中',
  completed: '已完成',
  failed: '失败',
  skipped: '已跳过',
}
</script>

<template>
  <div class="intervention-wrap">
    <!-- Prominent Pending Approval Gate Banner -->
    <div
      v-if="hasPendingApproval && pStore.pendingApproval"
      class="approval-banner"
      role="alert"
    >
      <div class="approval-banner__head">
        <div class="approval-banner__title-row">
          <ShieldAlert :size="15" class="approval-icon" />
          <span class="approval-badge">待人工审批</span>
          <span
            class="risk-tag"
            :class="`risk-tag--${pStore.pendingApproval.risk_level}`"
          >
            {{ pStore.pendingApproval.risk_level === 'high' ? '高风险操作' : '中风险操作' }}
          </span>
          <span class="approval-title">{{ pStore.pendingApproval.action_title }}</span>
        </div>
        <span class="approval-iter mono-num">
          Round {{ pStore.pendingApproval.iteration }}
        </span>
      </div>

      <p class="approval-detail">{{ pStore.pendingApproval.action_detail }}</p>

      <div class="approval-actions">
        <input
          v-model="approvalComment"
          type="text"
          class="lab-input approval-input"
          placeholder="可选：填写审批意见或修正要求..."
        />
        <LabButton variant="primary" size="sm" @click="handleApprove">
          <Check :size="13" />
          <span>批准继续</span>
        </LabButton>
        <LabButton variant="secondary" size="sm" @click="handleReject">
          <X :size="13" />
          <span>拒绝并调整</span>
        </LabButton>
        <LabButton
          variant="danger"
          size="sm"
          @click="pStore.terminateRun('审批环节用户强制终止')"
        >
          <OctagonX :size="13" />
          <span>强制终止</span>
        </LabButton>
      </div>
    </div>

    <!-- Compact Human-in-the-Loop Quick Strip -->
    <div class="hitl-strip">
      <div class="hitl-strip__left">
        <span class="hitl-label">人工介入</span>
        <button
          type="button"
          class="hitl-tab"
          :class="{ 'is-open': drawerMode === 'guidance' }"
          @click="toggleDrawer('guidance')"
        >
          <ChevronDown v-if="drawerMode === 'guidance'" :size="12" />
          <ChevronRight v-else :size="12" />
          <MessageSquarePlus :size="12" />
          <span>提供额外信息</span>
        </button>
        <button
          type="button"
          class="hitl-tab"
          :class="{ 'is-open': drawerMode === 'plan' }"
          @click="toggleDrawer('plan')"
        >
          <ChevronDown v-if="drawerMode === 'plan'" :size="12" />
          <ChevronRight v-else :size="12" />
          <ListChecks :size="12" />
          <span>修改当前计划 ({{ pStore.plan.length }})</span>
        </button>
      </div>

      <div class="hitl-strip__right">
        <LabButton
          v-if="isInterruptible"
          size="sm"
          variant="danger"
          class="hitl-stop-btn"
          @click="pStore.terminateRun('用户通过人工介入栏强制终止')"
        >
          <OctagonX :size="12" />
          <span>强制终止</span>
        </LabButton>
      </div>
    </div>

    <!-- Collapsible Drawer: Inject Guidance into Memory -->
    <div v-if="drawerMode === 'guidance'" class="hitl-drawer">
      <form class="inline-form" @submit.prevent="handleInjectGuidance">
        <label class="sr-only" for="hitl-guidance-input">向 Agent 记忆注入额外信息</label>
        <input
          id="hitl-guidance-input"
          v-model="guidanceText"
          type="text"
          class="lab-input hitl-input"
          placeholder="输入额外约束或上下文线索，注入后将写入 Memory 并在下一轮生效..."
        />
        <LabButton
          type="submit"
          variant="primary"
          size="sm"
          :disabled="guidanceText.trim().length === 0"
        >
          <span>注入记忆</span>
        </LabButton>
      </form>
    </div>

    <!-- Collapsible Drawer: Quick Plan Editor -->
    <div v-else-if="drawerMode === 'plan'" class="hitl-drawer">
      <form class="inline-form" @submit.prevent="handleAddSubtask">
        <label class="sr-only" for="hitl-subtask-input">新增计划子任务</label>
        <input
          id="hitl-subtask-input"
          v-model="newSubtaskTitle"
          type="text"
          class="lab-input hitl-input"
          placeholder="输入新的子任务标题，立即追加到当前执行计划..."
        />
        <LabButton
          type="submit"
          variant="secondary"
          size="sm"
          :disabled="newSubtaskTitle.trim().length === 0"
        >
          <Plus :size="13" />
          <span>添加子任务</span>
        </LabButton>
      </form>

      <div v-if="pStore.plan.length > 0" class="quick-plan-list">
        <div
          v-for="sub in pStore.plan"
          :key="sub.id"
          class="quick-plan-item"
        >
          <button
            type="button"
            class="subtask-status-pill"
            :class="`subtask-status-pill--${sub.status}`"
            title="点击切换完成/待办状态"
            @click="cycleSubtaskStatus(sub)"
          >
            {{ SUBTASK_STATUS_LABELS[sub.status] }}
          </button>
          <span class="quick-plan-title">{{ sub.title }}</span>
          <button
            type="button"
            class="quick-plan-del"
            :aria-label="`移除子任务 ${sub.title}`"
            @click="pStore.removePlanSubtask(sub.id)"
          >
            <Trash2 :size="12" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.intervention-wrap {
  display: flex;
  flex-direction: column;
  border-bottom: 1px solid var(--border-subtle);
  background-color: var(--bg-panel);
  flex-shrink: 0;
}

.approval-banner {
  padding: 10px 14px;
  background-color: rgba(184, 142, 74, 0.12);
  border-bottom: 1px solid rgba(184, 142, 74, 0.42);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.approval-banner__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.approval-banner__title-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex-wrap: wrap;
}

.approval-icon {
  color: #d6ac63;
  flex-shrink: 0;
}

.approval-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 3px;
  background-color: rgba(184, 142, 74, 0.24);
  color: #f0ca83;
}

.risk-tag {
  font-size: 10.5px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: 3px;
}

.risk-tag--high {
  background-color: var(--danger-bg);
  color: var(--danger-ink);
  border: 1px solid var(--danger-border);
}

.risk-tag--medium {
  background-color: rgba(199, 132, 64, 0.16);
  color: #df9d58;
  border: 1px solid rgba(199, 132, 64, 0.4);
}

.approval-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.approval-iter {
  font-size: 11px;
  color: var(--ink-secondary);
  flex-shrink: 0;
}

.approval-detail {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.45;
}

.approval-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.approval-input {
  flex: 1;
  min-width: 150px;
  height: 30px;
  padding: 4px 9px;
  font-size: 12px;
}

.hitl-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 14px;
  background-color: var(--bg-well);
}

.hitl-strip__left,
.hitl-strip__right {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.hitl-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-muted);
  margin-right: 2px;
  white-space: nowrap;
}

.hitl-tab {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-panel);
  color: var(--ink-secondary);
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
}

.hitl-tab:hover {
  color: var(--ink-primary);
  border-color: var(--border-active);
}

.hitl-tab.is-open {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--ink-primary);
}

.hitl-stop-btn {
  height: 26px;
  padding: 0 8px;
  font-size: 11.5px;
}

.hitl-drawer {
  padding: 9px 14px;
  background-color: var(--bg-panel);
  border-top: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.inline-form {
  display: flex;
  align-items: center;
  gap: 6px;
}

.hitl-input {
  flex: 1;
  min-width: 0;
  height: 30px;
  padding: 4px 9px;
  font-size: 12px;
}

.quick-plan-list {
  display: flex;
  flex-direction: column;
  max-height: 118px;
  overflow-y: auto;
  border-top: 1px solid var(--border-subtle);
}

.quick-plan-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 2px;
  border-bottom: 1px solid var(--border-subtle);
}

.subtask-status-pill {
  height: 20px;
  padding: 0 6px;
  border-radius: 3px;
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
  font-size: 10.5px;
  flex-shrink: 0;
}

.subtask-status-pill--completed {
  background-color: var(--status-completed-tint);
  border-color: rgba(73, 148, 111, 0.4);
  color: var(--status-completed);
}

.subtask-status-pill--in_progress {
  background-color: var(--status-running-tint);
  border-color: rgba(76, 152, 191, 0.4);
  color: var(--status-running);
}

.subtask-status-pill--failed {
  background-color: var(--danger-bg);
  border-color: var(--danger-border);
  color: var(--danger-ink);
}

.quick-plan-title {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.quick-plan-del {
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

.quick-plan-del:hover {
  background-color: var(--danger-bg);
  color: var(--danger-ink);
}
</style>
