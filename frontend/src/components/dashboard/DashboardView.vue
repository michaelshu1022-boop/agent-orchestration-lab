<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { gsap } from 'gsap'
import {
  ArrowRight,
  Play,
  Zap,
  Bot,
  GitCompareArrows,
  GitBranch,
  RefreshCw,
  Trophy,
  Award,
  Bookmark,
  GraduationCap,
  CheckCircle2,
  Circle,
  Clock,
  Users,
  Star,
} from 'lucide-vue-next'
import {
  useLabStore,
  usePersistentStore,
  usePlaygroundStore,
  type AgentRoleArchetype,
  type CustomAgentProfile,
  type TeamCollaborationMode,
} from '@/contracts'
import LabButton from '@/components/ui/LabButton.vue'

const labStore = useLabStore()
const persistentStore = usePersistentStore()
const pStore = usePlaygroundStore()

const rootRef = ref<HTMLElement | null>(null)
let mm: gsap.MatchMedia | null = null

const ROLE_LABELS: Record<AgentRoleArchetype, string> = {
  researcher: '信息搜集与分析',
  strategist: '策略制定',
  executor: '任务执行',
  critic: '质量检查',
  judge: '结果评估',
  coordinator: '团队协调',
}

const ROLE_COLOR_VAR: Record<AgentRoleArchetype, { main: string; soft: string }> = {
  researcher: { main: 'var(--agent-researcher)', soft: 'var(--agent-researcher-soft)' },
  strategist: { main: 'var(--agent-strategist)', soft: 'var(--agent-strategist-soft)' },
  executor: { main: 'var(--agent-executor)', soft: 'var(--agent-executor-soft)' },
  critic: { main: 'var(--agent-critic)', soft: 'var(--agent-critic-soft)' },
  judge: { main: 'var(--agent-judge)', soft: 'var(--agent-judge-soft)' },
  coordinator: { main: 'var(--agent-coordinator)', soft: 'var(--agent-coordinator-soft)' },
}

const MODE_LABELS: Record<TeamCollaborationMode, string> = {
  collaborative: '协作模式',
  competitive: '竞争模式',
  debate: '辩论模式',
  hierarchical: '层级管理',
}

const featuredAgents = computed<CustomAgentProfile[]>(() => pStore.agents.slice(0, 6))

const agentById = computed(() => {
  const map = new Map<string, CustomAgentProfile>()
  for (const agent of pStore.agents) {
    map.set(agent.id, agent)
  }
  return map
})

const recommendedChallenges = computed(() => {
  const unfinished = pStore.challenges.filter((c) => !c.completed)
  const list = unfinished.length >= 3 ? unfinished.slice(0, 3) : pStore.challenges.slice(0, 3)
  return list
})

interface ActivityFeedItem {
  id: string
  kind: 'arena' | 'persistent' | 'workflow'
  title: string
  meta: string
  sourceLabel: string
  statusText: string
  targetModule: 'arena' | 'persistent' | 'execution'
}

const recentActivities = computed<ActivityFeedItem[]>(() => {
  const items: ActivityFeedItem[] = []

  for (const run of pStore.recentRuns.slice(0, 4)) {
    items.push({
      id: `arena-${run.run_id}`,
      kind: 'arena',
      title: `${run.team_name} · ${run.goal}`,
      meta: `${run.total_tokens} tok · ${(run.duration_ms / 1000).toFixed(1)}s · 评分 ${run.quality_score}`,
      sourceLabel: run.source === 'live-backend' ? 'Live' : 'Mock Engine',
      statusText: run.status === 'completed' ? '已完成' : run.status,
      targetModule: 'arena',
    })
  }

  if (persistentStore.iterations.length > 0) {
    items.push({
      id: `persistent-${persistentStore.runId ?? 'local'}`,
      kind: 'persistent',
      title: `持续执行 · ${persistentStore.config.goal}`,
      meta: `第 ${persistentStore.iteration} 轮 · ${persistentStore.tokensUsed} tok · ${persistentStore.checkpoints.length} 检查点`,
      sourceLabel: persistentStore.engineKind === 'live-backend' ? 'Live' : 'Mock Engine',
      statusText: persistentStore.status,
      targetModule: 'persistent',
    })
  }

  if (labStore.events.length > 0 && labStore.currentPlan) {
    items.push({
      id: `dag-${labStore.runId ?? 'local'}`,
      kind: 'workflow',
      title: `任务编排 DAG · ${labStore.currentPlan.goal}`,
      meta: `完成 ${labStore.metrics.completedCount}/${labStore.metrics.totalTasks} · ${labStore.metrics.totalTokens} tok`,
      sourceLabel: labStore.engineKind === 'live-backend' ? 'Live' : 'Mock Engine',
      statusText: labStore.runStatus,
      targetModule: 'execution',
    })
  }

  return items.slice(0, 5)
})

