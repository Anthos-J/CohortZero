from __future__ import annotations

import asyncio
import json
import logging
import random
import re
from dataclasses import dataclass
from typing import Any

import httpx

from ..config import settings
from .persona_factory import CATEGORY_LABELS, format_price

logger = logging.getLogger("cohortzero.llm_service")

_GROQ_SEMAPHORE = asyncio.Semaphore(3)
_OLLAMA_SEMAPHORE = asyncio.Semaphore(4)
BATCH_SIZE = 15
WHAT_IF_BATCH_SIZE = 18


@dataclass
class BatchCallStats:
    groq_calls: int = 0
    ollama_calls: int = 0
    retries: int = 0
    local_fallback_personas: int = 0

    def to_dict(self) -> dict[str, int]:
        return {
            "groq_calls": self.groq_calls,
            "ollama_calls": self.ollama_calls,
            "retries": self.retries,
            "local_fallback_personas": self.local_fallback_personas,
        }


def get_llm_routing_status() -> dict[str, Any]:
    gemini_ready = bool(settings.gemini_api_key)
    groq_ready = bool(settings.groq_api_key)
    ollama_ready = bool(settings.ollama_base_url and settings.ollama_model)

    if gemini_ready and groq_ready:
        active_mode = "hybrid_cloud"
    elif groq_ready:
        active_mode = "groq_only"
    elif ollama_ready:
        active_mode = "ollama_local"
    else:
        active_mode = "local_ml"

    return {
        "gemini_analyst_ready": gemini_ready,
        "groq_crowd_ready": groq_ready,
        "ollama_ready": ollama_ready,
        "groq_model": settings.groq_model,
        "gemini_model": settings.gemini_analyst_model,
        "ollama_model": settings.ollama_model or None,
        "active_mode": active_mode,
    }


def get_reasoning_provider() -> str:
    if settings.groq_api_key:
        return "groq"
    if settings.ollama_base_url and settings.ollama_model:
        return "ollama"
    return "local_ml"


def get_reasoning_mode() -> str:
    """Backward-compatible mode string ('llm' vs 'local_ml')."""
    if get_reasoning_provider() in ("groq", "ollama"):
        return "llm"
    return "local_ml"


def _strip_thinking_and_fences(raw: str) -> str:
    cleaned = re.sub(r"<think>.*?</think>", "", raw, flags=re.DOTALL | re.IGNORECASE).strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    return cleaned.strip()


def extract_json_payload(raw: str, *, expect_array: bool) -> Any | None:
    """Extract and parse the outermost JSON array or object from noisy LLM output."""
    text = _strip_thinking_and_fences(raw)
    if not text:
        return None

    open_ch = "[" if expect_array else "{"
    close_ch = "]" if expect_array else "}"

    # Fast path
    try:
        parsed = json.loads(text)
        if expect_array and isinstance(parsed, list):
            return parsed
        if not expect_array and isinstance(parsed, dict):
            return parsed
        if expect_array and isinstance(parsed, dict):
            for key in ("items", "results", "personas", "reactions", "data"):
                if isinstance(parsed.get(key), list):
                    return parsed[key]
    except json.JSONDecodeError:
        pass

    # Balanced bracket scan respecting JSON strings
    start = text.find(open_ch)
    if start == -1:
        if expect_array:
            obj_start = text.find("{")
            if obj_start != -1:
                parsed_obj = extract_json_payload(text[obj_start:], expect_array=False)
                if isinstance(parsed_obj, dict):
                    for key in ("items", "results", "personas", "reactions", "data"):
                        if isinstance(parsed_obj.get(key), list):
                            return parsed_obj[key]
        return None

    depth = 0
    in_string = False
    escape = False
    for idx in range(start, len(text)):
        ch = text[idx]
        if escape:
            escape = False
            continue
        if ch == "\\" and in_string:
            escape = True
            continue
        if ch == '"':
            in_string = not in_string
            continue
        if in_string:
            continue
        if ch == open_ch:
            depth += 1
        elif ch == close_ch:
            depth -= 1
            if depth == 0:
                candidate = text[start : idx + 1]
                try:
                    return json.loads(candidate)
                except json.JSONDecodeError:
                    break
    return None


async def _call_groq_messages(
    messages: list[dict[str, str]],
    *,
    max_tokens: int = 2400,
    temperature: float = 0.7,
    stats: BatchCallStats | None = None,
) -> str | None:
    if not settings.groq_api_key:
        return None

    url = "https://api.groq.com/openai/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {settings.groq_api_key}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": settings.groq_model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }

    async with _GROQ_SEMAPHORE:
        async with httpx.AsyncClient(timeout=35.0) as client:
            for attempt in range(3):
                try:
                    if stats is not None:
                        stats.groq_calls += 1
                    resp = await client.post(url, headers=headers, json=payload)
                    if resp.status_code == 429 or resp.status_code >= 500:
                        if attempt >= 2:
                            logger.warning(
                                "Groq HTTP %s exhausted retries; falling back to local_ml for batch",
                                resp.status_code,
                            )
                            return None
                        retry_after = resp.headers.get("Retry-After")
                        delay = float(2 ** (attempt + 1))
                        if retry_after:
                            try:
                                delay = max(1.0, min(6.0, float(retry_after)))
                            except ValueError:
                                pass
                        if stats is not None:
                            stats.retries += 1
                        logger.warning(
                            "Groq HTTP %s; backing off %.1fs (attempt %d/2)",
                            resp.status_code,
                            delay,
                            attempt + 1,
                        )
                        await asyncio.sleep(delay)
                        continue

                    if resp.status_code >= 400:
                        logger.warning("Groq non-retryable HTTP %s", resp.status_code)
                        return None

                    data = resp.json()
                    content = (
                        data.get("choices", [{}])[0]
                        .get("message", {})
                        .get("content")
                        or ""
                    ).strip()
                    return content or None
                except (httpx.TimeoutException, httpx.TransportError) as exc:
                    if attempt >= 2:
                        logger.warning(
                            "Groq transport failure after retries: %s",
                            type(exc).__name__,
                        )
                        return None
                    if stats is not None:
                        stats.retries += 1
                    await asyncio.sleep(float(2 ** (attempt + 1)))
    return None


