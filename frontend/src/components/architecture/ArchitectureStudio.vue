<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { gsap } from 'gsap'
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  ArrowRight,
  AlertTriangle,
  Code2,
} from 'lucide-vue-next'
import { useLabStore } from '@/contracts'
import PanelHeader from '@/components/ui/PanelHeader.vue'
import LabButton from '@/components/ui/LabButton.vue'

type RoleId =
  | 'user'
  | 'planner'
  | 'router'
  | 'scheduler'
  | 'worker'
  | 'aggregator'
  | 'evaluator'

interface RoleDetail {
  id: RoleId
  name: string
  cnTitle: string
  subtitle: string
  langgraphNode: string
  responsibilities: string[]
  inputSpec: string
  outputSpec: string
  failureModes: Array<{ mode: string; mitigation: string }>
  codeSnippet: string
}

interface WalkthroughStep {
  id: string
  title: string
  activeRole: RoleId
  activeEdgeId: string | null
  eventBadge: string
  isLoop?: boolean
  narration: string
  stateDelta: string
}

const ROLE_DETAILS: Record<RoleId, RoleDetail> = {
  user: {
    id: 'user',
    name: 'User',
    cnTitle: '目标发起与约束输入',
    subtitle: 'Entry Trigger & Run Config',
    langgraphNode: 'START -> entry_payload',
    responsibilities: [
      '提出高层次复杂目标（Goal）以及期望的路由策略与实验种子。',
      '在运行过程中可通过控制命令下发暂停、继续、单步、重试与动态插入任务。',
      '通过检查抽屉与实时事件流监督每个编排节点的输入输出与资源消耗。',
    ],
    inputSpec: 'goal: string, routing_policy: "balanced" | "quality" | "cost" | "speed", seed: number',
    outputSpec: 'DecomposeRequest / WsCommand("start" | "pause" | "step" | "retry" | "insert_task")',
    failureModes: [
      {
        mode: '目标过于宽泛或缺少边界约束',
        mitigation: 'Planner 结合任务类型模板自动补齐调研、分析、产出与审校阶段。',
      },
      {
        mode: '人工编辑 DAG 时误连成环',
        mitigation: '提交前触发拓扑环检测并拒绝连线，防止调度器死锁。',
      },
    ],
    codeSnippet: `# 客户端通过 REST 拆解或 WebSocket 下发运行命令
cmd = {
    "cmd": "start",
    "plan": validated_plan.model_dump(),
    "config": {
        "routing_policy": "balanced",
        "speed": 1.0,
        "seed": 42,
        "failure_injection": [],
    },
}`,
  },
  planner: {
    id: 'planner',
    name: 'Planner',
    cnTitle: '任务拆解与重规划节点',
    subtitle: 'Structured DAG Decomposition',
    langgraphNode: 'graph.add_node("planner", planner_node)',
    responsibilities: [
      '将非结构化自然语言目标拆解为 4–8 个粒度适中的原子子任务。',
      '为每个子任务标注 task_type、complexity 与前置依赖 depends_on，构成严格无环 DAG。',
      '当 Evaluator 判定结果未通过时，基于反馈生成修正任务并动态插入执行图。',
    ],
    inputSpec: 'goal: string, feedback?: EvaluationPayload, existing_plan?: Plan',
    outputSpec: 'Plan { plan_id, goal, source: "mock" | "llm", tasks: TaskNode[] }',
    failureModes: [
      {
        mode: '模型输出非法 JSON 或缺少字段',
        mitigation: '强制经过 Pydantic v2 Schema 校验，不合法时返回字段路径或回退确定性模板。',
      },
      {
        mode: '生成的 depends_on 存在循环依赖或悬空 ID',
        mitigation: '执行拓扑校验（Kahn 算法）与引用完整性检查，阻断非法计划进入调度器。',
      },
    ],
    codeSnippet: `def planner_node(state: OrchestrationState) -> dict:
    plan = Plan.model_validate(state["plan"])
    validate_acyclic_dag(plan.tasks)
    emit_event("plan_ready", payload={"task_count": len(plan.tasks)})
    return {
        "plan": plan,
        "task_status": {t.id: "pending" for t in plan.tasks},
    }`,
  },
  router: {
    id: 'router',
    name: 'Router',
    cnTitle: 'Agent 与模型能力路由',
    subtitle: 'Policy-Driven Capability Binding',
    langgraphNode: 'graph.add_node("router", router_node)',
    responsibilities: [
      '依据任务类型匹配最擅长的启用状态 Agent（Research / Coder / Analyst / Writer / Critic）。',
      '结合任务复杂度与策略偏好（balanced / quality / cost / speed）选择合适模型。',
      '为每个任务生成可读的 route_reason，记录“为何这样分配”，并在模型不可用时自动降级。',
    ],
    inputSpec: 'Plan.tasks, agents: AgentSpec[], models: ModelSpec[], routing_policy: RoutingPolicy',
    outputSpec: 'Routed TaskNode[] + agent_routed RunEvent (含 agent_id, model_id, route_reason)',
    failureModes: [
      {
        mode: '指定外部模型未配置 API Key 或接口限流',
        mitigation: '自动回退至可用 Mock 模型，并在 log 事件中明确记录回退原因。',
      },
      {
        mode: '所有擅长某类任务的 Agent 被手动禁用',
        mitigation: '降级选择任意启用状态的通用 Agent 并在路由理由中标注兜底分配。',
      },
    ],
    codeSnippet: `def route_task(task: TaskNode, agents: list[AgentSpec],
               models: list[ModelSpec], policy: RoutingPolicy) -> RouteDecision:
    agent = pick_capable_agent(task.task_type, agents)
    model, reason = select_model_by_policy(
        task.task_type, task.complexity, agent.allowed_models, models, policy
    )
    return RouteDecision(agent_id=agent.id, model_id=model.id, reason=reason)`,
  },
  scheduler: {
    id: 'scheduler',
    name: 'Scheduler',
    cnTitle: '依赖调度与并发控制',
    subtitle: 'Topological Dispatch & Step Control',
    langgraphNode: 'graph.add_node("scheduler", scheduler_node)',
    responsibilities: [
      '维护每个节点的运行时状态（pending / waiting / ready / running / completed / failed / retrying）。',
      '在每个调度节拍识别所有前置依赖已满足的任务，并发派发给 Worker 池。',
      '响应 pause / resume / step / retry / insert_task 控制命令，确保单步模式严格一次推进一个节拍。',
    ],
    inputSpec: 'Plan, task_states, control_gate (pause/step), failure_injection',
    outputSpec: 'task_waiting / task_ready / task_dispatched 事件与待执行批次 ready_batch',
    failureModes: [
      {
        mode: '上游任务耗尽重试次数进入 failed 状态',
        mitigation: '标记依赖下游为 waiting/blocked，支持用户点击单节点手动 retry 恢复下游推进。',
      },
      {
        mode: '动态插入新任务破坏既有执行顺序',
        mitigation: '先校验新依赖无环且目标节点存在，再以 pending 状态纳入下一轮调度扫描。',
      },
    ],
    codeSnippet: `def compute_ready_batch(tasks: list[TaskNode], states: dict[str, str]) -> list[TaskNode]:
    ready = []
    for task in tasks:
        if states[task.id] not in ("pending", "waiting"):
            continue
        unmet = [dep for dep in task.depends_on if states.get(dep) != "completed"]
        if not unmet:
            ready.append(task)
    return ready  # 可并行派发给多个 Worker`,
  },
  worker: {
    id: 'worker',
    name: 'Worker(s)',
    cnTitle: '并发任务执行池',
    subtitle: 'Isolated Agent Execution & Retry',
    langgraphNode: 'graph.add_node("worker", worker_node)',
    responsibilities: [
      '汇集上游已完成节点的输出作为上下文输入，调用分配的 Agent 与模型执行子任务。',
      '实时记录执行耗时 latency_ms、prompt/completion token 用量与估算成本。',
      '在触发失败注入或瞬时错误时发出 task_failed，并按重试上限进入 task_retry 局部重试。',
    ],
    inputSpec: 'TaskNode, upstream_outputs: dict[str, str], model_spec, attempt: int',
    outputSpec: 'TaskCompletedPayload { input, output, latency_ms, total_tokens, cost_usd, attempt }',
    failureModes: [
      {
        mode: 'API 超时、429 限流或模拟失败注入',
        mitigation: '在单节点边界内捕获异常并递增 attempt 自动重试，不丢失已完成分支。',
      },
      {
        mode: '多个并行任务同时回写状态产生竞态',
        mitigation: '通过 asyncio.gather 收集每拍结果并按单调递增 seq 串行发射事件。',
      },
    ],
    codeSnippet: `async def execute_batch(batch: list[TaskNode], ctx: RunContext):
    results = await asyncio.gather(
        *(run_single_worker(task, ctx) for task in batch),
        return_exceptions=False,
    )
    for res in results:
        emit_event("task_completed" if res.ok else "task_failed",
                   task_id=res.task_id, payload=res.payload)`,
  },
  aggregator: {
    id: 'aggregator',
    name: 'Aggregator',
    cnTitle: '多节点产物归并整合',
    subtitle: 'Topological Artifact Synthesis',
    langgraphNode: 'graph.add_node("aggregator", aggregator_node)',
    responsibilities: [
      '等待全部有效任务完成后，按照拓扑依赖顺序整理各个 Agent 的结构化输出。',
      '保留每个章节的来源任务 ID、负责 Agent 与使用模型，确保结果完全可追溯。',
      '生成可供 Evaluator 审校的完整汇总产物与摘要。',
    ],
    inputSpec: 'Plan, completed task_outputs: Record<task_id, TaskCompletedPayload>',
    outputSpec: 'AggregationPayload { summary, merged_output, sections[], source_task_ids[] }',
    failureModes: [
      {
        mode: '多分支输出术语不一致或存在重复段落',
        mitigation: '按拓扑层级分段归并并标记出处，交由 Evaluator 一致性维度检查。',
      },
      {
        mode: '动态插入修正任务后旧汇总过期',
        mitigation: '修正任务执行完成后自动重跑 Aggregator，生成包含最新补丁的完整版本。',
      },
    ],
    codeSnippet: `def aggregator_node(state: OrchestrationState) -> dict:
    ordered_ids = topological_order(state["plan"].tasks)
    sections = [
        build_section(tid, state["outputs"][tid], idx + 1)
        for idx, tid in enumerate(ordered_ids)
        if tid in state["outputs"]
    ]
    emit_event("aggregation_completed", payload={"sections": sections})
    return {"aggregation": merge_sections(sections)}`,
  },
  evaluator: {
    id: 'evaluator',
    name: 'Evaluator',
    cnTitle: '多维评分与重规划闭环',
    subtitle: 'Rubric Verification & Feedback Loop',
    langgraphNode: 'graph.add_conditional_edges("evaluator", route_after_eval)',
    responsibilities: [
      '按完整性、目标覆盖度、逻辑一致性与结构格式等维度对聚合结果逐项核验。',
      '产出量化总分（0–100）、逐项检查明细 checks 与可执行改进反馈 feedback。',
      '当评估未通过且未超重规划上限时，驱动条件边回退至 Planner / Scheduler 插入修正任务。',
    ],
    inputSpec: 'goal: string, AggregationPayload, force_eval_fail_once?: boolean',
    outputSpec: 'EvaluationPayload { score, passed, checks[], feedback } -> END | replan',
    failureModes: [
      {
        mode: '评估标准未通过导致无限重规划循环',
        mitigation: '严格限制最大重规划轮次（max_replans），达到上限后终止并暴露失败明细。',
      },
      {
        mode: '仅给总分不给具体缺陷，Planner 无法针对性修正',
        mitigation: '强制输出逐项 checks 与具体缺口说明，直接作为动态修正任务的描述输入。',
      },
    ],
    codeSnippet: `def route_after_eval(state: OrchestrationState) -> Literal["replan", "__end__"]:
    evaluation = state["latest_evaluation"]
    if evaluation.passed:
        return "__end__"
    if state["replan_count"] < state["max_replans"]:
        return "replan"  # 动态插入修正任务并回到 Scheduler
    return "__end__"`,
  },
}

