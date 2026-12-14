from __future__ import annotations

import json
from typing import Any

from ..database import (
    append_report_chat_exchange,
    get_report_chat_history,
    get_simulation_detail_db,
)
from .llm_service import _strip_thinking_and_fences, call_crowd_llm
from .persona_factory import CATEGORY_LABELS, format_price


def _build_ground_truth_packet(detail: dict[str, Any]) -> dict[str, Any]:
    summary = detail.get("summary") or {}
    winner = summary.get("winner_variant", "A")
    variants_summary = summary.get("variants") or {}
    win_stats = variants_summary.get(winner) or variants_summary.get("A") or {}
    ad_intel = detail.get("ad_intel") or {}
    clusters_root = detail.get("clusters") or {}
    hot_root = detail.get("hot_comments") or {}
    clip_root = detail.get("clip_results") or {}

    # Sample verbatim quotes per verdict for winner variant
    sample_quotes: dict[str, list[dict[str, Any]]] = {"BUY": [], "CLICK": [], "IGNORE": []}
    for p in detail.get("personas", []):
        r1 = next(
            (r for r in p["responses"] if r["variant"] == winner and r["round"] == 1),
            None,
        )
        if not r1:
            continue
        v = r1["verdict"]
        if len(sample_quotes.get(v, [])) < 3:
            sample_quotes[v].append(
                {
                    "name": p["name"],
                    "city": p["city"],
                    "age": p["age"],
                    "budget": p.get("monthly_disposable_budget"),
                    "prob": r1["adjusted_prob"],
                    "quote": r1["monologue"],
                }
            )

    what_if_summaries = [
        {
            "what_if_id": w["what_if_id"],
            "variant": w["variant"],
            "request": w["request"],
            "deltas": w["deltas"],
            "after": w["after"],
        }
        for w in (detail.get("what_if_runs") or [])[:4]
    ]

    return {
        "simulation_id": detail["id"],
        "title": detail["title"],
        "mode": detail["mode"],
        "category": CATEGORY_LABELS.get(int(detail["product_category"]), "Consumer Goods"),
        "currency": detail["currency"],
        "crowd_size": detail["crowd_size"],
        "skepticism": detail["skepticism"],
        "winner_variant": winner,
        "ad_a": {k: v for k, v in detail["ad_a"].items() if k != "image_path"},
        "ad_b": (
            {k: v for k, v in detail["ad_b"].items() if k != "image_path"}
            if detail.get("ad_b")
            else None
        ),
        "ad_intel": ad_intel.get("by_variant") or ad_intel.get("primary"),
        "clip_results": {
            k: {
                "analyzed": v.get("analyzed"),
                "visual_modifier": v.get("visual_modifier"),
                "top_vibe": v.get("top_vibe"),
                "vibes": v.get("vibes"),
            }
            for k, v in clip_root.items()
        },
        "variant_metrics": {
            v_key: {
                "buy_count": vs.get("buy_count"),
                "click_count": vs.get("click_count"),
                "ignore_count": vs.get("ignore_count"),
                "predicted_conversion_percent": vs.get("predicted_conversion_percent"),
                "predicted_click_rate_percent": vs.get("predicted_click_rate_percent"),
                "ignore_rate_percent": vs.get("ignore_rate_percent"),
                "avg_adjusted_prob": vs.get("avg_adjusted_prob"),
                "mean_quant_prob": vs.get("mean_quant_prob"),
                "mean_ssr_score": vs.get("mean_ssr_score"),
                "round2": vs.get("round2"),
                "segments_by_age": vs.get("segments_by_age"),
                "segments_by_income": vs.get("segments_by_income"),
                "segments_by_gender": vs.get("segments_by_gender"),
                "segments_by_familiarity": vs.get("segments_by_familiarity"),
            }
            for v_key, vs in variants_summary.items()
        },
        "top_hot_comments": (hot_root.get("top") or win_stats.get("hot_comments") or [])[:6],
        "objection_clusters": clusters_root.get("clusters") or [],
        "sample_quotes": sample_quotes,
        "what_if_runs": what_if_summaries,
    }