async def _call_ollama_messages(
    messages: list[dict[str, str]],
    *,
    temperature: float = 0.7,
    stats: BatchCallStats | None = None,
) -> str | None:
    if not (settings.ollama_base_url and settings.ollama_model):
        return None
    endpoint = f"{settings.ollama_base_url.rstrip('/')}/api/chat"
    payload = {
        "model": settings.ollama_model,
        "messages": messages,
        "stream": False,
        "options": {"temperature": temperature},
    }
    async with _OLLAMA_SEMAPHORE:
        try:
            if stats is not None:
                stats.ollama_calls += 1
            async with httpx.AsyncClient(timeout=60.0) as client:
                resp = await client.post(endpoint, json=payload)
                resp.raise_for_status()
                data = resp.json()
                return (data.get("message", {}).get("content") or "").strip() or None
        except Exception as exc:
            logger.warning("Ollama call failed (%s); falling back", type(exc).__name__)
            return None


async def call_crowd_llm(
    messages: list[dict[str, str]],
    *,
    max_tokens: int = 2400,
    temperature: float = 0.7,
    stats: BatchCallStats | None = None,
) -> tuple[str | None, str]:
    """Route a prompt to Groq -> Ollama -> local_ml without exposing credentials."""
    if settings.groq_api_key:
        text = await _call_groq_messages(
            messages,
            max_tokens=max_tokens,
            temperature=temperature,
            stats=stats,
        )
        if text:
            return text, "groq"

    if settings.ollama_base_url and settings.ollama_model:
        text = await _call_ollama_messages(
            messages,
            temperature=temperature,
            stats=stats,
        )
        if text:
            return text, "ollama"

    return None, "local_ml"


def _visual_cue(top_vibe: str) -> str:
    lower = (top_vibe or "").lower()
    if "cluttered" in lower or "spammy" in lower or "cheap" in lower:
        return "spammy"
    if "premium" in lower or "trustworthy" in lower:
        return "premium"
    if "trendy" in lower or "streetwear" in lower:
        return "trendy"
    if "budget" in lower:
        return "budget"
    return "neutral"


def _with_article(phrase: str) -> str:
    clean = phrase.strip()
    if not clean:
        return "a shopper"
    article = "an" if clean[0].lower() in "aeiou" else "a"
    return f"{article} {clean}"


def _verdict_from_prob_ratio(prob_0_to_1: float) -> str:
    if prob_0_to_1 >= 0.65:
        return "BUY"
    if prob_0_to_1 >= 0.30:
        return "CLICK"
    return "IGNORE"


