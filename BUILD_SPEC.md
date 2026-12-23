# Outage Prediction Demo — Full-Stack AI/ML & LangGraph Build Spec

## 1. Mission & Non-Negotiable Constraints

Build a synthetic-data, end-to-end AI/ML capability demo for a technical interview on **Friday, December 11, 2026**.

- **Fictional Utility:** `Lone Star Grid — Demo Utility`
- **Mandatory Banner (every screen):** `Synthetic demo data — fictional utility. Not an EY or Eversource system.`
- **Mandatory Footer (every screen):** Active `SEED`, active model version, active scoring mode, and a `Reset Demo` button.
- **Forbidden:** Real utility, client, EY, or Eversource data, branding, logos, or screenshots. Never use hard-coded, random, or simulated risk scores—every score must come from the trained LightGBM artifact.
- **Architecture Rule:** Classical ML (LightGBM) handles tabular outage scoring; **LangChain + LangGraph + Hybrid RAG** handles unstructured SOP retrieval, data-steward anomaly proposals, and storm briefings.
- **P0 Gate:** Build, test, and verify **all P0 milestones (M1–M6)** before writing any P1 code (M7–M8). P0 alone must be a complete, polished, presentable demo.

---

## 2. Mandatory Implementation Patterns (Do Not Deviate)

1. **Next.js API Proxy (no CORS or client-env bugs):**
   - `web/lib/api.ts` calls relative paths (`/api/...`).
   - `web/next.config.ts` rewrites `/api/:path*` to `${process.env.API_BASE_URL || "http://127.0.0.1:8000"}/api/:path*`.
   - `ANTHROPIC_API_KEY` and optional `LANGSMITH_API_KEY` exist ONLY in `api/`.
2. **Leaflet SSR Safety:** Import the Leaflet map component via `next/dynamic(..., { ssr: false })` with a loading skeleton so `npm run build` passes cleanly on Vercel.
3. **DuckDB Concurrency & Cloud Cold-Start Safety:**
   - Centralize all DuckDB access in `api/domain/db.py` with a `threading.Lock` on all writes and schema rebuilds (`data/hub.duckdb`).
   - On FastAPI `lifespan` startup, if `data/hub.duckdb` or the active LightGBM artifact is missing, automatically run `seed -> hub rebuild -> train -> normal score` so ephemeral cloud restarts boot demo-ready.
4. **Calibration + TreeSHAP (avoid `CalibratedClassifierCV` crash):**
   - Fit `LGBMClassifier` on train split; fit standalone post-hoc `IsotonicRegression(out_of_bounds="clip")` on validation scores; persist both artifacts.
   - Run `shap.TreeExplainer` directly on the underlying LightGBM booster; format top-3 absolute contributions using plain-language templates in `domain/features.py`.
5. **Compute & RAM Budget (<512 MB RAM, <25s training):**
   - Generate 24 months of history across 1,200 segments, but build `gold_training_set` at **3-day cadence** (all outage/storm segment-days + 15% stratified quiet days) = **~45,000–75,000 rows**.
   - **No PyTorch / `sentence-transformers`:** Implement Hybrid RAG using `rank-bm25` (lexical) + scikit-learn `TfidfVectorizer` + `TruncatedSVD` (dense semantic) fused via **Reciprocal Rank Fusion (RRF)**.
6. **Real LangGraph Persistence & HITL (P1):**
   - Use `langgraph` `StateGraph` + `langgraph-checkpoint-sqlite` (`SqliteSaver` backed by `data/langgraph_checkpoints.db`) with native `interrupt()` for human approval and `Command(resume=...)` to resume after Approve/Edit/Reject.
   - Keep the `interrupt()` node strictly side-effect-free; perform all database mutations in the downstream commit node.
7. **Claude API Parameter Safety (P1):**
   - Use `CLAUDE_MODEL` (default `claude-sonnet-5-5`) for synthesis/drafting and `CLAUDE_FAST_MODEL` (default `claude-haiku-5-5`) for fast guardrail/triage checks.
   - Do NOT pass `temperature`, `top_p`, or `top_k` to `claude-sonnet-5-5` (adaptive thinking rejects them with HTTP 400).

