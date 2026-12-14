from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator


class AdVariantInput(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    variant: Literal["A", "B"]
    headline: str
    ad_copy: str = Field(default="", alias="copy")
    price: float = 1999.0
    discount_percent: float = 0.0
    competitor_context: str = ""
    image_path: str | None = None
    image_url: str | None = None


class CompetitorBenchmark(BaseModel):
    name: str
    price_range: str
    note: str = ""


class GroundingSource(BaseModel):
    title: str
    url: str


class AdIntel(BaseModel):
    brand_name: str = "Unknown D2C Brand"
    brand_tier: Literal["unknown", "emerging", "established"] = "unknown"
    detected_category: str = "Consumer Goods"
    market_avg_price: float = 0.0
    currency: Literal["INR", "USD"] = "INR"
    price_positioning: Literal["budget", "fair", "premium", "overpriced"] = "fair"
    competitor_benchmarks: list[CompetitorBenchmark] = Field(default_factory=list)
    detected_trust_signals: list[str] = Field(default_factory=list)
    missing_trust_signals: list[str] = Field(default_factory=list)
    analyst_summary: str = ""
    grounding_sources: list[GroundingSource] = Field(default_factory=list)
    source_mode: Literal["gemini_search", "groq_text_fallback", "local_heuristic"] = (
        "local_heuristic"
    )


class SimulationCreateResponse(BaseModel):
    simulation_id: str
    title: str
    mode: Literal["single", "ab"]
    status: str
    crowd_size: int
    reasoning_mode: str
    reasoning_provider: str = "local_ml"
    created_at: str


class FocusGroupChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)


class FocusGroupMessageOut(BaseModel):
    id: int
    role: Literal["user", "assistant"]
    content: str
    created_at: str


class FocusGroupChatResponse(BaseModel):
    simulation_id: str
    persona_id: str
    reply: str
    reasoning_mode: str
    reasoning_provider: str = "local_ml"
    messages: list[FocusGroupMessageOut]


class CalibrationRequest(BaseModel):
    actual_ctr: float | None = Field(default=None, ge=0.0, le=100.0)
    actual_roas: float | None = Field(default=None, ge=0.0, le=1000.0)
    actual_notes: str | None = Field(default=None, max_length=2000)


class CalibrationResponse(BaseModel):
    simulation_id: str
    actual_ctr: float | None
    actual_roas: float | None
    actual_notes: str | None
    predicted_ctr: float | None = None
    ctr_delta: float | None = None


class SimulationListItem(BaseModel):
    id: str
    title: str
    mode: str
    status: str
    product_category: int
    currency: str
    skepticism: str
    crowd_size: int
    reasoning_mode: str
    reasoning_provider: str | None = None
    summary: dict[str, Any] | None = None
    actual_ctr: float | None = None
    actual_roas: float | None = None
    created_at: str
    completed_at: str | None = None


class WhatIfRequest(BaseModel):
    variant: Literal["A", "B"] = "A"
    new_price: float | None = Field(default=None, gt=0.0)
    new_discount_pct: float | None = Field(default=None, ge=0.0, le=90.0)
    added_trust_signals: list[str] = Field(default_factory=list)
    new_headline: str | None = None
    brand_tier_override: Literal["unknown", "emerging", "established"] | None = None
    shock_prompt: str | None = Field(default=None, max_length=1000)

    @field_validator("brand_tier_override", mode="before")
    @classmethod
    def _normalize_brand_tier(cls, v: Any) -> str | None:
        if v is None:
            return None
        cleaned = str(v).strip().lower()
        if cleaned in ("", "keep", "auto", "none", "null"):
            return None
        return cleaned

    @field_validator("added_trust_signals", mode="before")
    @classmethod
    def _normalize_trust_signals(cls, v: Any) -> list[str]:
        if not v:
            return []
        return [str(item).strip() for item in v if item is not None and str(item).strip()]


class ReportChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)
