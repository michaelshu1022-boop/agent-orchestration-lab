<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import {
  Sparkles,
  Check,
  ChevronLeft,
  ChevronRight,
  Star,
  Copy,
  Trash2,
  Pencil,
  Play,
  Plus,
  X,
  Brain,
  Wrench,
  Database,
  Sliders,
  UserCircle2,
  Info,
  Zap,
  ShieldCheck,
  AlertTriangle,
  FlaskConical,
} from 'lucide-vue-next'
import {
  useLabStore,
  usePlaygroundStore,
  type AgentRoleArchetype,
  type AgentSkillId,
  type CustomAgentProfile,
} from '@/contracts'
import LabButton from '@/components/ui/LabButton.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import WorkshopTradeoffPreview from './WorkshopTradeoffPreview.vue'

const pStore = usePlaygroundStore()
const labStore = useLabStore()

type WorkshopTab = 'builder' | 'mine' | 'official' | 'favorites' | 'recent'
const activeTab = ref<WorkshopTab>('builder')
const currentStep = ref<1 | 2 | 3 | 4 | 5>(1)
const editingAgentId = ref<string | null>(null)
const customToolInput = ref('')
const saveNotice = ref<string | null>(null)
const sandboxInjectChaos = ref(false)

const ROLE_OPTIONS: Array<{
  role: AgentRoleArchetype
  title: string
  cn: string
  colorToken: string
  cssColor: string
  cssSoft: string
  defaultPersonality: string
}> = [
  {
    role: 'researcher',
    title: 'Researcher',
    cn: '信息搜集与分析',
    colorToken: '--agent-researcher',
    cssColor: 'var(--agent-researcher)',
    cssSoft: 'var(--agent-researcher-soft)',
    defaultPersonality: '求真严谨、重视一手证据与结构化摘要',
  },
  {
    role: 'strategist',
    title: 'Strategist',
    cn: '策略制定',
    colorToken: '--agent-strategist',
    cssColor: 'var(--agent-strategist)',
    cssSoft: 'var(--agent-strategist-soft)',
    defaultPersonality: '全局视角、善于拆解权衡与制定行动路线',
  },
  {
    role: 'executor',
    title: 'Executor',
    cn: '任务执行',
    colorToken: '--agent-executor',
    cssColor: 'var(--agent-executor)',
    cssSoft: 'var(--agent-executor-soft)',
    defaultPersonality: '结果导向、高效率落地工程与工具调用',
  },
  {
    role: 'critic',
    title: 'Critic',
    cn: '质量检查',
    colorToken: '--agent-critic',
    cssColor: 'var(--agent-critic)',
    cssSoft: 'var(--agent-critic-soft)',
    defaultPersonality: '敏锐审慎、专注边界漏洞与假设反驳',
  },
  {
    role: 'judge',
    title: 'Judge',
    cn: '结果评估',
    colorToken: '--agent-judge',
    cssColor: 'var(--agent-judge)',
    cssSoft: 'var(--agent-judge-soft)',
    defaultPersonality: '客观中立、依据明确评分维度做出裁决',
  },
  {
    role: 'coordinator',
    title: 'Coordinator',
    cn: '团队协调',
    colorToken: '--agent-coordinator',
    cssColor: 'var(--agent-coordinator)',
    cssSoft: 'var(--agent-coordinator-soft)',
    defaultPersonality: '条理清晰、统筹依赖交接与资源预算',
  },
]

const GLYPH_OPTIONS = [
  { id: 'compass', label: '罗盘' },
  { id: 'diamond', label: '棱镜' },
  { id: 'zap', label: '脉冲' },
  { id: 'shield', label: '护盾' },
  { id: 'scale', label: '天平' },
  { id: 'orbit', label: '轨道' },
] as const

const PROVIDER_MODELS: Record<
  CustomAgentProfile['provider'],
  Array<{ id: string; label: string }>
