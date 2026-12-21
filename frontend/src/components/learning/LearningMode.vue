<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  CheckCircle2,
  Circle,
  ArrowRight,
  Compass,
  BookOpen,
  Layers,
  Target,
  FlaskConical,
} from 'lucide-vue-next'
import { useLabStore, type AppModuleId } from '@/contracts'
import PanelHeader from '@/components/ui/PanelHeader.vue'
import LabButton from '@/components/ui/LabButton.vue'

const store = useLabStore()

const MODULE_LABELS: Record<AppModuleId, string> = {
  dashboard: '实验室总览',
  arena: 'Agent 竞技场',
  strategy: '策略实验室',
  workshop: 'Agent 工坊',
  discovery: '探索中心',
  architecture: '架构学习',
  decomposition: '任务拆解',
  scheduler: '智能调度',
  execution: '执行可视化',
  evaluation: '结果评估',
  persistent: '持续执行',
  learning: '检查抽屉',
}

const selectedMissionId = ref<string>(store.missions[0]?.id ?? 'arch-explore')

const selectedMission = computed(
  () =>
    store.missions.find((m) => m.id === selectedMissionId.value) ??
    store.missions[0]
)

const completedSet = computed(() => new Set(store.completedMissionIds))
const completedCount = computed(() => store.completedMissionIds.length)
const totalCount = computed(() => store.missions.length)
const progressPercent = computed(() =>
  totalCount.value > 0 ? Math.round((completedCount.value / totalCount.value) * 100) : 0
)

const nextIncompleteMission = computed(() =>
  store.missions.find((m) => !completedSet.value.has(m.id))
)

function goToMissionLab(module: AppModuleId, missionId: string) {
  if (missionId === 'inspect-runtime') {
    store.setInspectorOpen(true)
    return
  }
  store.setActiveModule(module)
}

function enterFreeExperiment() {
  store.setActiveModule('decomposition')
}
</script>

