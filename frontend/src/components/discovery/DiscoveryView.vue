<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Compass,
  Trophy,
  Award,
  Bookmark,
  Play,
  CheckCircle2,
  Circle,
  Users,
  Sparkles,
  Layers,
  FlaskConical,
  Globe,
  ArrowRight,
  Star,
  Gift,
  Lock,
  Unlock,
} from 'lucide-vue-next'
import {
  useLabStore,
  usePlaygroundStore,
  type DiscoveryFeaturedItem,
  type MissionConstraint,
  type MissionUnlockReward,
  type PlaygroundCollections,
} from '@/contracts'
import LabButton from '@/components/ui/LabButton.vue'
import EmptyState from '@/components/ui/EmptyState.vue'

const pStore = usePlaygroundStore()
const labStore = useLabStore()

type DiscoverySection = 'all' | 'challenges' | 'achievements' | 'collections'
const activeSection = ref<DiscoverySection>('all')

const KIND_META: Record<
  DiscoveryFeaturedItem['kind'],
  { label: string; collectionKey: keyof PlaygroundCollections }
> = {
  experiment: { label: '精选实验', collectionKey: 'experiment_ids' },
  template: { label: '工作流模板', collectionKey: 'workflow_ids' },
  recipe: { label: '策略配方', collectionKey: 'strategy_ids' },
  community: { label: '社区创作', collectionKey: 'experiment_ids' },
}

const completedChallengesCount = computed(
  () => pStore.challenges.filter((c) => c.completed).length
)

const unlockedAchievementsCount = computed(
  () => pStore.achievements.filter((a) => a.unlocked).length
)

const mockReadyDiscovery = computed(() =>
  pStore.discoveryItems.filter((item) => item.kind !== 'community')
)

const communityDiscovery = computed(() =>
  pStore.discoveryItems.filter((item) => item.kind === 'community')
)

const savedAgents = computed(() =>
  pStore.agents.filter((a) => pStore.collections.agent_ids.includes(a.id))
)

const savedTeams = computed(() =>
  pStore.teams.filter((t) => pStore.collections.team_ids.includes(t.id))
)

const savedExperiments = computed(() =>
  pStore.discoveryItems.filter(
    (d) =>
      pStore.collections.experiment_ids.includes(d.id) ||
      pStore.collections.workflow_ids.includes(d.id) ||
      pStore.collections.strategy_ids.includes(d.id)
  )
)

const totalCollectionsCount = computed(
  () =>
    savedAgents.value.length +
    savedTeams.value.length +
    pStore.savedBestStrategies.length +
    savedExperiments.value.length
)

function isDiscoveryBookmarked(item: DiscoveryFeaturedItem): boolean {
  const key = KIND_META[item.kind].collectionKey
  return pStore.collections[key].includes(item.id)
}

function toggleDiscoveryBookmark(item: DiscoveryFeaturedItem) {
  const key = KIND_META[item.kind].collectionKey
  pStore.toggleCollection(key, item.id)
}

function launchTeamInArena(teamId: string) {
  pStore.selectTeam(teamId)
  labStore.setActiveModule('arena')
}

function progressPercent(cur: number, target: number): number {
  if (target <= 0) return 0
  return Math.min(100, Math.round((cur / target) * 100))
}

function formatConstraintSpec(c: MissionConstraint): string {
  if (typeof c.target === 'boolean') return c.label
  const unit = c.unit ?? ''
  if (c.type === 'max_cost_usd') return `${c.label} <= $${c.target}`
  if (c.type === 'max_latency_ms') return `${c.label} <= ${c.target}${unit}`
  if (c.type === 'min_quality' || c.type === 'min_agents') {
    return `${c.label} >= ${c.target}${unit}`
  }
  return `${c.label}: ${c.target}${unit}`
}