---

## 3. Stack & Repository Structure

Pin exact compatible stable versions (`package-lock.json`, `api/requirements.txt` with `==`). Record resolved versions in `README.md`. Never use pre-release versions.

- **Front end (`web/`):** Next.js (App Router), React, TypeScript (`strict: true`), Tailwind CSS, `leaflet` + `react-leaflet` (OSM tiles), `recharts`, native `fetch` + streaming fetch for SSE.
- **Back end (`api/`):** Python 3.12, FastAPI, Uvicorn, Pydantic v2, DuckDB, pandas, NumPy, LightGBM, scikit-learn, SHAP, `rank-bm25`, `langchain-core`, `langchain-anthropic`, `langgraph`, `langgraph-checkpoint-sqlite`, pytest.

```text
outage-demo/
  CLAUDE.md
  BUILD_SPEC.md
  README.md                  # setup, pinned versions, deploy steps, 5-min demo script
  .env.example               # ANTHROPIC_API_KEY, CLAUDE_MODEL, CLAUDE_FAST_MODEL, LANGSMITH_TRACING, LANGSMITH_API_KEY, SEED, API_BASE_URL, CORS_ORIGINS
  web/
    next.config.ts           # /api/:path* rewrite proxy
    app/                     # /, /data-hub, /model-lab, /storm, /patrol, /agents, /drift, /audit
    components/              # Sidebar, TopBar, DemoGuideDock, FeederMap, SegmentDrawer, RiskTable, Charts, AgentGraphStream, ApprovalQueue
    lib/api.ts               # typed fetch client matching Pydantic schemas
  api/
    main.py                  # FastAPI app, lifespan auto-bootstrap, CORS, router registration
    routers/                 # seed, hub, model, scoring, patrol, agents, drift, audit
    domain/
      db.py                  # DuckDB path, serialized write lock, query helpers
      topology.py            # 8 substations -> 40 feeders -> 1,200 segments (Houston-area polylines)
      generators.py          # SCADA, AMI, OMS (with seeded defects), weather, 3 storms, vegetation
      hub.py                 # idempotent bronze -> silver (quarantine) -> gold PIT transforms
      features.py            # single source of truth: names, PIT rules, SHAP templates
      model.py               # LightGBM champion + LogReg challenger + escalation + no-weather fallback + LOSO + Isotonic + TreeSHAP
      scoring.py             # normal + forecast-only storm scoring, capacity-bounded patrol ranking
      rag.py                 # (P1) 18 synthetic Utility SOPs + BM25/SVD Hybrid RAG with RRF + citations
      guardrails.py          # (P1) input/output prompt-injection & operational-boundary checks
      evals.py               # (P1) automated LLM evals (citation groundedness, entity faithfulness, policy compliance)
      agents.py              # (P1) LangGraph StateGraphs (Steward & Briefing) w/ SqliteSaver, retry loop, routing, caching, interrupt(), SSE
      drift.py               # (P1) feature PSI/KS, prediction shift, retrain trigger
      audit.py               # append-only DuckDB audit + agent_traces writer
    tests/                   # test_determinism, test_hub, test_leakage, test_patrol_feedback, test_audit, test_agents_p1
    requirements.txt
  data/                      # runtime DuckDB + models + checkpoints (git-ignored except .gitkeep)
```

---

## 4. Synthetic Data Generation (`SEED=42` default)

All randomness must flow from `np.random.default_rng(seed)`. Repeated `POST /api/seed/reset` with the same seed yields identical row counts and identical top-20 risk segments.

