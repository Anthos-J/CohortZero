from __future__ import annotations

import argparse
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.metrics import brier_score_loss, log_loss, roc_auc_score
from sklearn.model_selection import train_test_split
from xgboost import XGBClassifier

FEATURE_NAMES: list[str] = [
    "price_to_budget_ratio",
    "competitor_price_ratio",
    "brand_familiarity",
    "trust_signals_score",
    "visual_appeal_score",
    "discount_pct",
    "age",
    "product_category_code",
]

CATEGORY_MAP: dict[int, str] = {
    0: "Electronics & Gadgets",
    1: "Fashion & Apparel",
    2: "Skincare & Beauty",
    3: "Fitness & Supplements",
    4: "Home & Lifestyle",
    5: "Other",
}


def _sigmoid(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-np.clip(x, -30.0, 30.0)))


def generate_ad_native_dataset(n_rows: int = 35_000, seed: int = 42) -> tuple[pd.DataFrame, np.ndarray]:
    """
    Generate a calibrated 35,000-row Meta / D2C ad-response dataset across the
    8 ad-native conversion features.
    """
    rng = np.random.default_rng(seed)

    # Stratified sampling to cover budget fits, competitor ratios, brand tiers, and zero-discount cases
    # 55% realistic core market + 25% strained/overpriced tail + 20% strong deal/established segment
    n_core = int(n_rows * 0.55)
    n_tail = int(n_rows * 0.25)
    n_strong = n_rows - n_core - n_tail

    ptb_core = rng.lognormal(mean=np.log(0.20), sigma=0.62, size=n_core)
    ptb_tail = rng.uniform(0.35, 2.50, size=n_tail)
    ptb_strong = rng.uniform(0.03, 0.25, size=n_strong)
    price_to_budget_ratio = np.clip(
        np.concatenate([ptb_core, ptb_tail, ptb_strong]), 0.02, 2.50
    )

    cpr_core = rng.normal(loc=1.05, scale=0.28, size=n_core)
    cpr_tail = rng.uniform(1.15, 2.50, size=n_tail)
    cpr_strong = rng.uniform(0.45, 1.05, size=n_strong)
    competitor_price_ratio = np.clip(
        np.concatenate([cpr_core, cpr_tail, cpr_strong]), 0.40, 2.50
    )

    # Mix of unknown cold D2C stores (~45%), emerging (~30%), established (~25%)
    tier_draw = rng.random(n_rows)
    brand_familiarity = np.where(
        tier_draw < 0.45,
        rng.uniform(0.04, 0.24, n_rows),
        np.where(
            tier_draw < 0.75,
            rng.uniform(0.25, 0.58, n_rows),
            rng.uniform(0.62, 0.96, n_rows),
        ),
    )

    # Trust signals (COD, returns, reviews, warranty)
    trust_draw = rng.random(n_rows)
    trust_signals_score = np.where(
        trust_draw < 0.30,
        rng.uniform(0.05, 0.28, n_rows),
        np.where(
            trust_draw < 0.65,
            rng.uniform(0.28, 0.65, n_rows),
            rng.uniform(0.65, 0.98, n_rows),
        ),
    )

    # CLIP visual appeal
    visual_appeal_score = np.clip(rng.beta(2.4, 2.1, size=n_rows), 0.05, 0.98)

    # Discounts (22% zero discount, rest 5%..60%)
    has_disc = rng.random(n_rows) >= 0.22
    discount_pct = np.where(has_disc, rng.uniform(5.0, 60.0, size=n_rows), 0.0)

    age = rng.integers(18, 66, size=n_rows)
    product_category_code = rng.integers(0, 6, size=n_rows)

    # Shuffle rows jointly so regime blocks are randomized before splitting
    perm = rng.permutation(n_rows)
    price_to_budget_ratio = price_to_budget_ratio[perm]
    competitor_price_ratio = competitor_price_ratio[perm]
    brand_familiarity = brand_familiarity[perm]
    trust_signals_score = trust_signals_score[perm]
    visual_appeal_score = visual_appeal_score[perm]
    discount_pct = discount_pct[perm]
    age = age[perm]
    product_category_code = product_category_code[perm]

    # Non-linear conversion logit calibrated to realistic Meta Ads conversion economics
    z = np.full(n_rows, -1.05, dtype=np.float64)

    # 1. Budget Elasticity: steep drop past 0.25, near-collapse above 0.65
    capped_ptb = np.minimum(price_to_budget_ratio, 1.15)
    z += np.where(
        capped_ptb <= 0.12,
        0.42 * (0.12 - capped_ptb) / 0.10,
        -1.35 * (capped_ptb - 0.12),
    )
    z -= 1.85 * np.maximum(0.0, capped_ptb - 0.25)
    fam_cushion = 1.0 - 0.42 * np.clip((brand_familiarity - 0.68) / 0.30, 0.0, 1.0)
    z -= 2.30 * np.maximum(0.0, capped_ptb - 0.65) * fam_cushion

    # 2. Competitor Anchoring: > 1.20 penalized unless justified by high brand familiarity / visual craft
    capped_cpr = np.minimum(competitor_price_ratio, 2.15)
    z += np.where(
        capped_cpr < 1.0,
        np.minimum(0.75, 1.40 * (1.0 - capped_cpr)),
        -1.35 * (capped_cpr - 1.0),
    )
    premium_justify = (
        0.45 * np.clip((brand_familiarity - 0.40) / 0.50, 0.0, 1.0)
        + 0.22 * np.clip((visual_appeal_score - 0.65) / 0.30, 0.0, 1.0)
    )
    z -= 2.35 * np.maximum(0.0, capped_cpr - 1.20) * (1.0 - premium_justify)

    # 3. Brand Familiarity & Cold-Brand Trust Asymmetry
    z += 2.65 * (brand_familiarity - 0.42)
    z += 1.45 * (trust_signals_score - 0.45)

    cold_factor = np.clip((0.28 - brand_familiarity) / 0.24, 0.0, 1.0)
    low_trust_factor = np.clip((0.38 - trust_signals_score) / 0.33, 0.0, 1.0)
    price_risk = 0.65 + 0.90 * np.clip((capped_ptb - 0.12) / 0.28, 0.0, 1.0)
    z -= 1.80 * cold_factor * low_trust_factor * price_risk

    # Adding strong COD / returns / reviews rescues cold/emerging conversion far more than Nike
    non_established = np.clip((0.68 - brand_familiarity) / 0.58, 0.0, 1.0)
    strong_trust = np.clip((trust_signals_score - 0.55) / 0.40, 0.0, 1.0)
    z += 1.35 * non_established * strong_trust

    # 4. CLIP Visual Appeal: scroll-stop boost > 0.70, spammy penalty < 0.30
    z += 2.10 * (visual_appeal_score - 0.50)
    z += 0.55 * np.clip((visual_appeal_score - 0.70) / 0.25, 0.0, 1.0)
    z -= 0.85 * np.clip((0.30 - visual_appeal_score) / 0.25, 0.0, 1.0)

    # 5. Discount Lift + Unknown Brand Excessive Discount Skepticism (> 48%)
    z += 0.032 * np.minimum(discount_pct, 30.0) - 0.24
    z += 0.008 * np.maximum(0.0, np.minimum(discount_pct, 45.0) - 30.0)
    excessive_disc = np.maximum(0.0, discount_pct - 48.0)
    unknown_skep = np.clip((0.32 - brand_familiarity) / 0.32, 0.0, 1.0)
    z -= 0.06 * excessive_disc * unknown_skep

    # 6. Demographic & Category Realism
    z += 0.18 * np.exp(-((age - 28.0) / 14.0) ** 2)
    z -= 0.012 * np.maximum(0.0, age - 42.0)
    z += 0.30 * np.clip((age - 36.0) / 26.0, 0.0, 1.0) * (trust_signals_score - 0.50)

    is_visual_cat = np.isin(product_category_code, [1, 2]).astype(np.float64)
    is_trust_cat = np.isin(product_category_code, [0, 3]).astype(np.float64)
    z += 0.40 * is_visual_cat * (visual_appeal_score - 0.50)
    z += 0.40 * is_trust_cat * (trust_signals_score - 0.50)
    z -= 0.08 * (product_category_code == 4).astype(np.float64)
    z -= 0.12 * (product_category_code == 5).astype(np.float64)

    # Stochastic noise before Bernoulli conversion sampling
    z_noisy = z + rng.normal(0.0, 0.35, size=n_rows)
    probs = _sigmoid(z_noisy)
    y = rng.binomial(1, probs).astype(np.int32)

    df = pd.DataFrame(
        {
            "price_to_budget_ratio": np.round(price_to_budget_ratio, 4),
            "competitor_price_ratio": np.round(competitor_price_ratio, 4),
            "brand_familiarity": np.round(brand_familiarity, 4),
            "trust_signals_score": np.round(trust_signals_score, 4),
            "visual_appeal_score": np.round(visual_appeal_score, 4),
            "discount_pct": np.round(discount_pct, 2),
            "age": age.astype(np.int32),
            "product_category_code": product_category_code.astype(np.int32),
        }
    )[FEATURE_NAMES]
    return df, y


