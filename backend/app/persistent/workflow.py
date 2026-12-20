"""LangGraph StateGraph engine for Persistent Execution Lab.

Graph topology (bounded by explicit exit guards in ``loop_controller``):
    START -> loop_controller
    loop_controller -> (planning | END)
    planning -> execution -> verification -> reflection -> replanning -> loop_controller

Key mechanisms:
  - Explicit exit conditions: ``completed``, ``max_iterations``,
    ``budget_exhausted``, ``timeout``, ``user_terminated``.
  - SQLite state & Checkpoint persistence on every iteration and fault boundary.
  - Fault recovery (``tool_failure``, ``model_timeout``, ``task_interrupted``)
    via Checkpoint save -> restore -> bounded retry.
  - Human-in-the-loop gates: pause/resume, key action approval/rejection,
    live plan updates, memory guidance injection, and forced termination.
"""

from __future__ import annotations

import asyncio
import time
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any, Literal, TypedDict

from langgraph.graph import END, START, StateGraph

from app.persistent.presets import IterationBlueprint, get_scenario_blueprint
from app.persistent.schemas import (
    CheckpointSnapshot,
    IterationRecord,
    MemoryEntry,
    PendingApproval,
    PersistentEvent,
    PersistentEventType,
    PersistentFaultInjection,
    PersistentFaultType,
    PersistentRole,
    PersistentRunConfig,
    PersistentRunState,
    PersistentStage,
    PersistentSubtask,
    ToolCallRecord,
    VerificationCheck,
)
from app.persistent.store import PersistentSQLiteStore, get_persistent_store
from app.providers.llm_client import call_openai_compatible
from app.providers.registry import get_default_models

PersistentEventSink = Callable[[PersistentEvent], Awaitable[None]]


class PersistentEventEmitter:
    """Monotonic sequence emitter for ``PersistentEvent`` frames."""

    def __init__(
        self,
        run_id: str,
        sink: PersistentEventSink | None = None,
    ) -> None:
        self.run_id = run_id
        self._sink = sink
        self._seq = 0
        self._lock = asyncio.Lock()
        self.history: list[PersistentEvent] = []

    async def emit(
        self,
        event_type: PersistentEventType,
        *,
        stage: PersistentStage,
        role: PersistentRole,
        iteration: int,
        payload: dict[str, Any] | None = None,
    ) -> PersistentEvent:
        async with self._lock:
            self._seq += 1
            event = PersistentEvent(
                seq=self._seq,
                run_id=self.run_id,
                ts=round(time.time(), 4),
                type=event_type,
                stage=stage,
                role=role,
                iteration=iteration,
                payload=payload or {},
            )
            self.history.append(event)
            if self._sink is not None:
                await self._sink(event)
            return event

    async def log(
        self,
        message: str,
        *,
        stage: PersistentStage,
        role: PersistentRole,
        iteration: int,
        level: Literal["info", "warn", "error"] = "info",
    ) -> PersistentEvent:
        return await self.emit(
            "log",
            stage=stage,
            role=role,
            iteration=iteration,
            payload={"level": level, "message": message},
        )


@dataclass
class ApprovalDecision:
    approved: bool
    comment: str = ""


class PersistentController:
    """Async human-in-the-loop control gate for a persistent run."""

    def __init__(self) -> None:
        self._paused = False
        self._terminated = False
        self._terminate_reason = ""
        self._wake_event = asyncio.Event()
        self._wake_event.set()

        self._approval_event = asyncio.Event()
        self._approval_decision: ApprovalDecision | None = None
        self._awaiting_approval = False

        self._pending_plan: list[PersistentSubtask] | None = None
        self._pending_guidance: list[str] = []
        self._pending_faults: list[PersistentFaultInjection] = []

    @property
    def is_paused(self) -> bool:
        return self._paused

    @property
    def is_terminated(self) -> bool:
        return self._terminated

    @property
    def terminate_reason(self) -> str:
        return self._terminate_reason or "用户主动终止长期任务"

    @property
    def is_awaiting_approval(self) -> bool:
        return self._awaiting_approval

    def pause(self) -> bool:
        if self._paused or self._terminated:
            return False
        self._paused = True
        self._wake_event.clear()
        return True

    def resume(self) -> bool:
        if not self._paused:
            return False
        self._paused = False
        self._wake_event.set()
        return True

    def terminate(self, reason: str = "用户主动终止长期任务") -> None:
        self._terminated = True
        self._terminate_reason = reason
        self._paused = False
        self._wake_event.set()
        self._approval_event.set()

    def begin_approval(self) -> None:
        """Arm the approval gate before emitting ``approval_requested``."""
        self._awaiting_approval = True
        self._approval_decision = None
        self._approval_event.clear()

    def resolve_approval(self, approved: bool, comment: str = "") -> bool:
        if not self._awaiting_approval:
            return False
        self._approval_decision = ApprovalDecision(approved=approved, comment=comment)
        self._approval_event.set()
        return True

    def queue_plan_update(self, plan: list[PersistentSubtask]) -> None:
        self._pending_plan = [item.model_copy(deep=True) for item in plan]

    def pop_plan_update(self) -> list[PersistentSubtask] | None:
        plan = self._pending_plan
        self._pending_plan = None
        return plan

    def queue_guidance(self, content: str) -> None:
        cleaned = content.strip()
        if cleaned:
            self._pending_guidance.append(cleaned)

    def drain_guidance(self) -> list[str]:
        items = list(self._pending_guidance)
        self._pending_guidance.clear()
        return items

    def queue_fault(
        self,
        fault_type: PersistentFaultType,
        detail: str = "",
        *,
        iteration: int = 1,
    ) -> None:
        self._pending_faults.append(
            PersistentFaultInjection(
                iteration=max(1, iteration),
                fault_type=fault_type,
                detail=detail,
            )
        )

    def pop_live_fault(self) -> PersistentFaultInjection | None:
        if not self._pending_faults:
            return None
        return self._pending_faults.pop(0)

    async def wait_if_paused(self) -> bool:
        """Suspend while paused; returns False if terminated."""
        while self._paused and not self._terminated:
            self._wake_event.clear()
            await self._wake_event.wait()
        return not self._terminated

    async def wait_for_approval(self) -> ApprovalDecision | None:
        """Block until user approves, rejects, or terminates. None means terminated."""
        try:
            if self._approval_decision is None and not self._terminated:
                await self._approval_event.wait()
            if self._terminated:
                return None
            return self._approval_decision
        finally:
            self._awaiting_approval = False


