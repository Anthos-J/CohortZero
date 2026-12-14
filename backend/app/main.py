from __future__ import annotations

import io
import json
import logging
import re
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image, UnidentifiedImageError

from .config import settings
from .database import (
    append_focus_group_exchange,
    create_simulation_record,
    get_db_health,
    get_persona_context_db,
    get_report_chat_history,
    get_simulation_detail_db,
    get_simulation_row,
    init_db,
    list_simulations_db,
    list_what_if_runs,
    update_simulation_calibration,
    utc_now_iso,
)
from .ml_loader import load_brain_models, run_smoke_prediction
from .schemas import (
    CalibrationRequest,
    CalibrationResponse,
    FocusGroupChatRequest,
    FocusGroupChatResponse,
    ReportChatRequest,
    SimulationCreateResponse,
    SimulationListItem,
    WhatIfRequest,
)
from .services.llm_service import (
    generate_focus_group_reply,
    get_llm_routing_status,
    get_reasoning_mode,
    get_reasoning_provider,
)
from .services.report_agent import answer_report_chat
from .services.simulation_runner import subscribe_simulation_stream
from .services.what_if_service import run_what_if_experiment


logger = logging.getLogger("cohortzero.api")


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    load_brain_models()
    yield


app = FastAPI(
    title="CohortZero API",
    version="0.3.0",
    description="Hybrid ML + DL + GenAI Synthetic Market Simulator Backend",
    lifespan=lifespan,
)

allowed_origins = list(
    {
        settings.frontend_origin,
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    }
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

settings.uploads_dir.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=str(settings.uploads_dir)), name="uploads")


async def _save_uploaded_image(
    upload: UploadFile | None,
    sim_id: str,
    variant: str,
) -> tuple[str | None, str | None]:
    """Validate and save an uploaded creative image under backend/uploads/."""
    if upload is None or not upload.filename:
        return None, None

    raw_bytes = await upload.read()
    if not raw_bytes:
        return None, None

    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            img.verify()
        with Image.open(io.BytesIO(raw_bytes)) as img:
            fmt = (img.format or "PNG").lower()
    except (UnidentifiedImageError, OSError) as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Uploaded image for Variant {variant} is not a valid image file.",
        ) from exc

    ext = "jpg" if fmt == "jpeg" else fmt
    if ext not in ("png", "jpg", "webp", "gif", "bmp"):
        ext = "png"

    stem = re.sub(r"[^a-zA-Z0-9_-]", "", Path(upload.filename).stem)[:32] or "creative"
    filename = f"{sim_id}_{variant.lower()}_{stem}.{ext}"
    dest = settings.uploads_dir / filename
    dest.write_bytes(raw_bytes)
    return str(dest), f"/uploads/{filename}"


@app.get("/api/health")
def health_check():
    loaded = load_brain_models()
    return {
        "status": "ok",
        "service": "cohortzero-backend",
        "model_version": loaded.version,
        "feature_count": len(loaded.features),
        "reasoning_mode": get_reasoning_mode(),
        "reasoning_provider": get_reasoning_provider(),
        "llm_routing": get_llm_routing_status(),
        "database": get_db_health(),
    }


@app.get("/api/health/models")
def health_models():
    models_status = run_smoke_prediction()
    brain_1 = models_status.get("brain_1_xgboost", {})
    return {
        "status": "ok",
        "ml_models_dir": str(settings.ml_models_dir),
        "model_version": brain_1.get("model_version", "v2_ad_native"),
        "feature_count": brain_1.get("feature_count", 8),
        "reasoning_mode": get_reasoning_mode(),
        "reasoning_provider": get_reasoning_provider(),
        "llm_routing": get_llm_routing_status(),
        "database": get_db_health(),
        "models": models_status,
    }


