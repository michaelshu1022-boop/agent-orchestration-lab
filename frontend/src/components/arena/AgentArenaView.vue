<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Play,
  Pause,
  Square,
  RotateCcw,
  Plus,
  Bookmark,
  Crown,
  ShieldCheck,
  ShieldAlert,
  Check,
  X,
  MessageSquare,
  UserCheck,
  Sparkles,
  Wrench,
  ArrowRight,
  Trash2,
} from 'lucide-vue-next'
import {
  usePlaygroundStore,
  type AgentLiveStatus,
  type AgentMessageRecord,
  type AgentRoleArchetype,
  type CustomAgentProfile,
  type TeamCollaborationMode,
} from '@/contracts'
import PanelHeader from '@/components/ui/PanelHeader.vue'
import LabButton from '@/components/ui/LabButton.vue'
import LiveSimulationCanvas from './LiveSimulationCanvas.vue'

const pStore = usePlaygroundStore()

const rightTab = ref<'activity' | 'messages'>('activity')
const approvalComment = ref('')
const showTeamBuilder = ref(false)

// Custom Team Builder draft state
const newTeamName = ref('')
const newTeamDesc = ref('')
const newTeamMode = ref<TeamCollaborationMode>('collaborative')
const newTeamMembers = ref<string[]>([
  'agent-researcher',
  'agent-strategist',
  'agent-critic',
])
const newTeamLeader = ref('agent-strategist')
const newTeamGoal = ref('')

const MODE_OPTIONS: Array<{
  value: TeamCollaborationMode
  label: string
  cn: string
}> = [
  { value: 'collaborative', label: 'Collaborative', cn: '协作' },
  { value: 'competitive', label: 'Competitive', cn: '竞争' },
  { value: 'debate', label: 'Debate', cn: '辩论' },
  { value: 'hierarchical', label: 'Hierarchical', cn: '层级' },
]

const SPEED_OPTIONS = [1, 2, 4] as const

const ROLE_LABELS: Record<AgentRoleArchetype, string> = {
  researcher: 'Researcher',
  strategist: 'Strategist',
  executor: 'Executor',
  critic: 'Critic',
  judge: 'Judge',
  coordinator: 'Coordinator',
}

const ROLE_COLOR_VAR: Record<AgentRoleArchetype, string> = {
  researcher: 'var(--agent-researcher)',
  strategist: 'var(--agent-strategist)',
  executor: 'var(--agent-executor)',
  critic: 'var(--agent-critic)',
  judge: 'var(--agent-judge)',
  coordinator: 'var(--agent-coordinator)',
}

const ROLE_SOFT_VAR: Record<AgentRoleArchetype, string> = {
  researcher: 'var(--agent-researcher-soft)',
  strategist: 'var(--agent-strategist-soft)',
  executor: 'var(--agent-executor-soft)',
  critic: 'var(--agent-critic-soft)',
  judge: 'var(--agent-judge-soft)',
  coordinator: 'var(--agent-coordinator-soft)',
}

const STATUS_LABELS: Record<AgentLiveStatus, string> = {
  idle: '空闲',
  thinking: '思考中',
  working: '执行中',
  communicating: '通信中',
  waiting: '等待中',
  completed: '已完成',
  failed: '已失败',
}

const MSG_KIND_LABELS: Record<AgentMessageRecord['kind'], string> = {
  handoff: '任务交接',
  debate: '观点辩论',
  critique: '质量审校',
  verdict: '裁决结论',
  coordination: '指挥调度',
}

const activeTeam = computed(
  () =>
    pStore.teams.find((t) => t.id === pStore.activeTeamId) ?? pStore.teams[0] ?? null
)

const agentById = computed(() => {
  const map = new Map<string, CustomAgentProfile>()
  for (const a of pStore.agents) map.set(a.id, a)
  return map
})

const teamMembers = computed<CustomAgentProfile[]>(() => {
  if (!activeTeam.value) return []
  return activeTeam.value.member_ids
    .map((id) => agentById.value.get(id))
    .filter((a): a is CustomAgentProfile => Boolean(a))
})

const availableToAdd = computed<CustomAgentProfile[]>(() => {
  const inTeam = new Set(activeTeam.value?.member_ids ?? [])
  return pStore.agents.filter((a) => !inTeam.has(a.id))
})

const selectedAgent = computed<CustomAgentProfile | null>(() => {
  if (pStore.selectedArenaAgentId) {
    const found = agentById.value.get(pStore.selectedArenaAgentId)
    if (found) return found
  }
  return teamMembers.value[0] ?? null
})

