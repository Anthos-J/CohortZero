from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_DIR.parent

load_dotenv(BACKEND_DIR / ".env")


def resolve_ml_models_dir() -> Path:
    """Resolve the existing ml_models directory from env var or workspace casing."""
    env_dir = os.getenv("ML_MODELS_DIR", "").strip()
    if env_dir:
        return Path(env_dir)
    for candidate in (
        PROJECT_ROOT / "ml_models",
        PROJECT_ROOT / "Ml_models",
        BACKEND_DIR / "ml_models",
        BACKEND_DIR / "Ml_models",
    ):
        if candidate.exists() and candidate.is_dir():
            return candidate
    return PROJECT_ROOT / "ml_models"


@dataclass(frozen=True)
class Settings:
    backend_dir: Path = BACKEND_DIR
    project_root: Path = PROJECT_ROOT
    ml_models_dir: Path = resolve_ml_models_dir()
    database_path: Path = (
        Path(os.getenv("DATABASE_PATH", "synthmarket.db"))
        if Path(os.getenv("DATABASE_PATH", "synthmarket.db")).is_absolute()
        else BACKEND_DIR / os.getenv("DATABASE_PATH", "synthmarket.db")
    )
    uploads_dir: Path = BACKEND_DIR / "uploads"
    frontend_origin: str = os.getenv("FRONTEND_ORIGIN", "http://localhost:3000")
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "").strip()
    gemini_analyst_model: str = (
        os.getenv("GEMINI_ANALYST_MODEL", "gemini-2.5-flash").strip()
        or "gemini-2.5-flash"
    )
    crowd_model: str = os.getenv("CROWD_MODEL", "gemini-2.5-flash").strip()
    groq_api_key: str = os.getenv("GROQ_API_KEY", "").strip()
    groq_model: str = (
        os.getenv("GROQ_MODEL", "openai/gpt-oss-20b").strip()
        or "openai/gpt-oss-20b"
    )
    ollama_base_url: str = os.getenv("OLLAMA_BASE_URL", "").strip()
    ollama_model: str = os.getenv("OLLAMA_MODEL", "").strip()


settings = Settings()
