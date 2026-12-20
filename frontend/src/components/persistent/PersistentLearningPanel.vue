<script setup lang="ts">
import { computed, ref } from 'vue'
import { Copy, Check, FileCode2, Layers, Database } from 'lucide-vue-next'
import { usePersistentStore, type PersistentStage } from '@/contracts'
import LabButton from '@/components/ui/LabButton.vue'
import workflowRaw from '../../../../backend/app/persistent/workflow.py?raw'
import storeRaw from '../../../../backend/app/persistent/store.py?raw'

const pStore = usePersistentStore()
const copied = ref(false)
const showStoreCode = ref(false)

function extractBlock(
  source: string,
  signaturePrefix: string,
  maxLines = 44
): string {
  const lines = source.split('\n')
  const startIdx = lines.findIndex((line) => line.includes(signaturePrefix))
  if (startIdx < 0) return lines.slice(0, maxLines).join('\n')

  const startIndent = lines[startIdx]?.match(/^(\s*)/)?.[1]?.length ?? 0
  const collected: string[] = [lines[startIdx] ?? '']

  for (let i = startIdx + 1; i < lines.length && collected.length < maxLines; i++) {
    const line = lines[i] ?? ''
    const trimmed = line.trim()
    if (
      trimmed.length > 0 &&
      !trimmed.startsWith('#') &&
      (trimmed.startsWith('def ') ||
        trimmed.startsWith('async def ') ||
        trimmed.startsWith('class '))
    ) {
      const indent = line.match(/^(\s*)/)?.[1]?.length ?? 0
      if (indent <= startIndent) break
    }
    collected.push(line)
  }

  // Normalize shared leading indentation for clean display
  const nonEmpty = collected.filter((l) => l.trim().length > 0)
  const minIndent = nonEmpty.reduce((min, l) => {
    const ind = l.match(/^(\s*)/)?.[1]?.length ?? 0
    return Math.min(min, ind)
  }, Infinity)

  const normalized =
    Number.isFinite(minIndent) && minIndent > 0
      ? collected.map((l) => l.slice(minIndent))
      : collected

  return normalized.join('\n').trimEnd()
}

interface StageLearningMeta {
  stage: PersistentStage
  title: string
  enTitle: string
  role: string
  principle: string
  stateChanges: string[]
  filePath: string
  code: string
}