const achievementsUnlocked = computed(
  () => pStore.achievements.filter((a) => a.unlocked).length
)
const challengesDone = computed(
  () => pStore.challenges.filter((c) => c.completed).length
)
const savedCollectionTotal = computed(
  () =>
    pStore.collections.agent_ids.length +
    pStore.collections.team_ids.length +
    pStore.collections.workflow_ids.length +
    pStore.collections.strategy_ids.length +
    pStore.collections.experiment_ids.length
)

function launchTeam(teamId: string) {
  pStore.selectTeam(teamId)
  labStore.setActiveModule('arena')
}

function inspectAgent(agent: CustomAgentProfile) {
  pStore.selectArenaAgent(agent.id)
  labStore.setActiveModule('workshop')
}

function openDecompositionPreset() {
  const firstPreset = labStore.presets[0]
  if (firstPreset) {
    labStore.loadPreset(firstPreset.id)
  }
  labStore.setActiveModule('decomposition')
}

function openPersistentPreset(presetId: string) {
  persistentStore.loadPreset(presetId)
  labStore.setActiveModule('persistent')
}

onMounted(() => {
  if (!rootRef.value) return
  mm = gsap.matchMedia()
  mm.add(
    { reduce: '(prefers-reduced-motion: reduce)' },
    (context) => {
      const reduce = context.conditions?.reduce ?? false
      if (reduce) return
      gsap.from('.dash-reveal', {
        autoAlpha: 0,
        y: 10,
        duration: 0.28,
        stagger: 0.045,
        ease: 'power2.out',
        clearProps: 'opacity,visibility,transform',
      })
    },
    rootRef.value
  )
})

onUnmounted(() => {
  mm?.revert()
})
</script>

