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
  Zap,
  AlertTriangle,
  Flame,
  Gauge,
  Scissors,
  Send,
  GitFork,
  Cpu,
  BookmarkCheck,
} from 'lucide-vue-next'
import {
  usePlaygroundStore,
  type AgentLiveStatus,
  type AgentMessageRecord,
  type AgentRoleArchetype,
  type ChaosFaultType,
  type CustomAgentProfile,
  type TeamCollaborationMode,
} from '@/contracts'
import PanelHeader from '@/components/ui/PanelHeader.vue'
import LabButton from '@/components/ui/LabButton.vue'
import LiveSimulationCanvas from './LiveSimulationCanvas.vue'
import CrisisDecisionDeck from './CrisisDecisionDeck.vue'
import MissionParetoDebrief from './MissionParetoDebrief.vue'

const pStore = usePlaygroundStore()

const rightTab = ref<'activity' | 'messages'>('activity')
const approvalComment = ref('')
const showTeamBuilder = ref(false)
const directiveText = ref('')
const selectedStance = ref<string>('')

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
const HOT_SWAP_MODELS = ['mock-fast', 'mock-balanced', 'mock-strong'] as const
const STANCE_CHIPS = ['严控成本', '质疑假设', '提速交付'] as const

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

const teamSynergies = computed(() =>
  activeTeam.value
    ? pStore.computeTeamSynergies(activeTeam.value.member_ids)
    : []
)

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