def _local_round1_monologue(
    *,
    persona: dict[str, Any],
    ad: dict[str, Any],
    ad_intel: dict[str, Any],
    currency: str,
    quant_buy_prob: float,
    budget_fit_modifier: float,
    top_vibe: str,
) -> str:
    rng = random.Random(f"{persona['id']}:{ad['variant']}:r1:v25")
    price = float(ad.get("price", 0))
    discount = float(ad.get("discount_percent", 0))
    effective_price = price * (1.0 - discount / 100.0)
    price_str = format_price(effective_price, currency)
    budget_val = float(persona.get("monthly_disposable_budget") or 10000.0)
    budget_str = format_price(budget_val, currency)
    headline = (ad.get("headline") or "this product").strip()
    brand = ad_intel.get("brand_name") or "this brand"
    brand_tier = ad_intel.get("brand_tier", "unknown")
    positioning = ad_intel.get("price_positioning", "fair")
    missing_trust = ad_intel.get("missing_trust_signals") or []
    competitors = ad_intel.get("competitor_benchmarks") or []
    comp_name = competitors[0]["name"] if competitors else (ad.get("competitor_context") or "")
    cat_name = CATEGORY_LABELS.get(int(persona["product_category"]), "this category").lower()
    cue = _visual_cue(top_vibe)
    role_phrase = _with_article((persona.get("archetype") or "Shopper").lower())
    city = persona["city"]
    warm = bool(persona.get("loyalty_program"))

    # Determine inclination bucket directly from Stage 3 quantitative prior
    if quant_buy_prob >= 0.62:
        pool = [
            f"At {price_str}, \"{headline}\" fits easily inside my {budget_str} monthly shopping budget, and {brand}'s creative looks clean enough to order today.",
            f"I already trust {brand} and know what I'm getting here in {city}—I'm ready to add this to cart and buy right now.",
        ]
        if discount >= 15:
            pool.append(
                f"With {discount:.0f}% off bringing it to {price_str}, this is well-priced for {cat_name}. Definitely purchasing immediately."
            )
        if warm:
            pool.append(
                f"As a repeat buyer of {brand}, this appeals strongly and matches what I want—heading straight to checkout."
            )
        return rng.choice(pool)

    if quant_buy_prob >= 0.34:
        pool = [
            f"Looks somewhat interesting from {brand}, so I might click to check details, though spending {price_str} out of my {budget_str} monthly budget gives me pause.",
            f"Curious enough to browse reviews and compare {brand} against {comp_name or 'alternatives'} at {price_str}, but I am undecided on purchasing yet.",
        ]
        if missing_trust:
            sig = missing_trust[0]
            pool.append(
                f"\" {headline} \" caught my eye in {city}, yet not seeing {sig.lower()} upfront makes me hesitant—I'll click to check the return policy before deciding."
            )
        if cue == "spammy":
            pool.append(
                f"The creative feels a bit cluttered for {price_str}, though as {role_phrase} I'll still tap once to verify real customer photos."
            )
        return rng.choice(pool).replace('" ', '"').replace(' "', '"')

    # Low prior -> skeptical / pass
    pool = [
        f"Hard pass at {price_str}—that eats way too much of my {budget_str} monthly discretionary budget for {cat_name}, and it feels overpriced.",
        f"Too many doubts about value at {price_str}: no way I am buying this right now when {comp_name or 'other brands'} offer better pricing.",
    ]
    if budget_fit_modifier <= -0.18 or (effective_price / max(budget_val, 1.0)) >= 0.45:
        pool.append(
            f"Way outside my {budget_str}/mo budget in {city}—{price_str} with only {discount:.0f}% off is an instant scroll-past."
        )
    if brand_tier == "unknown" or not warm:
        missing_txt = f" without {missing_trust[0].lower()}" if missing_trust else ""
        pool.append(
            f"Not convinced by {brand} at {price_str}{missing_txt}; feels risky for a cold purchase, so I'm scrolling past without clicking."
        )
    if positioning in ("premium", "overpriced") and discount <= 5:
        pool.append(
            f"Paying {price_str} at full price with 0% discount feels steep—I'm skeptical and skipping this ad."
        )
    return rng.choice(pool)