const WALKTHROUGH_STEPS: WalkthroughStep[] = [
  {
    id: 'step-1',
    title: '目标进入 Planner',
    activeRole: 'user',
    activeEdgeId: 'edge-user-planner',
    eventBadge: 'run_started',
    narration:
      '用户提交目标“为新产品发布制定上线方案”并选择 balanced 策略，系统创建 run_id 并进入规划阶段。',
    stateDelta: 'run_status: idle -> running | seq: #1',
  },
  {
    id: 'step-2',
    title: '结构化拆解为 DAG',
    activeRole: 'planner',
    activeEdgeId: 'edge-planner-router',
    eventBadge: 'plan_ready',
    narration:
      'Planner 将目标拆解为多个带 task_type、complexity 与 depends_on 的子任务，并通过 Pydantic 与无环校验。',
    stateDelta: 'tasks: 4 nodes | acyclic_check: passed',
  },
  {
    id: 'step-3',
    title: '按策略路由 Agent 与模型',
    activeRole: 'router',
    activeEdgeId: 'edge-router-scheduler',
    eventBadge: 'agent_routed',
    narration:
      'Router 为调研节点分配 Research + mock-fast，为高复杂度规划分配 Analyst + mock-strong，并写入路由理由。',
    stateDelta: 'policy: balanced | bindings: 4/4 assigned',
  },
  {
    id: 'step-4',
    title: '并发派发无依赖分支',
    activeRole: 'scheduler',
    activeEdgeId: 'edge-scheduler-worker',
    eventBadge: 'task_dispatched',
    narration:
      'Scheduler 检测到 t1 与 t2 的前置依赖均为空，在同一个调度节拍将两者同时派发给 Worker 池并行执行；t3 保持 waiting。',
    stateDelta: 'parallel_batch: [t1, t2] | waiting: [t3 -> t1,t2]',
  },
  {
    id: 'step-5',
    title: '局部失败与自动重试',
    activeRole: 'worker',
    activeEdgeId: 'edge-worker-scheduler',
    eventBadge: 'task_retry',
    isLoop: true,
    narration:
      'Worker 执行 t2 时发生一次瞬时异常（或失败注入），发出 task_failed 后由调度器触发 task_retry，保留 t1 已完成成果并仅重试 t2。',
    stateDelta: 't2: attempt 1 -> failed -> attempt 2 -> completed',
  },
  {
    id: 'step-6',
    title: '汇聚依赖并移交聚合',
    activeRole: 'scheduler',
    activeEdgeId: 'edge-scheduler-aggregator',
    eventBadge: 'aggregation_started',
    narration:
      '上游完成后 t3、t4 依次解锁并执行完毕。Scheduler 确认所有节点达成终态，将数据移交 Aggregator。',
    stateDelta: 'completed: 4/4 | phase: scheduler -> aggregator',
  },
  {
    id: 'step-7',
    title: '按拓扑顺序合并产出',
    activeRole: 'aggregator',
    activeEdgeId: 'edge-aggregator-evaluator',
    eventBadge: 'aggregation_completed',
    narration:
      'Aggregator 按依赖顺序整合每个 Agent 的产出章节并标注来源任务与模型，提交给 Evaluator 核验。',
    stateDelta: 'sections: 4 merged | traceable sources: 100%',
  },
  {
    id: 'step-8',
    title: '评估未通过触发重规划回路',
    activeRole: 'evaluator',
    activeEdgeId: 'edge-eval-replan',
    eventBadge: 'evaluation_failed -> replan',
    isLoop: true,
    narration:
      'Evaluator 核验发现缺少风险回滚预案（评分未达阈值），沿反馈回路回到 Planner / Scheduler 动态插入修正任务 t5 并重新执行。',
    stateDelta: 'score: 68 (<80) | task_inserted: t5 (Critic)',
  },
  {
    id: 'step-9',
    title: '复评通过并完成编排',
    activeRole: 'evaluator',
    activeEdgeId: 'edge-eval-pass',
    eventBadge: 'evaluation_completed -> run_completed',
    narration:
      '修正任务 t5 完成并重新聚合后，Evaluator 再次核验全部维度通过（94 分），输出最终交付结果。',
    stateDelta: 'score: 94 (passed) | run_status: completed',
  },
]

