from __future__ import annotations

import asyncio
import json
import logging
from dataclasses import dataclass, field
from typing import Any

from ..database import (
    clear_simulation_run_data,
    get_simulation_row,
    insert_agent_responses,
    insert_personas,
    update_simulation_status,
    utc_now_iso,
)
from .ad_analyst import analyze_ad_market_intel
from .llm_service import (
    BatchCallStats,
    evaluate_round2_batched,
    generate_round1_monologues_batched,
    get_reasoning_mode,
    get_reasoning_provider,
)
from .ml_pipeline import (
    cluster_objections,
    compute_ssr_and_blend,
    evaluate_ad_visual,
    evaluate_cohort_quantitative_prior,
    select_oasis_hot_comments,
)
from .persona_factory import generate_cohort

logger = logging.getLogger("cohortzero.runner")


@dataclass
class ActiveSimulationRun:
    simulation_id: str
    events: list[dict[str, Any]] = field(default_factory=list)
    subscribers: list[asyncio.Queue[dict[str, Any] | None]] = field(default_factory=list)
    done: bool = False
    task: asyncio.Task[None] | None = None

    def publish(self, event: dict[str, Any]) -> None:
        self.events.append(event)
        for q in list(self.subscribers):
            q.put_nowait(event)

    def finish(self) -> None:
        self.done = True
        for q in list(self.subscribers):
            q.put_nowait(None)


_active_runs: dict[str, ActiveSimulationRun] = {}


def _age_bucket(age: int) -> str:
    if age <= 25:
        return "18-25"
    if age <= 35:
        return "26-35"
    if age <= 45:
        return "36-45"
    return "46+"


def _income_bucket(annual_income: float) -> str:
    if annual_income < 52000.0:
        return "Budget"
    if annual_income < 98000.0:
        return "Middle"
    return "Affluent"