> = {
  mock: [
    { id: 'mock-fast', label: 'mock-fast (快速低成本)' },
    { id: 'mock-balanced', label: 'mock-balanced (均衡默认)' },
    { id: 'mock-strong', label: 'mock-strong (强推理深度)' },
  ],
  openrouter: [
    { id: 'openrouter/free-llama-3.3', label: 'OpenRouter Free Llama 3.3' },
    { id: 'openrouter/qwen-2.5-72b', label: 'OpenRouter Qwen 2.5 72B' },
  ],
  groq: [
    { id: 'groq/llama-3.3-70b', label: 'Groq Llama 3.3 70B' },
    { id: 'groq/mixtral-8x7b', label: 'Groq Mixtral 8x7B' },
  ],
  gemini: [
    { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
    { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
  ],
}

const SKILL_OPTIONS: Array<{
  id: AgentSkillId
  title: string
  desc: string
}> = [
  {
    id: 'web_search',
    title: 'Web Search',
    desc: '检索外部资料、行业数据与竞品动态。',
  },
  {
    id: 'browser',
    title: 'Browser',
    desc: '模拟访问网页、提取结构化文档与页面快照。',
  },
  {
    id: 'code_execution',
    title: 'Code Execution',
    desc: '编写并验证代码片段、单元测试与数据处理脚本。',
  },
  {
    id: 'file_analysis',
    title: 'File Analysis',
    desc: '解析财报、规格文档、日志与 JSON 结构数据。',
  },
  {
    id: 'custom_tools',
    title: 'Custom Tools',
    desc: '挂载自定义工具名称并在仿真轨迹中触发调用。',
  },
]

const CONTEXT_OPTIONS = [16, 32, 64, 128] as const

const WIZARD_STEPS: Array<{
  step: 1 | 2 | 3 | 4 | 5
  key: string
  label: string
}> = [
  { step: 1, key: 'Identity', label: '身份角色' },
  { step: 2, key: 'Intelligence', label: '模型推理' },
  { step: 3, key: 'Skills', label: '工具技能' },
  { step: 4, key: 'Memory', label: '记忆配置' },
  { step: 5, key: 'Behavior', label: '行为规范' },
]

function makeDefaultDraft(): Omit<
  CustomAgentProfile,
  'id' | 'created_at' | 'is_official'
> {
  return {
    name: 'Nova Analyst',
    handle: '@nova_analyst',
    role: 'strategist',
    avatar_glyph: 'diamond',
    color_token: '--agent-strategist',
    description: '专注复杂业务拆解与多方案权衡的策略分析 Agent。',
    personality: '理性克制、善用量化依据与反事实推演',
    skepticism: 64,
    provider: 'mock',
    model_id: 'mock-balanced',
    temperature: 0.4,
    reasoning_effort: 'medium',
    skills: ['web_search', 'file_analysis'],
    custom_tools: ['kpi_estimator'],
    memory_enabled: true,
    short_term_memory: true,
    long_term_memory: true,
    context_window_k: 64,
    system_instructions:
      '你是一名多智能体团队的核心策略成员。先明确约束与评估标准，再给出可执行方案与风险备选。',
    collaboration_rules:
      '接收 Researcher 的事实输入后输出结构化策略；收到 Critic 的质疑时逐条回应并修订。',
    response_style: 'analytical',
    failure_handling: 'retry',
  }
}

const draft = reactive(makeDefaultDraft())

const roleMetaMap = computed(() => {
  const map = new Map<AgentRoleArchetype, (typeof ROLE_OPTIONS)[number]>()
  for (const r of ROLE_OPTIONS) map.set(r.role, r)
  return map
})

const draftRoleMeta = computed(
  () => roleMetaMap.value.get(draft.role) ?? ROLE_OPTIONS[1]!
)

function selectRoleArchetype(role: AgentRoleArchetype) {
  const meta = roleMetaMap.value.get(role)
  draft.role = role
  if (meta) {
    draft.color_token = meta.colorToken
    if (!draft.personality.trim()) {
      draft.personality = meta.defaultPersonality
    }
    const defaultSkep: Record<AgentRoleArchetype, number> = {
      researcher: 55,
      strategist: 62,
      executor: 32,
      critic: 88,
      judge: 78,
      coordinator: 48,
    }
    draft.skepticism = defaultSkep[role]
  }
}

function handleProviderChange(provider: CustomAgentProfile['provider']) {
  draft.provider = provider
  const firstModel = PROVIDER_MODELS[provider]?.[0]?.id
  if (firstModel) {
    draft.model_id = firstModel
  }
}

function toggleSkill(skill: AgentSkillId) {
  if (draft.skills.includes(skill)) {
    draft.skills = draft.skills.filter((s) => s !== skill)
  } else {
    draft.skills = [...draft.skills, skill]
  }
}

function addCustomTool() {
  const clean = customToolInput.value.trim()
  if (!clean) return
  if (!draft.custom_tools.includes(clean)) {
    draft.custom_tools = [...draft.custom_tools, clean]
  }
  if (!draft.skills.includes('custom_tools')) {
    draft.skills = [...draft.skills, 'custom_tools']
  }
  customToolInput.value = ''
}

function removeCustomTool(name: string) {
  draft.custom_tools = draft.custom_tools.filter((t) => t !== name)
}

function normalizeHandle(raw: string, fallbackName: string): string {
  const cleaned = raw.trim().replace(/^@+/, '').replace(/\s+/g, '_').toLowerCase()
  if (cleaned) return `@${cleaned}`
  const fromName = fallbackName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return `@${fromName || 'custom_agent'}`
}

function resetDraft() {
  editingAgentId.value = null
  Object.assign(draft, makeDefaultDraft())
  currentStep.value = 1
}

function buildDraftPayload(): Omit<
  CustomAgentProfile,
  'id' | 'created_at' | 'is_official'
> {
  const cleanName = draft.name.trim() || 'Custom Agent'
  return {
    name: cleanName,
    handle: normalizeHandle(draft.handle, cleanName),
    role: draft.role,
    avatar_glyph: draft.avatar_glyph,
    color_token: draftRoleMeta.value.colorToken,
    description: draft.description.trim() || `${cleanName} 协作角色`,
    personality: draft.personality.trim() || draftRoleMeta.value.defaultPersonality,
    skepticism: Number(draft.skepticism ?? 50),
    provider: draft.provider,
    model_id: draft.model_id,
    temperature: Number(draft.temperature),
    reasoning_effort: draft.reasoning_effort,
    skills: [...draft.skills],
    custom_tools: [...draft.custom_tools],
    memory_enabled: draft.memory_enabled,
    short_term_memory: draft.short_term_memory,
    long_term_memory: draft.long_term_memory,
    context_window_k: draft.context_window_k,
    system_instructions: draft.system_instructions.trim(),
    collaboration_rules: draft.collaboration_rules.trim(),
    response_style: draft.response_style,
    failure_handling: draft.failure_handling,
  }
}

function saveDraft(): CustomAgentProfile | null {
  const cleanName = draft.name.trim()
  if (!cleanName) return null

  const payload = buildDraftPayload()

  let saved: CustomAgentProfile | null = null
  if (editingAgentId.value) {
    pStore.updateAgentProfile(editingAgentId.value, payload)
    saved =
      pStore.agents.find((a) => a.id === editingAgentId.value) ?? null
    saveNotice.value = `已更新 Agent「${cleanName}」配置`
  } else {
    saved = pStore.createAgent(payload)
    editingAgentId.value = saved.id
    saveNotice.value = `已创建并保存自定义 Agent「${cleanName}」`
  }

  window.setTimeout(() => {
    saveNotice.value = null
  }, 2600)

  return saved
}

async function handleRunSandbox() {
  await pStore.runWorkshopSandboxTest(buildDraftPayload(), sandboxInjectChaos.value)
}

// Live Trait Impact Coupling Calculations
const projectedDebateTone = computed(() => {
  const sk = draft.skepticism ?? 50
  if (sk >= 75) return '强质疑反驳 · 自动拦截幻觉与弱假设'
  if (sk >= 50) return '审慎平衡 · 结构化验证关键论点'
  return '协作推进 · 优先快速达成共识落地'
})

const projectedCostLatency = computed(() => {
  const m = draft.model_id
  const toolExtra = draft.skills.length >= 4 ? ' + 多工具开销' : ''
  if (m.includes('strong') || m.includes('pro') || m.includes('72b')) {
    return `高深度 / 较高成本${toolExtra}`
  }
  if (m.includes('fast') || m.includes('flash')) {
    return `极速响应 / 低成本${toolExtra}`
  }
  return `均衡耗时 / 中等成本${toolExtra}`
})

const projectedResilience = computed(() => {
  if (draft.failure_handling === 'retry') return '高自愈 (崩溃自动退避重试)'
  if (draft.failure_handling === 'fallback') return '稳健降级 (故障切换备用模型)'
  return '安全升级 (失败立即上报 Leader)'
})

const previewSynergies = computed(() => {
  const activeTeam =
    pStore.teams.find((t) => t.id === pStore.activeTeamId) ?? pStore.teams[0]
  const baseIds = activeTeam ? [...activeTeam.member_ids] : []
  if (editingAgentId.value && !baseIds.includes(editingAgentId.value)) {
    baseIds.push(editingAgentId.value)
  }
  const baseBadges = pStore.computeTeamSynergies(baseIds)
  const sk = draft.skepticism ?? 50
  const extra: Array<{ id: string; kind: 'synergy' | 'conflict' | 'resilience'; title: string }> = []
  if (sk >= 72) {
    extra.push({
      id: 'draft-skep',
      kind: 'resilience',
      title: `强质疑防线 (Skepticism ${sk})`,
    })
  }
  if (draft.temperature >= 0.7 && sk >= 70) {
    extra.push({
      id: 'draft-tension',
      kind: 'conflict',
      title: '高创意 × 高质疑张力 (+辩论深度)',
    })
  }
  return [...extra, ...baseBadges.slice(0, 2)]
})

function handleSaveAndUseInArena() {
  const saved = saveDraft()
  if (!saved) return
  useAgentInArena(saved)
}

function useAgentInArena(agent: CustomAgentProfile) {
  const activeTeam =
    pStore.teams.find((t) => t.id === pStore.activeTeamId) ?? pStore.teams[0]
  if (activeTeam && !activeTeam.member_ids.includes(agent.id)) {
    pStore.updateTeam(activeTeam.id, {
      member_ids: [...activeTeam.member_ids, agent.id],
    })
  }
  pStore.selectArenaAgent(agent.id)
  labStore.setActiveModule('arena')
}

function editAgentInWizard(agent: CustomAgentProfile) {
  // Official presets clone into a new custom draft; custom agents edit in place
  editingAgentId.value = agent.is_official ? null : agent.id
  Object.assign(draft, {
    name: agent.is_official ? `${agent.name} Custom` : agent.name,
    handle: agent.is_official ? `${agent.handle}_v2` : agent.handle,
    role: agent.role,
    avatar_glyph: agent.avatar_glyph,
    color_token: agent.color_token,
    description: agent.description,
    personality: agent.personality,
    skepticism: agent.skepticism ?? 55,
    provider: agent.provider,
    model_id: agent.model_id,
    temperature: agent.temperature,
    reasoning_effort: agent.reasoning_effort,
    skills: [...agent.skills],
    custom_tools: [...agent.custom_tools],
    memory_enabled: agent.memory_enabled,
    short_term_memory: agent.short_term_memory,
    long_term_memory: agent.long_term_memory,
    context_window_k: agent.context_window_k,
    system_instructions: agent.system_instructions,
    collaboration_rules: agent.collaboration_rules,
    response_style: agent.response_style,
    failure_handling: agent.failure_handling,
  })
  currentStep.value = 1
  activeTab.value = 'builder'
}

function duplicateAgent(agent: CustomAgentProfile) {
  pStore.createAgent({
    name: `${agent.name} Copy`,
    handle: `${agent.handle}_copy`,
    role: agent.role,
    avatar_glyph: agent.avatar_glyph,
    color_token: agent.color_token,
    description: agent.description,
    personality: agent.personality,
    skepticism: agent.skepticism ?? 55,
    provider: agent.provider,
    model_id: agent.model_id,
    temperature: agent.temperature,
    reasoning_effort: agent.reasoning_effort,
    skills: [...agent.skills],
    custom_tools: [...agent.custom_tools],
    memory_enabled: agent.memory_enabled,
    short_term_memory: agent.short_term_memory,
    long_term_memory: agent.long_term_memory,
    context_window_k: agent.context_window_k,
    system_instructions: agent.system_instructions,
    collaboration_rules: agent.collaboration_rules,
    response_style: agent.response_style,
    failure_handling: agent.failure_handling,
  })
}

const myAgents = computed(() => pStore.agents.filter((a) => !a.is_official))
const officialAgents = computed(() => pStore.agents.filter((a) => a.is_official))
const favoriteAgents = computed(() =>
  pStore.agents.filter((a) => pStore.collections.agent_ids.includes(a.id))
)
const recentAgents = computed(() =>
  [...pStore.agents]
    .filter((a) => Boolean(a.last_used_at))
    .sort((a, b) => (b.last_used_at ?? 0) - (a.last_used_at ?? 0))
)

const displayedCollection = computed<CustomAgentProfile[]>(() => {
  if (activeTab.value === 'mine') return myAgents.value
  if (activeTab.value === 'official') return officialAgents.value
  if (activeTab.value === 'favorites') return favoriteAgents.value
  if (activeTab.value === 'recent') {
    return recentAgents.value.length > 0 ? recentAgents.value : pStore.agents.slice(0, 6)
  }
  return []
})

function isFav(agentId: string): boolean {
  return pStore.collections.agent_ids.includes(agentId)
}

function roleColor(role: AgentRoleArchetype): string {
  return roleMetaMap.value.get(role)?.cssColor ?? 'var(--accent-primary)'
}

function roleSoft(role: AgentRoleArchetype): string {
  return roleMetaMap.value.get(role)?.cssSoft ?? 'var(--accent-tint)'
}
</script>

<template>
  <section class="workshop-view">
    <!-- Top Collection Tabs Header -->
    <header class="workshop-header">
      <div class="workshop-tabs" role="tablist" aria-label="Agent 工坊分类">
        <button
          type="button"
          role="tab"
          class="ws-tab"
          :class="{ 'is-active': activeTab === 'builder' }"
          :aria-selected="activeTab === 'builder'"
          @click="activeTab = 'builder'"
        >
          <Sparkles :size="13" />
          <span>角色创建工坊</span>
        </button>
        <button
          type="button"
          role="tab"
          class="ws-tab"
          :class="{ 'is-active': activeTab === 'mine' }"
          :aria-selected="activeTab === 'mine'"
          @click="activeTab = 'mine'"
        >
          <span>我的 Agent ({{ myAgents.length }})</span>
        </button>
        <button
          type="button"
          role="tab"
          class="ws-tab"
          :class="{ 'is-active': activeTab === 'official' }"
          :aria-selected="activeTab === 'official'"
          @click="activeTab = 'official'"
        >
          <span>官方预设 ({{ officialAgents.length }})</span>
        </button>
        <button
          type="button"
          role="tab"
          class="ws-tab"
          :class="{ 'is-active': activeTab === 'favorites' }"
          :aria-selected="activeTab === 'favorites'"
          @click="activeTab = 'favorites'"
        >
          <span>收藏的 Agent ({{ favoriteAgents.length }})</span>
        </button>
        <button
          type="button"
          role="tab"
          class="ws-tab"
          :class="{ 'is-active': activeTab === 'recent' }"
          :aria-selected="activeTab === 'recent'"
          @click="activeTab = 'recent'"
        >
          <span>最近使用</span>
        </button>
      </div>

      <LabButton
        size="sm"
        variant="primary"
        @click="
          () => {
            resetDraft()
            activeTab = 'builder'
          }
        "
      >
        <Plus :size="13" />
        <span>新建 Agent</span>
      </LabButton>
    </header>

    <!-- Mode 1: 5-Step Character Creation Wizard + Live Preview Card -->
    <div v-if="activeTab === 'builder'" class="builder-grid">
      <!-- Left: 5-Step Wizard -->
      <div class="builder-left">
        <!-- Horizontal Clickable 5-Step Stepper -->
        <nav class="wizard-stepper" aria-label="角色创建步骤">
          <button
            v-for="s in WIZARD_STEPS"
            :key="s.step"
            type="button"
            class="step-btn"
            :class="{
              'is-active': currentStep === s.step,
              'is-done': currentStep > s.step,
            }"
            @click="currentStep = s.step"
          >
            <span class="step-num mono-num">{{ s.step }}</span>
            <span class="step-texts">
              <span class="step-en">{{ s.key }}</span>
              <span class="step-cn">{{ s.label }}</span>
            </span>
          </button>
        </nav>

        <div v-if="saveNotice" class="save-notice-bar" role="status">
          <Check :size="14" />
          <span>{{ saveNotice }}</span>
        </div>

        <div class="wizard-body pane-scroll">
          <!-- Step 1: Identity -->
          <div v-if="currentStep === 1" class="step-pane">
            <div class="step-heading">
              <UserCircle2 :size="16" class="step-heading__icon" />
              <div>
                <h2>Step 1 — Identity (身份与角色设定)</h2>
                <p>定义 Agent 的名称、视觉身份色、几何徽章与性格特质。</p>
              </div>
            </div>

            <div class="two-col">
              <div class="lab-field">
                <label class="lab-label" for="ws-name">Agent 名称</label>
                <input
                  id="ws-name"
                  v-model="draft.name"
                  type="text"
                  class="lab-input"
                  placeholder="例如：Nova Analyst"
                />
              </div>
              <div class="lab-field">
                <label class="lab-label" for="ws-handle">Handle 标识</label>
                <input
                  id="ws-handle"
                  v-model="draft.handle"
                  type="text"
                  class="lab-input mono"
                  placeholder="@nova_analyst"
                />
              </div>
            </div>

            <div class="lab-field">
              <span class="lab-label">角色原型 (Role Archetype)</span>
              <div class="role-card-grid">
                <button
                  v-for="r in ROLE_OPTIONS"
                  :key="r.role"
                  type="button"
                  class="role-select-card"
                  :class="{ 'is-selected': draft.role === r.role }"
                  :style="{
                    '--r-color': r.cssColor,
                    '--r-soft': r.cssSoft,
                  }"
                  @click="selectRoleArchetype(r.role)"
                >
                  <span class="role-swatch" />
                  <span class="role-select-card__body">
                    <span class="role-select-card__en">{{ r.title }}</span>
                    <span class="role-select-card__cn">{{ r.cn }}</span>
                  </span>
                </button>
              </div>
            </div>

            <div class="lab-field">
              <span class="lab-label">几何头像徽章 (Avatar Glyph)</span>
              <div class="glyph-row">
                <button
                  v-for="g in GLYPH_OPTIONS"
                  :key="g.id"
                  type="button"
                  class="glyph-btn"
                  :class="{ 'is-selected': draft.avatar_glyph === g.id }"
                  @click="draft.avatar_glyph = g.id"
                >
                  <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
                    <circle v-if="g.id === 'compass'" cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.5" />
                    <polygon v-else-if="g.id === 'diamond'" points="8,2 14,8 8,14 2,8" stroke="currentColor" stroke-width="1.5" />
                    <polygon v-else-if="g.id === 'zap'" points="9,2 4,9 8,9 7,14 12,7 8,7" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" />
                    <path v-else-if="g.id === 'shield'" d="M8 2.2L13 4.8V8.4C13 11.4 10.8 13.3 8 14C5.2 13.3 3 11.4 3 8.4V4.8L8 2.2Z" stroke="currentColor" stroke-width="1.4" />
                    <path v-else-if="g.id === 'scale'" d="M3 13H13M8 3V13M4 6H12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
                    <g v-else>
                      <circle cx="8" cy="4" r="2" fill="currentColor" />
                      <circle cx="4" cy="11.5" r="2" fill="currentColor" />
                      <circle cx="12" cy="11.5" r="2" fill="currentColor" />
                      <path d="M8 6L4.8 9.8M8 6L11.2 9.8" stroke="currentColor" stroke-width="1.3" />
                    </g>
                  </svg>
                  <span>{{ g.label }}</span>
                </button>
              </div>
            </div>

            <div class="lab-field">
              <label class="lab-label" for="ws-desc">角色简介</label>
              <textarea
                id="ws-desc"
                v-model="draft.description"
                class="lab-textarea"
                rows="2"
              />
            </div>

            <div class="lab-field">
              <label class="lab-label" for="ws-personality">性格与工作风格</label>
              <input
                id="ws-personality"
                v-model="draft.personality"
                type="text"
                class="lab-input"
              />
            </div>

            <div class="lab-field">
              <div class="label-between">
                <label class="lab-label" for="ws-skepticism">质疑度 (Skepticism · 影响辩论语气与幻觉拦截)</label>
                <span class="mono-num temp-readout">{{ draft.skepticism ?? 50 }} / 100</span>
              </div>
              <input
                id="ws-skepticism"
                v-model.number="draft.skepticism"
                type="range"
                min="0"
                max="100"
                step="2"
                class="studio-range"
              />
              <div class="range-hints">
                <span>0 协作温和</span>
                <span>50 平衡核验</span>
                <span>100 严苛反驳</span>
              </div>
            </div>
          </div>

          <!-- Step 2: Intelligence -->
          <div v-else-if="currentStep === 2" class="step-pane">
            <div class="step-heading">
              <Brain :size="16" class="step-heading__icon" />
              <div>
                <h2>Step 2 — Intelligence (模型与推理能力)</h2>
                <p>选择底层推理提供方、模型档位、采样温度与思考深度。</p>
              </div>
            </div>

            <div class="lab-field">
              <span class="lab-label">模型提供方 (Provider)</span>
              <div class="seg-4">
                <button
                  v-for="prov in (['mock', 'openrouter', 'groq', 'gemini'] as const)"
                  :key="prov"
                  type="button"
                  class="seg-btn mono"
                  :class="{ 'is-selected': draft.provider === prov }"
                  @click="handleProviderChange(prov)"
                >
                  {{ prov }}
                </button>
              </div>
            </div>

            <div class="lab-field">
              <label class="lab-label" for="ws-model">目标模型</label>
              <select id="ws-model" v-model="draft.model_id" class="lab-select mono">
                <option
                  v-for="m in PROVIDER_MODELS[draft.provider]"
                  :key="m.id"
                  :value="m.id"
                >
                  {{ m.label }}
                </option>
              </select>
            </div>

            <div class="lab-field">
              <div class="label-between">
                <label class="lab-label" for="ws-temp">Temperature (创造度)</label>
                <span class="mono-num temp-readout">{{ draft.temperature.toFixed(2) }}</span>
              </div>
              <input
                id="ws-temp"
                v-model.number="draft.temperature"
                type="range"
                min="0"
                max="1"
                step="0.05"
                class="studio-range"
              />
              <div class="range-hints">
                <span>0.0 严谨确定</span>
                <span>0.5 平衡</span>
                <span>1.0 发散创意</span>
              </div>
            </div>

            <div class="lab-field">
              <span class="lab-label">Reasoning Effort (推理深度)</span>
              <div class="seg-3">
                <button
                  v-for="effort in (['low', 'medium', 'high'] as const)"
                  :key="effort"
                  type="button"
                  class="seg-btn"
                  :class="{ 'is-selected': draft.reasoning_effort === effort }"
                  @click="draft.reasoning_effort = effort"
                >
                  {{
                    effort === 'low'
                      ? 'Low · 快速响应'
                      : effort === 'medium'
                        ? 'Medium · 标准推理'
                        : 'High · 深度思考'
                  }}
                </button>
              </div>
            </div>
          </div>

          <!-- Step 3: Skills -->
          <div v-else-if="currentStep === 3" class="step-pane">
            <div class="step-heading">
              <Wrench :size="16" class="step-heading__icon" />
              <div>
                <h2>Step 3 — Skills (工具与能力挂载)</h2>
                <p>为角色开启工具技能并声明自定义工具标识。</p>
              </div>
            </div>

            <div class="info-callout">
              <Info :size="14" class="info-callout__icon" />
              <span>
                外部工具（Web Search / Browser / Code Execution）当前在浏览器 Mock Engine 中以仿真轨迹运行，接入后端工具 Runtime 后执行真实调用。
              </span>
            </div>

            <div class="skill-list">
              <button
                v-for="sk in SKILL_OPTIONS"
                :key="sk.id"
                type="button"
                class="skill-row"
                :class="{ 'is-selected': draft.skills.includes(sk.id) }"
                @click="toggleSkill(sk.id)"
              >
                <span class="skill-check">
                  <Check v-if="draft.skills.includes(sk.id)" :size="12" />
                </span>
                <span class="skill-row__body">
                  <span class="skill-row__title">{{ sk.title }}</span>
                  <span class="skill-row__desc">{{ sk.desc }}</span>
                </span>
              </button>
            </div>

            <div class="lab-field">
              <label class="lab-label" for="ws-custom-tool">自定义工具名称 (Custom Tools)</label>
              <div class="inline-add">
                <input
                  id="ws-custom-tool"
                  v-model="customToolInput"
                  type="text"
                  class="lab-input mono"
                  placeholder="例如：sql_query_runner"
                  @keydown.enter.prevent="addCustomTool"
                />
                <LabButton size="sm" variant="secondary" @click="addCustomTool">
                  <Plus :size="13" />
                  <span>添加工具</span>
                </LabButton>
              </div>
              <div v-if="draft.custom_tools.length > 0" class="tag-chips">
                <span
                  v-for="tool in draft.custom_tools"
                  :key="tool"
                  class="tool-tag mono"
                >
                  <span>{{ tool }}</span>
                  <button
                    type="button"
                    class="tag-remove"
                    :aria-label="`移除工具 ${tool}`"
                    @click="removeCustomTool(tool)"
                  >
                    <X :size="11" />
                  </button>
                </span>
              </div>
            </div>
          </div>

          <!-- Step 4: Memory -->
          <div v-else-if="currentStep === 4" class="step-pane">
            <div class="step-heading">
              <Database :size="16" class="step-heading__icon" />
              <div>
                <h2>Step 4 — Memory (记忆与上下文窗口)</h2>
                <p>配置短期工作记忆、跨轮长期记忆与上下文容量上限。</p>
              </div>
            </div>

            <div class="toggle-list">
              <button
                type="button"
                class="toggle-card"
                :class="{ 'is-on': draft.memory_enabled }"
                @click="draft.memory_enabled = !draft.memory_enabled"
              >
                <div>
                  <div class="toggle-card__title">启用记忆系统 (Memory Enabled)</div>
                  <div class="toggle-card__desc">允许 Agent 读写对话上下文与协作反思结论。</div>
                </div>
                <span class="switch-pill">{{ draft.memory_enabled ? '开启' : '关闭' }}</span>
              </button>

              <button
                type="button"
                class="toggle-card"
                :class="{ 'is-on': draft.short_term_memory }"
                :disabled="!draft.memory_enabled"
                @click="draft.short_term_memory = !draft.short_term_memory"
              >
                <div>
                  <div class="toggle-card__title">短期记忆 (Short-term Working Memory)</div>
                  <div class="toggle-card__desc">保留本轮任务交接、工具返回与实时通信消息。</div>
                </div>
                <span class="switch-pill">{{ draft.short_term_memory ? '开启' : '关闭' }}</span>
              </button>

              <button
                type="button"
                class="toggle-card"
                :class="{ 'is-on': draft.long_term_memory }"
                :disabled="!draft.memory_enabled"
                @click="draft.long_term_memory = !draft.long_term_memory"
              >
                <div>
                  <div class="toggle-card__title">长期记忆 (Long-term Episodic Memory)</div>
                  <div class="toggle-card__desc">沉淀历史失败教训与人工指导并在后续实验复用。</div>
                </div>
                <span class="switch-pill">{{ draft.long_term_memory ? '开启' : '关闭' }}</span>
              </button>
            </div>

            <div class="lab-field">
              <span class="lab-label">上下文窗口上限 (Context Window)</span>
              <div class="seg-4">
                <button
                  v-for="ctx in CONTEXT_OPTIONS"
                  :key="ctx"
                  type="button"
                  class="seg-btn mono-num"
                  :class="{ 'is-selected': draft.context_window_k === ctx }"
                  @click="draft.context_window_k = ctx"
                >
                  {{ ctx }}k
                </button>
              </div>
            </div>
          </div>

          <!-- Step 5: Behavior -->
          <div v-else class="step-pane">
            <div class="step-heading">
              <Sliders :size="16" class="step-heading__icon" />
              <div>
                <h2>Step 5 — Behavior (指令与协作规范)</h2>
                <p>定义系统指令、跨角色交接契约、表达风格与容错策略。</p>
              </div>
            </div>

            <div class="info-callout">
              <Info :size="14" class="info-callout__icon" />
              <span>
                当前质疑度 <strong class="mono-num">{{ draft.skepticism ?? 50 }}/100</strong>（{{ projectedDebateTone }}）将与上述系统指令、表达风格共同驱动 Arena 辩论与故障拦截表现。
              </span>
            </div>

            <div class="lab-field">
              <label class="lab-label" for="ws-sys-inst">System Instructions (核心系统指令)</label>
              <textarea
                id="ws-sys-inst"
                v-model="draft.system_instructions"
                class="lab-textarea"
                rows="3"
              />
            </div>

            <div class="lab-field">
              <label class="lab-label" for="ws-collab-rules">Collaboration Rules (协作与交接规则)</label>
              <textarea
                id="ws-collab-rules"
                v-model="draft.collaboration_rules"
                class="lab-textarea"
                rows="2"
              />
            </div>

            <div class="lab-field">
              <span class="lab-label">Response Style (表达风格)</span>
              <div class="seg-4">
                <button
                  v-for="st in (['concise', 'analytical', 'creative', 'rigorous'] as const)"
                  :key="st"
                  type="button"
                  class="seg-btn"
                  :class="{ 'is-selected': draft.response_style === st }"
                  @click="draft.response_style = st"
                >
                  {{
                    st === 'concise'
                      ? '简明精炼'
                      : st === 'analytical'
                        ? '结构分析'
                        : st === 'creative'
                          ? '启发创意'
                          : '严谨审校'
                  }}
                </button>
              </div>
            </div>

            <div class="lab-field">
              <span class="lab-label">Failure Handling (失败容错策略)</span>
              <div class="seg-3">
                <button
                  v-for="fh in (['retry', 'escalate', 'fallback'] as const)"
                  :key="fh"
                  type="button"
                  class="seg-btn"
                  :class="{ 'is-selected': draft.failure_handling === fh }"
                  @click="draft.failure_handling = fh"
                >
                  {{
                    fh === 'retry'
                      ? 'Retry · 自动重试'
                      : fh === 'escalate'
                        ? 'Escalate · 上报 Leader'
                        : 'Fallback · 降级回退'
                  }}
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Wizard Footer Controls -->
        <footer class="wizard-footer">
          <div class="wizard-footer__left">
            <LabButton
              size="sm"
              variant="secondary"
              :disabled="currentStep === 1"
              @click="currentStep = (currentStep - 1) as 1 | 2 | 3 | 4 | 5"
            >
              <ChevronLeft :size="13" />
              <span>上一步</span>
            </LabButton>
            <LabButton
              v-if="currentStep < 5"
              size="sm"
              variant="secondary"
              @click="currentStep = (currentStep + 1) as 1 | 2 | 3 | 4 | 5"
            >
              <span>下一步</span>
              <ChevronRight :size="13" />
            </LabButton>
          </div>

          <div class="wizard-footer__right">
            <LabButton size="sm" variant="ghost" @click="resetDraft">
              重置草稿
            </LabButton>
            <LabButton
              size="sm"
              variant="primary"
              :disabled="draft.name.trim().length === 0"
              @click="saveDraft"
            >
              <Check :size="13" />
              <span>{{ editingAgentId ? '保存更新' : '保存 Agent Profile' }}</span>
            </LabButton>
          </div>
        </footer>
      </div>

      <!-- Right: Live Agent Profile Preview Card -->
      <aside class="builder-preview pane-scroll">
        <div
          class="preview-card"
          :style="{
            '--pv-color': draftRoleMeta.cssColor,
            '--pv-soft': draftRoleMeta.cssSoft,
          }"
        >
          <div class="preview-card__accent" />

          <div class="preview-card__head">
            <div class="preview-emblem">
              <svg viewBox="0 0 16 16" width="18" height="18" fill="none" aria-hidden="true">
                <circle v-if="draft.avatar_glyph === 'compass'" cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.6" />
                <polygon v-else-if="draft.avatar_glyph === 'diamond'" points="8,2 14,8 8,14 2,8" stroke="currentColor" stroke-width="1.6" />
                <polygon v-else-if="draft.avatar_glyph === 'zap'" points="9,2 4,9 8,9 7,14 12,7 8,7" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
                <path v-else-if="draft.avatar_glyph === 'shield'" d="M8 2.2L13 4.8V8.4C13 11.4 10.8 13.3 8 14C5.2 13.3 3 11.4 3 8.4V4.8L8 2.2Z" stroke="currentColor" stroke-width="1.5" />
                <path v-else-if="draft.avatar_glyph === 'scale'" d="M3 13H13M8 3V13M4 6H12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
                <g v-else>
                  <circle cx="8" cy="4" r="2" fill="currentColor" />
                  <circle cx="4" cy="11.5" r="2" fill="currentColor" />
                  <circle cx="12" cy="11.5" r="2" fill="currentColor" />
                  <path d="M8 6L4.8 9.8M8 6L11.2 9.8" stroke="currentColor" stroke-width="1.3" />
                </g>
              </svg>
            </div>
            <div class="preview-id">
              <h3>{{ draft.name || '未命名 Agent' }}</h3>
              <span class="mono preview-handle">
                {{ normalizeHandle(draft.handle, draft.name) }}
              </span>
            </div>
            <span class="preview-role-pill">{{ draftRoleMeta.title }}</span>
          </div>

          <p class="preview-desc">{{ draft.description || '补充角色描述...' }}</p>

          <div class="preview-kv-grid mono-num">
            <div class="pv-kv">
              <span class="pv-k">Provider</span>
              <span class="pv-v mono">{{ draft.provider }}</span>
            </div>
            <div class="pv-kv">
              <span class="pv-k">Model</span>
              <span class="pv-v mono">{{ draft.model_id }}</span>
            </div>
            <div class="pv-kv">
              <span class="pv-k">Temp / Effort</span>
              <span class="pv-v">{{ draft.temperature.toFixed(2) }} / {{ draft.reasoning_effort }}</span>
            </div>
            <div class="pv-kv">
              <span class="pv-k">Context</span>
              <span class="pv-v">
                {{ draft.memory_enabled ? `${draft.context_window_k}k` : 'Off' }}
              </span>
            </div>
          </div>

          <div class="preview-block">
            <span class="pv-label">已挂载技能 ({{ draft.skills.length }})</span>
            <div class="pv-tags">
              <span v-for="sk in draft.skills" :key="sk" class="pv-tag mono">
                {{ sk }}
              </span>
              <span
                v-for="ct in draft.custom_tools"
                :key="ct"
                class="pv-tag pv-tag--custom mono"
              >
                + {{ ct }}
              </span>
            </div>
          </div>

          <div class="preview-block">
            <span class="pv-label">行为与容错</span>
            <p class="pv-text">
              风格：{{ draft.response_style }} · 容错：{{ draft.failure_handling }}
            </p>
            <p class="pv-inst">{{ draft.system_instructions }}</p>
          </div>

          <div class="preview-block">
            <span class="pv-label">实时特质影响预测 (Trait Coupling)</span>
            <div class="trait-impact-list">
              <div class="trait-row">
                <span class="trait-k">辩论语气</span>
                <span class="trait-v">{{ projectedDebateTone }}</span>
              </div>
              <div class="trait-row">
                <span class="trait-k">成本/延迟</span>
                <span class="trait-v">{{ projectedCostLatency }}</span>
              </div>
              <div class="trait-row">
                <span class="trait-k">抗崩溃韧性</span>
                <span class="trait-v">{{ projectedResilience }}</span>
              </div>
            </div>
            <div v-if="previewSynergies.length > 0" class="pv-tags">
              <span
                v-for="syn in previewSynergies"
                :key="syn.id"
                class="pv-syn-tag"
                :class="`pv-syn-tag--${syn.kind}`"
              >
                {{ syn.title }}
              </span>
            </div>
          </div>

          <!-- Live Dual-Crisis Stress Tradeoff Preview -->
          <WorkshopTradeoffPreview :draft="draft" />

          <!-- 1-Click Workshop Sandbox Test -->
          <div class="sandbox-box">
            <div class="sandbox-box__head">
              <span class="sandbox-title">
                <FlaskConical :size="12" />
                <span>即时沙盒试跑</span>
              </span>
              <label class="sandbox-chaos-toggle">
                <input v-model="sandboxInjectChaos" type="checkbox" />
                <span>附带崩溃压测</span>
              </label>
            </div>

            <LabButton
              variant="secondary"
              size="sm"
              class="pv-cta"
              data-testid="workshop-sandbox-btn"
              :disabled="pStore.workshopSandbox.running || draft.name.trim().length === 0"
              @click="handleRunSandbox"
            >
              <Zap :size="13" />
              <span>
                {{ pStore.workshopSandbox.running ? '正在执行真实事件试跑...' : '1-Click 沙盒试跑' }}
              </span>
            </LabButton>

            <div
              v-if="pStore.workshopSandbox.sample_message"
              class="sandbox-result"
            >
              <div class="sandbox-res-top">
                <span
                  class="survival-pill"
                  :class="pStore.workshopSandbox.chaos_survived ? 'is-ok' : 'is-warn'"
                >
                  <ShieldCheck v-if="pStore.workshopSandbox.chaos_survived" :size="11" />
                  <AlertTriangle v-else :size="11" />
                  <span>
                    {{ pStore.workshopSandbox.chaos_survived ? '抗崩溃存活' : '触发降级' }}
                  </span>
                </span>
                <span class="mono-num sandbox-stats">
                  {{ pStore.workshopSandbox.tokens }}t · {{ pStore.workshopSandbox.latency_ms }}ms · ${{ pStore.workshopSandbox.estimated_cost_usd.toFixed(4) }}
                </span>
              </div>

              <p class="sandbox-msg">{{ pStore.workshopSandbox.sample_message }}</p>
              <div class="sandbox-meta mono">
                工具: {{ pStore.workshopSandbox.tool_used }} · {{ pStore.workshopSandbox.resilience_note }}
              </div>

              <div v-if="pStore.workshopSandbox.events.length > 0" class="sandbox-events">
                <span
                  v-for="ev in pStore.workshopSandbox.events"
                  :key="ev.seq"
                  class="sb-ev-chip mono"
                >
                  {{ ev.type }}
                </span>
              </div>
            </div>
          </div>

          <LabButton
            variant="primary"
            size="md"
            class="pv-cta"
            :disabled="draft.name.trim().length === 0"
            @click="handleSaveAndUseInArena"
          >
            <Play :size="14" />
            <span>保存并加入竞技场</span>
          </LabButton>
        </div>
      </aside>
    </div>

    <!-- Mode 2: Agent Collection Browser -->
    <div v-else class="collection-body pane-scroll">
      <div v-if="displayedCollection.length > 0" class="agent-grid">
        <article
          v-for="agent in displayedCollection"
          :key="agent.id"
          class="agent-card"
          :style="{
            '--card-color': roleColor(agent.role),
            '--card-soft': roleSoft(agent.role),
          }"
        >
          <div class="agent-card__bar" />
          <div class="agent-card__head">
            <div class="agent-card__identity">
              <span class="agent-card__dot" />
              <div>
                <h3 class="agent-card__name">{{ agent.name }}</h3>
                <span class="agent-card__handle mono">{{ agent.handle }}</span>
              </div>
            </div>
            <button
              type="button"
              class="fav-btn"
              :class="{ 'is-fav': isFav(agent.id) }"
              :aria-label="isFav(agent.id) ? '取消收藏' : '收藏 Agent'"
              @click="pStore.toggleFavoriteAgent(agent.id)"
            >
              <Star :size="14" />
            </button>
          </div>

          <p class="agent-card__desc">{{ agent.description }}</p>

          <div class="agent-card__tags">
            <span class="agent-role-badge">{{ agent.role }}</span>
            <span class="agent-meta-chip mono">{{ agent.model_id }}</span>
            <span class="agent-meta-chip mono-num">{{ agent.context_window_k }}k</span>
            <span v-if="agent.is_official" class="agent-meta-chip">官方预设</span>
          </div>

          <div class="agent-card__actions">
            <LabButton
              size="sm"
              variant="primary"
              @click="useAgentInArena(agent)"
            >
              <Play :size="12" />
              <span>在 Arena 中使用</span>
            </LabButton>
            <LabButton
              size="sm"
              variant="secondary"
              @click="editAgentInWizard(agent)"
            >
              <Pencil :size="12" />
              <span>{{ agent.is_official ? '克隆定制' : '编辑' }}</span>
            </LabButton>
            <LabButton
              size="sm"
              variant="ghost"
              title="复制 Agent"
              @click="duplicateAgent(agent)"
            >
              <Copy :size="12" />
            </LabButton>
            <LabButton
              v-if="!agent.is_official"
              size="sm"
              variant="danger"
              title="删除自定义 Agent"
              @click="pStore.deleteAgentProfile(agent.id)"
            >
              <Trash2 :size="12" />
            </LabButton>
          </div>
        </article>
      </div>

      <div v-else class="collection-empty">
        <EmptyState
          title="当前分类暂无 Agent"
          description="通过 5 步角色创建工坊定制你的专属智能体，或从官方预设中收藏与克隆。"
          action-label="打开角色创建工坊"
          @action="activeTab = 'builder'"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.workshop-view {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

.workshop-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 16px;
  background-color: var(--bg-surface);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.workshop-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.ws-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 11px;
  border-radius: var(--radius-pill);
  border: 1px solid transparent;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
}