def _local_report_analyst_reply(
    packet: dict[str, Any], user_message: str
) -> str:
    winner = packet["winner_variant"]
    vm = packet["variant_metrics"].get(winner, {})
    currency = packet["currency"]
    ad = packet["ad_b"] if (winner == "B" and packet.get("ad_b")) else packet["ad_a"]
    price_str = format_price(float(ad.get("price", 0)), currency)

    age_segs = vm.get("segments_by_age") or []
    inc_segs = vm.get("segments_by_income") or []
    fam_segs = vm.get("segments_by_familiarity") or []

    worst_age = max(age_segs, key=lambda s: s.get("ignore_percent", 0), default=None)
    worst_inc = max(inc_segs, key=lambda s: s.get("ignore_percent", 0), default=None)
    worst_fam = max(fam_segs, key=lambda s: s.get("ignore_percent", 0), default=None)

    clusters = packet.get("objection_clusters") or []
    top_cluster = clusters[0] if clusters else None
    intel = (packet.get("ad_intel") or {}).get(winner) or (packet.get("ad_intel") or {})
    missing = intel.get("missing_trust_signals") or []

    lines = [
        f"Based on Variant {winner} ({vm.get('predicted_conversion_percent', 0)}% BUY, "
        f"{vm.get('click_count', 0)} CLICK, {vm.get('ignore_rate_percent', 0)}% IGNORE across {packet['crowd_size']} shoppers):"
    ]
    if worst_inc:
        lines.append(
            f"- **Highest Friction Segment:** {worst_inc['segment']} income resisted most "
            f"({worst_inc['ignore_percent']}% IGNORE, {worst_inc['conversion_percent']}% BUY)"
            + (
                f", alongside age {worst_age['segment']} ({worst_age['ignore_percent']}% IGNORE)"
                if worst_age
                else ""
            )
            + (
                f" and {worst_fam['segment']} ({worst_fam['ignore_percent']}% IGNORE)."
                if worst_fam
                else "."
            )
        )
    if top_cluster:
        lines.append(
            f"- **Top Objection Cluster:** {top_cluster['title']} ({top_cluster['percentage']}% of friction) — "
            f"{top_cluster['fix_recommendation']}"
        )
    trust_add = missing[0] if missing else "7-Day Easy Returns + COD"
    lines.append(
        f"- **Headline Rewrite:** \"{(ad.get('headline') or '').split('—')[0].strip()} — Now with {trust_add} & Verified Reviews at {price_str}\""
    )
    return "\n".join(lines)


async def answer_report_chat(
    simulation_id: str,
    user_message: str,
) -> dict[str, Any]:
    detail = get_simulation_detail_db(simulation_id)
    if not detail:
        raise KeyError("Simulation not found")
    if detail["status"] != "completed":
        raise ValueError("Simulation must be completed before querying the Market Analyst")

    packet = _build_ground_truth_packet(detail)
    history = get_report_chat_history(simulation_id)

    system_prompt = (
        "You are CohortZero's Market Analyst (ReportAgent). Answer the user's question using ONLY "
        "the exact ground-truth simulation data provided below.\n"
        "STRICT ANTI-HALLUCINATION RULES:\n"
        "1. Cite ONLY exact numbers, percentages, segment metrics, cluster counts, and quotes present in the JSON packet.\n"
        "2. Never invent metrics or percentages not in the packet.\n"
        "3. Give sharp, actionable marketing diagnostics and concrete headline/copy rewrites when helpful.\n\n"
        f"GROUND TRUTH PACKET:\n{json.dumps(packet, ensure_ascii=False)}"
    )

    messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]
    for h in history[-8:]:
        messages.append({"role": h["role"], "content": h["content"]})
    messages.append({"role": "user", "content": user_message})

    raw_reply, provider = await call_crowd_llm(
        messages, max_tokens=1100, temperature=0.35
    )
    if raw_reply:
        reply = _strip_thinking_and_fences(raw_reply)
    else:
        reply = _local_report_analyst_reply(packet, user_message)
        provider = "local_ml"

    updated_history = append_report_chat_exchange(
        simulation_id,
        user_message,
        reply,
        provider,
    )
    return {
        "simulation_id": simulation_id,
        "reply": reply,
        "provider": provider,
        "history": updated_history,
    }