const store = useLabStore()

const selectedRole = ref<RoleId>('planner')
const exploredRoles = ref<Set<RoleId>>(new Set(['planner']))
const hasUsedWalkthrough = ref(false)

const stepIndex = ref(0)
const isAutoPlaying = ref(false)
let autoPlayTimer: number | null = null

const rootRef = ref<HTMLElement | null>(null)
const packetEl = ref<SVGCircleElement | null>(null)
let mm: gsap.MatchMedia | null = null
let activePacketTween: gsap.core.Tween | null = null

const currentDetail = computed(() => ROLE_DETAILS[selectedRole.value])
const currentStep = computed(() => WALKTHROUGH_STEPS[stepIndex.value])

function checkMissionProgress() {
  if (exploredRoles.value.size >= 3 && hasUsedWalkthrough.value) {
    store.recordAction('arch_explored')
  }
}

function selectRole(role: RoleId) {
  selectedRole.value = role
  exploredRoles.value.add(role)
  checkMissionProgress()
}

function goToStep(index: number) {
  const clamped = Math.max(0, Math.min(WALKTHROUGH_STEPS.length - 1, index))
  stepIndex.value = clamped
  hasUsedWalkthrough.value = true
  const step = WALKTHROUGH_STEPS[clamped]
  selectedRole.value = step.activeRole
  exploredRoles.value.add(step.activeRole)
  checkMissionProgress()
  animatePacketForStep(step)
}

function nextStep() {
  if (stepIndex.value < WALKTHROUGH_STEPS.length - 1) {
    goToStep(stepIndex.value + 1)
  } else {
    stopAutoPlay()
  }
}