const allRewards = computed<Array<{ reward: MissionUnlockReward; unlocked: boolean; sourceTitle: string }>>(() => {
  const list: Array<{ reward: MissionUnlockReward; unlocked: boolean; sourceTitle: string }> = []
  for (const ch of pStore.challenges) {
    if (ch.reward) {
      list.push({
        reward: ch.reward,
        unlocked: pStore.unlockedRewardIds.includes(ch.reward.id),
        sourceTitle: ch.title,
      })
    }
  }
  return list
})

const REWARD_KIND_LABELS: Record<MissionUnlockReward['kind'], string> = {
  chaos_preset: '混沌压测预设',
  pro_archetype: '高阶角色原型',
  strategy_recipe: '策略优化配方',
}
</script>

<template>
  <section class="discovery-view">
    <!-- Sticky Editorial Header + Section Switcher -->
    <header class="discovery-header">
      <div class="discovery-title-block">
        <div class="discovery-eyebrow">
          <Compass :size="14" class="accent-icon" />
          <span>Discovery Hub · 探索中心</span>
        </div>
        <h1>发现实验灵感、完成编排挑战与管理实验室收藏</h1>
      </div>

      <div class="section-switcher" role="tablist" aria-label="探索中心分类">
        <button
          type="button"
          role="tab"
          class="sw-btn"
          :class="{ 'is-active': activeSection === 'all' }"
          :aria-selected="activeSection === 'all'"
          @click="activeSection = 'all'"
        >
          <Sparkles :size="13" />
          <span>全部探索</span>
        </button>
        <button
          type="button"
          role="tab"
          class="sw-btn"
          :class="{ 'is-active': activeSection === 'challenges' }"
          :aria-selected="activeSection === 'challenges'"
          @click="activeSection = 'challenges'"
        >
          <Trophy :size="13" />
          <span>挑战任务 ({{ completedChallengesCount }}/{{ pStore.challenges.length }})</span>
        </button>
        <button
          type="button"
          role="tab"
          class="sw-btn"
          :class="{ 'is-active': activeSection === 'achievements' }"
          :aria-selected="activeSection === 'achievements'"
          @click="activeSection = 'achievements'"
        >
          <Award :size="13" />
          <span>成就系统 ({{ unlockedAchievementsCount }}/{{ pStore.achievements.length }})</span>
        </button>
        <button
          type="button"
          role="tab"
          class="sw-btn"
          :class="{ 'is-active': activeSection === 'collections' }"
          :aria-selected="activeSection === 'collections'"
          @click="activeSection = 'collections'"
        >
          <Bookmark :size="13" />
          <span>我的收藏 ({{ totalCollectionsCount }})</span>
        </button>
      </div>
    </header>

    <div class="discovery-scroll pane-scroll">
      <div class="discovery-content">
        <!-- SECTION A: Featured Experiments, Popular Teams & Community Creations -->
        <section
          v-if="activeSection === 'all'"
          class="disc-block"
        >
          <div class="block-head">
            <div>
              <h2>精选实验、工作流模板与策略配方</h2>
              <p>所有精选条目均已绑定真实实验目标与策略，一键载入即可在浏览器 Mock Engine 中运行。</p>
            </div>
            <span class="runtime-pill runtime-pill--ready">Mock Engine 可直接运行</span>
          </div>

          <div class="featured-split">
            <article
              v-for="item in mockReadyDiscovery"
              :key="item.id"
              class="disc-card"
            >
              <div class="disc-card__top">
                <span class="kind-chip">
                  <FlaskConical v-if="item.kind === 'experiment'" :size="11" />
                  <Layers v-else-if="item.kind === 'template'" :size="11" />
                  <Sparkles v-else :size="11" />
                  <span>{{ KIND_META[item.kind].label }}</span>
                </span>

                <button
                  type="button"
                  class="bookmark-icon-btn"
                  :class="{ 'is-saved': isDiscoveryBookmarked(item) }"
                  :aria-label="isDiscoveryBookmarked(item) ? '取消收藏' : '加入收藏'"
                  @click="toggleDiscoveryBookmark(item)"
                >
                  <Bookmark :size="13" />
                </button>
              </div>

              <h3 class="disc-card__title">{{ item.title }}</h3>
              <span class="disc-card__sub">{{ item.subtitle }}</span>
              <p class="disc-card__desc">{{ item.description }}</p>

              <div class="disc-card__tags">
                <span v-for="tag in item.tags" :key="tag" class="mini-tag">
                  {{ tag }}
                </span>
              </div>

              <div class="disc-card__foot">
                <span class="runtime-mini mono">{{ item.target_module }}</span>
                <LabButton
                  size="sm"
                  variant="primary"
                  @click="pStore.launchDiscoveryItem(item.id)"
                >
                  <Play :size="12" />
                  <span>立即载入运行</span>
                </LabButton>
              </div>
            </article>
          </div>

          <!-- Popular Agent Teams Strip -->
          <div class="sub-block">
            <div class="block-head">
              <div>
                <h2>热门 Agent Teams</h2>
                <p>一键进入 Agent Arena 体验协作、辩论、竞争与层级四种多智能体编排模式。</p>
              </div>
            </div>

            <div class="teams-strip">
              <div
                v-for="team in pStore.teams"
                :key="team.id"
                class="team-tile"
              >
                <div class="team-tile__head">
                  <div>
                    <h3>{{ team.name }}</h3>
                    <span class="team-mode-pill mono">{{ team.mode }}</span>
                  </div>
                  <button
                    type="button"
                    class="bookmark-icon-btn"
                    :class="{ 'is-saved': pStore.collections.team_ids.includes(team.id) }"
                    aria-label="收藏团队"
                    @click="pStore.toggleCollection('team_ids', team.id)"
                  >
                    <Bookmark :size="13" />
                  </button>
                </div>
                <p class="team-tile__desc">{{ team.description }}</p>
                <div class="team-tile__foot">
                  <span class="team-count mono-num">
                    <Users :size="12" />
                    <span>{{ team.member_ids.length }} Agents</span>
                  </span>
                  <LabButton
                    size="sm"
                    variant="secondary"
                    @click="launchTeamInArena(team.id)"
                  >
                    <span>打开 Arena</span>
                    <ArrowRight :size="12" />
                  </LabButton>
                </div>
              </div>
            </div>
          </div>

          <!-- Community Creations (Honest Local Preview Label) -->
          <div v-if="communityDiscovery.length > 0" class="sub-block">
            <div class="block-head">
              <div>
                <h2>社区创作案例 (Community Creations)</h2>
                <p>展示社区典型编排范式；云端发布、点赞与账号同步属于后续 Runtime 能力。</p>
              </div>
              <span class="runtime-pill runtime-pill--preview">
                <Globe :size="11" />
                <span>本地示例 · 社区后端待接入 Runtime</span>
              </span>
            </div>

            <div class="community-list">
              <article
                v-for="item in communityDiscovery"
                :key="item.id"
                class="community-row"
              >
                <div class="community-row__main">
                  <div class="community-row__top">
                    <h3>{{ item.title }}</h3>
                    <span class="runtime-pill runtime-pill--preview">
                      本地示例 · 社区后端待接入 Runtime
                    </span>
                  </div>
                  <p>{{ item.description }}</p>
                  <div class="disc-card__tags">
                    <span v-for="tag in item.tags" :key="tag" class="mini-tag">
                      {{ tag }}
                    </span>
                  </div>
                </div>
                <div class="community-row__actions">
                  <LabButton
                    size="sm"
                    variant="secondary"
                    @click="pStore.launchDiscoveryItem(item.id)"
                  >
                    <Play :size="12" />
                    <span>本地复现</span>
                  </LabButton>
                </div>
              </article>
            </div>
          </div>
        </section>

        <!-- SECTION B: Playable Missions (Daily & Stage Challenges) -->
        <section
          v-if="activeSection === 'all' || activeSection === 'challenges'"
          class="disc-block"
        >
          <div class="block-head">
            <div>
              <h2>可玩任务挑战 (Playable Missions)</h2>
              <p>每项任务均带实时硬约束 HUD、1–3 星评级与本地持久化实验室奖励解锁。</p>
            </div>
            <span class="progress-badge mono-num">
              已完成 {{ completedChallengesCount }} / {{ pStore.challenges.length }}
            </span>
          </div>

          <div class="challenge-grid">
            <article
              v-for="ch in pStore.challenges"
              :key="ch.id"
              class="challenge-card"
              :class="{ 'is-completed': ch.completed }"
            >
              <div class="challenge-card__head">
                <div class="challenge-badges">
                  <span class="cat-pill">
                    {{ ch.category === 'daily' ? '每日任务' : '阶段挑战' }}
                  </span>
                  <span
                    class="done-pill"
                    :class="ch.completed ? 'is-done' : 'is-pending'"
                  >
                    <CheckCircle2 v-if="ch.completed" :size="12" />
                    <Circle v-else :size="12" />
                    <span>{{ ch.completed ? '已通关' : '待挑战' }}</span>
                  </span>
                </div>

                <!-- 1-3 Star Rating Display -->
                <div class="star-row" :aria-label="`当前星级 ${ch.stars ?? 0} / 3`">
                  <Star
                    v-for="idx in 3"
                    :key="idx"
                    :size="13"
                    class="star-icon"
                    :class="{ 'is-earned': idx <= (ch.stars ?? 0) }"
                    :fill="idx <= (ch.stars ?? 0) ? 'currentColor' : 'none'"
                  />
                </div>
              </div>

              <h3 class="challenge-card__title">{{ ch.title }}</h3>
              <p class="challenge-card__desc">{{ ch.description }}</p>

              <!-- Core In-Run Tradeoff Dilemma -->
              <div v-if="ch.tradeoff_dilemma" class="dilemma-banner">
                <span class="dilemma-pill">核心取舍困境</span>
                <span>{{ ch.tradeoff_dilemma }}</span>
              </div>

              <!-- Personal Best 3-Dimension Pareto Record -->
              <div
                v-if="pStore.missionBestRecords[ch.id]"
                class="best-record-strip mono-num"
              >
                <span class="best-pill">
                  已挑战 {{ pStore.missionBestRecords[ch.id]!.attempts }} 次
                </span>
                <span>
                  最佳成本 ${{ pStore.missionBestRecords[ch.id]!.best_cost_usd.toFixed(4) }}
                </span>
                <span>·</span>
                <span>
                  最快延迟 {{ pStore.missionBestRecords[ch.id]!.best_latency_ms }}ms
                </span>
                <span>·</span>
                <span>
                  最高质量 {{ pStore.missionBestRecords[ch.id]!.best_quality }} 分
                </span>
              </div>

              <!-- Real Mission Constraint Pills -->
              <div v-if="ch.constraints && ch.constraints.length > 0" class="constraint-pills">
                <span
                  v-for="c in ch.constraints"
                  :key="c.id"
                  class="constraint-pill mono"
                >
                  {{ formatConstraintSpec(c) }}
                </span>
              </div>

              <div class="challenge-meta">
                <div class="ch-line">
                  <span class="ch-k">任务目标</span>
                  <span class="ch-v">{{ ch.objective }}</span>
                </div>
                <div v-if="ch.star_thresholds" class="ch-line">
                  <span class="ch-k">星级门槛</span>
                  <span class="ch-v">
                    2星: {{ ch.star_thresholds.two_star }} · 3星: {{ ch.star_thresholds.three_star }}
                  </span>
                </div>
                <div class="ch-line">
                  <span class="ch-k">验收标准</span>
                  <span class="ch-v">{{ ch.evaluation_criteria }}</span>
                </div>
              </div>

              <!-- Unlockable Reward Strip -->
              <div v-if="ch.reward" class="reward-strip">
                <Gift :size="12" class="reward-icon" />
                <span class="reward-title">解锁奖励: {{ ch.reward.title }}</span>
                <span
                  class="reward-state"
                  :class="
                    pStore.unlockedRewardIds.includes(ch.reward.id)
                      ? 'is-unlocked'
                      : 'is-locked'
                  "
                >
                  {{
                    pStore.unlockedRewardIds.includes(ch.reward.id)
                      ? '已解锁'
                      : '未解锁'
                  }}
                </span>
              </div>

              <div class="challenge-card__foot">
                <span class="runtime-mini mono">{{ ch.target_module }}</span>
                <LabButton
                  size="sm"
                  :variant="ch.completed ? 'secondary' : 'primary'"
                  @click="pStore.startMission(ch.id)"
                >
                  <Play :size="12" />
                  <span>{{ ch.completed ? '复玩冲帕累托最优' : '开始任务挑战' }}</span>
                </LabButton>
              </div>
            </article>
          </div>
        </section>

        <!-- SECTION C: Achievements -->
        <section
          v-if="activeSection === 'all' || activeSection === 'achievements'"
          class="disc-block"
        >
          <div class="block-head">
            <div>
              <h2>成就系统 (Achievements)</h2>
              <p>所有成就进度由真实的 Agent 创建、团队协作与多策略对比实验驱动。</p>
            </div>
            <span class="progress-badge mono-num">
              已解锁 {{ unlockedAchievementsCount }} / {{ pStore.achievements.length }}
            </span>
          </div>

          <div class="achievement-grid">
            <article
              v-for="ach in pStore.achievements"
              :key="ach.id"
              class="achievement-card"
              :class="{ 'is-unlocked': ach.unlocked }"
            >
              <div class="ach-head">
                <div class="ach-icon-box">
                  <Award :size="16" />
                </div>
                <div class="ach-titles">
                  <h3>{{ ach.title }}</h3>
                  <p>{{ ach.description }}</p>
                </div>
                <span
                  class="done-pill"
                  :class="ach.unlocked ? 'is-done' : 'is-pending'"
                >
                  {{ ach.unlocked ? '已解锁' : '进行中' }}
                </span>
              </div>

              <div class="ach-criteria">{{ ach.criteria }}</div>

              <div class="ach-progress-row">
                <div class="ach-bar">
                  <div
                    class="ach-bar__fill"
                    :style="{
                      width: `${progressPercent(ach.progress_current, ach.progress_target)}%`,
                    }"
                  />
                </div>
                <span class="ach-ratio mono-num">
                  {{ ach.progress_current }} / {{ ach.progress_target }}
                </span>
              </div>
            </article>
          </div>

          <!-- Persistent Local Lab Rewards Shelf -->
          <div v-if="allRewards.length > 0" class="sub-block">
            <div class="block-head">
              <div>
                <h2>已解锁实验室奖励 (Persistent Local Unlocks)</h2>
                <p>完成任务挑战即可永久解锁混沌压测预设、高阶角色原型与策略配方（本地 localStorage 持久化）。</p>
              </div>
              <span class="progress-badge mono-num">
                已解锁 {{ pStore.unlockedRewardIds.length }} / {{ allRewards.length }}
              </span>
            </div>

            <div class="rewards-grid">
              <div
                v-for="entry in allRewards"
                :key="entry.reward.id"
                class="reward-card"
                :class="{ 'is-unlocked': entry.unlocked }"
              >
                <div class="reward-card__top">
                  <span class="reward-kind-pill">
                    {{ REWARD_KIND_LABELS[entry.reward.kind] }}
                  </span>
                  <span
                    class="done-pill"
                    :class="entry.unlocked ? 'is-done' : 'is-pending'"
                  >
                    <Unlock v-if="entry.unlocked" :size="11" />
                    <Lock v-else :size="11" />
                    <span>{{ entry.unlocked ? '已解锁' : '待解锁' }}</span>
                  </span>
                </div>
                <h3>{{ entry.reward.title }}</h3>
                <p>{{ entry.reward.description }}</p>
                <span class="reward-source">来源任务：{{ entry.sourceTitle }}</span>
              </div>
            </div>
          </div>
        </section>

        <!-- SECTION D: Personal Collections -->
        <section
          v-if="activeSection === 'all' || activeSection === 'collections'"
          class="disc-block"
        >
          <div class="block-head">
            <div>
              <h2>我的收藏体系 (Collections)</h2>
              <p>汇总保存在本地浏览器的 Agent、团队、策略配方与实验模板。</p>
            </div>
            <span class="progress-badge mono-num">
              共 {{ totalCollectionsCount }} 项
            </span>
          </div>

          <div v-if="totalCollectionsCount > 0" class="collections-layout">
            <!-- Saved Agents -->
            <div class="col-group">
              <div class="col-group__head">
                <h3>收藏的 Agents</h3>
                <span class="mono-num">{{ savedAgents.length }}</span>
              </div>
              <div v-if="savedAgents.length > 0" class="col-items">
                <div v-for="ag in savedAgents" :key="ag.id" class="col-row">
                  <div>
                    <div class="col-row__title">{{ ag.name }}</div>
                    <div class="col-row__sub mono">{{ ag.handle }} · {{ ag.model_id }}</div>
                  </div>
                  <LabButton
                    size="sm"
                    variant="ghost"
                    @click="labStore.setActiveModule('workshop')"
                  >
                    查看
                  </LabButton>
                </div>
              </div>
              <p v-else class="col-empty">暂无收藏 Agent。</p>
            </div>

            <!-- Saved Teams -->
            <div class="col-group">
              <div class="col-group__head">
                <h3>收藏的 Teams</h3>
                <span class="mono-num">{{ savedTeams.length }}</span>
              </div>
              <div v-if="savedTeams.length > 0" class="col-items">
                <div v-for="tm in savedTeams" :key="tm.id" class="col-row">
                  <div>
                    <div class="col-row__title">{{ tm.name }}</div>
                    <div class="col-row__sub mono">{{ tm.mode }} · {{ tm.member_ids.length }} 成员</div>
                  </div>
                  <LabButton
                    size="sm"
                    variant="secondary"
                    @click="launchTeamInArena(tm.id)"
                  >
                    运行
                  </LabButton>
                </div>
              </div>
              <p v-else class="col-empty">暂无收藏团队。</p>
            </div>

            <!-- Saved Strategies & Discovery Items -->
            <div class="col-group">
              <div class="col-group__head">
                <h3>已保存最佳策略与模板</h3>
                <span class="mono-num">
                  {{ pStore.savedBestStrategies.length + savedExperiments.length }}
                </span>
              </div>
              <div
                v-if="pStore.savedBestStrategies.length > 0 || savedExperiments.length > 0"
                class="col-items"
              >
                <div
                  v-for="bs in pStore.savedBestStrategies"
                  :key="bs.id"
                  class="col-row"
                >
                  <div>
                    <div class="col-row__title">{{ bs.strategy }} · {{ bs.goal }}</div>
                    <div class="col-row__sub mono-num">
                      评分 {{ bs.score }} · {{ bs.tokens }} tok · {{ bs.time_ms }}ms
                    </div>
                  </div>
                  <LabButton
                    size="sm"
                    variant="ghost"
                    @click="labStore.setActiveModule('strategy')"
                  >
                    复看
                  </LabButton>
                </div>
                <div
                  v-for="ex in savedExperiments"
                  :key="ex.id"
                  class="col-row"
                >
                  <div>
                    <div class="col-row__title">{{ ex.title }}</div>
                    <div class="col-row__sub">{{ KIND_META[ex.kind].label }}</div>
                  </div>
                  <LabButton
                    size="sm"
                    variant="secondary"
                    @click="pStore.launchDiscoveryItem(ex.id)"
                  >
                    载入
                  </LabButton>
                </div>
              </div>
              <p v-else class="col-empty">在 Strategy Lab 保存最佳策略或在探索卡片点击书签即可收藏。</p>
            </div>
          </div>

          <EmptyState
            v-else
            title="还没有收藏任何资产"
            description="点击上方探索卡片、团队或 Agent 卡片上的收藏按钮，建立你自己的编排实验资产库。"
            action-label="浏览全部探索"
            @action="activeSection = 'all'"
          />
        </section>
      </div>
    </div>
  </section>