- **Topology:** 8 substations → 40 feeders → 1,200 segments → devices (reclosers, switches, transformers) → aggregate meter counts (30–280 customers/segment). Every segment stores its full `substation_id -> feeder_id -> segment_id` path. Place substations around fictional Houston-area zones and draw feeders as polylines with seeded coordinate jitter so the map resembles a real distribution network.
- **Asset Registry:** install year (age 1–45 yrs), asset type, `condition_score` (1–5, where 5 = worst), `is_overhead`, conductor type, `loading_pct`, `days_since_clean_patrol` (0–730).
- **Vegetation:** `canopy_density` (0–1), trim corridor distance, last trim date, trim cycle (3–5 yrs), `trim_overdue_years`.
- **SCADA & AMI:**
  - SCADA: timestamped voltage dips, recloser ops, momentary interruptions (≤5 min), fault flags. Cluster momentaries on high-canopy and poor-condition segments.
  - AMI daily: last-gasp counts, blink counts, voltage excursions, `ami_coverage_ratio` (include realistic low-coverage gaps).
- **OMS Outages (24 months):** sustained outages (>5 min), start/end, customers affected, cause (`VEGETATION`, `LIGHTNING`, `EQUIPMENT`, `ANIMAL`, `VEHICLE`, `UNKNOWN`). Inject intentional data defects into Bronze: ~10% `UNKNOWN` cause, ~25 exact duplicates, ~15 unknown segment IDs, ~10 negative durations, ~10 future timestamps, ~20 late-arriving records to exercise Silver rules.
- **Weather & Named Storms:**
  - 24 months daily historical weather (wind gust, rainfall, lightning density, soil saturation, temp) including **3 tagged historical storms** (`storm_id`) for Leave-One-Storm-Out backtesting.
  - **3 live forecast scenarios** for Storm Mode (`alpha` — Gulf squall line, `bravo` — slow tropical rain, `charlie` — dry cold front / high wind): 72-hour zone-level **forecast-only** wind gust, rainfall, and lightning.
- **Latent Signal Discipline:** Outage probability in the generator must genuinely increase with asset age, condition score, canopy/overdue trim, momentary history, and storm intensity, and decrease when `days_since_clean_patrol` is low. **Never expose latent risk or generator weights via API or UI.**

---

## 5. Governed Reliability Data Hub (DuckDB)

Implement schemas `bronze`, `silver`, `gold` in `domain/hub.py`. Every rebuild (`POST /api/hub/rebuild`) is idempotent and returns before/after counts plus rule metrics.

| Tier | Tables | Enforced Rules |
|---|---|---|
| **Bronze** | `bronze_scada_events`, `bronze_ami_daily`, `bronze_oms_outages`, `bronze_assets`, `bronze_weather`, `bronze_vegetation` | Append-only raw payloads + `ingested_at`, `source_system`. Zero cleaning, deduplication, or silent dropping. |
| **Silver** | `silver_segments`, `silver_events`, `silver_outages`, `silver_weather_daily`, `silver_quarantine` | Deduplicate on natural keys; quarantine invalid rows (unknown segment, negative duration, future timestamp, out-of-range metrics) into `silver_quarantine(source_table, raw_key, reason_code, quarantined_at)` — **never silently drop**; conform cause codes & units; resolve connectivity so every event maps to exactly one segment; flag late arrivals (`is_late=true`). Track pass/quarantine counts per rule. |
| **Gold** | `gold_segment_features`, `gold_training_set`, `gold_scores`, `gold_patrol_labels` | Strict point-in-time (PIT) joins: features for date $t$ use only events strictly `< t`. Forecast scoring uses `forecast_*` columns only. Model and UI read exclusively from Gold. |

---

## 6. Classical ML, Champion/Challenger, Calibration, ROI & SHAP

### Feature Registry (`domain/features.py` — Single Source of Truth)
Define every feature once with `name`, `label`, `pit_rule`, `group`, and `shap_template(val)`:
- **Reliability history:** `momentaries_7d`, `momentaries_30d`, `momentaries_90d`, `days_since_last_outage`, `outages_12m`, `feeder_outage_rate_12m`
- **Asset & telemetry:** `asset_age_years`, `condition_score`, `is_overhead`, `loading_pct`, `ami_blink_rate_30d`, `ami_last_gasp_30d`, `ami_coverage_ratio`
- **Vegetation & patrol:** `canopy_density`, `years_since_trim`, `trim_overdue_years`, `days_since_clean_patrol` *(directly updated by patrol feedback)*
- **Forecast weather & seasonality:** `forecast_max_wind_gust`, `forecast_rainfall_mm`, `forecast_lightning_density`, `soil_saturation`, `season_idx`

