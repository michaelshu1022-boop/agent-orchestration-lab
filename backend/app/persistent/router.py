"""FastAPI REST endpoints and /ws/persistent WebSocket session for Persistent Execution Lab."""

from __future__ import annotations

import asyncio
import time
import uuid
from typing import Any

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import TypeAdapter, ValidationError

from app.persistent.presets import get_persistent_presets
from app.persistent.schemas import (
    CheckpointSnapshot,
    MemoryEntry,
    PersistentEvent,
    PersistentPreset,
    PersistentRunState,
    PersistentWsCommand,
)
from app.persistent.store import get_persistent_store
from app.persistent.workflow import PersistentRunner

router = APIRouter()
_ws_command_adapter: TypeAdapter[PersistentWsCommand] = TypeAdapter(PersistentWsCommand)


# ---------------------------------------------------------------------------
# REST Endpoints
# ---------------------------------------------------------------------------


@router.get("/api/persistent/presets", response_model=list[PersistentPreset])
async def list_persistent_presets() -> list[PersistentPreset]:
    """Return the 3 built-in Persistent Execution Lab experiment presets."""
    return get_persistent_presets()


@router.get("/api/persistent/runs", response_model=list[PersistentRunState])
async def list_persistent_runs() -> list[PersistentRunState]:
    """Return persisted runs from SQLite ordered by most recently updated."""
    store = get_persistent_store()
    return store.list_runs()


@router.get("/api/persistent/runs/{run_id}", response_model=PersistentRunState)
async def get_persistent_run(run_id: str) -> PersistentRunState:
    """Fetch a single persisted run state by ``run_id``."""
    store = get_persistent_store()
    run_state = store.get_run(run_id)
    if run_state is None:
        raise HTTPException(status_code=404, detail=f"未找到持续执行任务: {run_id}")
    return run_state


@router.get(
    "/api/persistent/runs/{run_id}/checkpoints",
    response_model=list[CheckpointSnapshot],
)
async def list_persistent_checkpoints(run_id: str) -> list[CheckpointSnapshot]:
    """List persisted SQLite Checkpoints for ``run_id``."""
    store = get_persistent_store()
    if store.get_run(run_id) is None:
        raise HTTPException(status_code=404, detail=f"未找到持续执行任务: {run_id}")
    return store.list_checkpoints(run_id)


@router.post(
    "/api/persistent/runs/{run_id}/restore/{checkpoint_id}",
    response_model=PersistentRunState,
)
async def restore_persistent_checkpoint(
    run_id: str,
    checkpoint_id: str,
) -> PersistentRunState:
    """Restore a persisted SQLite Checkpoint as the current state of ``run_id``."""
    store = get_persistent_store()
    loaded = store.get_checkpoint(checkpoint_id)
    if loaded is None:
        raise HTTPException(
            status_code=404, detail=f"未找到 Checkpoint: {checkpoint_id}"
        )
    snapshot, restored_state = loaded
    if snapshot.run_id != run_id:
        raise HTTPException(
            status_code=400,
            detail=f"Checkpoint {checkpoint_id} 不属于任务 {run_id}",
        )

    now = round(time.time(), 4)
    restored_state.status = "paused"
    restored_state.exit_reason = ""
    restored_state.pending_approval = None
    restored_state.current_stage = snapshot.stage
    restored_state.current_role = "checkpoint"
    restored_state.updated_at = now
    restored_state.memory.append(
        MemoryEntry(
            id=f"mem_{uuid.uuid4().hex[:8]}",
            iteration=restored_state.iteration,
            kind="recovery",
            content=f"通过 API 从 SQLite Checkpoint ({checkpoint_id}) 恢复至第 {snapshot.iteration} 轮状态。",
            ts=now,
        )
    )
    store.save_run(restored_state)
    return restored_state


# ---------------------------------------------------------------------------
# WebSocket Endpoint (/ws/persistent)
# ---------------------------------------------------------------------------