<template>
  <section class="learning-layout">
    <!-- Left Mission Checklist Rail -->
    <aside class="mission-rail">
      <PanelHeader
        title="循序渐进实验任务"
        :meta="`${completedCount}/${totalCount} · ${progressPercent}%`"
      />

      <div class="progress-summary">
        <div class="progress-bar-track" role="progressbar" :aria-valuenow="progressPercent" aria-valuemin="0" aria-valuemax="100">
          <div class="progress-bar-fill" :style="{ width: `${progressPercent}%` }" />
        </div>
        <div class="progress-meta-row">
          <span class="progress-caption">
            {{
              completedCount === totalCount
                ? '全部基础编排实验已完成，可继续自由组合探索。'
                : `已完成 ${completedCount} 项，剩余 ${totalCount - completedCount} 项待探索`
            }}
          </span>
          <span class="mono-num progress-pct">{{ progressPercent }}%</span>
        </div>
      </div>

      <div class="mission-list pane-scroll" role="listbox" aria-label="学习任务清单">
        <button
          v-for="mission in store.missions"
          :key="mission.id"
          type="button"
          class="mission-row"
          :class="{
            'is-selected': selectedMission?.id === mission.id,
            'is-done': completedSet.has(mission.id),
          }"
          :data-mission-id="mission.id"
          role="option"
          :aria-selected="selectedMission?.id === mission.id"
          @click="selectedMissionId = mission.id"
        >
          <span class="mission-status-icon" aria-hidden="true">
            <CheckCircle2 v-if="completedSet.has(mission.id)" :size="15" />
            <Circle v-else :size="15" />
          </span>

          <div class="mission-row-body">
            <div class="mission-row-top">
              <span class="mission-order mono-num">
                M{{ String(mission.order).padStart(2, '0') }}
              </span>
              <span class="mission-title">{{ mission.title }}</span>
            </div>
            <div class="mission-row-bottom">
              <span class="module-tag">{{ MODULE_LABELS[mission.module] }}</span>
              <span class="state-label">
                {{ completedSet.has(mission.id) ? '已完成' : '待完成' }}
              </span>
            </div>
          </div>
        </button>
      </div>
    </aside>

    <!-- Right Active Mission Guide Workspace -->
    <div v-if="selectedMission" class="mission-workspace">
      <PanelHeader
        :title="`任务 M${String(selectedMission.order).padStart(2, '0')} · ${selectedMission.title}`"
        :meta="MODULE_LABELS[selectedMission.module]"
      >
        <template #actions>
          <LabButton variant="secondary" size="sm" @click="enterFreeExperiment">
            <FlaskConical :size="13" />
            <span>自由实验模式</span>
          </LabButton>
          <LabButton
            variant="primary"
            size="sm"
            data-testid="mission-launch-btn"
            @click="goToMissionLab(selectedMission.module, selectedMission.id)"
          >
            <span>
              {{
                selectedMission.id === 'inspect-runtime'
                  ? '打开检查抽屉'
                  : `前往「${MODULE_LABELS[selectedMission.module]}」`
              }}
            </span>
            <ArrowRight :size="14" />
          </LabButton>
        </template>
      </PanelHeader>

      <div class="workspace-scroll pane-scroll">
        <div class="mission-hero">
          <div class="hero-status-row">
            <span
              class="completion-pill"
              :class="completedSet.has(selectedMission.id) ? 'is-done' : 'is-todo'"
            >
              <CheckCircle2 v-if="completedSet.has(selectedMission.id)" :size="13" />
              <Circle v-else :size="13" />
              <span>{{ completedSet.has(selectedMission.id) ? '已通过真实操作验证' : '等待实验触发完成' }}</span>
            </span>
            <span class="hero-module-pill">对应模块：{{ MODULE_LABELS[selectedMission.module] }}</span>
          </div>
          <h1 class="mission-heading">{{ selectedMission.title }}</h1>
          <p class="mission-summary">{{ selectedMission.summary }}</p>
        </div>

        <div class="mission-sections">
          <section class="guide-section">
            <div class="guide-section-head">
              <BookOpen :size="15" class="section-icon" />
              <h2>原理讲解</h2>
            </div>
            <p class="guide-copy">{{ selectedMission.concept }}</p>
          </section>

          <section class="guide-section">
            <div class="guide-section-head">
              <Layers :size="15" class="section-icon" />
              <h2>真实工程场景</h2>
            </div>
            <p class="guide-copy">{{ selectedMission.scenario }}</p>
          </section>

          <section class="guide-section guide-section--objective">
            <div class="guide-section-head">
              <Target :size="15" class="section-icon-accent" />
              <h2>完成条件（由真实运行事件自动判定）</h2>
            </div>
            <p class="guide-copy objective-copy">{{ selectedMission.objective }}</p>
            <div class="objective-actions">
              <LabButton
                variant="primary"
                size="md"
                @click="goToMissionLab(selectedMission.module, selectedMission.id)"
              >
                <span>
                  {{
                    selectedMission.id === 'inspect-runtime'
                      ? '立即打开检查抽屉'
                      : `进入「${MODULE_LABELS[selectedMission.module]}」开始实验`
                  }}
                </span>
                <ArrowRight :size="14" />
              </LabButton>

              <LabButton
                v-if="nextIncompleteMission && nextIncompleteMission.id !== selectedMission.id"
                variant="secondary"
                size="md"
                @click="selectedMissionId = nextIncompleteMission.id"
              >
                <Compass :size="14" />
                <span>查看下一项未完成任务 (M{{ String(nextIncompleteMission.order).padStart(2, '0') }})</span>
              </LabButton>
            </div>
          </section>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.learning-layout {
  display: grid;
  grid-template-columns: 360px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

.mission-rail {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-panel);
  border-right: 1px solid var(--border-subtle);
}

.progress-summary {
  padding: 12px 14px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex-shrink: 0;
}