// Target agent for Chaos Injection: selected agent, or currently working/thinking agent, or first member
const chaosTargetAgent = computed<CustomAgentProfile | null>(() => {
  if (selectedAgent.value) return selectedAgent.value
  const activeId = Object.values(pStore.arenaNodeStates).find(
    (s) => s.status === 'working' || s.status === 'thinking'
  )?.agent_id
  if (activeId) {
    return agentById.value.get(activeId) ?? teamMembers.value[0] ?? null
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

const recentDeltas = computed(() => pStore.arenaLiveDeltas.slice(-4))

function getMemberStatus(agentId: string): AgentLiveStatus {
  return pStore.arenaNodeStates[agentId]?.status ?? 'idle'
}

function getEffectiveModel(agent: CustomAgentProfile): string {
  return pStore.arenaActiveModelOverrides[agent.id] || agent.model_id
}

function handleHotSwap(agentId: string, event: Event) {
  const nextModel = (event.target as HTMLSelectElement).value
  if (!nextModel) return
  pStore.hotSwapArenaModel(agentId, nextModel)
}

function handleInjectChaos(faultType: ChaosFaultType) {
  const target = chaosTargetAgent.value
  if (!target) return
  pStore.injectArenaChaos(target.id, faultType)
}

function handleToggleStance(stance: string) {
  selectedStance.value = selectedStance.value === stance ? '' : stance
  if (!directiveText.value.trim() && selectedStance.value) {
    directiveText.value =
      stance === '严控成本'
        ? '请压缩冗长推理，优先采用低成本高性价比方案'
        : stance === '质疑假设'
          ? '请深度质疑核心假设，列出最致命的 2 个反例与边界风险'
          : '请收敛讨论并立即输出可落地的行动清单'
  }
}

function handleInjectDirective() {
  const clean = directiveText.value.trim()
  if (!clean) return
  pStore.injectArenaDirective(clean, selectedStance.value || undefined)
  directiveText.value = ''
  selectedStance.value = ''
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

function formatDeltaNum(diff: number, unit: string, invertBetter = false): {
  text: string
  tone: 'positive' | 'negative' | 'neutral'
} {
  if (Math.abs(diff) < 0.00001) return { text: `0${unit}`, tone: 'neutral' }
  const sign = diff > 0 ? '+' : ''
  const formatted =
    unit === '$'
      ? `${diff > 0 ? '+$' : '-$'}${Math.abs(diff).toFixed(4)}`
      : `${sign}${Math.round(diff)}${unit}`
  const good = invertBetter ? diff < 0 : diff > 0
  return { text: formatted, tone: good ? 'positive' : 'negative' }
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
            <span>{{ isTeamBookmarked ? '已收藏' : '收藏' }}</span>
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

        <div class="topbar-right-pills">
          <LabButton
            size="sm"
            variant="secondary"
            class="chaos-demo-btn"
            :class="{ 'is-demo-active': pStore.chaosDemoActive }"
            data-testid="launch-chaos-demo-btn"
            @click="pStore.launchChaosDemo()"
          >
            <Flame :size="13" class="demo-flame-icon" />
            <span>30s Live Chaos Demo</span>
          </LabButton>
          <span class="mock-clarity-pill mono">Mock Engine</span>
        </div>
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

          <button
            type="button"
            class="approval-pill"
            :class="{ 'is-on': pStore.arenaCrisisPressure }"
            :aria-pressed="pStore.arenaCrisisPressure"
            data-testid="crisis-pressure-toggle"
            title="开启后将在 Wave 1 预告双线冲突危机与稀缺资源博弈"
            @click="pStore.setArenaCrisisPressure(!pStore.arenaCrisisPressure)"
          >
            <AlertTriangle :size="12" />
            <span>危机压力</span>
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
            v-if="canPauseOrResume || pStore.arenaAwaitingCrisis"
            variant="secondary"
            size="sm"
            title="保存当前波次检查点"
            @click="pStore.saveArenaCheckpoint()"
          >
            <BookmarkCheck :size="12" />
            <span>检查点</span>
          </LabButton>

          <LabButton
            v-if="pStore.arenaResourceBudget.checkpoint_saved_wave !== null"
            variant="ghost"
            size="sm"
            title="回滚至已保存的检查点波次"
            @click="pStore.rollbackArenaToCheckpoint()"
          >
            <RotateCcw :size="12" />
            <span>回滚</span>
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

      <!-- Live Telemetry + Metric Deltas + Synergy Strip -->
      <div class="telemetry-synergy-row">
        <div class="live-telemetry mono-num">
          <span class="tel-chip">
            <span class="tel-k">Tokens</span>
            <span class="tel-v">{{ pStore.arenaLiveTokens }}</span>
          </span>
          <span class="tel-chip">
            <span class="tel-k">耗时</span>
            <span class="tel-v">{{ pStore.arenaLiveLatencyMs }}ms</span>
          </span>
          <span class="tel-chip">
            <span class="tel-k">成本</span>
            <span class="tel-v">${{ pStore.arenaLiveCostUsd.toFixed(4) }}</span>
          </span>
          <span class="tel-chip">
            <span class="tel-k">质量</span>
            <span class="tel-v">{{ pStore.arenaLiveQuality }}/100</span>
          </span>

          <div v-if="recentDeltas.length > 0" class="delta-pills">
            <span
              v-for="d in recentDeltas"
              :key="d.id"
              class="delta-pill"
              :class="`delta-pill--${d.tone}`"
            >
              {{ d.delta_text }}
            </span>
          </div>
        </div>

        <div v-if="teamSynergies.length > 0" class="synergy-strip">
          <span
            v-for="syn in teamSynergies"
            :key="syn.id"
            class="synergy-badge"
            :class="`synergy-badge--${syn.kind}`"
            :title="syn.detail"
          >
            <span class="syn-dot" />
            <span>{{ syn.title }}</span>
            <span class="syn-impact mono">{{ syn.impact_tag }}</span>
          </span>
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
              <option v-for="id in newTeamMembers" :key="id" :value="id">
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
      <!-- Left Rail: Agent Team Roster with Live Model Hot-Swap -->
      <aside class="arena-rail arena-rail--left">
        <PanelHeader
          title="Agent Team"
          :meta="`${teamMembers.length} 成员 · 支持热切模型`"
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
                <span
                  v-if="member.skepticism !== undefined"
                  class="skeptic-mini mono-num"
                >
                  质疑 {{ member.skepticism }}
                </span>
              </div>

              <!-- Live Model Hot-Swap Selector -->
              <div class="hotswap-row" @click.stop>
                <Cpu :size="11" class="hotswap-icon" />
                <select
                  class="hotswap-select mono"
                  :aria-label="`为 ${member.name} 热切换模型`"
                  :value="getEffectiveModel(member)"
                  @change="handleHotSwap(member.id, $event)"
                >
                  <option
                    v-for="m in HOT_SWAP_MODELS"
                    :key="m"
                    :value="m"
                  >
                    {{ m }}
                  </option>
                  <option
                    v-if="!(HOT_SWAP_MODELS as readonly string[]).includes(getEffectiveModel(member))"
                    :value="getEffectiveModel(member)"
                  >
                    {{ getEffectiveModel(member) }}
                  </option>
                </select>
                <span
                  v-if="pStore.arenaActiveModelOverrides[member.id]"
                  class="hotswap-tag"
                >
                  热切
                </span>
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

      <!-- Center Pane: Chaos Sandbox + Steering + Approval + Live Canvas + Fork Comparison + Outcome -->
      <section class="arena-center">
        <!-- Chaos Sandbox & Live Human Steering Action Strip -->
        <div class="live-ops-strip">
          <div class="chaos-dock">
            <span class="ops-label">
              <Zap :size="12" class="chaos-icon" />
              <span>混沌注入 ({{ chaosTargetAgent?.name ?? '-' }})</span>
            </span>
            <div class="chaos-btn-group">
              <button
                type="button"
                class="chaos-btn"
                data-testid="chaos-crash-btn"
                :disabled="!chaosTargetAgent"
                @click="handleInjectChaos('crash_timeout')"
              >
                <AlertTriangle :size="11" />
                <span>崩溃/超时</span>
              </button>
              <button
                type="button"
                class="chaos-btn"
                data-testid="chaos-hallucinate-btn"
                :disabled="!chaosTargetAgent"
                @click="handleInjectChaos('hallucinate')"
              >
                <Flame :size="11" />
                <span>幻觉/矛盾</span>
              </button>
              <button
                type="button"
                class="chaos-btn"
                data-testid="chaos-ratelimit-btn"
                :disabled="!chaosTargetAgent"
                @click="handleInjectChaos('rate_limit')"
              >
                <Gauge :size="11" />
                <span>限流抖动</span>
              </button>
              <button
                type="button"
                class="chaos-btn"
                data-testid="chaos-budgetcut-btn"
                :disabled="!chaosTargetAgent"
                @click="handleInjectChaos('budget_cut')"
              >
                <Scissors :size="11" />
                <span>削减预算</span>
              </button>
            </div>
          </div>

          <form class="steering-dock" @submit.prevent="handleInjectDirective">
            <div class="stance-chips">
              <button
                v-for="st in STANCE_CHIPS"
                :key="st"
                type="button"
                class="stance-chip"
                :class="{ 'is-active': selectedStance === st }"
                @click="handleToggleStance(st)"
              >
                {{ st }}
              </button>
            </div>
            <input
              v-model="directiveText"
              type="text"
              class="directive-input"
              aria-label="运行中注入人工指令"
              placeholder="实时注入指令或立场约束..."
            />
            <LabButton
              type="submit"
              size="sm"
              variant="secondary"
              data-testid="inject-directive-btn"
              :disabled="directiveText.trim().length === 0"
            >
              <Send :size="11" />
              <span>注入指令</span>
            </LabButton>
          </form>
        </div>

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
          <div class="approval-tradeoff-note mono-num">
            <span>快速批准：0ms 延迟 / 跳过二次复核</span>
            <span>·</span>
            <span>拒绝并重议：+6 质量 / +460ms / +$0.0008</span>
          </div>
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

        <!-- Fork-and-Replay Side-by-Side Comparison Card -->
        <div
          v-if="pStore.arenaForkComparison"
          class="fork-diff-card"
        >
          <div class="fork-diff__head">
            <div class="fork-diff__title">
              <GitFork :size="13" class="fork-icon" />
              <span>分叉重演对比 · Fork @ #{{ pStore.arenaForkComparison.fork_from_seq }}</span>
              <span class="fork-label-pill">{{ pStore.arenaForkComparison.fork_label }}</span>
            </div>
            <button
              type="button"
              class="fork-close-btn"
              @click="pStore.clearForkComparison()"
            >
              <X :size="13" />
              <span>关闭对比</span>
            </button>
          </div>

          <div class="fork-table-grid mono-num">
            <div class="fork-col-head">指标</div>
            <div class="fork-col-head">原运行 (Baseline)</div>
            <div class="fork-col-head">分叉重演 (Fork)</div>
            <div class="fork-col-head">变化 Delta</div>

            <div class="fork-k">Tokens</div>
            <div>{{ pStore.arenaForkComparison.baseline_tokens }}</div>
            <div>{{ pStore.arenaForkComparison.fork_tokens }}</div>
            <div
              :class="`delta-text--${formatDeltaNum(pStore.arenaForkComparison.fork_tokens - pStore.arenaForkComparison.baseline_tokens, ' tok', true).tone}`"
            >
              {{ formatDeltaNum(pStore.arenaForkComparison.fork_tokens - pStore.arenaForkComparison.baseline_tokens, ' tok', true).text }}
            </div>

            <div class="fork-k">耗时 Latency</div>
            <div>{{ pStore.arenaForkComparison.baseline_duration_ms }}ms</div>
            <div>{{ pStore.arenaForkComparison.fork_duration_ms }}ms</div>
            <div
              :class="`delta-text--${formatDeltaNum(pStore.arenaForkComparison.fork_duration_ms - pStore.arenaForkComparison.baseline_duration_ms, 'ms', true).tone}`"
            >
              {{ formatDeltaNum(pStore.arenaForkComparison.fork_duration_ms - pStore.arenaForkComparison.baseline_duration_ms, 'ms', true).text }}
            </div>

            <div class="fork-k">估算成本</div>
            <div>${{ pStore.arenaForkComparison.baseline_cost_usd.toFixed(4) }}</div>
            <div>${{ pStore.arenaForkComparison.fork_cost_usd.toFixed(4) }}</div>
            <div
              :class="`delta-text--${formatDeltaNum(pStore.arenaForkComparison.fork_cost_usd - pStore.arenaForkComparison.baseline_cost_usd, '$', true).tone}`"
            >
              {{ formatDeltaNum(pStore.arenaForkComparison.fork_cost_usd - pStore.arenaForkComparison.baseline_cost_usd, '$', true).text }}
            </div>

            <div class="fork-k">质量评分</div>
            <div>{{ pStore.arenaForkComparison.baseline_quality }}/100</div>
            <div>{{ pStore.arenaForkComparison.fork_quality }}/100</div>
            <div
              :class="`delta-text--${formatDeltaNum(pStore.arenaForkComparison.fork_quality - pStore.arenaForkComparison.baseline_quality, ' 分', false).tone}`"
            >
              {{ formatDeltaNum(pStore.arenaForkComparison.fork_quality - pStore.arenaForkComparison.baseline_quality, ' 分', false).text }}
            </div>
          </div>

          <p class="fork-diff__summary">{{ pStore.arenaForkComparison.delta_summary }}</p>
        </div>

        <LiveSimulationCanvas />

        <!-- Dual-Front Telegraphed Crisis & Scarce Resource Decision Deck -->
        <CrisisDecisionDeck />

        <!-- Post-Run Pareto Debrief & 1-Click Fork-Replay Presets -->
        <MissionParetoDebrief />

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
                  <span class="insp-k">当前模型</span>
                  <select
                    class="insp-model-select mono"
                    :aria-label="`热切换 ${selectedAgent.name} 模型`"
                    :value="getEffectiveModel(selectedAgent)"
                    @change="handleHotSwap(selectedAgent.id, $event)"
                  >
                    <option v-for="m in HOT_SWAP_MODELS" :key="m" :value="m">
                      {{ m }}
                    </option>
                  </select>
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

            <!-- Live Chaos & Directive Audit Trail -->
            <div v-if="pStore.arenaChaosLog.length > 0" class="inspector-section">
              <div class="insp-subhead">
                <AlertTriangle :size="12" class="chaos-icon" />
                <span>混沌故障记录 ({{ pStore.arenaChaosLog.length }})</span>
              </div>
              <div class="chaos-log-list">
                <div
                  v-for="ch in [...pStore.arenaChaosLog].reverse().slice(0, 4)"
                  :key="ch.id"
                  class="chaos-log-row"
                >
                  <div class="chaos-log-row__top">
                    <span class="mono">{{ agentName(ch.agent_id) }} · {{ ch.fault_type }}</span>
                    <span
                      class="chaos-status"
                      :class="ch.recovered ? 'is-ok' : 'is-fail'"
                    >
                      {{ ch.recovered ? '已恢复' : '受损' }}
                    </span>
                  </div>
                  <p class="chaos-log-note">{{ ch.recovery_note || ch.detail }}</p>
                </div>
              </div>
            </div>

            <div v-if="pStore.arenaDirectives.length > 0" class="inspector-section">
              <div class="insp-subhead">
                <Send :size="12" />
                <span>已注入人工指令 ({{ pStore.arenaDirectives.length }})</span>
              </div>
              <div class="directive-log-list">
                <div
                  v-for="dir in [...pStore.arenaDirectives].reverse().slice(0, 3)"
                  :key="dir.id"
                  class="directive-log-row"
                >
                  <span v-if="dir.stance" class="stance-pill">{{ dir.stance }}</span>
                  <span>{{ dir.text }}</span>
                </div>
              </div>
            </div>

            <div v-if="selectedNodeState?.error" class="inspector-section insp-error-box">
              <span class="insp-label">异常信息</span>
              <p class="lab-error-text">{{ selectedNodeState.error }}</p>
            </div>

            <div
              v-if="selectedNodeState && selectedNodeState.tool_calls.length > 0"
              class="inspector-section"
            >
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
  gap: 7px;
  padding: 8px 14px;
  background-color: var(--bg-surface);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.topbar-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.team-picker-group,
.topbar-right-pills {
  display: flex;
  align-items: center;
  gap: 6px;
}

.team-select {
  width: 196px;
  height: 30px;
  padding: 0 8px;
  font-size: 12.5px;
}

.chaos-demo-btn {
  border-color: var(--status-retrying);
  color: var(--status-retrying);
}

.chaos-demo-btn.is-demo-active {
  background-color: var(--status-retrying-tint);
}

.demo-flame-icon {
  color: var(--status-retrying);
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
  height: 25px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--ink-secondary);
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
}

.mode-btn__cn {
  font-size: 10px;
  opacity: 0.78;
}

.mode-btn.is-active {
  background-color: var(--bg-surface);
  border-color: var(--accent-border);
  color: var(--accent-primary);
  box-shadow: var(--shadow-card);
}

.mock-clarity-pill {
  height: 24px;
  padding: 0 8px;
  display: inline-flex;
  align-items: center;
  border-radius: var(--radius-pill);
  background-color: var(--status-ready-tint);
  color: var(--status-ready);
  font-size: 10.5px;
  font-weight: 600;
}

.goal-input-wrap {
  flex: 1;
  min-width: 190px;
}

.arena-goal-input {
  height: 30px;
  padding: 0 10px;
  font-size: 12.5px;
}

.param-strip,
.transport-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.budget-inline {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--ink-secondary);
}

.budget-input {
  width: 62px;
  height: 28px;
  padding: 0 6px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-well);
  color: var(--ink-primary);
  font-size: 11px;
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
  padding: 0 6px;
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
  font-size: 11px;
  font-weight: 500;
}

.approval-pill.is-on {
  background-color: var(--status-waiting-tint);
  border-color: var(--status-waiting);
  color: var(--status-waiting);
}

/* Telemetry & Team Synergy Row */
.telemetry-synergy-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding-top: 5px;
  border-top: 1px solid var(--border-subtle);
}

.live-telemetry {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.tel-chip {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  font-size: 11.5px;
}

.tel-k {
  color: var(--ink-muted);
  font-family: var(--font-sans);
  font-size: 10.5px;
}

.tel-v {
  color: var(--ink-primary);
  font-weight: 600;
}

.delta-pills {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.delta-pill {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
}

.delta-pill--positive {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.delta-pill--negative {
  background-color: var(--status-failed-tint);
  color: var(--status-failed);
}

.delta-pill--neutral {
  background-color: var(--bg-well);
  color: var(--ink-secondary);
}

.synergy-strip {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.synergy-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 8px;
  border-radius: var(--radius-pill);
  font-size: 10.5px;
  font-weight: 500;
}

.synergy-badge--synergy {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.synergy-badge--resilience {
  background-color: var(--status-ready-tint);
  color: var(--status-ready);
}

.synergy-badge--conflict {
  background-color: var(--status-retrying-tint);
  color: var(--status-retrying);
}

.syn-dot {
  width: 5px;
  height: 5px;
  border-radius: var(--radius-pill);
  background-color: currentColor;
}

.syn-impact {
  font-size: 9.5px;
  opacity: 0.85;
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
  padding: 9px 10px;
  border-radius: var(--radius-card);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-card);
  display: flex;
  flex-direction: column;
  gap: 6px;
  cursor: pointer;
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
  gap: 5px;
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
  font-size: 10px;
  color: var(--ink-muted);
  white-space: nowrap;
}

.status-tag {
  font-size: 10px;
  font-weight: 600;
  padding: 2px 6px;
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
}

.role-pill {
  font-size: 10px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--role-soft);
  color: var(--role-color);
}

.skeptic-mini {
  font-size: 10px;
  color: var(--ink-muted);
}

.hotswap-row {
  display: flex;
  align-items: center;
  gap: 5px;
}

.hotswap-icon {
  color: var(--ink-muted);
  flex-shrink: 0;
}

.hotswap-select {
  flex: 1;
  min-width: 0;
  height: 24px;
  padding: 0 6px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-well);
  color: var(--ink-primary);
  font-size: 10.5px;
}

.hotswap-tag {
  font-size: 9.5px;
  font-weight: 600;
  padding: 1px 5px;
  border-radius: var(--radius-pill);
  background-color: var(--accent-tint);
  color: var(--accent-primary);
}

.member-card__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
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
  overflow-y: auto;
  overflow-x: hidden;
  background-color: var(--bg-canvas);
}

.approval-tradeoff-note {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 11px;
  color: var(--ink-secondary);
  padding: 4px 8px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
}

/* Chaos Dock & Human Steering Strip */
.live-ops-strip {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 7px 12px;
  background-color: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
}

.chaos-dock {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.ops-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-secondary);
  white-space: nowrap;
}

