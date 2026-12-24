<script setup lang="ts">
import {
  defineAsyncComponent,
  onMounted,
  onUnmounted,
  provide,
  ref,
  watch,
} from 'vue'
import {
  LAB_STORE_KEY,
  PERSISTENT_STORE_KEY,
  PLAYGROUND_STORE_KEY,
} from '@/contracts'
import { createLabStore } from '@/stores/labStore'
import { createPersistentStore } from '@/stores/persistentStore'
import { createPlaygroundStore } from '@/stores/playgroundStore'
import AppSidebar from '@/components/shell/AppSidebar.vue'
import AppHeader from '@/components/shell/AppHeader.vue'
import MissionHudBar from '@/components/shell/MissionHudBar.vue'

const DashboardView = defineAsyncComponent(
  () => import('@/components/dashboard/DashboardView.vue')
)
const AgentArenaView = defineAsyncComponent(
  () => import('@/components/arena/AgentArenaView.vue')
)
const StrategyLabView = defineAsyncComponent(
  () => import('@/components/strategy/StrategyLabView.vue')
)
const AgentWorkshopView = defineAsyncComponent(
  () => import('@/components/workshop/AgentWorkshopView.vue')
)
const DiscoveryView = defineAsyncComponent(
  () => import('@/components/discovery/DiscoveryView.vue')
)
const ArchitectureStudio = defineAsyncComponent(
  () => import('@/components/architecture/ArchitectureStudio.vue')
)
const DecompositionLab = defineAsyncComponent(
  () => import('@/components/decomposition/DecompositionLab.vue')
)
const SchedulerLab = defineAsyncComponent(
  () => import('@/components/scheduler/SchedulerLab.vue')
)
const ExecutionVisualizer = defineAsyncComponent(
  () => import('@/components/execution/ExecutionVisualizer.vue')
)
const EvaluationLab = defineAsyncComponent(
  () => import('@/components/evaluation/EvaluationLab.vue')
)
const PersistentExecutionLab = defineAsyncComponent(
  () => import('@/components/persistent/PersistentExecutionLab.vue')
)
const LearningMode = defineAsyncComponent(
  () => import('@/components/learning/LearningMode.vue')
)

const CommandPalette = defineAsyncComponent(
  () => import('@/components/shell/CommandPalette.vue')
)
const InspectorDrawer = defineAsyncComponent(
  () => import('@/components/inspector/InspectorDrawer.vue')
)
const SettingsDrawer = defineAsyncComponent(
  () => import('@/components/shell/SettingsDrawer.vue')
)

const store = createLabStore()
const persistentStore = createPersistentStore(store)
const playgroundStore = createPlaygroundStore(store)

provide(LAB_STORE_KEY, store)
provide(PERSISTENT_STORE_KEY, persistentStore)
provide(PLAYGROUND_STORE_KEY, playgroundStore)

const paletteLoaded = ref(false)
const inspectorLoaded = ref(false)
const settingsLoaded = ref(false)

watch(
  () => playgroundStore.commandPaletteOpen,
  (isOpen) => {
    if (isOpen) paletteLoaded.value = true
  },
  { immediate: true }
)

watch(
  () => store.inspectorOpen,
  (isOpen) => {
    if (isOpen) inspectorLoaded.value = true
  },
  { immediate: true }
)

watch(
  () => store.settingsOpen,
  (isOpen) => {
    if (isOpen) settingsLoaded.value = true
  },
  { immediate: true }
)

function onGlobalShortcut(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    playgroundStore.setCommandPaletteOpen(!playgroundStore.commandPaletteOpen)
  }
}

onMounted(() => {
  window.addEventListener('keydown', onGlobalShortcut)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onGlobalShortcut)
})
</script>

<template>
  <div class="lab-shell">
    <AppSidebar />

    <div class="lab-main-column">
      <AppHeader />
      <MissionHudBar />

      <main class="lab-workspace">
        <DashboardView v-if="store.activeModule === 'dashboard'" />
        <AgentArenaView v-else-if="store.activeModule === 'arena'" />
        <StrategyLabView v-else-if="store.activeModule === 'strategy'" />
        <AgentWorkshopView v-else-if="store.activeModule === 'workshop'" />
        <DiscoveryView v-else-if="store.activeModule === 'discovery'" />
        <ArchitectureStudio v-else-if="store.activeModule === 'architecture'" />
        <DecompositionLab v-else-if="store.activeModule === 'decomposition'" />
        <SchedulerLab v-else-if="store.activeModule === 'scheduler'" />
        <ExecutionVisualizer v-else-if="store.activeModule === 'execution'" />
        <EvaluationLab v-else-if="store.activeModule === 'evaluation'" />
        <PersistentExecutionLab v-else-if="store.activeModule === 'persistent'" />
        <LearningMode v-else-if="store.activeModule === 'learning'" />
      </main>
    </div>

    <CommandPalette v-if="paletteLoaded" />
    <InspectorDrawer v-if="inspectorLoaded" />
    <SettingsDrawer v-if="settingsLoaded" />
  </div>
</template>

<style scoped>
.lab-shell {
  display: flex;
  flex-direction: row;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

.lab-main-column {
  flex: 1;
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.lab-workspace {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
</style>
