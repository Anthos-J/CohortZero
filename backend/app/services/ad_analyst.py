from __future__ import annotations

import asyncio
import logging
import mimetypes
from pathlib import Path
from typing import Any

from ..config import settings
from ..schemas import AdIntel, CompetitorBenchmark, GroundingSource
from .llm_service import call_crowd_llm, extract_json_payload
from .persona_factory import CATEGORY_LABELS, format_price

logger = logging.getLogger("cohortzero.ad_analyst")

ESTABLISHED_BRANDS = {
    "nike", "adidas", "puma", "reebok", "apple", "samsung", "sony", "oneplus",
    "boat", "noise", "nykaa", "zara", "h&m", "uniqlo", "dyson", "philips",
    "lg", "lenovo", "dell", "hp", "asus", "xiaomi", "realme", "vivo", "oppo",
    "levis", "levi's", "under armour", "asics", "new balance", "skechers",
    "myntra", "decathlon", "sephora", "loreal", "l'oreal", "maybelline", "nivea",
}
EMERGING_BRANDS = {
    "minimalist", "mamaearth", "plum", "sugar", "snitch", "souled store",
    "mokobara", "headsupfortails", "wakefit", "sleepycat", "boAt", "boult",
    "hammer", "atomberg", "kapiva", "oziva", "healthkart", "muscleblaze",
    "bewakoof", "rare rabbit", "us polo", "gymshark", "allbirds", "brooklinen",
}

CATEGORY_BASELINES_INR: dict[int, float] = {
    0: 2999.0,
    1: 2499.0,
    2: 999.0,
    3: 1699.0,
    4: 2199.0,
}
CATEGORY_BASELINES_USD: dict[int, float] = {
    0: 79.0,
    1: 65.0,
    2: 34.0,
    3: 45.0,
    4: 59.0,
}

CATEGORY_COMPETITORS: dict[int, dict[str, list[dict[str, str]]]] = {
    0: {
        "INR": [
            {"name": "boAt", "price_range": "₹1,499–₹3,499", "note": "Value mass-market electronics"},
            {"name": "Sony / JBL", "price_range": "₹3,999–₹9,999", "note": "Established audio benchmark"},
        ],
        "USD": [
            {"name": "Anker Soundcore", "price_range": "$49–$99", "note": "Strong online review volume"},
            {"name": "Sony / JBL", "price_range": "$79–$169", "note": "Established category leader"},
        ],
    },
    1: {
        "INR": [
            {"name": "Adidas / Puma", "price_range": "₹2,499–₹4,499", "note": "Established sportswear"},
            {"name": "H&M / Zara / Snitch", "price_range": "₹1,499–₹2,999", "note": "Trend-driven apparel"},
        ],
        "USD": [
            {"name": "Adidas / Nike", "price_range": "$55–$95", "note": "Established athletic apparel"},
            {"name": "Uniqlo / H&M", "price_range": "$35–$65", "note": "Value essentials"},
        ],
    },
    2: {
        "INR": [
            {"name": "Minimalist / Derma Co", "price_range": "₹499–₹899", "note": "Ingredient-led D2C skincare"},
            {"name": "Nykaa / L'Oréal", "price_range": "₹699–₹1,499", "note": "Established beauty retail"},
        ],
        "USD": [
            {"name": "The Ordinary / CeraVe", "price_range": "$12–$28", "note": "Dermatologist trust baseline"},
            {"name": "Paula's Choice", "price_range": "$32–$55", "note": "Premium clinical tier"},
        ],
    },
    3: {
        "INR": [
            {"name": "MuscleBlaze / ON", "price_range": "₹1,499–₹3,299", "note": "Lab-tested nutrition"},
            {"name": "Decathlon / Boldfit", "price_range": "₹699–₹1,999", "note": "Value fitness gear"},
        ],
        "USD": [
            {"name": "Optimum Nutrition", "price_range": "$34–$64", "note": "Category trust leader"},
            {"name": "Transparent Labs", "price_range": "$49–$69", "note": "Clean-label D2C"},
        ],
    },
    4: {
        "INR": [
            {"name": "IKEA / Wakefit", "price_range": "₹1,299–₹3,999", "note": "Home & living benchmark"},
            {"name": "Amazon Basics / Solimo", "price_range": "₹799–₹1,999", "note": "High-review value tier"},
        ],
        "USD": [
            {"name": "IKEA / Target", "price_range": "$29–$79", "note": "Accessible home benchmark"},
            {"name": "Brooklinen / Yeti", "price_range": "$59–$129", "note": "Premium home brand"},
        ],
    },
}

