from __future__ import annotations

import io
import json
import pickletools
import struct
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
import xgboost
from xgboost.core import XGBoostError

from .config import settings

V2_FEATURE_NAMES = [
    "price_to_budget_ratio",
    "competitor_price_ratio",
    "brand_familiarity",
    "trust_signals_score",
    "visual_appeal_score",
    "discount_pct",
    "age",
    "product_category_code",
]

# Calibrated Likert 1..5 anchor sets for PyMC Labs-style Semantic Similarity Rating (SSR)
SSR_ANCHOR_SET_A: list[str] = [
    "No way I am buying this, it is completely irrelevant or overpriced for me.",
    "I am skeptical and not convinced, I would scroll past without clicking.",
    "Looks somewhat interesting so I might click to check details, but I am not ready to buy yet.",
    "This looks genuinely appealing and well-priced, I am strongly considering buying it.",
    "I love this product and offer, I am ready to add it to cart and buy right now.",
]

SSR_ANCHOR_SET_B: list[str] = [
    "Hard pass, feels untrustworthy or way outside my budget.",
    "Not for me right now, too many doubts about quality or value.",
    "Curious enough to browse reviews and compare alternatives, undecided on purchasing.",
    "Good brand fit and solid value, very likely to purchase soon.",
    "Exact match for what I want, definitely purchasing immediately.",
]


@dataclass
class LoadedBrainModels:
    brain: xgboost.XGBClassifier
    features: list[str]
    loading_strategy: str
    brain_path: Path
    version: str = "v2_ad_native"
    category_map: dict[int, str] | None = None
    metrics: dict[str, Any] | None = None
    features_path: Path | None = None


_brain_state: LoadedBrainModels | None = None
_minilm_lock = threading.Lock()
_shared_minilm: Any = None
_ssr_anchor_cache: tuple[np.ndarray, np.ndarray] | None = None


def _parse_ubj(data: bytes) -> dict[str, Any]:
    """Read-only UBJSON decoder for reconstructing XGBoost Booster Model payload."""
    stream = io.BytesIO(data)

    def read_int(marker: bytes) -> int:
        if marker == b"i":
            return struct.unpack(">b", stream.read(1))[0]
        if marker == b"U":
            return struct.unpack(">B", stream.read(1))[0]
        if marker == b"I":
            return struct.unpack(">h", stream.read(2))[0]
        if marker == b"l":
            return struct.unpack(">i", stream.read(4))[0]
        if marker == b"L":
            return struct.unpack(">q", stream.read(8))[0]
        raise ValueError(f"Unsupported UBJSON int marker {marker!r} at {stream.tell()}")

    def read_str() -> str:
        n = read_int(stream.read(1))
        return stream.read(n).decode("utf-8", errors="replace")

    def read_val(marker: bytes | None = None) -> Any:
        if marker is None:
            marker = stream.read(1)
        if marker == b"Z":
            return None
        if marker == b"T":
            return True
        if marker == b"F":
            return False
        if marker in (b"i", b"U", b"I", b"l", b"L"):
            return read_int(marker)
        if marker == b"d":
            return struct.unpack(">f", stream.read(4))[0]
        if marker == b"D":
            return struct.unpack(">d", stream.read(8))[0]
        if marker == b"S":
            return read_str()
        if marker == b"C":
            return stream.read(1).decode("latin1")
        if marker == b"[":
            nxt = stream.read(1)
            if nxt == b"$":
                elem_type = stream.read(1)
                cnt_marker = stream.read(1)
                if cnt_marker != b"#":
                    raise ValueError(f"Expected '#' after typed array marker, got {cnt_marker!r}")
                cnt = read_int(stream.read(1))
                return [read_val(elem_type) for _ in range(cnt)]
            if nxt == b"#":
                cnt = read_int(stream.read(1))
                return [read_val() for _ in range(cnt)]
            items = []
            while nxt != b"]":
                items.append(read_val(nxt))
                nxt = stream.read(1)
            return items
        if marker == b"{":
            obj: dict[str, Any] = {}
            while True:
                km = stream.read(1)
                if km == b"}":
                    break
                kn = read_int(km)
                key = stream.read(kn).decode("utf-8", errors="replace")
                obj[key] = read_val()
            return obj
        raise ValueError(f"Unsupported UBJSON marker {marker!r} at {stream.tell() - 1}")

    result = read_val()
    if not isinstance(result, dict):
        raise ValueError("Top-level UBJSON value is not an object")
    return result


