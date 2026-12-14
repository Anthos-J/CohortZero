from __future__ import annotations

import hashlib
import random
from typing import Any

CATEGORY_LABELS: dict[int, str] = {
    0: "Electronics & Gadgets",
    1: "Fashion & Apparel",
    2: "Skincare & Beauty",
    3: "Fitness & Supplements",
    4: "Home & Lifestyle",
}

INDIAN_FEMALE_FIRST = [
    "Aanya", "Diya", "Isha", "Kavya", "Meera", "Nandini", "Priya", "Rhea",
    "Sanya", "Tanvi", "Ananya", "Neha", "Pooja", "Shruti", "Aditi", "Kriti",
    "Niharika", "Roshni", "Sneha", "Vaishnavi", "Zoya", "Manya", "Bhavna", "Radhika",
]
INDIAN_MALE_FIRST = [
    "Aarav", "Arjun", "Dev", "Kabir", "Karan", "Rohan", "Siddharth", "Vikram",
    "Aditya", "Harsh", "Ishaan", "Nikhil", "Pranav", "Rahul", "Samar", "Varun",
    "Yash", "Akash", "Gaurav", "Manish", "Nitin", "Rajesh", "Tushar", "Vivek",
]
INDIAN_LAST_NAMES = [
    "Sharma", "Verma", "Patel", "Iyer", "Nair", "Kulkarni", "Joshi", "Mehta",
    "Deshmukh", "Reddy", "Banerjee", "Chatterjee", "Kapoor", "Malhotra", "Singh",
    "Rao", "Bhat", "Agarwal", "Chopra", "Menon", "Gupta", "Kaur", "Bansal", "Das",
]
INDIAN_CITIES = [
    "Mumbai", "Bengaluru", "Delhi NCR", "Pune", "Hyderabad", "Chennai",
    "Ahmedabad", "Jaipur", "Kochi", "Kolkata", "Chandigarh", "Indore",
    "Surat", "Lucknow", "Nagpur", "Coimbatore",
]

GLOBAL_FEMALE_FIRST = [
    "Maya", "Elena", "Chloe", "Sofia", "Hannah", "Nadia", "Claire", "Zoe",
    "Rachel", "Avery", "Tessa", "Amara", "Jasmine", "Lauren", "Camila", "Olivia",
]
GLOBAL_MALE_FIRST = [
    "Liam", "Noah", "Ethan", "Lucas", "Marcus", "Daniel", "Omar", "Ryan",
    "Caleb", "Julian", "Nathan", "Devon", "Trevor", "Alex", "Mateo", "Kevin",
]
GLOBAL_LAST_NAMES = [
    "Chen", "Rivera", "Brooks", "Patel", "Kim", "Walker", "Bennett", "Foster",
    "Hayes", "Morales", "Reed", "Sullivan", "Carter", "Nguyen", "Cooper", "Price",
]
GLOBAL_CITIES = [
    "New York", "Austin", "Seattle", "Chicago", "San Francisco", "Boston",
    "Denver", "Miami", "Atlanta", "Toronto", "London", "Singapore",
]

ARCHETYPES = [
    "Value Hunter",
    "Impulse Trendsetter",
    "Spec Researcher",
    "Brand Loyalist",
    "Deal Skeptic",
    "Aesthetic Buyer",
]

# Maps normalized UI income tier onto XGBoost training scale (20,000 - 150,000)
# and realistic INR annual household income ranges (3.6L - 44L INR).
INCOME_TIER_BANDS: dict[str, dict[str, tuple[float, float]]] = {
    "budget": {
        "model": (21000.0, 52000.0),
        "inr": (360000.0, 750000.0),
        "usd": (24000.0, 52000.0),
    },
    "middle": {
        "model": (52000.0, 98000.0),
        "inr": (780000.0, 1850000.0),
        "usd": (54000.0, 98000.0),
    },
    "affluent": {
        "model": (98000.0, 148000.0),
        "inr": (1900000.0, 4400000.0),
        "usd": (102000.0, 150000.0),
    },
}

BRAND_TIER_LOYALTY_SHARE: dict[str, float] = {
    "unknown": 0.10,
    "emerging": 0.35,
    "established": 0.75,
}


def normalize_income_tier(tier: str) -> str:
    t = (tier or "mixed").strip().lower()
    aliases = {
        "low": "budget",
        "budget": "budget",
        "mid": "middle",
        "middle": "middle",
        "high": "affluent",
        "affluent": "affluent",
        "luxury": "affluent",
        "mixed": "mixed",
        "all": "mixed",
    }
    return aliases.get(t, "mixed")