function prevStep() {
  if (stepIndex.value > 0) {
    goToStep(stepIndex.value - 1)
  }
}

function stopAutoPlay() {
  isAutoPlaying.value = false
  if (autoPlayTimer !== null) {
    window.clearInterval(autoPlayTimer)
    autoPlayTimer = null
  }
}

function toggleAutoPlay() {
  if (isAutoPlaying.value) {
    stopAutoPlay()
    return
  }
  hasUsedWalkthrough.value = true
  checkMissionProgress()
  if (stepIndex.value >= WALKTHROUGH_STEPS.length - 1) {
    goToStep(0)
  } else {
    animatePacketForStep(WALKTHROUGH_STEPS[stepIndex.value])
  }
  isAutoPlaying.value = true
  autoPlayTimer = window.setInterval(() => {
    if (stepIndex.value < WALKTHROUGH_STEPS.length - 1) {
      goToStep(stepIndex.value + 1)
    } else {
      stopAutoPlay()
    }
  }, 2400)
}

function resetWalkthrough() {
  stopAutoPlay()
  goToStep(0)
}

function animatePacketForStep(step: WalkthroughStep) {
  activePacketTween?.kill()
  activePacketTween = null
  const circle = packetEl.value
  const root = rootRef.value
  if (!circle || !root || !step.activeEdgeId) {
    if (circle) gsap.set(circle, { autoAlpha: 0 })
    return
  }
  const path = root.querySelector<SVGPathElement>(`#${step.activeEdgeId}`)
  if (!path) {
    gsap.set(circle, { autoAlpha: 0 })
    return
  }
  const totalLen = path.getTotalLength()
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  if (reduceMotion) {
    const endPt = path.getPointAtLength(totalLen * 0.55)
    gsap.set(circle, {
      attr: { cx: endPt.x, cy: endPt.y },
      autoAlpha: 1,
    })
    return
  }

  const startPt = path.getPointAtLength(0)
  const tracker = { p: 0 }
  gsap.set(circle, {
    attr: { cx: startPt.x, cy: startPt.y },
    autoAlpha: 1,
  })
  activePacketTween = gsap.to(tracker, {
    p: 1,
    duration: 1.05,
    ease: 'power2.inOut',
    onUpdate: () => {
      const pt = path.getPointAtLength(tracker.p * totalLen)
      circle.setAttribute('cx', pt.x.toFixed(1))
      circle.setAttribute('cy', pt.y.toFixed(1))
    },
  })
}

function jumpToDecomposition() {
  store.recordAction('architecture_to_decomposition')
  store.setActiveModule('decomposition')
}

onMounted(() => {
  if (!rootRef.value) return
  mm = gsap.matchMedia()
  mm.add(
    { reduce: '(prefers-reduced-motion: reduce)' },
    () => {
      animatePacketForStep(WALKTHROUGH_STEPS[stepIndex.value])
    },
    rootRef.value
  )
})

watch(
  () => store.activeModule,
  (mod) => {
    if (mod !== 'architecture') {
      stopAutoPlay()
    }
  }
)

onUnmounted(() => {
  stopAutoPlay()
  activePacketTween?.kill()
  mm?.revert()
})
</script>