<template>
  <section ref="rootRef" class="dashboard-scroll pane-scroll">
    <div class="dashboard-container">
      <!-- Editorial Welcome Header -->
      <header class="welcome-banner dash-reveal">
        <div class="welcome-copy">
          <div class="welcome-eyebrow">
            <span class="eyebrow-tag">MULTI-AGENT PLAYGROUND</span>
            <span class="runtime-pill">
              {{
                labStore.engineKind === 'live-backend'
                  ? 'Live FastAPI + LangGraph 已连接'
                  : '浏览器内置 Mock Engine · 无需 API Key 即可完整体验'
              }}
            </span>
          </div>
          <h1 class="welcome-title">
            Agent Orchestration Lab — Build. Experiment. Discover.
          </h1>
          <p class="welcome-subtitle">
            创建具备独立角色与记忆的 AI Agent，组建团队观察真实事件驱动的协作、辩论与竞争，并横向对比不同编排策略或深入底层 DAG 工程实验。
          </p>
        </div>

        <div class="welcome-actions">
          <LabButton
            variant="primary"
            size="md"
            data-testid="launch-chaos-demo-btn"
            @click="pStore.launchChaosDemo()"
          >
            <Zap :size="14" />
            <span>30s Live Chaos Demo</span>
          </LabButton>

          <LabButton
            variant="secondary"
            size="md"
            data-testid="dash-open-arena-btn"
            @click="labStore.setActiveModule('arena')"
          >
            <Play :size="14" />
            <span>进入 Agent Arena</span>
          </LabButton>

          <LabButton
            variant="secondary"
            size="md"
            data-testid="dash-open-workshop-btn"
            @click="labStore.setActiveModule('workshop')"
          >
            <Bot :size="14" />
            <span>创建新 Agent</span>
          </LabButton>

          <LabButton
            variant="secondary"
            size="md"
            data-testid="dash-open-strategy-btn"
            @click="labStore.setActiveModule('strategy')"
          >
            <GitCompareArrows :size="14" />
            <span>策略对比实验</span>
          </LabButton>

          <LabButton
            variant="ghost"
            size="md"
            data-testid="dash-open-dag-btn"
            @click="openDecompositionPreset"
          >
            <GitBranch :size="14" />
            <span>打开任务拆解 DAG</span>
          </LabButton>
        </div>
      </header>

      <!-- Agent Roster Strip (6 Teenage Engineering Identity Cards) -->
      <section class="roster-section dash-reveal" aria-label="Agent 角色阵容">
        <div class="section-header-row">
          <div class="section-title-pair">
            <h2>Agent 角色阵容</h2>
            <span class="section-caption">点击任意角色进入工坊定制能力、记忆与行为</span>
          </div>
          <button
            type="button"
            class="text-link-btn"
            @click="labStore.setActiveModule('workshop')"
          >
            <span>管理全部 {{ pStore.agents.length }} 个角色</span>
            <ArrowRight :size="13" />
          </button>
        </div>

        <div class="roster-grid">
          <button
            v-for="agent in featuredAgents"
            :key="agent.id"
            type="button"
            class="agent-roster-card"
            :style="{
              '--role-color': ROLE_COLOR_VAR[agent.role].main,
              '--role-soft': ROLE_COLOR_VAR[agent.role].soft,
            }"
            @click="inspectAgent(agent)"
          >
            <div class="agent-card-top">
              <span class="agent-avatar mono">{{ agent.avatar_glyph }}</span>
              <span class="agent-role-pill">{{ agent.role }}</span>
            </div>
            <div class="agent-card-name">{{ agent.name }}</div>
            <div class="agent-card-desc">{{ ROLE_LABELS[agent.role] }}</div>
            <div class="agent-card-foot mono">
              <span>{{ agent.model_id }}</span>
              <span>{{ agent.skills.length }} skills</span>
            </div>
          </button>
        </div>
      </section>

      <!-- Main Asymmetric Studio Grid -->
      <div class="studio-asymmetric-grid">
        <!-- Left Primary Column -->
        <div class="primary-column">
          <!-- Agent Teams -->
          <section class="studio-block dash-reveal">
            <div class="section-header-row">
              <div class="section-title-pair">
                <h2>最近与推荐的 Agent Team</h2>
                <span class="section-caption">一键载入并启动实时协作模拟</span>
              </div>
              <button
                type="button"
                class="text-link-btn"
                @click="labStore.setActiveModule('arena')"
              >
                <span>前往 Arena</span>
                <ArrowRight :size="13" />
              </button>
            </div>

            <div class="team-list">
              <div
                v-for="team in pStore.teams.slice(0, 4)"
                :key="team.id"
                class="team-card"
              >
                <div class="team-card-main">
                  <div class="team-head">
                    <strong class="team-name">{{ team.name }}</strong>
                    <span class="team-mode-pill">{{ MODE_LABELS[team.mode] }}</span>
                    <span class="team-count mono-num">
                      <Users :size="11" />
                      {{ team.member_ids.length }}
                    </span>
                  </div>
                  <p class="team-desc">{{ team.description }}</p>
                  <div class="team-members-row">
                    <span
                      v-for="memberId in team.member_ids"
                      :key="memberId"
                      class="member-chip"
                      :style="{
                        '--dot-color': agentById.get(memberId)
                          ? ROLE_COLOR_VAR[agentById.get(memberId)!.role].main
                          : 'var(--accent-primary)',
                      }"
                    >
                      <span class="member-dot" aria-hidden="true" />
                      <span>{{ agentById.get(memberId)?.name ?? memberId }}</span>
                    </span>
                  </div>
                </div>

                <LabButton
                  variant="secondary"
                  size="sm"
                  @click="launchTeam(team.id)"
                >
                  <Play :size="12" />
                  <span>启动协作</span>
                </LabButton>
              </div>
            </div>
          </section>

          <!-- Recent Real Experiments -->
          <section class="studio-block dash-reveal">
            <div class="section-header-row">
              <div class="section-title-pair">
                <h2>最近实验记录</h2>
                <span class="section-caption">仅展示真实运行产生的轨迹与指标</span>
              </div>
            </div>

            <div v-if="recentActivities.length === 0" class="activity-empty">
              <div class="activity-empty-copy">
                <strong>尚未产生运行记录</strong>
                <p>
                  选择一个 Agent Team 发起实时协作，或运行一次策略对比与任务拆解实验，真实耗时、Token 与评分会自动记录于此。
                </p>
              </div>
              <LabButton
                variant="primary"
                size="sm"
                @click="labStore.setActiveModule('arena')"
              >
                <span>立即启动一次实验</span>
                <ArrowRight :size="13" />
              </LabButton>
            </div>

            <div v-else class="activity-list">
              <button
                v-for="act in recentActivities"
                :key="act.id"
                type="button"
                class="activity-row"
                @click="labStore.setActiveModule(act.targetModule)"
              >
                <div class="activity-main">
                  <div class="activity-title">{{ act.title }}</div>
                  <div class="activity-meta mono-num">
                    <Clock :size="11" />
                    <span>{{ act.meta }}</span>
                  </div>
                </div>
                <div class="activity-tags">
                  <span class="source-tag mono">{{ act.sourceLabel }}</span>
                  <span class="status-tag">{{ act.statusText }}</span>
                </div>
              </button>
            </div>
          </section>

          <!-- Engineering Workflow Templates -->
          <section class="studio-block dash-reveal">
            <div class="section-header-row">
              <div class="section-title-pair">
                <h2>常用工程工作流与实验模板</h2>
                <span class="section-caption">直达底层 DAG 拆解、持续执行闭环与策略基准</span>
              </div>
            </div>

            <div class="template-strip">
              <button
                type="button"
                class="template-tile"
                @click="openDecompositionPreset"
              >
                <div class="template-tile-head">
                  <GitBranch :size="15" class="tile-icon-blue" />
                  <span class="template-tag">DAG Studio</span>
                </div>
                <strong>新产品发布上线 DAG</strong>
                <p>查看 Pydantic 结构化拆解、拖拽编辑依赖并体验拓扑环检测。</p>
              </button>

              <button
                type="button"
                class="template-tile"
                @click="openPersistentPreset('vue-auto-dev')"
              >
                <div class="template-tile-head">
                  <RefreshCw :size="15" class="tile-icon-green" />
                  <span class="template-tag">持续执行</span>
                </div>
                <strong>Vue 自动开发与测试修复循环</strong>
                <p>体验多轮规划、故障恢复、Checkpoint 持久化与人工审批闸门。</p>
              </button>

              <button
                type="button"
                class="template-tile"
                @click="labStore.setActiveModule('strategy')"
              >
                <div class="template-tile-head">
                  <GitCompareArrows :size="15" class="tile-icon-violet" />
                  <span class="template-tag">Strategy Lab</span>
                </div>
                <strong>Parallel vs Debate 策略对比</strong>
                <p>同一任务并排运行多种协作拓扑，依据真实执行数据保存最优策略。</p>
              </button>
            </div>
          </section>
        </div>

        <!-- Right Rail Column -->
        <aside class="rail-column">
          <!-- Recommended Challenges -->
          <section class="studio-block dash-reveal">
            <div class="section-header-row">
              <div class="section-title-pair">
                <h2>精选挑战</h2>
              </div>
              <button
                type="button"
                class="text-link-btn"
                @click="labStore.setActiveModule('discovery')"
              >
                <span>探索全部</span>
                <ArrowRight :size="13" />
              </button>
            </div>

            <div class="challenge-stack">
              <div
                v-for="challenge in recommendedChallenges"
                :key="challenge.id"
                class="challenge-card"
                :class="{ 'is-done': challenge.completed }"
              >
                <div class="challenge-top">
                  <span class="challenge-cat">
                    {{ challenge.category === 'daily' ? '每日挑战' : '阶段挑战' }}
                  </span>
                  <div class="challenge-right-meta">
                    <span
                      class="challenge-stars"
                      :aria-label="`已获 ${challenge.stars ?? 0} 星`"
                    >
                      <Star
                        v-for="n in 3"
                        :key="n"
                        :size="12"
                        class="challenge-star-icon"
                        :class="{ 'is-filled': n <= (challenge.stars ?? 0) }"
                        :fill="n <= (challenge.stars ?? 0) ? 'currentColor' : 'none'"
                      />
                    </span>
                    <span class="challenge-state">
                      <CheckCircle2 v-if="challenge.completed" :size="13" />
                      <Circle v-else :size="13" />
                      <span>{{ challenge.completed ? '已通关' : '待挑战' }}</span>
                    </span>
                  </div>
                </div>
                <strong class="challenge-title">{{ challenge.title }}</strong>
                <p class="challenge-obj">{{ challenge.objective }}</p>

                <p
                  v-if="challenge.tradeoff_dilemma"
                  class="challenge-dilemma"
                >
                  <span class="dilemma-tag">核心取舍</span>
                  <span>{{ challenge.tradeoff_dilemma }}</span>
                </p>

                <div
                  v-if="pStore.missionBestRecords[challenge.id]"
                  class="challenge-best-row mono-num"
                >
                  <span>
                    最佳成本 ${{ pStore.missionBestRecords[challenge.id]!.best_cost_usd.toFixed(4) }}
                  </span>
                  <span>·</span>
                  <span>
                    最快延迟 {{ pStore.missionBestRecords[challenge.id]!.best_latency_ms }}ms
                  </span>
                  <span>·</span>
                  <span>
                    最高质量 {{ pStore.missionBestRecords[challenge.id]!.best_quality }} 分
                  </span>
                  <span>·</span>
                  <span>
                    已挑战 {{ pStore.missionBestRecords[challenge.id]!.attempts }} 次
                  </span>
                </div>

                <div
                  v-if="challenge.constraints && challenge.constraints.length > 0"
                  class="challenge-constraints"
                >
                  <span
                    v-for="con in challenge.constraints"
                    :key="con.id"
                    class="challenge-constraint-pill"
                  >
                    {{ con.label }}
                  </span>
                </div>

                <div class="challenge-foot">
                  <span v-if="challenge.reward" class="challenge-reward-tag">
                    <Award :size="11" />
                    <span>解锁: {{ challenge.reward.title }}</span>
                  </span>
                  <LabButton
                    :variant="challenge.completed ? 'ghost' : 'secondary'"
                    size="sm"
                    :data-testid="`start-mission-${challenge.id}`"
                    @click="pStore.startMission(challenge.id)"
                  >
                    <span>{{ challenge.completed ? '复玩刷新帕累托' : '开始任务' }}</span>
                    <ArrowRight :size="12" />
                  </LabButton>
                </div>
              </div>
            </div>
          </section>

          <!-- Progression & Achievements Summary -->
          <section class="studio-block dash-reveal">
            <div class="section-header-row">
              <div class="section-title-pair">
                <h2>实验室进度与收藏</h2>
              </div>
            </div>

            <div class="progress-panel">
              <button
                type="button"
                class="prog-row"
                @click="labStore.setActiveModule('discovery')"
              >
                <span class="prog-icon is-amber"><Trophy :size="14" /></span>
                <div class="prog-copy">
                  <span class="prog-name">挑战完成度</span>
                  <span class="prog-sub">通过真实运行与实验验证解锁</span>
                </div>
                <span class="prog-value mono-num">
                  {{ challengesDone }}/{{ pStore.challenges.length }}
                </span>
              </button>

              <button
                type="button"
                class="prog-row"
                @click="labStore.setActiveModule('discovery')"
              >
                <span class="prog-icon is-violet"><Award :size="14" /></span>
                <div class="prog-copy">
                  <span class="prog-name">实验室成就与解锁奖励</span>
                  <span class="prog-sub">
                    已解锁 {{ pStore.unlockedRewardIds.length }} 项任务奖励 · 成就里程碑
                  </span>
                </div>
                <span class="prog-value mono-num">
                  {{ achievementsUnlocked }}/{{ pStore.achievements.length }}
                </span>
              </button>

              <button
                type="button"
                class="prog-row"
                @click="labStore.setActiveModule('learning')"
              >
                <span class="prog-icon is-green"><GraduationCap :size="14" /></span>
                <div class="prog-copy">
                  <span class="prog-name">工程学习任务</span>
                  <span class="prog-sub">涵盖拆解、环检测、调度与重规划</span>
                </div>
                <span class="prog-value mono-num">
                  {{ labStore.completedMissionIds.length }}/{{ labStore.missions.length }}
                </span>
              </button>

              <button
                type="button"
                class="prog-row"
                @click="labStore.setActiveModule('discovery')"
              >
                <span class="prog-icon is-blue"><Bookmark :size="14" /></span>
                <div class="prog-copy">
                  <span class="prog-name">个人收藏夹</span>
                  <span class="prog-sub">已收藏的 Agent、Team 与最佳策略</span>
                </div>
                <span class="prog-value mono-num">{{ savedCollectionTotal }}</span>
              </button>
            </div>
          </section>
        </aside>
      </div>
    </div>
  </section>
