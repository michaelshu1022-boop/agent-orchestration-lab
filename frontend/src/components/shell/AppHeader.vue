<script setup lang="ts">
import { computed } from 'vue'
import {
  FileCode2,
  SlidersHorizontal,
  Search,
  Sun,
  Moon,
  Volume2,
  VolumeX,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-vue-next'
import { useLabStore, usePlaygroundStore, type AppModuleId } from '@/contracts'

const store = useLabStore()
const pStore = usePlaygroundStore()

const MODULE_META: Record<
  AppModuleId,
  { title: string; subtitle: string; category: string }
> = {
  dashboard: {
    title: 'Dashboard',
    subtitle: '多智能体实验总览与快捷入口',
    category: 'Playground',
  },
  arena: {
    title: 'Agent Arena',
    subtitle: '组建团队并实时观察协作、辩论与竞争',
    category: 'Playground',
  },
  strategy: {
    title: 'Strategy Lab',
    subtitle: '六种编排策略横向对比与 What-if 模拟',
    category: 'Playground',
  },
  workshop: {
    title: 'Agent Workshop',
    subtitle: '角色化定制 Agent 能力、记忆与行为',
    category: 'Playground',
  },
  discovery: {
    title: 'Discovery',
    subtitle: '精选实验、挑战任务、成就与收藏夹',
    category: 'Playground',
  },
  architecture: {
    title: '架构学习',
    subtitle: 'LangGraph 七节点核心编排流水线',
    category: 'Engineering',
  },
  decomposition: {
    title: '任务拆解',
    subtitle: '结构化 Pydantic 拆解与交互式 DAG 编排',
    category: 'Engineering',
  },
  scheduler: {
    title: '智能调度',
    subtitle: 'Agent 能力路由、并行批次与节拍控制',
    category: 'Engineering',
  },
  execution: {
    title: '执行可视化',
    subtitle: '事件驱动的任务包流转与节点 I/O 监测',
    category: 'Engineering',
  },
  evaluation: {
    title: '结果评估',
    subtitle: '多维核验、失败注入与动态重规划闭环',
    category: 'Engineering',
  },
  persistent: {
    title: '持续执行',
    subtitle: '长周期规划执行循环、检查点恢复与人工审批',
    category: 'Engineering',
  },
  learning: {
    title: '学习模式',
    subtitle: '循序渐进的十项编排工程实操任务',
    category: 'Engineering',
  },
}

const currentMeta = computed(
  () => MODULE_META[store.activeModule] ?? MODULE_META.dashboard
)
const isLive = computed(() => store.engineKind === 'live-backend')
const isDark = computed(() => pStore.theme === 'dark')
</script>

<template>
  <header class="app-header">
    <div class="header-left">
      <button
        type="button"
        class="icon-toggle"
        data-testid="sidebar-toggle-btn"
        :title="pStore.sidebarCollapsed ? '展开侧边栏' : '折叠侧边栏'"
        :aria-label="pStore.sidebarCollapsed ? '展开侧边栏' : '折叠侧边栏'"
        @click="pStore.setSidebarCollapsed(!pStore.sidebarCollapsed)"
      >
        <PanelLeftOpen v-if="pStore.sidebarCollapsed" :size="15" />
        <PanelLeftClose v-else :size="15" />
      </button>

      <div class="module-breadcrumb">
        <span class="category-chip">{{ currentMeta.category }}</span>
        <span class="crumb-sep" aria-hidden="true">/</span>
        <strong class="module-title">{{ currentMeta.title }}</strong>
        <span class="module-subtitle">{{ currentMeta.subtitle }}</span>
      </div>
    </div>

    <div class="header-right">
      <button
        type="button"
        class="command-trigger"
        data-testid="open-command-palette-btn"
        title="打开命令面板 (⌘K / Ctrl+K)"
        @click="pStore.setCommandPaletteOpen(true)"
      >
        <Search :size="13" class="cmd-icon" />
        <span class="cmd-placeholder">快速跳转 / 启动实验</span>
        <kbd class="studio-kbd">⌘K</kbd>
      </button>

      <button
        type="button"
        class="header-action"
        data-testid="theme-toggle-btn"
        :title="isDark ? '切换为浅色工作室主题' : '切换为深色工作室主题'"
        @click="pStore.toggleTheme()"
      >
        <Sun v-if="isDark" :size="14" />
        <Moon v-else :size="14" />
        <span>{{ isDark ? '深色' : '浅色' }}</span>
      </button>

      <button
        type="button"
        class="header-action sound-toggle"
        :class="{ 'is-active': pStore.soundEnabled }"
        data-testid="sound-toggle-btn"
        title="交互提示音（默认静音）"
        :aria-label="pStore.soundEnabled ? '关闭交互提示音' : '开启交互提示音'"
        :aria-pressed="pStore.soundEnabled"
        @click="pStore.toggleSound()"
      >
        <Volume2 v-if="pStore.soundEnabled" :size="14" />
        <VolumeX v-else :size="14" />
        <span class="sound-label">{{ pStore.soundEnabled ? '音效' : '静音' }}</span>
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
        <span class="mode-label">{{
          isLive ? 'Live FastAPI + LangGraph' : 'Mock Engine'
        }}</span>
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
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  height: 48px;
  min-height: 48px;
  padding: 0 14px;
  background-color: var(--bg-surface);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
  z-index: 30;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.icon-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-canvas);
  color: var(--ink-secondary);
  flex-shrink: 0;
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast),
    color var(--transition-fast);
}

.icon-toggle:hover {
  background-color: var(--bg-active);
  border-color: var(--border-active);
  color: var(--ink-primary);
}

.module-breadcrumb {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.category-chip {
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  color: var(--ink-muted);
  white-space: nowrap;
}

.crumb-sep {
  color: var(--border-active);
  font-size: 12px;
}

.module-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
  white-space: nowrap;
}

.module-subtitle {
  font-size: 12px;
  color: var(--ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-shrink: 0;
}

.command-trigger {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  padding: 0 8px 0 10px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-button);
  background-color: var(--bg-canvas);
  color: var(--ink-secondary);
  font-size: 12px;
  white-space: nowrap;
  transition:
    border-color var(--transition-fast),
    background-color var(--transition-fast),
    color var(--transition-fast);
}

.command-trigger:hover {
  border-color: var(--border-active);
  background-color: var(--bg-surface);
  color: var(--ink-primary);
}

.cmd-icon {
  color: var(--ink-muted);
  flex-shrink: 0;
}

.mode-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 9px;
  border-radius: var(--radius-control);
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  transition: opacity var(--transition-fast);
}

.mode-badge:hover {
  opacity: 0.88;
}

.mode-badge.is-mock {
  background-color: var(--status-ready-tint);
  border: 1px solid color-mix(in srgb, var(--status-ready) 34%, transparent);
  color: var(--status-ready);
}

.mode-badge.is-live {
  background-color: var(--status-completed-tint);
  border: 1px solid color-mix(in srgb, var(--status-completed) 38%, transparent);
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
  height: 30px;
  padding: 0 10px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-button);
  background-color: var(--bg-surface);
  color: var(--ink-secondary);
  font-size: 12px;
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
  color: var(--accent-primary);
}

@media (max-width: 1360px) {
  .module-subtitle {
    display: none;
  }

  .sound-label {
    display: none;
  }

  .sound-toggle {
    padding: 0 7px;
  }

  .cmd-placeholder {
    max-width: 102px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}
</style>
