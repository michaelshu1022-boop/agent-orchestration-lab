"""Tests for LangGraph orchestration workflow, concurrency, controls, retry, and replan."""

from __future__ import annotations

import asyncio

from app.graph.workflow import OrchestrationRunner
from app.mock.presets import get_presets
from app.schemas import FailureInjection, Plan, RunConfig, TaskNode


def _make_diamond_plan() -> Plan:
    """DAG with 2 parallel independent branches (t1, t2) -> join (t3) -> review (t4)."""
    return Plan(
        plan_id="plan_diamond",
        goal="测试并行与依赖汇聚",
        source="mock",
        tasks=[
            TaskNode(
                id="t1",
                title="分支 A 调研",
                task_type="research",
                complexity="medium",
                depends_on=[],
            ),
            TaskNode(
                id="t2",
                title="分支 B 分析",
                task_type="analysis",
                complexity="medium",
                depends_on=[],
            ),
            TaskNode(
                id="t3",
                title="汇聚规划",
                task_type="planning",
                complexity="low",
                depends_on=["t1", "t2"],
            ),
            TaskNode(
                id="t4",
                title="最终评审",
                task_type="review",
                complexity="low",
                depends_on=["t3"],
            ),
        ],
    )


def test_dependency_order_and_genuine_parallel_overlap() -> None:
    async def _run() -> None:
        plan = _make_diamond_plan()
        # Speed=2.0 keeps each task ~150-200ms so timestamp overlap is unmistakable
        config = RunConfig(speed=2.0, seed=42)
        runner = OrchestrationRunner(plan=plan, config=config)
        await runner.run()

        events = runner.events
        # Monotonic seq check
        assert [e.seq for e in events] == list(range(1, len(events) + 1))

        started_ts: dict[str, float] = {}
        completed_ts: dict[str, float] = {}
        started_seq: dict[str, int] = {}
        completed_seq: dict[str, int] = {}
        for ev in events:
            if ev.type == "task_started" and ev.task_id:
                started_ts[ev.task_id] = ev.ts
                started_seq[ev.task_id] = ev.seq
            elif ev.type == "task_completed" and ev.task_id:
                completed_ts[ev.task_id] = ev.ts
                completed_seq[ev.task_id] = ev.seq

        # 1. Dependency order strictly respected
        assert completed_seq["t1"] < started_seq["t3"]
        assert completed_seq["t2"] < started_seq["t3"]
        assert completed_seq["t3"] < started_seq["t4"]

        # 2. Independent tasks t1 and t2 genuinely overlapped in execution time
        overlap_start = max(started_ts["t1"], started_ts["t2"])
        overlap_end = min(completed_ts["t1"], completed_ts["t2"])
        assert overlap_start < overlap_end, (
            f"Expected t1 and t2 to overlap: t1=({started_ts['t1']}, {completed_ts['t1']}), "
            f"t2=({started_ts['t2']}, {completed_ts['t2']})"
        )

        event_types = [e.type for e in events]
        assert "aggregation_completed" in event_types
        assert "evaluation_completed" in event_types
        assert event_types[-1] == "run_completed"

    asyncio.run(_run())


def test_pause_single_step_and_resume_control() -> None:
    async def _run() -> None:
        plan = _make_diamond_plan()
        config = RunConfig(speed=10.0, seed=11)
        runner = OrchestrationRunner(plan=plan, config=config)

        # Start paused right away so beat 1 does not execute until step()
        runner.controller.pause()
        task = asyncio.create_task(runner.run())

        await asyncio.sleep(0.08)
        completed_before_step = [
            e.task_id for e in runner.events if e.type == "task_completed"
        ]
        assert completed_before_step == []

        # Step 1: should run ONLY wave 1 (t1, t2) and pause again before t3
        runner.controller.step()
        await asyncio.sleep(0.25)
        completed_after_step1 = {
            e.task_id for e in runner.events if e.type == "task_completed"
        }
        assert completed_after_step1 == {"t1", "t2"}
        assert not task.done()

        # Step 2: should run ONLY wave 2 (t3) and pause before t4
        runner.controller.step()
        await asyncio.sleep(0.20)
        completed_after_step2 = {
            e.task_id for e in runner.events if e.type == "task_completed"
        }
        assert completed_after_step2 == {"t1", "t2", "t3"}
        assert not task.done()

        # Resume: finishes t4, aggregation, evaluation, run_completed
        runner.controller.resume()
        await asyncio.wait_for(task, timeout=5.0)
        completed_final = {
            e.task_id for e in runner.events if e.type == "task_completed"
        }
        assert completed_final == {"t1", "t2", "t3", "t4"}
        assert runner.events[-1].type == "run_completed"

    asyncio.run(_run())