TRUST_SIGNAL_RULES: list[tuple[str, tuple[str, ...]]] = [
    ("Cash on Delivery", ("cod", "cash on delivery", "pay on delivery")),
    ("Easy Returns / Refund Guarantee", ("return", "refund", "money-back", "money back", "exchange")),
    ("Warranty / Authenticity", ("warranty", "authentic", "official", "genuine", "certified")),
    ("Free Shipping", ("free shipping", "free delivery", "zero shipping")),
    ("Verified Customer Reviews", ("review", "rating", "stars", "4.8", "4.9", "trusted by", "lakh+")),
]


def _normalize_positioning(
    effective_price: float, market_avg_price: float
) -> str:
    if market_avg_price <= 0:
        return "fair"
    ratio = effective_price / market_avg_price
    if ratio <= 0.75:
        return "budget"
    if ratio <= 1.15:
        return "fair"
    if ratio <= 1.50:
        return "premium"
    return "overpriced"


def _detect_brand_and_trust(
    *,
    ad: dict[str, Any],
    product_category: int,
    currency: str,
) -> dict[str, Any]:
    text = f"{ad.get('headline', '')} {ad.get('copy', '')}".strip()
    lower = text.lower()

    brand_name = "Unknown D2C Brand"
    brand_tier = "unknown"
    for b in sorted(ESTABLISHED_BRANDS, key=len, reverse=True):
        if b in lower:
            brand_name = b.title() if b not in ("h&m", "lg", "hp", "us polo") else b.upper()
            if b == "boat":
                brand_name = "boAt"
            elif b == "oneplus":
                brand_name = "OnePlus"
            brand_tier = "established"
            break
    if brand_tier == "unknown":
        for b in sorted(EMERGING_BRANDS, key=len, reverse=True):
            if b.lower() in lower:
                brand_name = b.title()
                brand_tier = "emerging"
                break

    detected_trust: list[str] = []
    missing_trust: list[str] = []
    for label, keywords in TRUST_SIGNAL_RULES:
        if any(kw in lower for kw in keywords):
            detected_trust.append(label)
        else:
            missing_trust.append(label)

    if brand_tier == "established" and "Brand Authenticity" not in detected_trust:
        detected_trust.insert(0, "Recognized Brand Heritage")

    cat_map = CATEGORY_BASELINES_INR if currency.upper() == "INR" else CATEGORY_BASELINES_USD
    market_avg = cat_map.get(product_category, 2499.0 if currency.upper() == "INR" else 59.0)
    if brand_tier == "established":
        market_avg = round(market_avg * 1.35, 2)

    price = float(ad.get("price", 0.0))
    discount = float(ad.get("discount_percent", 0.0))
    effective_price = price * (1.0 - discount / 100.0)
    positioning = _normalize_positioning(effective_price, market_avg)

    comps = CATEGORY_COMPETITORS.get(product_category, CATEGORY_COMPETITORS[0]).get(
        currency.upper(), CATEGORY_COMPETITORS[0]["INR"]
    )
    return {
        "brand_name": brand_name,
        "brand_tier": brand_tier,
        "market_avg_price": market_avg,
        "price_positioning": positioning,
        "detected_trust": detected_trust,
        "missing_trust": missing_trust[:4],
        "competitors": comps,
    }


