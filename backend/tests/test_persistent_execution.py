"""Comprehensive pytest suite for Persistent Execution Lab (Phase 2)."""

from __future__ import annotations

import asyncio
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.persistent.presets import get_persistent_presets
from app.persistent.schemas import (
    CheckpointSnapshot,
    PersistentEvent,
    PersistentFaultInjection,
    PersistentRunConfig,
    PersistentRunState,
    PersistentSubtask,
)
from app.persistent.store import PersistentSQLiteStore
from app.persistent.workflow import PersistentRunner


def test_sqlite_persistence_and_checkpoint_restore_across_reopen(
    tmp_path: Path,
) -> None:
    db_file = tmp_path / "nested" / "persistent_test.db"
    store1 = PersistentSQLiteStore(db_path=db_file)

    config = PersistentRunConfig(
        goal="持久化测试目标",
        max_iterations=3,
        token_budget=8000,
        require_approval=False,
    )
    plan = [
        PersistentSubtask(id="s1", title="步骤一", status="completed", notes="ok"),
        PersistentSubtask(id="s2", title="步骤二", status="in_progress", notes="wip"),
    ]
    state = PersistentRunState(
        run_id="prun_persist_01",
        status="running",
        exit_reason="",
        current_stage="execution",
        current_role="executor",
        iteration=1,
        config=config,
        plan=plan,
        tokens_used=1250,
        elapsed_ms=640,
        created_at=1000.0,
        updated_at=1005.0,
    )
    snap = CheckpointSnapshot(
        checkpoint_id="cp_1_abcdef",
        run_id=state.run_id,
        iteration=1,
        stage="execution",
        reason="手动检查点",
        tokens_used=1250,
        elapsed_ms=640,
        plan=plan,
        memory_count=0,
        created_at=1005.0,
    )
    state.checkpoints.append(snap)
    store1.save_checkpoint(snap, state)

    # Re-open a brand new store instance pointing to the same SQLite file
    store2 = PersistentSQLiteStore(db_path=db_file)
    loaded_run = store2.get_run("prun_persist_01")
    assert loaded_run is not None
    assert loaded_run.config.goal == "持久化测试目标"
    assert loaded_run.tokens_used == 1250
    assert len(loaded_run.plan) == 2

    all_runs = store2.list_runs()
    assert any(r.run_id == "prun_persist_01" for r in all_runs)

    cps = store2.list_checkpoints("prun_persist_01")
    assert len(cps) == 1
    assert cps[0].checkpoint_id == "cp_1_abcdef"

    restored = store2.get_checkpoint("cp_1_abcdef")
    assert restored is not None
    restored_snap, restored_state = restored
    assert restored_snap.reason == "手动检查点"
    assert restored_state.iteration == 1
    assert restored_state.plan[0].status == "completed"


@pytest.mark.parametrize(
    "preset_id",
    ["vue-auto-dev", "macro-econ-research", "failure-recovery-replan"],
)
def test_all_three_builtin_experiments_complete_in_mock_mode(
    tmp_path: Path,
    preset_id: str,
) -> None:
    async def _run() -> None:
        presets = {p.id: p for p in get_persistent_presets()}
        preset = presets[preset_id]
        config = preset.recommended_config.model_copy(
            update={"speed": 20.0, "require_approval": False}
        )
        store = PersistentSQLiteStore(db_path=tmp_path / f"{preset_id}.db")
        runner = PersistentRunner(config=config, store=store)
        final_state = await runner.run()

        assert final_state.status == "completed"
        assert final_state.iteration == 3
        assert len(final_state.iterations) == 3
        assert final_state.iterations[-1].verification_passed is True
        assert final_state.tokens_used > 0
        assert len(final_state.checkpoints) >= 3
        assert len(final_state.memory) >= 3
        assert runner.events[-1].type == "run_ended"
        assert [e.seq for e in runner.events] == list(range(1, len(runner.events) + 1))

        # Verify persisted cleanly to SQLite
        persisted = store.get_run(final_state.run_id)
        assert persisted is not None
        assert persisted.status == "completed"
        assert len(store.list_checkpoints(final_state.run_id)) == len(
            final_state.checkpoints
        )

        if preset_id == "failure-recovery-replan":
            assert final_state.failure_count >= 1
            assert final_state.retry_count >= 1
            assert final_state.iterations[1].fault_recovered is not None

    asyncio.run(_run())