const STAGE_LEARNING_MAP: Record<PersistentStage, StageLearningMeta> = {
  goal: {
    stage: 'goal',
    title: '目标与循环守卫',
    enTitle: 'Goal & Loop Guard',
    role: 'Loop Controller',
    principle:
      '持续执行不是失控的无限 while 循环。每轮进入之前，Loop Controller 显式校验五类退出条件：目标已完成、达到最大迭代次数、Token 预算耗尽、运行超时或用户手动终止；同时把最新运行态写入持久化存储。',
    stateChanges: [
      '校验 status / exit_reason（completed | max_iterations | budget_exhausted | timeout | user_terminated）',
      '递增 iteration 轮次计数器并刷新 elapsed_ms',
      '触发 SQLite / LocalStorage 运行状态快照保存',
    ],
    filePath: 'backend/app/persistent/workflow.py :: loop_controller_node',
    code: extractBlock(workflowRaw, 'async def loop_controller_node(', 48),
  },
  planning: {
    stage: 'planning',
    title: '多轮动态规划',
    enTitle: 'Planning',
    role: 'Planner',
    principle:
      'Planner 结合长期目标、历史 Memory 中的反思教训以及用户注入的实时指导，将宏观目标拆解或更新为可验证的子任务清单（PersistentSubtask[]），标记当前轮次推进的重点步骤。',
    stateChanges: [
      '更新 plan 子任务列表与状态（pending → in_progress）',
      '吸收用户注入的 user_guidance 与手动编辑的计划变更',
      '发出 plan_updated 事件并同步前端计划面板',
    ],
    filePath: 'backend/app/persistent/workflow.py :: planning_node',
    code: extractBlock(workflowRaw, 'async def planning_node(', 46),
  },
  execution: {
    stage: 'execution',
    title: '工具执行与故障恢复',
    enTitle: 'Execution & Recovery',
    role: 'Executor + Checkpoint',
    principle:
      'Executor 按当前子任务调用外部工具或模型并记录耗时与 Token。若遇到高风险动作则挂起等待人工审批；若遭遇工具失败、模型超时或任务中断，立刻落盘 Checkpoint 并在受控退避后从检查点恢复重试。',
    stateChanges: [
      '追加 ToolCallRecord（工具名、参数、耗时、重试次数、输出或错误）',
      '更新 tokens_used、success_count、failure_count、retry_count',
      '故障或关键边界前调用 save_checkpoint 写入 CheckpointSnapshot',
    ],
    filePath: 'backend/app/persistent/workflow.py :: execution_node',
    code: extractBlock(workflowRaw, 'async def execution_node(', 50),
  },
  verification: {
    stage: 'verification',
    title: '结构化结果验证',
    enTitle: 'Verification',
    role: 'Evaluator',
    principle:
      'Evaluator 不依赖主观口头汇报，而是根据测试通过率、指标覆盖度或一致性检查项输出结构化 VerificationCheck[] 与得分。只有所有关键门槛通过时才标记目标完成，否则推动进入反思阶段。',
    stateChanges: [
      '生成 verification_checks、verification_score 与 verification_passed',
      '若验证通过，将目标完成标志写回状态供 Loop Controller 正常收敛退出',
      '发出 verification_done 事件并记录本轮质量分数',
    ],
    filePath: 'backend/app/persistent/workflow.py :: verification_node',
    code: extractBlock(workflowRaw, 'async def verification_node(', 46),
  },
  reflection: {
    stage: 'reflection',
    title: '根因反思与记忆沉淀',
    enTitle: 'Reflection & Memory',
    role: 'Memory',
    principle:
      '当验证未通过、人工拒绝某项操作或刚从故障恢复时，系统提炼失败根因与可执行教训并持久化到长期 Memory，避免下一轮重复踩入同一个坑。',
    stateChanges: [
      '写入 MemoryEntry（lesson / observation / recovery）至 memory 列表',
      '生成本轮 reflection 摘要写入 IterationRecord',
      '发出 reflection_done 事件供前端时间轴与记忆视图追踪',
    ],
    filePath: 'backend/app/persistent/workflow.py :: reflection_node',
    code: extractBlock(workflowRaw, 'async def reflection_node(', 46),
  },
  replanning: {
    stage: 'replanning',
    title: '修正计划与检查点落盘',
    enTitle: 'Replanning & Checkpoint',
    role: 'Planner + Checkpoint',
    principle:
      '基于反思结论与最新验证缺口，Planner 调整后续子任务顺序或追加修复步骤，并在轮次收尾时落盘完整 Checkpoint，随后将控制权交回 Loop Controller 进入下一轮循环。',
    stateChanges: [
      '调整 plan 子任务列表并输出 replan_summary 与 state_changes',
      '汇总本轮完整 IterationRecord 追加到 iterations 时间轴',
      '保存轮次结束 CheckpointSnapshot 并流转回 loop_controller',
    ],
    filePath: 'backend/app/persistent/workflow.py :: replanning_node',
    code: extractBlock(workflowRaw, 'async def replanning_node(', 48),
  },
}

const CHECKPOINT_STORE_SNIPPET = extractBlock(
  storeRaw,
  'def save_checkpoint(',
  46
)

const STAGES: PersistentStage[] = [
  'goal',
  'planning',
  'execution',
  'verification',
  'reflection',
  'replanning',
]

const STAGE_SHORT_LABELS: Record<PersistentStage, string> = {
  goal: 'Goal',
  planning: 'Plan',
  execution: 'Exec',
  verification: 'Verify',
  reflection: 'Reflect',
  replanning: 'Replan',
}

const activeMeta = computed(
  () => STAGE_LEARNING_MAP[pStore.selectedStage] ?? STAGE_LEARNING_MAP.goal
)

const displayedCode = computed(() =>
  showStoreCode.value ? CHECKPOINT_STORE_SNIPPET : activeMeta.value.code
)

const displayedFilePath = computed(() =>
  showStoreCode.value
    ? 'backend/app/persistent/store.py :: save_checkpoint (SQLite)'
    : activeMeta.value.filePath
)

async function copyCode() {
  try {
    await navigator.clipboard.writeText(displayedCode.value)
    copied.value = true
    window.setTimeout(() => {
      copied.value = false
    }, 1600)
  } catch {
    copied.value = false
  }
}
</script>