<template>
  <section ref="rootRef" class="arch-studio">
    <!-- Left Primary Canvas + Walkthrough Strip -->
    <div class="arch-main">
      <PanelHeader title="多 Agent 编排架构图" meta="LangGraph StateGraph · 7 Nodes">
        <template #actions>
          <span class="explored-counter mono-num">
            已检视角色 {{ exploredRoles.size }}/7
          </span>
          <LabButton
            variant="primary"
            size="sm"
            data-testid="arch-to-decomposition-btn"
            @click="jumpToDecomposition"
          >
            <span>带着当前任务去拆解实验室</span>
            <ArrowRight :size="14" />
          </LabButton>
        </template>
      </PanelHeader>

      <div class="diagram-stage">
        <svg
          class="arch-svg"
          viewBox="0 0 920 392"
          role="img"
          aria-label="多 Agent 编排系统架构示意图"
        >
          <defs>
            <pattern
              id="arch-dot-grid"
              width="24"
              height="24"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="12" cy="12" r="1" fill="var(--grid-dot)" />
            </pattern>
            <marker
              id="arrow-idle"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--border-active)" />
            </marker>
            <marker
              id="arrow-active"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--accent-primary)" />
            </marker>
            <marker
              id="arrow-loop"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--status-retrying)" />
            </marker>
            <marker
              id="arrow-pass"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--status-completed)" />
            </marker>
          </defs>

          <rect width="920" height="392" fill="url(#arch-dot-grid)" />

          <!-- Section Swimlane Guides -->
          <line x1="168" y1="22" x2="168" y2="366" stroke="var(--border-subtle)" stroke-dasharray="3 4" />
          <line x1="654" y1="22" x2="654" y2="366" stroke="var(--border-subtle)" stroke-dasharray="3 4" />
          <text x="36" y="34" class="lane-label">INPUT</text>
          <text x="184" y="34" class="lane-label">ORCHESTRATION CONTROL PLANE</text>
          <text x="670" y="34" class="lane-label">EXECUTION & SYNTHESIS</text>

          <!-- Pipeline Edges -->
          <!-- User -> Planner -->
          <path
            id="edge-user-planner"
            d="M 140 144 L 194 144"
            class="edge-path"
            :class="{ 'is-active': currentStep.activeEdgeId === 'edge-user-planner' }"
            :marker-end="
              currentStep.activeEdgeId === 'edge-user-planner'
                ? 'url(#arrow-active)'
                : 'url(#arrow-idle)'
            "
          />
          <text x="167" y="134" text-anchor="middle" class="edge-label">Goal</text>

          <!-- Planner -> Router -->
          <path
            id="edge-planner-router"
            d="M 320 144 L 364 144"
            class="edge-path"
            :class="{ 'is-active': currentStep.activeEdgeId === 'edge-planner-router' }"
            :marker-end="
              currentStep.activeEdgeId === 'edge-planner-router'
                ? 'url(#arrow-active)'
                : 'url(#arrow-idle)'
            "
          />
          <text x="342" y="134" text-anchor="middle" class="edge-label">DAG</text>

          <!-- Router -> Scheduler -->
          <path
            id="edge-router-scheduler"
            d="M 490 144 L 534 144"
            class="edge-path"
            :class="{ 'is-active': currentStep.activeEdgeId === 'edge-router-scheduler' }"
            :marker-end="
              currentStep.activeEdgeId === 'edge-router-scheduler'
                ? 'url(#arrow-active)'
                : 'url(#arrow-idle)'
            "
          />
          <text x="512" y="134" text-anchor="middle" class="edge-label">Route</text>

          <!-- Scheduler -> Worker(s) -->
          <path
            id="edge-scheduler-worker"
            d="M 664 128 C 684 128, 686 92, 712 92"
            class="edge-path"
            :class="{ 'is-active': currentStep.activeEdgeId === 'edge-scheduler-worker' }"
            :marker-end="
              currentStep.activeEdgeId === 'edge-scheduler-worker'
                ? 'url(#arrow-active)'
                : 'url(#arrow-idle)'
            "
          />
          <text x="688" y="80" text-anchor="middle" class="edge-label">并发派发</text>

          <!-- Worker(s) -> Scheduler (Result / Retry Loop) -->
          <path
            id="edge-worker-scheduler"
            d="M 712 124 C 688 124, 684 152, 664 152"
            class="edge-path edge-loop-subtle"
            :class="{ 'is-loop-active': currentStep.activeEdgeId === 'edge-worker-scheduler' }"
            :marker-end="
              currentStep.activeEdgeId === 'edge-worker-scheduler'
                ? 'url(#arrow-loop)'
                : 'url(#arrow-idle)'
            "
          />
          <text x="692" y="164" text-anchor="middle" class="edge-label">结果 / 重试</text>

          <!-- Scheduler -> Aggregator -->
          <path
            id="edge-scheduler-aggregator"
            d="M 664 162 C 688 162, 686 228, 712 228"
            class="edge-path"
            :class="{ 'is-active': currentStep.activeEdgeId === 'edge-scheduler-aggregator' }"
            :marker-end="
              currentStep.activeEdgeId === 'edge-scheduler-aggregator'
                ? 'url(#arrow-active)'
                : 'url(#arrow-idle)'
            "
          />
          <text x="686" y="212" text-anchor="middle" class="edge-label">全部完成</text>

          <!-- Aggregator -> Evaluator -->
          <path
            id="edge-aggregator-evaluator"
            d="M 786 264 L 786 302 C 786 312, 778 316, 768 316 L 668 316"
            class="edge-path"
            :class="{ 'is-active': currentStep.activeEdgeId === 'edge-aggregator-evaluator' }"
            :marker-end="
              currentStep.activeEdgeId === 'edge-aggregator-evaluator'
                ? 'url(#arrow-active)'
                : 'url(#arrow-idle)'
            "
          />
          <text x="734" y="308" text-anchor="middle" class="edge-label">合并产物</text>

          <!-- Feedback Loop: Evaluator (Failed) -> Planner / Scheduler (Retry or Replan) -->
          <path
            id="edge-eval-replan"
            d="M 534 316 L 274 316 C 262 316, 258 310, 258 298 L 258 184"
            class="edge-path edge-feedback"
            :class="{ 'is-loop-active': currentStep.activeEdgeId === 'edge-eval-replan' }"
            marker-end="url(#arrow-loop)"
          />
          <!-- Secondary branch into Scheduler -->
          <path
            d="M 534 316 L 598 316 L 598 184"
            class="edge-path edge-feedback-branch"
            :class="{ 'is-loop-active': currentStep.activeEdgeId === 'edge-eval-replan' }"
            marker-end="url(#arrow-loop)"
          />
          <rect
            x="306"
            y="303"
            width="196"
            height="24"
            rx="4"
            fill="var(--bg-surface)"
            stroke="var(--status-retrying)"
            stroke-opacity="0.55"
          />
          <text x="404" y="319" text-anchor="middle" class="feedback-badge-text">
            Evaluator 未通过 · 重试 / 重规划
          </text>

          <!-- Pass Exit Edge -->
          <path
            id="edge-eval-pass"
            d="M 600 350 L 600 374 L 758 374"
            class="edge-path edge-pass"
            :class="{ 'is-pass-active': currentStep.activeEdgeId === 'edge-eval-pass' }"
            marker-end="url(#arrow-pass)"
          />
          <rect
            x="764"
            y="361"
            width="124"
            height="24"
            rx="4"
            fill="var(--status-completed-tint)"
            stroke="var(--status-completed)"
            stroke-opacity="0.55"
          />
          <text x="826" y="377" text-anchor="middle" class="pass-badge-text">
            评估通过 · 交付输出
          </text>

          <!-- Nodes (Static translate on outer <g>, visual highlight on inner rects) -->
          <!-- USER -->
          <g
            transform="translate(34, 110)"
            class="arch-node"
            :class="{
              'is-selected': selectedRole === 'user',
              'is-step-active': currentStep.activeRole === 'user',
            }"
            data-role="user"
            tabindex="0"
            role="button"
            aria-label="查看 User 节点详情"
            @click="selectRole('user')"
            @keydown.enter.prevent="selectRole('user')"
            @keydown.space.prevent="selectRole('user')"
          >
            <rect width="106" height="68" rx="6" class="node-body" />
            <rect width="3" height="68" rx="1.5" class="node-accent-bar" />
            <text x="14" y="25" class="node-id">USER</text>
            <text x="14" y="45" class="node-title">目标输入</text>
            <text x="14" y="59" class="node-meta">Goal &amp; Config</text>
          </g>

          <!-- PLANNER -->
          <g
            transform="translate(196, 110)"
            class="arch-node"
            :class="{
              'is-selected': selectedRole === 'planner',
              'is-step-active': currentStep.activeRole === 'planner',
            }"
            data-role="planner"
            tabindex="0"
            role="button"
            aria-label="查看 Planner 节点详情"
            @click="selectRole('planner')"
            @keydown.enter.prevent="selectRole('planner')"
            @keydown.space.prevent="selectRole('planner')"
          >
            <rect width="124" height="68" rx="6" class="node-body" />
            <rect width="3" height="68" rx="1.5" class="node-accent-bar" />
            <text x="14" y="25" class="node-id">01 · PLANNER</text>
            <text x="14" y="45" class="node-title">任务拆解</text>
            <text x="14" y="59" class="node-meta">Pydantic DAG</text>
          </g>

          <!-- ROUTER -->
          <g
            transform="translate(366, 110)"
            class="arch-node"
            :class="{
              'is-selected': selectedRole === 'router',
              'is-step-active': currentStep.activeRole === 'router',
            }"
            data-role="router"
            tabindex="0"
            role="button"
            aria-label="查看 Router 节点详情"
            @click="selectRole('router')"
            @keydown.enter.prevent="selectRole('router')"
            @keydown.space.prevent="selectRole('router')"
          >
            <rect width="124" height="68" rx="6" class="node-body" />
            <rect width="3" height="68" rx="1.5" class="node-accent-bar" />
            <text x="14" y="25" class="node-id">02 · ROUTER</text>
            <text x="14" y="45" class="node-title">能力路由</text>
            <text x="14" y="59" class="node-meta">Agent + Model</text>
          </g>

          <!-- SCHEDULER -->
          <g
            transform="translate(536, 110)"
            class="arch-node"
            :class="{
              'is-selected': selectedRole === 'scheduler',
              'is-step-active': currentStep.activeRole === 'scheduler',
            }"
            data-role="scheduler"
            tabindex="0"
            role="button"
            aria-label="查看 Scheduler 节点详情"
            @click="selectRole('scheduler')"
            @keydown.enter.prevent="selectRole('scheduler')"
            @keydown.space.prevent="selectRole('scheduler')"
          >
            <rect width="128" height="68" rx="6" class="node-body" />
            <rect width="3" height="68" rx="1.5" class="node-accent-bar" />
            <text x="14" y="25" class="node-id">03 · SCHEDULER</text>
            <text x="14" y="45" class="node-title">依赖调度</text>
            <text x="14" y="59" class="node-meta">Parallel / Step</text>
          </g>

          <!-- WORKER(S) -->
          <g
            transform="translate(714, 58)"
            class="arch-node"
            :class="{
              'is-selected': selectedRole === 'worker',
              'is-step-active': currentStep.activeRole === 'worker',
            }"
            data-role="worker"
            tabindex="0"
            role="button"
            aria-label="查看 Worker 节点详情"
            @click="selectRole('worker')"
            @keydown.enter.prevent="selectRole('worker')"
            @keydown.space.prevent="selectRole('worker')"
          >
            <!-- Stacked parallel worker silhouettes -->
            <rect x="6" y="-6" width="166" height="84" rx="6" fill="var(--bg-panel)" stroke="var(--border-subtle)" />
            <rect width="166" height="84" rx="6" class="node-body" />
            <rect width="3" height="84" rx="1.5" class="node-accent-bar" />
            <text x="14" y="24" class="node-id">04 · WORKER POOL</text>
            <text x="14" y="44" class="node-title">并发执行 Worker(s)</text>
            <g transform="translate(14, 55)">
              <rect width="42" height="17" rx="3" fill="var(--bg-well)" stroke="var(--border-button)" />
              <text x="21" y="12" text-anchor="middle" class="worker-chip">W1</text>
              <rect x="48" width="42" height="17" rx="3" fill="var(--bg-well)" stroke="var(--border-button)" />
              <text x="69" y="12" text-anchor="middle" class="worker-chip">W2</text>
              <rect x="96" width="42" height="17" rx="3" fill="var(--bg-well)" stroke="var(--border-button)" />
              <text x="117" y="12" text-anchor="middle" class="worker-chip">W3</text>
            </g>
          </g>

          <!-- AGGREGATOR -->
          <g
            transform="translate(714, 194)"
            class="arch-node"
            :class="{
              'is-selected': selectedRole === 'aggregator',
              'is-step-active': currentStep.activeRole === 'aggregator',
            }"
            data-role="aggregator"
            tabindex="0"
            role="button"
            aria-label="查看 Aggregator 节点详情"
            @click="selectRole('aggregator')"
            @keydown.enter.prevent="selectRole('aggregator')"
            @keydown.space.prevent="selectRole('aggregator')"
          >
            <rect width="166" height="70" rx="6" class="node-body" />
            <rect width="3" height="70" rx="1.5" class="node-accent-bar" />
            <text x="14" y="25" class="node-id">05 · AGGREGATOR</text>
            <text x="14" y="45" class="node-title">结果聚合</text>
            <text x="14" y="59" class="node-meta">Topological Merge</text>
          </g>

          <!-- EVALUATOR -->
          <g
            transform="translate(536, 282)"
            class="arch-node"
            :class="{
              'is-selected': selectedRole === 'evaluator',
              'is-step-active': currentStep.activeRole === 'evaluator',
            }"
            data-role="evaluator"
            tabindex="0"
            role="button"
            aria-label="查看 Evaluator 节点详情"
            @click="selectRole('evaluator')"
            @keydown.enter.prevent="selectRole('evaluator')"
            @keydown.space.prevent="selectRole('evaluator')"
          >
            <rect width="128" height="68" rx="6" class="node-body" />
            <rect width="3" height="68" rx="1.5" class="node-accent-bar" />
            <text x="14" y="25" class="node-id">06 · EVALUATOR</text>
            <text x="14" y="45" class="node-title">质量评估</text>
            <text x="14" y="59" class="node-meta">Score &amp; Gate</text>
          </g>

          <!-- GSAP animated data packet -->
          <circle
            ref="packetEl"
            cx="140"
            cy="144"
            r="5"
            class="flow-packet"
            :class="{ 'is-loop': currentStep.isLoop }"
          />
        </svg>
      </div>

      <!-- Execution Walkthrough Bar -->
      <div class="walkthrough-bar">
        <div class="walkthrough-head">
          <div class="walkthrough-title-group">
            <span class="walkthrough-kicker">执行过程讲解</span>
            <span class="step-index mono-num">
              {{ String(stepIndex + 1).padStart(2, '0') }} /
              {{ String(WALKTHROUGH_STEPS.length).padStart(2, '0') }}
            </span>
            <strong class="walkthrough-step-title">{{ currentStep.title }}</strong>
            <span
              class="event-chip mono"
              :class="{ 'is-loop': currentStep.isLoop }"
            >
              {{ currentStep.eventBadge }}
            </span>
          </div>

          <div class="walkthrough-controls">
            <LabButton
              variant="secondary"
              size="sm"
              :disabled="stepIndex === 0"
              data-testid="walkthrough-prev-btn"
              @click="prevStep"
            >
              <SkipBack :size="13" />
              <span>上一步</span>
            </LabButton>

            <LabButton
              variant="primary"
              size="sm"
              data-testid="walkthrough-play-btn"
              @click="toggleAutoPlay"
            >
              <Pause v-if="isAutoPlaying" :size="13" />
              <Play v-else :size="13" />
              <span>{{ isAutoPlaying ? '暂停' : '自动播放' }}</span>
            </LabButton>

            <LabButton
              variant="secondary"
              size="sm"
              :disabled="stepIndex >= WALKTHROUGH_STEPS.length - 1"
              data-testid="walkthrough-next-btn"
              @click="nextStep"
            >
              <span>下一步</span>
              <SkipForward :size="13" />
            </LabButton>

            <LabButton
              variant="ghost"
              size="sm"
              title="重置讲解步骤"
              @click="resetWalkthrough"
            >
              <RotateCcw :size="13" />
              <span>重置</span>
            </LabButton>
          </div>
        </div>

        <p class="walkthrough-narration">{{ currentStep.narration }}</p>

        <div class="walkthrough-footer">
          <span class="state-delta mono">{{ currentStep.stateDelta }}</span>
          <div class="step-dots" role="tablist" aria-label="讲解进度节点">
            <button
              v-for="(step, idx) in WALKTHROUGH_STEPS"
              :key="step.id"
              type="button"
              class="step-dot"
              :class="{
                'is-current': idx === stepIndex,
                'is-passed': idx < stepIndex,
                'is-loop': step.isLoop,
              }"
              :title="`${idx + 1}. ${step.title}`"
              :aria-label="`跳到第 ${idx + 1} 步：${step.title}`"
              @click="goToStep(idx)"
            />
          </div>
        </div>
      </div>
    </div>

    <!-- Right Role Inspector Rail -->
    <aside class="arch-inspector">
      <PanelHeader :title="`${currentDetail.name} · ${currentDetail.cnTitle}`" :meta="currentDetail.subtitle" />

      <div class="inspector-scroll pane-scroll">
        <div class="role-pills">
          <button
            v-for="role in Object.values(ROLE_DETAILS)"
            :key="role.id"
            type="button"
            class="role-mini-tab"
            :class="{ 'is-active': selectedRole === role.id }"
            @click="selectRole(role.id)"
          >
            {{ role.name }}
          </button>
        </div>

        <section class="detail-block">
          <h4 class="detail-heading">核心职责</h4>
          <ul class="detail-list">
            <li v-for="(item, idx) in currentDetail.responsibilities" :key="idx">
              {{ item }}
            </li>
          </ul>
        </section>

        <section class="detail-block">
          <h4 class="detail-heading">输入 / 输出契约</h4>
          <div class="io-row">
            <span class="io-tag">INPUT</span>
            <code class="io-code">{{ currentDetail.inputSpec }}</code>
          </div>
          <div class="io-row">
            <span class="io-tag is-output">OUTPUT</span>
            <code class="io-code">{{ currentDetail.outputSpec }}</code>
          </div>
        </section>

        <section class="detail-block">
          <h4 class="detail-heading">
            <AlertTriangle :size="13" class="inline-icon-warn" />
            <span>常见失败模式与应对</span>
          </h4>
          <div class="failure-list">
            <div
              v-for="(fm, idx) in currentDetail.failureModes"
              :key="idx"
              class="failure-item"
            >
              <div class="failure-mode">{{ fm.mode }}</div>
              <div class="failure-mitigation">{{ fm.mitigation }}</div>
            </div>
          </div>
        </section>

        <section class="detail-block">
          <div class="code-heading-row">
            <h4 class="detail-heading">
              <Code2 :size="13" class="inline-icon-accent" />
              <span>对应 LangGraph 节点</span>
            </h4>
            <span class="node-binding mono">{{ currentDetail.langgraphNode }}</span>
          </div>
          <pre class="lab-code-well"><code>{{ currentDetail.codeSnippet }}</code></pre>
        </section>
      </div>
    </aside>
  </section>
