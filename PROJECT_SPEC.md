# PROJECT SPECIFICATION: SYNTHMARKET — Hybrid ML + DL + GenAI Market Simulator

## 1. Mission & Core Architecture
We are building **SynthMarket**, a production-grade **Synthetic Market Simulator** web application.
Instead of wasting ad budgets guessing what works, businesses upload an ad creative (image/copy/offer) or run an **A/B Ad Battle**, define their target audience, and test it against **50 to 200 synthetic AI shoppers**.

### CRITICAL: Hybrid Real AI Pipeline (NOT a Pure LLM Wrapper!)
The root folder ALREADY contains a `ml_models/` directory with **4 real, pre-built Machine Learning & Deep Learning artifacts**.
**DO NOT delete, overwrite, or replace these files.** You MUST wire the FastAPI backend directly into these 4 real models:

```text
synthmarket/
├── ml_models/                         # ALREADY EXISTS — DO NOT OVERWRITE
│   ├── synthmarket_brain.joblib       # Brain #1: Trained XGBoostClassifier (predicts buy probability)
│   ├── brain_features.joblib          # Exact 7 feature column names for Brain #1
│   ├── objection_finder.py            # Brain #2: MiniLM Embeddings + K-Means complaint clusterer
│   └── visual_matcher.py              # Brain #3: OpenAI CLIP Vision-Language ad vibe scorer
├── backend/                           # You build this (Python FastAPI)
├── frontend/                          # You build this (Next.js + Tailwind + shadcn/ui + React Bits)
└── PROJECT_SPEC.md
```

### Exact Integration Contract for the 4 Existing `ml_models/` Files