### Trained Models (`domain/model.py`)
1. **Champion — Segment 72h Risk (`LGBMClassifier`):**
   - Class imbalance: `scale_pos_weight = negatives / positives` (no SMOTE).
   - Splits: Chronological 80/20 train/validation split **plus** 3-fold **Leave-One-Storm-Out (LOSO)** backtest across the 3 historical storms.
   - Calibration: Post-hoc `IsotonicRegression(out_of_bounds="clip")` fit on validation scores; output 10-bin reliability curve data.
   - Metrics: `pr_auc` (headline), `roc_auc`, `precision_at_capacity` (top 96), `recall_at_threshold`, `brier_score`, plus threshold-curve points (`0.05` to `0.60` in `0.05` steps) powering the Model Lab ROI slider.
   - Explanations: `shap.TreeExplainer` on booster → top-3 human-readable reasons per segment (e.g., `"Vegetation trim 2.4 yrs overdue"`, `"8 momentaries in 30 days"`, `"Forecast wind gust 59 mph"`).
2. **Challenger — Linear Baseline (`LogisticRegression` + `StandardScaler`):** Trained on the identical split and feature set so Model Lab and Drift display a real, auditable Champion vs. Challenger comparison.
3. **Secondary — Momentary Escalation (`LGBMClassifier`):** Event-level model predicting probability a momentary interruption escalates to a sustained outage within 24h; reported in Model Lab and shown in the Segment Detail Drawer.
4. **Fallback — No-Weather Variant (`segment_risk_no_weather`):** LightGBM trained excluding `forecast_*` and `soil_saturation` columns for the P1 weather-feed failure toggle.

Persist every training run in `model_runs` (run ID, timestamp, seed, date window, feature version, hyperparams, champion & challenger metrics, LOSO results, calibration bins, threshold-ROI curve, artifact paths).

---

## 7. Scoring, Storm Mode & Patrol Feedback (P0)

- **Risk Bands (calibrated probability):** `Low (<0.12)`, `Medium (0.12–0.249)`, `High (0.25–0.449)`, `Critical (>=0.45)`.
- **Normal Day (`POST /api/scoring/run`):** Scores all 1,200 segments using latest features + normal-weather forecast into `gold_scores` with calibrated prob, band, top-3 SHAP reasons, `model_version`, `run_id`.
- **Storm Mode (`POST /api/scoring/storm`):**
  - Accepts `storm_id` (`alpha`, `bravo`, `charlie`), `crews` (default `12`), `segments_per_crew` (default `8`).
  - **Hard Leakage Rule:** Injects ONLY `forecast_*` columns from the scenario. Observed weather columns must never reach the scoring DataFrame; enforced by `tests/test_leakage.py`.
  - **Target Calibration:** Tune Storm Alpha's forecast intensity in the generator so **~350–450 segments** naturally cross into `High` or `Critical` (`>= 0.25`) without hard-coding the count.
  - **Patrol Ranking:** Rank flagged segments by `expected_customer_impact = calibrated_prob * customers`. Strictly cap output at `min(len(flagged), crews * segments_per_crew)` (default max `96`), group by feeder/zone, assign `Crew-01`..`Crew-N`, report remaining unpatrolled flagged count and expected customers at risk, and support CSV export.
  - Return deltas vs. normal day (`delta_prob`, `band_changed`).
- **Patrol Feedback (`POST /api/patrol/findings`):**
  - Accepts `segment_id`, `finding_type` (`VEGETATION_ENCROACHMENT`, `DAMAGED_EQUIPMENT`, `ANIMAL_GUARD_MISSING`, `NO_ISSUE_FOUND`, `OTHER`), `severity` (1–5), `notes`, `crew_id`. **Negative findings (`NO_ISSUE_FOUND`) are first-class labels.**
  - Appends to `gold_patrol_labels`.
  - Updates underlying segment attributes in Silver/Gold using real model features:
    - `VEGETATION_ENCROACHMENT` → increases `canopy_density` and `trim_overdue_years`.
    - `DAMAGED_EQUIPMENT` / `ANIMAL_GUARD_MISSING` → increases `condition_score`.
    - `NO_ISSUE_FOUND` → resets `days_since_clean_patrol = 0` and lowers risk-elevating condition/trim flags appropriately.
  - Immediately rescores the segment in the active mode (Normal or Storm) and returns `{ before_score, after_score, before_band, after_band, before_reasons, after_reasons }`.
  - Include a 1-click **"Quick Finding"** button on `/patrol` pre-filled with the #1 patrol segment.

