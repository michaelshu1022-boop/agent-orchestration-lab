<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { gsap } from 'gsap'
import {
  Target,
  CheckCircle2,
  XCircle,
  Circle,
  Star,
  Award,
  RotateCcw,
  X,
  Shield,
  Zap,
  AlertTriangle,
  TrendingUp,
} from 'lucide-vue-next'
import { usePlaygroundStore } from '@/contracts'
import LabButton from '@/components/ui/LabButton.vue'

const pStore = usePlaygroundStore()

const barRef = ref<HTMLElement | null>(null)
let mm: gsap.MatchMedia | null = null

const mission = computed(() => pStore.activeMission)

const isArenaActiveMission = computed(
  () =>
    mission.value?.status === 'active' &&
    mission.value.target_module === 'arena'
)

const criticRemaining = computed(() =>
  Math.max(
    0,
    pStore.arenaResourceBudget.critic_slots_total -
      pStore.arenaResourceBudget.critic_slots_used
  )
)

const telegraphedCount = computed(
  () =>
    pStore.arenaTelegraphedCrises.filter((c) => c.status === 'telegraphed')
      .length
)

const paretoDebrief = computed(() => pStore.arenaLastParetoDebrief)

const statusLabel = computed(() => {
  if (!mission.value) return ''
  if (mission.value.status === 'passed') return '任务通关'
  if (mission.value.status === 'failed') return '未达约束'
  return '任务进行中'
})

watch(
  () => mission.value?.mission_id ?? null,
  async (id) => {
    mm?.revert()
    mm = null
    if (!id) return
    await nextTick()
    if (!barRef.value) return
    mm = gsap.matchMedia()
    mm.add(
      { reduce: '(prefers-reduced-motion: reduce)' },
      (context) => {
        const reduce = context.conditions?.reduce ?? false
        if (reduce || !barRef.value) return
        gsap.fromTo(
          barRef.value,
          { autoAlpha: 0, y: -8 },
          {
            autoAlpha: 1,
            y: 0,
            duration: 0.22,
            ease: 'power2.out',
            clearProps: 'opacity,visibility,transform',
          }
        )
      },
      barRef.value
    )
  },
  { immediate: true }
)

onUnmounted(() => {
  mm?.revert()
})
</script>

<template>
  <div
    v-if="mission"
    ref="barRef"
    class="mission-hud-bar"
    :class="`is-${mission.status}`"
    role="region"
    aria-label="当前任务进度栏"
    data-testid="mission-hud-bar"
  >
    <div class="hud-left">
      <span class="hud-status-pill" :class="`is-${mission.status}`">
        <CheckCircle2 v-if="mission.status === 'passed'" :size="13" />
        <XCircle v-else-if="mission.status === 'failed'" :size="13" />
        <Target v-else :size="13" />
        <span>{{ statusLabel }}</span>
      </span>

      <strong class="hud-title">{{ mission.title }}</strong>

      <div
        v-if="mission.status === 'passed'"
        class="hud-stars"
        :aria-label="`获得 ${mission.stars_earned} 星评价`"
      >
        <Star
          v-for="idx in 3"
          :key="idx"
          :size="13"
          class="hud-star-icon"
          :class="{ 'is-filled': idx <= mission.stars_earned }"
          :fill="idx <= mission.stars_earned ? 'currentColor' : 'none'"
        />
      </div>

      <span
        v-if="mission.status === 'passed' && mission.reward_unlocked"
        class="hud-reward-chip"
      >
        <Award :size="12" />
        <span>已解锁: {{ mission.reward_unlocked.title }}</span>
      </span>

      <template v-if="isArenaActiveMission">
        <span class="hud-scarce-pill mono-num">
          <Shield :size="11" />
          <span>Critic {{ criticRemaining }}/{{ pStore.arenaResourceBudget.critic_slots_total }}</span>
        </span>
        <span class="hud-scarce-pill mono-num">
          <Zap :size="11" />
          <span>干预 {{ pStore.arenaResourceBudget.interventions_remaining }}/{{ pStore.arenaResourceBudget.interventions_total }}</span>
        </span>
        <span
          v-if="telegraphedCount > 0"
          class="hud-crisis-alert-pill mono-num"
          data-testid="hud-telegraphed-crisis-pill"
        >
          <AlertTriangle :size="11" />
          <span>待决策危机 x{{ telegraphedCount }}</span>
        </span>
      </template>

      <template v-if="mission.status === 'passed' && paretoDebrief">
        <span class="hud-pareto-pill">
          <TrendingUp :size="11" />
          <span>{{ paretoDebrief.profile_label }} · 复玩冲更高帕累托</span>
        </span>
      </template>
    </div>

    <div class="hud-constraints" aria-label="任务约束实时检查">
      <div
        v-for="c in mission.constraints"
        :key="c.id"
        class="constraint-pill"
        :class="`is-${c.status}`"
      >
        <CheckCircle2 v-if="c.status === 'pass'" :size="12" class="c-icon" />
        <XCircle v-else-if="c.status === 'fail'" :size="12" class="c-icon" />
        <Circle v-else :size="11" class="c-icon" />
        <span class="c-label">{{ c.label }}</span>
        <span class="c-metric mono-num">{{ c.current_text }} / {{ c.target_text }}</span>
      </div>
    </div>

    <div class="hud-actions">
      <LabButton
        variant="secondary"
        size="sm"
        data-testid="mission-hud-retry-btn"
        @click="pStore.startMission(mission.mission_id)"
      >
        <RotateCcw :size="12" />
        <span>重新运行</span>
      </LabButton>

      <LabButton
        variant="ghost"
        size="sm"
        data-testid="mission-hud-close-btn"
        @click="pStore.abandonMission()"
      >
        <X :size="13" />
        <span>关闭 HUD</span>
      </LabButton>
    </div>
  </div>