</template>

<style scoped>
.dashboard-scroll {
  height: 100%;
  width: 100%;
  background-color: var(--bg-canvas);
}

.dashboard-container {
  max-width: 1220px;
  margin: 0 auto;
  padding: 22px 26px 36px;
  display: flex;
  flex-direction: column;
  gap: 22px;
}

/* Welcome Banner */
.welcome-banner {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 22px 24px;
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
}

.welcome-copy {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.welcome-eyebrow {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.eyebrow-tag {
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: var(--accent-primary);
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background-color: var(--accent-tint);
  border: 1px solid var(--accent-border);
}

.runtime-pill {
  font-size: 11.5px;
  color: var(--ink-secondary);
  padding: 2px 9px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
}

.welcome-title {
  font-size: 22px;
  font-weight: 600;
  letter-spacing: -0.025em;
  color: var(--ink-primary);
}

.welcome-subtitle {
  font-size: 13.5px;
  color: var(--ink-secondary);
  max-width: 74ch;
  line-height: 1.6;
}

.welcome-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

/* Section Headers */
.section-header-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.section-title-pair {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
}

.section-caption {
  font-size: 12px;
  color: var(--ink-muted);
}

.text-link-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--accent-primary);
  font-size: 12px;
  font-weight: 500;
}

.text-link-btn:hover {
  text-decoration: underline;
}