---

## 8. P1: LangChain + LangGraph, Hybrid RAG, Guardrails, Caching, Evals & MLOps

Build ONLY after M6 (P0 Acceptance Gate) is 100% green.

### 8.1 Hybrid RAG Corpus (`domain/rag.py`)
- Seed **18 concise synthetic utility SOP chunks** (`SOP-001`..`SOP-018`) covering vegetation clearance rules, critical-load priority (hospitals/water pumps), high-wind overhead de-energization protocols, AMI coverage gap handling, and crew dispatch safety boundaries.
- Implement **Hybrid Search**: `BM25Okapi` lexical score + `TfidfVectorizer`/`TruncatedSVD` cosine similarity fused via **Reciprocal Rank Fusion (RRF, `k=60`)**. Return top-k chunks with `doc_id`, `title`, `snippet`, `bm25_rank`, `semantic_rank`, `rrf_score`. Expose `GET /api/rag/search?q=&k=5`.

### 8.2 LangGraph Stateful Agents, Model Routing & Caching (`domain/agents.py`)
Use `langchain-anthropic` (`ChatAnthropic`), `langgraph` `StateGraph`, and `SqliteSaver` (`data/langgraph_checkpoints.db`). If `ANTHROPIC_API_KEY` is missing, display a clean `"ANTHROPIC_API_KEY not configured"` state while keeping all other screens operational.

- **Tiered Model Routing:** Use `CLAUDE_FAST_MODEL` (`claude-haiku-5-5`) for fast guardrail/triage classification and `CLAUDE_MODEL` (`claude-sonnet-5-5`, no `temperature`/`top_p`/`top_k`) for structured steward proposals and storm briefings.
- **Response Caching:** Cache storm-briefing synthesis outputs in DuckDB `agent_cache` keyed by `(storm_id, model_version, prompt_hash)` so repeated runs display `Cache Hit` + saved latency/tokens in Agent Traces (with a `Bypass Cache` toggle for live demos).

Build **two explicit LangGraph workflows**:
1. **Data-Quality Steward Graph (`steward_graph`):**
   `guardrail_in` → `scan_anomalies` (DuckDB query over Bronze/Silver defects) → `retrieve_sops` (Hybrid RAG) → `propose_quarantine` (`with_structured_output(QuarantineProposal)`) → `validate_proposal` (Pydantic + business rules: valid row keys, non-empty reason, no table drops; loops back to `propose_quarantine` with validation feedback, max 2 retries) → `evaluate_draft` → `human_approval_gate` (**native `interrupt()`, side-effect-free**) → `execute_approved_quarantine` (writes to `silver_quarantine` ONLY if resumed with `decision="approve"`) → `audit_log`.
2. **Storm-Briefing Graph (`briefing_graph`):**
   `guardrail_in` → `load_storm_context` (live top patrol feeders, forecast weather, unpatrolled risk) → `retrieve_sops` (Hybrid RAG) → `draft_briefing` (checks cache or calls `with_structured_output(StormBriefingDraft)` requiring `[SOP-xxx]` citations and valid segment/feeder IDs) → `validate_and_guardrail_out` (blocks forbidden operational commands; retries once on schema/policy error) → `evaluate_draft` → `human_approval_gate` (**native `interrupt()`, side-effect-free**) → `issue_briefing` (marks `ISSUED` with optional human edits) → `audit_log`.