async def generate_round1_monologues_batched(
    *,
    personas: list[dict[str, Any]],
    evaluations: list[dict[str, Any]],
    ad: dict[str, Any],
    ad_intel: dict[str, Any],
    currency: str,
    top_vibe: str,
    visual_modifier: float,
    stats: BatchCallStats,
) -> dict[str, dict[str, Any]]:
    """
    Generate Round 1 monologues in batches of 10 personas via Groq/Ollama,
    falling back per-persona to grounded local_ml if needed.
    Returns dict keyed by persona_id -> {"monologue": str, "provider": str}.
    """
    eval_by_id = {e["persona_id"]: e for e in evaluations}
    persona_by_id = {p["id"]: p for p in personas}
    provider = get_reasoning_provider()

    price = float(ad.get("price", 0))
    discount = float(ad.get("discount_percent", 0))
    effective_price = price * (1.0 - discount / 100.0)
    price_str = format_price(effective_price, currency)
    orig_price_str = format_price(price, currency)

    results: dict[str, dict[str, Any]] = {}

    if provider == "local_ml":
        for p in personas:
            ev = eval_by_id[p["id"]]
            stats.local_fallback_personas += 1
            results[p["id"]] = {
                "monologue": _local_round1_monologue(
                    persona=p,
                    ad=ad,
                    ad_intel=ad_intel,
                    currency=currency,
                    quant_buy_prob=ev["quant_buy_prob"],
                    budget_fit_modifier=ev["budget_fit_modifier"],
                    top_vibe=top_vibe,
                ),
                "provider": "local_ml",
            }
        return results

    competitors_str = ", ".join(
        f"{c['name']} ({c['price_range']})"
        for c in (ad_intel.get("competitor_benchmarks") or [])[:3]
    ) or (ad.get("competitor_context") or "none cited")
    trust_have = ", ".join(ad_intel.get("detected_trust_signals") or []) or "none detected"
    trust_missing = ", ".join(ad_intel.get("missing_trust_signals") or []) or "none"

    async def _run_batch(batch_personas: list[dict[str, Any]]) -> None:
        persona_lines = []
        for p in batch_personas:
            ev = eval_by_id[p["id"]]
            q_pct = round(ev["quant_buy_prob"] * 100.0, 1)
            budget_str = format_price(float(p.get("monthly_disposable_budget") or 10000.0), currency)
            persona_lines.append(
                {
                    "persona_id": p["id"],
                    "name": p["name"],
                    "age": p["age"],
                    "city": p["city"],
                    "archetype": p["archetype"],
                    "network_role": p["network_role"],
                    "warm_brand_buyer": bool(p["loyalty_program"]),
                    "monthly_disposable_budget": budget_str,
                    "quantitative_gut_inclination_pct": q_pct,
                }
            )

        system_msg = (
            "You simulate realistic consumer ad reactions. Be candid, sharp, and specific—never robotic or overly polite. "
            "Output ONLY a valid JSON array with no markdown or prose."
        )
        user_msg = (
            f"Ad Variant {ad['variant']}:\n"
            f"- Brand: {ad_intel.get('brand_name')} (tier: {ad_intel.get('brand_tier')})\n"
            f"- Headline: {ad.get('headline')}\n"
            f"- Copy: {ad.get('copy') or '(none)'}\n"
            f"- Listed Price: {orig_price_str} | Effective Price: {price_str} ({discount:.0f}% off)\n"
            f"- Market Positioning: {ad_intel.get('price_positioning')} (market avg ~{format_price(float(ad_intel.get('market_avg_price') or price), currency)})\n"
            f"- Competitors: {competitors_str}\n"
            f"- Visual Perception (CLIP): {top_vibe} (modifier {visual_modifier:+.1f}%)\n"
            f"- Trust signals present: {trust_have} | Missing: {trust_missing}\n\n"
            f"Shoppers ({len(batch_personas)}):\n"
            f"{json.dumps(persona_lines, ensure_ascii=False)}\n\n"
            f"Instructions:\n"
            f"For EACH shopper above, write a 1-2 sentence candid reaction reflecting their monthly budget vs {price_str}, "
            f"brand familiarity (warm vs cold), missing trust signals, competitors, and quantitative gut inclination "
            f"(high >=65% sounds ready to buy, mid 30-64% sounds curious/hesitant, low <30% sounds skeptical/passing).\n"
            f"Return STRICT JSON array of {len(batch_personas)} objects: "
            f'[{{"persona_id": "...", "monologue": "..."}}]'
        )

        parsed_map: dict[str, str] = {}
        for retry_idx in range(2):
            prompt_messages = [{"role": "system", "content": system_msg}, {"role": "user", "content": user_msg}]
            if retry_idx == 1:
                prompt_messages.append(
                    {
                        "role": "user",
                        "content": (
                            f"Your previous response was incomplete or invalid JSON. Return ONLY a raw JSON array of "
                            f"{len(batch_personas)} objects matching exact persona_id keys: "
                            f"{[p['id'] for p in batch_personas]}"
                        ),
                    }
                )
            raw_text, used_prov = await call_crowd_llm(
                prompt_messages, max_tokens=2800, temperature=0.75, stats=stats
            )
            if not raw_text:
                break
            parsed_list = extract_json_payload(raw_text, expect_array=True)
            if isinstance(parsed_list, list):
                for item in parsed_list:
                    if isinstance(item, dict) and item.get("persona_id") and item.get("monologue"):
                        pid = str(item["persona_id"]).strip()
                        if pid in persona_by_id:
                            parsed_map[pid] = str(item["monologue"]).strip()
            if len(parsed_map) == len(batch_personas):
                break
            if retry_idx == 0:
                stats.retries += 1

        for p in batch_personas:
            pid = p["id"]
            if pid in parsed_map and parsed_map[pid]:
                results[pid] = {"monologue": parsed_map[pid], "provider": provider}
            else:
                ev = eval_by_id[pid]
                stats.local_fallback_personas += 1
                results[pid] = {
                    "monologue": _local_round1_monologue(
                        persona=p,
                        ad=ad,
                        ad_intel=ad_intel,
                        currency=currency,
                        quant_buy_prob=ev["quant_buy_prob"],
                        budget_fit_modifier=ev["budget_fit_modifier"],
                        top_vibe=top_vibe,
                    ),
                    "provider": "local_ml",
                }

    batches = [personas[i : i + BATCH_SIZE] for i in range(0, len(personas), BATCH_SIZE)]
    await asyncio.gather(*(_run_batch(b) for b in batches))
    return results