/* 6-Role Agent Roster */
.roster-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 10px;
}

.agent-roster-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px;
  text-align: left;
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-top: 3px solid var(--role-color);
  border-radius: var(--radius-panel);
  box-shadow: var(--shadow-card);
  transition:
    transform var(--transition-fast),
    border-color var(--transition-fast),
    box-shadow var(--transition-fast);
}

.agent-roster-card:hover {
  transform: translateY(-2px);
  border-color: var(--border-active);
  border-top-color: var(--role-color);
}

.agent-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.agent-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: var(--radius-control);
  background-color: var(--role-soft);
  color: var(--role-color);
  font-size: 11px;
  font-weight: 700;
}

.agent-role-pill {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
}

.agent-card-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.agent-card-desc {
  font-size: 11.5px;
  color: var(--ink-secondary);
}

.agent-card-foot {
  margin-top: auto;
  padding-top: 6px;
  border-top: 1px solid var(--border-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10.5px;
  color: var(--ink-muted);
}

/* Main Asymmetric Studio Grid */
.studio-asymmetric-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(300px, 0.95fr);
  gap: 20px;
  align-items: start;
}

.primary-column,
.rail-column {
  display: flex;
  flex-direction: column;
  gap: 20px;
  min-width: 0;
}

.studio-block {
  display: flex;
  flex-direction: column;
}

