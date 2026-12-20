<script setup lang="ts">
import { computed } from 'vue'
import { FileCode2, SlidersHorizontal, CheckCircle2 } from 'lucide-vue-next'
import { useLabStore, type AppModuleId } from '@/contracts'

const store = useLabStore()

const MODULES: Array<{ id: AppModuleId; label: string }> = [
  { id: 'architecture', label: '架构学习' },
  { id: 'decomposition', label: '任务拆解' },
  { id: 'scheduler', label: '智能调度' },
  { id: 'execution', label: '执行可视化' },
  { id: 'evaluation', label: '结果评估' },
  { id: 'persistent', label: '持续执行' },
  { id: 'learning', label: '学习模式' },
]

const isLive = computed(() => store.engineKind === 'live-backend')
const completedCount = computed(() => store.completedMissionIds.length)
const totalMissions = computed(() => store.missions.length)
</script>

<template>
  <header class="app-header">
    <div class="header-brand">
      <svg
        class="brand-mark"
        viewBox="0 0 28 28"
        width="24"
        height="24"
        fill="none"
        aria-hidden="true"
      >
        <rect
          x="1"
          y="1"
          width="26"
          height="26"
          rx="5"
          fill="#171B24"
          stroke="#2C3444"
          stroke-width="1.2"
        />
        <path
          d="M7.5 14H12.5M12.5 14L17 9.5H20.5M12.5 14L17 18.5H20.5"
          stroke="#3B82A6"
          stroke-width="1.6"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
        <circle cx="7" cy="14" r="2" fill="#ECEFF4" />
        <circle cx="20.8" cy="9.5" r="2" fill="#5CA4C9" />
        <circle cx="20.8" cy="18.5" r="2" fill="#49946F" />
      </svg>
      <span class="brand-name">Agent Orchestration Lab</span>
    </div>

    <nav class="header-nav" aria-label="实验模块导航">
      <button
        v-for="mod in MODULES"
        :key="mod.id"
        type="button"
        class="nav-tab"
        :class="{ 'is-active': store.activeModule === mod.id }"
        :data-module="mod.id"
        :aria-current="store.activeModule === mod.id ? 'page' : undefined"
        @click="store.setActiveModule(mod.id)"
      >
        {{ mod.label }}
      </button>
    </nav>

    <div class="header-controls">
      <button
        type="button"
        class="progress-pill"
        title="查看学习任务进度"
        @click="store.setActiveModule('learning')"
      >
        <CheckCircle2 :size="13" class="progress-icon" />
        <span>任务进度</span>
        <span class="mono-num progress-ratio">{{ completedCount }}/{{ totalMissions }}</span>
      </button>

      <button
        type="button"
        class="mode-badge"
        :class="isLive ? 'is-live' : 'is-mock'"
        data-testid="engine-mode-badge"
        title="点击管理运行引擎与后端连接"
        @click="store.setSettingsOpen(true)"
      >
        <span class="mode-dot" aria-hidden="true" />
        <span class="mode-label">{{ isLive ? 'Live FastAPI + LangGraph' : 'Mock Engine' }}</span>
      </button>

      <button
        type="button"
        class="header-action"
        :class="{ 'is-active': store.inspectorOpen }"
        data-testid="open-inspector-btn"
        @click="store.setInspectorOpen(!store.inspectorOpen)"
      >
        <FileCode2 :size="14" />
        <span>检查抽屉</span>
      </button>

      <button
        type="button"
        class="header-action"
        :class="{ 'is-active': store.settingsOpen }"
        data-testid="open-settings-btn"
        @click="store.setSettingsOpen(!store.settingsOpen)"
      >
        <SlidersHorizontal :size="14" />
        <span>设置</span>
      </button>
    </div>
  </header>
</template>

<style scoped>
.app-header {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 16px;
  height: var(--header-height);
  min-height: var(--header-height);
  padding: 0 16px;
  background-color: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
  z-index: 40;
}

.header-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.brand-mark {
  flex-shrink: 0;
}

.brand-name {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--ink-primary);
  white-space: nowrap;
}

.header-nav {
  display: flex;
  align-items: stretch;
  justify-content: center;
  gap: 4px;
  height: 100%;
  overflow-x: auto;
  scrollbar-width: none;
}

.header-nav::-webkit-scrollbar {
  display: none;
}

.nav-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  padding: 0 12px;
  height: 100%;
  border: none;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  transition: color var(--transition-fast);
}

.nav-tab:hover {
  color: var(--ink-primary);
}

.nav-tab.is-active {
  color: var(--ink-primary);
}

.nav-tab.is-active::after {
  content: '';
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: 0;
  height: 2px;
  background-color: var(--accent-primary);
}

.header-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.progress-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 9px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  transition:
    border-color var(--transition-fast),
    color var(--transition-fast),
    background-color var(--transition-fast);
}

.progress-pill:hover {
  border-color: var(--border-active);
  color: var(--ink-primary);
  background-color: var(--bg-active);
}

.progress-icon {
  color: var(--status-completed);
  flex-shrink: 0;
}

.progress-ratio {
  color: var(--ink-primary);
  font-weight: 600;
}

.mode-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 9px;
  border-radius: var(--radius-control);
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  transition: opacity var(--transition-fast);
}

.mode-badge:hover {
  opacity: 0.9;
}

.mode-badge.is-mock {
  background-color: var(--status-ready-tint);
  border: 1px solid color-mix(in srgb, var(--status-ready) 40%, transparent);
  color: var(--status-ready);
}

.mode-badge.is-live {
  background-color: var(--status-completed-tint);
  border: 1px solid color-mix(in srgb, var(--status-completed) 42%, transparent);
  color: var(--status-completed);
}

.mode-dot {
  width: 6px;
  height: 6px;
  border-radius: var(--radius-full);
  background-color: currentColor;
  flex-shrink: 0;
}

.header-action {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-button);
  background-color: var(--bg-surface);
  color: var(--ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
  white-space: nowrap;
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast),
    color var(--transition-fast);
}

.header-action:hover,
.header-action.is-active {
  background-color: var(--bg-active);
  border-color: var(--border-active);
  color: var(--ink-primary);
}

.header-action.is-active {
  border-color: var(--accent-border);
  background-color: var(--accent-tint);
  color: var(--ink-primary);
}

@media (max-width: 1380px) {
  .app-header {
    gap: 8px;
    padding: 0 10px;
  }

  .brand-name {
    font-size: 13px;
  }

  .header-nav {
    gap: 2px;
  }

  .nav-tab {
    padding: 0 8px;
    font-size: 12.5px;
  }

  .header-controls {
    gap: 5px;
  }

  .progress-pill,
  .mode-badge,
  .header-action {
    padding: 0 7px;
    font-size: 11.5px;
  }
}

@media (max-width: 1180px) {
  .brand-name {
    display: none;
  }
}

@media (max-width: 960px) {
  .app-header {
    grid-template-columns: 1fr;
    height: auto;
    padding: 8px 12px;
    gap: 8px;
  }

  .header-brand {
    justify-content: space-between;
  }

  .brand-name {
    display: inline;
  }

  .header-nav {
    justify-content: flex-start;
    height: 36px;
    border-top: 1px solid var(--border-subtle);
    border-bottom: 1px solid var(--border-subtle);
  }

  .nav-tab {
    min-height: 36px;
    padding: 0 10px;
  }

  .header-controls {
    flex-wrap: wrap;
    gap: 6px;
  }

  .header-action,
  .progress-pill,
  .mode-badge {
    min-height: 36px;
  }
}
</style>