</template>

<style scoped>
.discovery-view {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

.discovery-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 14px 22px;
  background-color: var(--bg-surface);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.discovery-title-block {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.discovery-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--accent-primary);
}

.accent-icon {
  color: var(--accent-primary);
}

.section-switcher {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.sw-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 11px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 500;
}

.sw-btn:hover {
  color: var(--ink-primary);
  border-color: var(--border-active);
}

.sw-btn.is-active {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--accent-primary);
}

.discovery-scroll {
  flex: 1;
  min-height: 0;
}

.discovery-content {
  max-width: 1240px;
  margin: 0 auto;
  padding: 20px 22px 36px;
  display: flex;
  flex-direction: column;
  gap: 28px;
}

.disc-block {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.sub-block {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 8px;
}

.block-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.block-head h2 {
  font-size: 15.5px;
  margin-bottom: 2px;
}

.block-head p {
  font-size: 12.5px;
  color: var(--ink-secondary);
}

.runtime-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 10px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

.runtime-pill--ready {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.runtime-pill--preview {
  background-color: var(--status-waiting-tint);
  color: var(--status-waiting);
}

.progress-badge {
  font-size: 12px;
  font-weight: 600;
  padding: 3px 10px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-panel);
  border: 1px solid var(--border-subtle);
  color: var(--ink-primary);
}

/* Featured Grid: Editorial 2-column rhythm */
.featured-split {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.disc-card {
  padding: 16px;
  border-radius: var(--radius-card);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-card);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.disc-card__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.kind-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 8px;
  border-radius: var(--radius-pill);
  background-color: var(--accent-tint);
  color: var(--accent-primary);
  font-size: 11px;
  font-weight: 600;
}

.bookmark-icon-btn {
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

.bookmark-icon-btn.is-saved {
  border-color: var(--accent-border);
  background-color: var(--accent-tint);
  color: var(--accent-primary);
}

.disc-card__title {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.disc-card__sub {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.disc-card__desc {
  font-size: 12.5px;
  color: var(--ink-secondary);
  line-height: 1.5;
}

.disc-card__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 2px;
}

.mini-tag {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
}

.disc-card__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: auto;
  padding-top: 8px;
  border-top: 1px solid var(--border-subtle);
}

.runtime-mini {
  font-size: 11px;
  color: var(--ink-muted);
}

/* Popular Teams Strip */
.teams-strip {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.team-tile {
  padding: 14px;
  border-radius: var(--radius-card);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-card);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.team-tile__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.team-tile__head h3 {
  font-size: 13.5px;
  margin-bottom: 3px;
}

.team-mode-pill {
  font-size: 10.5px;
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
}

.team-tile__desc {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.45;
}

.team-tile__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: auto;
}

.team-count {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--ink-muted);
}

/* Community Rows */
.community-list {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-card);
  background-color: var(--bg-surface);
  overflow: hidden;
}