</template>

<style scoped>
.arch-studio {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 400px;
  grid-template-rows: minmax(0, 1fr);
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-canvas);
}

.arch-main {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border-right: 1px solid var(--border-subtle);
}

.explored-counter {
  font-size: 11.5px;
  color: var(--ink-muted);
  margin-right: 4px;
}

.diagram-stage {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px 20px;
  background-color: var(--bg-canvas);
  overflow: hidden;
}

.arch-svg {
  width: 100%;
  height: 100%;
  max-height: 520px;
  display: block;
}

.lane-label {
  fill: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.08em;
}

.edge-path {
  fill: none;
  stroke: var(--border-active);
  stroke-width: 1.6;
  transition:
    stroke var(--transition-fast),
    stroke-width var(--transition-fast);
}

.edge-path.is-active {
  stroke: var(--accent-primary);
  stroke-width: 2.2;
}

.edge-loop-subtle {
  stroke-dasharray: 4 3;
}

.edge-feedback,
.edge-feedback-branch {
  stroke: color-mix(in srgb, var(--status-retrying) 62%, transparent);
  stroke-dasharray: 5 4;
}

.edge-path.is-loop-active {
  stroke: var(--status-retrying);
  stroke-width: 2.2;
}

.edge-pass {
  stroke: color-mix(in srgb, var(--status-completed) 55%, transparent);
}

