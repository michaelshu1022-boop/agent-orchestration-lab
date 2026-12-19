"""Default Agent specifications and Model Registry.

API keys are read strictly from backend environment variables and are never
serialized into responses, logs, or frontend bundles.
"""

from __future__ import annotations

import os
from typing import Literal

from app.schemas import AgentSpec, ModelSpec, ProviderStatus

DEFAULT_OPENROUTER_MODEL = "meta-llama/llama-3.3-70b-instruct:free"
DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile"
DEFAULT_GEMINI_MODEL = "gemini-2.0-flash"


def _has_env_key(env_name: str) -> bool:
    return bool(os.getenv(env_name, "").strip())


def get_api_key_for_model(model: ModelSpec) -> str | None:
    """Read provider API key from environment without exposing it."""
    if not model.env_key:
        return None
    value = os.getenv(model.env_key, "").strip()
    return value or None


def get_default_agents() -> list[AgentSpec]:
    """Return the five core worker agents for orchestration experiments."""
    all_models = [
        "mock-fast",
        "mock-balanced",
        "mock-strong",
        "openrouter-free",
        "groq-llama",
        "gemini-flash",
    ]
    return [
        AgentSpec(
            id="research",
            name="Research Agent",
            role="信息调研、竞品收集与背景事实整理",
            enabled=True,
            preferred_task_types=["research", "planning"],
            allowed_models=all_models,
        ),
        AgentSpec(
            id="coder",
            name="Coder Agent",
            role="系统架构设计、模块编码与接口实现",
            enabled=True,
            preferred_task_types=["code", "review"],
            allowed_models=[
                "mock-strong",
                "mock-balanced",
                "mock-fast",
                "openrouter-free",
                "groq-llama",
                "gemini-flash",
            ],
        ),
        AgentSpec(
            id="analyst",
            name="Analyst Agent",
            role="定量分析、风险评估与指标拆解",
            enabled=True,
            preferred_task_types=["analysis", "research"],
            allowed_models=all_models,
        ),
        AgentSpec(
            id="writer",
            name="Writer Agent",
            role="结构化文档撰写、方案整合与结论呈现",
            enabled=True,
            preferred_task_types=["writing", "planning"],
            allowed_models=all_models,
        ),
        AgentSpec(
            id="critic",
            name="Critic Agent",
            role="质量审查、逻辑一致性检验与缺陷修正",
            enabled=True,
            preferred_task_types=["review", "analysis"],
            allowed_models=[
                "mock-strong",
                "mock-balanced",
                "mock-fast",
                "openrouter-free",
                "gemini-flash",
            ],
        ),
    ]