def _load_xgb_from_pickle_fallback(brain_path: Path) -> xgboost.XGBClassifier:
    """
    Reconstruct an XGBClassifier in memory without modifying the source .joblib file.

    On Windows, pickles serialized on Linux can raise XGBoostError ('input stream corrupted')
    inside XGBoosterUnserializeFromBuffer due to C++ mt19937 rng_state length differences
    in Config. Loading the Model JSON directly preserves all trees, weights, and metadata.
    """
    raw = brain_path.read_bytes()
    ubj_payload: bytes | None = None
    scalar_params: dict[str, Any] = {}
    last_key: str | None = None
    in_classifier_dict = False

    for op, arg, _ in pickletools.genops(raw):
        if isinstance(arg, bytes) and len(arg) > 100 and ubj_payload is None:
            ubj_payload = arg
            continue
        if op.name == "EMPTY_DICT" and not in_classifier_dict:
            in_classifier_dict = True
            continue
        if in_classifier_dict and isinstance(arg, str):
            if arg == "_Booster":
                in_classifier_dict = False
                continue
            if last_key is None:
                last_key = arg
            else:
                scalar_params[last_key] = arg
                last_key = None
        elif in_classifier_dict and last_key is not None and op.name in (
            "BININT1",
            "BININT2",
            "BININT",
            "BINFLOAT",
            "NONE",
            "NEWTRUE",
            "NEWFALSE",
        ):
            val = (
                None
                if op.name == "NONE"
                else (True if op.name == "NEWTRUE" else (False if op.name == "NEWFALSE" else arg))
            )
            scalar_params[last_key] = val
            last_key = None

    if ubj_payload is None:
        raise RuntimeError(f"Could not locate serialized Booster payload inside {brain_path}")

    doc = _parse_ubj(ubj_payload)
    model_doc = doc.get("Model")
    if not isinstance(model_doc, dict):
        raise RuntimeError(f"Missing 'Model' section inside {brain_path}")

    booster = xgboost.Booster()
    booster.load_model(bytearray(json.dumps(model_doc).encode("utf-8")))

    init_keys = set(xgboost.XGBClassifier().get_params().keys())
    clf_kwargs = {
        k: v
        for k, v in scalar_params.items()
        if k in init_keys and not (isinstance(v, float) and v != v)
    }
    clf = xgboost.XGBClassifier(**clf_kwargs)
    clf._Booster = booster
    clf.n_classes_ = int(scalar_params.get("n_classes_", 2))
    return clf


def load_brain_models(force_reload: bool = False) -> LoadedBrainModels:
    """Load Brain #1 V2 Ad-Native bundle (synthmarket_brain.joblib) read-only."""
    global _brain_state
    if _brain_state is not None and not force_reload:
        return _brain_state

    ml_dir = settings.ml_models_dir
    brain_path = ml_dir / "synthmarket_brain.joblib"

    if not brain_path.exists():
        raise FileNotFoundError(f"Missing model artifact: {brain_path}")

    strategy = "joblib_v2_bundle"
    version = "v2_ad_native"
    category_map: dict[int, str] | None = None
    metrics: dict[str, Any] | None = None

    try:
        loaded_obj = joblib.load(brain_path)
    except XGBoostError:
        loaded_obj = _load_xgb_from_pickle_fallback(brain_path)
        strategy = "ubjson_model_fallback"

    if isinstance(loaded_obj, dict) and "model" in loaded_obj:
        brain = loaded_obj["model"]
        features = list(loaded_obj.get("feature_names") or V2_FEATURE_NAMES)
        version = str(loaded_obj.get("version") or "v2_ad_native")
        category_map = loaded_obj.get("category_map")
        metrics = loaded_obj.get("metrics")
    else:
        brain = loaded_obj
        features = list(getattr(brain, "feature_names_in_", V2_FEATURE_NAMES))

    if features != V2_FEATURE_NAMES:
        raise ValueError(f"Unexpected brain features {features!r}; expected {V2_FEATURE_NAMES!r}")

    _brain_state = LoadedBrainModels(
        brain=brain,
        features=features,
        loading_strategy=strategy,
        brain_path=brain_path,
        version=version,
        category_map=category_map,
        metrics=metrics,
    )
    return _brain_state