def test_failure_injection_auto_retry_recovery() -> None:
    async def _run() -> None:
        plan = _make_diamond_plan()
        config = RunConfig(
            speed=10.0,
            seed=7,
            max_retries=2,
            failure_injection=[
                FailureInjection(task_id="t2", fail_on_attempt=1, reason="模拟网络抖动")
            ],
        )
        runner = OrchestrationRunner(plan=plan, config=config)
        await runner.run()

        t2_events = [e for e in runner.events if e.task_id == "t2"]
        t2_types = [e.type for e in t2_events]
        assert "task_failed" in t2_types
        assert "task_retry" in t2_types
        assert "task_completed" in t2_types

        t2_completed = [e for e in t2_events if e.type == "task_completed"][-1]
        assert t2_completed.payload["attempt"] == 2
        assert t2_completed.payload["cost_is_estimate"] is True
        assert runner.events[-1].type == "run_completed"

    asyncio.run(_run())


def test_failure_exhaustion_and_manual_retry_recovery() -> None:
    async def _run() -> None:
        plan = _make_diamond_plan()
        # max_retries=0 means attempt 1 failure immediately puts t2 into terminal failed state
        config = RunConfig(
            speed=10.0,
            seed=9,
            max_retries=0,
            failure_injection=[
                FailureInjection(task_id="t2", fail_on_attempt=1, reason="上游配额耗尽")
            ],
        )
        runner = OrchestrationRunner(plan=plan, config=config)
        state = await runner.run()

        assert state["terminal_failed"] is True
        assert state["statuses"]["t2"] == "failed"
        assert runner.events[-1].type == "run_failed"
        assert runner.events[-1].payload["recoverable"] is True

        # Trigger manual retry on t2 and continue from scheduler
        runner.controller.queue_retry("t2")
        resumed_state = await runner.continue_from_scheduler()
        assert resumed_state["statuses"]["t2"] == "completed"
        assert resumed_state["statuses"]["t4"] == "completed"
        assert runner.events[-1].type == "run_completed"
        # Seq remains strictly monotonic across continuation
        assert [e.seq for e in runner.events] == list(range(1, len(runner.events) + 1))

    asyncio.run(_run())


def test_evaluation_failure_replan_and_dynamic_task_insertion() -> None:
    async def _run() -> None:
        presets = {p.id: p for p in get_presets()}
        replan_preset = presets["eval-replan-demo"]
        config = RunConfig(
            speed=10.0,
            seed=replan_preset.seed,
            failure_injection=replan_preset.failure_injection,
            max_retries=2,
            force_eval_fail_once=True,
            max_replans=1,
        )
        runner = OrchestrationRunner(plan=replan_preset.plan, config=config)
        final_state = await runner.run()

        types = [e.type for e in runner.events]
        assert "evaluation_failed" in types
        assert "replan" in types
        assert "task_inserted" in types
        assert "evaluation_completed" in types
        assert types[-1] == "run_completed"

        eval_fail_idx = types.index("evaluation_failed")
        replan_idx = types.index("replan")
        inserted_idx = types.index("task_inserted")
        eval_pass_idx = types.index("evaluation_completed")
        assert eval_fail_idx < replan_idx < inserted_idx < eval_pass_idx

        inserted_ev = runner.events[inserted_idx]
        assert inserted_ev.task_id == "t_fix_1"
        assert final_state["statuses"]["t_fix_1"] == "completed"
        assert final_state["evaluation"] is not None
        assert final_state["evaluation"].passed is True
        assert len(final_state["evaluation"].checks) == 4

    asyncio.run(_run())
