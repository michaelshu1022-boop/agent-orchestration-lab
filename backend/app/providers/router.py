"""Deterministic Agent + Model routing algorithm.

Selects the best-fit Agent and Model for each TaskNode based on:
  1. Task type & Agent specialization (preferred_task_types, enabled flag)
  2. Task complexity (low / medium / high)
  3. Routing policy (balanced / quality / cost / speed)
  4. Agent allowed_models & provider configuration availability
"""

from __future__ import annotations

from dataclasses import dataclass

from app.providers.registry import get_default_agents, get_default_models
from app.schemas import AgentSpec, ModelSpec, Plan, RoutingPolicy, TaskNode

POLICY_LABELS: dict[RoutingPolicy, str] = {
    "balanced": "均衡策略 (Balanced)",
    "quality": "质量优先 (Quality)",
    "cost": "成本优先 (Cost)",
    "speed": "速度优先 (Speed)",
}

POLICY_WEIGHTS: dict[RoutingPolicy, tuple[float, float, float]] = {
    # (quality_weight, speed_weight, cost_weight)
    "balanced": (0.45, 0.30, 0.25),
    "quality": (0.80, 0.10, 0.10),
    "cost": (0.15, 0.15, 0.70),
    "speed": (0.15, 0.75, 0.10),
}

COMPLEXITY_LABELS: dict[str, str] = {
    "low": "低复杂度",
    "medium": "中复杂度",
    "high": "高复杂度",
}


@dataclass(frozen=True)
class RouteDecision:
    """Result of routing a single TaskNode."""

    agent: AgentSpec
    model: ModelSpec
    score: float
    reason: str


def _cost_score(model: ModelSpec) -> float:
    """Convert combined 1k-token cost into a 0..100 score (cheaper is higher)."""
    combined = model.input_cost_per_1k_usd + model.output_cost_per_1k_usd
    return max(5.0, min(100.0, 100.0 - combined * 5000.0))


def _select_agent(task: TaskNode, agents: list[AgentSpec]) -> tuple[AgentSpec, str]:
    enabled_agents = [a for a in agents if a.enabled]
    pool = enabled_agents if enabled_agents else agents
    if not pool:
        pool = get_default_agents()

    best_agent = pool[0]
    best_score = -1
    match_note = "通用兜底分配"

    for agent in pool:
        if task.task_type in agent.preferred_task_types:
            rank = agent.preferred_task_types.index(task.task_type)
            score = 100 - rank * 15
            note = (
                f"{agent.name} 首选擅长 {task.task_type} 类任务"
                if rank == 0
                else f"{agent.name} 兼容擅长 {task.task_type} 类任务"
            )
        else:
            score = 20
            note = f"当前无启用中的 {task.task_type} 专职 Agent，由 {agent.name} 兜底承接"

        if score > best_score:
            best_score = score
            best_agent = agent
            match_note = note

    return best_agent, match_note


def _score_model(
    model: ModelSpec,
    task: TaskNode,
    policy: RoutingPolicy,
) -> float:
    w_quality, w_speed, w_cost = POLICY_WEIGHTS[policy]

    # Adjust weights gently for task complexity when running balanced policy
    tier_bonus = 0.0
    if policy == "balanced":
        if task.complexity == "high":
            w_quality += 0.20
            w_speed -= 0.10
            w_cost -= 0.10
            tier_bonus = {"strong": 14.0, "balanced": 4.0, "fast": -8.0}[model.tier]
        elif task.complexity == "medium":
            tier_bonus = {"strong": 2.0, "balanced": 8.0, "fast": 0.0}[model.tier]
        else:
            w_speed += 0.10
            w_cost += 0.10
            w_quality -= 0.20
            tier_bonus = {"strong": -8.0, "balanced": 3.0, "fast": 10.0}[model.tier]
    elif policy == "quality":
        tier_bonus = {"strong": 12.0, "balanced": 4.0, "fast": -6.0}[model.tier]
    elif policy == "speed":
        tier_bonus = {"fast": 10.0, "balanced": 3.0, "strong": -6.0}[model.tier]
    elif policy == "cost":
        tier_bonus = {"fast": 10.0, "balanced": 2.0, "strong": -8.0}[model.tier]

    # Prefer configured external LLM slightly when an API key is actively present
    live_bonus = 3.0 if (model.requires_key and model.configured) else 0.0

    return (
        w_quality * model.quality_score
        + w_speed * model.speed_score
        + w_cost * _cost_score(model)
        + tier_bonus
        + live_bonus
    )


def route_task(
    task: TaskNode,
    agents: list[AgentSpec] | None = None,
    models: list[ModelSpec] | None = None,
    policy: RoutingPolicy = "balanced",
) -> RouteDecision:
    """Select an enabled Agent and configured Model for ``task``."""
    agent_pool = agents if agents else get_default_agents()
    model_pool = models if models else get_default_models()

    selected_agent, agent_note = _select_agent(task, agent_pool)

    # Filter models by Agent's allowed_models list
    if selected_agent.allowed_models:
        allowed_set = set(selected_agent.allowed_models)
        allowed_models = [m for m in model_pool if m.id in allowed_set]
    else:
        allowed_models = list(model_pool)

    # Keep only runnable models (either no key required, or key is configured)
    runnable = [m for m in allowed_models if (not m.requires_key or m.configured)]
    fallback_note = ""
    if not runnable:
        runnable = [m for m in model_pool if (not m.requires_key or m.configured)]
        fallback_note = "；原允许模型未配置密钥，已回退至可用模型"
    if not runnable:
        runnable = get_default_models()[:3]
        fallback_note = "；无可用外部密钥，已自动回退至本地 Mock 模型"

    ranked = sorted(
        runnable,
        key=lambda m: _score_model(m, task, policy),
        reverse=True,
    )
    best_model = ranked[0]
    best_score = round(_score_model(best_model, task, policy), 1)

    policy_label = POLICY_LABELS[policy]
    complexity_label = COMPLEXITY_LABELS.get(task.complexity, task.complexity)
    reason = (
        f"{agent_note}；任务为{complexity_label}，"
        f"在{policy_label}下选择 {best_model.id}"
        f"（质量 {best_model.quality_score} / 速度 {best_model.speed_score}，"
        f"综合分 {best_score}）{fallback_note}"
    )

    return RouteDecision(
        agent=selected_agent,
        model=best_model,
        score=best_score,
        reason=reason,
    )


def route_plan(
    plan: Plan,
    agents: list[AgentSpec] | None = None,
    models: list[ModelSpec] | None = None,
    policy: RoutingPolicy = "balanced",
) -> Plan:
    """Return a copy of ``plan`` with every TaskNode routed."""
    routed_tasks: list[TaskNode] = []
    for task in plan.tasks:
        decision = route_task(task, agents=agents, models=models, policy=policy)
        routed_tasks.append(
            task.model_copy(
                update={
                    "agent_id": decision.agent.id,
                    "model_id": decision.model.id,
                    "route_reason": decision.reason,
                }
            )
        )
    return plan.model_copy(update={"tasks": routed_tasks})
