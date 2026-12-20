"""FastAPI entrypoint for Agent Orchestration Lab backend."""

from __future__ import annotations

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from app.mock.planner import decompose_goal_async
from app.mock.presets import get_presets
from app.persistent.router import router as persistent_router
from app.providers.registry import (
    get_active_mode,
    get_default_agents,
    get_default_models,
    get_provider_statuses,
)
from app.schemas import (
    AgentSpec,
    DecomposeRequest,
    HealthResponse,
    ModelSpec,
    Plan,
    PresetScenario,
)
from app.ws import router as ws_router

app = FastAPI(
    title="Agent Orchestration Lab API",
    version="0.1.0",
    description="FastAPI + LangGraph orchestration engine with deterministic Mock & OpenAI-compatible multi-model routing.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(ws_router)
app.include_router(persistent_router)


@app.get("/api/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    """Return service status, active mode (mock/llm), and provider readiness."""
    return HealthResponse(
        status="ok",
        mode=get_active_mode(),
        providers=get_provider_statuses(),
    )


@app.post("/api/decompose", response_model=Plan)
async def decompose(request: DecomposeRequest) -> Plan:
    """Decompose a complex goal into a validated, acyclic, routed DAG Plan."""
    try:
        plan, _note = await decompose_goal_async(
            request.goal,
            mode=request.mode,
            seed=request.seed,
            routing_policy=request.routing_policy,
        )
        return plan
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.get("/api/models", response_model=list[ModelSpec])
async def list_models() -> list[ModelSpec]:
    """Return the model registry (Mock + OpenAI-compatible presets, no secrets)."""
    return get_default_models()


@app.get("/api/agents", response_model=list[AgentSpec])
async def list_agents() -> list[AgentSpec]:
    """Return the default worker agent specifications."""
    return get_default_agents()


@app.get("/api/presets", response_model=list[PresetScenario])
async def list_presets() -> list[PresetScenario]:
    """Return curated complex task presets with routed Mock plans."""
    return get_presets()