def get_default_models() -> list[ModelSpec]:
    """Return deterministic Mock models plus free-tier OpenAI-compatible presets.

    All unit costs and context windows are explicitly marked as editable examples.
    """
    openrouter_model = (
        os.getenv("OPENROUTER_MODEL", "").strip() or DEFAULT_OPENROUTER_MODEL
    )
    groq_model = os.getenv("GROQ_MODEL", "").strip() or DEFAULT_GROQ_MODEL
    gemini_model = os.getenv("GEMINI_MODEL", "").strip() or DEFAULT_GEMINI_MODEL

    return [
        ModelSpec(
            id="mock-fast",
            name="Mock Fast (轻量模拟)",
            provider="mock",
            tier="fast",
            speed_score=95,
            quality_score=72,
            input_cost_per_1k_usd=0.0002,
            output_cost_per_1k_usd=0.0006,
            context_window=32000,
            requires_key=False,
            configured=True,
            is_example_pricing=True,
            price_note="示例配置，可修改",
        ),
        ModelSpec(
            id="mock-balanced",
            name="Mock Balanced (均衡模拟)",
            provider="mock",
            tier="balanced",
            speed_score=78,
            quality_score=86,
            input_cost_per_1k_usd=0.0012,
            output_cost_per_1k_usd=0.0036,
            context_window=128000,
            requires_key=False,
            configured=True,
            is_example_pricing=True,
            price_note="示例配置，可修改",
        ),
        ModelSpec(
            id="mock-strong",
            name="Mock Strong (高质模拟)",
            provider="mock",
            tier="strong",
            speed_score=58,
            quality_score=96,
            input_cost_per_1k_usd=0.0045,
            output_cost_per_1k_usd=0.0135,
            context_window=200000,
            requires_key=False,
            configured=True,
            is_example_pricing=True,
            price_note="示例配置，可修改",
        ),
        ModelSpec(
            id="openrouter-free",
            name=f"OpenRouter Free ({openrouter_model.split('/')[-1]})",
            provider="openrouter",
            tier="balanced",
            speed_score=74,
            quality_score=87,
            input_cost_per_1k_usd=0.0,
            output_cost_per_1k_usd=0.0,
            context_window=131072,
            requires_key=True,
            configured=_has_env_key("OPENROUTER_API_KEY"),
            is_example_pricing=True,
            price_note="示例配置，可修改（免费额度受提供方限流约束）",
            base_url="https://openrouter.ai/api/v1",
            api_model=openrouter_model,
            env_key="OPENROUTER_API_KEY",
        ),
        ModelSpec(
            id="groq-llama",
            name=f"Groq ({groq_model})",
            provider="groq",
            tier="fast",
            speed_score=94,
            quality_score=85,
            input_cost_per_1k_usd=0.00059,
            output_cost_per_1k_usd=0.00079,
            context_window=128000,
            requires_key=True,
            configured=_has_env_key("GROQ_API_KEY"),
            is_example_pricing=True,
            price_note="示例配置，可修改",
            base_url="https://api.groq.com/openai/v1",
            api_model=groq_model,
            env_key="GROQ_API_KEY",
        ),
        ModelSpec(
            id="gemini-flash",
            name=f"Google Gemini ({gemini_model})",
            provider="gemini",
            tier="balanced",
            speed_score=88,
            quality_score=90,
            input_cost_per_1k_usd=0.0001,
            output_cost_per_1k_usd=0.0004,
            context_window=1048576,
            requires_key=True,
            configured=_has_env_key("GEMINI_API_KEY"),
            is_example_pricing=True,
            price_note="示例配置，可修改",
            base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
            api_model=gemini_model,
            env_key="GEMINI_API_KEY",
        ),
    ]


def get_provider_statuses() -> list[ProviderStatus]:
    """Return provider configuration summary (never includes secret values)."""
    return [
        ProviderStatus(
            id="mock",
            name="Deterministic Mock Engine",
            configured=True,
            base_url=None,
            default_model="mock-balanced",
        ),
        ProviderStatus(
            id="openrouter",
            name="OpenRouter (OpenAI-Compatible)",
            configured=_has_env_key("OPENROUTER_API_KEY"),
            base_url="https://openrouter.ai/api/v1",
            default_model=os.getenv("OPENROUTER_MODEL", "").strip()
            or DEFAULT_OPENROUTER_MODEL,
        ),
        ProviderStatus(
            id="groq",
            name="Groq (OpenAI-Compatible)",
            configured=_has_env_key("GROQ_API_KEY"),
            base_url="https://api.groq.com/openai/v1",
            default_model=os.getenv("GROQ_MODEL", "").strip() or DEFAULT_GROQ_MODEL,
        ),
        ProviderStatus(
            id="gemini",
            name="Google Gemini (OpenAI-Compatible)",
            configured=_has_env_key("GEMINI_API_KEY"),
            base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
            default_model=os.getenv("GEMINI_MODEL", "").strip()
            or DEFAULT_GEMINI_MODEL,
        ),
    ]


def get_active_mode() -> Literal["mock", "llm"]:
    """Return ``llm`` if at least one external provider key is set, else ``mock``."""
    statuses = get_provider_statuses()
    if any(p.configured and p.id != "mock" for p in statuses):
        return "llm"
    return "mock"
