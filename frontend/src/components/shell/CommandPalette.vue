<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { gsap } from 'gsap'
import {
  Search,
  ArrowRight,
  Users,
  Trophy,
  Zap,
  Compass,
  Sun,
  Moon,
  FileCode2,
  SlidersHorizontal,
} from 'lucide-vue-next'
import { useLabStore, usePlaygroundStore, type AppModuleId } from '@/contracts'

const labStore = useLabStore()
const pStore = usePlaygroundStore()

interface PaletteItem {
  id: string
  group: '模块导航' | 'Agent Team' | '挑战任务' | '快捷操作'
  title: string
  subtitle: string
  keywords: string
  badge?: string
  icon: 'nav' | 'team' | 'challenge' | 'action' | 'theme' | 'inspector' | 'settings'
  run: () => void
}

const query = ref('')
const activeIndex = ref(0)
const inputRef = ref<HTMLInputElement | null>(null)
const modalRef = ref<HTMLElement | null>(null)
let mm: gsap.MatchMedia | null = null

const MODULE_ENTRIES: Array<{ id: AppModuleId; title: string; subtitle: string; keywords: string }> = [
  { id: 'dashboard', title: 'Dashboard · 实验室总览', subtitle: '欢迎首页、角色阵容、近期实验与精选挑战', keywords: 'home overview dashboard 总览 首页' },
  { id: 'arena', title: 'Agent Arena · 智能体竞技场', subtitle: '协作、辩论、竞争与层级团队实时模拟', keywords: 'arena team live simulation debate 竞技场 协作 辩论' },
  { id: 'strategy', title: 'Strategy Lab · 策略实验室', subtitle: 'Sequential / Parallel / Debate / Swarm 对比与 What-if', keywords: 'strategy compare benchmark what-if 策略 对比' },
  { id: 'workshop', title: 'Agent Workshop · 角色工坊', subtitle: '五步角色创建式 Agent 配置与收藏', keywords: 'workshop create agent profile 工坊 创建' },
  { id: 'discovery', title: 'Discovery · 探索中心', subtitle: '精选实验、挑战系统、成就与个人收藏', keywords: 'discovery challenge achievement collection 探索 挑战 成就' },
  { id: 'architecture', title: '架构学习 · Architecture Studio', subtitle: 'LangGraph 七节点核心编排架构与演练', keywords: 'architecture langgraph planner router 架构' },
  { id: 'decomposition', title: '任务拆解 · Task Decomposition', subtitle: 'Pydantic JSON 与交互式 SVG DAG 画布', keywords: 'decomposition dag workflow json 拆解 工作流' },
  { id: 'scheduler', title: '智能调度 · Smart Scheduler', subtitle: '路由策略、并发批次与单步调度', keywords: 'scheduler routing parallel step 调度 路由' },
  { id: 'execution', title: '执行可视化 · Execution Visualizer', subtitle: '实时任务包动画与节点 I/O 检查', keywords: 'execution visualizer timeline tokens 执行' },
  { id: 'evaluation', title: '结果评估 · Evaluation Lab', subtitle: '多维评估、失败注入与动态重规划', keywords: 'evaluation aggregation replan retry 评估 重规划' },
  { id: 'persistent', title: '持续执行 · Persistent Execution Lab', subtitle: '长周期循环、Checkpoint 恢复与人工审批', keywords: 'persistent loop checkpoint approval 持续执行 审批' },
  { id: 'learning', title: '学习模式 · Guided Learning', subtitle: '十项渐进式编排工程实操任务', keywords: 'learning missions guide 学习 任务' },
]