.edge-pass.is-pass-active {
  stroke: var(--status-completed);
  stroke-width: 2.2;
}

.edge-label {
  fill: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 10.5px;
}

.feedback-badge-text {
  fill: var(--status-retrying);
  font-family: var(--font-sans);
  font-size: 11px;
  font-weight: 500;
}

.pass-badge-text {
  fill: var(--status-completed);
  font-family: var(--font-sans);
  font-size: 11px;
  font-weight: 500;
}

.arch-node {
  cursor: pointer;
}

.node-body {
  fill: var(--bg-surface);
  stroke: var(--border-button);
  stroke-width: 1.25;
  transition:
    fill var(--transition-fast),
    stroke var(--transition-fast);
}

.node-accent-bar {
  fill: var(--border-active);
  transition: fill var(--transition-fast);
}

.arch-node:hover .node-body {
  fill: var(--bg-surface);
  stroke: var(--accent-primary);
}

.arch-node.is-selected .node-body {
  fill: var(--bg-surface);
  stroke: var(--accent-primary);
  stroke-width: 1.75;
}

.arch-node.is-selected .node-accent-bar {
  fill: var(--accent-primary);
}

.arch-node.is-step-active .node-body {
  stroke: var(--accent-highlight);
  stroke-width: 2;
}

.arch-node.is-step-active .node-accent-bar {
  fill: var(--accent-highlight);
}

