<script setup lang="ts">
import { computed } from 'vue'
import {
  LayoutGrid,
  Users,
  GitCompareArrows,
  Bot,
  Compass,
  Layers,
  GitBranch,
  Workflow,
  Activity,
  CheckSquare,
  RefreshCw,
  BookOpen,
  Trophy,
  Award,
  GraduationCap,
} from 'lucide-vue-next'
import { useLabStore, usePlaygroundStore, type AppModuleId } from '@/contracts'

const labStore = useLabStore()
const pStore = usePlaygroundStore()

interface NavItem {
  id: AppModuleId
  label: string
  sublabel?: string
  icon: unknown
}

const PLAYGROUND_NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', sublabel: '总览', icon: LayoutGrid },
  { id: 'arena', label: 'Agent Arena', sublabel: '竞技场', icon: Users },
  { id: 'strategy', label: 'Strategy Lab', sublabel: '策略实验', icon: GitCompareArrows },
  { id: 'workshop', label: 'Agent Workshop', sublabel: '角色工坊', icon: Bot },
  { id: 'discovery', label: 'Discovery', sublabel: '探索中心', icon: Compass },
]

const ENGINEERING_NAV: NavItem[] = [
  { id: 'architecture', label: '架构学习', icon: Layers },
  { id: 'decomposition', label: '任务拆解', icon: GitBranch },
  { id: 'scheduler', label: '智能调度', icon: Workflow },
  { id: 'execution', label: '执行可视化', icon: Activity },
  { id: 'evaluation', label: '结果评估', icon: CheckSquare },
  { id: 'persistent', label: '持续执行', icon: RefreshCw },
  { id: 'learning', label: '学习模式', icon: BookOpen },
]

const collapsed = computed(() => pStore.sidebarCollapsed)

const challengesDone = computed(
  () => pStore.challenges.filter((c) => c.completed).length
)
const achievementsUnlocked = computed(
  () => pStore.achievements.filter((a) => a.unlocked).length
)
const missionsDone = computed(() => labStore.completedMissionIds.length)
const missionsTotal = computed(() => labStore.missions.length)
</script>

<template>
  <aside
    class="studio-sidebar"
    :class="{ 'is-collapsed': collapsed }"
    aria-label="主导航栏"
  >
    <!-- Brand Lockup -->
    <button
      type="button"
      class="sidebar-brand"
      title="返回 Dashboard 总览"
      @click="labStore.setActiveModule('dashboard')"
    >
      <svg
        class="brand-mark"
        viewBox="0 0 28 28"
        width="26"
        height="26"
        fill="none"
        aria-hidden="true"
      >
        <rect
          x="1"
          y="1"
          width="26"
          height="26"
          rx="7"
          fill="var(--bg-surface)"
          stroke="var(--border-button)"
          stroke-width="1.2"
        />
        <path
          d="M7.5 14H12.5M12.5 14L17 9.5H20.5M12.5 14L17 18.5H20.5"
          stroke="var(--accent-primary)"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
        <circle cx="7" cy="14" r="2.1" fill="var(--ink-primary)" />
        <circle cx="20.8" cy="9.5" r="2.1" fill="var(--agent-researcher)" />
        <circle cx="20.8" cy="18.5" r="2.1" fill="var(--agent-executor)" />
      </svg>

      <div v-if="!collapsed" class="brand-text">
        <span class="brand-title">Orchestration Lab</span>
        <span class="brand-kicker">PLAYGROUND</span>
      </div>
    </button>

    <!-- Scrollable Navigation Groups -->
    <nav class="sidebar-nav" aria-label="实验模块导航">
      <div class="nav-group">
        <div v-if="!collapsed" class="nav-group-label">
          <span>PLAYGROUND</span>
          <span class="nav-group-cn">探索实验</span>
        </div>

        <button
          v-for="item in PLAYGROUND_NAV"
          :key="item.id"
          type="button"
          class="nav-item"
          :class="{ 'is-active': labStore.activeModule === item.id }"
          :data-module="item.id"
          :title="collapsed ? `${item.label} ${item.sublabel ?? ''}`.trim() : undefined"
          :aria-current="labStore.activeModule === item.id ? 'page' : undefined"
          @click="labStore.setActiveModule(item.id)"
        >
          <component :is="item.icon" :size="15" class="nav-icon" />
          <span v-if="!collapsed" class="nav-label">{{ item.label }}</span>
          <span v-if="!collapsed && item.sublabel" class="nav-sublabel">
            {{ item.sublabel }}
          </span>
        </button>
      </div>

      <div class="nav-divider" />

      <div class="nav-group">
        <div v-if="!collapsed" class="nav-group-label">
          <span>ENGINEERING LABS</span>
          <span class="nav-group-cn">工程实验室</span>
        </div>

        <button
          v-for="item in ENGINEERING_NAV"
          :key="item.id"
          type="button"
          class="nav-item"
          :class="{ 'is-active': labStore.activeModule === item.id }"
          :data-module="item.id"
          :title="collapsed ? item.label : undefined"
          :aria-current="labStore.activeModule === item.id ? 'page' : undefined"
          @click="labStore.setActiveModule(item.id)"
        >
          <component :is="item.icon" :size="15" class="nav-icon" />
          <span v-if="!collapsed" class="nav-label">{{ item.label }}</span>
        </button>
      </div>
    </nav>

    <!-- Compact Studio Footer -->
    <div class="sidebar-footer">
      <button
        type="button"
        class="footer-stat-btn"
        :title="`挑战 ${challengesDone}/${pStore.challenges.length} · 成就 ${achievementsUnlocked}/${pStore.achievements.length}`"
        @click="labStore.setActiveModule('discovery')"
      >
        <div class="footer-stat-pair">
          <Trophy :size="13" class="stat-icon-amber" />
          <span v-if="!collapsed" class="footer-stat-text">挑战</span>
          <span v-if="!collapsed" class="mono-num footer-stat-val">
            {{ challengesDone }}/{{ pStore.challenges.length }}
          </span>
        </div>
        <div v-if="!collapsed" class="footer-stat-pair">
          <Award :size="13" class="stat-icon-accent" />
          <span class="mono-num footer-stat-val">
            {{ achievementsUnlocked }}/{{ pStore.achievements.length }}
          </span>
        </div>
      </button>

      <button
        type="button"
        class="footer-stat-btn"
        :title="`学习任务 ${missionsDone}/${missionsTotal}`"
        @click="labStore.setActiveModule('learning')"
      >
        <div class="footer-stat-pair">
          <GraduationCap :size="13" class="stat-icon-green" />
          <span v-if="!collapsed" class="footer-stat-text">学习任务</span>
        </div>
        <span v-if="!collapsed" class="mono-num footer-stat-val">
          {{ missionsDone }}/{{ missionsTotal }}
        </span>
      </button>
    </div>
  </aside>
