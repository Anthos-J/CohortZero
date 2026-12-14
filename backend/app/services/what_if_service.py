from __future__ import annotations

import asyncio
import json
import uuid
from typing import Any

from ..database import (
    get_simulation_detail_db,
    save_what_if_run,
    utc_now_iso,
)
from ..schemas import WhatIfRequest
from .ad_analyst import reposition_ad_intel_for_what_if
from .llm_service import (
    BatchCallStats,
    generate_what_if_reactions_batched,
    get_reasoning_provider,
)
from .ml_pipeline import (
    cluster_objections,
    compute_ssr_and_blend,
    compute_visual_appeal_score,
    evaluate_cohort_quantitative_prior,
)
from .persona_factory import (
    apply_brand_tier_override_to_personas,
    compute_persona_brand_familiarity,
    format_price,
)

_VERDICT_RANK = {"IGNORE": 0, "CLICK": 1, "BUY": 2}


def _summarize_verdicts(items: list[dict[str, Any]]) -> dict[str, Any]:
    n = max(1, len(items))
    buy = sum(1 for r in items if r["verdict"] == "BUY")
    click = sum(1 for r in items if r["verdict"] == "CLICK")
    ignore = sum(1 for r in items if r["verdict"] == "IGNORE")
    avg_prob = round(sum(float(r["adjusted_prob"]) for r in items) / n, 2)
    return {
        "total": len(items),
        "buy_count": buy,
        "click_count": click,
        "ignore_count": ignore,
        "buy_pct": round((buy / n) * 100.0, 1),
        "click_pct": round((click / n) * 100.0, 1),
        "ignore_pct": round((ignore / n) * 100.0, 1),
        "avg_buy_prob": avg_prob,
    }