class GraphLoopState(TypedDict, total=False):
    """State passed across LangGraph nodes during a persistent run."""

    run_state: PersistentRunState
    last_verification_passed: bool
    current_action_summary: str
    current_tool_calls: list[ToolCallRecord]
    current_checks: list[VerificationCheck]
    current_score: int
    current_reflection: str
    current_replan_summary: str
    current_fault_recovered: dict[str, Any] | None
    current_iter_tokens: int
    current_iter_duration_ms: int
    current_state_changes: list[str]
    current_stages: list[PersistentStage]
    approval_rejected_this_round: bool
    should_continue: bool


async def _sleep_scaled(base_ms: int, speed: float) -> None:
    delay = max(0.015, (base_ms / max(speed, 0.25)) / 1000.0)
    await asyncio.sleep(delay)


def _fault_label(fault_type: PersistentFaultType) -> str:
    return {
        "tool_failure": "工具调用失败",
        "model_timeout": "模型响应超时",
        "task_interrupted": "任务意外中断",
    }[fault_type]


def _select_round_blueprint(
    goal: str,
    preset_id: str | None,
    iteration: int,
) -> IterationBlueprint:
    bp = get_scenario_blueprint(goal, preset_id)
    idx = min(max(0, iteration - 1), len(bp.rounds) - 1)
    return bp.rounds[idx]


