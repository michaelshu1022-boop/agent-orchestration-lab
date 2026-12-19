"""LangGraph StateGraph orchestration workflow.

Graph topology:
    START -> planner -> router -> scheduler <-> worker -> aggregator -> evaluator
                                      ^                                     |
                                      |---------- replan (if failed) -------+
                                                                            |
                                                                           END
"""

from __future__ import annotations

import uuid
from typing import Any, Literal, TypedDict

from langgraph.graph import END, START, StateGraph

from app.graph.scheduler import DagScheduler, EventEmitter, ExecutionController
from app.mock.evaluator import aggregate_outputs, build_replan_task, evaluate_outputs
from app.mock.worker import TaskExecutionError, execute_task
from app.providers.registry import get_default_agents, get_default_models
from app.providers.router import route_plan, route_task
from app.schemas import (
    AgentSpec,
    AggregationResult,
    EvaluationResult,
    ModelSpec,
    Plan,
    RunConfig,
    RunEvent,
    TaskNode,
    TaskStatus,
    validate_plan_dag,
)


class OrchestrationState(TypedDict, total=False):
    """Mutable workflow state passed across LangGraph nodes."""

    run_id: str
    plan: Plan
    config: RunConfig
    agents: list[AgentSpec]
    models: list[ModelSpec]
    statuses: dict[str, TaskStatus]
    attempts: dict[str, int]
    outputs: dict[str, str]
    errors: dict[str, str]
    ready_wave: list[str]
    aggregation: AggregationResult | None
    evaluation: EvaluationResult | None
    eval_round: int
    replan_count: int
    resume_from_scheduler: bool
    terminal_failed: bool
    cancelled: bool


def _merge_inserted_task(
    plan: Plan,
    task: TaskNode,
    depends_on: list[str],
    agents: list[AgentSpec],
    models: list[ModelSpec],
    config: RunConfig,
) -> tuple[Plan, TaskNode]:
    merged_deps = list(dict.fromkeys([*task.depends_on, *depends_on]))
    candidate = task.model_copy(update={"depends_on": merged_deps})
    if not candidate.agent_id or not candidate.model_id:
        decision = route_task(
            candidate,
            agents=agents,
            models=models,
            policy=config.routing_policy,
        )
        candidate = candidate.model_copy(
            update={
                "agent_id": decision.agent.id,
                "model_id": decision.model.id,
                "route_reason": decision.reason,
            }
        )
    new_tasks = [*plan.tasks, candidate]
    validate_plan_dag(new_tasks)
    return plan.model_copy(update={"tasks": new_tasks}), candidate