class PersistentWsSession:
    """Manages one live ``/ws/persistent`` WebSocket connection."""

    def __init__(self, websocket: WebSocket) -> None:
        self.websocket = websocket
        self._send_lock = asyncio.Lock()
        self._closed = False
        self._executing = False
        self.runner: PersistentRunner | None = None
        self.active_task: asyncio.Task[Any] | None = None

    async def send_event(self, event: PersistentEvent) -> None:
        if self._closed:
            return
        async with self._send_lock:
            if self._closed:
                return
            try:
                await self.websocket.send_json(event.model_dump(mode="json"))
            except (WebSocketDisconnect, RuntimeError):
                self._closed = True

    async def send_session_log(
        self,
        message: str,
        *,
        level: str = "info",
    ) -> None:
        if self.runner is not None:
            await self.runner.emitter.log(
                message,
                stage=self.runner.run_state.current_stage,
                role="loop_controller",
                iteration=self.runner.run_state.iteration,
                level=level,  # type: ignore[arg-type]
            )
            return
        ev = PersistentEvent(
            seq=1,
            run_id="persistent_session",
            ts=round(time.time(), 4),
            type="log",
            stage="goal",
            role="loop_controller",
            iteration=0,
            payload={"level": level, "message": message},
        )
        await self.send_event(ev)

    async def _cancel_active(self) -> None:
        if self.runner is not None:
            self.runner.controller.terminate("会话重置或切换新任务")
        if self.active_task is not None and not self.active_task.done():
            self.active_task.cancel()
            try:
                await self.active_task
            except (asyncio.CancelledError, Exception):
                pass
        self.active_task = None
        self._executing = False

    async def _run_loop(self) -> None:
        assert self.runner is not None
        runner = self.runner
        self._executing = True
        try:
            await runner.run()
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001
            runner.run_state.status = "failed"
            runner.run_state.exit_reason = str(exc)
            runner.run_state.updated_at = round(time.time(), 4)
            runner.store.save_run(runner.run_state)
            await runner.emitter.log(
                f"持续执行引擎发生未预期错误：{exc}",
                stage=runner.run_state.current_stage,
                role="loop_controller",
                iteration=runner.run_state.iteration,
                level="error",
            )
            await runner.emitter.emit(
                "run_ended",
                stage=runner.run_state.current_stage,
                role="loop_controller",
                iteration=runner.run_state.iteration,
                payload={
                    "status": "failed",
                    "exit_reason": str(exc),
                    "run_state": runner.run_state.model_dump(mode="json"),
                },
            )
        finally:
            if self.runner is runner:
                self._executing = False

    async def handle_command(self, raw_data: Any) -> None:
        try:
            command = _ws_command_adapter.validate_python(raw_data)
        except ValidationError as exc:
            await self.send_session_log(
                f"无效控制命令：{exc.errors()[0].get('msg', str(exc))}",
                level="error",
            )
            return

        if command.cmd == "start":
            await self._cancel_active()
            store = get_persistent_store()
            self.runner = PersistentRunner(
                config=command.config,
                initial_plan=command.plan,
                store=store,
                sink=self.send_event,
            )
            self._executing = True
            self.active_task = asyncio.create_task(self._run_loop())
            return

        if command.cmd == "pause":
            if self.runner is None:
                await self.send_session_log("当前没有运行中的持续执行任务。", level="warn")
                return
            if self.runner.controller.pause():
                self.runner.run_state.status = "paused"
                self.runner.run_state.updated_at = round(time.time(), 4)
                self.runner.store.save_run(self.runner.run_state)
                await self.runner.emitter.emit(
                    "run_paused",
                    stage=self.runner.run_state.current_stage,
                    role="loop_controller",
                    iteration=self.runner.run_state.iteration,
                    payload={"reason": "user_pause"},
                )
            return

        if command.cmd == "resume":
            if self.runner is None:
                await self.send_session_log("当前没有可恢复的持续执行任务。", level="warn")
                return
            if self.runner.controller.resume():
                self.runner.run_state.status = "running"
                self.runner.run_state.updated_at = round(time.time(), 4)
                self.runner.store.save_run(self.runner.run_state)
                await self.runner.emitter.emit(
                    "run_resumed",
                    stage=self.runner.run_state.current_stage,
                    role="loop_controller",
                    iteration=self.runner.run_state.iteration,
                    payload={"reason": "user_resume"},
                )
            elif not self._executing and self.runner.run_state.status == "paused":
                self._executing = True
                self.active_task = asyncio.create_task(self._run_loop())
            return

        if command.cmd == "terminate":
            if self.runner is None:
                await self.send_session_log("当前没有运行中的持续执行任务。", level="warn")
                return
            self.runner.controller.terminate(command.reason)
            return

        if command.cmd == "approve":
            if self.runner is None:
                await self.send_session_log("当前没有待审批任务。", level="warn")
                return
            if not self.runner.controller.resolve_approval(True, command.comment):
                await self.send_session_log("当前没有等待审批的关键操作。", level="warn")
            return

        if command.cmd == "reject":
            if self.runner is None:
                await self.send_session_log("当前没有待审批任务。", level="warn")
                return
            if not self.runner.controller.resolve_approval(False, command.comment):
                await self.send_session_log("当前没有等待审批的关键操作。", level="warn")
            return

        if command.cmd == "update_plan":
            if self.runner is None:
                await self.send_session_log("请先启动任务再修改计划。", level="warn")
                return
            if (
                self.runner.controller.is_paused
                or self.runner.controller.is_awaiting_approval
                or not self._executing
            ):
                self.runner.run_state.plan = [
                    item.model_copy(deep=True) for item in command.plan
                ]
                now = round(time.time(), 4)
                self.runner.run_state.memory.append(
                    MemoryEntry(
                        id=f"mem_{uuid.uuid4().hex[:8]}",
                        iteration=self.runner.run_state.iteration,
                        kind="plan_change",
                        content=f"人工更新了执行计划（当前共 {len(command.plan)} 项子任务）。",
                        ts=now,
                    )
                )
                self.runner.run_state.updated_at = now
                self.runner.store.save_run(self.runner.run_state)
                await self.runner.emitter.emit(
                    "plan_updated",
                    stage=self.runner.run_state.current_stage,
                    role="planner",
                    iteration=self.runner.run_state.iteration,
                    payload={
                        "source": "human",
                        "plan": [s.model_dump(mode="json") for s in self.runner.run_state.plan],
                    },
                )
            else:
                self.runner.controller.queue_plan_update(command.plan)
            return

        if command.cmd == "inject_guidance":
            if self.runner is None:
                await self.send_session_log("请先启动任务再注入人工指导。", level="warn")
                return
            if (
                self.runner.controller.is_paused
                or self.runner.controller.is_awaiting_approval
                or not self._executing
            ):
                now = round(time.time(), 4)
                entry = MemoryEntry(
                    id=f"mem_{uuid.uuid4().hex[:8]}",
                    iteration=self.runner.run_state.iteration,
                    kind="user_guidance",
                    content=command.content.strip(),
                    ts=now,
                )
                self.runner.run_state.memory.append(entry)
                self.runner.run_state.updated_at = now
                self.runner.store.save_run(self.runner.run_state)
                await self.runner.emitter.emit(
                    "guidance_added",
                    stage=self.runner.run_state.current_stage,
                    role="memory",
                    iteration=self.runner.run_state.iteration,
                    payload={"entry": entry.model_dump(mode="json")},
                )
            else:
                self.runner.controller.queue_guidance(command.content)
            return

        if command.cmd == "inject_fault":
            if self.runner is None:
                await self.send_session_log("请先启动任务再注入故障。", level="warn")
                return
            self.runner.controller.queue_fault(
                command.fault_type,
                command.detail,
                iteration=self.runner.run_state.iteration + 1,
            )
            await self.send_session_log(
                f"已排入故障注入 [{command.fault_type}]，将在下一次工具执行时触发 Checkpoint 恢复。",
                level="warn",
            )
            return

        if command.cmd == "restore_checkpoint":
            store = get_persistent_store()
            loaded = store.get_checkpoint(command.checkpoint_id)
            if loaded is None:
                await self.send_session_log(
                    f"未找到 Checkpoint: {command.checkpoint_id}", level="error"
                )
                return
            snapshot, restored_state = loaded
            await self._cancel_active()

            now = round(time.time(), 4)
            restored_state.status = "paused"
            restored_state.exit_reason = ""
            restored_state.pending_approval = None
            restored_state.current_stage = snapshot.stage
            restored_state.current_role = "checkpoint"
            restored_state.updated_at = now
            restored_state.memory.append(
                MemoryEntry(
                    id=f"mem_{uuid.uuid4().hex[:8]}",
                    iteration=restored_state.iteration,
                    kind="recovery",
                    content=f"从 SQLite Checkpoint ({snapshot.checkpoint_id}) 恢复到第 {snapshot.iteration} 轮。",
                    ts=now,
                )
            )
            store.save_run(restored_state)

            self.runner = PersistentRunner(
                config=restored_state.config,
                store=store,
                sink=self.send_event,
                restored_state=restored_state,
            )
            await self.runner.emitter.emit(
                "checkpoint_restored",
                stage=snapshot.stage,
                role="checkpoint",
                iteration=snapshot.iteration,
                payload={
                    "checkpoint": snapshot.model_dump(mode="json"),
                    "run_state": restored_state.model_dump(mode="json"),
                    "summary": f"已恢复 SQLite Checkpoint {snapshot.checkpoint_id}（第 {snapshot.iteration} 轮）。",
                },
            )
            if command.resume_after_restore:
                self._executing = True
                self.active_task = asyncio.create_task(self._run_loop())
            return

        if command.cmd == "reset":
            await self._cancel_active()
            self.runner = None
            await self.send_session_log("已重置当前持续执行会话。")

    async def close(self) -> None:
        self._closed = True
        await self._cancel_active()


@router.websocket("/ws/persistent")
async def ws_persistent_endpoint(websocket: WebSocket) -> None:
    """Interactive WebSocket stream for Persistent Execution Lab."""
    await websocket.accept()
    session = PersistentWsSession(websocket)
    try:
        while True:
            raw_message = await websocket.receive_json()
            await session.handle_command(raw_message)
    except WebSocketDisconnect:
        pass
    finally:
        await session.close()