</template>

<style scoped>
.mission-hud-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px 14px;
  flex-wrap: wrap;
  padding: 7px 14px;
  background-color: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
  z-index: 25;
}

.mission-hud-bar.is-passed {
  background-color: color-mix(in srgb, var(--status-completed) 8%, var(--bg-panel));
  border-bottom-color: color-mix(in srgb, var(--status-completed) 32%, var(--border-subtle));
}

.mission-hud-bar.is-failed {
  background-color: color-mix(in srgb, var(--status-failed) 7%, var(--bg-panel));
  border-bottom-color: color-mix(in srgb, var(--status-failed) 32%, var(--border-subtle));
}

.hud-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
}

.hud-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 8px;
  border-radius: var(--radius-pill);
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
}

.hud-status-pill.is-active {
  background-color: var(--accent-tint);
  border: 1px solid var(--accent-border);
  color: var(--accent-primary);
}

.hud-status-pill.is-passed {
  background-color: var(--status-completed-tint);
  border: 1px solid color-mix(in srgb, var(--status-completed) 38%, transparent);
  color: var(--status-completed);
}

.hud-status-pill.is-failed {
  background-color: var(--status-failed-tint);
  border: 1px solid color-mix(in srgb, var(--status-failed) 38%, transparent);
  color: var(--status-failed);
}

.hud-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
  white-space: nowrap;
}

.hud-stars {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.hud-star-icon {
  color: var(--border-active);
}

.hud-star-icon.is-filled {
  color: var(--agent-judge);
}

.hud-reward-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 8px;
  border-radius: var(--radius-pill);
  background-color: var(--agent-judge-soft);
  border: 1px solid color-mix(in srgb, var(--agent-judge) 38%, transparent);
  color: var(--agent-judge);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

.hud-scarce-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 7px;
  border-radius: var(--radius-control);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  color: var(--ink-secondary);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

.hud-crisis-alert-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 8px;
  border-radius: var(--radius-pill);
  background-color: var(--status-retrying-tint);
  border: 1px solid color-mix(in srgb, var(--status-retrying) 44%, transparent);
  color: var(--status-retrying);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

.hud-pareto-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 8px;
  border-radius: var(--radius-pill);
  background-color: var(--accent-tint);
  border: 1px solid var(--accent-border);
  color: var(--accent-primary);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

.hud-constraints {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  flex: 1;
  min-width: 0;
}

.constraint-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 8px;
  border-radius: var(--radius-control);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  font-size: 11.5px;
  color: var(--ink-secondary);
  white-space: nowrap;
}

.constraint-pill.is-pass {
  border-color: color-mix(in srgb, var(--status-completed) 42%, var(--border-subtle));
  background-color: var(--status-completed-tint);
  color: var(--status-completed);
}

.constraint-pill.is-fail {
  border-color: color-mix(in srgb, var(--status-failed) 42%, var(--border-subtle));
  background-color: var(--status-failed-tint);
  color: var(--status-failed);
}

.c-icon {
  flex-shrink: 0;
}

.c-label {
  font-weight: 500;
}

.c-metric {
  font-size: 11px;
  opacity: 0.88;
}

.hud-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
</style>