def build_persistent_graph(
    emitter: PersistentEventEmitter,
    controller: PersistentController,
    store: PersistentSQLiteStore,
):
    """Compile the LangGraph ``StateGraph`` for the persistent execution loop."""

    def _save_snapshot(
        run_state: PersistentRunState,
        *,
        stage: PersistentStage,
        reason: str,
    ) -> CheckpointSnapshot:
        now = round(time.time(), 4)
        cp_id = f"cp_{run_state.iteration}_{uuid.uuid4().hex[:6]}"
        snapshot = CheckpointSnapshot(
            checkpoint_id=cp_id,
            run_id=run_state.run_id,
            iteration=run_state.iteration,
            stage=stage,
            reason=reason,
            tokens_used=run_state.tokens_used,
            elapsed_ms=run_state.elapsed_ms,
            plan=[s.model_copy(deep=True) for s in run_state.plan],
            memory_count=len(run_state.memory),
            created_at=now,
        )
        run_state.checkpoints.append(snapshot)
        run_state.updated_at = now
        store.save_checkpoint(snapshot, run_state)
        return snapshot

    async def _flush_live_controls(
        run_state: PersistentRunState,
        stage: PersistentStage,
        role: PersistentRole,
        state_changes: list[str],
    ) -> None:
        updated_plan = controller.pop_plan_update()
        if updated_plan is not None:
            run_state.plan = updated_plan
            now = round(time.time(), 4)
            entry = MemoryEntry(
                id=f"mem_{uuid.uuid4().hex[:8]}",
                iteration=run_state.iteration,
                kind="plan_change",
                content=f"人工更新了执行计划（当前共 {len(updated_plan)} 项子任务）。",
                ts=now,
            )
            run_state.memory.append(entry)
            run_state.updated_at = now
            state_changes.append("应用人工修改后的执行计划")
            store.save_run(run_state)
            await emitter.emit(
                "plan_updated",
                stage=stage,
                role="planner",
                iteration=run_state.iteration,
                payload={
                    "source": "human",
                    "plan": [s.model_dump(mode="json") for s in run_state.plan],
                },
            )

        for content in controller.drain_guidance():
            now = round(time.time(), 4)
            entry = MemoryEntry(
                id=f"mem_{uuid.uuid4().hex[:8]}",
                iteration=run_state.iteration,
                kind="user_guidance",
                content=content,
                ts=now,
            )
            run_state.memory.append(entry)
            run_state.updated_at = now
            state_changes.append(f"注入人工补充信息：{content[:36]}")
            store.save_run(run_state)
            await emitter.emit(
                "guidance_added",
                stage=stage,
                role="memory",
                iteration=run_state.iteration,
                payload={"entry": entry.model_dump(mode="json")},
            )

    async def loop_controller_node(state: GraphLoopState) -> GraphLoopState:
        run_state = state["run_state"]
        config = run_state.config

        await _flush_live_controls(
            run_state,
            run_state.current_stage,
            "loop_controller",
            [],
        )

        can_continue = await controller.wait_if_paused()
        now = round(time.time(), 4)

        exit_status: Literal[
            "completed",
            "max_iterations",
            "budget_exhausted",
            "timeout",
            "user_terminated",
        ] | None = None
        exit_reason = ""

        if not can_continue or controller.is_terminated:
            exit_status = "user_terminated"
            exit_reason = controller.terminate_reason
        elif state.get("last_verification_passed", False):
            exit_status = "completed"
            exit_reason = (
                f"第 {run_state.iteration} 轮验证全部通过，长期目标已达成并正常退出。"
            )
        elif run_state.elapsed_ms >= config.max_duration_sec * 1000:
            exit_status = "timeout"
            exit_reason = (
                f"累计执行耗时 {run_state.elapsed_ms}ms 达到最大时长上限 "
                f"{config.max_duration_sec}s，已安全保存状态并终止循环。"
            )
        elif run_state.tokens_used >= config.token_budget:
            exit_status = "budget_exhausted"
            exit_reason = (
                f"累计 Token 消耗 {run_state.tokens_used} 达到预算上限 "
                f"{config.token_budget}，停止后续迭代。"
            )
        elif run_state.iteration >= config.max_iterations:
            exit_status = "max_iterations"
            exit_reason = (
                f"已达到最大迭代次数限制 ({config.max_iterations} 轮)，"
                "循环控制器强制收敛退出。"
            )

        if exit_status is not None:
            run_state.status = exit_status
            run_state.exit_reason = exit_reason
            run_state.current_role = "loop_controller"
            run_state.updated_at = now
            store.save_run(run_state)
            await emitter.log(
                f"Loop Controller 触发退出条件 [{exit_status}]：{exit_reason}",
                stage=run_state.current_stage,
                role="loop_controller",
                iteration=run_state.iteration,
                level="info" if exit_status == "completed" else "warn",
            )
            await emitter.emit(
                "run_ended",
                stage=run_state.current_stage,
                role="loop_controller",
                iteration=run_state.iteration,
                payload={
                    "status": exit_status,
                    "exit_reason": exit_reason,
                    "iteration": run_state.iteration,
                    "tokens_used": run_state.tokens_used,
                    "elapsed_ms": run_state.elapsed_ms,
                    "run_state": run_state.model_dump(mode="json"),
                },
            )
            return {"run_state": run_state, "should_continue": False}

        run_state.iteration += 1
        run_state.status = "running"
        run_state.current_role = "loop_controller"
        run_state.updated_at = now
        store.save_run(run_state)
        await emitter.log(
            (
                f"Loop Controller 启动第 {run_state.iteration}/{config.max_iterations} 轮迭代"
                f"（剩余 Token 预算 {max(0, config.token_budget - run_state.tokens_used)}）。"
            ),
            stage="planning",
            role="loop_controller",
            iteration=run_state.iteration,
        )
        return {
            "run_state": run_state,
            "should_continue": True,
            "current_tool_calls": [],
            "current_checks": [],
            "current_fault_recovered": None,
            "current_iter_tokens": 0,
            "current_iter_duration_ms": 0,
            "current_state_changes": [],
            "current_stages": [],
            "approval_rejected_this_round": False,
        }

    def loop_branch(state: GraphLoopState) -> Literal["planning", "__end__"]:
        return "planning" if state.get("should_continue") else END

    async def planning_node(state: GraphLoopState) -> GraphLoopState:
        run_state = state["run_state"]
        config = run_state.config
        stages = list(state.get("current_stages", []))
        state_changes = list(state.get("current_state_changes", []))

        run_state.current_stage = "planning"
        run_state.current_role = "planner"
        stages.append("planning")
        await emitter.emit(
            "stage_changed",
            stage="planning",
            role="planner",
            iteration=run_state.iteration,
            payload={"status": run_state.status},
        )
        await _flush_live_controls(run_state, "planning", "planner", state_changes)

        bp = get_scenario_blueprint(config.goal, config.preset_id)
        if not run_state.plan:
            run_state.plan = [s.model_copy(deep=True) for s in bp.initial_plan]
            state_changes.append(f"初始化 {len(run_state.plan)} 项阶段子任务")

        round_bp = _select_round_blueprint(
            config.goal, config.preset_id, run_state.iteration
        )
        for subtask in run_state.plan:
            if subtask.id in round_bp.in_progress_subtask_ids and subtask.status == "pending":
                subtask.status = "in_progress"
        if run_state.iteration == 1 and run_state.plan and run_state.plan[0].status == "pending":
            run_state.plan[0].status = "in_progress"

        await _sleep_scaled(110, config.speed)
        run_state.elapsed_ms += 110
        run_state.tokens_used += 240
        run_state.updated_at = round(time.time(), 4)
        store.save_run(run_state)

        await emitter.emit(
            "plan_updated",
            stage="planning",
            role="planner",
            iteration=run_state.iteration,
            payload={
                "source": "planner",
                "plan": [s.model_dump(mode="json") for s in run_state.plan],
            },
        )
        await emitter.log(
            f"Planner 完成第 {run_state.iteration} 轮行动规划：{round_bp.action_summary}",
            stage="planning",
            role="planner",
            iteration=run_state.iteration,
        )

        return {
            "run_state": run_state,
            "current_action_summary": round_bp.action_summary,
            "current_stages": stages,
            "current_state_changes": state_changes,
            "current_iter_tokens": state.get("current_iter_tokens", 0) + 240,
            "current_iter_duration_ms": state.get("current_iter_duration_ms", 0) + 110,
        }

    async def execution_node(state: GraphLoopState) -> GraphLoopState:
        run_state = state["run_state"]
        config = run_state.config
        stages = list(state.get("current_stages", []))
        state_changes = list(state.get("current_state_changes", []))
        iter_tokens = state.get("current_iter_tokens", 0)
        iter_duration = state.get("current_iter_duration_ms", 0)
        tool_calls: list[ToolCallRecord] = []
        fault_recovered: dict[str, Any] | None = None
        approval_rejected = False

        if not await controller.wait_if_paused():
            return {"run_state": run_state, "current_stages": stages}

        run_state.current_stage = "execution"
        run_state.current_role = "executor"
        stages.append("execution")
        await emitter.emit(
            "stage_changed",
            stage="execution",
            role="executor",
            iteration=run_state.iteration,
            payload={"status": run_state.status},
        )
        await _flush_live_controls(run_state, "execution", "executor", state_changes)

        round_bp = _select_round_blueprint(
            config.goal, config.preset_id, run_state.iteration
        )

        # Human-in-the-loop approval gate on medium/high-risk key actions
        if config.require_approval and round_bp.approval_title:
            approval = PendingApproval(
                approval_id=f"appr_{run_state.iteration}_{uuid.uuid4().hex[:6]}",
                iteration=run_state.iteration,
                action_title=round_bp.approval_title,
                action_detail=round_bp.approval_detail or "",
                risk_level=round_bp.approval_risk,  # type: ignore[arg-type]
                status="pending",
            )
            run_state.pending_approval = approval
            run_state.status = "awaiting_approval"
            run_state.updated_at = round(time.time(), 4)
            store.save_run(run_state)
            controller.begin_approval()
            await emitter.emit(
                "approval_requested",
                stage="execution",
                role="executor",
                iteration=run_state.iteration,
                payload={"approval": approval.model_dump(mode="json")},
            )
            await emitter.log(
                f"关键操作等待人工审批：{approval.action_title}",
                stage="execution",
                role="executor",
                iteration=run_state.iteration,
                level="warn",
            )

            decision = await controller.wait_for_approval()
            if decision is None or controller.is_terminated:
                return {
                    "run_state": run_state,
                    "current_stages": stages,
                    "current_state_changes": state_changes,
                }

            approval.status = "approved" if decision.approved else "rejected"
            approval.comment = decision.comment
            run_state.pending_approval = None
            run_state.status = "running"
            now = round(time.time(), 4)
            run_state.updated_at = now
            if decision.approved:
                state_changes.append(f"人工批准关键操作：{approval.action_title}")
            else:
                approval_rejected = True
                state_changes.append(
                    f"人工拒绝关键操作，切换安全保守策略：{decision.comment or approval.action_title}"
                )
                run_state.memory.append(
                    MemoryEntry(
                        id=f"mem_{uuid.uuid4().hex[:8]}",
                        iteration=run_state.iteration,
                        kind="user_guidance",
                        content=(
                            f"审批拒绝「{approval.action_title}」"
                            f"{'：' + decision.comment if decision.comment else ''}，改用只读/保守校验路径。"
                        ),
                        ts=now,
                    )
                )
            store.save_run(run_state)
            await emitter.emit(
                "approval_resolved",
                stage="execution",
                role="executor",
                iteration=run_state.iteration,
                payload={"approval": approval.model_dump(mode="json")},
            )

        # Check for scheduled or live-injected fault for this iteration
        active_fault: PersistentFaultInjection | None = controller.pop_live_fault()
        if active_fault is None:
            for rule in config.inject_faults:
                if rule.iteration == run_state.iteration:
                    active_fault = rule
                    break

        for idx, tool_bp in enumerate(round_bp.tools):
            if not await controller.wait_if_paused():
                break

            # Trigger fault recovery on the first tool call when a fault is scheduled
            if idx == 0 and active_fault is not None:
                fault_name = _fault_label(active_fault.fault_type)
                fault_detail = (
                    active_fault.detail
                    or f"第 {run_state.iteration} 轮执行 {tool_bp.tool_name} 时发生{fault_name}"
                )
                failed_status: Literal["failed", "timeout"] = (
                    "timeout" if active_fault.fault_type == "model_timeout" else "failed"
                )
                failed_call = ToolCallRecord(
                    id=f"tc_{run_state.iteration}_{idx}_fail",
                    tool_name=tool_bp.tool_name,
                    arguments=tool_bp.arguments,
                    status=failed_status,
                    output="",
                    duration_ms=tool_bp.duration_ms,
                    attempt=1,
                    error=fault_detail,
                )
                tool_calls.append(failed_call)
                run_state.failure_count += 1
                run_state.status = "recovering"
                run_state.elapsed_ms += tool_bp.duration_ms
                iter_duration += tool_bp.duration_ms
                await emitter.emit(
                    "tool_called",
                    stage="execution",
                    role="executor",
                    iteration=run_state.iteration,
                    payload={"tool_call": failed_call.model_dump(mode="json")},
                )
                await emitter.emit(
                    "fault_detected",
                    stage="execution",
                    role="checkpoint",
                    iteration=run_state.iteration,
                    payload={
                        "fault_type": active_fault.fault_type,
                        "label": fault_name,
                        "detail": fault_detail,
                        "tool_name": tool_bp.tool_name,
                    },
                )
                await emitter.log(
                    f"检测到故障 [{fault_name}]：{fault_detail}，正在写入 SQLite Checkpoint...",
                    stage="execution",
                    role="checkpoint",
                    iteration=run_state.iteration,
                    level="error",
                )

                # Persist Checkpoint to SQLite before recovery
                cp = _save_snapshot(
                    run_state,
                    stage="execution",
                    reason=f"故障保护快照（{fault_name}）",
                )
                await emitter.emit(
                    "checkpoint_saved",
                    stage="execution",
                    role="checkpoint",
                    iteration=run_state.iteration,
                    payload={"checkpoint": cp.model_dump(mode="json")},
                )

                await _sleep_scaled(160, config.speed)

                # Restore Checkpoint from SQLite and retry safely
                restored_pair = store.get_checkpoint(cp.checkpoint_id)
                assert restored_pair is not None
                restored_cp, _restored_state = restored_pair
                run_state.retry_count += 1
                run_state.status = "running"
                recovery_summary = (
                    f"已从 SQLite Checkpoint ({restored_cp.checkpoint_id}) 恢复上下文，"
                    f"降级参数后重试 {tool_bp.tool_name} 成功。"
                )
                run_state.memory.append(
                    MemoryEntry(
                        id=f"mem_{uuid.uuid4().hex[:8]}",
                        iteration=run_state.iteration,
                        kind="recovery",
                        content=recovery_summary,
                        ts=round(time.time(), 4),
                    )
                )
                await emitter.emit(
                    "checkpoint_restored",
                    stage="execution",
                    role="checkpoint",
                    iteration=run_state.iteration,
                    payload={
                        "checkpoint": restored_cp.model_dump(mode="json"),
                        "summary": recovery_summary,
                    },
                )
                await emitter.log(
                    recovery_summary,
                    stage="execution",
                    role="checkpoint",
                    iteration=run_state.iteration,
                    level="warn",
                )

                retried_call = ToolCallRecord(
                    id=f"tc_{run_state.iteration}_{idx}_retry",
                    tool_name=tool_bp.tool_name,
                    arguments={**tool_bp.arguments, "recovery_mode": "safe_retry"},
                    status="retried",
                    output=tool_bp.output,
                    duration_ms=tool_bp.duration_ms,
                    attempt=2,
                )
                tool_calls.append(retried_call)
                run_state.success_count += 1
                run_state.tokens_used += tool_bp.tokens
                run_state.elapsed_ms += tool_bp.duration_ms
                iter_tokens += tool_bp.tokens
                iter_duration += tool_bp.duration_ms
                fault_recovered = {
                    "fault_type": active_fault.fault_type,
                    "checkpoint_id": cp.checkpoint_id,
                    "summary": recovery_summary,
                }
                state_changes.append(
                    f"故障恢复：{fault_name} -> 保存并恢复 {cp.checkpoint_id} -> 重试成功"
                )
                await emitter.emit(
                    "tool_called",
                    stage="execution",
                    role="executor",
                    iteration=run_state.iteration,
                    payload={"tool_call": retried_call.model_dump(mode="json")},
                )
                continue

            await _sleep_scaled(tool_bp.duration_ms, config.speed)
            call_output = (
                f"（保守安全模式执行）{tool_bp.output}"
                if approval_rejected
                else tool_bp.output
            )
            call_record = ToolCallRecord(
                id=f"tc_{run_state.iteration}_{idx}",
                tool_name=tool_bp.tool_name,
                arguments=tool_bp.arguments,
                status="success",
                output=call_output,
                duration_ms=tool_bp.duration_ms,
                attempt=1,
            )
            tool_calls.append(call_record)
            run_state.success_count += 1
            run_state.tokens_used += tool_bp.tokens
            run_state.elapsed_ms += tool_bp.duration_ms
            iter_tokens += tool_bp.tokens
            iter_duration += tool_bp.duration_ms
            await emitter.emit(
                "tool_called",
                stage="execution",
                role="executor",
                iteration=run_state.iteration,
                payload={"tool_call": call_record.model_dump(mode="json")},
            )

        run_state.updated_at = round(time.time(), 4)
        store.save_run(run_state)
        return {
            "run_state": run_state,
            "current_tool_calls": tool_calls,
            "current_fault_recovered": fault_recovered,
            "current_iter_tokens": iter_tokens,
            "current_iter_duration_ms": iter_duration,
            "current_stages": stages,
            "current_state_changes": state_changes,
            "approval_rejected_this_round": approval_rejected,
        }

    async def verification_node(state: GraphLoopState) -> GraphLoopState:
        run_state = state["run_state"]
        config = run_state.config
        stages = list(state.get("current_stages", []))
        state_changes = list(state.get("current_state_changes", []))

        if controller.is_terminated:
            return {"run_state": run_state, "last_verification_passed": False}

        run_state.current_stage = "verification"
        run_state.current_role = "evaluator"
        stages.append("verification")
        await emitter.emit(
            "stage_changed",
            stage="verification",
            role="evaluator",
            iteration=run_state.iteration,
            payload={"status": run_state.status},
        )
        await _sleep_scaled(120, config.speed)

        round_bp = _select_round_blueprint(
            config.goal, config.preset_id, run_state.iteration
        )
        checks = [c.model_copy(deep=True) for c in round_bp.checks]
        passed = round_bp.verification_passed
        score = round_bp.verification_score

        if state.get("approval_rejected_this_round"):
            passed = False
            score = min(score, 72)
            checks.append(
                VerificationCheck(
                    name="关键变更审批状态",
                    passed=False,
                    detail="本轮高风险操作被人工拒绝，需在下一轮重规划安全替代方案。",
                )
            )

        run_state.elapsed_ms += 120
        run_state.tokens_used += 210
        run_state.updated_at = round(time.time(), 4)
        state_changes.append(
            f"Evaluator 验证评分 {score}/100（{'通过' if passed else '未通过，进入反思'}）"
        )
        store.save_run(run_state)

        await emitter.emit(
            "verification_done",
            stage="verification",
            role="evaluator",
            iteration=run_state.iteration,
            payload={
                "passed": passed,
                "score": score,
                "checks": [c.model_dump(mode="json") for c in checks],
            },
        )
        await emitter.log(
            f"Evaluator 完成第 {run_state.iteration} 轮验证：评分 {score}/100，{'全部通过' if passed else '存在未达标项'}。",
            stage="verification",
            role="evaluator",
            iteration=run_state.iteration,
            level="info" if passed else "warn",
        )

        return {
            "run_state": run_state,
            "last_verification_passed": passed,
            "current_checks": checks,
            "current_score": score,
            "current_stages": stages,
            "current_state_changes": state_changes,
            "current_iter_tokens": state.get("current_iter_tokens", 0) + 210,
            "current_iter_duration_ms": state.get("current_iter_duration_ms", 0) + 120,
        }

    async def reflection_node(state: GraphLoopState) -> GraphLoopState:
        run_state = state["run_state"]
        config = run_state.config
        stages = list(state.get("current_stages", []))
        state_changes = list(state.get("current_state_changes", []))

        if controller.is_terminated:
            return {"run_state": run_state}

        run_state.current_stage = "reflection"
        run_state.current_role = "memory"
        stages.append("reflection")
        await emitter.emit(
            "stage_changed",
            stage="reflection",
            role="memory",
            iteration=run_state.iteration,
            payload={"status": run_state.status},
        )
        await _flush_live_controls(run_state, "reflection", "memory", state_changes)

        round_bp = _select_round_blueprint(
            config.goal, config.preset_id, run_state.iteration
        )
        reflection_text = round_bp.reflection

        # Incorporate recent user guidance into reflection if present
        guidance_items = [
            m.content
            for m in run_state.memory
            if m.kind == "user_guidance" and m.iteration == run_state.iteration
        ]
        if guidance_items:
            reflection_text += f" 同时吸收了人工补充指令：「{guidance_items[-1][:60]}」。"

        # Optional live LLM reflection when mode=='llm' and a provider key is configured
        if config.mode == "llm":
            live_models = [
                m for m in get_default_models() if m.requires_key and m.configured
            ]
            if live_models:
                llm_res = await call_openai_compatible(
                    live_models[0],
                    system_prompt="你是持续执行 Agent 的反思模块。请用两句简洁中文总结本轮验证结果与下一轮改进重点。",
                    user_prompt=(
                        f"目标：{config.goal}\n第 {run_state.iteration} 轮评分：{state.get('current_score', 0)}\n"
                        f"参考摘要：{reflection_text}"
                    ),
                    max_tokens=180,
                )
                if llm_res.ok and llm_res.content:
                    reflection_text = llm_res.content
                elif llm_res.fallback_reason:
                    await emitter.log(
                        llm_res.fallback_reason,
                        stage="reflection",
                        role="memory",
                        iteration=run_state.iteration,
                        level="warn",
                    )
            else:
                await emitter.log(
                    "未检测到外部 LLM 密钥，反思阶段自动使用确定性 Mock 模式。",
                    stage="reflection",
                    role="memory",
                    iteration=run_state.iteration,
                )

        await _sleep_scaled(90, config.speed)
        now = round(time.time(), 4)
        mem_entry = MemoryEntry(
            id=f"mem_{uuid.uuid4().hex[:8]}",
            iteration=run_state.iteration,
            kind="lesson" if not state.get("last_verification_passed") else "observation",
            content=reflection_text,
            ts=now,
        )
        run_state.memory.append(mem_entry)
        run_state.elapsed_ms += 90
        run_state.tokens_used += 180
        run_state.updated_at = now
        state_changes.append("写入长期记忆条目（Reflection）")
        store.save_run(run_state)

        await emitter.emit(
            "reflection_done",
            stage="reflection",
            role="memory",
            iteration=run_state.iteration,
            payload={
                "reflection": reflection_text,
                "memory_entry": mem_entry.model_dump(mode="json"),
            },
        )

        return {
            "run_state": run_state,
            "current_reflection": reflection_text,
            "current_stages": stages,
            "current_state_changes": state_changes,
            "current_iter_tokens": state.get("current_iter_tokens", 0) + 180,
            "current_iter_duration_ms": state.get("current_iter_duration_ms", 0) + 90,
        }

    async def replanning_node(state: GraphLoopState) -> GraphLoopState:
        run_state = state["run_state"]
        config = run_state.config
        stages = list(state.get("current_stages", []))
        state_changes = list(state.get("current_state_changes", []))

        if controller.is_terminated:
            return {"run_state": run_state}

        run_state.current_stage = "replanning"
        run_state.current_role = "checkpoint"
        stages.append("replanning")
        await emitter.emit(
            "stage_changed",
            stage="replanning",
            role="checkpoint",
            iteration=run_state.iteration,
            payload={"status": run_state.status},
        )

        round_bp = _select_round_blueprint(
            config.goal, config.preset_id, run_state.iteration
        )
        passed = state.get("last_verification_passed", False)

        for subtask in run_state.plan:
            if subtask.id in round_bp.completed_subtask_ids:
                if not state.get("approval_rejected_this_round") or subtask.id == run_state.plan[0].id:
                    subtask.status = "completed"
            elif subtask.id in round_bp.in_progress_subtask_ids:
                subtask.status = "in_progress"
        if passed:
            for subtask in run_state.plan:
                if subtask.status != "skipped":
                    subtask.status = "completed"

        replan_summary = (
            "因关键操作被人工拒绝，重规划为保守增量方案并在下一轮重新提交验证。"
            if state.get("approval_rejected_this_round")
            else round_bp.replan_summary
        )

        await _sleep_scaled(90, config.speed)
        run_state.elapsed_ms += 90
        run_state.tokens_used += 160
        iter_tokens = state.get("current_iter_tokens", 0) + 160
        iter_duration = state.get("current_iter_duration_ms", 0) + 90

        await emitter.emit(
            "replan_done",
            stage="replanning",
            role="planner",
            iteration=run_state.iteration,
            payload={
                "replan_summary": replan_summary,
                "plan": [s.model_dump(mode="json") for s in run_state.plan],
            },
        )
        await emitter.emit(
            "plan_updated",
            stage="replanning",
            role="planner",
            iteration=run_state.iteration,
            payload={
                "source": "replan",
                "plan": [s.model_dump(mode="json") for s in run_state.plan],
            },
        )

        # Persist iteration-boundary Checkpoint to SQLite
        cp = _save_snapshot(
            run_state,
            stage="replanning",
            reason=f"第 {run_state.iteration} 轮完成快照",
        )
        state_changes.append(f"持久化 SQLite Checkpoint ({cp.checkpoint_id})")
        await emitter.emit(
            "checkpoint_saved",
            stage="replanning",
            role="checkpoint",
            iteration=run_state.iteration,
            payload={"checkpoint": cp.model_dump(mode="json")},
        )

        record = IterationRecord(
            iteration=run_state.iteration,
            stages=stages,
            plan_snapshot=[s.model_copy(deep=True) for s in run_state.plan],
            action_summary=state.get("current_action_summary", round_bp.action_summary),
            tool_calls=list(state.get("current_tool_calls", [])),
            verification_passed=passed,
            verification_checks=list(state.get("current_checks", [])),
            verification_score=state.get("current_score", 0),
            reflection=state.get("current_reflection", round_bp.reflection),
            replan_summary=replan_summary,
            fault_recovered=state.get("current_fault_recovered"),
            checkpoint_id=cp.checkpoint_id,
            tokens_used=iter_tokens,
            duration_ms=iter_duration,
            state_changes=state_changes,
            ts=round(time.time(), 4),
        )
        run_state.iterations.append(record)
        run_state.updated_at = record.ts
        store.save_run(run_state)

        await emitter.emit(
            "iteration_completed",
            stage="replanning",
            role="loop_controller",
            iteration=run_state.iteration,
            payload={
                "record": record.model_dump(mode="json"),
                "tokens_used": run_state.tokens_used,
                "elapsed_ms": run_state.elapsed_ms,
                "success_count": run_state.success_count,
                "failure_count": run_state.failure_count,
                "retry_count": run_state.retry_count,
            },
        )

        return {
            "run_state": run_state,
            "current_replan_summary": replan_summary,
        }

    graph = StateGraph(GraphLoopState)
    graph.add_node("loop_controller", loop_controller_node)
    graph.add_node("planning", planning_node)
    graph.add_node("execution", execution_node)
    graph.add_node("verification", verification_node)
    graph.add_node("reflection", reflection_node)
    graph.add_node("replanning", replanning_node)

    graph.add_edge(START, "loop_controller")
    graph.add_conditional_edges(
        "loop_controller",
        loop_branch,
        {"planning": "planning", END: END},
    )
    graph.add_edge("planning", "execution")
    graph.add_edge("execution", "verification")
    graph.add_edge("verification", "reflection")
    graph.add_edge("reflection", "replanning")
    graph.add_edge("replanning", "loop_controller")

    return graph.compile()


