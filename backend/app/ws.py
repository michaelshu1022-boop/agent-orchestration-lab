"""Stateful WebSocket endpoint (/ws/run) for live orchestration control."""

from __future__ import annotations

import asyncio
import time
from typing import Any

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import TypeAdapter, ValidationError

from app.graph.workflow import OrchestrationRunner
from app.schemas import RunEvent, WsCommand

router = APIRouter()
_ws_command_adapter: TypeAdapter[WsCommand] = TypeAdapter(WsCommand)


class WebSocketRunSession:
    """Manages one interactive client WebSocket session and its LangGraph run."""

    def __init__(self, websocket: WebSocket) -> None:
        self.websocket = websocket
        self._send_lock = asyncio.Lock()
        self._closed = False
        self._executing = False
        self.runner: OrchestrationRunner | None = None
        self.active_task: asyncio.Task[Any] | None = None

    async def send_event(self, event: RunEvent) -> None:
        if self._closed:
            return
        async with self._send_lock:
            if self._closed:
                return
            try:
                await self.websocket.send_json(event.model_dump(mode="json"))
            except (WebSocketDisconnect, RuntimeError):
                self._closed = True

    async def send_session_log(self, message: str, *, level: str = "info") -> None:
        if self.runner is not None:
            await self.runner.emitter.log("scheduler", message, level=level)  # type: ignore[arg-type]
            return
        event = RunEvent(
            seq=1,
            run_id="session",
            ts=round(time.time(), 4),
            type="log",
            payload={
                "level": level,
                "message": message,
                "component": "scheduler",
            },
        )
        await self.send_event(event)

    async def _cancel_active(self) -> None:
        if self.runner is not None:
            self.runner.controller.cancel()
        if self.active_task is not None and not self.active_task.done():
            self.active_task.cancel()
            try:
                await self.active_task
            except (asyncio.CancelledError, Exception):
                pass
        self.active_task = None
        self._executing = False

    async def _execute_runner(self, *, resume: bool = False) -> None:
        assert self.runner is not None
        runner = self.runner
        self._executing = True
        try:
            if resume:
                if runner.controller.is_paused:
                    runner.controller.resume()
                    await runner.emitter.emit(
                        "run_resumed",
                        payload={"reason": "resume_for_pending_command"},
                    )
                await runner.continue_from_scheduler()
            else:
                await runner.run()

            # Drain any retry / insert_task commands that arrived right as the
            # previous LangGraph invocation was unwinding after emitting
            # run_failed or run_completed.
            while (
                not self._closed
                and self.runner is runner
                and not runner.controller.is_cancelled
                and runner.controller.has_pending_commands()
            ):
                if runner.controller.is_paused:
                    runner.controller.resume()
                    await runner.emitter.emit(
                        "run_resumed",
                        payload={"reason": "resume_for_pending_command"},
                    )
                await runner.continue_from_scheduler()
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001
            await runner.emitter.log(
                "scheduler",
                f"编排执行异常中断：{exc}",
                level="error",
            )
            await runner.emitter.emit(
                "run_failed",
                payload={"reason": str(exc), "recoverable": False},
            )
        finally:
            if self.runner is runner:
                self._executing = False

    def _ensure_resume_running(self) -> None:
        """Start a scheduler continuation if no execution loop is currently active."""
        if not self._executing or self.active_task is None or self.active_task.done():
            self._executing = True
            self.active_task = asyncio.create_task(self._execute_runner(resume=True))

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
            self.runner = OrchestrationRunner(
                plan=command.plan,
                config=command.config,
                sink=self.send_event,
            )
            self._executing = True
            self.active_task = asyncio.create_task(self._execute_runner(resume=False))
            return

        if command.cmd == "pause":
            if self.runner is None:
                await self.send_session_log("当前没有运行中的编排会话，无法暂停。", level="warn")
                return
            if self.runner.controller.pause():
                await self.runner.emitter.emit(
                    "run_paused",
                    payload={"reason": "user_pause"},
                )
                await self.runner.emitter.log("scheduler", "已暂停调度，等待继续或单步指令。")
            return

        if command.cmd == "resume":
            if self.runner is None:
                await self.send_session_log("当前没有运行中的编排会话，无法继续。", level="warn")
                return
            if self.runner.controller.resume():
                await self.runner.emitter.emit(
                    "run_resumed",
                    payload={"reason": "user_resume"},
                )
                await self.runner.emitter.log("scheduler", "已恢复连续调度。")
            return

        if command.cmd == "step":
            if self.runner is None:
                await self.send_session_log("当前没有运行中的编排会话，无法单步推进。", level="warn")
                return
            was_paused = self.runner.controller.is_paused
            self.runner.controller.step()
            if not was_paused:
                await self.runner.emitter.emit(
                    "run_paused",
                    payload={"reason": "single_step_mode"},
                )
            await self.runner.emitter.log("scheduler", "单步执行：放行 1 个调度节拍。")
            return

        if command.cmd == "retry":
            if self.runner is None:
                await self.send_session_log("当前没有编排会话，无法重试任务。", level="warn")
                return
            self.runner.controller.queue_retry(command.task_id)
            self._ensure_resume_running()
            return

        if command.cmd == "insert_task":
            if self.runner is None:
                await self.send_session_log("请先启动一个编排会话后再动态插入任务。", level="warn")
                return
            self.runner.controller.queue_insert_task(command.task, command.depends_on)
            self._ensure_resume_running()
            return

        if command.cmd == "reset":
            await self._cancel_active()
            self.runner = None
            await self.send_session_log("已重置当前编排会话。")

    async def close(self) -> None:
        self._closed = True
        await self._cancel_active()


@router.websocket("/ws/run")
async def ws_run_endpoint(websocket: WebSocket) -> None:
    """Interactive WebSocket stream emitting ``RunEvent`` JSON frames."""
    await websocket.accept()
    session = WebSocketRunSession(websocket)
    try:
        while True:
            raw_message = await websocket.receive_json()
            await session.handle_command(raw_message)
    except WebSocketDisconnect:
        pass
    finally:
        await session.close()