#### Brain #1 — Decision Predictor (`ml_models/synthmarket_brain.joblib` + `ml_models/brain_features.joblib`)
- Loaded via `joblib.load(...)`.
- Expects a Pandas DataFrame with these **exact 7 columns** (verify via `brain_features.joblib`):
  1. `Age` (int, 18–70)
  2. `Gender` (int: `0` = Female, `1` = Male)
  3. `AnnualIncome` (float, calibrated to training distribution `20000`–`150000`. **IMPORTANT:** If the user selects INR currency in the UI, normalize/map their selected income tier cleanly onto the `20000`–`150000` model scale before calling `predict_proba`, while still displaying realistic ₹ INR values in the UI!)
  4. `NumberOfPurchases` (int, 0–20 — represents shopper online buying frequency)
  5. `ProductCategory` (int, 0–4 — map UI dropdowns: `0: Electronics & Gadgets`, `1: Fashion & Apparel`, `2: Skincare & Beauty`, `3: Fitness & Supplements`, `4: Home & Lifestyle`)
  6. `LoyaltyProgram` (int, `0` or `1` — represents brand trust / repeat buyer propensity)
  7. `DiscountsAvailed` (int, `0`–`5` — map from the ad's discount %: `0% -> 0`, `1–10% -> 1`, `11–20% -> 2`, `21–30% -> 3`, `31–45% -> 4`, `46%+ -> 5`)
- Output: `buy_prob = brain.predict_proba(df)[0][1] * 100`.

#### Brain #3 — Visual Ad Checker (`ml_models/visual_matcher.py`)
- Exposes `analyze_ad_image(image_path, vibes=None)`.
- Returns a sorted list of dicts: `[{"vibe": str, "match_percent": float}, ...]`.
- Default 4 vibes scored by CLIP:
  - `"a clean, premium, trustworthy brand advertisement"`
  - `"a trendy Gen-Z streetwear or lifestyle ad"`
  - `"a budget-friendly everyday product deal"`
  - `"a cluttered, cheap, spammy looking ad"`
- **How Brain #3 connects to Brain #1:**
  Compute a `visual_modifier` from CLIP's scores (e.g., high `"premium, trustworthy"` boosts `buy_prob` by up to `+12%`; high `"cluttered, cheap, spammy"` penalizes `buy_prob` by up to `-22%`). Also apply the user's **Skepticism Slider** modifier (`Low: +8%`, `Realistic: 0%`, `Brutal: -15%`).
- Final ML+DL Verdict Thresholds per persona:
  - `adjusted_prob >= 65` → **`BUY`**
  - `30 <= adjusted_prob < 65` → **`CLICK`**
  - `adjusted_prob < 30` → **`IGNORE`**

#### GenAI Layer — Human Monologues, Round 2 Contagion & Focus Group Chat
- **Why GenAI obeys ML:** Never let the LLM override the ML verdict in Round 1. Pass each persona's profile + their **already-decided ML verdict (`BUY` / `CLICK` / `IGNORE`)** + CLIP top visual vibe to a fast LLM (`GEMINI_API_KEY` using `gemini-2.5-flash` / configurable `CROWD_MODEL` env var, or `GROQ_API_KEY`).
- Instruct the LLM: *"You are {name}, age {age}, living in {city}. You already decided to {verdict} this ad. Write 1–2 candid, realistic sentences explaining why—no corporate politeness."*
- **Round 2 (Word-of-Mouth):** Pick 5–6 vocal Round 1 reactions as the "public comment section" and let follower personas react to those comments (logging `changed_mind: true/false`).
- **Zero-Key Instant Working Mode:** If `GEMINI_API_KEY` / `GROQ_API_KEY` is missing in `.env`, still execute **100% real Brain #1 (XGBoost), Brain #2 (MiniLM + K-Means), and Brain #3 (CLIP)**, and generate grounded, template-varied realistic persona monologues locally with a subtle `"ML-Only Local Reasoning Mode (Add API Key for Live LLM Chat)"` badge so the app works immediately out of the box.

#### Brain #2 — Objection Finder (`ml_models/objection_finder.py`)
- Exposes `group_objections(comments, num_groups=3)`.
- After Round 1 completes, pass all `IGNORE` and `CLICK` persona monologues into `group_objections(comments, num_groups=min(4, max(2, len(comments)//5)))`.
- Returns mathematically exact complaint clusters (`group_id`, `count`, `percentage`, `comments`) for the dashboard's **Friction Heatmap** (optionally give each cluster a short 3–4 word title using the LLM or keyword extractor).

---

## 2. Visual Identity, Aesthetic Direction & Free UI Libraries
**CRITICAL:** Do NOT build a boring white Bootstrap/generic SaaS page. Design a **high-craft, obsidian dark-mode "Market Intelligence Command Center"** inspired by Linear, Vercel, and Raycast.

### Design Tokens
- **Palette:**
  - Base background: `#06070A` (Deep Obsidian)
  - Elevated cards: `#0D0F16` with crisp `1px solid rgba(255, 255, 255, 0.08)` hairlines and subtle `backdrop-blur-md`
  - Primary Accent: Electric Indigo → Violet (`#6366F1` → `#8B5CF6`)
  - Secondary Accent: Cyan (`#06B6D4`)
  - Decision Semantic Colors:
    - `BUY`: Emerald (`#10B981`)
    - `CLICK`: Amber (`#F59E0B`)
    - `IGNORE`: Rose (`#F43F5E`)
- **Typography:** `Inter` / `Geist` for headings & UI; `JetBrains Mono` (tabular numerals) for every metric, probability %, currency value, and agent ID.

### Required Free Open-Source UI Libraries
Install and configure these free libraries during Phase 1:
1. **React Bits (`https://github.com/DavidHDev/react-bits` / `https://reactbits.dev/`)**:
   - Add the official free `@react-bits` registry to `frontend/components.json`:
     ```json
     {
       "registries": {
         "@react-bits": "[https://reactbits.dev/r/](https://reactbits.dev/r/){name}.json"
       }
     }
     ```
   - Install free TypeScript + Tailwind components via `npx shadcn@latest add @react-bits/<ComponentName>-TS-TW`:
     - **Hero Background:** `Aurora` or `DarkVeil` (low-opacity subtle atmospheric shader)
     - **Hero Text & Reveals:** `SplitText` and `AnimatedContent`
     - **Landing Features:** `MagicBento` and `TiltedCard`
     - **Live Agent Monologue Stream:** `AnimatedList`
     - **Winning Ad Card Highlight:** `BorderGlow` or `ElectricBorder`
   - *(If any CLI registry component fails to install, check `https://reactbits.dev` or build an equivalent clean Framer Motion component without blocking progress.)*
2. **shadcn/ui + Tailwind CSS:** Dialog, Sheet/Drawer, Tabs, Slider, Select, Badge, Tooltip, Progress.
3. **Framer Motion (`framer-motion`):** Page reveals, metric counters, drawer springs.
4. **Recharts:** Dark-mode conversion funnels, A/B comparison bars, and segment breakdown charts with dark glass tooltips.
5. **Lucide React:** 1.5px stroke icons.
6. **Custom HTML5 Canvas (`SwarmCanvas.tsx`):** Smooth 60fps particle swarm in the Live Simulation Arena where every dot is one synthetic shopper animating from neutral slate → evaluating pulse → final color (Emerald / Amber / Rose), clickable to inspect that shopper.

---

## 3. Screens & User Flow

### Screen 1: Aesthetic Landing Page (`/`)
- Full-bleed dark hero with React Bits `Aurora`/`DarkVeil` background, `SplitText` headline (*"Test Your Market Before You Spend a Rupee."*), and direct **"Launch Simulator"** CTA (no login wall).
- Subtle badge showcasing the real 3-Brain Hybrid Engine: `XGBoost Decision Brain · CLIP Vision · MiniLM Clustering · GenAI Personas`.
- `MagicBento` showcase cards explaining the 4 stages of the engine + a live interactive visual preview.

### Screen 2: Simulation Studio (`/studio/new`)
Clean 2-step split-screen builder:
- **Step 1 — Synthetic Audience Builder:**
  - Product Category (`Electronics`, `Fashion`, `Skincare`, `Fitness`, `Home & Lifestyle`)
  - Target Age Range slider (`18–65`), Gender Mix, Income Tier (with `₹ INR` default + `$ USD` toggle)
  - **Skepticism Slider:** `Early Adopters` / `Realistic Market (Default)` / `Brutally Skeptical`
  - **Crowd Size:** `25` (Quick), `75` (Standard), `150` (Deep)
- **Step 2 — Ad Stimulus Uploader (Single Test or A/B Battle):**
  - Toggle: **Single Ad Test** vs. **A/B Battle (Ad A vs. Ad B)**
  - Drag-and-drop Ad Image upload (fed straight to **Brain #3 CLIP**!)
  - Ad Headline/Copy, Product Price, Discount % slider (0%–60%, mapped to Brain #1's `DiscountsAvailed`), and Competitor Offer context.
  - Primary CTA: **"Run Synthetic Market Simulation"**.

### Screen 3: Live Simulation Arena (`/simulations/[id]` — Running State)
Streams real-time progress over **Server-Sent Events (`GET /api/simulations/{id}/stream`)**:
- **Stage Progress Stepper at top:** `1. CLIP Vision Scan` → `2. Generating Cohort` → `3. XGBoost ML Verdicts` → `4. GenAI Monologues & Round 2` → `5. MiniLM K-Means Clustering`.
- **Center Stage (65%):** `SwarmCanvas.tsx` animating every synthetic shopper lighting up Emerald (`BUY`), Amber (`CLICK`), or Rose (`IGNORE`), plus subtle peer links during Round 2.
- **Right Panel (35%):** Live KPI counters + React Bits `AnimatedList` showing real-time agent thoughts + live CLIP visual vibe card as soon as Step 1 completes.
- Automatically transitions into the **Intelligence Dashboard** upon completion.

### Screen 4: Intelligence Dashboard & Focus Group (`/simulations/[id]` — Completed State)
- **Executive Verdict Header:** Winning Variant (`A` vs `B`) wrapped in `BorderGlow`, Predicted Conversion %, Predicted Click Rate %, Average Buy Probability, and Round 2 Word-of-Mouth shift.
- **Visual Analytics (Recharts):** Conversion Funnel (`Saw → Clicked → Bought`) + Segment Breakdown (by Age Group & Income Tier).
- **Math-Backed Friction Heatmap (Powered by Brain #2 `objection_finder.py`):** Displays the exact K-Means clusters with real percentages, shopper counts, sample verbatim quotes, and concrete Fix Recommendations.
- **"Inspect AI Pipeline" Tab / Drawer (Engineering Proof Panel):** Shows transparent live output from all 3 real models:
  1. **Brain #3 (CLIP):** Bar chart of all 4 visual vibe match percentages for the uploaded ad image(s).
  2. **Brain #1 (XGBoost):** Model metadata, feature weights, and histogram of raw ML buy probabilities across the cohort.
  3. **Brain #2 (MiniLM + K-Means):** Exact cluster counts and embedding model info (`all-MiniLM-L6-v2`).
- **Interactive Synthetic Crowd Grid + 1-on-1 Focus Group Chat (`PersonaDrawer.tsx`):**
  - Filterable shopper cards (`All`, `Bought`, `Clicked`, `Ignored`, `Changed Mind`).
  - Clicking **any shopper** opens a slide-over Chat Drawer showing their demographics, exact XGBoost probability score, original reaction, and a live chat input (`POST /api/simulations/{id}/personas/{persona_id}/chat`) so the user can ask *"What if I added Free Shipping or Cash on Delivery?"*.

### Screen 5: Simulation History (`/simulations`)
- Clean dark grid/table of past runs saved in SQLite (with optional Supabase upgrade via env vars), including a **"Log Real-World Ad Result"** modal so users can compare predicted vs. actual CTR/ROAS later.

---

## 4. Backend Engineering Rules (`backend/`)
- **Python Stack (`backend/requirements.txt`):**
  `fastapi`, `uvicorn[standard]`, `python-multipart`, `pydantic`, `python-dotenv`, `pandas`, `numpy`, `scikit-learn`, `xgboost`, `joblib`, `sentence-transformers`, `transformers`, `torch`, `pillow`, `google-genai`, `httpx`.
- **Path Resolution:** Import `ml_models/objection_finder.py` and `ml_models/visual_matcher.py` and load `ml_models/synthmarket_brain.joblib` + `ml_models/brain_features.joblib` dynamically relative to the project root so it works seamlessly on Windows (`pathlib.Path`).
- **Startup Performance & Stability:**
  - Load `synthmarket_brain.joblib` on startup (instant, <50ms).
  - Lazy-load `CLIP` (`visual_matcher.py`) and `MiniLM` (`objection_finder.py`) on first simulation request (or in a background thread) so `uvicorn` boots immediately and never times out. Wrap heavy DL calls in `asyncio.to_thread(...)` so the SSE event loop stays responsive.
  - Wrap `CLIP` and `MiniLM` calls in clean `try/except` with clear console logs so missing weights or slow first downloads never crash the server silently.
- **Database:** Local SQLite (`backend/synthmarket.db`) auto-created on startup with 4 clean tables: `simulations`, `personas`, `agent_responses`, `focus_group_messages`.
- **Concurrency:** Use `asyncio.Semaphore(15)` for batched LLM calls so 75–150 personas finish quickly without rate-limit errors.

---

## 5. Mandatory 5-Phase Build Plan (Execute One Phase at a Time)
Do NOT generate the entire project blindly in one pass. Stop after each phase, verify it runs cleanly with zero errors, and wait for user approval:

- **Phase 1 — Project Scaffolding & ML Smoke Test:**
  Initialize `frontend/` (Next.js App Router + TypeScript + Tailwind + shadcn/ui + `@react-bits` registry + Framer Motion + Recharts + Lucide) and `backend/` (FastAPI + SQLite + `requirements.txt` + `.env.example`). Create a quick `GET /api/health/models` endpoint that verifies `synthmarket_brain.joblib` and `brain_features.joblib` load cleanly from `../ml_models/` and return a test prediction. Verify both frontend and backend servers boot cleanly.
- **Phase 2 — Full Hybrid Simulation Engine (`backend/`):**
  Build `persona_factory.py`, `ml_pipeline.py` (wiring Brain #1 XGBoost, Brain #2 `objection_finder.py`, and Brain #3 `visual_matcher.py`), `llm_service.py` (with Gemini/Groq + automatic local fallback), and the SSE streaming endpoint `GET /api/simulations/{id}/stream` + chat endpoint. Test an end-to-end simulation via backend API/curl and verify realistic `BUY / CLICK / IGNORE` distributions and real K-Means clusters.
- **Phase 3 — Studio Builder & Live 60fps Swarm Arena (`frontend/`):**
  Build `/studio/new` (Cohort Builder + A/B Image Uploader) and `/simulations/[id]` Running State with `SwarmCanvas.tsx`, Stage Stepper, live CLIP card, and React Bits `AnimatedList` wired to the live SSE stream.
- **Phase 4 — Intelligence Dashboard, AI Pipeline Inspector & Focus Group Chat:**
  Build the Completed State of `/simulations/[id]` (Winner `BorderGlow` Banner, Recharts Funnels/Breakdowns, Brain #2 Friction Heatmap, **"Inspect AI Pipeline"** transparency tab, Crowd Grid + `PersonaDrawer.tsx` live chat) and `/simulations` History page.
- **Phase 5 — Aesthetic Landing Page & Final Polish:**
  Build `/` with React Bits `Aurora`/`DarkVeil`, `SplitText`, `MagicBento`, and interactive preview. Polish spacing, dark-mode contrast, empty/loading states, responsive layout, and confirm zero console errors.