@app.post("/api/simulations", response_model=SimulationCreateResponse, status_code=201)
async def create_simulation(
    title: str | None = Form(default=None),
    mode: str = Form(default="single"),
    product_category: int = Form(default=0),
    age_min: int = Form(default=20),
    age_max: int = Form(default=45),
    gender_mix: str = Form(default="balanced"),
    income_tier: str = Form(default="mixed"),
    currency: str = Form(default="INR"),
    skepticism: str = Form(default="realistic"),
    crowd_size: int = Form(default=75),
    brand_familiarity_override: str | None = Form(default=None),
    ad_a_headline: str = Form(...),
    ad_a_copy: str = Form(default=""),
    ad_a_price: float = Form(default=1999.0),
    ad_a_discount_percent: float = Form(default=15.0),
    ad_a_competitor_context: str = Form(default=""),
    ad_a_image: UploadFile | None = File(default=None),
    ad_b_headline: str | None = Form(default=None),
    ad_b_copy: str | None = Form(default=None),
    ad_b_price: float | None = Form(default=None),
    ad_b_discount_percent: float | None = Form(default=None),
    ad_b_competitor_context: str | None = Form(default=None),
    ad_b_image: UploadFile | None = File(default=None),
):
    norm_mode = mode.strip().lower()
    if norm_mode not in ("single", "ab"):
        raise HTTPException(status_code=400, detail="mode must be 'single' or 'ab'")

    if not ad_a_headline.strip():
        raise HTTPException(status_code=400, detail="ad_a_headline is required")

    if norm_mode == "ab" and (not ad_b_headline or not ad_b_headline.strip()):
        raise HTTPException(
            status_code=400, detail="ad_b_headline is required for A/B Battle mode"
        )

    norm_brand_override = (brand_familiarity_override or "").strip().lower() or None
    if norm_brand_override and norm_brand_override not in (
        "auto",
        "unknown",
        "emerging",
        "established",
    ):
        raise HTTPException(
            status_code=400,
            detail="brand_familiarity_override must be 'auto', 'unknown', 'emerging', or 'established'",
        )

    sim_id = f"sim_{uuid.uuid4().hex[:12]}"
    created_at = utc_now_iso()
    reasoning_mode = get_reasoning_mode()
    reasoning_provider = get_reasoning_provider()

    img_a_path, img_a_url = await _save_uploaded_image(ad_a_image, sim_id, "A")
    ad_a = {
        "variant": "A",
        "headline": ad_a_headline.strip(),
        "copy": ad_a_copy.strip(),
        "price": float(ad_a_price),
        "discount_percent": max(0.0, min(80.0, float(ad_a_discount_percent))),
        "competitor_context": ad_a_competitor_context.strip(),
        "image_path": img_a_path,
        "image_url": img_a_url,
    }

    ad_b: dict[str, Any] | None = None
    if norm_mode == "ab":
        img_b_path, img_b_url = await _save_uploaded_image(ad_b_image, sim_id, "B")
        ad_b = {
            "variant": "B",
            "headline": (ad_b_headline or "").strip(),
            "copy": (ad_b_copy if ad_b_copy is not None else ad_a_copy).strip(),
            "price": float(ad_b_price if ad_b_price is not None else ad_a_price),
            "discount_percent": max(
                0.0,
                min(
                    80.0,
                    float(
                        ad_b_discount_percent
                        if ad_b_discount_percent is not None
                        else ad_a_discount_percent
                    ),
                ),
            ),
            "competitor_context": (
                ad_b_competitor_context
                if ad_b_competitor_context is not None
                else ad_a_competitor_context
            ).strip(),
            "image_path": img_b_path,
            "image_url": img_b_url,
        }

    clamped_crowd = max(10, min(200, int(crowd_size)))
    clamped_cat = max(0, min(4, int(product_category)))
    low_age = max(18, min(70, int(min(age_min, age_max))))
    high_age = max(low_age, min(70, int(max(age_min, age_max))))
    sim_title = (title or "").strip() or (
        f"{ad_a['headline'][:42]} vs {ad_b['headline'][:42]}"
        if ad_b
        else ad_a["headline"][:64]
    )

    create_simulation_record(
        {
            "id": sim_id,
            "title": sim_title,
            "mode": norm_mode,
            "status": "pending",
            "product_category": clamped_cat,
            "age_min": low_age,
            "age_max": high_age,
            "gender_mix": gender_mix.strip().lower(),
            "income_tier": income_tier.strip().lower(),
            "currency": currency.strip().upper() or "INR",
            "skepticism": skepticism.strip().lower() or "realistic",
            "crowd_size": clamped_crowd,
            "brand_familiarity_override": norm_brand_override,
            "ad_a": ad_a,
            "ad_b": ad_b,
            "reasoning_mode": reasoning_mode,
            "reasoning_provider": reasoning_provider,
            "created_at": created_at,
        }
    )

    return SimulationCreateResponse(
        simulation_id=sim_id,
        title=sim_title,
        mode=norm_mode,  # type: ignore[arg-type]
        status="pending",
        crowd_size=clamped_crowd,
        reasoning_mode=reasoning_mode,
        reasoning_provider=reasoning_provider,
        created_at=created_at,
    )