def normalize_gender_mix(mix: str) -> float:
    """Return probability of Gender=1 (Male)."""
    m = (mix or "balanced").strip().lower()
    mapping = {
        "balanced": 0.5,
        "female_skew": 0.25,
        "male_skew": 0.75,
        "female_only": 0.0,
        "male_only": 1.0,
    }
    return mapping.get(m, 0.5)


def compute_persona_brand_familiarity(
    brand_tier: str | None,
    warm_flag: int,
    persona_id: str,
) -> float:
    """Compute a deterministic shopper brand familiarity score in [0.05, 0.95]."""
    tier = (brand_tier or "unknown").strip().lower()
    rng = random.Random(f"fam:{persona_id}:{tier}:{int(warm_flag)}")
    if tier == "established":
        low, high = (0.76, 0.92) if int(warm_flag) == 1 else (0.55, 0.72)
    elif tier == "emerging":
        low, high = (0.46, 0.64) if int(warm_flag) == 1 else (0.26, 0.42)
    else:
        low, high = (0.22, 0.34) if int(warm_flag) == 1 else (0.06, 0.16)
    return round(rng.uniform(low, high), 4)


def format_display_income(raw_currency_income: float, currency: str) -> str:
    if currency.upper() == "INR":
        lakhs = raw_currency_income / 100000.0
        return f"₹{lakhs:.1f}L/yr"
    return f"${raw_currency_income:,.0f}/yr"


def format_price(amount: float, currency: str) -> str:
    if currency.upper() == "INR":
        return f"₹{amount:,.0f}"
    return f"${amount:,.2f}" if amount % 1 else f"${amount:,.0f}"


def resolve_effective_brand_tier(
    brand_tier: str | None,
    brand_familiarity_override: str | None = None,
) -> str:
    override = (brand_familiarity_override or "").strip().lower()
    if override in BRAND_TIER_LOYALTY_SHARE:
        return override
    detected = (brand_tier or "unknown").strip().lower()
    if detected in BRAND_TIER_LOYALTY_SHARE:
        return detected
    return "unknown"