### 8.3 Guardrails, Evals, Streaming & Observability
- **Guardrails (`domain/guardrails.py`):** Block prompt injections on input and enforce hard operational boundaries on output (never dispatch crews, never operate breakers/reclosers, never message customers, never write outside approved quarantine/briefing tables). Provide a UI button **"Test Guardrail (Unauthorized Dispatch Prompt)"** to prove live blocking.
- **Automated LLM Evals (`domain/evals.py`):** Score every proposal/briefing before human review on:
  1. `citation_groundedness` (% of `[SOP-xxx]` tags verified in retrieved RAG chunks)
  2. `entity_faithfulness` (% of cited segment/feeder IDs verified in live DuckDB Gold tables — catches hallucinated IDs)
  3. `policy_compliance` (pass/fail against operational boundary rules)
- **Live SSE Streaming:** Expose `POST /api/agents/{steward|briefing}/stream` (`text/event-stream`, `X-Accel-Buffering: no`) streaming node transitions (`node_start`, `node_end`, `rag_hits`, `cache_status`, `retry`, `eval_scores`, `interrupted_for_approval`).
- **Observability:** Persist every graph execution to DuckDB `agent_traces` (`thread_id`, `graph_name`, `model_tier`, `model_id`, `prompt_version`, `cache_hit`, `node_latencies_ms`, `input_tokens`, `output_tokens`, `retry_count`, `guardrail_status`, `eval_scores`). Automatically enable LangSmith tracing if `LANGSMITH_TRACING=true` and `LANGSMITH_API_KEY` are configured.

### 8.4 Drift / MLOps & Failure-Mode Toggles (P1)
- **Drift Panel (`/drift`):** Feature PSI & KS-test vs. training baseline (green/amber/red thresholds), score distribution shift chart, retraining advice that follows the shift in the scores (score PSI > 0.2 with no storm or outage to explain it), plus the real **Champion (LightGBM) vs. Challenger (LogisticRegression)** table.
- **Failure-Mode Toggles:**
  - *Kill Weather Feed:* Switches scoring to `segment_risk_no_weather`, shows persistent amber banner `"DEGRADED MODE — Weather feed unavailable (no-weather fallback model)"`, tags scores `degraded_no_weather=true`.
  - *Corrupt GIS Connectivity:* Detaches 40 seeded segments from feeders; marks them `UNSCORED — Connectivity Unknown` and excludes them from patrol ranking (never guesses topology). Restoring repairs and rescores.

---

## 9. API Routes (FastAPI, JSON, Typed Pydantic Errors)

```text
GET  /api/health                                # { status, seeded, model_ready, active_seed, active_model_version, mode, pending_approvals }
POST /api/seed/reset                            # body: { seed?: int }
POST /api/hub/rebuild
GET  /api/hub/tables                            # counts + silver rule pass/quarantine metrics
GET  /api/hub/sample?tier=&table=&limit=50
POST /api/model/train                           # trains Champion LGBM + Challenger LogReg + Escalation + No-Weather fallback
GET  /api/model/runs
GET  /api/model/runs/{run_id}
GET  /api/model/explain/{segment_id}
POST /api/scoring/run                           # normal day
POST /api/scoring/storm                         # body: { storm_id, crews, segments_per_crew }
GET  /api/scores?mode=&limit=
GET  /api/segments/{segment_id}
GET  /api/patrol/plan?crews=12&segments_per_crew=8&format=json|csv
POST /api/patrol/findings                       # returns before/after score + band + SHAP diff
GET  /api/patrol/labels
GET  /api/audit?kind=&limit=100
--- P1 ---
GET  /api/rag/search?q=&k=5
POST /api/agents/inject-bad-data
POST /api/agents/steward/stream                 # SSE stream pausing at LangGraph interrupt()
POST /api/agents/briefing/stream                # SSE stream pausing at LangGraph interrupt()
POST /api/agents/guardrail-test                 # demonstrates input/output guardrail blocking
GET  /api/agents/approvals
POST /api/agents/approvals/{thread_id}/decide   # resumes LangGraph via Command(resume=...)
GET  /api/agents/traces
GET  /api/drift
POST /api/failure/weather-feed                  # body: { degraded: bool }
POST /api/failure/gis-connectivity              # body: { corrupted: bool }
```