/* Teams */
.team-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.team-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 14px 16px;
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
}

.team-card-main {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.team-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.team-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
}

.team-mode-pill {
  font-size: 11px;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background-color: var(--accent-tint);
  color: var(--accent-primary);
}

.team-count {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--ink-muted);
}

.team-desc {
  font-size: 12.5px;
  color: var(--ink-secondary);
  line-height: 1.5;
}

.team-members-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 2px;
}

.member-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  font-size: 11px;
  color: var(--ink-secondary);
}

.member-dot {
  width: 6px;
  height: 6px;
  border-radius: var(--radius-full);
  background-color: var(--dot-color);
}

/* Recent Activity */
.activity-empty {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 18px;
  background-color: var(--bg-surface);
  border: 1px dashed var(--border-button);
  border-radius: var(--radius-panel);
}

.activity-empty-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.activity-empty-copy strong {
  font-size: 13px;
  color: var(--ink-primary);
}

.activity-empty-copy p {
  font-size: 12.5px;
  color: var(--ink-secondary);
  max-width: 52ch;
}

.activity-list {
  display: flex;
  flex-direction: column;
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-panel);
  overflow: hidden;
}

.activity-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 14px;
  border: none;
  border-bottom: 1px solid var(--border-subtle);
  background: transparent;
  text-align: left;
  transition: background-color var(--transition-fast);
}