def _sanitize_ad_intel(
    raw_obj: dict[str, Any],
    *,
    ad: dict[str, Any],
    product_category: int,
    currency: str,
    grounding_sources: list[dict[str, str]],
    source_mode: str,
) -> AdIntel:
    curr = "INR" if str(currency).upper() == "INR" else "USD"
    heuristic = _detect_brand_and_trust(ad=ad, product_category=product_category, currency=curr)

    brand_name = str(raw_obj.get("brand_name") or heuristic["brand_name"]).strip()
    brand_tier = str(raw_obj.get("brand_tier") or heuristic["brand_tier"]).lower().strip()
    if brand_tier not in ("unknown", "emerging", "established"):
        brand_tier = heuristic["brand_tier"]

    try:
        market_avg = float(raw_obj.get("market_avg_price") or 0.0)
    except (TypeError, ValueError):
        market_avg = 0.0
    if market_avg <= 0:
        market_avg = float(heuristic["market_avg_price"])

    positioning = str(raw_obj.get("price_positioning") or "").lower().strip()
    if positioning not in ("budget", "fair", "premium", "overpriced"):
        effective_price = float(ad.get("price", 0)) * (1.0 - float(ad.get("discount_percent", 0)) / 100.0)
        positioning = _normalize_positioning(effective_price, market_avg)

    raw_comps = raw_obj.get("competitor_benchmarks") or []
    comps: list[CompetitorBenchmark] = []
    if isinstance(raw_comps, list):
        for c in raw_comps[:4]:
            if isinstance(c, dict) and c.get("name"):
                comps.append(
                    CompetitorBenchmark(
                        name=str(c["name"]).strip(),
                        price_range=str(c.get("price_range") or "Market avg").strip(),
                        note=str(c.get("note") or "").strip(),
                    )
                )
    if not comps:
        comps = [CompetitorBenchmark(**c) for c in heuristic["competitors"]]

    detected_trust = [
        str(x).strip()
        for x in (raw_obj.get("detected_trust_signals") or heuristic["detected_trust"])
        if str(x).strip()
    ]
    missing_trust = [
        str(x).strip()
        for x in (raw_obj.get("missing_trust_signals") or heuristic["missing_trust"])
        if str(x).strip()
    ]

    summary = str(raw_obj.get("analyst_summary") or "").strip()
    if not summary:
        price_str = format_price(float(ad.get("price", 0)), curr)
        avg_str = format_price(market_avg, curr)
        summary = (
            f"Positioned as a {positioning} {brand_tier}-tier offer ({brand_name}) at {price_str} "
            f"against a ~{avg_str} category benchmark. Key conversion unlocks include addressing "
            f"{', '.join(missing_trust[:2]) or 'checkout reassurance'}."
        )

    sources = [
        GroundingSource(title=s["title"], url=s["url"])
        for s in grounding_sources
        if s.get("url")
    ]

    return AdIntel(
        brand_name=brand_name,
        brand_tier=brand_tier,  # type: ignore[arg-type]
        detected_category=str(
            raw_obj.get("detected_category")
            or CATEGORY_LABELS.get(product_category, "Consumer Goods")
        ).strip(),
        market_avg_price=round(market_avg, 2),
        currency=curr,  # type: ignore[arg-type]
        price_positioning=positioning,  # type: ignore[arg-type]
        competitor_benchmarks=comps,
        detected_trust_signals=detected_trust[:6],
        missing_trust_signals=missing_trust[:6],
        analyst_summary=summary,
        grounding_sources=sources[:6],
        source_mode=source_mode,  # type: ignore[arg-type]
    )