.chaos-icon {
  color: var(--status-retrying);
}

.chaos-btn-group {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.chaos-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border-radius: var(--radius-control);
  border: 1px solid var(--danger-border);
  background-color: var(--danger-bg);
  color: var(--danger-ink);
  font-size: 11px;
  font-weight: 500;
}

.chaos-btn:hover:not(:disabled) {
  border-color: var(--status-failed);
}

.chaos-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.steering-dock {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.stance-chips {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.stance-chip {
  height: 24px;
  padding: 0 7px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  color: var(--ink-secondary);
  font-size: 10.5px;
  font-weight: 500;
}

.stance-chip.is-active {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--accent-primary);
}

.directive-input {
  flex: 1;
  min-width: 140px;
  height: 28px;
  padding: 0 9px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  color: var(--ink-primary);
  font-size: 11.5px;
}

.directive-input:focus {
  outline: none;
  border-color: var(--accent-primary);
}

/* Fork Comparison Card */
.fork-diff-card {
  flex-shrink: 0;
  padding: 9px 12px;
  background-color: var(--bg-surface);
  border-bottom: 1px solid var(--accent-border);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.fork-diff__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.fork-diff__title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-primary);
}

.fork-icon {
  color: var(--accent-primary);
}

.fork-label-pill {
  font-size: 10.5px;
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--accent-tint);
  color: var(--accent-primary);
}