def generate_cohort(
    *,
    simulation_id: str,
    crowd_size: int,
    product_category: int,
    age_min: int,
    age_max: int,
    gender_mix: str,
    income_tier: str,
    currency: str = "INR",
    skepticism: str = "realistic",
    brand_tier: str = "unknown",
    brand_familiarity_override: str | None = None,
) -> list[dict[str, Any]]:
    """
    Generate a statistically varied synthetic cohort with dynamic Brand Familiarity split
    and realistic monthly disposable budgets for Brain #1 V2 Ad-Native inference.
    """
    seed_int = int(hashlib.sha256(simulation_id.encode("utf-8")).hexdigest()[:12], 16)
    rng = random.Random(seed_int)

    n = max(10, min(200, int(crowd_size)))
    low_age = max(18, min(70, int(min(age_min, age_max))))
    high_age = max(low_age, min(70, int(max(age_min, age_max))))
    male_prob = normalize_gender_mix(gender_mix)
    tier_norm = normalize_income_tier(income_tier)
    curr = currency.upper() if currency else "INR"
    cat = max(0, min(4, int(product_category)))

    # ~15% vocal influencers, ~50% followers, ~35% skeptics
    num_vocal = max(3, min(n - 2, round(n * 0.15)))
    num_skeptics = max(2, round(n * 0.35))
    roles = (
        ["vocal_influencer"] * num_vocal
        + ["skeptic"] * min(num_skeptics, n - num_vocal)
    )
    while len(roles) < n:
        roles.append("follower")
    rng.shuffle(roles)

    # Dynamic Brand Familiarity (warm vs cold audience) split driven by Step 0 brand_tier
    effective_tier = resolve_effective_brand_tier(brand_tier, brand_familiarity_override)
    warm_share = BRAND_TIER_LOYALTY_SHARE[effective_tier]
    # Slight skepticism nudge while keeping tier ratios intact
    skep_nudge = {"low": 0.05, "realistic": 0.0, "brutal": -0.05}.get(
        (skepticism or "realistic").lower(), 0.0
    )
    warm_target = max(1, min(n - 1, round(n * max(0.05, min(0.85, warm_share + skep_nudge)))))
    loyalty_flags = [1] * warm_target + [0] * (n - warm_target)
    rng.shuffle(loyalty_flags)

    use_indian = curr == "INR"
    personas: list[dict[str, Any]] = []
    used_names: set[str] = set()

    for idx in range(n):
        gender = 1 if rng.random() < male_prob else 0
        if high_age == low_age:
            age = low_age
        else:
            u = (rng.random() + rng.random()) / 2.0
            age = int(round(low_age + u * (high_age - low_age)))
            age = max(18, min(70, age))

        if tier_norm == "mixed":
            band_key = ("budget", "middle", "affluent")[idx % 3]
        else:
            band_key = tier_norm
        band = INCOME_TIER_BANDS[band_key]
        pos = rng.random()
        model_income = round(
            band["model"][0] + pos * (band["model"][1] - band["model"][0]), 2
        )
        curr_bounds = band["inr"] if use_indian else band["usd"]
        raw_curr_income = curr_bounds[0] + pos * (curr_bounds[1] - curr_bounds[0])
        display_income = format_display_income(raw_curr_income, curr)

        # Realistic monthly discretionary shopping budget (~18% - 28% of monthly income)
        disposable_share = rng.uniform(0.18, 0.28)
        if age <= 26:
            disposable_share = min(0.28, disposable_share + 0.02)
        monthly_disposable_budget = round((raw_curr_income / 12.0) * disposable_share, 2)

        role = roles[idx]
        loyalty = loyalty_flags[idx]
        if role == "vocal_influencer":
            archetype = rng.choice(["Impulse Trendsetter", "Brand Loyalist", "Aesthetic Buyer"])
            purchases = rng.randint(8, 20)
            skepticism_bias = round(rng.uniform(0.0, 3.0), 2)
        elif role == "skeptic":
            archetype = rng.choice(["Deal Skeptic", "Spec Researcher", "Value Hunter"])
            purchases = rng.randint(1, 11)
            skepticism_bias = round(rng.uniform(-4.0, -0.5), 2)
        else:
            archetype = rng.choice(ARCHETYPES)
            purchases = rng.randint(2, 16)
            skepticism_bias = round(rng.uniform(-2.0, 2.0), 2)

        for _ in range(10):
            if use_indian or rng.random() < 0.72:
                first = rng.choice(
                    INDIAN_MALE_FIRST if gender == 1 else INDIAN_FEMALE_FIRST
                ).capitalize()
                last = rng.choice(INDIAN_LAST_NAMES)
                city = rng.choice(INDIAN_CITIES)
            else:
                first = rng.choice(GLOBAL_MALE_FIRST if gender == 1 else GLOBAL_FEMALE_FIRST)
                last = rng.choice(GLOBAL_LAST_NAMES)
                city = rng.choice(GLOBAL_CITIES)
            candidate = f"{first} {last}"
            if candidate not in used_names:
                used_names.add(candidate)
                break
        else:
            candidate = f"{first} {last} #{idx + 1}"

        persona_id = f"{simulation_id}_p{idx + 1:03d}"
        brand_familiarity = compute_persona_brand_familiarity(
            effective_tier, loyalty, persona_id
        )

        personas.append(
            {
                "id": persona_id,
                "idx": idx + 1,
                "name": candidate,
                "city": city,
                "age": age,
                "gender": gender,
                "annual_income": model_income,
                "display_income": display_income,
                "monthly_disposable_budget": monthly_disposable_budget,
                "number_of_purchases": purchases,
                "product_category": cat,
                "loyalty_program": loyalty,
                "brand_trust_flag": loyalty,
                "brand_familiarity": brand_familiarity,
                "archetype": archetype,
                "network_role": role,
                "skepticism_bias": skepticism_bias,
            }
        )

    return personas


def apply_brand_tier_override_to_personas(
    personas: list[dict[str, Any]],
    brand_tier_override: str | None,
) -> list[dict[str, Any]]:
    """Adjust brand familiarity flags and scores across saved personas deterministically for What-If."""
    tier = (brand_tier_override or "").strip().lower()
    if tier not in BRAND_TIER_LOYALTY_SHARE or not personas:
        return [dict(p) for p in personas]

    target_warm = max(1, min(len(personas), round(len(personas) * BRAND_TIER_LOYALTY_SHARE[tier])))
    cloned = [dict(p) for p in personas]
    current_warm = sum(1 for p in cloned if int(p.get("loyalty_program", 0)) == 1)

    if target_warm > current_warm:
        need = target_warm - current_warm
        candidates = sorted(
            [p for p in cloned if int(p.get("loyalty_program", 0)) == 0],
            key=lambda x: (-int(x.get("number_of_purchases", 0)), int(x.get("idx", 0))),
        )
        for p in candidates[:need]:
            p["loyalty_program"] = 1
            p["brand_trust_flag"] = 1
    elif target_warm < current_warm:
        drop = current_warm - target_warm
        candidates = sorted(
            [p for p in cloned if int(p.get("loyalty_program", 0)) == 1],
            key=lambda x: (int(x.get("number_of_purchases", 0)), int(x.get("idx", 0))),
        )
        for p in candidates[:drop]:
            p["loyalty_program"] = 0
            p["brand_trust_flag"] = 0

    for p in cloned:
        warm_flag = int(p.get("brand_trust_flag") or p.get("loyalty_program") or 0)
        p["brand_familiarity"] = compute_persona_brand_familiarity(
            tier, warm_flag, str(p["id"])
        )
    return cloned