const selectedNodeState = computed(() => {
  if (!selectedAgent.value) return null
  return pStore.arenaNodeStates[selectedAgent.value.id] ?? null
})

const isTeamBookmarked = computed(() =>
  activeTeam.value
    ? pStore.collections.team_ids.includes(activeTeam.value.id)
    : false
)

const isRunning = computed(
  () =>
    pStore.arenaStatus === 'running' ||
    pStore.arenaStatus === 'awaiting_approval'
)

const canPauseOrResume = computed(
  () => pStore.arenaStatus === 'running' || pStore.arenaStatus === 'paused'
)

const canTerminate = computed(
  () =>
    pStore.arenaStatus === 'running' ||
    pStore.arenaStatus === 'paused' ||
    pStore.arenaStatus === 'awaiting_approval'
)

function getMemberStatus(agentId: string): AgentLiveStatus {
  return pStore.arenaNodeStates[agentId]?.status ?? 'idle'
}

function handleTeamChange(event: Event) {
  const id = (event.target as HTMLSelectElement).value
  pStore.selectTeam(id)
}

function handleSetLeader(agentId: string) {
  if (!activeTeam.value) return
  pStore.updateTeam(activeTeam.value.id, { leader_id: agentId })
}

function handleRemoveMember(agentId: string) {
  if (!activeTeam.value || activeTeam.value.member_ids.length <= 2) return
  const nextMembers = activeTeam.value.member_ids.filter((id) => id !== agentId)
  const nextLeader =
    activeTeam.value.leader_id === agentId
      ? nextMembers[0] ?? ''
      : activeTeam.value.leader_id
  pStore.updateTeam(activeTeam.value.id, {
    member_ids: nextMembers,
    leader_id: nextLeader,
  })
}

function handleAddMember(event: Event) {
  const select = event.target as HTMLSelectElement
  const agentId = select.value
  select.value = ''
  if (!agentId || !activeTeam.value) return
  if (activeTeam.value.member_ids.includes(agentId)) return
  pStore.updateTeam(activeTeam.value.id, {
    member_ids: [...activeTeam.value.member_ids, agentId],
  })
}

function handleToggleNewTeamMember(agentId: string) {
  if (newTeamMembers.value.includes(agentId)) {
    if (newTeamMembers.value.length <= 2) return
    newTeamMembers.value = newTeamMembers.value.filter((id) => id !== agentId)
    if (newTeamLeader.value === agentId) {
      newTeamLeader.value = newTeamMembers.value[0] ?? ''
    }
  } else {
    newTeamMembers.value = [...newTeamMembers.value, agentId]
  }
}

function handleCreateTeam() {
  const name = newTeamName.value.trim()
  if (!name || newTeamMembers.value.length < 2) return
  const leader = newTeamMembers.value.includes(newTeamLeader.value)
    ? newTeamLeader.value
    : newTeamMembers.value[0]!
  const created = pStore.createTeam({
    name,
    description: newTeamDesc.value.trim() || '自定义多 Agent 协作编排团队',
    mode: newTeamMode.value,
    member_ids: [...newTeamMembers.value],
    leader_id: leader,
    default_goal:
      newTeamGoal.value.trim() ||
      pStore.arenaGoal ||
      '制定一份 AI 开发者工具的季度增长策略方案',
  })
  pStore.selectTeam(created.id)
  pStore.toggleCollection('team_ids', created.id)
  showTeamBuilder.value = false
  newTeamName.value = ''
  newTeamDesc.value = ''
  newTeamGoal.value = ''
}

function handleApprove() {
  pStore.approveArenaStep(approvalComment.value.trim() || undefined)
  approvalComment.value = ''
}

function handleReject() {
  pStore.rejectArenaStep(
    approvalComment.value.trim() || '请重新审校关键风险点后再输出最终结论'
  )
  approvalComment.value = ''
}

function handleBudgetInput(event: Event) {
  const val = Number.parseInt((event.target as HTMLInputElement).value, 10)
  if (!Number.isFinite(val)) return
  pStore.setArenaTokenBudget(Math.min(50000, Math.max(1200, val)))
}

function agentName(agentId: string): string {
  return agentById.value.get(agentId)?.name ?? agentId
}

function agentColor(agentId: string): string {
  const role = agentById.value.get(agentId)?.role
  return role ? ROLE_COLOR_VAR[role] : 'var(--accent-primary)'
}