def compute_variant_stats(
    *,
    variant: str,
    personas: list[dict[str, Any]],
    r1_list: list[dict[str, Any]],
    r2_list: list[dict[str, Any]],
    hot_comments: list[dict[str, Any]],
    xgb_meta: dict[str, Any],
    ssr_meta: dict[str, Any],
) -> dict[str, Any]:
    n = max(1, len(personas))
    persona_by_id = {p["id"]: p for p in personas}

    r1_buy = sum(1 for r in r1_list if r["verdict"] == "BUY")
    r1_click = sum(1 for r in r1_list if r["verdict"] == "CLICK")
    r1_ignore = sum(1 for r in r1_list if r["verdict"] == "IGNORE")

    r2_buy = sum(1 for r in r2_list if r["verdict"] == "BUY")
    r2_click = sum(1 for r in r2_list if r["verdict"] == "CLICK")
    r2_ignore = sum(1 for r in r2_list if r["verdict"] == "IGNORE")
    changed_count = sum(1 for r in r2_list if r.get("changed_mind"))

    avg_raw_ml = round(sum(float(r["raw_ml_prob"]) for r in r1_list) / n, 2)
    avg_adj = round(sum(float(r["adjusted_prob"]) for r in r1_list) / n, 2)
    avg_r2 = round(sum(float(r["adjusted_prob"]) for r in r2_list) / n, 2)

    r1_conv = round((r1_buy / n) * 100.0, 1)
    r2_conv = round((r2_buy / n) * 100.0, 1)
    engaged_count = r1_buy + r1_click
    r1_ctr = round((engaged_count / n) * 100.0, 1)
    r2_ctr = round(((r2_buy + r2_click) / n) * 100.0, 1)

    age_buckets: dict[str, dict[str, int]] = {
        b: {"total": 0, "buy": 0, "click": 0, "ignore": 0}
        for b in ("18-25", "26-35", "36-45", "46+")
    }
    income_buckets: dict[str, dict[str, int]] = {
        b: {"total": 0, "buy": 0, "click": 0, "ignore": 0}
        for b in ("Budget", "Middle", "Affluent")
    }
    gender_buckets: dict[str, dict[str, int]] = {
        b: {"total": 0, "buy": 0, "click": 0, "ignore": 0}
        for b in ("Female", "Male")
    }
    familiarity_buckets: dict[str, dict[str, int]] = {
        b: {"total": 0, "buy": 0, "click": 0, "ignore": 0}
        for b in ("Warm (Familiar)", "Cold (First-Time)")
    }

    for r in r1_list:
        p = persona_by_id[r["persona_id"]]
        ab = _age_bucket(int(p["age"]))
        ib = _income_bucket(float(p["annual_income"]))
        gb = "Male" if int(p["gender"]) == 1 else "Female"
        fb = "Warm (Familiar)" if int(p["loyalty_program"]) == 1 else "Cold (First-Time)"
        v = r["verdict"].lower()
        age_buckets[ab]["total"] += 1
        age_buckets[ab][v] += 1
        income_buckets[ib]["total"] += 1
        income_buckets[ib][v] += 1
        gender_buckets[gb]["total"] += 1
        gender_buckets[gb][v] += 1
        familiarity_buckets[fb]["total"] += 1
        familiarity_buckets[fb][v] += 1

    def _finalize_segments(buckets: dict[str, dict[str, int]]) -> list[dict[str, Any]]:
        return [
            {
                "segment": k,
                **v,
                "conversion_percent": round((v["buy"] / max(1, v["total"])) * 100.0, 1),
                "ignore_percent": round((v["ignore"] / max(1, v["total"])) * 100.0, 1),
            }
            for k, v in buckets.items()
            if v["total"] > 0
        ]

    # Update histogram adjusted_count with final SSR-blended counts
    updated_xgb_meta = dict(xgb_meta)
    final_hist_counts = ssr_meta.get("final_histogram_counts")
    if final_hist_counts and len(final_hist_counts) == 10:
        updated_xgb_meta["histogram"] = [
            {
                "bucket": item["bucket"],
                "raw_count": item["raw_count"],
                "adjusted_count": final_hist_counts[idx],
            }
            for idx, item in enumerate(xgb_meta.get("histogram", []))
        ]

    return {
        "variant": variant,
        "total_personas": len(personas),
        "buy_count": r1_buy,
        "click_count": r1_click,
        "ignore_count": r1_ignore,
        "predicted_conversion_percent": r1_conv,
        "predicted_click_rate_percent": r1_ctr,
        "click_only_percent": round((r1_click / n) * 100.0, 1),
        "ignore_rate_percent": round((r1_ignore / n) * 100.0, 1),
        "avg_raw_ml_prob": avg_raw_ml,
        "avg_adjusted_prob": avg_adj,
        "mean_quant_prob": xgb_meta.get("mean_quant_prob_percent"),
        "mean_ssr_score": ssr_meta.get("mean_ssr_score"),
        "ssr_range": {
            "min": ssr_meta.get("min_ssr_score"),
            "mean": ssr_meta.get("mean_ssr_score"),
            "max": ssr_meta.get("max_ssr_score"),
        },
        "round2": {
            "buy_count": r2_buy,
            "click_count": r2_click,
            "ignore_count": r2_ignore,
            "conversion_percent": r2_conv,
            "click_rate_percent": r2_ctr,
            "avg_adjusted_prob": avg_r2,
            "changed_mind_count": changed_count,
            "shift_percent": round((changed_count / n) * 100.0, 1),
            "net_conversion_delta": round(r2_conv - r1_conv, 1),
        },
        "funnel": [
            {"stage": "Saw Ad", "count": len(personas), "percent": 100.0},
            {"stage": "Engaged (Click + Buy)", "count": engaged_count, "percent": r1_ctr},
            {"stage": "Converted (Buy)", "count": r1_buy, "percent": r1_conv},
        ],
        "segments_by_age": _finalize_segments(age_buckets),
        "segments_by_income": _finalize_segments(income_buckets),
        "segments_by_gender": _finalize_segments(gender_buckets),
        "segments_by_familiarity": _finalize_segments(familiarity_buckets),
        "hot_comments": hot_comments,
        "vocal_thread": hot_comments,
        "xgboost_pipeline": updated_xgb_meta,
    }