.community-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--border-subtle);
}

.community-row:last-child {
  border-bottom: none;
}

.community-row__main {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.community-row__top {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.community-row__main h3 {
  font-size: 13.5px;
}

.community-row__main p {
  font-size: 12.5px;
  color: var(--ink-secondary);
}

.community-row__actions {
  flex-shrink: 0;
}

/* Challenges */
.challenge-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.challenge-card {
  padding: 16px;
  border-radius: var(--radius-card);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-card);
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.challenge-card.is-completed {
  border-color: var(--status-completed);
}

.challenge-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.challenge-badges {
  display: flex;
  align-items: center;
  gap: 6px;
}

.cat-pill {
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
}

.done-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
}

.done-pill.is-done {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.done-pill.is-pending {
  background-color: var(--status-pending-tint);
  color: var(--status-pending);
}

.challenge-card__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
}

.challenge-card__desc {
  font-size: 12.5px;
  color: var(--ink-secondary);
  line-height: 1.45;
}

.challenge-meta {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 11px;
  border-radius: var(--radius-panel);
  background-color: var(--bg-well);
  font-size: 12px;
}

.ch-line {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ch-k {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--ink-muted);
}

.ch-v {
  color: var(--ink-primary);
  line-height: 1.4;
}

.ch-reqs {
  padding-left: 16px;
  color: var(--ink-secondary);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.challenge-card__foot {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.star-row {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.star-icon {
  color: var(--border-active);
}

.star-icon.is-earned {
  color: var(--agent-judge);
}

.constraint-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.dilemma-banner {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 6px 9px;
  border-radius: var(--radius-control);
  background-color: var(--status-waiting-tint);
  color: var(--ink-primary);
  font-size: 11.5px;
  line-height: 1.45;
}

.dilemma-pill {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 3px;
  background-color: var(--bg-surface);
  color: var(--status-waiting);
  flex-shrink: 0;
  margin-top: 1px;
}

.best-record-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 6px 9px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  font-size: 11px;
  color: var(--ink-secondary);
}

.best-pill {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background-color: var(--accent-tint);
  color: var(--accent-primary);
}

.constraint-pill {
  font-size: 10.5px;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background-color: var(--accent-tint);
  color: var(--accent-primary);
}

.reward-strip {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 9px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  font-size: 11.5px;
}

.reward-icon {
  color: var(--agent-judge);
  flex-shrink: 0;
}

.reward-title {
  flex: 1;
  color: var(--ink-primary);
  font-weight: 500;
}

.reward-state {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
}

.reward-state.is-unlocked {
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.reward-state.is-locked {
  background-color: var(--status-pending-tint);
  color: var(--status-pending);
}

.rewards-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.reward-card {
  padding: 13px 14px;
  border-radius: var(--radius-card);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-card);
  display: flex;
  flex-direction: column;
  gap: 6px;
  opacity: 0.78;
}

.reward-card.is-unlocked {
  border-color: var(--agent-judge);
  opacity: 1;
}

.reward-card__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.reward-kind-pill {
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--agent-judge-soft);
  color: var(--agent-judge);
}

.reward-card h3 {
  font-size: 13px;
}

.reward-card p {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.45;
}

.reward-source {
  font-size: 11px;
  color: var(--ink-muted);
  margin-top: auto;
}

/* Achievements */
.achievement-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.achievement-card {
  padding: 14px 16px;
  border-radius: var(--radius-card);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-card);
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.achievement-card.is-unlocked {
  border-color: var(--agent-judge);
}

.ach-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.ach-icon-box {
  width: 34px;
  height: 34px;
  border-radius: var(--radius-panel);
  background-color: var(--bg-well);
  color: var(--ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.achievement-card.is-unlocked .ach-icon-box {
  background-color: var(--agent-judge-soft);
  color: var(--agent-judge);
}

.ach-titles {
  flex: 1;
  min-width: 0;
}

.ach-titles h3 {
  font-size: 13.5px;
  margin-bottom: 2px;
}

.ach-titles p {
  font-size: 12px;
  color: var(--ink-secondary);
}

.ach-criteria {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.ach-progress-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.ach-bar {
  flex: 1;
  height: 6px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-well);
  overflow: hidden;
}

.ach-bar__fill {
  height: 100%;
  background-color: var(--accent-primary);
  transition: width 220ms ease;
}

.achievement-card.is-unlocked .ach-bar__fill {
  background-color: var(--status-completed);
}

.ach-ratio {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-secondary);
}

/* Collections Layout */
.collections-layout {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.col-group {
  padding: 15px;
  border-radius: var(--radius-card);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-card);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.col-group:last-child {
  grid-column: 1 / -1;
}

.col-group__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border-subtle);
}

.col-items {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.col-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
}

.col-row__title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.col-row__sub {
  font-size: 11px;
  color: var(--ink-muted);
}

.col-empty {
  font-size: 12px;
  color: var(--ink-muted);
}
</style>