---

## 10. Phased Build Order & Hard Gates

1. **M1 — Skeleton & Shell:** Repo layout, pinned deps, `db.py`, `/api/health`, Next.js proxy rewrite, Sidebar + TopBar + Synthetic Banner + Demo Guide Dock. *Verify: health 200, `npm run build` passes.*
2. **M2 — Synthetic Data & Data Hub:** `topology.py`, `generators.py`, `hub.py`, `audit.py`, `/data-hub`. *Verify: double-seed determinism, `silver_quarantine` holds all seeded defects with reason codes.*
3. **M3 — Feature Registry & Model Lab:** `features.py`, `model.py` (Champion LightGBM + Challenger LogReg + Escalation + No-Weather fallback + LOSO + Isotonic + Threshold ROI curve + TreeSHAP), `/model-lab`. *Verify: train <25s, leakage test green.*
4. **M4 — Normal Scoring & Map Dashboard:** `scoring.py`, `/` with `ssr: false` Leaflet map, KPI cards, Top-20 table, Segment Detail Drawer with SHAP waterfall bars.
5. **M5 — Storm Mode, Patrol Feedback & Audit:** `/storm` (3 scenarios, capacity cap, CSV), `/patrol` (Quick Finding + live score/SHAP diff), `/audit`. *Verify: Storm Alpha flags ~350–450, patrol list <= 96, both positive and `NO_ISSUE_FOUND` findings shift calibrated score + SHAP.*
6. **M6 — P0 HARD ACCEPTANCE GATE:** Full P0 pytest suite (determinism, quarantine, leakage, capacity cap, patrol feedback delta, audit completeness) + `npm run build` + end-to-end 5-min walkthrough pass. **STOP and report P0 status before writing any P1 code.**
7. **M7 — P1 LangChain/LangGraph, Hybrid RAG, Guardrails, Routing/Caching & Evals:** Implement `rag.py`, `guardrails.py`, `evals.py`, `agents.py`, `/agents` (live SSE visualizer + Approval Queue + RAG Inspector), and P1 mocked-LLM pytests proving retry loop, guardrail blocking, caching, evals, and `interrupt()` / `Command(resume=...)` persistence.
8. **M8 — P1 Drift, Failure Modes & Deploy:** Implement `drift.py`, `/drift`, failure-mode toggles, `README.md` with pinned versions & Vercel + Render/Railway configs, cold-start auto-bootstrap smoke test.

---

## 11. Scripted 5-Minute Interview Demo Flow & Honesty Lines

1. **0:00–0:50 Normal Day (`/`):** Show Lone Star Grid map (1,200 segments scored by LightGBM). Open top segment → calibrated probability, horizontal SHAP waterfall bars, momentary escalation risk.
2. **0:50–1:45 Governed Data & ML Proof (`/data-hub`, `/model-lab`):** Bronze → Silver quarantine counts → Gold PIT features. Model Lab: LightGBM Champion vs. LogisticRegression Challenger, PR-AUC, Precision@96, LOSO backtest, calibration curve, and Decision Threshold ROI slider.
3. **1:45–2:45 Storm Mode (`/storm`):** Trigger **Storm Alpha** (forecast-only, leakage-tested). ~400 segments flag High/Critical; 12 crews (96 capacity) ranked by `prob × customers`, grouped by feeder, with unpatrolled risk surfaced.
4. **2:45–3:30 Patrol Feedback (`/patrol`):** 1-click Quick Finding on #1 segment → live LightGBM rescore, updated SHAP reasons, map color update, appended to `gold_patrol_labels`.
5. **3:30–5:00 Governed LangGraph Agents, RAG & Audit (`/agents`, `/audit`):** Run Storm Briefing (watch live LangGraph SSE nodes: `Guardrail In -> Load Context -> Hybrid RAG -> Structured Draft -> Validator -> Evals -> Human Approval Interrupt`). Show `[SOP-xxx]` citations, automated Eval badges, tiered model/cache trace, and approval queue. Close on Audit & Traces: *"Classical ML predicts tabular risk; LangGraph + Hybrid RAG reasons over SOPs; guardrails and `interrupt()` keep humans in command."*

