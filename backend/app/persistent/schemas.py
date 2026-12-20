"""Pydantic v2 schemas for Persistent Execution Lab (持续执行实验室).

All JSON fields strictly use ``snake_case`` and align 1:1 with
``frontend/src/contracts/persistent.ts``.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field

# ---------------------------------------------------------------------------
# Core Enumerations
# ---------------------------------------------------------------------------

PersistentStage = Literal[
    "goal",
    "planning",
    "execution",
    "verification",
    "reflection",
    "replanning",
]

PersistentRole = Literal[
    "planner",
    "executor",
    "evaluator",
    "memory",
    "checkpoint",
    "loop_controller",
]

PersistentRunStatus = Literal[
    "idle",
    "running",
    "paused",
    "awaiting_approval",
    "recovering",
    "completed",
    "max_iterations",
    "budget_exhausted",
    "timeout",
    "user_terminated",
    "failed",
]

PersistentFaultType = Literal[
    "tool_failure",
    "model_timeout",
    "task_interrupted",
]

PersistentEventType = Literal[
    "run_started",
    "stage_changed",
    "plan_updated",
    "tool_called",
    "verification_done",
    "reflection_done",
    "replan_done",
    "fault_detected",
    "checkpoint_saved",
    "checkpoint_restored",
    "approval_requested",
    "approval_resolved",
    "guidance_added",
    "iteration_completed",
    "run_paused",
    "run_resumed",
    "run_ended",
    "log",
]


# ---------------------------------------------------------------------------
# Domain Models
# ---------------------------------------------------------------------------


class PersistentSubtask(BaseModel):
    """Subtask tracked inside the persistent execution plan."""

    id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    status: Literal["pending", "in_progress", "completed", "failed", "skipped"] = (
        "pending"
    )
    notes: str = ""


class ToolCallRecord(BaseModel):
    """Single tool invocation executed by the Executor role."""

    id: str = Field(min_length=1)
    tool_name: str = Field(min_length=1)
    arguments: dict[str, Any] = Field(default_factory=dict)
    status: Literal["success", "failed", "timeout", "retried"] = "success"
    output: str = ""
    duration_ms: int = Field(default=0, ge=0)
    attempt: int = Field(default=1, ge=1)
    error: str | None = None


class VerificationCheck(BaseModel):
    """Single verification assertion evaluated after execution."""

    name: str = Field(min_length=1)
    passed: bool
    detail: str


class MemoryEntry(BaseModel):
    """Persistent memory item accumulated across loop iterations."""

    id: str = Field(min_length=1)
    iteration: int = Field(ge=0)
    kind: Literal[
        "observation",
        "lesson",
        "user_guidance",
        "plan_change",
        "recovery",
    ]
    content: str = Field(min_length=1)
    ts: float


class PendingApproval(BaseModel):
    """Human-in-the-loop approval gate for medium/high-risk actions."""

    approval_id: str = Field(min_length=1)
    iteration: int = Field(ge=1)
    action_title: str = Field(min_length=1)
    action_detail: str = ""
    risk_level: Literal["medium", "high"] = "medium"
    status: Literal["pending", "approved", "rejected"] = "pending"
    comment: str = ""


class PersistentFaultInjection(BaseModel):
    """Fault injection rule scheduled for a specific iteration."""

    iteration: int = Field(ge=1)
    fault_type: PersistentFaultType
    detail: str = ""


class IterationRecord(BaseModel):
    """Complete immutable trace for one iteration of the persistent loop."""

    iteration: int = Field(ge=1)
    stages: list[PersistentStage] = Field(default_factory=list)
    plan_snapshot: list[PersistentSubtask] = Field(default_factory=list)
    action_summary: str = ""
    tool_calls: list[ToolCallRecord] = Field(default_factory=list)
    verification_passed: bool = False
    verification_checks: list[VerificationCheck] = Field(default_factory=list)
    verification_score: int = Field(default=0, ge=0, le=100)
    reflection: str = ""
    replan_summary: str = ""
    fault_recovered: dict[str, Any] | None = None
    checkpoint_id: str | None = None
    tokens_used: int = Field(default=0, ge=0)
    duration_ms: int = Field(default=0, ge=0)
    state_changes: list[str] = Field(default_factory=list)
    ts: float


class CheckpointSnapshot(BaseModel):
    """Summary metadata for a persisted SQLite Checkpoint."""

    checkpoint_id: str = Field(min_length=1)
    run_id: str = Field(min_length=1)
    iteration: int = Field(ge=0)
    stage: PersistentStage
    reason: str
    tokens_used: int = Field(default=0, ge=0)
    elapsed_ms: int = Field(default=0, ge=0)
    plan: list[PersistentSubtask] = Field(default_factory=list)
    memory_count: int = Field(default=0, ge=0)
    created_at: float


class PersistentRunConfig(BaseModel):
    """Budget, timeout, iteration, approval, and fault configuration."""

    goal: str = Field(min_length=1)
    preset_id: str | None = None
    max_duration_sec: int = Field(default=120, ge=1, le=3600)
    max_iterations: int = Field(default=6, ge=1, le=30)
    token_budget: int = Field(default=12000, ge=500, le=500000)
    speed: float = Field(default=2.0, ge=0.25, le=20.0)
    require_approval: bool = True
    inject_faults: list[PersistentFaultInjection] = Field(default_factory=list)
    mode: Literal["mock", "llm"] = "mock"


class PersistentRunState(BaseModel):
    """Full persisted state of a Persistent Execution Lab run."""

    run_id: str = Field(min_length=1)
    status: PersistentRunStatus = "idle"
    exit_reason: str = ""
    current_stage: PersistentStage = "goal"
    current_role: PersistentRole = "loop_controller"
    iteration: int = Field(default=0, ge=0)
    config: PersistentRunConfig
    plan: list[PersistentSubtask] = Field(default_factory=list)
    iterations: list[IterationRecord] = Field(default_factory=list)
    memory: list[MemoryEntry] = Field(default_factory=list)
    checkpoints: list[CheckpointSnapshot] = Field(default_factory=list)
    pending_approval: PendingApproval | None = None
    tokens_used: int = Field(default=0, ge=0)
    elapsed_ms: int = Field(default=0, ge=0)
    success_count: int = Field(default=0, ge=0)
    failure_count: int = Field(default=0, ge=0)
    retry_count: int = Field(default=0, ge=0)
    created_at: float
    updated_at: float


class PersistentEvent(BaseModel):
    """Monotonically sequenced real-time WebSocket event."""

    seq: int = Field(ge=1)
    run_id: str = Field(min_length=1)
    ts: float
    type: PersistentEventType
    stage: PersistentStage
    role: PersistentRole
    iteration: int = Field(default=0, ge=0)
    payload: dict[str, Any] = Field(default_factory=dict)


class PersistentPreset(BaseModel):
    """Built-in runnable long-horizon experiment scenario."""

    id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    category: str = Field(min_length=1)
    description: str = Field(min_length=1)
    goal: str = Field(min_length=1)
    recommended_config: PersistentRunConfig


# ---------------------------------------------------------------------------
# WebSocket Commands (Client -> Server, /ws/persistent)
# ---------------------------------------------------------------------------


class PersistentStartCommand(BaseModel):
    cmd: Literal["start"]
    config: PersistentRunConfig
    plan: list[PersistentSubtask] | None = None


class PersistentPauseCommand(BaseModel):
    cmd: Literal["pause"]


class PersistentResumeCommand(BaseModel):
    cmd: Literal["resume"]


class PersistentTerminateCommand(BaseModel):
    cmd: Literal["terminate"]
    reason: str = "用户主动终止长期任务"


class PersistentApproveCommand(BaseModel):
    cmd: Literal["approve"]
    approval_id: str | None = None
    comment: str = ""


class PersistentRejectCommand(BaseModel):
    cmd: Literal["reject"]
    approval_id: str | None = None
    comment: str = ""


class PersistentUpdatePlanCommand(BaseModel):
    cmd: Literal["update_plan"]
    plan: list[PersistentSubtask] = Field(min_length=1)


class PersistentInjectGuidanceCommand(BaseModel):
    cmd: Literal["inject_guidance"]
    content: str = Field(min_length=1)


class PersistentInjectFaultCommand(BaseModel):
    cmd: Literal["inject_fault"]
    fault_type: PersistentFaultType
    detail: str = ""


class PersistentRestoreCheckpointCommand(BaseModel):
    cmd: Literal["restore_checkpoint"]
    checkpoint_id: str = Field(min_length=1)
    resume_after_restore: bool = False


class PersistentResetCommand(BaseModel):
    cmd: Literal["reset"]


PersistentWsCommand = Annotated[
    PersistentStartCommand
    | PersistentPauseCommand
    | PersistentResumeCommand
    | PersistentTerminateCommand
    | PersistentApproveCommand
    | PersistentRejectCommand
    | PersistentUpdatePlanCommand
    | PersistentInjectGuidanceCommand
    | PersistentInjectFaultCommand
    | PersistentRestoreCheckpointCommand
    | PersistentResetCommand,
    Field(discriminator="cmd"),
]