const allItems = computed<PaletteItem[]>(() => {
  const navItems: PaletteItem[] = MODULE_ENTRIES.map((m) => ({
    id: `nav-${m.id}`,
    group: '模块导航',
    title: m.title,
    subtitle: m.subtitle,
    keywords: `${m.title} ${m.subtitle} ${m.keywords}`,
    badge: m.id,
    icon: 'nav',
    run: () => {
      labStore.setActiveModule(m.id)
      close()
    },
  }))

  const teamItems: PaletteItem[] = pStore.teams.map((t) => ({
    id: `team-${t.id}`,
    group: 'Agent Team',
    title: t.name,
    subtitle: `${t.mode} · ${t.member_ids.length} 位成员 — ${t.description}`,
    keywords: `${t.name} ${t.mode} ${t.description} team 团队`,
    badge: t.mode,
    icon: 'team',
    run: () => {
      pStore.selectTeam(t.id)
      labStore.setActiveModule('arena')
      close()
    },
  }))

  const challengeItems: PaletteItem[] = pStore.challenges.map((c) => ({
    id: `challenge-${c.id}`,
    group: '挑战任务',
    title: c.title,
    subtitle: c.objective,
    keywords: `${c.title} ${c.description} ${c.objective} challenge 挑战`,
    badge: c.completed ? '已完成' : c.category === 'daily' ? '每日' : '阶段',
    icon: 'challenge',
    run: () => {
      pStore.launchChallenge(c.id)
      close()
    },
  }))

  const actionItems: PaletteItem[] = [
    {
      id: 'act-toggle-theme',
      group: '快捷操作',
      title: pStore.theme === 'dark' ? '切换为浅色工作室主题' : '切换为深色工作室主题',
      subtitle: '立即切换全局 Light / Dark Studio 主题并本地保存',
      keywords: 'theme light dark 主题 浅色 深色',
      badge: pStore.theme === 'dark' ? 'Light' : 'Dark',
      icon: 'theme',
      run: () => {
        pStore.toggleTheme()
        close()
      },
    },
    {
      id: 'act-new-agent',
      group: '快捷操作',
      title: '新建自定义 Agent',
      subtitle: '前往 Agent Workshop 创建具备独立性格与技能的角色',
      keywords: 'create agent workshop 新建 角色',
      icon: 'action',
      run: () => {
        labStore.setActiveModule('workshop')
        close()
      },
    },
    {
      id: 'act-strategy-compare',
      group: '快捷操作',
      title: '运行策略对比实验',
      subtitle: '进入 Strategy Lab 并排比较多种编排策略的真实耗时与 Token',
      keywords: 'strategy compare benchmark 策略 对比 运行',
      icon: 'action',
      run: () => {
        labStore.setActiveModule('strategy')
        close()
      },
    },
    {
      id: 'act-inspector',
      group: '快捷操作',
      title: '打开检查抽屉（日志与源码）',
      subtitle: '查看实时事件日志与仓库真实 Python 后端源码',
      keywords: 'inspector logs source 检查 日志 源码',
      icon: 'inspector',
      run: () => {
        labStore.setInspectorOpen(true)
        close()
      },
    },
    {
      id: 'act-settings',
      group: '快捷操作',
      title: '打开设置抽屉（连接后端 / Seed）',
      subtitle: '管理 Mock Engine / Live FastAPI + LangGraph 连接配置',
      keywords: 'settings backend seed 设置 后端',
      icon: 'settings',
      run: () => {
        labStore.setSettingsOpen(true)
        close()
      },
    },
  ]

  return [...actionItems, ...navItems, ...teamItems, ...challengeItems]
})

const filteredItems = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return allItems.value.slice(0, 18)
  return allItems.value.filter((item) => item.keywords.toLowerCase().includes(q))
})

const groupedItems = computed(() => {
  const map = new Map<PaletteItem['group'], Array<{ item: PaletteItem; flatIndex: number }>>()
  filteredItems.value.forEach((item, idx) => {
    const list = map.get(item.group) ?? []
    list.push({ item, flatIndex: idx })
    map.set(item.group, list)
  })
  return Array.from(map.entries())
})

function close() {
  pStore.setCommandPaletteOpen(false)
}

function executeIndex(idx: number) {
  const target = filteredItems.value[idx]
  if (target) target.run()
}

function onGlobalKeydown(e: KeyboardEvent) {
  if (!pStore.commandPaletteOpen) return

  if (e.key === 'Escape') {
    e.preventDefault()
    close()
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    if (filteredItems.value.length > 0) {
      activeIndex.value = (activeIndex.value + 1) % filteredItems.value.length
    }
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    if (filteredItems.value.length > 0) {
      activeIndex.value =
        (activeIndex.value - 1 + filteredItems.value.length) %
        filteredItems.value.length
    }
  } else if (e.key === 'Enter') {
    e.preventDefault()
    executeIndex(activeIndex.value)
  }
}

watch(query, () => {
  activeIndex.value = 0
})

watch(
  () => pStore.commandPaletteOpen,
  async (isOpen) => {
    if (!isOpen) return
    query.value = ''
    activeIndex.value = 0
    await nextTick()
    inputRef.value?.focus()
    if (!modalRef.value) return
    mm?.revert()
    mm = gsap.matchMedia()
    mm.add(
      { reduce: '(prefers-reduced-motion: reduce)' },
      (context) => {
        const reduce = context.conditions?.reduce ?? false
        gsap.fromTo(
          modalRef.value,
          { autoAlpha: 0, y: reduce ? 0 : -10, scale: reduce ? 1 : 0.985 },
          { autoAlpha: 1, y: 0, scale: 1, duration: reduce ? 0 : 0.16, ease: 'power2.out' }
        )
      },
      modalRef.value
    )
  },
  { immediate: true }
)