def build_orchestration_graph(
    emitter: EventEmitter,
    controller: ExecutionController,
):
    """Compile the LangGraph ``StateGraph`` bound to ``emitter`` & ``controller``."""

    def entry_branch(state: OrchestrationState) -> Literal["planner", "scheduler"]:
        return "scheduler" if state.get("resume_from_scheduler") else "planner"

    async def planner_node(state: OrchestrationState) -> OrchestrationState:
        plan = state["plan"]
        config = state["config"]
        DagScheduler.validate(plan)

        await emitter.emit(
            "run_started",
            payload={
                "plan_id": plan.plan_id,
                "goal": plan.goal,
                "task_count": len(plan.tasks),
                "routing_policy": config.routing_policy,
                "seed": config.seed,
                "speed": config.speed,
            },
        )
        await emitter.log(
            "planner",
            f"已接收目标「{plan.goal}」，DAG 校验通过（共 {len(plan.tasks)} 个子任务，无依赖环）。",
        )
        await emitter.emit(
            "plan_ready",
            payload={"plan": plan.model_dump(mode="json")},
        )

        statuses: dict[str, TaskStatus] = {t.id: "pending" for t in plan.tasks}
        attempts: dict[str, int] = {t.id: 0 for t in plan.tasks}
        return {
            "statuses": statuses,
            "attempts": attempts,
            "outputs": {},
            "errors": {},
            "ready_wave": [],
            "aggregation": None,
            "evaluation": None,
            "eval_round": 0,
            "replan_count": 0,
            "terminal_failed": False,
            "cancelled": False,
        }

    async def router_node(state: OrchestrationState) -> OrchestrationState:
        plan = state["plan"]
        config = state["config"]
        agents = state["agents"]
        models = state["models"]

        routed_plan = route_plan(
            plan,
            agents=agents,
            models=models,
            policy=config.routing_policy,
        )
        await emitter.log(
            "router",
            f"按策略 {config.routing_policy} 完成 {len(routed_plan.tasks)} 个任务的 Agent 与模型路由。",
        )
        for task in routed_plan.tasks:
            await emitter.emit(
                "agent_routed",
                task_id=task.id,
                agent_id=task.agent_id,
                model_id=task.model_id,
                payload={
                    "task_type": task.task_type,
                    "complexity": task.complexity,
                    "routing_policy": config.routing_policy,
                    "route_reason": task.route_reason,
                },
            )
        return {"plan": routed_plan}

    async def scheduler_node(state: OrchestrationState) -> OrchestrationState:
        plan = state["plan"]
        config = state["config"]
        agents = state["agents"]
        models = state["models"]
        statuses = dict(state["statuses"])
        attempts = dict(state["attempts"])
        errors = dict(state["errors"])

        async def apply_pending_controls() -> None:
            nonlocal plan
            for pending in controller.drain_insertions():
                try:
                    plan, inserted = _merge_inserted_task(
                        plan, pending.task, pending.depends_on, agents, models, config
                    )
                    statuses[inserted.id] = "pending"
                    attempts.setdefault(inserted.id, 0)
                    await emitter.emit(
                        "task_inserted",
                        task_id=inserted.id,
                        agent_id=inserted.agent_id,
                        model_id=inserted.model_id,
                        payload={
                            "task": inserted.model_dump(mode="json"),
                            "depends_on": inserted.depends_on,
                            "source": "manual",
                            "plan": plan.model_dump(mode="json"),
                        },
                    )
                    await emitter.log(
                        "scheduler",
                        f"动态插入任务 {inserted.id}「{inserted.title}」，依赖 {inserted.depends_on or '无'}。",
                        task_id=inserted.id,
                    )
                except ValueError as exc:
                    await emitter.log(
                        "scheduler",
                        f"拒绝动态插入任务 {pending.task.id}：{exc}",
                        level="error",
                        task_id=pending.task.id,
                    )

            for retry_tid in controller.drain_retries():
                if retry_tid in statuses:
                    statuses[retry_tid] = "retrying"
                    errors.pop(retry_tid, None)
                    await emitter.emit(
                        "task_retry",
                        task_id=retry_tid,
                        payload={
                            "manual": True,
                            "reason": "用户触发手动重试",
                        },
                    )

        await apply_pending_controls()

        # Wait on pause / single-step control gate before advancing a beat
        can_proceed = await controller.wait_for_beat(
            on_paused_wake=apply_pending_controls
        )
        if not can_proceed:
            return {
                "plan": plan,
                "statuses": statuses,
                "attempts": attempts,
                "errors": errors,
                "ready_wave": [],
                "cancelled": True,
            }

        await apply_pending_controls()

        frontier = DagScheduler.compute_frontier(plan.tasks, statuses)
        tasks_by_id = {t.id: t for t in plan.tasks}

        for tid, unmet in frontier.waiting_on.items():
            if statuses.get(tid) != "waiting":
                statuses[tid] = "waiting"
                task = tasks_by_id[tid]
                await emitter.emit(
                    "task_waiting",
                    task_id=tid,
                    agent_id=task.agent_id,
                    model_id=task.model_id,
                    payload={"waiting_on": unmet},
                )

        for tid in frontier.ready_ids:
            statuses[tid] = "ready"
            task = tasks_by_id[tid]
            await emitter.emit(
                "task_ready",
                task_id=tid,
                agent_id=task.agent_id,
                model_id=task.model_id,
                payload={"wave_size": len(frontier.ready_ids)},
            )

        if frontier.ready_ids:
            parallel_note = (
                f"并行派发 {len(frontier.ready_ids)} 个独立任务"
                if len(frontier.ready_ids) > 1
                else "派发 1 个就绪任务"
            )
            await emitter.log(
                "scheduler",
                f"调度节拍：{parallel_note} ({', '.join(frontier.ready_ids)})。",
            )
            return {
                "plan": plan,
                "statuses": statuses,
                "attempts": attempts,
                "errors": errors,
                "ready_wave": frontier.ready_ids,
                "terminal_failed": False,
                "cancelled": False,
            }

        if frontier.failed_ids and not frontier.all_completed:
            await emitter.log(
                "scheduler",
                f"任务 {', '.join(frontier.failed_ids)} 重试次数耗尽，下游任务受阻，等待手动重试或重置。",
                level="error",
            )
            await emitter.emit(
                "run_failed",
                payload={
                    "reason": "存在超出最大重试次数的失败任务，可使用 retry 命令手动重试。",
                    "failed_tasks": frontier.failed_ids,
                    "recoverable": True,
                },
            )
            return {
                "plan": plan,
                "statuses": statuses,
                "attempts": attempts,
                "errors": errors,
                "ready_wave": [],
                "terminal_failed": True,
                "cancelled": False,
            }

        return {
            "plan": plan,
            "statuses": statuses,
            "attempts": attempts,
            "errors": errors,
            "ready_wave": [],
            "terminal_failed": False,
            "cancelled": False,
        }

    def scheduler_branch(
        state: OrchestrationState,
    ) -> Literal["worker", "aggregator", "__end__"]:
        if state.get("cancelled") or state.get("terminal_failed"):
            return END
        if state.get("ready_wave"):
            return "worker"
        return "aggregator"

    async def worker_node(state: OrchestrationState) -> OrchestrationState:
        plan = state["plan"]
        config = state["config"]
        agents_by_id = {a.id: a for a in state["agents"]}
        models_by_id = {m.id: m for m in state["models"]}
        tasks_by_id = {t.id: t for t in plan.tasks}

        statuses = dict(state["statuses"])
        attempts = dict(state["attempts"])
        outputs = dict(state["outputs"])
        errors = dict(state["errors"])

        ready_tasks = [tasks_by_id[tid] for tid in state["ready_wave"]]

        async def run_one(task: TaskNode) -> tuple[str, TaskStatus, int, str | None, str | None]:
            agent = agents_by_id.get(task.agent_id) or state["agents"][0]
            model = models_by_id.get(task.model_id) or state["models"][0]
            attempt = attempts.get(task.id, 0) + 1

            await emitter.emit(
                "task_dispatched",
                task_id=task.id,
                agent_id=agent.id,
                model_id=model.id,
                payload={"attempt": attempt, "depends_on": task.depends_on},
            )
            await emitter.emit(
                "task_started",
                task_id=task.id,
                agent_id=agent.id,
                model_id=model.id,
                payload={"attempt": attempt},
            )

            async def emit_token(chunk: str) -> None:
                await emitter.emit(
                    "task_token",
                    task_id=task.id,
                    agent_id=agent.id,
                    model_id=model.id,
                    payload={"chunk": chunk, "attempt": attempt},
                )

            upstream = {dep: outputs.get(dep, "") for dep in task.depends_on}
            try:
                result = await execute_task(
                    goal=plan.goal,
                    task=task,
                    agent=agent,
                    model=model,
                    upstream_outputs=upstream,
                    config=config,
                    attempt=attempt,
                    on_token=emit_token,
                )
            except TaskExecutionError as exc:
                will_retry = attempt <= config.max_retries
                await emitter.emit(
                    "task_failed",
                    task_id=task.id,
                    agent_id=agent.id,
                    model_id=model.id,
                    payload={
                        "error": str(exc),
                        "attempt": attempt,
                        "injected": exc.injected,
                        "will_retry": will_retry,
                    },
                )
                await emitter.log(
                    "worker",
                    f"任务 {task.id} 第 {attempt} 次执行失败：{exc}",
                    level="warn" if will_retry else "error",
                    task_id=task.id,
                    agent_id=agent.id,
                    model_id=model.id,
                )
                if will_retry:
                    await emitter.emit(
                        "task_retry",
                        task_id=task.id,
                        agent_id=agent.id,
                        model_id=model.id,
                        payload={
                            "attempt": attempt + 1,
                            "max_retries": config.max_retries,
                            "reason": str(exc),
                        },
                    )
                    return (task.id, "retrying", attempt, None, str(exc))
                return (task.id, "failed", attempt, None, str(exc))

            if result.fallback_log:
                await emitter.log(
                    "worker",
                    result.fallback_log,
                    level="warn",
                    task_id=task.id,
                    agent_id=agent.id,
                    model_id=model.id,
                )

            await emitter.emit(
                "task_completed",
                task_id=task.id,
                agent_id=agent.id,
                model_id=model.id,
                payload=result.payload.model_dump(mode="json"),
            )
            await emitter.log(
                "worker",
                (
                    f"任务 {task.id} 完成（{agent.id}/{model.id}，"
                    f"{result.payload.latency_ms}ms，{result.payload.total_tokens} tokens）。"
                ),
                task_id=task.id,
                agent_id=agent.id,
                model_id=model.id,
            )
            return (task.id, "completed", attempt, result.payload.output, None)

        wave_results = await DagScheduler.dispatch_wave(ready_tasks, run_one)
        for tid, status, attempt, output, err in wave_results:
            statuses[tid] = status
            attempts[tid] = attempt
            if output is not None:
                outputs[tid] = output
                errors.pop(tid, None)
            elif err is not None:
                errors[tid] = err

        return {
            "statuses": statuses,
            "attempts": attempts,
            "outputs": outputs,
            "errors": errors,
            "ready_wave": [],
        }

    async def aggregator_node(state: OrchestrationState) -> OrchestrationState:
        plan = state["plan"]
        outputs = state["outputs"]

        await emitter.emit(
            "aggregation_started",
            payload={"task_count": len(outputs)},
        )
        await emitter.log(
            "aggregator",
            f"开始按拓扑依赖顺序聚合 {len(outputs)} 个子任务产出。",
        )
        aggregation = aggregate_outputs(plan, outputs)
        await emitter.emit(
            "aggregation_completed",
            payload=aggregation.model_dump(mode="json"),
        )
        return {"aggregation": aggregation}

    async def evaluator_node(state: OrchestrationState) -> OrchestrationState:
        plan = state["plan"]
        config = state["config"]
        outputs = state["outputs"]
        aggregation = state["aggregation"] or aggregate_outputs(plan, outputs)
        eval_round = state.get("eval_round", 0) + 1
        replan_count = state.get("replan_count", 0)
        failed_ids = {
            tid for tid, st in state["statuses"].items() if st == "failed"
        }

        await emitter.emit(
            "evaluation_started",
            payload={"round": eval_round},
        )
        evaluation = evaluate_outputs(
            plan,
            outputs,
            aggregation,
            config,
            eval_round=eval_round,
            failed_task_ids=failed_ids,
        )

        if evaluation.passed:
            await emitter.emit(
                "evaluation_completed",
                payload=evaluation.model_dump(mode="json"),
            )
            await emitter.log(
                "evaluator",
                f"第 {eval_round} 轮评估通过（总分 {evaluation.score}）。",
            )
            await emitter.emit(
                "run_completed",
                payload={
                    "score": evaluation.score,
                    "passed": True,
                    "eval_round": eval_round,
                    "completed_tasks": sum(
                        1 for st in state["statuses"].values() if st == "completed"
                    ),
                    "total_tasks": len(plan.tasks),
                },
            )
        else:
            await emitter.emit(
                "evaluation_failed",
                payload=evaluation.model_dump(mode="json"),
            )
            await emitter.log(
                "evaluator",
                f"第 {eval_round} 轮评估未通过（总分 {evaluation.score}）：{evaluation.feedback}",
                level="warn",
            )
            if replan_count >= config.max_replans:
                await emitter.emit(
                    "run_failed",
                    payload={
                        "reason": f"评估未通过且已达到最大重规划次数 ({config.max_replans})。",
                        "score": evaluation.score,
                        "recoverable": False,
                    },
                )

        return {
            "evaluation": evaluation,
            "eval_round": eval_round,
        }

    def evaluator_branch(state: OrchestrationState) -> Literal["replan", "__end__"]:
        evaluation = state.get("evaluation")
        config = state["config"]
        replan_count = state.get("replan_count", 0)
        if evaluation is not None and not evaluation.passed:
            if replan_count < config.max_replans:
                return "replan"
        return END

    async def replan_node(state: OrchestrationState) -> OrchestrationState:
        plan = state["plan"]
        config = state["config"]
        agents = state["agents"]
        models = state["models"]
        evaluation = state["evaluation"]
        replan_round = state.get("replan_count", 0) + 1

        assert evaluation is not None
        raw_fix_task = build_replan_task(plan, evaluation, replan_round)
        decision = route_task(
            raw_fix_task,
            agents=agents,
            models=models,
            policy=config.routing_policy,
        )
        fix_task = raw_fix_task.model_copy(
            update={
                "agent_id": decision.agent.id,
                "model_id": decision.model.id,
                "route_reason": decision.reason,
            }
        )

        new_tasks = [*plan.tasks, fix_task]
        validate_plan_dag(new_tasks)
        updated_plan = plan.model_copy(update={"tasks": new_tasks})

        statuses = dict(state["statuses"])
        attempts = dict(state["attempts"])
        statuses[fix_task.id] = "pending"
        attempts[fix_task.id] = 0

        await emitter.emit(
            "replan",
            task_id=fix_task.id,
            agent_id=fix_task.agent_id,
            model_id=fix_task.model_id,
            payload={
                "round": replan_round,
                "reason": evaluation.feedback,
                "strategy": "insert_review_fix_task",
                "inserted_tasks": [fix_task.model_dump(mode="json")],
                "added_tasks": [fix_task.model_dump(mode="json")],
                "updated_plan": updated_plan.model_dump(mode="json"),
                "plan": updated_plan.model_dump(mode="json"),
            },
        )
        await emitter.emit(
            "task_inserted",
            task_id=fix_task.id,
            agent_id=fix_task.agent_id,
            model_id=fix_task.model_id,
            payload={
                "task": fix_task.model_dump(mode="json"),
                "depends_on": fix_task.depends_on,
                "source": "replan",
                "plan": updated_plan.model_dump(mode="json"),
            },
        )
        await emitter.log(
            "planner",
            (
                f"触发第 {replan_round} 轮重规划：插入任务 {fix_task.id}「{fix_task.title}」，"
                f"依赖 {fix_task.depends_on}，路由至 {fix_task.agent_id}/{fix_task.model_id}。"
            ),
            task_id=fix_task.id,
            agent_id=fix_task.agent_id,
            model_id=fix_task.model_id,
        )
        return {
            "plan": updated_plan,
            "statuses": statuses,
            "attempts": attempts,
            "replan_count": replan_round,
        }

    graph = StateGraph(OrchestrationState)
    graph.add_node("planner", planner_node)
    graph.add_node("router", router_node)
    graph.add_node("scheduler", scheduler_node)
    graph.add_node("worker", worker_node)
    graph.add_node("aggregator", aggregator_node)
    graph.add_node("evaluator", evaluator_node)
    graph.add_node("replan", replan_node)

    graph.add_conditional_edges(
        START,
        entry_branch,
        {"planner": "planner", "scheduler": "scheduler"},
    )
    graph.add_edge("planner", "router")
    graph.add_edge("router", "scheduler")
    graph.add_conditional_edges(
        "scheduler",
        scheduler_branch,
        {"worker": "worker", "aggregator": "aggregator", END: END},
    )
    graph.add_edge("worker", "scheduler")
    graph.add_edge("aggregator", "evaluator")
    graph.add_conditional_edges(
        "evaluator",
        evaluator_branch,
        {"replan": "replan", END: END},
    )
    graph.add_edge("replan", "scheduler")

    return graph.compile()