.node-id {
  fill: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 500;
  letter-spacing: 0.04em;
}

.node-title {
  fill: var(--ink-primary);
  font-family: var(--font-sans);
  font-size: 13px;
  font-weight: 600;
}

.node-meta {
  fill: var(--ink-secondary);
  font-family: var(--font-mono);
  font-size: 10.5px;
}

.worker-chip {
  fill: var(--ink-secondary);
  font-family: var(--font-mono);
  font-size: 10px;
}

.flow-packet {
  fill: var(--accent-highlight);
  stroke: var(--ink-primary);
  stroke-width: 1.5;
  pointer-events: none;
}

.flow-packet.is-loop {
  fill: var(--status-retrying);
}

/* Walkthrough Bar */
.walkthrough-bar {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 18px;
  background-color: var(--bg-panel);
  border-top: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.walkthrough-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.walkthrough-title-group {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.walkthrough-kicker {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-muted);
  letter-spacing: 0.03em;
}

.step-index {
  font-size: 12px;
  font-weight: 600;
  color: var(--accent-highlight);
  padding: 2px 6px;
  background-color: var(--accent-tint);
  border-radius: var(--radius-control);
}

.walkthrough-step-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
}

.event-chip {
  font-size: 11.5px;
  padding: 2px 7px;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  color: var(--status-ready);
}

.event-chip.is-loop {
  color: var(--status-retrying);
  border-color: color-mix(in srgb, var(--status-retrying) 45%, transparent);
}

.walkthrough-controls {
  display: flex;
  align-items: center;
  gap: 6px;
}

.walkthrough-narration {
  font-size: 13.5px;
  color: var(--ink-secondary);
  line-height: 1.55;
  max-width: 78ch;
}

.walkthrough-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 4px;
}

.state-delta {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.step-dots {
  display: flex;
  align-items: center;
  gap: 6px;
}

.step-dot {
  width: 20px;
  height: 5px;
  padding: 0;
  border: none;
  border-radius: 2px;
  background-color: var(--border-subtle);
  transition: background-color var(--transition-fast);
}

.step-dot:hover {
  background-color: var(--border-active);
}

.step-dot.is-passed {
  background-color: var(--accent-primary);
}

.step-dot.is-current {
  background-color: var(--accent-highlight);
}

.step-dot.is-current.is-loop {
  background-color: var(--status-retrying);
}

/* Right Role Inspector */
.arch-inspector {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background-color: var(--bg-panel);
}

.inspector-scroll {
  flex: 1;
  padding: 12px 14px 20px;
  display: flex;
  flex-direction: column;
  gap: 0;
}

.role-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--border-subtle);
}

.role-mini-tab {
  height: 26px;
  padding: 0 8px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface);
  color: var(--ink-secondary);
  font-family: var(--font-mono);
  font-size: 11.5px;
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast),
    color var(--transition-fast);
}

.role-mini-tab:hover {
  background-color: var(--bg-active);
  color: var(--ink-primary);
}

.role-mini-tab.is-active {
  background-color: var(--accent-tint);
  border-color: var(--accent-border);
  color: var(--ink-primary);
}

.detail-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px 0;
  border-bottom: 1px solid var(--border-subtle);
}

.detail-block:last-child {
  border-bottom: none;
}

.detail-heading {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-primary);
  letter-spacing: 0.02em;
}

.inline-icon-warn {
  color: var(--status-retrying);
}

.inline-icon-accent {
  color: var(--accent-highlight);
}

.detail-list {
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  color: var(--ink-secondary);
  line-height: 1.5;
}

.io-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  background-color: var(--bg-well);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-panel);
}

.io-tag {
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 600;
  color: var(--status-ready);
}

.io-tag.is-output {
  color: var(--status-completed);
}

.io-code {
  font-size: 12px;
  color: var(--ink-primary);
  word-break: break-word;
}

.failure-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.failure-item {
  padding: 8px 10px;
  background-color: var(--bg-well);
  border-left: 2px solid var(--status-retrying);
  border-radius: 0 var(--radius-control) var(--radius-control) 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.failure-mode {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink-primary);
}

.failure-mitigation {
  font-size: 12px;
  color: var(--ink-secondary);
  line-height: 1.45;
}

.code-heading-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.node-binding {
  font-size: 11px;
  color: var(--ink-muted);
}

@media (max-width: 960px) {
  .arch-studio {
    grid-template-columns: 1fr;
    height: auto;
  }

  .arch-main {
    border-right: none;
    border-bottom: 1px solid var(--border-subtle);
  }

  .diagram-stage {
    padding: 12px;
  }
}
</style>