.progress-bar-track {
  width: 100%;
  height: 6px;
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-control);
  overflow: hidden;
}

.progress-bar-fill {
  height: 100%;
  background-color: var(--status-completed);
  transition: width 240ms ease;
}

.progress-meta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.progress-caption {
  font-size: 12px;
  color: var(--ink-secondary);
}

.progress-pct {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-primary);
}

.mission-list {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.mission-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  text-align: left;
  padding: 11px 14px;
  background: transparent;
  border: none;
  border-bottom: 1px solid var(--border-subtle);
  border-left: 2px solid transparent;
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast);
}

.mission-row:hover {
  background-color: var(--bg-surface);
}

.mission-row.is-selected {
  background-color: var(--accent-tint);
  border-left-color: var(--accent-primary);
}

.mission-status-icon {
  margin-top: 2px;
  color: var(--ink-muted);
  flex-shrink: 0;
}

.mission-row.is-done .mission-status-icon {
  color: var(--status-completed);
}

.mission-row-body {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  flex: 1;
}

.mission-row-top {
  display: flex;
  align-items: baseline;
  gap: 7px;
}

.mission-order {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-muted);
  flex-shrink: 0;
}

.mission-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-primary);
  line-height: 1.35;
}

.mission-row-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.module-tag {
  font-size: 11px;
  color: var(--ink-secondary);
  padding: 1px 6px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
}

.state-label {
  font-size: 11px;
  color: var(--ink-muted);
}

.mission-row.is-done .state-label {
  color: var(--status-completed);
}

/* Right Workspace */
.mission-workspace {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

.workspace-scroll {
  flex: 1;
  padding: 24px 32px 32px;
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.mission-hero {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-bottom: 20px;
  border-bottom: 1px solid var(--border-subtle);
  max-width: 72ch;
}

.hero-status-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.completion-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 24px;
  padding: 0 8px;
  border-radius: var(--radius-control);
  font-size: 12px;
  font-weight: 500;
}

.completion-pill.is-done {
  background-color: var(--status-completed-tint);
  border: 1px solid color-mix(in srgb, var(--status-completed) 40%, transparent);
  color: var(--status-completed);
}

.completion-pill.is-todo {
  background-color: var(--status-pending-tint);
  border: 1px solid color-mix(in srgb, var(--status-pending) 38%, transparent);
  color: var(--status-pending);
}

.hero-module-pill {
  font-size: 12px;
  color: var(--ink-muted);
}

.mission-heading {
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--ink-primary);
}

.mission-summary {
  font-size: 14px;
  color: var(--ink-secondary);
  line-height: 1.6;
}

.mission-sections {
  display: flex;
  flex-direction: column;
  gap: 0;
  max-width: 72ch;
}

.guide-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 18px 0;
  border-bottom: 1px solid var(--border-subtle);
}

.guide-section:first-child {
  padding-top: 0;
}

.guide-section:last-child {
  border-bottom: none;
}

.guide-section--objective {
  padding: 18px 18px;
  margin-top: 12px;
  background-color: var(--bg-panel);
  border: 1px solid var(--border-subtle);
  border-left: 3px solid var(--accent-primary);
  border-radius: var(--radius-panel);
}

.guide-section-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.section-icon {
  color: var(--ink-secondary);
}

.section-icon-accent {
  color: var(--accent-highlight);
}

.guide-copy {
  font-size: 14px;
  color: var(--ink-secondary);
  line-height: 1.65;
  max-width: 65ch;
}

.objective-copy {
  color: var(--ink-primary);
}

.objective-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding-top: 6px;
}

@media (max-width: 960px) {
  .learning-layout {
    grid-template-columns: 1fr;
    height: auto;
  }

  .mission-rail {
    border-right: none;
    border-bottom: 1px solid var(--border-subtle);
    max-height: 360px;
  }

  .workspace-scroll {
    padding: 16px;
  }
}
</style>