.ws-tab:hover {
  background-color: var(--bg-well);
  color: var(--ink-primary);
}

.ws-tab.is-active {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--accent-primary);
}

/* Builder Asymmetric 2-Column Layout */
.builder-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 360px;
  grid-template-rows: minmax(0, 1fr);
  overflow: hidden;
}

.builder-left {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border-right: 1px solid var(--border-subtle);
}

.wizard-stepper {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 6px;
  padding: 10px 16px;
  background-color: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.step-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 9px;
  border-radius: var(--radius-panel);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  text-align: left;
  transition:
    border-color var(--transition-fast),
    background-color var(--transition-fast);
}

.step-btn:hover {
  border-color: var(--border-active);
}

.step-btn.is-active {
  border-color: var(--accent-primary);
  background-color: var(--accent-tint);
}

.step-btn.is-done {
  border-color: var(--status-completed);
}

.step-num {
  width: 22px;
  height: 22px;
  border-radius: var(--radius-pill);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background-color: var(--bg-well);
  color: var(--ink-secondary);
  font-size: 11px;
  font-weight: 600;
  flex-shrink: 0;
}

.step-btn.is-active .step-num {
  background-color: var(--accent-primary);
  color: var(--ink-on-accent);
}

.step-btn.is-done .step-num {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.step-texts {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.step-en {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-primary);
}

.step-cn {
  font-size: 10.5px;
  color: var(--ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.save-notice-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
  font-size: 12px;
  font-weight: 500;
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.wizard-body {
  flex: 1;
  min-height: 0;
  padding: 18px 20px 24px;
}

.step-pane {
  max-width: 680px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.step-heading {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.step-heading__icon {
  color: var(--accent-primary);
  margin-top: 2px;
  flex-shrink: 0;
}

.step-heading h2 {
  font-size: 15px;
  margin-bottom: 2px;
}

.step-heading p {
  font-size: 12.5px;
  color: var(--ink-secondary);
}

.two-col {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.role-card-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.role-select-card {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 10px;
  border-radius: var(--radius-panel);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  text-align: left;
  transition: border-color var(--transition-fast);
}

.role-select-card:hover {
  border-color: var(--r-color);
}

.role-select-card.is-selected {
  border-color: var(--r-color);
  background-color: var(--r-soft);
}

.role-swatch {
  width: 10px;
  height: 28px;
  border-radius: var(--radius-pill);
  background-color: var(--r-color);
  flex-shrink: 0;
}

.role-select-card__body {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.role-select-card__en {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.role-select-card__cn {
  font-size: 11px;
  color: var(--ink-secondary);
}

.glyph-row {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.glyph-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 11px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  color: var(--ink-secondary);
  font-size: 12px;
}

.glyph-btn.is-selected {
  border-color: var(--accent-primary);
  background-color: var(--accent-tint);
  color: var(--accent-primary);
}

.seg-4 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}

.seg-3 {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.seg-btn {
  height: 34px;
  padding: 0 8px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 500;
}

.seg-btn.is-selected {
  border-color: var(--accent-primary);
  background-color: var(--accent-tint);
  color: var(--accent-primary);
}

.label-between {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.temp-readout {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--accent-primary);
}

.studio-range {
  width: 100%;
  accent-color: var(--accent-primary);
}

.range-hints {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: var(--ink-muted);
}

.info-callout {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 9px 11px;
  border-radius: var(--radius-panel);
  background-color: var(--status-ready-tint);
  color: var(--ink-secondary);
  font-size: 12px;
  line-height: 1.45;
}

.info-callout__icon {
  color: var(--status-ready);
  margin-top: 2px;
  flex-shrink: 0;
}

.skill-list,
.toggle-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.skill-row,
.toggle-card {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  text-align: left;
  padding: 10px 12px;
  border-radius: var(--radius-panel);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
}

.skill-row.is-selected,
.toggle-card.is-on {
  border-color: var(--accent-border);
  background-color: var(--accent-tint);
}

.toggle-card {
  justify-content: space-between;
}

.toggle-card:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.skill-check {
  width: 18px;
  height: 18px;
  border-radius: 4px;
  border: 1px solid var(--border-active);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ink-on-accent);
  flex-shrink: 0;
}

.skill-row.is-selected .skill-check {
  background-color: var(--accent-primary);
  border-color: var(--accent-primary);
}

.skill-row__body {
  display: flex;
  flex-direction: column;
}

.skill-row__title,
.toggle-card__title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.skill-row__desc,
.toggle-card__desc {
  font-size: 11.5px;
  color: var(--ink-secondary);
}

.switch-pill {
  font-size: 11px;
  font-weight: 600;
  padding: 3px 9px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
  flex-shrink: 0;
}

.toggle-card.is-on .switch-pill {
  background-color: var(--accent-primary);
  color: var(--ink-on-accent);
}

.inline-add {
  display: flex;
  gap: 8px;
}

.tag-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
}

.tool-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 7px 0 9px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  font-size: 11.5px;
  color: var(--ink-primary);
}

.tag-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
  color: var(--ink-muted);
  padding: 0;
}

.wizard-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 16px;
  background-color: var(--bg-panel);
  border-top: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.wizard-footer__left,
.wizard-footer__right {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* Right Preview Column */
.builder-preview {
  height: 100%;
  max-height: 100%;
  min-height: 0;
  padding: 16px;
  background-color: var(--bg-panel);
}

.preview-card {
  position: relative;
  border-radius: var(--radius-card);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-card);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow: hidden;
}

.preview-card__accent {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 4px;
  background-color: var(--pv-color);
}

.preview-card__head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-top: 4px;
}

.preview-emblem {
  width: 38px;
  height: 38px;
  border-radius: var(--radius-panel);
  background-color: var(--pv-soft);
  color: var(--pv-color);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.preview-id {
  flex: 1;
  min-width: 0;
}

.preview-id h3 {
  font-size: 14px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.preview-handle {
  font-size: 11px;
  color: var(--ink-muted);
}

.preview-role-pill {
  font-size: 10.5px;
  font-weight: 600;
  padding: 3px 9px;
  border-radius: var(--radius-pill);
  background-color: var(--pv-soft);
  color: var(--pv-color);
}

.preview-desc {
  font-size: 12.5px;
  color: var(--ink-secondary);
  line-height: 1.5;
}

.preview-kv-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.pv-kv {
  padding: 7px 9px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pv-k {
  font-size: 10px;
  color: var(--ink-muted);
  font-family: var(--font-sans);
}

.pv-v {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preview-block {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.pv-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-muted);
}

.pv-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.pv-tag {
  font-size: 10.5px;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
}

.pv-tag--custom {
  background-color: var(--pv-soft);
  color: var(--pv-color);
}

.pv-text {
  font-size: 12px;
  color: var(--ink-primary);
}

.pv-inst {
  font-size: 11.5px;
  color: var(--ink-secondary);
  line-height: 1.45;
  padding: 8px 10px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
}

.pv-cta {
  width: 100%;
  margin-top: 4px;
}

.trait-impact-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 7px 9px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  font-size: 11.5px;
}

.trait-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.trait-k {
  color: var(--ink-muted);
  flex-shrink: 0;
}

.trait-v {
  color: var(--ink-primary);
  text-align: right;
}

.pv-syn-tag {
  font-size: 10px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
}

.pv-syn-tag--synergy {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.pv-syn-tag--resilience {
  background-color: var(--status-ready-tint);
  color: var(--status-ready);
}

.pv-syn-tag--conflict {
  background-color: var(--status-retrying-tint);
  color: var(--status-retrying);
}

/* 1-Click Sandbox Card */
.sandbox-box {
  padding: 10px;
  border-radius: var(--radius-panel);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sandbox-box__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.sandbox-title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.sandbox-chaos-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--ink-secondary);
  cursor: pointer;
}

.sandbox-result {
  padding-top: 6px;
  border-top: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sandbox-res-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}

.survival-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
}

.survival-pill.is-ok {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.survival-pill.is-warn {
  background-color: var(--status-waiting-tint);
  color: var(--status-waiting);
}

.sandbox-stats {
  font-size: 10.5px;
  color: var(--ink-muted);
}

.sandbox-msg {
  font-size: 11.5px;
  color: var(--ink-primary);
  line-height: 1.45;
  padding: 6px 8px;
  border-radius: var(--radius-control);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
}

.sandbox-meta {
  font-size: 10.5px;
  color: var(--ink-secondary);
}

.sandbox-events {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.sb-ev-chip {
  font-size: 9.5px;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background-color: var(--accent-tint);
  color: var(--accent-primary);
}

/* Collection Grid */
.collection-body {
  flex: 1;
  min-height: 0;
  padding: 18px 20px 28px;
}

.agent-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 14px;
}

.agent-card {
  position: relative;
  border-radius: var(--radius-card);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-card);
  padding: 15px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: hidden;
}

.agent-card__bar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 3px;
  background-color: var(--card-color);
}

.agent-card__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.agent-card__identity {
  display: flex;
  align-items: center;
  gap: 9px;
}

.agent-card__dot {
  width: 10px;
  height: 10px;
  border-radius: var(--radius-pill);
  background-color: var(--card-color);
  flex-shrink: 0;
}

.agent-card__name {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
}

.agent-card__handle {
  font-size: 11px;
  color: var(--ink-muted);
}

.fav-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-well);
  color: var(--ink-muted);
}

.fav-btn.is-fav {
  border-color: var(--agent-judge);
  background-color: var(--agent-judge-soft);
  color: var(--agent-judge);
}

.agent-card__desc {
  font-size: 12.5px;
  color: var(--ink-secondary);
  line-height: 1.5;
}

.agent-card__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.agent-role-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background-color: var(--card-soft);
  color: var(--card-color);
  text-transform: capitalize;
}

.agent-meta-chip {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
}

.agent-card__actions {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: auto;
  padding-top: 4px;
}

.collection-empty {
  max-width: 460px;
  margin: 48px auto;
}

@media (max-width: 1360px) {
  .builder-grid {
    grid-template-columns: minmax(0, 1fr) 326px;
  }
}
</style>
