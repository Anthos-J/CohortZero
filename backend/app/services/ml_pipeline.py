from __future__ import annotations

import asyncio
import importlib.util
import logging
import re
from collections import Counter
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from ..config import settings
from ..ml_loader import (
    V2_FEATURE_NAMES,
    get_shared_minilm,
    get_ssr_anchor_embeddings,
    load_brain_models,
)
from .persona_factory import compute_persona_brand_familiarity

logger = logging.getLogger("cohortzero.ml_pipeline")

SKEPTICISM_MODIFIERS: dict[str, float] = {
    "low": 8.0,
    "realistic": 0.0,
    "brutal": -15.0,
}

_visual_matcher_mod: Any = None
_objection_finder_mod: Any = None


def _import_ml_module(module_name: str, file_path: Path) -> Any:
    """Dynamically import a read-only Python module from Ml_models/."""
    if not file_path.exists():
        raise FileNotFoundError(f"Missing ML module at {file_path}")
    spec = importlib.util.spec_from_file_location(module_name, str(file_path))
    if spec is None or spec.loader is None:
        raise ImportError(f"Could not create module spec for {file_path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _get_visual_matcher() -> Any:
    global _visual_matcher_mod
    if _visual_matcher_mod is None:
        _visual_matcher_mod = _import_ml_module(
            "cohortzero_visual_matcher",
            settings.ml_models_dir / "visual_matcher.py",
        )
    return _visual_matcher_mod


def _get_objection_finder() -> Any:
    global _objection_finder_mod
    if _objection_finder_mod is None:
        _objection_finder_mod = _import_ml_module(
            "cohortzero_objection_finder",
            settings.ml_models_dir / "objection_finder.py",
        )
    # Bind the shared MiniLM singleton in memory so all-MiniLM-L6-v2 is never loaded twice
    if getattr(_objection_finder_mod, "_model", None) is None:
        _objection_finder_mod._model = get_shared_minilm()
    return _objection_finder_mod


def compute_visual_modifier(vibes: list[dict[str, Any]]) -> float:
    """Translate Brain #3 CLIP vibe percentages into a [-22, +12] probability modifier."""
    if not vibes:
        return 0.0

    def score_matching(substring: str) -> float:
        for item in vibes:
            if substring in item.get("vibe", "").lower():
                return float(item.get("match_percent", 0.0))
        return 0.0

    premium_pct = score_matching("premium")
    trendy_pct = score_matching("trendy")
    budget_pct = score_matching("budget")
    spammy_pct = score_matching("cluttered")

    boost = (premium_pct / 100.0) * 14.0 + (trendy_pct / 100.0) * 4.0 + (budget_pct / 100.0) * 2.0
    penalty = (spammy_pct / 100.0) * 24.0
    return round(max(-22.0, min(12.0, boost - penalty)), 2)


def compute_visual_appeal_score(vibes: list[dict[str, Any]] | None) -> float:
    """Translate Brain #3 CLIP vibe percentages into normalized [0.05, 0.98] visual appeal score."""
    if not vibes:
        return 0.50

    def _prob(substring: str) -> float:
        for item in vibes:
            if substring in item.get("vibe", "").lower():
                return float(item.get("match_percent", 0.0)) / 100.0
        return 0.0

    p_prem = _prob("premium")
    p_trend = _prob("trendy")
    p_budg = _prob("budget")
    p_spam = _prob("cluttered")
    raw = 0.45 + 0.48 * p_prem + 0.30 * p_trend + 0.12 * p_budg - 0.55 * p_spam
    return round(max(0.05, min(0.98, raw)), 4)


async def evaluate_ad_visual(image_path: str | None) -> dict[str, Any]:
    """Run Brain #3 (CLIP) safely inside a worker thread without blocking the event loop."""
    if not image_path:
        return {
            "analyzed": False,
            "model": "openai/clip-vit-base-patch32",
            "vibes": [],
            "top_vibe": "text-only creative (no image uploaded)",
            "visual_modifier": 0.0,
            "visual_appeal_score": 0.50,
            "error": None,
        }

    path_obj = Path(image_path)
    if not path_obj.exists():
        logger.warning("CLIP skipped: image file not found at %s", image_path)
        return {
            "analyzed": False,
            "model": "openai/clip-vit-base-patch32",
            "vibes": [],
            "top_vibe": "image missing on disk",
            "visual_modifier": 0.0,
            "visual_appeal_score": 0.50,
            "error": f"Image not found: {image_path}",
        }

    def _run_clip() -> list[dict[str, Any]]:
        mod = _get_visual_matcher()
        return mod.analyze_ad_image(str(path_obj))

    try:
        vibes = await asyncio.to_thread(_run_clip)
        visual_modifier = compute_visual_modifier(vibes)
        visual_appeal_score = compute_visual_appeal_score(vibes)
        top_vibe = vibes[0]["vibe"] if vibes else "neutral creative"
        return {
            "analyzed": True,
            "model": "openai/clip-vit-base-patch32",
            "vibes": vibes,
            "top_vibe": top_vibe,
            "visual_modifier": visual_modifier,
            "visual_appeal_score": visual_appeal_score,
            "error": None,
        }
    except Exception as exc:
        logger.exception("Brain #3 CLIP inference failed for %s: %s", image_path, exc)
        return {
            "analyzed": False,
            "model": "openai/clip-vit-base-patch32",
            "vibes": [],
            "top_vibe": "visual check fallback (CLIP unavailable)",
            "visual_modifier": 0.0,
            "visual_appeal_score": 0.50,
            "error": str(exc),
        }


def verdict_from_prob(adjusted_prob_pct: float) -> str:
    if adjusted_prob_pct >= 65.0:
        return "BUY"
    if adjusted_prob_pct >= 30.0:
        return "CLICK"
    return "IGNORE"


def compute_trust_signals_score(ad_intel: dict[str, Any]) -> float:
    """Quantify checkout trust reassurance (COD, returns, reviews, warranty, shipping) in [0.08, 0.96]."""
    detected = [
        str(sig).strip().lower()
        for sig in (ad_intel.get("detected_trust_signals") or [])
        if str(sig).strip()
    ]
    if not detected:
        return 0.10

    score = 0.10
    matched_buckets: set[str] = set()
    custom_bonus_count = 0

    for sig in detected:
        matched = False
        if any(kw in sig for kw in ("cod", "cash on delivery", "pay on delivery")):
            if "cod" not in matched_buckets:
                matched_buckets.add("cod")
                score += 0.25
            matched = True
        elif any(kw in sig for kw in ("return", "refund", "money-back", "money back", "exchange")):
            if "returns" not in matched_buckets:
                matched_buckets.add("returns")
                score += 0.24
            matched = True
        elif any(kw in sig for kw in ("review", "rating", "star", "4.8", "4.9", "trusted", "buyer")):
            if "reviews" not in matched_buckets:
                matched_buckets.add("reviews")
                score += 0.20
            matched = True
        elif any(kw in sig for kw in ("warranty", "authentic", "official", "genuine", "certified", "heritage")):
            if "warranty" not in matched_buckets:
                matched_buckets.add("warranty")
                score += 0.15
            matched = True
        elif any(kw in sig for kw in ("shipping", "delivery")):
            if "shipping" not in matched_buckets:
                matched_buckets.add("shipping")
                score += 0.12
            matched = True

        if not matched and custom_bonus_count < 2:
            score += 0.14
            custom_bonus_count += 1

    return round(max(0.08, min(0.96, score)), 4)


def compute_competitor_price_ratio(
    effective_price: float,
    ad_intel: dict[str, Any],
) -> float:
    """Compute net product price / Step 0 market benchmark price clamped in [0.40, 2.50]."""
    try:
        market_avg = float(ad_intel.get("market_avg_price") or 0.0)
    except (TypeError, ValueError):
        market_avg = 0.0
    if market_avg <= 0.0:
        market_avg = max(effective_price, 1.0)
    ratio = effective_price / max(market_avg, 1.0)
    return round(max(0.40, min(2.50, ratio)), 4)


def build_v2_feature_row(
    *,
    persona: dict[str, Any],
    effective_price: float,
    discount_percent: float,
    competitor_price_ratio: float,
    trust_signals_score: float,
    visual_appeal_score: float,
    brand_tier: str,
) -> dict[str, Any]:
    """Build exact 8 ad-native features expected by Brain #1 V2 XGBoost."""
    monthly_budget = float(persona.get("monthly_disposable_budget") or 12000.0)
    ptb_ratio = round(max(0.02, min(2.50, effective_price / max(monthly_budget, 1.0))), 4)

    raw_fam = persona.get("brand_familiarity")
    if raw_fam is not None:
        brand_fam = float(raw_fam)
    else:
        warm_flag = int(persona.get("brand_trust_flag") or persona.get("loyalty_program") or 0)
        brand_fam = compute_persona_brand_familiarity(
            brand_tier, warm_flag, str(persona.get("id") or "0")
        )

    return {
        "price_to_budget_ratio": ptb_ratio,
        "competitor_price_ratio": round(max(0.40, min(2.50, float(competitor_price_ratio))), 4),
        "brand_familiarity": round(max(0.0, min(1.0, brand_fam)), 4),
        "trust_signals_score": round(max(0.0, min(1.0, float(trust_signals_score))), 4),
        "visual_appeal_score": round(max(0.0, min(1.0, float(visual_appeal_score))), 4),
        "discount_pct": round(max(0.0, min(60.0, float(discount_percent))), 2),
        "age": max(18, min(65, int(persona.get("age", 30)))),
        "product_category_code": max(0, min(5, int(persona.get("product_category", 0)))),
    }


def compute_brain1_prob(features: dict[str, Any]) -> float:
    """Run Brain #1 V2 XGBoost inference for a single 8-feature dict and return probability in [0, 1]."""
    loaded = load_brain_models()
    row = {key: features[key] for key in V2_FEATURE_NAMES}
    df = pd.DataFrame([row])[loaded.features]
    return float(loaded.brain.predict_proba(df)[0, 1])


def evaluate_cohort_quantitative_prior(
    *,
    personas: list[dict[str, Any]],
    price: float,
    discount_percent: float,
    visual_modifier: float,
    skepticism: str,
    ad_intel: dict[str, Any],
    visual_appeal_score: float = 0.50,
) -> dict[str, Any]:
    """
    Stage 3 Quantitative Prior (Brain #1 V2 Ad-Native XGBoost):
    Feeds the 8 ad-native features natively without double-counting old V1 heuristics.
    """
    loaded = load_brain_models()
    skepticism_mod_pct = SKEPTICISM_MODIFIERS.get((skepticism or "realistic").lower(), 0.0)
    skepticism_mod_ratio = skepticism_mod_pct / 100.0

    effective_price = max(0.0, float(price) * (1.0 - float(discount_percent) / 100.0))
    brand_tier = str(ad_intel.get("brand_tier") or "unknown").lower()
    comp_ratio = compute_competitor_price_ratio(effective_price, ad_intel)
    trust_score = compute_trust_signals_score(ad_intel)
    vis_score = round(max(0.0, min(1.0, float(visual_appeal_score))), 4)

    rows = [
        build_v2_feature_row(
            persona=p,
            effective_price=effective_price,
            discount_percent=discount_percent,
            competitor_price_ratio=comp_ratio,
            trust_signals_score=trust_score,
            visual_appeal_score=vis_score,
            brand_tier=brand_tier,
        )
        for p in personas
    ]
    df = pd.DataFrame(rows)[loaded.features]
    raw_probs = loaded.brain.predict_proba(df)[:, 1]  # 0..1

    evaluations: list[dict[str, Any]] = []
    raw_hist = [0] * 10
    quant_hist = [0] * 10

    for idx, persona in enumerate(personas):
        xgb_prob = float(raw_probs[idx])
        raw_ml_pct = round(xgb_prob * 100.0, 2)
        feat_row = rows[idx]
        ptb_ratio = float(feat_row["price_to_budget_ratio"])
        brand_fam = float(feat_row["brand_familiarity"])

        pre_cap_prob = max(0.02, min(0.98, xgb_prob + skepticism_mod_ratio))
        quant_prob = pre_cap_prob

        # Light hard affordability boundary guardrails (no post-hoc double penalty below 75%)
        if ptb_ratio > 1.0:
            quant_prob = min(quant_prob, 0.16)
        elif ptb_ratio > 0.75:
            max_allowed = 0.45 if brand_fam >= 0.75 else 0.32
            quant_prob = min(quant_prob, max_allowed)

        budget_guardrail_delta = round(quant_prob - pre_cap_prob, 4)
        quant_prob = round(max(0.02, min(0.98, quant_prob)), 4)
        quant_pct = round(quant_prob * 100.0, 2)

        raw_bin = min(9, max(0, int(raw_ml_pct // 10)))
        q_bin = min(9, max(0, int(quant_pct // 10)))
        raw_hist[raw_bin] += 1
        quant_hist[q_bin] += 1

        evaluations.append(
            {
                "persona_id": persona["id"],
                "raw_ml_prob": raw_ml_pct,
                "visual_modifier": visual_modifier,
                "skepticism_modifier": skepticism_mod_pct,
                "budget_fit_modifier": budget_guardrail_delta,
                "quant_buy_prob": quant_prob,
                "adjusted_prob": quant_pct,
                "verdict": verdict_from_prob(quant_pct),
            }
        )

    importances = dict(
        sorted(
            (
                (feat, round(float(imp), 4))
                for feat, imp in zip(loaded.features, loaded.brain.feature_importances_)
            ),
            key=lambda item: item[1],
            reverse=True,
        )
    )
    mean_xgb = round(sum(e["raw_ml_prob"] for e in evaluations) / max(1, len(evaluations)), 2)
    mean_quant = round(
        (sum(e["quant_buy_prob"] for e in evaluations) / max(1, len(evaluations))) * 100.0, 2
    )
    mean_budget_mod = round(
        sum(e["budget_fit_modifier"] for e in evaluations) / max(1, len(evaluations)), 4
    )

    return {
        "evaluations": evaluations,
        "pipeline_metadata": {
            "model_version": loaded.version,
            "model_type": type(loaded.brain).__name__,
            "loading_strategy": loaded.loading_strategy,
            "n_estimators": int(getattr(loaded.brain, "n_estimators", 0) or 0),
            "feature_count": len(loaded.features),
            "features": loaded.features,
            "feature_importances": importances,
            "histogram": [
                {
                    "bucket": f"{i * 10}-{(i + 1) * 10}%",
                    "raw_count": raw_hist[i],
                    "adjusted_count": quant_hist[i],
                }
                for i in range(10)
            ],
            "mean_xgboost_prob_percent": mean_xgb,
            "mean_quant_prob_percent": mean_quant,
            "mean_budget_modifier": mean_budget_mod,
            "v2_inputs_summary": {
                "competitor_price_ratio": comp_ratio,
                "trust_signals_score": trust_score,
                "visual_appeal_score": vis_score,
            },
            "skepticism_modifier": skepticism_mod_pct,
            "visual_modifier": visual_modifier,
        },
    }


def _min_shifted_likert_probs(sims: np.ndarray) -> np.ndarray:
    shifted = sims - float(np.min(sims))
    total = float(np.sum(shifted))
    if total <= 1e-9:
        return np.full(len(sims), 1.0 / len(sims), dtype=np.float32)
    return shifted / total


async def compute_ssr_and_blend(
    *,
    personas: list[dict[str, Any]],
    quant_evals: list[dict[str, Any]],
    monologues_by_id: dict[str, str],
    reasoning_provider: str,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """
    PyMC Labs-style Semantic Similarity Rating (SSR) using shared all-MiniLM-L6-v2
    and dual 5-point Likert anchor sets, blended with quant_buy_prob.
    """
    texts = [monologues_by_id.get(p["id"], "") for p in personas]

    def _encode_and_score() -> list[float]:
        model = get_shared_minilm()
        emb_a, emb_b = get_ssr_anchor_embeddings()
        text_embs = np.asarray(
            model.encode(texts, normalize_embeddings=True),
            dtype=np.float32,
        )
        sims_a = text_embs @ emb_a.T  # (N, 5)
        sims_b = text_embs @ emb_b.T  # (N, 5)
        ratings = np.array([1.0, 2.0, 3.0, 4.0, 5.0], dtype=np.float32)

        scores: list[float] = []
        for idx in range(len(texts)):
            p_a = _min_shifted_likert_probs(sims_a[idx])
            p_b = _min_shifted_likert_probs(sims_b[idx])
            p_avg = 0.5 * (p_a + p_b)
            expected_rating = float(np.dot(p_avg, ratings))
            ssr_pct = ((expected_rating - 1.0) / 4.0) * 100.0
            scores.append(round(max(0.0, min(100.0, ssr_pct)), 2))
        return scores

    try:
        ssr_scores = await asyncio.to_thread(_encode_and_score)
    except Exception as exc:
        logger.warning("SSR MiniLM scoring failed (%s); falling back to quant prior", exc)
        ssr_scores = [round(ev["quant_buy_prob"] * 100.0, 2) for ev in quant_evals]

    if reasoning_provider in ("groq", "ollama"):
        w_quant, w_ssr = 0.55, 0.45
    else:
        w_quant, w_ssr = 0.75, 0.25

    blended_evals: list[dict[str, Any]] = []
    adj_hist = [0] * 10

    for idx, ev in enumerate(quant_evals):
        ssr_score = float(ssr_scores[idx])
        q_prob = float(ev["quant_buy_prob"])
        final_prob = max(0.01, min(0.99, w_quant * q_prob + w_ssr * (ssr_score / 100.0)))
        adjusted_pct = round(final_prob * 100.0, 2)
        verdict = verdict_from_prob(adjusted_pct)

        adj_bin = min(9, max(0, int(adjusted_pct // 10)))
        adj_hist[adj_bin] += 1

        blended_evals.append(
            {
                **ev,
                "ssr_buy_score": ssr_score,
                "final_buy_prob": round(final_prob, 4),
                "adjusted_prob": adjusted_pct,
                "verdict": verdict,
            }
        )

    ssr_stats = {
        "min_ssr_score": round(min(ssr_scores), 2) if ssr_scores else 0.0,
        "mean_ssr_score": round(sum(ssr_scores) / max(1, len(ssr_scores)), 2),
        "max_ssr_score": round(max(ssr_scores), 2) if ssr_scores else 0.0,
        "blend_weights": {"quant_prior": w_quant, "ssr_minilm": w_ssr},
        "final_histogram_counts": adj_hist,
    }
    return blended_evals, ssr_stats


def compute_oasis_hot_score(
    *,
    network_role: str,
    final_buy_prob: float,
    verdict: str,
) -> float:
    role_w = 1.6 if network_role == "vocal_influencer" else 1.0
    polarity_w = 1.0 + abs(final_buy_prob - 0.5) * 1.4
    neg_w = 1.2 if verdict == "IGNORE" else 1.0
    return round(role_w * polarity_w * neg_w, 4)


def select_oasis_hot_comments(
    personas: list[dict[str, Any]],
    round1_list: list[dict[str, Any]],
    limit: int = 6,
) -> list[dict[str, Any]]:
    """Rank Round 1 reactions by OASIS hot_score and select top 6 public comments."""
    persona_by_id = {p["id"]: p for p in personas}
    scored: list[dict[str, Any]] = []
    for r in round1_list:
        p = persona_by_id[r["persona_id"]]
        final_prob = float(r["adjusted_prob"]) / 100.0
        hs = compute_oasis_hot_score(
            network_role=p["network_role"],
            final_buy_prob=final_prob,
            verdict=r["verdict"],
        )
        r["hot_score"] = hs
        scored.append(
            {
                "persona_id": p["id"],
                "name": p["name"],
                "city": p["city"],
                "network_role": p["network_role"],
                "verdict": r["verdict"],
                "adjusted_prob": r["adjusted_prob"],
                "hot_score": hs,
                "monologue": r["monologue"],
            }
        )

    scored.sort(key=lambda x: x["hot_score"], reverse=True)
    top = scored[:limit]

    # Guarantee at least 1 positive/curious voice if any exist in the cohort
    if top and all(c["verdict"] == "IGNORE" for c in top):
        positive_cand = next(
            (c for c in scored if c["verdict"] in ("BUY", "CLICK")),
            None,
        )
        if positive_cand is not None:
            top[-1] = positive_cand

    return top


_THEME_RULES: list[tuple[tuple[str, ...], str, str]] = [
    (
        ("price", "expensive", "cost", "budget", "steep", "overpriced", "₹", "$", "worth", "afford"),
        "Price & Value Friction",
        "Test tiered pricing, starter bundles, or clearer ROI proof above the fold.",
    ),
    (
        ("spam", "clutter", "cheap", "scam", "trust", "sketchy", "legit", "fake", "shady", "risk"),
        "Creative Trust Deficit",
        "Simplify visual layout, remove noisy badges, and highlight verified customer reviews.",
    ),
    (
        ("discount", "offer", "deal", "coupon", "percent", "off", "free", "shipping", "cod", "delivery"),
        "Offer & Incentive Weakness",
        "Pair a threshold-free discount or free shipping / COD callout with clear savings.",
    ),
    (
        ("generic", "vague", "spec", "detail", "proof", "explain", "what", "unclear", "differ", "return", "warranty"),
        "Missing Product Proof",
        "Replace generic claims with concrete specs, comparisons, or a clear return/warranty guarantee.",
    ),
    (
        ("need", "already", "category", "relevant", "skip", "impulse", "priority"),
        "Low Immediate Urgency",
        "Lead with an urgent use-case hook or time-boxed trial guarantee.",
    ),
]

_STOPWORDS = {
    "this", "that", "with", "from", "just", "have", "they", "their", "them",
    "would", "could", "about", "there", "what", "when", "where", "your",
    "looks", "look", "like", "feels", "feel", "really", "actually", "honestly",
    "into", "some", "more", "than", "then", "also", "still", "even", "only",
    "because", "brand", "product", "page", "click", "clicked", "ignore", "ignored",
}


def _infer_cluster_theme_and_fix(
    comments: list[str],
    cluster_idx: int,
    used_titles: set[str] | None = None,
) -> tuple[str, str]:
    joined = " ".join(comments).lower()
    used = used_titles or set()
    scored: list[tuple[int, str, str]] = []

    for keywords, theme, fix in _THEME_RULES:
        score = sum(joined.count(kw) for kw in keywords)
        if score > 0:
            scored.append((score, theme, fix))

    scored.sort(key=lambda item: item[0], reverse=True)
    for _, theme, fix in scored:
        if theme not in used:
            return theme, fix
    if scored:
        # Differentiate secondary cluster with extracted top keyword if rule title already used
        base_theme, fix = scored[0][1], scored[0][2]
    else:
        base_theme = ""
        fix = "Clarify value proposition, tighten ad creative hierarchy, and add social proof."

    tokens = [
        t
        for t in re.findall(r"[a-z]{4,}", joined)
        if t not in _STOPWORDS
    ]
    top_words = [w.capitalize() for w, _ in Counter(tokens).most_common(2)]
    if top_words:
        candidate = f"{' & '.join(top_words)} Friction"
        if candidate not in used:
            return candidate, fix
    fallback = f"{base_theme} (#{cluster_idx})" if base_theme else f"Objection Cluster #{cluster_idx}"
    return fallback, fix


async def cluster_objections(comments: list[str]) -> dict[str, Any]:
    """Run Brain #2 (MiniLM + K-Means) inside a worker thread on CLICK/IGNORE comments."""
    cleaned = [c.strip() for c in comments if c and c.strip()]
    if not cleaned:
        return {
            "model_name": "all-MiniLM-L6-v2",
            "total_objections": 0,
            "num_clusters": 0,
            "clusters": [],
            "error": None,
        }

    unique_count = len(set(cleaned))
    if len(cleaned) <= 2 or unique_count <= 1:
        title, fix = _infer_cluster_theme_and_fix(cleaned, 1)
        return {
            "model_name": "all-MiniLM-L6-v2",
            "total_objections": len(cleaned),
            "num_clusters": 1,
            "clusters": [
                {
                    "group_id": 1,
                    "title": title,
                    "fix_recommendation": fix,
                    "count": len(cleaned),
                    "percentage": 100.0,
                    "comments": cleaned,
                }
            ],
            "error": None,
        }

    num_groups = min(4, unique_count, max(2, len(cleaned) // 5))

    def _run_clustering() -> list[dict[str, Any]]:
        mod = _get_objection_finder()
        return mod.group_objections(cleaned, num_groups=num_groups)

    try:
        raw_clusters = await asyncio.to_thread(_run_clustering)
        enriched = []
        used_titles: set[str] = set()
        for idx, cluster in enumerate(raw_clusters, start=1):
            cluster_comments = cluster.get("comments", [])
            if not cluster_comments or cluster.get("count", 0) <= 0:
                continue
            title, fix = _infer_cluster_theme_and_fix(
                cluster_comments, idx, used_titles=used_titles
            )
            used_titles.add(title)
            enriched.append(
                {
                    "group_id": len(enriched) + 1,
                    "title": title,
                    "fix_recommendation": fix,
                    "count": cluster["count"],
                    "percentage": cluster["percentage"],
                    "comments": cluster_comments,
                }
            )
        return {
            "model_name": "all-MiniLM-L6-v2",
            "total_objections": len(cleaned),
            "num_clusters": len(enriched),
            "clusters": enriched,
            "error": None,
        }
    except Exception as exc:
        logger.exception("Brain #2 MiniLM clustering failed: %s", exc)
        return {
            "model_name": "all-MiniLM-L6-v2",
            "total_objections": len(cleaned),
            "num_clusters": 1,
            "clusters": [
                {
                    "group_id": 1,
                    "title": "General Ad Friction",
                    "fix_recommendation": "Review creative clarity, pricing anchor, and trust signals.",
                    "count": len(cleaned),
                    "percentage": 100.0,
                    "comments": cleaned,
                }
            ],
            "error": str(exc),
        }