async def _execute_simulation(run: ActiveSimulationRun) -> None:
    sim_id = run.simulation_id
    try:
        row = get_simulation_row(sim_id)
        if not row:
            raise ValueError(f"Simulation {sim_id} not found")

        reasoning_mode = get_reasoning_mode()
        reasoning_provider = get_reasoning_provider()
        batch_stats = BatchCallStats()

        update_simulation_status(
            sim_id,
            "running",
            reasoning_mode=reasoning_mode,
            reasoning_provider=reasoning_provider,
        )
        clear_simulation_run_data(sim_id)

        ad_a = json.loads(row["ad_a_json"])
        ad_b = json.loads(row["ad_b_json"]) if row["ad_b_json"] else None
        variants: list[dict[str, Any]] = [ad_a] + ([ad_b] if ad_b else [])

        # Stage 0: Vision + Web Search Ad Analyst (before cohort generation)
        run.publish(
            {
                "type": "stage_update",
                "stage": 0,
                "key": "ad_intel",
                "name": "Ad Intelligence & Grounding",
                "status": "running",
            }
        )
        ad_intel_by_variant: dict[str, dict[str, Any]] = {}
        for ad in variants:
            v_key = ad["variant"]
            intel = await analyze_ad_market_intel(
                ad=ad,
                product_category=row["product_category"],
                currency=row["currency"],
            )
            ad_intel_by_variant[v_key] = intel.model_dump()

        primary_intel = ad_intel_by_variant["A"]
        ad_intel_payload = {
            "primary": primary_intel,
            "by_variant": ad_intel_by_variant,
        }
        update_simulation_status(sim_id, "running", ad_intel=ad_intel_payload)
        run.publish(
            {
                "type": "ad_intel_ready",
                "primary": primary_intel,
                "by_variant": ad_intel_by_variant,
            }
        )
        run.publish(
            {
                "type": "stage_update",
                "stage": 0,
                "key": "ad_intel",
                "name": "Ad Intelligence & Grounding",
                "status": "completed",
            }
        )

        # Stage 1: Brain #3 CLIP Vision Scan
        run.publish(
            {
                "type": "stage_update",
                "stage": 1,
                "key": "clip_scan",
                "name": "CLIP Vision Scan",
                "status": "running",
            }
        )
        clip_results: dict[str, Any] = {}
        for ad in variants:
            v_key = ad["variant"]
            clip_res = await evaluate_ad_visual(ad.get("image_path"))
            clip_res["variant"] = v_key
            clip_res["image_url"] = ad.get("image_url")
            clip_results[v_key] = clip_res
            run.publish({"type": "clip_result", **clip_res})
        run.publish(
            {
                "type": "stage_update",
                "stage": 1,
                "key": "clip_scan",
                "name": "CLIP Vision Scan",
                "status": "completed",
            }
        )

        # Stage 2: Generating Dynamic Trust & Budget Cohort
        run.publish(
            {
                "type": "stage_update",
                "stage": 2,
                "key": "cohort_generation",
                "name": "Generating Cohort",
                "status": "running",
            }
        )
        personas = generate_cohort(
            simulation_id=sim_id,
            crowd_size=row["crowd_size"],
            product_category=row["product_category"],
            age_min=row["age_min"],
            age_max=row["age_max"],
            gender_mix=row["gender_mix"],
            income_tier=row["income_tier"],
            currency=row["currency"],
            skepticism=row["skepticism"],
            brand_tier=primary_intel.get("brand_tier", "unknown"),
            brand_familiarity_override=row.get("brand_familiarity_override"),
        )
        insert_personas(sim_id, personas)
        warm_count = sum(1 for p in personas if int(p["loyalty_program"]) == 1)
        run.publish(
            {
                "type": "cohort_generated",
                "count": len(personas),
                "brand_tier": primary_intel.get("brand_tier", "unknown"),
                "loyalty_split": {
                    "warm_1": warm_count,
                    "cold_0": len(personas) - warm_count,
                    "warm_percent": round((warm_count / max(1, len(personas))) * 100.0, 1),
                },
                "personas": [
                    {
                        "id": p["id"],
                        "idx": p["idx"],
                        "name": p["name"],
                        "city": p["city"],
                        "age": p["age"],
                        "gender": p["gender"],
                        "display_income": p["display_income"],
                        "monthly_disposable_budget": p["monthly_disposable_budget"],
                        "loyalty_program": p["loyalty_program"],
                        "archetype": p["archetype"],
                        "network_role": p["network_role"],
                    }
                    for p in personas
                ],
            }
        )
        run.publish(
            {
                "type": "stage_update",
                "stage": 2,
                "key": "cohort_generation",
                "name": "Generating Cohort",
                "status": "completed",
            }
        )

        # Stage 3: Quantitative Prior (XGBoost + CLIP + Budget Fit + Positioning + Trust)
        run.publish(
            {
                "type": "stage_update",
                "stage": 3,
                "key": "xgboost_verdicts",
                "name": "XGBoost & Budget Prior",
                "status": "running",
            }
        )
        quant_outputs: dict[str, dict[str, Any]] = {}
        for ad in variants:
            v_key = ad["variant"]
            vis_mod = float(clip_results[v_key]["visual_modifier"])
            vis_score = float(clip_results[v_key].get("visual_appeal_score", 0.50))
            quant_outputs[v_key] = await asyncio.to_thread(
                evaluate_cohort_quantitative_prior,
                personas=personas,
                price=float(ad.get("price", 0.0)),
                discount_percent=float(ad.get("discount_percent", 0.0)),
                visual_modifier=vis_mod,
                skepticism=row["skepticism"],
                ad_intel=ad_intel_by_variant[v_key],
                visual_appeal_score=vis_score,
            )
        run.publish(
            {
                "type": "stage_update",
                "stage": 3,
                "key": "xgboost_verdicts",
                "name": "XGBoost & Budget Prior",
                "status": "completed",
            }
        )

        # Stage 4: Batched Monologues + PyMC SSR Calibration + OASIS Round 2 Contagion
        run.publish(
            {
                "type": "stage_update",
                "stage": 4,
                "key": "monologues_and_round2",
                "name": "GenAI Monologues, SSR & Round 2",
                "status": "running",
            }
        )
        r1_by_variant: dict[str, list[dict[str, Any]]] = {}
        r2_by_variant: dict[str, list[dict[str, Any]]] = {}
        hot_by_variant: dict[str, list[dict[str, Any]]] = {}
        ssr_meta_by_variant: dict[str, dict[str, Any]] = {}
        persona_by_id = {p["id"]: p for p in personas}

        for ad in variants:
            v_key = ad["variant"]
            top_vibe = clip_results[v_key]["top_vibe"]
            vis_mod = float(clip_results[v_key]["visual_modifier"])
            quant_evals = quant_outputs[v_key]["evaluations"]

            # 4.1 Batched Round 1 monologues (10 personas/call)
            monologues_res = await generate_round1_monologues_batched(
                personas=personas,
                evaluations=quant_evals,
                ad=ad,
                ad_intel=ad_intel_by_variant[v_key],
                currency=row["currency"],
                top_vibe=top_vibe,
                visual_modifier=vis_mod,
                stats=batch_stats,
            )
            monologues_by_id = {
                pid: item["monologue"] for pid, item in monologues_res.items()
            }

            # 4.2 PyMC-style SSR scoring + quantitative blend
            blended_evals, ssr_meta = await compute_ssr_and_blend(
                personas=personas,
                quant_evals=quant_evals,
                monologues_by_id=monologues_by_id,
                reasoning_provider=reasoning_provider,
            )
            ssr_meta_by_variant[v_key] = ssr_meta

            ordered_r1: list[dict[str, Any]] = []
            for ev in blended_evals:
                pid = ev["persona_id"]
                p = persona_by_id[pid]
                monologue = monologues_by_id[pid]
                item = {
                    **ev,
                    "variant": v_key,
                    "round": 1,
                    "changed_mind": False,
                    "monologue": monologue,
                    "created_at": utc_now_iso(),
                }
                ordered_r1.append(item)

            # 4.3 OASIS Hot Comment ranking (also annotates hot_score onto Round 1 rows)
            hot_comments = select_oasis_hot_comments(personas, ordered_r1, limit=6)
            hot_by_variant[v_key] = hot_comments

            for item in ordered_r1:
                p = persona_by_id[item["persona_id"]]
                run.publish(
                    {
                        "type": "persona_evaluated",
                        "persona_id": p["id"],
                        "idx": p["idx"],
                        "name": p["name"],
                        "city": p["city"],
                        "age": p["age"],
                        "archetype": p["archetype"],
                        "network_role": p["network_role"],
                        "loyalty_program": p["loyalty_program"],
                        "variant": v_key,
                        "round": 1,
                        "raw_ml_prob": item["raw_ml_prob"],
                        "visual_modifier": item["visual_modifier"],
                        "skepticism_modifier": item["skepticism_modifier"],
                        "quant_buy_prob": item["quant_buy_prob"],
                        "ssr_buy_score": item["ssr_buy_score"],
                        "budget_fit_modifier": item["budget_fit_modifier"],
                        "hot_score": item.get("hot_score"),
                        "adjusted_prob": item["adjusted_prob"],
                        "verdict": item["verdict"],
                        "monologue": item["monologue"],
                    }
                )

            insert_agent_responses(sim_id, ordered_r1)
            r1_by_variant[v_key] = ordered_r1
            r1_map = {r["persona_id"]: r for r in ordered_r1}

            run.publish(
                {
                    "type": "hot_comments_ready",
                    "variant": v_key,
                    "hot_comments": hot_comments,
                }
            )

            # 4.4 Batched Round 2 Word-of-Mouth contagion
            ordered_r2 = await evaluate_round2_batched(
                personas=personas,
                round1_map=r1_map,
                hot_comments=hot_comments,
                ad=ad,
                currency=row["currency"],
                stats=batch_stats,
            )
            for r2_item in ordered_r2:
                r2_item["created_at"] = utc_now_iso()
                if r2_item["changed_mind"]:
                    p = persona_by_id[r2_item["persona_id"]]
                    run.publish(
                        {
                            "type": "round_2_shift",
                            "persona_id": p["id"],
                            "idx": p["idx"],
                            "name": p["name"],
                            "city": p["city"],
                            "variant": v_key,
                            "from_verdict": r1_map[p["id"]]["verdict"],
                            "to_verdict": r2_item["verdict"],
                            "changed_mind": True,
                            "adjusted_prob": r2_item["adjusted_prob"],
                            "influenced_by_persona_id": r2_item.get("influenced_by_persona_id"),
                            "influenced_by": r2_item.get("influenced_by"),
                            "monologue": r2_item["monologue"],
                        }
                    )

            insert_agent_responses(sim_id, ordered_r2)
            r2_by_variant[v_key] = ordered_r2

        run.publish(
            {
                "type": "stage_update",
                "stage": 4,
                "key": "monologues_and_round2",
                "name": "GenAI Monologues, SSR & Round 2",
                "status": "completed",
            }
        )

        # Stage 5: Brain #2 MiniLM + K-Means Clustering
        run.publish(
            {
                "type": "stage_update",
                "stage": 5,
                "key": "minilm_clustering",
                "name": "MiniLM K-Means Clustering",
                "status": "running",
            }
        )
        clusters_by_variant: dict[str, Any] = {}
        for ad in variants:
            v_key = ad["variant"]
            objection_comments = [
                r["monologue"]
                for r in r1_by_variant[v_key]
                if r["verdict"] in ("IGNORE", "CLICK")
            ]
            clusters_by_variant[v_key] = await cluster_objections(objection_comments)

        variant_summaries = {
            ad["variant"]: compute_variant_stats(
                variant=ad["variant"],
                personas=personas,
                r1_list=r1_by_variant[ad["variant"]],
                r2_list=r2_by_variant[ad["variant"]],
                hot_comments=hot_by_variant[ad["variant"]],
                xgb_meta=quant_outputs[ad["variant"]]["pipeline_metadata"],
                ssr_meta=ssr_meta_by_variant[ad["variant"]],
            )
            for ad in variants
        }

        if len(variants) == 2:
            a_stats = variant_summaries["A"]
            b_stats = variant_summaries["B"]
            a_score = (
                a_stats["predicted_conversion_percent"],
                a_stats["avg_adjusted_prob"],
                a_stats["predicted_click_rate_percent"],
            )
            b_score = (
                b_stats["predicted_conversion_percent"],
                b_stats["avg_adjusted_prob"],
                b_stats["predicted_click_rate_percent"],
            )
            winner_variant = "A" if a_score >= b_score else "B"
        else:
            winner_variant = "A"

        primary_clusters = clusters_by_variant[winner_variant]
        all_clusters_payload = {
            "primary_variant": winner_variant,
            "by_variant": clusters_by_variant,
            "clusters": primary_clusters["clusters"],
            "model_name": primary_clusters["model_name"],
            "total_objections": primary_clusters["total_objections"],
        }

        primary_xgb_meta = quant_outputs[winner_variant]["pipeline_metadata"]
        primary_ssr_meta = ssr_meta_by_variant[winner_variant]
        ai_pipeline_meta = {
            "ad_intel_summary": {
                v_key: {
                    "brand_name": intel.get("brand_name"),
                    "brand_tier": intel.get("brand_tier"),
                    "price_positioning": intel.get("price_positioning"),
                    "market_avg_price": intel.get("market_avg_price"),
                    "source_mode": intel.get("source_mode"),
                }
                for v_key, intel in ad_intel_by_variant.items()
            },
            "clip_scores": clip_results,
            "model_version": primary_xgb_meta.get("model_version", "v2_ad_native"),
            "feature_count": primary_xgb_meta.get("feature_count", 8),
            "xgboost_feature_importances": primary_xgb_meta["feature_importances"],
            "mean_quant_prob": primary_xgb_meta["mean_quant_prob_percent"],
            "mean_ssr_score": primary_ssr_meta["mean_ssr_score"],
            "ssr_range": {
                "min": primary_ssr_meta["min_ssr_score"],
                "mean": primary_ssr_meta["mean_ssr_score"],
                "max": primary_ssr_meta["max_ssr_score"],
            },
            "mean_budget_modifier": primary_xgb_meta["mean_budget_modifier"],
            "blend_weights": primary_ssr_meta["blend_weights"],
            "batch_stats": batch_stats.to_dict(),
            "kmeans_cluster_stats": {
                v_key: {
                    "total_objections": c["total_objections"],
                    "num_clusters": c["num_clusters"],
                    "clusters": [
                        {
                            "group_id": item["group_id"],
                            "title": item["title"],
                            "count": item["count"],
                            "percentage": item["percentage"],
                        }
                        for item in c["clusters"]
                    ],
                }
                for v_key, c in clusters_by_variant.items()
            },
        }

        hot_comments_payload = {
            "primary_variant": winner_variant,
            "by_variant": hot_by_variant,
            "top": hot_by_variant[winner_variant],
        }

        summary_payload = {
            "mode": row["mode"],
            "reasoning_mode": reasoning_mode,
            "reasoning_provider": reasoning_provider,
            "winner_variant": winner_variant,
            "loyalty_split": {
                "warm_1": warm_count,
                "cold_0": len(personas) - warm_count,
                "warm_percent": round((warm_count / max(1, len(personas))) * 100.0, 1),
            },
            "variants": variant_summaries,
            "ai_pipeline_meta": ai_pipeline_meta,
            # Keep Phase 2 ai_pipeline key intact for non-breaking UI compatibility
            "ai_pipeline": {
                "brain_1_xgboost": {
                    v_key: variant_summaries[v_key]["xgboost_pipeline"]
                    for v_key in variant_summaries
                },
                "brain_2_minilm": {
                    "model_name": "all-MiniLM-L6-v2",
                    "by_variant": ai_pipeline_meta["kmeans_cluster_stats"],
                },
                "brain_3_clip": clip_results,
                "ssr": ssr_meta_by_variant,
                "batch_stats": batch_stats.to_dict(),
            },
        }

        completed_at = utc_now_iso()
        update_simulation_status(
            sim_id,
            "completed",
            ad_intel=ad_intel_payload,
            hot_comments=hot_comments_payload,
            clip_results=clip_results,
            summary=summary_payload,
            clusters=all_clusters_payload,
            reasoning_mode=reasoning_mode,
            reasoning_provider=reasoning_provider,
            completed_at=completed_at,
        )

        run.publish(
            {
                "type": "stage_update",
                "stage": 5,
                "key": "minilm_clustering",
                "name": "MiniLM K-Means Clustering",
                "status": "completed",
            }
        )
        run.publish(
            {
                "type": "complete",
                "simulation_id": sim_id,
                "status": "completed",
                "reasoning_mode": reasoning_mode,
                "reasoning_provider": reasoning_provider,
                "winner_variant": winner_variant,
                "ad_intel": ad_intel_payload,
                "hot_comments": hot_comments_payload,
                "clip_results": clip_results,
                "summary": summary_payload,
                "clusters": all_clusters_payload,
                "completed_at": completed_at,
            }
        )
    except Exception as exc:
        logger.exception("Simulation %s failed: %s", sim_id, exc)
        update_simulation_status(sim_id, "failed")
        run.publish(
            {
                "type": "error",
                "simulation_id": sim_id,
                "message": str(exc),
            }
        )
    finally:
        run.finish()