def _local_round2_person(
    *,
    persona: dict[str, Any],
    r1_eval: dict[str, Any],
    hot_comments: list[dict[str, Any]],
    ad: dict[str, Any],
) -> dict[str, Any]:
    r1_verdict = r1_eval["verdict"]
    r1_prob = float(r1_eval["adjusted_prob"]) / 100.0
    role = persona["network_role"]

    sentiment_weights = {"BUY": 1.0, "CLICK": 0.0, "IGNORE": -1.0}
    avg_sentiment = (
        sum(sentiment_weights.get(c["verdict"], 0.0) for c in hot_comments)
        / max(1, len(hot_comments))
    )

    rng = random.Random(f"{persona['id']}:{ad['variant']}:r2:v25")
    if role == "follower":
        social_delta = avg_sentiment * rng.uniform(0.06, 0.13)
    else:
        if avg_sentiment >= 0:
            social_delta = avg_sentiment * rng.uniform(0.015, 0.045)
        else:
            social_delta = avg_sentiment * rng.uniform(0.075, 0.145)

    new_prob = max(0.01, min(0.99, r1_prob + social_delta))
    new_verdict = _verdict_from_prob_ratio(new_prob)
    changed = new_verdict != r1_verdict

    if social_delta >= 0:
        relevant_peers = [c for c in hot_comments if c["verdict"] in ("BUY", "CLICK")] or hot_comments
    else:
        relevant_peers = [c for c in hot_comments if c["verdict"] in ("IGNORE", "CLICK")] or hot_comments
    peer = rng.choice(relevant_peers) if relevant_peers else None

    if changed and peer:
        if new_verdict == "BUY":
            text = (
                f"After seeing {peer['name']} from {peer['city']} vouch for it in the comments, "
                f"I'm moving from {r1_verdict} to BUY—peer validation pushed me over."
            )
        elif new_verdict == "CLICK":
            if r1_verdict == "BUY":
                text = (
                    f"{peer['name']}'s comment gave me second thoughts—stepping back from BUY to CLICK "
                    f"to check details first."
                )
            else:
                text = (
                    f"Seeing {peer['name']} discuss real details made me upgrade from IGNORE to CLICK."
                )
        else:
            text = (
                f"Reading {peer['name']}'s critique in the comments sealed it—shifting from {r1_verdict} to IGNORE."
            )
    elif peer:
        text = (
            f"Saw {peer['name']}'s comment from {peer['city']} in the thread, "
            f"and I'm sticking with {r1_verdict}."
        )
    else:
        text = r1_eval["monologue"]

    return {
        "persona_id": persona["id"],
        "variant": ad["variant"],
        "round": 2,
        "raw_ml_prob": r1_eval["raw_ml_prob"],
        "visual_modifier": r1_eval["visual_modifier"],
        "skepticism_modifier": r1_eval["skepticism_modifier"],
        "quant_buy_prob": r1_eval.get("quant_buy_prob"),
        "ssr_buy_score": r1_eval.get("ssr_buy_score"),
        "budget_fit_modifier": r1_eval.get("budget_fit_modifier"),
        "hot_score": r1_eval.get("hot_score"),
        "adjusted_prob": round(new_prob * 100.0, 2),
        "verdict": new_verdict,
        "changed_mind": changed,
        "influenced_by_persona_id": peer["persona_id"] if (changed and peer) else None,
        "influenced_by": peer["name"] if (changed and peer) else None,
        "monologue": text,
    }