### Interview Honesty Lines
- *"This is my own synthetic-data demo built to prove the architecture and feedback loop end to end—not EY's or Eversource's system, and none of their data or internals are in it."*
- *"The LightGBM champion, LogisticRegression challenger, LOSO backtest, isotonic calibration, and TreeSHAP explanations are real; the data is synthetic, so metrics prove pipeline soundness rather than field accuracy."*
- *"Storm scoring uses forecast weather only; observed weather is excluded and enforced by automated leakage tests."*
- *"Agents propose quarantine actions and draft briefings with cited SOPs; humans approve everything via LangGraph `interrupt()`, and nothing dispatches crews or touches operations."*

---

## 12. Rich UI, Navigation & Executive Demo UX

Design the front end as a crisp **Grid Operations Control Center** optimized for 1440×900 screen-share clarity:

1. **Shell & Navigation (Zero Hunting During Demo):**
   - **Fixed Left Sidebar (`240px`, dark `bg-slate-950`):** Brand block (`Lone Star Grid — Demo Utility`) + numbered story navigation matching the 5-minute demo order:
     1. `Live Grid Map` (`/`)
     2. `Reliability Data Hub` (`/data-hub`)
     3. `Model Lab & ROI` (`/model-lab`)
     4. `Storm Operations` (`/storm`)
     5. `Patrol Feedback` (`/patrol`)
     6. `LangGraph Agents` (`/agents`) — *show live amber badge with pending approval count*
     7. `Drift & Resilience` (`/drift`)
     8. `Audit & Traces` (`/audit`)
   - **Sticky Top Command Bar (`56px`, white):** Mandatory synthetic-data banner pill (`Synthetic demo data — fictional utility. Not an EY or Eversource system.`), active mode status badge (`Normal Day` / `Storm Alpha` / `DEGRADED`), and quick `Reset Demo` button (with confirmation popover).
   - **Collapsible "5-Min Demo Guide" Dock (bottom-right toggle):** Shows `Step 1/5` through `Step 5/5` with Next/Back buttons that navigate straight to the target route and display a 1-line presenter cue (hideable with one click).

2. **Visual System & High-Signal Components:**
   - **Palette:** Light workspace (`bg-slate-50`), crisp white cards (`border-slate-200`, subtle shadow), tabular numerals (`tabular-nums`) for all probabilities and counts, color-blind-safe risk pills: `Low` (emerald), `Medium` (amber), `High` (orange), `Critical` (rose).
   - **Interactive Map (`/`):** Full-bleed card with floating risk legend, search-by-feeder/substation filter, clickable feeder polylines highlighting on hover, and a smooth right-hand **Segment Detail Drawer** featuring horizontal **SHAP Waterfall Bars** (rose bars pushing risk up, sky-blue bars pushing risk down) plus a 1-click `"Log Patrol on This Segment"` button.
   - **Model Lab ROI Control (`/model-lab`):** Interactive probability threshold slider dynamically updating Precision, Recall, Flagged Segments, and Expected Customers Protected alongside Champion (`LightGBM`) vs. Challenger (`LogisticRegression`) cards.
   - **Live LangGraph Pipeline Visualizer (`/agents`):** Horizontal connected node graph (`Guardrail In -> Scan/Context -> Hybrid RAG -> Structured Draft -> Validator/Retry -> Evals -> Human Approval Interrupt -> Commit`) animating live (`idle -> running -> passed / retried / paused`) from the FastAPI SSE stream.
   - **Approval Queue Cards (`/agents`):** Display automated **Eval Badges** (`Groundedness %`, `Entity Faithfulness %`, `Policy Pass/Fail`), `Model Tier` (`Sonnet 5.5` / `Haiku 5.5`), `Cache Hit/Miss`, retrieved `[SOP-xxx]` chips, inline edit textarea, and Approve / Reject buttons.
   - **Polish Rules:** Skeleton loaders for every fetch, toast notifications on rescore/finding/approval, zero raw JSON dumps outside collapsible Audit payloads.