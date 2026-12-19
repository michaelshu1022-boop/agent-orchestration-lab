"""Canonical Pydantic v2 schemas for Agent Orchestration Lab.

All JSON fields strictly follow ``snake_case`` and are exported to
``shared/protocol.schema.json`` so the browser Mock Engine and the
FastAPI + LangGraph backend emit the exact same event stream.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, model_validator

# ---------------------------------------------------------------------------
# Core Enumerations
# ---------------------------------------------------------------------------

TaskType = Literal["research", "code", "analysis", "writing", "review", "planning"]
TaskComplexity = Literal["low", "medium", "high"]
PlanSource = Literal["mock", "llm"]
TaskStatus = Literal[
    "pending",
    "waiting",
    "ready",
    "running",
    "completed",
    "failed",
    "retrying",
    "skipped",
]
RoutingPolicy = Literal["balanced", "quality", "cost", "speed"]
ModelTier = Literal["fast", "balanced", "strong"]
ComponentName = Literal[
    "planner", "router", "scheduler", "worker", "aggregator", "evaluator"
]
LogLevel = Literal["debug", "info", "warn", "error"]

RunEventType = Literal[
    "run_started",
    "plan_ready",
    "task_ready",
    "task_waiting",
    "task_dispatched",
    "task_started",
    "task_token",
    "task_completed",
    "task_failed",
    "task_retry",
    "task_skipped",
    "agent_routed",
    "aggregation_started",
    "aggregation_completed",
    "evaluation_started",
    "evaluation_completed",
    "evaluation_failed",
    "replan",
    "task_inserted",
    "run_paused",
    "run_resumed",
    "run_completed",
    "run_failed",
    "log",
]


# ---------------------------------------------------------------------------
# DAG Validation Helpers
# ---------------------------------------------------------------------------


def find_dag_cycle(tasks: list[TaskNode]) -> list[str] | None:
    """Return a dependency cycle path (e.g. ['t1', 't2', 't1']) if present.

    Edges are directed from upstream prerequisite ``dep -> task.id``.
    """
    adj: dict[str, list[str]] = {t.id: [] for t in tasks}
    for task in tasks:
        for dep in task.depends_on:
            if dep in adj:
                adj[dep].append(task.id)

    # 0 = unvisited, 1 = visiting (on recursion stack), 2 = visited
    color: dict[str, int] = {t.id: 0 for t in tasks}
    stack: list[str] = []

    def dfs(node_id: str) -> list[str] | None:
        color[node_id] = 1
        stack.append(node_id)
        for nxt in adj[node_id]:
            if color[nxt] == 1:
                idx = stack.index(nxt)
                return [*stack[idx:], nxt]
            if color[nxt] == 0:
                cycle = dfs(nxt)
                if cycle is not None:
                    return cycle
        stack.pop()
        color[node_id] = 2
        return None

    for task in tasks:
        if color[task.id] == 0:
            cycle = dfs(task.id)
            if cycle is not None:
                return cycle
    return None


def validate_plan_dag(tasks: list[TaskNode]) -> None:
    """Validate unique task IDs, existing dependencies, and acyclicity."""
    seen: set[str] = set()
    for task in tasks:
        if task.id in seen:
            raise ValueError(f"任务 ID 重复: {task.id}")
        seen.add(task.id)

    for task in tasks:
        for dep in task.depends_on:
            if dep == task.id:
                raise ValueError(f"任务不能依赖自身: {task.id} -> {task.id}")
            if dep not in seen:
                raise ValueError(f"任务 {task.id} 依赖了不存在的上游任务: {dep}")

    cycle = find_dag_cycle(tasks)
    if cycle is not None:
        raise ValueError(f"任务依赖存在环: {' -> '.join(cycle)}")


def topological_order(tasks: list[TaskNode]) -> list[TaskNode]:
    """Return tasks in deterministic topological order (Kahn's algorithm)."""
    validate_plan_dag(tasks)
    by_id = {t.id: t for t in tasks}
    in_degree = {t.id: len(t.depends_on) for t in tasks}
    dependents: dict[str, list[str]] = {t.id: [] for t in tasks}
    for task in tasks:
        for dep in task.depends_on:
            dependents[dep].append(task.id)

    queue = [t.id for t in tasks if in_degree[t.id] == 0]
    ordered: list[TaskNode] = []
    while queue:
        current = queue.pop(0)
        ordered.append(by_id[current])
        for nxt in dependents[current]:
            in_degree[nxt] -= 1
            if in_degree[nxt] == 0:
                queue.append(nxt)
    return ordered


# ---------------------------------------------------------------------------
# Plan & Execution Configuration
# ---------------------------------------------------------------------------


class TaskNode(BaseModel):
    """Single executable task node inside an orchestration DAG."""

    id: str = Field(min_length=1, description="任务唯一标识，例如 t1")
    title: str = Field(min_length=1, description="任务简短标题")
    description: str = Field(default="", description="任务具体目标与产出说明")
    task_type: TaskType = Field(description="任务类型，用于 Agent 与模型路由")
    complexity: TaskComplexity = Field(default="medium", description="任务复杂度")
    depends_on: list[str] = Field(
        default_factory=list, description="上游前置任务 ID 列表"
    )
    agent_id: str = Field(default="", description="路由分配的 Agent ID")
    model_id: str = Field(default="", description="路由分配的模型 ID")
    route_reason: str = Field(default="", description="路由决策说明")


class Plan(BaseModel):
    """Validated DAG execution plan produced by Planner."""

    plan_id: str = Field(min_length=1)
    goal: str = Field(min_length=1)
    source: PlanSource = "mock"
    tasks: list[TaskNode] = Field(min_length=1)

    @model_validator(mode="after")
    def _validate_dag(self) -> Plan:
        validate_plan_dag(self.tasks)
        return self


class AgentSpec(BaseModel):
    """Configurable worker agent role specification."""

    id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    role: str = Field(min_length=1)
    enabled: bool = True
    preferred_task_types: list[TaskType] = Field(default_factory=list)
    allowed_models: list[str] = Field(default_factory=list)
    description: str | None = None
    max_concurrency: int | None = None

    @model_validator(mode="before")
    @classmethod
    def _normalize_aliases(cls, data: Any) -> Any:
        if isinstance(data, dict):
            copied = dict(data)
            if "preferred_task_types" not in copied and "specialties" in copied:
                copied["preferred_task_types"] = copied["specialties"]
            return copied
        return data


class ModelSpec(BaseModel):
    """Registered model specification (Mock or OpenAI-compatible provider)."""

    id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    provider: str = Field(min_length=1)
    tier: ModelTier = "balanced"
    speed_score: int = Field(default=75, ge=1, le=100)
    quality_score: int = Field(default=80, ge=1, le=100)
    input_cost_per_1k_usd: float = Field(default=0.001, ge=0.0)
    output_cost_per_1k_usd: float = Field(default=0.003, ge=0.0)
    context_window: int = Field(default=128000, ge=1024)
    requires_key: bool = False
    configured: bool = True
    is_example_pricing: bool = True
    price_note: str = Field(default="示例配置，可修改")
    base_url: str | None = None
    api_model: str | None = None
    env_key: str | None = None
    enabled: bool = True

    @model_validator(mode="before")
    @classmethod
    def _normalize_aliases(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        copied = dict(data)
        if "requires_key" not in copied and "requires_api_key" in copied:
            copied["requires_key"] = copied["requires_api_key"]
        if "price_note" not in copied and "pricing_note" in copied:
            copied["price_note"] = copied["pricing_note"]
        if "input_cost_per_1k_usd" not in copied and "input_cost_per_1m_usd" in copied:
            copied["input_cost_per_1k_usd"] = round(
                float(copied["input_cost_per_1m_usd"]) / 1000.0, 6
            )
        if "output_cost_per_1k_usd" not in copied and "output_cost_per_1m_usd" in copied:
            copied["output_cost_per_1k_usd"] = round(
                float(copied["output_cost_per_1m_usd"]) / 1000.0, 6
            )
        if "speed_score" not in copied and "speed_tier" in copied:
            copied["speed_score"] = {"fast": 94, "medium": 78, "slow": 58}.get(
                copied["speed_tier"], 78
            )
        if "quality_score" not in copied and "quality_tier" in copied:
            copied["quality_score"] = {
                "standard": 74,
                "high": 87,
                "frontier": 96,
            }.get(copied["quality_tier"], 85)
        if "tier" not in copied and "quality_tier" in copied:
            copied["tier"] = {
                "standard": "fast",
                "high": "balanced",
                "frontier": "strong",
            }.get(copied["quality_tier"], "balanced")
        return copied


class FailureInjection(BaseModel):
    """Deterministic failure injection rule for resilience experiments."""

    task_id: str = Field(min_length=1)
    fail_on_attempt: int = Field(default=1, ge=1)
    reason: str | None = None

    @model_validator(mode="before")
    @classmethod
    def _normalize_aliases(cls, data: Any) -> Any:
        if isinstance(data, dict):
            copied = dict(data)
            if not copied.get("reason") and copied.get("error_message"):
                copied["reason"] = copied["error_message"]
            return copied
        return data


class RunConfig(BaseModel):
    """Runtime execution configuration passed with a start command."""

    agents: list[AgentSpec] = Field(default_factory=list)
    models: list[ModelSpec] = Field(default_factory=list)
    routing_policy: RoutingPolicy = "balanced"
    speed: float = Field(default=1.0, ge=0.25, le=10.0)
    seed: int = 42
    failure_injection: list[FailureInjection] = Field(default_factory=list)
    max_retries: int = Field(default=2, ge=0, le=5)
    force_eval_fail_once: bool = False
    max_replans: int = Field(default=1, ge=0, le=3)


# ---------------------------------------------------------------------------
# Events & Structured Payloads
# ---------------------------------------------------------------------------


class RunEvent(BaseModel):
    """Monotonically sequenced orchestration runtime event."""

    seq: int = Field(ge=1)
    run_id: str = Field(min_length=1)
    ts: float
    type: RunEventType
    task_id: str | None = None
    agent_id: str | None = None
    model_id: str | None = None
    payload: dict[str, Any] = Field(default_factory=dict)


class TaskCompletedPayload(BaseModel):
    """Standard payload shape for ``task_completed`` events."""

    input: str
    output: str
    latency_ms: int = Field(ge=0)
    prompt_tokens: int = Field(ge=0)
    completion_tokens: int = Field(ge=0)
    total_tokens: int = Field(ge=0)
    cost_usd: float = Field(ge=0.0)
    cost_is_estimate: bool = True
    cost_note: str = "按示例单价估算"
    attempt: int = Field(ge=1)


class AggregationSection(BaseModel):
    """Single task contribution within the aggregated deliverable."""

    task_id: str
    title: str
    agent_id: str
    model_id: str = ""
    order: int = 1
    summary: str
    content: str


class AggregationResult(BaseModel):
    """Standard payload shape for ``aggregation_completed`` events."""

    summary: str = ""
    merged_output: str
    sections: list[AggregationSection] = Field(default_factory=list)
    source_task_ids: list[str] = Field(default_factory=list)


class EvaluationCheck(BaseModel):
    """Single rubric check produced by Evaluator."""

    name: str
    passed: bool
    detail: str


class EvaluationResult(BaseModel):
    """Standard payload shape for ``evaluation_completed`` / ``evaluation_failed``."""

    score: float = Field(ge=0.0, le=100.0)
    passed: bool
    checks: list[EvaluationCheck] = Field(default_factory=list)
    feedback: str
    round: int = Field(default=1, ge=1)
    iteration: int = Field(default=1, ge=1)


# ---------------------------------------------------------------------------
# WebSocket Commands (Client -> Server)
# ---------------------------------------------------------------------------


class StartCommand(BaseModel):
    cmd: Literal["start"]
    plan: Plan
    config: RunConfig = Field(default_factory=RunConfig)


class PauseCommand(BaseModel):
    cmd: Literal["pause"]


class ResumeCommand(BaseModel):
    cmd: Literal["resume"]


class StepCommand(BaseModel):
    cmd: Literal["step"]


class RetryCommand(BaseModel):
    cmd: Literal["retry"]
    task_id: str = Field(min_length=1)


class InsertTaskCommand(BaseModel):
    cmd: Literal["insert_task"]
    task: TaskNode
    depends_on: list[str] = Field(default_factory=list)


class ResetCommand(BaseModel):
    cmd: Literal["reset"]


WsCommand = Annotated[
    StartCommand
    | PauseCommand
    | ResumeCommand
    | StepCommand
    | RetryCommand
    | InsertTaskCommand
    | ResetCommand,
    Field(discriminator="cmd"),
]


# ---------------------------------------------------------------------------
# REST Request / Response Contracts
# ---------------------------------------------------------------------------


class DecomposeRequest(BaseModel):
    goal: str = Field(min_length=1)
    mode: Literal["auto", "mock", "llm"] = "auto"
    seed: int = 42
    routing_policy: RoutingPolicy = "balanced"


class ProviderStatus(BaseModel):
    id: str
    name: str
    configured: bool
    base_url: str | None = None
    default_model: str | None = None


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    mode: Literal["mock", "llm"]
    providers: list[ProviderStatus] = Field(default_factory=list)


class PresetScenario(BaseModel):
    id: str
    title: str
    category: str
    description: str
    goal: str
    seed: int = 42
    recommended_policy: RoutingPolicy = "balanced"
    force_eval_fail_once: bool = False
    failure_injection: list[FailureInjection] = Field(default_factory=list)
    plan: Plan