class PersistentRunner:
    """High-level stateful runner managing one Persistent Execution Lab session."""

    def __init__(
        self,
        config: PersistentRunConfig,
        *,
        initial_plan: list[PersistentSubtask] | None = None,
        store: PersistentSQLiteStore | None = None,
        sink: PersistentEventSink | None = None,
        run_id: str | None = None,
        restored_state: PersistentRunState | None = None,
    ) -> None:
        self.store = store or get_persistent_store()
        now = round(time.time(), 4)
        if restored_state is not None:
            self.run_state = restored_state.model_copy(deep=True)
            self.run_id = self.run_state.run_id
        else:
            self.run_id = run_id or f"prun_{uuid.uuid4().hex[:10]}"
            bp = get_scenario_blueprint(config.goal, config.preset_id)
            plan_items = (
                [s.model_copy(deep=True) for s in initial_plan]
                if initial_plan
                else [s.model_copy(deep=True) for s in bp.initial_plan]
            )
            self.run_state = PersistentRunState(
                run_id=self.run_id,
                status="running",
                exit_reason="",
                current_stage="goal",
                current_role="loop_controller",
                iteration=0,
                config=config,
                plan=plan_items,
                iterations=[],
                memory=[],
                checkpoints=[],
                pending_approval=None,
                tokens_used=0,
                elapsed_ms=0,
                success_count=0,
                failure_count=0,
                retry_count=0,
                created_at=now,
                updated_at=now,
            )

        self.emitter = PersistentEventEmitter(self.run_id, sink=sink)
        self.controller = PersistentController()
        self.graph = build_persistent_graph(self.emitter, self.controller, self.store)

    async def run(self) -> PersistentRunState:
        """Persist initial state, emit ``run_started``, and drive LangGraph to exit."""
        self.run_state.status = "running"
        self.run_state.updated_at = round(time.time(), 4)
        self.store.save_run(self.run_state)

        await self.emitter.emit(
            "run_started",
            stage="goal",
            role="loop_controller",
            iteration=self.run_state.iteration,
            payload={
                "goal": self.run_state.config.goal,
                "config": self.run_state.config.model_dump(mode="json"),
                "plan": [s.model_dump(mode="json") for s in self.run_state.plan],
                "run_state": self.run_state.model_dump(mode="json"),
            },
        )

        final_graph_state = await self.graph.ainvoke(
            {
                "run_state": self.run_state,
                "last_verification_passed": False,
            },
            config={"recursion_limit": 200},
        )
        self.run_state = final_graph_state["run_state"]
        return self.run_state

    @property
    def events(self) -> list[PersistentEvent]:
        return self.emitter.history