class OrchestrationRunner:
    """High-level stateful runner wrapping the compiled LangGraph workflow."""

    def __init__(
        self,
        plan: Plan,
        config: RunConfig,
        *,
        sink: Any = None,
        run_id: str | None = None,
    ) -> None:
        self.run_id = run_id or f"run_{uuid.uuid4().hex[:10]}"
        self.emitter = EventEmitter(self.run_id, sink=sink)
        self.controller = ExecutionController()
        self.graph = build_orchestration_graph(self.emitter, self.controller)

        agents = config.agents if config.agents else get_default_agents()
        models = config.models if config.models else get_default_models()
        self.state: OrchestrationState = {
            "run_id": self.run_id,
            "plan": plan,
            "config": config,
            "agents": agents,
            "models": models,
            "resume_from_scheduler": False,
        }

    async def run(self) -> OrchestrationState:
        """Execute the full workflow from Planner to Evaluator (with replan loop)."""
        self.state = await self.graph.ainvoke(
            self.state,
            config={"recursion_limit": 120},
        )
        return self.state

    async def continue_from_scheduler(self) -> OrchestrationState:
        """Resume a halted/completed run from the scheduler (e.g. manual retry/insert)."""
        resume_state = dict(self.state)
        resume_state["resume_from_scheduler"] = True
        resume_state["terminal_failed"] = False
        resume_state["cancelled"] = False
        self.state = await self.graph.ainvoke(
            resume_state,
            config={"recursion_limit": 120},
        )
        return self.state

    @property
    def events(self) -> list[RunEvent]:
        return self.emitter.history