</template>

<style scoped>
.studio-sidebar {
  width: 216px;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background-color: var(--bg-panel);
  border-right: 1px solid var(--border-subtle);
  overflow: hidden;
  flex-shrink: 0;
  transition: width var(--transition-base);
}

.studio-sidebar.is-collapsed {
  width: 56px;
}

.sidebar-brand {
  height: 48px;
  min-height: 48px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 12px;
  border: none;
  border-bottom: 1px solid var(--border-subtle);
  background: transparent;
  text-align: left;
  flex-shrink: 0;
}

.studio-sidebar.is-collapsed .sidebar-brand {
  justify-content: center;
  padding: 0;
}

.brand-mark {
  flex-shrink: 0;
}

.brand-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.15;
}

.brand-title {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.brand-kicker {
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: var(--accent-primary);
  margin-top: 2px;
}

.sidebar-nav {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 10px 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.nav-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.nav-group-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px 6px;
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.06em;
  color: var(--ink-muted);
}

.nav-group-cn {
  font-family: var(--font-sans);
  font-weight: 500;
  letter-spacing: 0;
}

.nav-divider {
  height: 1px;
  background-color: var(--border-subtle);
  margin: 4px 6px;
}

.nav-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 32px;
  padding: 0 9px;
  border-radius: var(--radius-control);
  border: 1px solid transparent;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
  text-align: left;
  white-space: nowrap;
  transition:
    background-color var(--transition-fast),
    color var(--transition-fast),
    border-color var(--transition-fast);
}

.studio-sidebar.is-collapsed .nav-item {
  justify-content: center;
  padding: 0;
}

.nav-item:hover {
  background-color: var(--bg-active);
  color: var(--ink-primary);
}

.nav-item.is-active {
  background-color: var(--bg-surface);
  border-color: var(--border-subtle);
  color: var(--ink-primary);
  font-weight: 600;
  box-shadow: var(--shadow-card);
}

.nav-item.is-active::before {
  content: '';
  position: absolute;
  left: -1px;
  top: 6px;
  bottom: 6px;
  width: 3px;
  border-radius: 0 2px 2px 0;
  background-color: var(--accent-primary);
}

.nav-icon {
  flex-shrink: 0;
  color: var(--ink-muted);
}

.nav-item:hover .nav-icon {
  color: var(--ink-primary);
}

.nav-item.is-active .nav-icon {
  color: var(--accent-primary);
}

.nav-label {
  overflow: hidden;
  text-overflow: ellipsis;
}

.nav-sublabel {
  margin-left: auto;
  font-size: 11px;
  font-weight: 400;
  color: var(--ink-muted);
}

.nav-item.is-active .nav-sublabel {
  color: var(--ink-secondary);
}

.sidebar-footer {
  flex-shrink: 0;
  border-top: 1px solid var(--border-subtle);
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  background-color: var(--bg-panel);
}

.footer-stat-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  height: 29px;
  padding: 0 8px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  color: var(--ink-secondary);
  font-size: 11.5px;
  font-weight: 500;
  transition:
    border-color var(--transition-fast),
    background-color var(--transition-fast),
    color var(--transition-fast);
}

.studio-sidebar.is-collapsed .footer-stat-btn {
  justify-content: center;
  padding: 0;
}

.footer-stat-btn:hover {
  border-color: var(--border-active);
  color: var(--ink-primary);
}

.footer-stat-pair {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.footer-stat-text {
  color: var(--ink-secondary);
}

.footer-stat-val {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-primary);
}

.stat-icon-amber {
  color: var(--agent-judge);
  flex-shrink: 0;
}

.stat-icon-accent {
  color: var(--accent-primary);
  flex-shrink: 0;
}

.stat-icon-green {
  color: var(--status-completed);
  flex-shrink: 0;
}

@media (max-width: 1360px) {
  .studio-sidebar {
    width: 196px;
  }

  .studio-sidebar.is-collapsed {
    width: 56px;
  }

  .nav-sublabel {
    display: none;
  }
}
</style>