async def evaluate_round2_batched(
    *,
    personas: list[dict[str, Any]],
    round1_map: dict[str, dict[str, Any]],
    hot_comments: list[dict[str, Any]],
    ad: dict[str, Any],
    currency: str,
    stats: BatchCallStats,
) -> list[dict[str, Any]]:
    """Run Round 2 word-of-mouth contagion in batches of 10 personas."""
    hot_ids = {c["persona_id"] for c in hot_comments}
    hot_by_id = {c["persona_id"]: c for c in hot_comments}
    hot_by_name = {c["name"].lower(): c for c in hot_comments}

    results_by_id: dict[str, dict[str, Any]] = {}
    targets: list[dict[str, Any]] = []

    for p in personas:
        r1 = round1_map[p["id"]]
        if p["id"] in hot_ids or p["network_role"] == "vocal_influencer":
            # Anchors of the public thread hold steady in Round 2
            results_by_id[p["id"]] = {
                "persona_id": p["id"],
                "variant": ad["variant"],
                "round": 2,
                "raw_ml_prob": r1["raw_ml_prob"],
                "visual_modifier": r1["visual_modifier"],
                "skepticism_modifier": r1["skepticism_modifier"],
                "quant_buy_prob": r1.get("quant_buy_prob"),
                "ssr_buy_score": r1.get("ssr_buy_score"),
                "budget_fit_modifier": r1.get("budget_fit_modifier"),
                "hot_score": r1.get("hot_score"),
                "adjusted_prob": r1["adjusted_prob"],
                "verdict": r1["verdict"],
                "changed_mind": False,
                "influenced_by_persona_id": None,
                "influenced_by": None,
                "monologue": r1["monologue"],
            }
        else:
            targets.append(p)

    provider = get_reasoning_provider()
    if provider == "local_ml" or not targets or not hot_comments:
        for p in targets:
            stats.local_fallback_personas += 1
            results_by_id[p["id"]] = _local_round2_person(
                persona=p,
                r1_eval=round1_map[p["id"]],
                hot_comments=hot_comments,
                ad=ad,
            )
        return [results_by_id[p["id"]] for p in personas]

    thread_summary = [
        {
            "persona_id": c["persona_id"],
            "name": c["name"],
            "city": c["city"],
            "verdict": c["verdict"],
            "comment": c["monologue"],
        }
        for c in hot_comments
    ]
    price_str = format_price(
        float(ad.get("price", 0)) * (1.0 - float(ad.get("discount_percent", 0)) / 100.0),
        currency,
    )

    async def _run_r2_batch(batch: list[dict[str, Any]]) -> None:
        batch_inputs = []
        for p in batch:
            r1 = round1_map[p["id"]]
            batch_inputs.append(
                {
                    "persona_id": p["id"],
                    "name": p["name"],
                    "city": p["city"],
                    "network_role": p["network_role"],
                    "round_1_decision": r1["verdict"],
                    "round_1_prob_pct": r1["adjusted_prob"],
                    "round_1_thought": r1["monologue"],
                }
            )

        system_msg = (
            "You simulate Round 2 social contagion in an ad comment section. "
            "Most shoppers keep their Round 1 verdict unless peer objections or praise shift borderline doubts. "
            "Output ONLY a valid JSON array."
        )
        user_msg = (
            f"Ad: \"{ad.get('headline')}\" ({price_str}).\n"
            f"Top 6 Public Comments (OASIS hot comments):\n{json.dumps(thread_summary, ensure_ascii=False)}\n\n"
            f"Shoppers reading these comments ({len(batch)}):\n{json.dumps(batch_inputs, ensure_ascii=False)}\n\n"
            f"Return STRICT JSON array of {len(batch)} objects:\n"
            f'[{{"persona_id": "...", "changed_mind": true/false, "round_2_decision": "BUY"|"CLICK"|"IGNORE", '
            f'"round_2_reason": "1-2 candid sentences reacting to the comments", '
            f'"influenced_by_persona_id": "<exact persona_id from Top 6 comments if changed_mind=true, else null>"}}]'
        )

        parsed_items: dict[str, dict[str, Any]] = {}
        for retry_idx in range(2):
            msgs = [{"role": "system", "content": system_msg}, {"role": "user", "content": user_msg}]
            if retry_idx == 1:
                msgs.append(
                    {
                        "role": "user",
                        "content": f"Return ONLY a valid JSON array for exact persona_ids {[p['id'] for p in batch]}.",
                    }
                )
            raw_text, _ = await call_crowd_llm(
                msgs, max_tokens=2600, temperature=0.65, stats=stats
            )
            if not raw_text:
                break
            arr = extract_json_payload(raw_text, expect_array=True)
            if isinstance(arr, list):
                for item in arr:
                    if isinstance(item, dict) and item.get("persona_id"):
                        pid = str(item["persona_id"]).strip()
                        if pid in round1_map:
                            parsed_items[pid] = item
            if len(parsed_items) == len(batch):
                break
            if retry_idx == 0:
                stats.retries += 1

        for p in batch:
            pid = p["id"]
            r1 = round1_map[pid]
            item = parsed_items.get(pid)
            if not item:
                stats.local_fallback_personas += 1
                results_by_id[pid] = _local_round2_person(
                    persona=p,
                    r1_eval=r1,
                    hot_comments=hot_comments,
                    ad=ad,
                )
                continue

            new_verdict = str(item.get("round_2_decision", r1["verdict"])).upper().strip()
            if new_verdict not in ("BUY", "CLICK", "IGNORE"):
                new_verdict = r1["verdict"]
            changed = new_verdict != r1["verdict"]
            reason = str(item.get("round_2_reason") or r1["monologue"]).strip()

            inf_id_raw = item.get("influenced_by_persona_id")
            inf_id: str | None = None
            inf_name: str | None = None
            if changed:
                if inf_id_raw and str(inf_id_raw) in hot_by_id:
                    inf_id = str(inf_id_raw)
                elif inf_id_raw and str(inf_id_raw).lower() in hot_by_name:
                    inf_id = hot_by_name[str(inf_id_raw).lower()]["persona_id"]
                else:
                    # Match directional peer cleanly
                    wanted = ("BUY", "CLICK") if new_verdict == "BUY" else ("IGNORE", "CLICK")
                    cand = next((c for c in hot_comments if c["verdict"] in wanted), hot_comments[0])
                    inf_id = cand["persona_id"]
                inf_name = hot_by_id[inf_id]["name"]

            if changed:
                if new_verdict == "BUY":
                    new_prob = max(68.0, float(r1["adjusted_prob"]) + 14.0)
                elif new_verdict == "CLICK":
                    new_prob = 48.0
                else:
                    new_prob = min(24.0, float(r1["adjusted_prob"]) - 14.0)
                new_prob = round(max(1.0, min(99.0, new_prob)), 2)
            else:
                new_prob = r1["adjusted_prob"]

            results_by_id[pid] = {
                "persona_id": pid,
                "variant": ad["variant"],
                "round": 2,
                "raw_ml_prob": r1["raw_ml_prob"],
                "visual_modifier": r1["visual_modifier"],
                "skepticism_modifier": r1["skepticism_modifier"],
                "quant_buy_prob": r1.get("quant_buy_prob"),
                "ssr_buy_score": r1.get("ssr_buy_score"),
                "budget_fit_modifier": r1.get("budget_fit_modifier"),
                "hot_score": r1.get("hot_score"),
                "adjusted_prob": new_prob,
                "verdict": new_verdict,
                "changed_mind": changed,
                "influenced_by_persona_id": inf_id,
                "influenced_by": inf_name,
                "monologue": reason,
            }

    batches = [targets[i : i + BATCH_SIZE] for i in range(0, len(targets), BATCH_SIZE)]
    await asyncio.gather(*(_run_r2_batch(b) for b in batches))
    return [results_by_id[p["id"]] for p in personas]