@app.get("/api/simulations/{simulation_id}/stream")
async def stream_simulation(simulation_id: str):
    row = get_simulation_row(simulation_id)
    if not row:
        raise HTTPException(status_code=404, detail="Simulation not found")
    return StreamingResponse(
        subscribe_simulation_stream(simulation_id),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/api/simulations", response_model=list[SimulationListItem])
def list_simulations():
    return list_simulations_db(limit=50)


@app.get("/api/simulations/{simulation_id}")
def get_simulation(simulation_id: str):
    detail = get_simulation_detail_db(simulation_id)
    if not detail:
        raise HTTPException(status_code=404, detail="Simulation not found")
    return detail


@app.post(
    "/api/simulations/{simulation_id}/personas/{persona_id}/chat",
    response_model=FocusGroupChatResponse,
)
async def focus_group_chat(
    simulation_id: str,
    persona_id: str,
    payload: FocusGroupChatRequest,
):
    row = get_simulation_row(simulation_id)
    if not row:
        raise HTTPException(status_code=404, detail="Simulation not found")

    ctx = get_persona_context_db(simulation_id, persona_id)
    if not ctx:
        raise HTTPException(status_code=404, detail="Persona not found in simulation")

    sim_context = {
        "id": row["id"],
        "currency": row["currency"],
        "ad_a": json.loads(row["ad_a_json"]),
        "ad_b": json.loads(row["ad_b_json"]) if row["ad_b_json"] else None,
    }

    reply, mode_used, provider_used = await generate_focus_group_reply(
        simulation=sim_context,
        persona=ctx["persona"],
        responses=ctx["responses"],
        history=ctx["messages"],
        user_message=payload.message.strip(),
    )
    messages = append_focus_group_exchange(
        simulation_id,
        persona_id,
        payload.message.strip(),
        reply,
    )
    return FocusGroupChatResponse(
        simulation_id=simulation_id,
        persona_id=persona_id,
        reply=reply,
        reasoning_mode=mode_used,
        reasoning_provider=provider_used,
        messages=messages,  # type: ignore[arg-type]
    )


@app.patch(
    "/api/simulations/{simulation_id}/calibration",
    response_model=CalibrationResponse,
)
def calibrate_simulation(simulation_id: str, payload: CalibrationRequest):
    updated = update_simulation_calibration(
        simulation_id,
        actual_ctr=payload.actual_ctr,
        actual_roas=payload.actual_roas,
        actual_notes=payload.actual_notes,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Simulation not found")
    return CalibrationResponse(**updated)


@app.post("/api/simulations/{simulation_id}/what-if")
async def create_what_if(simulation_id: str, payload: WhatIfRequest):
    try:
        return await run_what_if_experiment(simulation_id, payload)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("What-If failed for %s: %s", simulation_id, exc)
        raise HTTPException(
            status_code=500,
            detail=f"What-If execution failed: {exc}",
        ) from exc


@app.get("/api/simulations/{simulation_id}/what-if")
def get_what_if_history(simulation_id: str):
    row = get_simulation_row(simulation_id)
    if not row:
        raise HTTPException(status_code=404, detail="Simulation not found")
    return list_what_if_runs(simulation_id)


@app.post("/api/simulations/{simulation_id}/report-chat")
async def post_report_chat(simulation_id: str, payload: ReportChatRequest):
    try:
        return await answer_report_chat(simulation_id, payload.message.strip())
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/simulations/{simulation_id}/report-chat")
def get_report_chat(simulation_id: str):
    row = get_simulation_row(simulation_id)
    if not row:
        raise HTTPException(status_code=404, detail="Simulation not found")
    return get_report_chat_history(simulation_id)