async def run_what_if_experiment(
    simulation_id: str,
    payload: WhatIfRequest,
) -> dict[str, Any]:
    """
    God's-Eye What-If Injection:
    Re-simulates the exact saved cohort under modified price/discount/trust/headline/shock.
    """
    detail = get_simulation_detail_db(simulation_id)
    if not detail:
        raise KeyError("Simulation not found")
    if detail["status"] != "completed":
        raise ValueError("Simulation must be completed before running What-If analysis")

    variant = payload.variant
    base_ad = detail["ad_b"] if (variant == "B" and detail.get("ad_b")) else detail["ad_a"]
    if base_ad is None:
        raise ValueError(f"Variant {variant} does not exist on this simulation")

    personas_saved = detail["personas"]
    if not personas_saved:
        raise ValueError("No saved personas found for simulation")

    # Gather baseline Round 1 responses for the requested variant
    before_by_id: dict[str, dict[str, Any]] = {}
    for p in personas_saved:
        r1 = next(
            (r for r in p["responses"] if r["variant"] == variant and r["round"] == 1),
            None,
        )
        if r1 is None:
            r1 = next((r for r in p["responses"] if r["variant"] == variant), None)
        if r1 is not None:
            before_by_id[p["id"]] = r1

    before_list = [before_by_id[p["id"]] for p in personas_saved if p["id"] in before_by_id]
    before_summary = _summarize_verdicts(before_list)

    # Apply brand_tier_override if requested without changing who the personas are
    personas_after = apply_brand_tier_override_to_personas(
        personas_saved,
        payload.brand_tier_override
        if payload.brand_tier_override and payload.brand_tier_override != "auto"
        else None,
    )

    ad_after = dict(base_ad)
    ad_after["price"] = float(
        payload.new_price
        if payload.new_price is not None
        else (ad_after.get("price") or 1999.0)
    )
    ad_after["discount_percent"] = float(
        payload.new_discount_pct
        if payload.new_discount_pct is not None
        else (ad_after.get("discount_percent") or 0.0)
    )
    if payload.new_headline and payload.new_headline.strip():
        ad_after["headline"] = payload.new_headline.strip()
    else:
        ad_after["headline"] = str(ad_after.get("headline") or detail.get("title") or "Ad Variant")

    effective_price_after = float(ad_after["price"]) * (
        1.0 - float(ad_after["discount_percent"]) / 100.0
    )

    ad_intel_root = detail.get("ad_intel") or {}
    base_intel = (
        (ad_intel_root.get("by_variant") or {}).get(variant)
        or ad_intel_root.get("primary")
        or {}
    )
    if not isinstance(base_intel, dict):
        base_intel = {}
    intel_after = reposition_ad_intel_for_what_if(
        base_intel,
        new_effective_price=effective_price_after,
        added_trust_signals=payload.added_trust_signals,
        brand_tier_override=payload.brand_tier_override,
    )

    clip_root = detail.get("clip_results") or {}
    clip_v = clip_root.get(variant) or {}
    visual_modifier = float(clip_v.get("visual_modifier") or 0.0)
    if clip_v.get("visual_appeal_score") is not None:
        visual_appeal_score = float(clip_v["visual_appeal_score"])
    elif clip_v.get("analyzed"):
        visual_appeal_score = compute_visual_appeal_score(clip_v.get("vibes"))
    else:
        visual_appeal_score = 0.50
    top_vibe = str(clip_v.get("top_vibe") or "text-only creative")

    # Backfill brand_familiarity for pre-V2 personas loaded from SQLite when no override was passed
    active_tier = str(intel_after.get("brand_tier") or "unknown").lower()
    for p in personas_after:
        if p.get("brand_familiarity") is None:
            warm_flag = int(p.get("brand_trust_flag") or p.get("loyalty_program") or 0)
            p["brand_familiarity"] = compute_persona_brand_familiarity(
                active_tier, warm_flag, str(p["id"])
            )

    # Build human-readable description of what changed
    currency = detail.get("currency") or "INR"
    change_parts: list[str] = []
    if payload.new_price is not None:
        change_parts.append(f"listed price updated to {format_price(payload.new_price, currency)}")
    if payload.new_discount_pct is not None:
        change_parts.append(f"{payload.new_discount_pct:.0f}% discount applied")
    if payload.added_trust_signals:
        change_parts.append(f"added trust guarantees: {', '.join(payload.added_trust_signals)}")
    if payload.new_headline and payload.new_headline.strip():
        change_parts.append(f"new headline: \"{payload.new_headline.strip()}\"")
    if payload.brand_tier_override:
        change_parts.append(f"brand familiarity shifted to {payload.brand_tier_override}")
    if payload.shock_prompt and payload.shock_prompt.strip():
        change_parts.append(payload.shock_prompt.strip())
    what_if_desc = "; ".join(change_parts) or "offer and trust terms improved"

    # Recompute Stage 3 quantitative prior via Brain #1 V2 Ad-Native XGBoost
    quant_res = await asyncio.to_thread(
        evaluate_cohort_quantitative_prior,
        personas=personas_after,
        price=float(ad_after["price"]),
        discount_percent=float(ad_after["discount_percent"]),
        visual_modifier=visual_modifier,
        skepticism=detail.get("skepticism") or "realistic",
        ad_intel=intel_after,
        visual_appeal_score=visual_appeal_score,
    )

    stats = BatchCallStats()
    provider = get_reasoning_provider()
    reactions = await generate_what_if_reactions_batched(
        personas=personas_after,
        evaluations_after=quant_res["evaluations"],
        before_map=before_by_id,
        ad_after=ad_after,
        ad_intel_after=intel_after,
        currency=currency,
        what_if_desc=what_if_desc,
        top_vibe=top_vibe,
        stats=stats,
    )

    blended_after, ssr_meta = await compute_ssr_and_blend(
        personas=personas_after,
        quant_evals=quant_res["evaluations"],
        monologues_by_id=reactions,
        reasoning_provider=provider,
    )

    after_summary = _summarize_verdicts(blended_after)
    deltas = {
        "buy_rate_delta": round(after_summary["buy_pct"] - before_summary["buy_pct"], 1),
        "click_rate_delta": round(after_summary["click_pct"] - before_summary["click_pct"], 1),
        "ignore_rate_delta": round(after_summary["ignore_pct"] - before_summary["ignore_pct"], 1),
        "avg_prob_delta": round(after_summary["avg_buy_prob"] - before_summary["avg_buy_prob"], 2),
        "net_conversions": after_summary["buy_count"] - before_summary["buy_count"],
    }

    persona_by_id = {p["id"]: p for p in personas_after}
    converted_personas: list[dict[str, Any]] = []
    objection_comments: list[str] = []

    for ev in blended_after:
        pid = ev["persona_id"]
        p = persona_by_id[pid]
        prev = before_by_id.get(pid)
        monologue = reactions.get(pid, "")
        if ev["verdict"] in ("IGNORE", "CLICK"):
            objection_comments.append(monologue)
        if prev and _VERDICT_RANK[ev["verdict"]] > _VERDICT_RANK[prev["verdict"]]:
            converted_personas.append(
                {
                    "persona_id": pid,
                    "name": p["name"],
                    "city": p["city"],
                    "age": p["age"],
                    "archetype": p["archetype"],
                    "old_verdict": prev["verdict"],
                    "new_verdict": ev["verdict"],
                    "old_prob": prev["adjusted_prob"],
                    "new_prob": ev["adjusted_prob"],
                    "monologue": monologue,
                }
            )

    updated_clusters = await cluster_objections(objection_comments)

    run_id = f"wif_{uuid.uuid4().hex[:10]}"
    created_at = utc_now_iso()
    record = {
        "what_if_id": run_id,
        "simulation_id": simulation_id,
        "variant": variant,
        "request": payload.model_dump(),
        "before": before_summary,
        "after": after_summary,
        "deltas": deltas,
        "converted_personas": converted_personas,
        "updated_objection_clusters": updated_clusters,
        "ssr_meta": ssr_meta,
        "batch_stats": stats.to_dict(),
        "provider": provider,
        "created_at": created_at,
    }
    save_what_if_run(record)
    return record