async def generate_what_if_reactions_batched(
    *,
    personas: list[dict[str, Any]],
    evaluations_after: list[dict[str, Any]],
    before_map: dict[str, dict[str, Any]],
    ad_after: dict[str, Any],
    ad_intel_after: dict[str, Any],
    currency: str,
    what_if_desc: str,
    top_vibe: str,
    stats: BatchCallStats,
) -> dict[str, str]:
    """Generate batched reactions for a God's-Eye What-If injection."""
    eval_by_id = {e["persona_id"]: e for e in evaluations_after}
    persona_by_id = {p["id"]: p for p in personas}
    provider = get_reasoning_provider()
    price_str = format_price(
        float(ad_after["price"]) * (1.0 - float(ad_after["discount_percent"]) / 100.0),
        currency,
    )

    reactions: dict[str, str] = {}

    def _local_what_if_text(p: dict[str, Any]) -> str:
        ev = eval_by_id[p["id"]]
        prev = before_map.get(p["id"]) or {"verdict": "CLICK"}
        q_pct = round(ev["quant_buy_prob"] * 100.0, 1)
        budget_str = format_price(float(p.get("monthly_disposable_budget") or 10000.0), currency)
        if ev["quant_buy_prob"] >= 0.62 and prev.get("verdict") != "BUY":
            return (
                f"With {what_if_desc}, bringing it to {price_str} on my {budget_str}/mo budget tips me into buying right away!"
            )
        if ev["quant_buy_prob"] >= 0.35 and prev.get("verdict") == "IGNORE":
            return (
                f"Okay, {what_if_desc} makes {price_str} way less risky—I'd click through now to inspect the product."
            )
        return _local_round1_monologue(
            persona=p,
            ad=ad_after,
            ad_intel=ad_intel_after,
            currency=currency,
            quant_buy_prob=ev["quant_buy_prob"],
            budget_fit_modifier=ev["budget_fit_modifier"],
            top_vibe=top_vibe,
        )

    if provider == "local_ml":
        for p in personas:
            stats.local_fallback_personas += 1
            reactions[p["id"]] = _local_what_if_text(p)
        return reactions

    async def _run_batch(batch: list[dict[str, Any]]) -> None:
        items_in = []
        for p in batch:
            ev = eval_by_id[p["id"]]
            prev = before_map.get(p["id"]) or {"verdict": "CLICK"}
            items_in.append(
                {
                    "persona_id": p["id"],
                    "name": p["name"],
                    "city": p["city"],
                    "archetype": p.get("archetype") or "Shopper",
                    "monthly_disposable_budget": format_price(
                        float(p.get("monthly_disposable_budget") or 10000.0), currency
                    ),
                    "previous_verdict": prev.get("verdict", "CLICK"),
                    "new_quant_inclination_pct": round(ev["quant_buy_prob"] * 100.0, 1),
                }
            )
        system_msg = (
            "You simulate how synthetic shoppers react when a marketer modifies an ad offer/price/trust signals. "
            "Output ONLY a valid JSON array."
        )
        user_msg = (
            f"Updated Ad: \"{ad_after['headline']}\" | Effective Price: {price_str} "
            f"({ad_after['discount_percent']:.0f}% off)\n"
            f"What-If Change Applied: {what_if_desc}\n"
            f"Trust Signals Now Present: {', '.join(ad_intel_after.get('detected_trust_signals') or []) or 'none'}\n\n"
            f"Shoppers ({len(batch)}):\n{json.dumps(items_in, ensure_ascii=False)}\n\n"
            f'Return STRICT JSON array: [{{"persona_id": "...", "monologue": "1-2 candid sentences reacting to the updated offer"}}]'
        )

        parsed_map: dict[str, str] = {}
        try:
            for retry_idx in range(2):
                msgs = [{"role": "system", "content": system_msg}, {"role": "user", "content": user_msg}]
                if retry_idx == 1:
                    msgs.append(
                        {
                            "role": "user",
                            "content": f"Return ONLY valid JSON array with exact persona_ids {[p['id'] for p in batch]}.",
                        }
                    )
                raw_text, _ = await call_crowd_llm(
                    msgs, max_tokens=2800, temperature=0.7, stats=stats
                )
                if not raw_text:
                    break
                arr = extract_json_payload(raw_text, expect_array=True)
                if isinstance(arr, list):
                    for obj in arr:
                        if isinstance(obj, dict) and obj.get("persona_id") and obj.get("monologue"):
                            pid = str(obj["persona_id"]).strip()
                            if pid in persona_by_id:
                                parsed_map[pid] = str(obj["monologue"]).strip()
                if len(parsed_map) == len(batch):
                    break
                if retry_idx == 0:
                    stats.retries += 1
        except Exception as exc:
            logger.warning("What-If batch fallback due to error: %s", exc)

        for p in batch:
            pid = p["id"]
            if pid in parsed_map:
                reactions[pid] = parsed_map[pid]
            else:
                stats.local_fallback_personas += 1
                reactions[pid] = _local_what_if_text(p)

    batches = [
        personas[i : i + WHAT_IF_BATCH_SIZE]
        for i in range(0, len(personas), WHAT_IF_BATCH_SIZE)
    ]
    await asyncio.gather(*(_run_batch(b) for b in batches))
    return reactions