def get_shared_minilm() -> Any:
    """Lazy-load a single shared SentenceTransformer('all-MiniLM-L6-v2') instance."""
    global _shared_minilm
    with _minilm_lock:
        if _shared_minilm is None:
            from sentence_transformers import SentenceTransformer

            _shared_minilm = SentenceTransformer("all-MiniLM-L6-v2")
        return _shared_minilm


def get_ssr_anchor_embeddings() -> tuple[np.ndarray, np.ndarray]:
    """Return precomputed normalized embeddings for SSR anchor Set A and Set B."""
    global _ssr_anchor_cache
    model = get_shared_minilm()
    with _minilm_lock:
        if _ssr_anchor_cache is None:
            emb_a = np.asarray(
                model.encode(SSR_ANCHOR_SET_A, normalize_embeddings=True),
                dtype=np.float32,
            )
            emb_b = np.asarray(
                model.encode(SSR_ANCHOR_SET_B, normalize_embeddings=True),
                dtype=np.float32,
            )
            _ssr_anchor_cache = (emb_a, emb_b)
        return _ssr_anchor_cache


def run_smoke_prediction() -> dict[str, Any]:
    """Execute a deterministic V2 ad-native test prediction using Brain #1 and return diagnostics."""
    loaded = load_brain_models()
    sample_ad_input = {
        "price_to_budget_ratio": 0.16,
        "competitor_price_ratio": 0.95,
        "brand_familiarity": 0.45,
        "trust_signals_score": 0.70,
        "visual_appeal_score": 0.72,
        "discount_pct": 15.0,
        "age": 28,
        "product_category_code": 1,
    }
    df = pd.DataFrame([sample_ad_input])[loaded.features]
    proba = loaded.brain.predict_proba(df)[0]
    buy_prob = round(float(proba[1]) * 100.0, 2)
    ignore_prob = round(float(proba[0]) * 100.0, 2)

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

    ml_dir = settings.ml_models_dir
    return {
        "brain_1_xgboost": {
            "loaded": True,
            "model_version": loaded.version,
            "version": loaded.version,
            "loading_strategy": loaded.loading_strategy,
            "model_type": type(loaded.brain).__name__,
            "n_estimators": int(getattr(loaded.brain, "n_estimators", 0) or 0),
            "feature_count": len(loaded.features),
            "features": loaded.features,
            "feature_importances": importances,
            "metrics": loaded.metrics or {},
            "test_input": sample_ad_input,
            "smoke_buy_prob": buy_prob,
            "smoke_ignore_prob": ignore_prob,
            "test_prediction": {
                "buy_probability_percent": buy_prob,
                "ignore_probability_percent": ignore_prob,
            },
            "artifacts": {
                "model_file": str(loaded.brain_path),
            },
        },
        "brain_2_objection_finder": {
            "path": str(ml_dir / "objection_finder.py"),
            "available": (ml_dir / "objection_finder.py").exists(),
            "lazy_loaded": True,
            "model_name": "all-MiniLM-L6-v2",
        },
        "brain_3_visual_matcher": {
            "path": str(ml_dir / "visual_matcher.py"),
            "available": (ml_dir / "visual_matcher.py").exists(),
            "lazy_loaded": True,
            "model_name": "openai/clip-vit-base-patch32",
        },
    }