.fork-close-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 7px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
  font-size: 11px;
}

.fork-table-grid {
  display: grid;
  grid-template-columns: 96px repeat(3, minmax(0, 1fr));
  gap: 4px 8px;
  font-size: 11px;
  padding: 6px 8px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
}

.fork-col-head {
  font-size: 10px;
  font-weight: 600;
  color: var(--ink-muted);
  font-family: var(--font-sans);
}

.fork-k {
  color: var(--ink-secondary);
  font-family: var(--font-sans);
}

.delta-text--positive {
  color: var(--status-completed);
  font-weight: 600;
}

.delta-text--negative {
  color: var(--status-failed);
  font-weight: 600;
}

.delta-text--neutral {
  color: var(--ink-muted);
}

.fork-diff__summary {
  font-size: 11.5px;
  color: var(--ink-secondary);
  line-height: 1.4;
}

/* Pending Approval */
.arena-approval-banner {
  flex-shrink: 0;
  padding: 9px 14px;
  background-color: var(--status-waiting-tint);
  border-bottom: 1px solid var(--status-waiting);
  display: flex;
  flex-direction: column;
  gap: 6px;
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
  line-height: 1.4;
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
  padding: 8px 14px;
  background-color: var(--bg-surface);
  border-top: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 104px;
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
  font-size: 10px;
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.outcome-strip__body {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.45;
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
  padding: 11px 13px;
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
  font-size: 13px;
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
  padding: 6px 7px;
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
}

.insp-model-select {
  width: 100%;
  height: 20px;
  border: none;
  background: transparent;
  color: var(--accent-primary);
  font-size: 10.5px;
  font-weight: 600;
  padding: 0;
}

.insp-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-muted);
}

.insp-text {
  font-size: 12px;
  color: var(--ink-primary);
  line-height: 1.45;
}

.relation-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.rel-chip {
  font-size: 10.5px;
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

.chaos-log-list,
.directive-log-list,
.tool-call-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.chaos-log-row {
  padding: 6px 8px;
  border-radius: var(--radius-control);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.chaos-log-row__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10.5px;
  color: var(--ink-primary);
}

.chaos-status {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
}

.chaos-status.is-ok {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.chaos-status.is-fail {
  background-color: var(--status-failed-tint);
  color: var(--status-failed);
}

.chaos-log-note {
  font-size: 11px;
  color: var(--ink-secondary);
  line-height: 1.4;
}

.directive-log-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--ink-secondary);
  padding: 5px 8px;
  border-radius: var(--radius-control);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
}

.stance-pill {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background-color: var(--accent-tint);
  color: var(--accent-primary);
  flex-shrink: 0;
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
  font-size: 11.5px;
  color: var(--ink-secondary);
  line-height: 1.5;
  white-space: pre-wrap;
  max-height: 120px;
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
    grid-template-columns: 232px minmax(0, 1fr) 304px;
  }

  .team-select {
    width: 164px;
  }
}
</style>
