"""DAG dependency scheduler, concurrent wave dispatcher, and execution control gate.

Responsibilities:
1. Validate acyclic DAG structure and compute ready vs. waiting frontiers.
2. Dispatch all independent ready tasks concurrently via ``asyncio.gather`` so
   parallel branches genuinely overlap in wall-clock execution time.
3. Enforce pause / resume / single-step / retry / dynamic task insertion controls.
4. Emit monotonically sequenced ``RunEvent`` records across the entire run.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from app.schemas import (
    ComponentName,
    LogLevel,
    Plan,
    RunEvent,
    RunEventType,
    TaskNode,
    TaskStatus,
    validate_plan_dag,
)

EventCallback = Callable[[RunEvent], Awaitable[None]]


class EventEmitter:
    """Monotonic sequence generator and async publisher for ``RunEvent``s."""

    def __init__(
        self,
        run_id: str,
        sink: EventCallback | None = None,
    ) -> None:
        self.run_id = run_id
        self._sink = sink
        self._seq = 0
        self._lock = asyncio.Lock()
        self.history: list[RunEvent] = []

    async def emit(
        self,
        event_type: RunEventType,
        *,
        task_id: str | None = None,
        agent_id: str | None = None,
        model_id: str | None = None,
        payload: dict[str, Any] | None = None,
    ) -> RunEvent:
        async with self._lock:
            self._seq += 1
            event = RunEvent(
                seq=self._seq,
                run_id=self.run_id,
                ts=round(time.time(), 4),
                type=event_type,
                task_id=task_id,
                agent_id=agent_id,
                model_id=model_id,
                payload=payload or {},
            )
            self.history.append(event)
            if self._sink is not None:
                await self._sink(event)
            return event

    async def log(
        self,
        component: ComponentName,
        message: str,
        *,
        level: LogLevel = "info",
        task_id: str | None = None,
        agent_id: str | None = None,
        model_id: str | None = None,
    ) -> RunEvent:
        return await self.emit(
            "log",
            task_id=task_id,
            agent_id=agent_id,
            model_id=model_id,
            payload={
                "level": level,
                "message": message,
                "component": component,
            },
        )


@dataclass
class PendingInsertion:
    """Dynamically requested TaskNode waiting to be merged into the live DAG."""

    task: TaskNode
    depends_on: list[str]


class ExecutionController:
    """Async control gate for pause, resume, single-step, retry, and insertion."""

    def __init__(self) -> None:
        self._is_paused = False
        self._cancelled = False
        self._step_credits = 0
        self._wake_event = asyncio.Event()
        self._wake_event.set()
        self._pending_insertions: list[PendingInsertion] = []
        self._pending_retries: list[str] = []

    @property
    def is_paused(self) -> bool:
        return self._is_paused

    @property
    def is_cancelled(self) -> bool:
        return self._cancelled

    def pause(self) -> bool:
        """Pause before the next scheduling beat. Returns True if state changed."""
        if self._is_paused:
            return False
        self._is_paused = True
        self._step_credits = 0
        self._wake_event.clear()
        return True

    def resume(self) -> bool:
        """Resume continuous scheduling. Returns True if state changed."""
        if not self._is_paused:
            return False
        self._is_paused = False
        self._step_credits = 0
        self._wake_event.set()
        return True

    def step(self) -> None:
        """Advance exactly one scheduling beat while staying paused."""
        self._is_paused = True
        self._step_credits += 1
        self._wake_event.set()

    def cancel(self) -> None:
        """Abort the active run cleanly."""
        self._cancelled = True
        self._wake_event.set()

    def queue_retry(self, task_id: str) -> None:
        self._pending_retries.append(task_id)
        self._wake_event.set()

    def drain_retries(self) -> list[str]:
        items = list(self._pending_retries)
        self._pending_retries.clear()
        return items

    def queue_insert_task(self, task: TaskNode, depends_on: list[str]) -> None:
        self._pending_insertions.append(
            PendingInsertion(task=task, depends_on=list(depends_on))
        )
        self._wake_event.set()

    def drain_insertions(self) -> list[PendingInsertion]:
        items = list(self._pending_insertions)
        self._pending_insertions.clear()
        return items

    def has_pending_commands(self) -> bool:
        """Return True if any retry or dynamic task insertion is waiting to be drained."""
        return bool(self._pending_retries or self._pending_insertions)

    async def wait_for_beat(
        self,
        on_paused_wake: Callable[[], Awaitable[None]] | None = None,
    ) -> bool:
        """Block when paused until resumed, stepped, or cancelled.

        Returns False if the run has been cancelled, True to execute one beat.
        """
        while self._is_paused and not self._cancelled:
            if self._step_credits > 0:
                self._step_credits -= 1
                return True
            self._wake_event.clear()
            await self._wake_event.wait()
            if on_paused_wake is not None and not self._cancelled:
                await on_paused_wake()
        return not self._cancelled


@dataclass(frozen=True)
class ScheduleFrontier:
    """Snapshot of tasks ready to execute now vs. blocked on upstream nodes."""

    ready_ids: list[str]
    waiting_on: dict[str, list[str]]
    failed_ids: list[str]
    all_completed: bool


class DagScheduler:
    """Stateless DAG scheduling primitives used by the LangGraph scheduler node."""

    @staticmethod
    def validate(plan: Plan) -> None:
        validate_plan_dag(plan.tasks)

    @staticmethod
    def compute_frontier(
        tasks: list[TaskNode],
        statuses: dict[str, TaskStatus],
    ) -> ScheduleFrontier:
        """Partition pending/retrying tasks into ready wave vs. waiting tasks."""
        ready_ids: list[str] = []
        waiting_on: dict[str, list[str]] = {}
        failed_ids: list[str] = []

        for task in tasks:
            status = statuses.get(task.id, "pending")
            if status == "completed" or status == "skipped":
                continue
            if status == "failed":
                failed_ids.append(task.id)
                continue

            unmet = [
                dep
                for dep in task.depends_on
                if statuses.get(dep, "pending") != "completed"
            ]
            if not unmet:
                ready_ids.append(task.id)
            else:
                waiting_on[task.id] = unmet

        all_completed = all(
            statuses.get(t.id) in ("completed", "skipped") for t in tasks
        )
        return ScheduleFrontier(
            ready_ids=ready_ids,
            waiting_on=waiting_on,
            failed_ids=failed_ids,
            all_completed=all_completed,
        )

    @staticmethod
    async def dispatch_wave[T](
        ready_tasks: list[TaskNode],
        worker_fn: Callable[[TaskNode], Awaitable[T]],
    ) -> list[T]:
        """Execute all ready tasks in parallel via ``asyncio.gather``."""
        if not ready_tasks:
            return []
        return list(await asyncio.gather(*(worker_fn(task) for task in ready_tasks)))