async def _analyze_via_gemini_search(
    *,
    ad: dict[str, Any],
    product_category: int,
    currency: str,
) -> AdIntel | None:
    if not settings.gemini_api_key:
        return None

    cat_name = CATEGORY_LABELS.get(product_category, "Consumer Goods")
    price_str = format_price(float(ad.get("price", 0)), currency)

    prompt = (
        f"You are a senior D2C & performance marketing analyst inspecting an ad before market simulation.\n"
        f"Analyze the ad image (if provided) and copy, and use Google Search to benchmark real-world "
        f"competitor prices and brand recognition in the {currency} market.\n\n"
        f"Ad Details:\n"
        f"- Category: {cat_name}\n"
        f"- Headline: {ad.get('headline')}\n"
        f"- Copy: {ad.get('copy') or '(none)'}\n"
        f"- Listed Price: {price_str} | Discount: {ad.get('discount_percent', 0)}%\n"
        f"- Competitor Context Given: {ad.get('competitor_context') or '(none)'}\n"
        f"- Currency: {currency}\n\n"
        f"Return ONLY a valid raw JSON object (no markdown fences, no commentary) with this exact schema:\n"
        f'{{\n'
        f'  "brand_name": "detected brand or Unknown D2C Brand",\n'
        f'  "brand_tier": "unknown | emerging | established",\n'
        f'  "detected_category": "{cat_name}",\n'
        f'  "market_avg_price": 0.0,\n'
        f'  "currency": "{currency}",\n'
        f'  "price_positioning": "budget | fair | premium | overpriced",\n'
        f'  "competitor_benchmarks": [{{"name": "...", "price_range": "...", "note": "..."}}],\n'
        f'  "detected_trust_signals": ["..."],\n'
        f'  "missing_trust_signals": ["..."],\n'
        f'  "analyst_summary": "2 crisp sentences assessing positioning and trust gaps"\n'
        f'}}'
    )

    def _sync_gemini() -> tuple[str, list[dict[str, str]]]:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=settings.gemini_api_key)
        contents: list[Any] = [prompt]

        img_path_str = ad.get("image_path")
        if img_path_str:
            img_path = Path(img_path_str)
            if img_path.exists():
                mime_type, _ = mimetypes.guess_type(str(img_path))
                contents.append(
                    types.Part.from_bytes(
                        data=img_path.read_bytes(),
                        mime_type=mime_type or "image/png",
                    )
                )

        # IMPORTANT: Never combine response_mime_type="application/json" with google_search
        config = types.GenerateContentConfig(
            tools=[types.Tool(google_search=types.GoogleSearch())],
            temperature=0.2,
            max_output_tokens=1400,
        )
        models_to_try: list[str] = []
        for m in (settings.gemini_analyst_model, "gemini-3.5-flash-lite"):
            if m and m not in models_to_try:
                models_to_try.append(m)

        response = None
        last_exc: Exception | None = None
        for model_name in models_to_try:
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=contents,
                    config=config,
                )
                break
            except Exception as exc:
                last_exc = exc
                if "NOT_FOUND" in str(exc) or "404" in str(exc):
                    continue
                raise
        if response is None and last_exc is not None:
            raise last_exc
        raw_text = (response.text or "").strip()

        sources: list[dict[str, str]] = []
        seen_urls: set[str] = set()
        candidates = getattr(response, "candidates", None) or []
        if candidates:
            gm = getattr(candidates[0], "grounding_metadata", None)
            chunks = getattr(gm, "grounding_chunks", None) or []
            for ch in chunks:
                web = getattr(ch, "web", None)
                url = getattr(web, "uri", None) if web else None
                title = getattr(web, "title", None) if web else None
                if url and url not in seen_urls:
                    seen_urls.add(url)
                    sources.append({"title": str(title or url), "url": str(url)})
        return raw_text, sources

    try:
        raw_text, sources = await asyncio.to_thread(_sync_gemini)
        parsed = extract_json_payload(raw_text, expect_array=False)
        if isinstance(parsed, dict):
            return _sanitize_ad_intel(
                parsed,
                ad=ad,
                product_category=product_category,
                currency=currency,
                grounding_sources=sources,
                source_mode="gemini_search",
            )
        logger.warning("Gemini AdAnalyst returned non-JSON payload; falling back")
    except Exception as exc:
        logger.warning("Gemini AdAnalyst failed (%s); falling back", type(exc).__name__)
    return None