onMounted(() => {
  window.addEventListener('keydown', onGlobalKeydown)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onGlobalKeydown)
  mm?.revert()
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="pStore.commandPaletteOpen"
      class="palette-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="命令面板"
      data-testid="command-palette-modal"
      @click.self="close"
    >
      <div ref="modalRef" class="palette-dialog">
        <div class="palette-search-row">
          <Search :size="16" class="search-icon" />
          <input
            ref="inputRef"
            v-model="query"
            type="text"
            class="palette-input"
            placeholder="搜索模块、Agent Team、挑战任务或快捷操作..."
            data-testid="command-palette-input"
          />
          <kbd class="studio-kbd">ESC</kbd>
        </div>

        <div class="palette-results pane-scroll">
          <div v-if="filteredItems.length === 0" class="palette-empty">
            未找到匹配 “{{ query }}” 的模块或操作
          </div>

          <div
            v-for="[groupName, entries] in groupedItems"
            :key="groupName"
            class="palette-group"
          >
            <div class="palette-group-title">{{ groupName }}</div>
            <button
              v-for="{ item, flatIndex } in entries"
              :key="item.id"
              type="button"
              class="palette-row"
              :class="{ 'is-active': activeIndex === flatIndex }"
              @mouseenter="activeIndex = flatIndex"
              @click="executeIndex(flatIndex)"
            >
              <span class="row-icon">
                <Users v-if="item.icon === 'team'" :size="14" />
                <Trophy v-else-if="item.icon === 'challenge'" :size="14" />
                <Sun v-else-if="item.icon === 'theme' && pStore.theme === 'dark'" :size="14" />
                <Moon v-else-if="item.icon === 'theme'" :size="14" />
                <FileCode2 v-else-if="item.icon === 'inspector'" :size="14" />
                <SlidersHorizontal v-else-if="item.icon === 'settings'" :size="14" />
                <Zap v-else-if="item.icon === 'action'" :size="14" />
                <Compass v-else :size="14" />
              </span>

              <div class="row-copy">
                <span class="row-title">{{ item.title }}</span>
                <span class="row-subtitle">{{ item.subtitle }}</span>
              </div>

              <span v-if="item.badge" class="row-badge mono">{{ item.badge }}</span>
              <ArrowRight :size="13" class="row-arrow" />
            </button>
          </div>
        </div>

        <footer class="palette-footer">
          <span><kbd class="studio-kbd">↑</kbd> <kbd class="studio-kbd">↓</kbd> 选择</span>
          <span><kbd class="studio-kbd">↵</kbd> 执行</span>
          <span><kbd class="studio-kbd">⌘K</kbd> 随时唤起</span>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.palette-backdrop {
  position: fixed;
  inset: 0;
  z-index: 260;
  background-color: var(--bg-scrim);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 11vh;
}

.palette-dialog {
  width: min(580px, calc(100vw - 32px));
  max-height: 70vh;
  display: flex;
  flex-direction: column;
  background-color: var(--bg-surface);
  border: 1px solid var(--border-active);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-float);
  overflow: hidden;
}

.palette-search-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.search-icon {
  color: var(--ink-muted);
  flex-shrink: 0;
}

.palette-input {
  flex: 1;
  border: none;
  background: transparent;
  color: var(--ink-primary);
  font-size: 14px;
  outline: none;
}

.palette-input::placeholder {
  color: var(--ink-muted);
}

.palette-results {
  flex: 1;
  min-height: 0;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.palette-empty {
  padding: 28px 16px;
  text-align: center;
  font-size: 13px;
  color: var(--ink-muted);
}

.palette-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.palette-group-title {
  padding: 4px 10px;
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-muted);
  letter-spacing: 0.03em;
}

.palette-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid transparent;
  border-radius: var(--radius-panel);
  background: transparent;
  text-align: left;
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast);
}

.palette-row.is-active {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
}

.row-icon {
  width: 26px;
  height: 26px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ink-secondary);
  flex-shrink: 0;
}

.palette-row.is-active .row-icon {
  color: var(--accent-primary);
  border-color: var(--accent-border);
}

.row-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.row-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.row-subtitle {
  font-size: 11.5px;
  color: var(--ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.row-badge {
  font-size: 10.5px;
  padding: 2px 6px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  color: var(--ink-secondary);
  flex-shrink: 0;
}

.row-arrow {
  color: var(--ink-muted);
  opacity: 0;
  flex-shrink: 0;
  transition: opacity var(--transition-fast);
}

.palette-row.is-active .row-arrow {
  opacity: 1;
  color: var(--accent-primary);
}

.palette-footer {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 8px 14px;
  border-top: 1px solid var(--border-subtle);
  background-color: var(--bg-panel);
  font-size: 11.5px;
  color: var(--ink-muted);
  flex-shrink: 0;
}

.palette-footer span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
</style>