def test_explicit_exit_conditions(tmp_path: Path) -> None:
    async def _run() -> None:
        store = PersistentSQLiteStore(db_path=tmp_path / "exits.db")

        # 1. max_iterations exit
        cfg_max_iter = PersistentRunConfig(
            goal="自动开发一个 Vue 项目，持续运行测试并修复错误",
            preset_id="vue-auto-dev",
            max_iterations=1,
            token_budget=50000,
            max_duration_sec=300,
            speed=20.0,
            require_approval=False,
        )
        r1 = PersistentRunner(config=cfg_max_iter, store=store)
        s1 = await r1.run()
        assert s1.status == "max_iterations"
        assert s1.iteration == 1
        assert "最大迭代" in s1.exit_reason

        # 2. budget_exhausted exit
        cfg_budget = PersistentRunConfig(
            goal="搜集全球宏观经济数据，持续补充资料并生成报告",
            preset_id="macro-econ-research",
            max_iterations=6,
            token_budget=500,
            max_duration_sec=300,
            speed=20.0,
            require_approval=False,
        )
        r2 = PersistentRunner(config=cfg_budget, store=store)
        s2 = await r2.run()
        assert s2.status == "budget_exhausted"
        assert s2.tokens_used >= 500
        assert "预算" in s2.exit_reason

        # 3. timeout exit
        cfg_timeout = PersistentRunConfig(
            goal="搜集全球宏观经济数据，持续补充资料并生成报告",
            preset_id="macro-econ-research",
            max_iterations=6,
            token_budget=50000,
            max_duration_sec=1,
            speed=20.0,
            require_approval=False,
        )
        r3 = PersistentRunner(config=cfg_timeout, store=store)
        s3 = await r3.run()
        assert s3.status == "timeout"
        assert s3.elapsed_ms >= 1000
        assert "时长" in s3.exit_reason

        # 4. user_terminated exit
        cfg_term = PersistentRunConfig(
            goal="自定义长期任务终止测试",
            max_iterations=6,
            token_budget=50000,
            max_duration_sec=300,
            speed=2.0,
            require_approval=False,
        )
        r4 = PersistentRunner(config=cfg_term, store=store)
        r4.controller.terminate("验收测试强制终止")
        s4 = await r4.run()
        assert s4.status == "user_terminated"
        assert s4.exit_reason == "验收测试强制终止"

    asyncio.run(_run())


@pytest.mark.parametrize(
    "fault_type",
    ["tool_failure", "model_timeout", "task_interrupted"],
)
def test_fault_recovery_saves_and_restores_sqlite_checkpoint(
    tmp_path: Path,
    fault_type: str,
) -> None:
    async def _run() -> None:
        store = PersistentSQLiteStore(db_path=tmp_path / f"fault_{fault_type}.db")
        config = PersistentRunConfig(
            goal="验证故障检测、检查点保存与恢复",
            max_iterations=5,
            token_budget=20000,
            speed=20.0,
            require_approval=False,
            inject_faults=[
                PersistentFaultInjection(
                    iteration=1,
                    fault_type=fault_type,  # type: ignore[arg-type]
                    detail=f"测试注入 {fault_type}",
                )
            ],
        )
        runner = PersistentRunner(config=config, store=store)
        state = await runner.run()

        assert state.status == "completed"
        assert state.failure_count == 1
        assert state.retry_count == 1

        event_types = [e.type for e in runner.events]
        assert "fault_detected" in event_types
        assert "checkpoint_saved" in event_types
        assert "checkpoint_restored" in event_types

        fault_rec = state.iterations[0].fault_recovered
        assert fault_rec is not None
        assert fault_rec["fault_type"] == fault_type
        cp_id = fault_rec["checkpoint_id"]
        assert store.get_checkpoint(cp_id) is not None

    asyncio.run(_run())


def test_human_approval_rejection_plan_update_and_guidance(tmp_path: Path) -> None:
    async def _run() -> None:
        store = PersistentSQLiteStore(db_path=tmp_path / "hitl.db")

        # Part A: Approval + guidance + plan update
        cfg_approve = PersistentRunConfig(
            goal="自动开发一个 Vue 项目，持续运行测试并修复错误",
            preset_id="vue-auto-dev",
            max_iterations=5,
            token_budget=20000,
            speed=20.0,
            require_approval=True,
        )
        runner_ok = PersistentRunner(config=cfg_approve, store=store)

        async def _approve_when_requested(ev: PersistentEvent) -> None:
            if ev.type == "approval_requested":
                runner_ok.controller.queue_guidance("优先保证 TypeScript 严格模式零告警")
                runner_ok.controller.queue_plan_update(
                    [
                        *runner_ok.run_state.plan,
                        PersistentSubtask(
                            id="p_extra",
                            title="补充 E2E 冒烟检查",
                            status="pending",
                            notes="人工追加",
                        ),
                    ]
                )
                runner_ok.controller.resolve_approval(True, "批准执行")

        runner_ok.emitter._sink = _approve_when_requested
        state_ok = await runner_ok.run()
        assert state_ok.status == "completed"
        assert any(s.id == "p_extra" for s in state_ok.plan)
        assert any(
            m.kind == "user_guidance" and "TypeScript" in m.content
            for m in state_ok.memory
        )
        assert any(e.type == "approval_resolved" for e in runner_ok.events)

        # Part B: Rejection switches iteration 2 to conservative path, then completes on iter 3
        runner_rej = PersistentRunner(config=cfg_approve, store=store)

        async def _reject_when_requested(ev: PersistentEvent) -> None:
            if ev.type == "approval_requested":
                runner_rej.controller.resolve_approval(False, "暂不覆盖快照，先保守验证")

        runner_rej.emitter._sink = _reject_when_requested
        state_rej = await runner_rej.run()
        assert state_rej.status == "completed"
        assert state_rej.iterations[1].verification_passed is False
        assert any(
            "审批拒绝" in m.content for m in state_rej.memory
        )

    asyncio.run(_run())