<template>
  <div class="learning-panel pane-scroll">
    <!-- 6-Stage Selector Strip -->
    <div class="stage-selector" role="tablist" aria-label="选择持续执行阶段">
      <button
        v-for="stage in STAGES"
        :key="stage"
        type="button"
        role="tab"
        class="stage-pill mono"
        :class="{
          'is-selected': pStore.selectedStage === stage,
          'is-current': pStore.currentStage === stage,
        }"
        :aria-selected="pStore.selectedStage === stage"
        @click="pStore.selectStage(stage)"
      >
        {{ STAGE_SHORT_LABELS[stage] }}
      </button>
    </div>

    <!-- Stage Header & Role -->
    <div class="lp-section">
      <div class="lp-title-row">
        <div>
          <h4 class="lp-title">{{ activeMeta.title }}</h4>
          <span class="lp-subtitle mono">{{ activeMeta.enTitle }}</span>
        </div>
        <span class="role-badge mono">{{ activeMeta.role }}</span>
      </div>

      <p class="lp-principle">{{ activeMeta.principle }}</p>
    </div>

    <!-- Concrete State Mutations -->
    <div class="lp-section">
      <div class="lp-section-head">
        <Layers :size="13" class="lp-icon" />
        <span>本阶段状态变化</span>
      </div>
      <ul class="lp-changes">
        <li v-for="(item, idx) in activeMeta.stateChanges" :key="idx">
          {{ item }}
        </li>
      </ul>
    </div>

    <!-- Real Backend Key Source Excerpt -->
    <div class="lp-section lp-code-section">
      <div class="lp-code-toolbar">
        <div class="lp-code-tabs">
          <button
            type="button"
            class="code-switch-btn"
            :class="{ 'is-active': !showStoreCode }"
            @click="showStoreCode = false"
          >
            <FileCode2 :size="12" />
            <span>节点源码</span>
          </button>
          <button
            type="button"
            class="code-switch-btn"
            :class="{ 'is-active': showStoreCode }"
            @click="showStoreCode = true"
          >
            <Database :size="12" />
            <span>SQLite Checkpoint</span>
          </button>
        </div>

        <LabButton size="sm" variant="ghost" @click="copyCode">
          <Check v-if="copied" :size="12" />
          <Copy v-else :size="12" />
          <span>{{ copied ? '已复制' : '复制' }}</span>
        </LabButton>
      </div>

      <div class="lp-filepath mono">{{ displayedFilePath }}</div>
      <pre class="lab-code-well lp-pre"><code>{{ displayedCode }}</code></pre>
    </div>
  </div>
</template>

<style scoped>
.learning-panel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding-bottom: 18px;
}

.stage-selector {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 4px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border-subtle);
  background-color: var(--bg-well);
}

.stage-pill {
  height: 26px;
  padding: 0 2px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-panel);
  color: var(--ink-secondary);
  font-size: 10.5px;
  font-weight: 500;
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast),
    color var(--transition-fast);
}

.stage-pill:hover {
  color: var(--ink-primary);
  border-color: var(--border-active);
}

.stage-pill.is-current {
  border-color: rgba(73, 148, 111, 0.55);
}

.stage-pill.is-selected {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--ink-primary);
}

.lp-section {
  padding: 12px 14px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.lp-section:last-child {
  border-bottom: none;
}

.lp-title-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.lp-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.lp-subtitle {
  font-size: 11px;
  color: var(--ink-muted);
}

.role-badge {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 7px;
  border-radius: var(--radius-control);
  background-color: var(--accent-tint);
  border: 1px solid var(--accent-border);
  color: var(--accent-highlight);
  font-size: 10.5px;
  white-space: nowrap;
}

.lp-principle {
  font-size: 12.5px;
  color: var(--ink-secondary);
  line-height: 1.55;
}

.lp-section-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-primary);
}

.lp-icon {
  color: var(--accent-highlight);
}

.lp-changes {
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.45;
}

.lp-code-section {
  gap: 7px;
}

.lp-code-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.lp-code-tabs {
  display: inline-flex;
  gap: 4px;
}

.code-switch-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
  font-size: 11px;
}

.code-switch-btn.is-active {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--ink-primary);
}

.lp-filepath {
  font-size: 11px;
  color: var(--ink-muted);
  overflow-wrap: anywhere;
}

.lp-pre {
  font-size: 11.5px;
  line-height: 1.5;
  padding: 10px 11px;
  max-height: 310px;
  overflow: auto;
}
</style>
