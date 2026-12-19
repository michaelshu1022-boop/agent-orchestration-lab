"""End-to-end tests for FastAPI REST endpoints, /ws/run WebSocket, and shared artifacts."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app
from app.schemas import Plan, RunEvent


def test_rest_endpoints() -> None:
    client = TestClient(app)

    # GET /api/health
    health_resp = client.get("/api/health")
    assert health_resp.status_code == 200
    health = health_resp.json()
    assert health["status"] == "ok"
    assert health["mode"] in ("mock", "llm")
    assert isinstance(health["providers"], list)
    assert any(p["id"] == "mock" and p["configured"] is True for p in health["providers"])
    # Ensure no secret-looking field is leaked
    assert "api_key" not in json.dumps(health).lower()

    # GET /api/models
    models_resp = client.get("/api/models")
    assert models_resp.status_code == 200
    models = models_resp.json()
    model_ids = {m["id"] for m in models}
    assert {"mock-fast", "mock-balanced", "mock-strong"}.issubset(model_ids)
    assert {"openrouter-free", "groq-llama", "gemini-flash"}.issubset(model_ids)
    for model in models:
        assert model["is_example_pricing"] is True
        assert "示例配置" in model["price_note"]

    # GET /api/presets
    presets_resp = client.get("/api/presets")
    assert presets_resp.status_code == 200
    presets = presets_resp.json()
    assert len(presets) >= 5
    replan_presets = [p for p in presets if p["force_eval_fail_once"] is True]
    assert len(replan_presets) >= 1

    # POST /api/decompose
    dec_resp = client.post(
        "/api/decompose",
        json={"goal": "为一个开源库设计并实现缓存模块", "mode": "mock", "seed": 42},
    )
    assert dec_resp.status_code == 200
    plan = Plan.model_validate(dec_resp.json())
    assert len(plan.tasks) >= 4

    # Invalid empty goal
    bad_resp = client.post("/api/decompose", json={"goal": ""})
    assert bad_resp.status_code == 422


def test_websocket_full_lifecycle_and_controls() -> None:
    client = TestClient(app)
    plan_json = client.post(
        "/api/decompose",
        json={"goal": "制定一次跨境旅行计划", "mode": "mock", "seed": 404},
    ).json()

    # 1. Standard start -> run_completed lifecycle
    with client.websocket_connect("/ws/run") as ws:
        ws.send_json(
            {
                "cmd": "start",
                "plan": plan_json,
                "config": {
                    "routing_policy": "balanced",
                    "speed": 10.0,
                    "seed": 404,
                    "failure_injection": [],
                },
            }
        )
        received: list[RunEvent] = []
        while True:
            msg = ws.receive_json()
            ev = RunEvent.model_validate(msg)
            received.append(ev)
            if ev.type in ("run_completed", "run_failed"):
                break

        assert [e.seq for e in received] == list(range(1, len(received) + 1))
        assert received[-1].type == "run_completed"
        types = {e.type for e in received}
        assert {
            "run_started",
            "plan_ready",
            "agent_routed",
            "task_ready",
            "task_dispatched",
            "task_started",
            "task_completed",
            "aggregation_completed",
            "evaluation_completed",
            "run_completed",
            "log",
        }.issubset(types)

        # Verify required task_completed payload fields
        completed_events = [e for e in received if e.type == "task_completed"]
        assert len(completed_events) == len(plan_json["tasks"])
        for ce in completed_events:
            for field in (
                "input",
                "output",
                "latency_ms",
                "prompt_tokens",
                "completion_tokens",
                "total_tokens",
                "cost_usd",
                "attempt",
            ):
                assert field in ce.payload

        # Test dynamic insert_task after completion + reset
        ws.send_json(
            {
                "cmd": "insert_task",
                "task": {
                    "id": "t_extra",
                    "title": "补充应急联络人核验",
                    "description": "核对领事馆与保险 24h 热线。",
                    "task_type": "review",
                    "complexity": "low",
                    "depends_on": [],
                },
                "depends_on": [plan_json["tasks"][-1]["id"]],
            }
        )
        post_events: list[RunEvent] = []
        while True:
            ev = RunEvent.model_validate(ws.receive_json())
            post_events.append(ev)
            if ev.type in ("run_completed", "run_failed"):
                break

        assert any(
            e.type == "task_inserted" and e.task_id == "t_extra" for e in post_events
        )
        assert any(
            e.type == "task_completed" and e.task_id == "t_extra" for e in post_events
        )
        assert post_events[-1].type == "run_completed"

        ws.send_json({"cmd": "reset"})
        reset_ev = RunEvent.model_validate(ws.receive_json())
        assert reset_ev.type == "log"
        assert "重置" in reset_ev.payload["message"]


def test_websocket_manual_retry_after_failure_exhaustion() -> None:
    client = TestClient(app)
    plan_json = {
        "plan_id": "plan_ws_retry",
        "goal": "WebSocket 手动重试验证",
        "source": "mock",
        "tasks": [
            {
                "id": "t1",
                "title": "易失败前置任务",
                "description": "测试失败注入",
                "task_type": "code",
                "complexity": "low",
                "depends_on": [],
            },
            {
                "id": "t2",
                "title": "下游依赖任务",
                "description": "等待 t1 完成",
                "task_type": "review",
                "complexity": "low",
                "depends_on": ["t1"],
            },
        ],
    }

    with client.websocket_connect("/ws/run") as ws:
        ws.send_json(
            {
                "cmd": "start",
                "plan": plan_json,
                "config": {
                    "routing_policy": "speed",
                    "speed": 10.0,
                    "seed": 1,
                    "max_retries": 0,
                    "failure_injection": [
                        {"task_id": "t1", "fail_on_attempt": 1, "reason": "强制失败"}
                    ],
                },
            }
        )
        first_phase: list[RunEvent] = []
        while True:
            ev = RunEvent.model_validate(ws.receive_json())
            first_phase.append(ev)
            if ev.type == "run_failed":
                break
        assert first_phase[-1].payload["recoverable"] is True

        # Send manual retry command
        ws.send_json({"cmd": "retry", "task_id": "t1"})
        second_phase: list[RunEvent] = []
        while True:
            ev = RunEvent.model_validate(ws.receive_json())
            second_phase.append(ev)
            if ev.type == "run_completed":
                break

        all_events = [*first_phase, *second_phase]
        assert [e.seq for e in all_events] == list(range(1, len(all_events) + 1))
        assert any(
            e.type == "task_completed" and e.task_id == "t2" for e in second_phase
        )


def test_websocket_pause_step_resume() -> None:
    client = TestClient(app)
    plan_json = {
        "plan_id": "plan_ws_step",
        "goal": "WebSocket 暂停与单步控制",
        "source": "mock",
        "tasks": [
            {
                "id": "t1",
                "title": "阶段一",
                "description": "第一拍",
                "task_type": "research",
                "complexity": "low",
                "depends_on": [],
            },
            {
                "id": "t2",
                "title": "阶段二",
                "description": "第二拍",
                "task_type": "writing",
                "complexity": "low",
                "depends_on": ["t1"],
            },
        ],
    }

    with client.websocket_connect("/ws/run") as ws:
        ws.send_json(
            {
                "cmd": "start",
                "plan": plan_json,
                "config": {"speed": 2.0, "seed": 5},
            }
        )
        # Immediately pause after start so beat 2 waits for step/resume
        ws.send_json({"cmd": "pause"})
        seen: list[RunEvent] = []
        while True:
            ev = RunEvent.model_validate(ws.receive_json())
            seen.append(ev)
            if ev.type == "run_paused":
                break

        # Step once, then resume to completion
        ws.send_json({"cmd": "step"})
        ws.send_json({"cmd": "resume"})
        while True:
            ev = RunEvent.model_validate(ws.receive_json())
            seen.append(ev)
            if ev.type == "run_completed":
                break

        types = [e.type for e in seen]
        assert "run_paused" in types
        assert "run_resumed" in types
        assert types[-1] == "run_completed"


def test_websocket_immediate_retry_after_run_failed_zero_sleep(monkeypatch) -> None:
    """Verify retry sent immediately on run_failed is never dropped while graph unwinds."""
    import asyncio
    from app.graph.workflow import OrchestrationRunner

    orig_run = OrchestrationRunner.run

    async def slow_unwinding_run(self: OrchestrationRunner):
        state = await orig_run(self)
        # Force the exact race window where run_failed was already sent over WS
        # while active_task has not yet finished unwinding.
        await asyncio.sleep(0.05)
        return state

    monkeypatch.setattr(OrchestrationRunner, "run", slow_unwinding_run)

    client = TestClient(app)
    plan_json = {
        "plan_id": "plan_ws_race_retry",
        "goal": "验证 run_failed 后立即 retry 无竞态丢失",
        "source": "mock",
        "tasks": [
            {
                "id": "t1",
                "title": "易失败节点",
                "description": "首轮失败",
                "task_type": "code",
                "complexity": "low",
                "depends_on": [],
            },
            {
                "id": "t2",
                "title": "下游收尾节点",
                "description": "依赖 t1",
                "task_type": "review",
                "complexity": "low",
                "depends_on": ["t1"],
            },
        ],
    }

    with client.websocket_connect("/ws/run") as ws:
        ws.send_json(
            {
                "cmd": "start",
                "plan": plan_json,
                "config": {
                    "routing_policy": "speed",
                    "speed": 10.0,
                    "seed": 3,
                    "max_retries": 0,
                    "failure_injection": [
                        {"task_id": "t1", "fail_on_attempt": 1, "reason": "强制失败"}
                    ],
                },
            }
        )
        phase1: list[RunEvent] = []
        while True:
            ev = RunEvent.model_validate(ws.receive_json())
            phase1.append(ev)
            if ev.type == "run_failed":
                # Zero sleep: send retry immediately while active_task is still unwinding
                ws.send_json({"cmd": "retry", "task_id": "t1"})
                break

        phase2: list[RunEvent] = []
        while True:
            ev = RunEvent.model_validate(ws.receive_json())
            phase2.append(ev)
            if ev.type == "run_completed":
                break

        all_events = [*phase1, *phase2]
        assert [e.seq for e in all_events] == list(range(1, len(all_events) + 1))
        assert any(e.type == "task_retry" and e.task_id == "t1" for e in phase2)
        assert any(e.type == "task_completed" and e.task_id == "t1" for e in phase2)
        assert any(e.type == "task_completed" and e.task_id == "t2" for e in phase2)
        assert any(e.type == "aggregation_completed" for e in phase2)
        assert any(e.type == "evaluation_completed" for e in phase2)


def test_websocket_immediate_insert_task_after_run_completed_zero_sleep(
    monkeypatch,
) -> None:
    """Verify insert_task sent immediately on run_completed executes and re-evaluates."""
    import asyncio
    from app.graph.workflow import OrchestrationRunner

    orig_run = OrchestrationRunner.run

    async def slow_unwinding_run(self: OrchestrationRunner):
        state = await orig_run(self)
        # Force the exact race window where run_completed was already sent over WS
        # while active_task is still unwinding.
        await asyncio.sleep(0.05)
        return state

    monkeypatch.setattr(OrchestrationRunner, "run", slow_unwinding_run)

    client = TestClient(app)
    plan_json = {
        "plan_id": "plan_ws_race_insert",
        "goal": "验证 run_completed 后立即 insert_task 无竞态丢失",
        "source": "mock",
        "tasks": [
            {
                "id": "t1",
                "title": "初始任务",
                "description": "完成主流程",
                "task_type": "research",
                "complexity": "low",
                "depends_on": [],
            },
        ],
    }

    with client.websocket_connect("/ws/run") as ws:
        ws.send_json(
            {
                "cmd": "start",
                "plan": plan_json,
                "config": {"routing_policy": "speed", "speed": 10.0, "seed": 8},
            }
        )
        phase1: list[RunEvent] = []
        while True:
            ev = RunEvent.model_validate(ws.receive_json())
            phase1.append(ev)
            if ev.type == "run_completed":
                # Zero sleep: send insert_task immediately while active_task is unwinding
                ws.send_json(
                    {
                        "cmd": "insert_task",
                        "task": {
                            "id": "t_dynamic_1",
                            "title": "动态追加复核任务",
                            "description": "验证完成后动态追加并重新聚合评估",
                            "task_type": "review",
                            "complexity": "low",
                            "depends_on": [],
                        },
                        "depends_on": ["t1"],
                    }
                )
                break

        phase2: list[RunEvent] = []
        while True:
            ev = RunEvent.model_validate(ws.receive_json())
            phase2.append(ev)
            if ev.type == "run_completed":
                break

        all_events = [*phase1, *phase2]
        assert [e.seq for e in all_events] == list(range(1, len(all_events) + 1))
        assert any(
            e.type == "task_inserted" and e.task_id == "t_dynamic_1" for e in phase2
        )
        assert any(
            e.type == "task_completed" and e.task_id == "t_dynamic_1" for e in phase2
        )
        assert any(e.type == "aggregation_completed" for e in phase2)
        assert any(e.type == "evaluation_completed" for e in phase2)
        assert phase2[-1].type == "run_completed"


def test_shared_protocol_schema_and_example_jsonl_files() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    schema_path = repo_root / "shared" / "protocol.schema.json"
    assert schema_path.exists()
    schema = json.loads(schema_path.read_text(encoding="utf-8"))
    assert "$defs" in schema
    for required_def in ("Plan", "TaskNode", "RunEvent", "RunConfig", "ModelSpec"):
        assert required_def in schema["$defs"]

    for filename in ("normal_run.jsonl", "replan_run.jsonl"):
        jsonl_path = repo_root / "shared" / "examples" / filename
        assert jsonl_path.exists()
        lines = [
            line for line in jsonl_path.read_text(encoding="utf-8").splitlines() if line.strip()
        ]
        assert len(lines) >= 20
        events = [RunEvent.model_validate(json.loads(line)) for line in lines]
        assert [e.seq for e in events] == list(range(1, len(events) + 1))
        assert events[-1].type == "run_completed"
        if filename == "replan_run.jsonl":
            types = [e.type for e in events]
            assert "evaluation_failed" in types
            assert "replan" in types
            assert "task_inserted" in types
            assert "evaluation_completed" in types