.activity-row:last-child {
  border-bottom: none;
}

.activity-row:hover {
  background-color: var(--bg-well);
}

.activity-main {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.activity-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.activity-meta {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--ink-muted);
}

.activity-tags {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.source-tag {
  font-size: 10.5px;
  padding: 2px 6px;
  border-radius: var(--radius-control);
  background-color: var(--status-ready-tint);
  color: var(--status-ready);
}

.status-tag {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

/* Engineering Templates */
.template-strip {
  display: grid;
  grid-template-columns: 1.15fr 1.15fr 1fr;
  gap: 10px;
}

.template-tile {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 14px;
  text-align: left;
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-panel);
  box-shadow: var(--shadow-card);
  transition:
    border-color var(--transition-fast),
    transform var(--transition-fast);
}

.template-tile:hover {
  border-color: var(--border-active);
  transform: translateY(-1px);
}

.template-tile-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.template-tag {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink-muted);
}

.template-tile strong {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-primary);
}

.template-tile p {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.48;
}

.tile-icon-blue {
  color: var(--agent-researcher);
}

.tile-icon-green {
  color: var(--agent-executor);
}

.tile-icon-violet {
  color: var(--accent-primary);
}

/* Right Rail: Challenges */
.challenge-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.challenge-card {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 14px;
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
}

.challenge-card.is-done {
  border-color: color-mix(in srgb, var(--status-completed) 35%, var(--border-subtle));
}

.challenge-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
}

.challenge-right-meta {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.challenge-stars {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.challenge-star-icon {
  color: var(--border-active);
}

.challenge-star-icon.is-filled {
  color: var(--agent-judge);
}

.challenge-cat {
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
  font-weight: 500;
}

.challenge-state {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--ink-muted);
}

.challenge-card.is-done .challenge-state {
  color: var(--status-completed);
}

.challenge-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.challenge-obj {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.5;
}

.challenge-dilemma {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 5px 8px;
  border-radius: var(--radius-control);
  background-color: var(--status-waiting-tint);
  color: var(--ink-primary);
  font-size: 11.5px;
  line-height: 1.4;
}

.dilemma-tag {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 5px;
  border-radius: 3px;
  background-color: var(--bg-surface);
  color: var(--status-waiting);
  flex-shrink: 0;
}

.challenge-best-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  padding: 4px 8px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  font-size: 10.5px;
  color: var(--ink-secondary);
}

.challenge-constraints {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.challenge-constraint-pill {
  font-family: var(--font-mono);
  font-size: 10.5px;
  padding: 2px 6px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  color: var(--ink-secondary);
}

.challenge-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding-top: 4px;
}

.challenge-reward-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 500;
  color: var(--agent-judge);
  background-color: var(--agent-judge-soft);
  padding: 2px 7px;
  border-radius: var(--radius-pill);
}

/* Progression Panel */
.progress-panel {
  display: flex;
  flex-direction: column;
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
  overflow: hidden;
}

.prog-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 14px;
  border: none;
  border-bottom: 1px solid var(--border-subtle);
  background: transparent;
  text-align: left;
  transition: background-color var(--transition-fast);
}

.prog-row:last-child {
  border-bottom: none;
}

.prog-row:hover {
  background-color: var(--bg-well);
}

.prog-icon {
  width: 28px;
  height: 28px;
  border-radius: var(--radius-control);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.prog-icon.is-amber {
  background-color: var(--agent-judge-soft);
  color: var(--agent-judge);
}

.prog-icon.is-violet {
  background-color: var(--accent-tint);
  color: var(--accent-primary);
}

.prog-icon.is-green {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.prog-icon.is-blue {
  background-color: var(--agent-researcher-soft);
  color: var(--agent-researcher);
}

.prog-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.prog-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.prog-sub {
  font-size: 11.5px;
  color: var(--ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.prog-value {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-primary);
  flex-shrink: 0;
}

@media (max-width: 1360px) {
  .dashboard-container {
    padding: 18px 20px 28px;
    gap: 18px;
  }

  .roster-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .template-strip {
    grid-template-columns: 1fr 1fr;
  }
}
</style>
