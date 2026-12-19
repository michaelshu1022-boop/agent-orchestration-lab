"""Tests for Pydantic v2 schemas, DAG cycle detection, routing, and Mock Planner."""

from __future__ import annotations

import asyncio

import pytest
from pydantic import ValidationError

from app.mock.planner import decompose_goal, decompose_goal_async
from app.mock.presets import get_presets
from app.providers.registry import get_default_agents, get_default_models
from app.providers.router import route_plan
from app.schemas import (
    AgentSpec,
    FailureInjection,
    ModelSpec,
    Plan,
    TaskNode,
    find_dag_cycle,
)


def test_plan_rejects_cycles_and_invalid_dependencies() -> None:
    # 2-node cycle: t1 <-> t2
    with pytest.raises(ValidationError, match="环"):
        Plan(
            plan_id="p_cycle2",
            goal="cycle test",
            tasks=[
                TaskNode(id="t1", title="A", task_type="research", depends_on=["t2"]),
                TaskNode(id="t2", title="B", task_type="analysis", depends_on=["t1"]),
            ],
        )

    # 3-node cycle: t1 -> t2 -> t3 -> t1
    cyclic_tasks = [
        TaskNode(id="t1", title="A", task_type="research", depends_on=["t3"]),
        TaskNode(id="t2", title="B", task_type="analysis", depends_on=["t1"]),
        TaskNode(id="t3", title="C", task_type="writing", depends_on=["t2"]),
    ]
    cycle = find_dag_cycle(cyclic_tasks)
    assert cycle is not None
    assert cycle[0] == cycle[-1]
    assert len(cycle) == 4

    # Self-loop
    with pytest.raises(ValidationError, match="自身"):
        Plan(
            plan_id="p_self",
            goal="self loop",
            tasks=[
                TaskNode(id="t1", title="A", task_type="code", depends_on=["t1"]),
            ],
        )

    # Unknown upstream dependency
    with pytest.raises(ValidationError, match="不存在"):
        Plan(
            plan_id="p_missing",
            goal="missing dep",
            tasks=[
                TaskNode(id="t1", title="A", task_type="code", depends_on=["t99"]),
            ],
        )

    # Duplicate task IDs
    with pytest.raises(ValidationError, match="重复"):
        Plan(
            plan_id="p_dup",
            goal="dup id",
            tasks=[
                TaskNode(id="t1", title="A", task_type="code"),
                TaskNode(id="t1", title="B", task_type="review"),
            ],
        )


def test_schema_accepts_frontend_contract_aliases() -> None:
    agent = AgentSpec.model_validate(
        {
            "id": "research",
            "name": "Research",
            "role": "Researcher",
            "enabled": True,
            "specialties": ["research", "planning"],
            "allowed_models": ["mock-fast"],
        }
    )
    assert agent.preferred_task_types == ["research", "planning"]

    model = ModelSpec.model_validate(
        {
            "id": "custom-fast",
            "name": "Custom Fast",
            "provider": "mock",
            "requires_api_key": False,
            "configured": True,
            "speed_tier": "fast",
            "quality_tier": "standard",
            "input_cost_per_1m_usd": 0.2,
            "output_cost_per_1m_usd": 0.6,
            "pricing_note": "示例配置，可修改",
        }
    )
    assert model.requires_key is False
    assert model.tier == "fast"
    assert model.input_cost_per_1k_usd == pytest.approx(0.0002)

    fi = FailureInjection.model_validate(
        {"task_id": "t2", "fail_on_attempt": 1, "error_message": "timeout"}
    )
    assert fi.reason == "timeout"


def test_decompose_determinism_and_topic_relevance() -> None:
    plan_a1 = decompose_goal("设计一个分布式限流中间件系统", seed=42)
    plan_a2 = decompose_goal("设计一个分布式限流中间件系统", seed=42)
    assert plan_a1.model_dump() == plan_a2.model_dump()

    plan_finance = decompose_goal("分析新能源车企季度财报并评估估值风险", seed=42)
    plan_travel = decompose_goal("制定日本关西七日自由行旅行攻略", seed=42)

    for p in (plan_a1, plan_finance, plan_travel):
        assert 4 <= len(p.tasks) <= 8
        assert find_dag_cycle(p.tasks) is None
        assert all(t.agent_id and t.model_id and t.route_reason for t in p.tasks)

    # Different goals produce genuinely different task titles & task type sets
    titles_eng = [t.title for t in plan_a1.tasks]
    titles_fin = [t.title for t in plan_finance.tasks]
    titles_trv = [t.title for t in plan_travel.tasks]
    assert titles_eng != titles_fin
    assert titles_fin != titles_trv
    assert any(t.task_type == "code" for t in plan_a1.tasks)
    assert any(t.task_type == "analysis" for t in plan_finance.tasks)


def test_routing_policies_change_model_selection() -> None:
    preset = get_presets()[0]
    agents = get_default_agents()
    models = get_default_models()

    plan_quality = route_plan(preset.plan, agents=agents, models=models, policy="quality")
    plan_cost = route_plan(preset.plan, agents=agents, models=models, policy="cost")
    plan_speed = route_plan(preset.plan, agents=agents, models=models, policy="speed")

    quality_models = {t.model_id for t in plan_quality.tasks}
    cost_models = {t.model_id for t in plan_cost.tasks}
    speed_models = {t.model_id for t in plan_speed.tasks}

    assert "mock-strong" in quality_models
    assert "mock-fast" in cost_models
    assert "mock-fast" in speed_models
    assert [t.model_id for t in plan_quality.tasks] != [t.model_id for t in plan_cost.tasks]
    assert all("质量优先" in t.route_reason for t in plan_quality.tasks)
    assert all("成本优先" in t.route_reason for t in plan_cost.tasks)


def test_llm_decompose_falls_back_cleanly_without_keys(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    plan, note = asyncio.run(
        decompose_goal_async("设计高并发消息队列", mode="llm", seed=7)
    )
    assert plan.source == "mock"
    assert note is not None and "Mock" in note
    assert len(plan.tasks) >= 4