function formatMsgTime(ts: number): string {
  const d = new Date(ts > 1e12 ? ts : ts * 1000)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`
}
</script>

<template>
  <section class="arena-view">
    <!-- Top Arena Control Bar -->
    <header class="arena-topbar">
      <div class="topbar-row topbar-row--primary">
        <div class="team-picker-group">
          <label class="sr-only" for="arena-team-select">选择 Agent 团队</label>
          <select
            id="arena-team-select"
            class="lab-select team-select"
            :value="pStore.activeTeamId"
            @change="handleTeamChange"
          >
            <option
              v-for="team in pStore.teams"
              :key="team.id"
              :value="team.id"
            >
              {{ team.name }} ({{ team.member_ids.length }})
            </option>
          </select>

          <LabButton
            size="sm"
            variant="secondary"
            @click="showTeamBuilder = !showTeamBuilder"
          >
            <Plus :size="13" />
            <span>组建新团队</span>
          </LabButton>

          <LabButton
            v-if="activeTeam"
            size="sm"
            variant="ghost"
            :active="isTeamBookmarked"
            title="收藏当前团队到 Team Collection"
            @click="pStore.toggleCollection('team_ids', activeTeam.id)"
          >
            <Bookmark :size="13" />
            <span>{{ isTeamBookmarked ? '已收藏' : '收藏团队' }}</span>
          </LabButton>
        </div>

        <div class="mode-segmented" role="radiogroup" aria-label="团队协作模式">
          <button
            v-for="m in MODE_OPTIONS"
            :key="m.value"
            type="button"
            role="radio"
            class="mode-btn"
            :class="{ 'is-active': pStore.arenaMode === m.value }"
            :aria-checked="pStore.arenaMode === m.value"
            @click="pStore.setArenaMode(m.value)"
          >
            <span>{{ m.label }}</span>
            <span class="mode-btn__cn">{{ m.cn }}</span>
          </button>
        </div>

        <span class="mock-clarity-pill mono">Mock Engine</span>
      </div>

      <div class="topbar-row topbar-row--controls">
        <div class="goal-input-wrap">
          <label class="sr-only" for="arena-goal-input">协作任务目标</label>
          <input
            id="arena-goal-input"
            type="text"
            class="lab-input arena-goal-input"
            :value="pStore.arenaGoal"
            placeholder="输入团队协作任务目标，例如：分析竞品并输出季度增长实验方案"
            @input="pStore.setArenaGoal(($event.target as HTMLInputElement).value)"
          />
        </div>

        <div class="param-strip">
          <label class="budget-inline">
            <span>预算</span>
            <input
              type="number"
              min="1200"
              max="50000"
              step="500"
              class="budget-input mono-num"
              :value="pStore.arenaTokenBudget"
              @change="handleBudgetInput"
            />
            <span class="mono">tok</span>
          </label>

          <div class="speed-pills" role="group" aria-label="仿真速度">
            <button
              v-for="spd in SPEED_OPTIONS"
              :key="spd"
              type="button"
              class="speed-pill mono-num"
              :class="{ 'is-active': pStore.arenaSpeed === spd }"
              @click="pStore.setArenaSpeed(spd)"
            >
              {{ spd }}×
            </button>
          </div>

          <button
            type="button"
            class="approval-pill"
            :class="{ 'is-on': pStore.arenaRequireApproval }"
            :aria-pressed="pStore.arenaRequireApproval"
            @click="pStore.setArenaRequireApproval(!pStore.arenaRequireApproval)"
          >
            <ShieldCheck :size="12" />
            <span>人工审批</span>
          </button>
        </div>

        <div class="transport-actions">
          <LabButton
            variant="primary"
            size="sm"
            :disabled="isRunning || pStore.arenaGoal.trim().length === 0"
            @click="pStore.startArenaRun()"
          >
            <Play :size="13" />
            <span>运行协作</span>
          </LabButton>

          <LabButton
            variant="secondary"
            size="sm"
            :disabled="!canPauseOrResume"
            @click="
              pStore.arenaStatus === 'paused'
                ? pStore.resumeArenaRun()
                : pStore.pauseArenaRun()
            "
          >
            <Play v-if="pStore.arenaStatus === 'paused'" :size="13" />
            <Pause v-else :size="13" />
            <span>{{ pStore.arenaStatus === 'paused' ? '恢复' : '暂停' }}</span>
          </LabButton>

          <LabButton
            variant="danger"
            size="sm"
            :disabled="!canTerminate"
            @click="pStore.terminateArenaRun()"
          >
            <Square :size="12" />
            <span>终止</span>
          </LabButton>

          <LabButton variant="ghost" size="sm" @click="pStore.resetArenaRun()">
            <RotateCcw :size="13" />
            <span>重置</span>
          </LabButton>
        </div>
      </div>

      <!-- Inline Custom Team Builder Panel -->
      <div v-if="showTeamBuilder" class="team-builder-panel">
        <div class="team-builder__head">
          <span class="team-builder__title">组建新 Agent Team 并保存至 Team Collection</span>
          <button
            type="button"
            class="icon-close-btn"
            aria-label="关闭组建团队面板"
            @click="showTeamBuilder = false"
          >
            <X :size="14" />
          </button>
        </div>

        <div class="team-builder__grid">
          <div class="lab-field">
            <label class="lab-label" for="tb-name">团队名称</label>
            <input
              id="tb-name"
              v-model="newTeamName"
              type="text"
              class="lab-input"
              placeholder="例如：架构评审与风控小组"
            />
          </div>

          <div class="lab-field">
            <label class="lab-label" for="tb-mode">默认协作模式</label>
            <select id="tb-mode" v-model="newTeamMode" class="lab-select">
              <option v-for="m in MODE_OPTIONS" :key="m.value" :value="m.value">
                {{ m.label }} ({{ m.cn }})
              </option>
            </select>
          </div>

          <div class="lab-field">
            <label class="lab-label" for="tb-leader">团队 Leader</label>
            <select id="tb-leader" v-model="newTeamLeader" class="lab-select">
              <option
                v-for="id in newTeamMembers"
                :key="id"
                :value="id"
              >
                {{ agentName(id) }}
              </option>
            </select>
          </div>

          <div class="lab-field">
            <label class="lab-label" for="tb-goal">默认任务目标</label>
            <input
              id="tb-goal"
              v-model="newTeamGoal"
              type="text"
              class="lab-input"
              placeholder="可选：该团队的默认测试目标"
            />
          </div>
        </div>

        <div class="team-builder__members">
          <span class="lab-label">选择成员 (至少 2 名):</span>
          <div class="member-toggle-list">
            <button
              v-for="ag in pStore.agents"
              :key="ag.id"
              type="button"
              class="member-pick-chip"
              :class="{ 'is-picked': newTeamMembers.includes(ag.id) }"
              :style="{ '--chip-accent': ROLE_COLOR_VAR[ag.role] }"
              @click="handleToggleNewTeamMember(ag.id)"
            >
              <span class="chip-dot" />
              <span>{{ ag.name }}</span>
            </button>
          </div>
        </div>

        <div class="team-builder__actions">
          <LabButton size="sm" variant="ghost" @click="showTeamBuilder = false">
            取消
          </LabButton>
          <LabButton
            size="sm"
            variant="primary"
            :disabled="newTeamName.trim().length === 0 || newTeamMembers.length < 2"
            @click="handleCreateTeam"
          >
            <Check :size="13" />
            <span>保存并切换团队</span>
          </LabButton>
        </div>
      </div>
    </header>

    <!-- Asymmetric 3-Pane Arena Workspace -->
    <div class="arena-grid">
      <!-- Left Rail: Agent Team Roster -->
      <aside class="arena-rail arena-rail--left">
        <PanelHeader
          title="Agent Team"
          :meta="`${teamMembers.length} 成员`"
        />

        <div class="rail-scroll pane-scroll">
          <div class="member-list">
            <div
              v-for="member in teamMembers"
              :key="member.id"
              class="member-card"
              :class="{ 'is-selected': selectedAgent?.id === member.id }"
              :style="{
                '--role-color': ROLE_COLOR_VAR[member.role],
                '--role-soft': ROLE_SOFT_VAR[member.role],
              }"
              @click="pStore.selectArenaAgent(member.id)"
            >
              <div class="member-card__head">
                <div class="member-card__identity">
                  <span class="role-dot" />
                  <span class="member-name">{{ member.name }}</span>
                  <span class="member-handle mono">{{ member.handle }}</span>
                </div>
                <span class="status-tag" :class="`status-tag--${getMemberStatus(member.id)}`">
                  {{ STATUS_LABELS[getMemberStatus(member.id)] }}
                </span>
              </div>

              <div class="member-card__meta">
                <span class="role-pill">{{ ROLE_LABELS[member.role] }}</span>
                <span class="model-pill mono">{{ member.model_id }}</span>
              </div>

              <div class="member-card__foot">
                <button
                  type="button"
                  class="leader-btn"
                  :class="{ 'is-leader': activeTeam?.leader_id === member.id }"
                  @click.stop="handleSetLeader(member.id)"
                >
                  <Crown :size="11" />
                  <span>
                    {{ activeTeam?.leader_id === member.id ? 'Team Leader' : '设为 Leader' }}
                  </span>
                </button>

                <button
                  v-if="teamMembers.length > 2"
                  type="button"
                  class="remove-member-btn"
                  :aria-label="`从团队移除 ${member.name}`"
                  @click.stop="handleRemoveMember(member.id)"
                >
                  <Trash2 :size="12" />
                </button>
              </div>
            </div>
          </div>

          <div v-if="availableToAdd.length > 0" class="add-member-box">
            <label class="lab-label" for="arena-add-member">添加成员到当前团队</label>
            <select
              id="arena-add-member"
              class="lab-select"
              @change="handleAddMember"
            >
              <option value="">+ 选择 Agent 加入...</option>
              <option
                v-for="ag in availableToAdd"
                :key="ag.id"
                :value="ag.id"
              >
                {{ ag.name }} ({{ ROLE_LABELS[ag.role] }})
              </option>
            </select>
          </div>
        </div>
      </aside>

      <!-- Center Pane: Approval Gate + Live Simulation Canvas + Outcome Card -->
      <section class="arena-center">
        <!-- Pending Human Approval Gate -->
        <div
          v-if="pStore.arenaApproval?.status === 'pending'"
          class="arena-approval-banner"
          role="alert"
        >
          <div class="approval-head">
            <div class="approval-title-group">
              <ShieldAlert :size="15" class="approval-icon" />
              <span class="approval-tag">待人工审批</span>
              <span class="approval-title">{{ pStore.arenaApproval.title }}</span>
            </div>
            <span class="mono approval-agent">
              {{ agentName(pStore.arenaApproval.agent_id) }}
            </span>
          </div>
          <p class="approval-desc">{{ pStore.arenaApproval.detail }}</p>
          <div class="approval-controls">
            <input
              v-model="approvalComment"
              type="text"
              class="lab-input approval-comment"
              placeholder="可选：补充审校意见..."
            />
            <LabButton size="sm" variant="primary" @click="handleApprove">
              <Check :size="13" />
              <span>批准继续</span>
            </LabButton>
            <LabButton size="sm" variant="secondary" @click="handleReject">
              <X :size="13" />
              <span>拒绝并重议</span>
            </LabButton>
          </div>
        </div>

        <LiveSimulationCanvas />

        <!-- Team Execution Outcome Card -->
        <div v-if="pStore.arenaOutcome" class="outcome-strip">
          <div class="outcome-strip__head">
            <Sparkles :size="13" class="outcome-icon" />
            <span class="outcome-strip__title">团队执行成果</span>
            <span class="outcome-strip__badge mono">
              {{ pStore.arenaStatus }}
            </span>
          </div>
          <p class="outcome-strip__body">{{ pStore.arenaOutcome }}</p>
        </div>
      </section>

      <!-- Right Rail: Agent Activity & Live Communication -->
      <aside class="arena-rail arena-rail--right">
        <div class="right-tabs" role="tablist" aria-label="右侧详情标签">
          <button
            type="button"
            role="tab"
            class="right-tab"
            :class="{ 'is-active': rightTab === 'activity' }"
            :aria-selected="rightTab === 'activity'"
            @click="rightTab = 'activity'"
          >
            <UserCheck :size="13" />
            <span>Agent 详情</span>
          </button>
          <button
            type="button"
            role="tab"
            class="right-tab"
            :class="{ 'is-active': rightTab === 'messages' }"
            :aria-selected="rightTab === 'messages'"
            @click="rightTab = 'messages'"
          >
            <MessageSquare :size="13" />
            <span>实时通信流 ({{ pStore.arenaMessages.length }})</span>
          </button>
        </div>

        <!-- Tab 1: Selected Agent Inspector -->
        <div v-if="rightTab === 'activity'" class="rail-scroll pane-scroll">
          <template v-if="selectedAgent">
            <div class="inspector-section">
              <div class="insp-head">
                <div class="insp-agent-id">
                  <span
                    class="role-dot"
                    :style="{ backgroundColor: ROLE_COLOR_VAR[selectedAgent.role] }"
                  />
                  <span class="insp-name">{{ selectedAgent.name }}</span>
                  <span class="member-handle mono">{{ selectedAgent.handle }}</span>
                </div>
                <span
                  class="status-tag"
                  :class="`status-tag--${getMemberStatus(selectedAgent.id)}`"
                >
                  {{ STATUS_LABELS[getMemberStatus(selectedAgent.id)] }}
                </span>
              </div>
              <p class="insp-desc">{{ selectedAgent.description }}</p>

              <div class="insp-metrics mono-num">
                <div class="insp-metric-box">
                  <span class="insp-k">Tokens</span>
                  <span class="insp-v">{{ selectedNodeState?.tokens ?? 0 }}</span>
                </div>
                <div class="insp-metric-box">
                  <span class="insp-k">耗时</span>
                  <span class="insp-v">{{ selectedNodeState?.latency_ms ?? 0 }}ms</span>
                </div>
                <div class="insp-metric-box">
                  <span class="insp-k">模型</span>
                  <span class="insp-v mono">{{ selectedAgent.model_id }}</span>
                </div>
              </div>
            </div>

            <div class="inspector-section">
              <span class="insp-label">当前任务</span>
              <p class="insp-text">
                {{ selectedNodeState?.current_task || '等待团队启动并分派任务' }}
              </p>

              <div
                v-if="
                  (selectedNodeState?.upstream_ids.length ?? 0) > 0 ||
                  (selectedNodeState?.downstream_ids.length ?? 0) > 0
                "
                class="relation-chips"
              >
                <span
                  v-if="selectedNodeState && selectedNodeState.upstream_ids.length > 0"
                  class="rel-chip"
                >
                  上游: {{ selectedNodeState.upstream_ids.map(agentName).join(', ') }}
                </span>
                <span
                  v-if="selectedNodeState && selectedNodeState.downstream_ids.length > 0"
                  class="rel-chip"
                >
                  下游: {{ selectedNodeState.downstream_ids.map(agentName).join(', ') }}
                </span>
              </div>
            </div>

            <div v-if="selectedNodeState?.error" class="inspector-section insp-error-box">
              <span class="insp-label">异常信息</span>
              <p class="lab-error-text">{{ selectedNodeState.error }}</p>
            </div>

            <div v-if="selectedNodeState && selectedNodeState.tool_calls.length > 0" class="inspector-section">
              <div class="insp-subhead">
                <Wrench :size="12" />
                <span>工具调用 ({{ selectedNodeState.tool_calls.length }})</span>
              </div>
              <div class="tool-call-list">
                <div
                  v-for="tc in selectedNodeState.tool_calls"
                  :key="tc.id"
                  class="tool-call-row"
                >
                  <div class="tool-call-row__top">
                    <code class="tool-name">{{ tc.name }}</code>
                    <span class="mono-num tool-dur">{{ tc.duration_ms }}ms</span>
                  </div>
                  <p class="tool-out">{{ tc.output }}</p>
                </div>
              </div>
            </div>

            <div v-if="selectedNodeState?.input" class="inspector-section">
              <span class="insp-label">输入上下文</span>
              <div class="insp-well">{{ selectedNodeState.input }}</div>
            </div>

            <div v-if="selectedNodeState?.output" class="inspector-section">
              <span class="insp-label">阶段产出</span>
              <div class="insp-well">{{ selectedNodeState.output }}</div>
            </div>
          </template>
        </div>

        <!-- Tab 2: Live Inter-Agent Communication Stream -->
        <div v-else class="rail-scroll pane-scroll">
          <div v-if="pStore.arenaMessages.length > 0" class="message-list">
            <div
              v-for="msg in [...pStore.arenaMessages].reverse()"
              :key="msg.id"
              class="msg-card"
            >
              <div class="msg-card__top">
                <div class="msg-route">
                  <span
                    class="msg-agent"
                    :style="{ color: agentColor(msg.from_agent_id) }"
                  >
                    {{ agentName(msg.from_agent_id) }}
                  </span>
                  <ArrowRight :size="11" class="msg-arrow" />
                  <span
                    class="msg-agent"
                    :style="{ color: agentColor(msg.to_agent_id) }"
                  >
                    {{ agentName(msg.to_agent_id) }}
                  </span>
                </div>
                <span class="msg-kind-pill">
                  {{ MSG_KIND_LABELS[msg.kind] }}
                </span>
              </div>

              <div class="msg-summary">{{ msg.summary }}</div>
              <p class="msg-content">{{ msg.content }}</p>
              <span class="msg-time mono-num">
                #{{ msg.seq }} · {{ formatMsgTime(msg.ts) }}
              </span>
            </div>
          </div>

          <div v-else class="empty-rail-note">
            启动团队协作后，Agent 之间的交接、辩论、审校与裁决消息将实时显示在此。
          </div>
        </div>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.arena-view {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

.arena-topbar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 14px;
  background-color: var(--bg-surface);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.topbar-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.team-picker-group {
  display: flex;
  align-items: center;
  gap: 6px;
}

.team-select {
  width: 210px;
  height: 30px;
  padding: 0 8px;
  font-size: 12.5px;
}

.mode-segmented {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: var(--radius-panel);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
}

.mode-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 9px;
  border: 1px solid transparent;
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--ink-secondary);
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
}

.mode-btn__cn {
  font-size: 10.5px;
  opacity: 0.78;
}

.mode-btn:hover {
  color: var(--ink-primary);
}

.mode-btn.is-active {
  background-color: var(--bg-surface);
  border-color: var(--accent-border);
  color: var(--accent-primary);
  box-shadow: var(--shadow-card);
}

.mock-clarity-pill {
  height: 24px;
  padding: 0 9px;
  display: inline-flex;
  align-items: center;
  border-radius: var(--radius-pill);
  background-color: var(--status-ready-tint);
  color: var(--status-ready);
  font-size: 11px;
  font-weight: 600;
}

.goal-input-wrap {
  flex: 1;
  min-width: 220px;
}

.arena-goal-input {
  height: 30px;
  padding: 0 10px;
  font-size: 12.5px;
}

.param-strip {
  display: flex;
  align-items: center;
  gap: 8px;
}

.budget-inline {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
  color: var(--ink-secondary);
}

.budget-input {
  width: 68px;
  height: 28px;
  padding: 0 6px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-well);
  color: var(--ink-primary);
  font-size: 11.5px;
}

.speed-pills {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
}

.speed-pill {
  height: 24px;
  padding: 0 7px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 11px;
}

.speed-pill.is-active {
  background-color: var(--bg-surface);
  border-color: var(--accent-border);
  color: var(--accent-primary);
}

.approval-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 8px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
  font-size: 11.5px;
  font-weight: 500;
}

.approval-pill.is-on {
  background-color: var(--status-waiting-tint);
  border-color: var(--status-waiting);
  color: var(--status-waiting);
}

.transport-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

/* Custom Team Builder Inline Panel */
.team-builder-panel {
  margin-top: 4px;
  padding: 12px 14px;
  border-radius: var(--radius-card);
  background-color: var(--bg-panel);
  border: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.team-builder__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.team-builder__title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.icon-close-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--ink-secondary);
}

.team-builder__grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.team-builder__members {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.member-toggle-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.member-pick-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  color: var(--ink-secondary);
  font-size: 12px;
}

.member-pick-chip.is-picked {
  border-color: var(--chip-accent);
  color: var(--ink-primary);
  background-color: var(--bg-active);
}

.chip-dot {
  width: 7px;
  height: 7px;
  border-radius: var(--radius-pill);
  background-color: var(--chip-accent);
}

.team-builder__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

/* Main 3-Pane Desktop Grid */
.arena-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 264px minmax(0, 1fr) 336px;
  grid-template-rows: minmax(0, 1fr);
  overflow: hidden;
}

.arena-rail {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-panel);
}

.arena-rail--left {
  border-right: 1px solid var(--border-subtle);
}

.arena-rail--right {
  border-left: 1px solid var(--border-subtle);
}

.rail-scroll {
  flex: 1;
  min-height: 0;
  padding-bottom: 18px;
}

.member-list {
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.member-card {
  padding: 10px 11px;
  border-radius: var(--radius-card);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-card);
  display: flex;
  flex-direction: column;
  gap: 7px;
  cursor: pointer;
  transition:
    border-color var(--transition-fast),
    background-color var(--transition-fast);
}

.member-card:hover {
  border-color: var(--border-active);
}

.member-card.is-selected {
  border-color: var(--role-color);
  box-shadow: inset 3px 0 0 var(--role-color), var(--shadow-card);
}

.member-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.member-card__identity {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.role-dot {
  width: 8px;
  height: 8px;
  border-radius: var(--radius-pill);
  background-color: var(--role-color, var(--accent-primary));
  flex-shrink: 0;
}

.member-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.member-handle {
  font-size: 10.5px;
  color: var(--ink-muted);
  white-space: nowrap;
}

.status-tag {
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--status-pending-tint);
  color: var(--status-pending);
  white-space: nowrap;
}

.status-tag--thinking {
  background-color: var(--accent-tint);
  color: var(--accent-primary);
}

.status-tag--working {
  background-color: var(--status-running-tint);
  color: var(--status-running);
}

.status-tag--communicating {
  background-color: var(--status-ready-tint);
  color: var(--status-ready);
}

.status-tag--waiting {
  background-color: var(--status-waiting-tint);
  color: var(--status-waiting);
}

.status-tag--completed {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.status-tag--failed {
  background-color: var(--status-failed-tint);
  color: var(--status-failed);
}

.member-card__meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.role-pill {
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--role-soft);
  color: var(--role-color);
}

.model-pill {
  font-size: 10.5px;
  color: var(--ink-muted);
}

.member-card__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding-top: 2px;
}

.leader-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 7px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
  font-size: 10.5px;
}

.leader-btn.is-leader {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--accent-primary);
  font-weight: 600;
}

.remove-member-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ink-muted);
}

.remove-member-btn:hover {
  background-color: var(--danger-bg);
  color: var(--danger-ink);
}

.add-member-box {
  padding: 10px 12px;
  border-top: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

/* Center Pane */
.arena-center {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

.arena-approval-banner {
  flex-shrink: 0;
  padding: 10px 14px;
  background-color: var(--status-waiting-tint);
  border-bottom: 1px solid var(--status-waiting);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.approval-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.approval-title-group {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.approval-icon {
  color: var(--status-waiting);
  flex-shrink: 0;
}

.approval-tag {
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-surface);
  color: var(--status-waiting);
}

.approval-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.approval-agent {
  font-size: 11px;
  color: var(--ink-secondary);
}

.approval-desc {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.45;
}

.approval-controls {
  display: flex;
  align-items: center;
  gap: 6px;
}

.approval-comment {
  flex: 1;
  height: 30px;
  padding: 0 9px;
  font-size: 12px;
}

.outcome-strip {
  flex-shrink: 0;
  padding: 10px 14px;
  background-color: var(--bg-surface);
  border-top: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-height: 120px;
  overflow-y: auto;
}

.outcome-strip__head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.outcome-icon {
  color: var(--status-completed);
}

.outcome-strip__title {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-primary);
}

.outcome-strip__badge {
  margin-left: auto;
  font-size: 10.5px;
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.outcome-strip__body {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.5;
  white-space: pre-wrap;
}

/* Right Rail */
.right-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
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
}

.right-tab.is-active {
  color: var(--ink-primary);
  border-bottom-color: var(--accent-primary);
  background-color: var(--bg-surface);
}

.inspector-section {
  padding: 12px 14px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.insp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.insp-agent-id {
  display: flex;
  align-items: center;
  gap: 6px;
}

.insp-name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.insp-desc {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.45;
}

.insp-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.insp-metric-box {
  padding: 6px 8px;
  border-radius: var(--radius-control);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.insp-k {
  font-size: 10px;
  color: var(--ink-muted);
  font-family: var(--font-sans);
}

.insp-v {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.insp-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-muted);
}

.insp-text {
  font-size: 12.5px;
  color: var(--ink-primary);
  line-height: 1.45;
}

.relation-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.rel-chip {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  color: var(--ink-secondary);
}

.insp-subhead {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.tool-call-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.tool-call-row {
  padding: 7px 9px;
  border-radius: var(--radius-control);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.tool-call-row__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.tool-name {
  font-size: 11px;
  font-weight: 600;
  color: var(--accent-primary);
}

.tool-dur {
  font-size: 10.5px;
  color: var(--ink-muted);
}

.tool-out {
  font-size: 11.5px;
  color: var(--ink-secondary);
  line-height: 1.4;
}

.insp-well {
  padding: 8px 10px;
  border-radius: var(--radius-panel);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.5;
  white-space: pre-wrap;
  max-height: 130px;
  overflow-y: auto;
}

.insp-error-box {
  background-color: var(--danger-bg);
}

/* Messages Stream */
.message-list {
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.msg-card {
  padding: 10px 11px;
  border-radius: var(--radius-card);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-card);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.msg-card__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.msg-route {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  font-weight: 600;
}

.msg-arrow {
  color: var(--ink-muted);
}

.msg-kind-pill {
  font-size: 10px;
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
}

.msg-summary {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-primary);
}

.msg-content {
  font-size: 11.5px;
  color: var(--ink-secondary);
  line-height: 1.45;
}

.msg-time {
  font-size: 10px;
  color: var(--ink-muted);
}

.empty-rail-note {
  padding: 18px 14px;
  font-size: 12px;
  color: var(--ink-muted);
  line-height: 1.55;
}

@media (max-width: 1360px) {
  .arena-grid {
    grid-template-columns: 238px minmax(0, 1fr) 310px;
  }

  .team-select {
    width: 176px;
  }
}
</style>
