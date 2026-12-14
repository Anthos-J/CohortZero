# CohortZero — Synthetic Consumer Market Simulator

**CohortZero** is a pre-launch consumer market simulator for D2C brands and performance marketers. Before spending real ad budget, you can stress-test a single ad creative or run a head-to-head **A/B Battle** across calibrated synthetic consumer cohorts powered by **Computer Vision (`CLIP`)**, **V2 Ad-Native XGBoost**, **Semantic Similarity Rating (`all-MiniLM-L6-v2`)**, and **Live Web Grounding**.

---

## System Architecture

- **Frontend (`frontend/`):** Next.js 16 (App Router, TypeScript, Tailwind CSS, Recharts, Framer Motion) featuring the Onyx & Champagne dark research UI, live 60fps HTML5 Swarm Arena, What-If Lab, Dual Chats, and Command Palette (`Ctrl+K` / `⌘K`).
- **Backend (`backend/`):** FastAPI (Python 3.12) orchestrating the 6-stage hybrid simulation pipeline, real-time Server-Sent Events (SSE) telemetry streaming, batched LLM calls with graceful local ML fallback, and SQLite persistence.
- **ML Artifacts (`Ml_models/`):** Read-only container mount containing the V2 Ad-Native XGBoost model (`synthmarket_brain.joblib`), CLIP visual scorer (`visual_matcher.py`), and MiniLM K-Means clustering module (`objection_finder.py`).

---

## 6-Stage Hybrid Decision Pipeline

1. **Step 0 — Ad Intelligence & Live Web Grounding (`ad_analyst.py`):**
   Uses **Gemini (`gemini-2.5-flash`)** Vision + Google Search grounding (with Groq / deterministic heuristic fallbacks) to detect brand tier (`unknown`, `emerging`, `established`), real competitor price benchmarks, market positioning, and checkout trust signals (`Cash on Delivery`, `Easy Returns`, `Verified Reviews`, `Warranty`).
2. **Brain #3 — CLIP Visual Scorer (`openai/clip-vit-base-patch32`):**
   Zero-shot neural image inspection evaluating uploaded ad posters for craft, scroll-stop appeal, and visual clutter/spam signals.
3. **Cohort & Disposable Budget Synthesis (`persona_factory.py`):**
   Generates stratified consumer cohorts with realistic demographics, monthly disposable shopping budgets, network roles (`vocal_influencer`, `follower`, `skeptic`), and brand familiarity distributions derived from brand tier.
4. **Brain #1 — V2 Ad-Native XGBoost (`synthmarket_brain.joblib`):**
   Calibrated 200-tree classifier (`ROC-AUC: 0.8606`) trained on **8 ad-native conversion features** (`price_to_budget_ratio`, `competitor_price_ratio`, `brand_familiarity`, `trust_signals_score`, `visual_appeal_score`, `discount_pct`, `age`, `product_category_code`) with affordability guardrails.
5. **Round 1 & Brain #2 — Shopper Monologues + PyMC-Style SSR:**
   Generates candid, budget-aware reactions via batched **Groq (`openai/gpt-oss-20b`)** calls (with Ollama / Local ML fallback) and scores text intent with local **`all-MiniLM-L6-v2`** Semantic Similarity Rating (`55% Quant Prior / 45% MiniLM SSR` blend in LLM mode; `75% / 25%` in Local ML mode).
6. **Round 2 OASIS Contagion & K-Means Clustering:**
   Ranks influential hot comments, simulates peer word-of-mouth verdict shifts across followers and skeptics, and clusters `CLICK`/`IGNORE` objections with **MiniLM + K-Means** alongside actionable fixes.

---

## Interactive Workspace Features

- **Simulation Studio (`/studio/new`):** Configure target demographics (`INR` or `USD`), skepticism calibration, brand familiarity overrides, quick-fill presets, and drag-and-drop creatives for Single or A/B Battle runs.
- **60fps Swarm Arena (`/simulations/[id]`):** Watch synthetic shoppers migrate between `BUY`, `CLICK`, and `IGNORE` clusters in real time with animated Round 2 peer-influence arcs and interactive particle inspection.
- **Executive Intelligence Report:** View Single Market Readiness / A/B Winner lift, demographic resistance breakdowns (Age, Income Tier, Warm vs. Cold Trust), K-Means Friction Heatmap, and export full JSON bundles or formatted printable PDF reports.
- **God's-Eye What-If Lab:** Adjust price, discount %, checkout trust guarantees (`COD`, `7-Day Returns`, `Verified Reviews`), headlines, and shocks to re-simulate the exact cohort and inspect Before vs. After conversion lifts.
- **Dual Chat Suite:** Conduct 1-on-1 Focus Group interviews with any individual synthetic shopper or query **CohortZero Strategic Analyst (`ReportAgent`)** grounded strictly in simulation telemetry.
- **Inspect AI Pipeline & Diagnostics (`/diagnostics`):** Inspect V2 XGBoost feature weights, CLIP aesthetic scores, MiniLM SSR distribution, and log live Meta/Instagram CTR & ROAS calibration outcomes.

---

## Quick Start (Docker Compose)

1. **Clone & Configure Environment Variables (Optional):**
   ```bash
   git clone https://github.com/Anthos-J/CohortZero.git
   cd CohortZero
   cp .env.example backend/.env
   ```
   Open `backend/.env` and optionally add your `GEMINI_API_KEY` and `GROQ_API_KEY`.
   *(Even if `backend/.env` is skipped or API keys are omitted, CohortZero automatically boots in **Local ML Mode** while executing all XGBoost, CLIP, and MiniLM SSR brains locally.)*

2. **Start Services:**
   ```bash
   docker compose up --build
   ```
   > **First-Run Note:** The SQLite database (`backend/data/synthmarket.db`) and tables are created automatically on startup. Your first simulation also downloads `all-MiniLM-L6-v2` and `CLIP ViT-B/32` weights once into the persistent `hf_cache` Docker volume.

3. **Open CohortZero:**
   - Web App & Studio: `http://localhost:3000`
   - System Diagnostics: `http://localhost:3000/diagnostics`
   - Backend Health & Models API: `http://localhost:8000/api/health/models`