async def subscribe_simulation_stream(simulation_id: str):
    """Async generator yielding typed SSE JSON strings for a simulation."""
    row = get_simulation_row(simulation_id)
    if not row:
        yield f"data: {json.dumps({'type': 'error', 'message': 'Simulation not found'})}\n\n"
        return

    run = _active_runs.get(simulation_id)

    if row["status"] == "completed" and (run is None):
        summary = json.loads(row["summary_json"]) if row["summary_json"] else {}
        clusters = json.loads(row["clusters_json"]) if row["clusters_json"] else {}
        clip_results = json.loads(row["clip_results_json"]) if row["clip_results_json"] else {}
        ad_intel = json.loads(row["ad_intel_json"]) if row.get("ad_intel_json") else {}
        hot_comments = json.loads(row["hot_comments_json"]) if row.get("hot_comments_json") else {}
        yield f"data: {json.dumps({'type': 'complete', 'simulation_id': simulation_id, 'status': 'completed', 'reasoning_mode': row['reasoning_mode'], 'reasoning_provider': row.get('reasoning_provider') or row['reasoning_mode'], 'winner_variant': summary.get('winner_variant', 'A'), 'ad_intel': ad_intel, 'hot_comments': hot_comments, 'clip_results': clip_results, 'summary': summary, 'clusters': clusters, 'completed_at': row['completed_at']})}\n\n"
        return

    if run is None or (run.done and row["status"] in ("pending", "failed")):
        run = ActiveSimulationRun(simulation_id=simulation_id)
        _active_runs[simulation_id] = run
        run.task = asyncio.create_task(_execute_simulation(run))

    queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()
    run.subscribers.append(queue)

    try:
        for past_event in list(run.events):
            yield f"data: {json.dumps(past_event)}\n\n"

        if run.done:
            return

        while True:
            try:
                event = await asyncio.wait_for(queue.get(), timeout=15.0)
            except asyncio.TimeoutError:
                yield ": keepalive\n\n"
                continue
            if event is None:
                break
            yield f"data: {json.dumps(event)}\n\n"
    finally:
        if queue in run.subscribers:
            run.subscribers.remove(queue)