async def _analyze_via_groq_fallback(
    *,
    ad: dict[str, Any],
    product_category: int,
    currency: str,
    clip_result: dict[str, Any] | None = None,
) -> AdIntel | None:
    if not settings.groq_api_key:
        return None
    cat_name = CATEGORY_LABELS.get(product_category, "Consumer Goods")
    price_str = format_price(float(ad.get("price", 0)), currency)
    clip_hint = ""
    if clip_result and clip_result.get("analyzed"):
        clip_hint = f"- Visual CLIP top vibe: {clip_result.get('top_vibe')}\n"

    prompt = (
        f"Benchmark this ad for the {currency} market. Return ONLY raw JSON matching the exact schema.\n"
        f"- Category: {cat_name}\n"
        f"- Headline: {ad.get('headline')}\n"
        f"- Copy: {ad.get('copy') or '(none)'}\n"
        f"- Listed Price: {price_str} | Discount: {ad.get('discount_percent', 0)}%\n"
        f"- Competitor Context: {ad.get('competitor_context') or '(none)'}\n"
        f"{clip_hint}\n"
        f'Schema: {{"brand_name": "...", "brand_tier": "unknown|emerging|established", '
        f'"detected_category": "{cat_name}", "market_avg_price": 0.0, "currency": "{currency}", '
        f'"price_positioning": "budget|fair|premium|overpriced", '
        f'"competitor_benchmarks": [{{"name": "...", "price_range": "...", "note": "..."}}], '
        f'"detected_trust_signals": ["..."], "missing_trust_signals": ["..."], '
        f'"analyst_summary": "2 crisp sentences"}}'
    )
    raw_text, _ = await call_crowd_llm(
        [{"role": "user", "content": prompt}],
        max_tokens=1200,
        temperature=0.2,
    )
    if not raw_text:
        return None
    parsed = extract_json_payload(raw_text, expect_array=False)
    if isinstance(parsed, dict):
        return _sanitize_ad_intel(
            parsed,
            ad=ad,
            product_category=product_category,
            currency=currency,
            grounding_sources=[],
            source_mode="groq_text_fallback",
        )
    return None


async def analyze_ad_market_intel(
    *,
    ad: dict[str, Any],
    product_category: int,
    currency: str,
    clip_result: dict[str, Any] | None = None,
) -> AdIntel:
    """
    Step 0 Vision + Web Search Ad Analyst.
    Tries Gemini Search Grounding -> Groq text fallback -> local heuristic.
    """
    gemini_intel = await _analyze_via_gemini_search(
        ad=ad,
        product_category=product_category,
        currency=currency,
    )
    if gemini_intel is not None:
        return gemini_intel

    groq_intel = await _analyze_via_groq_fallback(
        ad=ad,
        product_category=product_category,
        currency=currency,
        clip_result=clip_result,
    )
    if groq_intel is not None:
        return groq_intel

    heuristic = _detect_brand_and_trust(
        ad=ad, product_category=product_category, currency=currency
    )
    return _sanitize_ad_intel(
        {
            "brand_name": heuristic["brand_name"],
            "brand_tier": heuristic["brand_tier"],
            "detected_category": CATEGORY_LABELS.get(product_category, "Consumer Goods"),
            "market_avg_price": heuristic["market_avg_price"],
            "currency": currency,
            "price_positioning": heuristic["price_positioning"],
            "competitor_benchmarks": heuristic["competitors"],
            "detected_trust_signals": heuristic["detected_trust"],
            "missing_trust_signals": heuristic["missing_trust"],
        },
        ad=ad,
        product_category=product_category,
        currency=currency,
        grounding_sources=[],
        source_mode="local_heuristic",
    )


def reposition_ad_intel_for_what_if(
    base_intel: dict[str, Any],
    *,
    new_effective_price: float,
    added_trust_signals: list[str],
    brand_tier_override: str | None = None,
) -> dict[str, Any]:
    """Produce an updated AdIntel dict for a What-If experiment without extra search calls."""
    updated = dict(base_intel)
    market_avg = float(updated.get("market_avg_price") or new_effective_price or 1.0)
    updated["price_positioning"] = _normalize_positioning(new_effective_price, market_avg)

    if brand_tier_override and brand_tier_override in ("unknown", "emerging", "established"):
        updated["brand_tier"] = brand_tier_override

    detected = list(updated.get("detected_trust_signals") or [])
    missing = list(updated.get("missing_trust_signals") or [])
    for sig in added_trust_signals:
        clean = sig.strip()
        if not clean:
            continue
        if not any(clean.lower() in d.lower() for d in detected):
            detected.append(clean)
        # Drop matching items from missing_trust_signals
        sig_words = [w for w in clean.lower().split() if len(w) > 2]
        missing = [
            m
            for m in missing
            if not any(w in m.lower() for w in sig_words)
        ]

    updated["detected_trust_signals"] = detected
    updated["missing_trust_signals"] = missing
    return updated