async def generate_focus_group_reply(
    *,
    simulation: dict[str, Any],
    persona: dict[str, Any],
    responses: list[dict[str, Any]],
    history: list[dict[str, Any]],
    user_message: str,
) -> tuple[str, str, str]:
    """Generate an in-character 1-on-1 focus group reply -> (reply, reasoning_mode, provider)."""
    provider = get_reasoning_provider()
    mode = get_reasoning_mode()
    currency = simulation.get("currency", "INR")
    ad_a = simulation["ad_a"]
    ad_b = simulation.get("ad_b")

    preferred_resp = next(
        (r for r in reversed(responses) if r["verdict"] in ("IGNORE", "CLICK")),
        responses[-1] if responses else None,
    )
    active_variant = preferred_resp["variant"] if preferred_resp else "A"
    variant_responses = [r for r in responses if r["variant"] == active_variant]
    latest_resp = (
        max(variant_responses, key=lambda r: r["round"])
        if variant_responses
        else preferred_resp
    )
    r1_resp = next((r for r in variant_responses if r["round"] == 1), latest_resp)
    active_ad = ad_b if (active_variant == "B" and ad_b) else ad_a

    verdict = latest_resp["verdict"] if latest_resp else "CLICK"
    prob = float(latest_resp["adjusted_prob"]) if latest_resp else 50.0
    monologue = latest_resp["monologue"] if latest_resp else ""
    budget_val = persona.get("monthly_disposable_budget")
    budget_str = (
        format_price(float(budget_val), currency)
        if budget_val
        else persona["display_income"]
    )

    if provider != "local_ml":
        history_lines = "\n".join(
            f"{'Marketer' if m['role'] == 'user' else persona['name']}: {m['content']}"
            for m in history[-8:]
        )
        ad_summary = (
            f"Ad A: \"{ad_a['headline']}\" ({format_price(float(ad_a['price']), currency)}, "
            f"{ad_a['discount_percent']}% off)"
        )
        if ad_b:
            ad_summary += (
                f" vs Ad B: \"{ad_b['headline']}\" ({format_price(float(ad_b['price']), currency)}, "
                f"{ad_b['discount_percent']}% off)"
            )
        prompt = (
            f"You are in a 1-on-1 market research focus group.\n"
            f"Persona: {persona['name']}, age {persona['age']}, {persona['city']}, {persona['archetype']}, "
            f"income {persona['display_income']}, monthly disposable shopping budget ~{budget_str}, "
            f"role {persona['network_role']}, warm brand buyer: {bool(persona['loyalty_program'])}.\n"
            f"Campaign tested: {ad_summary}.\n"
            f"Your decision on Variant {active_variant}: {verdict} ({prob:.1f}% buy score). "
            f"Your prior reaction: \"{monologue}\"\n"
            f"Recent chat:\n{history_lines or '(none)'}\n\n"
            f"Marketer asks: \"{user_message}\"\n"
            f"Reply candidly in 2-3 sentences strictly in character. Tell them honestly whether their proposal "
            f"changes your decision or still leaves friction."
        )
        reply, used_prov = await call_crowd_llm(
            [{"role": "user", "content": prompt}], max_tokens=450, temperature=0.75
        )
        if reply:
            return _strip_thinking_and_fences(reply), "llm", used_prov

    # Grounded local_ml focus-group responder
    q = user_message.lower()
    price_str = format_price(float(active_ad.get("price", 0)), currency)
    discount_val = float(active_ad.get("discount_percent", 0))
    headline = active_ad.get("headline", "this ad")
    r1_verdict = r1_resp["verdict"] if r1_resp else verdict
    variant_label = f"Variant {active_variant}" if ad_b else "your ad"

    if any(k in q for k in ("cod", "cash on delivery", "pay on delivery")):
        if verdict == "BUY":
            return (
                f"Cash on Delivery is a nice bonus—I was already at {prob:.1f}% (BUY) on {variant_label}, "
                f"and COD removes any last delivery anxiety here in {persona['city']}."
            ), "local_ml", "local_ml"
        return (
            f"Adding Cash on Delivery actually helps a lot—my {r1_verdict} ({prob:.1f}%) on {variant_label} "
            f"came from not fully trusting an unfamiliar checkout at {price_str}. With COD, I'd seriously consider ordering."
        ), "local_ml", "local_ml"

    if any(k in q for k in ("free shipping", "free delivery", "shipping")):
        return (
            f"Hidden shipping fees at checkout are a big friction point on my {budget_str}/mo budget. "
            f"Making free shipping explicit right in \"{headline}\" would lift my interest from {prob:.1f}% ({verdict}) noticeably."
        ), "local_ml", "local_ml"

    if any(k in q for k in ("discount", "off", "coupon", "deal", "price", "cheaper", "%")):
        if verdict == "BUY":
            return (
                f"I already leaned BUY at {prob:.1f}% with {discount_val:.0f}% off, so an even sharper offer "
                f"would easily lock in a repeat order from me."
            ), "local_ml", "local_ml"
        return (
            f"Right now at {price_str} ({discount_val:.0f}% off) vs my {budget_str}/mo budget, my score landed at {prob:.1f}% ({verdict}). "
            f"If you bump the incentive above 25–30% or drop the entry price, {_with_article(persona['archetype'].lower())} like me moves closer to buying."
        ), "local_ml", "local_ml"

    if any(k in q for k in ("warranty", "guarantee", "refund", "return", "review", "proof", "video")):
        return (
            f"That directly addresses why I felt hesitant at {prob:.1f}% ({verdict}). "
            f"Showing real customer proof and a clear 7-day return guarantee upfront would make me trust \"{headline}\" far more."
        ), "local_ml", "local_ml"

    return (
        f"Speaking honestly from {persona['city']} as {_with_article(persona['archetype'].lower())}: at {price_str} "
        f"(budget {budget_str}/mo) my score on {variant_label} settled at {prob:.1f}% ({verdict}). If that update makes the value clearer and cuts checkout risk, "
        f"I'd revisit the ad—otherwise my original reaction stands: \"{monologue}\""
    ), mode, "local_ml"