def test_rest_and_websocket_persistent_full_lifecycle(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    db_file = tmp_path / "api_ws_persistent.db"
    monkeypatch.setenv("PERSISTENT_DB_PATH", str(db_file))
    client = TestClient(app)

    # 1. GET /api/persistent/presets
    presets_resp = client.get("/api/persistent/presets")
    assert presets_resp.status_code == 200
    presets = presets_resp.json()
    assert len(presets) == 3
    assert {p["id"] for p in presets} == {
        "vue-auto-dev",
        "macro-econ-research",
        "failure-recovery-replan",
    }

    # 2. Full /ws/persistent lifecycle: start -> pause -> resume -> guidance -> approve -> completed
    vue_cfg = dict(presets[0]["recommended_config"])
    vue_cfg["speed"] = 10.0
    vue_cfg["require_approval"] = True

    with client.websocket_connect("/ws/persistent") as ws:
        ws.send_json({"cmd": "start", "config": vue_cfg})
        events: list[PersistentEvent] = []
        sent_pause = False
        sent_approval = False

        while True:
            ev = PersistentEvent.model_validate(ws.receive_json())
            events.append(ev)

            if ev.type == "run_started" and not sent_pause:
                sent_pause = True
                ws.send_json({"cmd": "pause"})
            elif ev.type == "run_paused":
                ws.send_json(
                    {
                        "cmd": "inject_guidance",
                        "content": "请在修复测试后补充构建检查说明",
                    }
                )
                ws.send_json({"cmd": "resume"})
            elif ev.type == "approval_requested" and not sent_approval:
                sent_approval = True
                ws.send_json(
                    {
                        "cmd": "approve",
                        "approval_id": ev.payload["approval"]["approval_id"],
                        "comment": "确认放行",
                    }
                )
            elif ev.type == "run_ended":
                break

        run_id = events[0].run_id
        types = [e.type for e in events]
        assert "run_started" in types
        assert "run_paused" in types
        assert "guidance_added" in types
        assert "run_resumed" in types
        assert "approval_requested" in types
        assert "approval_resolved" in types
        assert "checkpoint_saved" in types
        assert events[-1].type == "run_ended"
        assert events[-1].payload["status"] == "completed"

        # 3. Verify REST persistence endpoints
        runs_resp = client.get("/api/persistent/runs")
        assert runs_resp.status_code == 200
        assert any(r["run_id"] == run_id for r in runs_resp.json())

        run_resp = client.get(f"/api/persistent/runs/{run_id}")
        assert run_resp.status_code == 200
        assert run_resp.json()["status"] == "completed"

        cps_resp = client.get(f"/api/persistent/runs/{run_id}/checkpoints")
        assert cps_resp.status_code == 200
        cps = cps_resp.json()
        assert len(cps) >= 3
        first_cp_id = cps[0]["checkpoint_id"]

        # 4. Restore Checkpoint via REST API
        restore_resp = client.post(
            f"/api/persistent/runs/{run_id}/restore/{first_cp_id}"
        )
        assert restore_resp.status_code == 200
        restored_json = restore_resp.json()
        assert restored_json["status"] == "paused"
        assert restored_json["iteration"] == cps[0]["iteration"]

        # 5. Restore Checkpoint via WebSocket + terminate + reset
        ws.send_json(
            {
                "cmd": "restore_checkpoint",
                "checkpoint_id": first_cp_id,
                "resume_after_restore": True,
            }
        )
        restored_seen = False
        while True:
            ev = PersistentEvent.model_validate(ws.receive_json())
            if ev.type == "checkpoint_restored":
                restored_seen = True
                ws.send_json({"cmd": "terminate", "reason": "恢复后终止测试"})
            if ev.type == "run_ended":
                assert ev.payload["status"] == "user_terminated"
                break
        assert restored_seen is True

        ws.send_json({"cmd": "reset"})
        reset_ev = PersistentEvent.model_validate(ws.receive_json())
        assert reset_ev.type == "log"
        assert "重置" in reset_ev.payload["message"]