def train_and_save(output_path: Path, n_rows: int = 35_000, seed: int = 42) -> None:
    df, y = generate_ad_native_dataset(n_rows=n_rows, seed=seed)
    base_rate = float(y.mean()) * 100.0
    print(f"Dataset generated: {len(df)} rows | positive base rate: {base_rate:.2f}%")

    X_train, X_val, y_train, y_val = train_test_split(
        df, y, test_size=0.20, random_state=seed, stratify=y
    )

    clf = XGBClassifier(
        n_estimators=200,
        max_depth=5,
        learning_rate=0.05,
        subsample=0.85,
        colsample_bytree=0.85,
        reg_alpha=0.5,
        reg_lambda=1.5,
        eval_metric="logloss",
        random_state=seed,
        n_jobs=-1,
    )
    clf.fit(X_train, y_train)

    val_probs = clf.predict_proba(X_val)[:, 1]
    roc_auc = float(roc_auc_score(y_val, val_probs))
    loss = float(log_loss(y_val, val_probs))
    brier = float(brier_score_loss(y_val, val_probs))

    print(f"Validation Metrics -> ROC-AUC: {roc_auc:.4f} | LogLoss: {loss:.4f} | Brier: {brier:.4f}")
    print("\nFeature Importances:")
    importances = sorted(
        zip(FEATURE_NAMES, clf.feature_importances_),
        key=lambda item: float(item[1]),
        reverse=True,
    )
    for feat, imp in importances:
        print(f"  {feat:24s} -> {float(imp) * 100:5.2f}%")

    # Calibration sanity scenarios
    scenario_a = pd.DataFrame(
        [
            {
                "price_to_budget_ratio": 0.42,
                "competitor_price_ratio": 2.00,
                "brand_familiarity": 0.10,
                "trust_signals_score": 0.10,
                "visual_appeal_score": 0.45,
                "discount_pct": 0.0,
                "age": 28,
                "product_category_code": 1,
            }
        ]
    )[FEATURE_NAMES]
    scenario_b = pd.DataFrame(
        [
            {
                "price_to_budget_ratio": 0.14,
                "competitor_price_ratio": 0.85,
                "brand_familiarity": 0.75,
                "trust_signals_score": 0.85,
                "visual_appeal_score": 0.78,
                "discount_pct": 20.0,
                "age": 28,
                "product_category_code": 1,
            }
        ]
    )[FEATURE_NAMES]
    prob_a = float(clf.predict_proba(scenario_a)[0, 1]) * 100.0
    prob_b = float(clf.predict_proba(scenario_b)[0, 1]) * 100.0
    print(f"\nCalibration Check Scenario A (Overpriced Unknown): {prob_a:.2f}%")
    print(f"Calibration Check Scenario B (Trusted Strong Offer): {prob_b:.2f}%")

    output_path.parent.mkdir(parents=True, exist_ok=True)
    bundle = {
        "model": clf,
        "feature_names": FEATURE_NAMES,
        "version": "v2_ad_native",
        "category_map": CATEGORY_MAP,
        "metrics": {
            "roc_auc": round(roc_auc, 4),
            "log_loss": round(loss, 4),
            "brier_score": round(brier, 4),
            "positive_rate_percent": round(base_rate, 2),
            "training_rows": int(n_rows),
        },
    }
    joblib.dump(bundle, output_path)
    print(f"\nSaved V2 model bundle to {output_path}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train Brain #1 V2 Ad-Native XGBoost")
    parser.add_argument(
        "--output",
        type=Path,
        default=Path("/tmp/synthmarket_brain_v2.joblib"),
        help="Destination path for the V2 joblib bundle.",
    )
    parser.add_argument("--rows", type=int, default=35_000)
    args = parser.parse_args()
    train_and_save(args.output, n_rows=args.rows)
