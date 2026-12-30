# Lone Star Grid — Demo Utility · Outage-Risk Capability Demo

> **Synthetic demo data — fictional utility. Not an EY or Eversource system.**

An end-to-end AI/ML capability demo for a fictional distribution utility:

- **Classical ML for tabular risk:** LightGBM champion (monotone constraints, `scale_pos_weight`), post-hoc
  `IsotonicRegression` calibration, `shap.TreeExplainer` on the raw booster, LogisticRegression challenger,
  Leave-One-Storm-Out backtest, event-level momentary-escalation model, and a no-weather fallback model.
- **Governed data hub:** DuckDB Bronze → Silver (quarantine with reason codes, never silent drops) → Gold
  (strict point-in-time features).
- **Storm Mode:** forecast-only scoring (observed weather is blocked by a leakage guard + tests), capacity-bounded
  crew patrol ranking by `calibrated_prob × customers`, CSV export.
- **Patrol feedback loop:** findings (including `NO_ISSUE_FOUND` negatives) become Gold labels, update real model
  features, and trigger an immediate rescore with a SHAP diff.
- **P1 (M7–M8):** LangGraph agents with Hybrid RAG, guardrails, evals and human-in-the-loop `interrupt()`,
  drift monitoring, failure-mode toggles, deploy.

- **Storm Planner (`/planner`):** an agent that turns a plain-words goal ("12 crews, hospitals first") into a patrol plan.
  Claude chooses which tools to call and in what order; code checks every plan against the goal's limits and refuses a plan
  that breaks one. It only proposes: a person approves, and nothing dispatches a crew. Each run stops at 14 decisions,
  4 minutes or $0.20, and all runs share a daily cap (`PLANNER_DAILY_USD`, default 2). Every plan is compared with the fixed
  ranked list. Test goals: `cd api && python -m domain.planner_eval <api url>` (real Claude calls, costs money).

- **How Agents Work (P4):** how the two LangGraph agents are built (click any node: what it does and which eval guards it),
  a runnable **eval suite with one eval per stage** (hybrid RAG recall@3/MRR vs BM25-only and semantic-only, input
  guardrail block and false-positive rates on a red-team set, validator accuracy on seeded-bad structured output,
  groundedness/faithfulness evaluator self-tests, output-boundary detection, a 7-point briefing rubric, plus latency,
  retry, cache and token metrics from traces), and the **feedback loop**: human rejections and edits are promoted to
  regression cases, new red-team prompts join the golden set, and every run is kept in history. Deterministic, no key needed.
- **Explain the system (P2):** interactive **AI architecture** (a high-level map that zooms into seven low-level views, with
  playable flows for normal runs and failures; `web/lib/aiArchitecture.ts`, kept true to the code by
  `test_architecture_map.py`), the Databricks design, an Azure / AWS / Databricks comparison and the storm-day business flow, **Data Feeds** catalog (13 feeds → 26
  features, live row/quarantine counts, how a real utility sources, ingests and governs each), and a **What-If Storm
  Simulator** that re-scores all segments with the real model for any forecast (nothing persisted). Each feed shows its
  purpose, the value it adds, a sample record as it arrives on the wire plus real Bronze rows and a quarantined example,
  and ingestion tools for this demo vs Azure / AWS / Databricks. **How We Train** walks the 10 training steps with live
  numbers from the active model (label, PIT features, sampling, time split, champion vs challenger, calibration,
  evaluation + LOSO, SHAP, registry, monitoring) and the enterprise MLOps equivalent of each.
- **Ask Lone Star Grid (`/ask`):** a chat assistant that knows the whole app (architecture, rules, guardrails, data
  model, pages, agents, the Databricks build) and cites `[path § section]` for every answer. On Databricks it is a
  Mosaic AI agent over the repo indexed in Vector Search, with UC SQL function tools for live numbers
  (`databricks bundle run app_assistant`); when that endpoint is off, the API answers from the same chunks with its
  zero-PyTorch hybrid RAG. See [databricks/README.md](databricks/README.md#ask-lone-star-grid-app_assistant-job-on-demand).
- **RAG Quality (`/rag-quality`):** recall, precision, MRR, nDCG, faithfulness, groundedness, correctness, refusals, speed
  and cost for the assistant, over 36 labelled questions. Search is re-scored live for any k, keyword/meaning mix or RRF
  constant. Answer scores come from a recorded run (`api/domain/rag_quality_run.json`), so after rebuilding the corpus
  re-run `api/scripts/rag_quality_run.py` and judge the answers again. A test fails until that is done.
  New Ask answers are also checked in the background by `CLAUDE_FAST_MODEL` (faithfulness, groundedness, relevance,
  citation accuracy) and the newest 200 are kept in `data/live_quality.db`, which needs a persistent disk to survive a
  restart. Questions and answers show on the page; emails, phone numbers and keys are masked. `LIVE_QUALITY=0` turns it off.
  Learning mode works every number out from the real data: `GET /api/rag-quality/questions/{id}` returns each chunk as
  the model read it, the words that prove each fact, the ranks, the best possible order and every claim.
- **Step-by-Step Traces (`/traces`, Learning view):** every Ask question from the chat and every agent run is recorded
  with each step's input, output, reason, timing, prompts, SQL and score arithmetic. The newest 150 are kept in
  `data/traces.db`, which also needs a persistent disk to survive a restart. Emails, phone numbers and keys are masked,
  but anyone who can open the site can read the rest. The data pipeline and model scoring are not traced.
- **Feature set fv2.0:** three new synthetic feeds, LiDAR vegetation clearance, line-sensor anomalies (55% of feeders),
  and pole inspections, each with seeded defects that land in quarantine. Champion PR-AUC 0.53 → 0.65.

```
web/  Next.js (App Router) + Tailwind + react-leaflet + recharts   → proxies /api/* to FastAPI
api/  FastAPI + DuckDB + LightGBM + scikit-learn + SHAP (+ LangGraph in P1)
data/ runtime DuckDB, model artifacts, checkpoints (git-ignored)
```

## Quick start (local)

Prereqs: Python 3.12, Node 20+ (tested on Node 22).

```bash
# 1) Backend
cd api
python3.12 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp ../.env.example .env          # put ANTHROPIC_API_KEY here (only needed for P1 agents)
uvicorn main:app --port 8000     # first start auto-bootstraps: seed → hub → train → score (~20s)

# 2) Front end (new terminal)
cd web
npm ci
npm run dev                      # http://localhost:3000
```

The browser only calls relative `/api/*` paths; `web/next.config.ts` rewrites them server-side to
`API_BASE_URL` (default `http://127.0.0.1:8000`). No keys ever reach `web/`.

**Where your Anthropic key goes:** `api/.env` locally, and the backend host's environment variables when deployed
(Render → service → Environment). Never in `web/`, never committed.

## Verification

```bash
cd api && python -m pytest -q     # P0 suite: determinism, quarantine, leakage, capacity cap, patrol feedback, audit
cd web && npm run build           # must pass cleanly (Leaflet is loaded with next/dynamic ssr:false)
```

| P0 acceptance check | Where it's enforced |
|---|---|
| Same SEED → identical row counts + identical top-20 | `tests/test_determinism.py` |
| Every seeded Bronze defect lands in `silver_quarantine` with a reason code; Bronze = Silver + quarantine | `tests/test_hub.py` |
| Features for day *t* use only events `< t`; observed weather never reaches a scoring frame | `tests/test_leakage.py` |
| Storm Alpha flags ~350–450 segments; patrol list ≤ crews × segments_per_crew (96) | `tests/test_storm_and_capacity.py` |
| Positive and `NO_ISSUE_FOUND` findings move calibrated score + SHAP | `tests/test_patrol_feedback.py` |
| Append-only audit covers every pipeline action | `tests/test_audit.py` |
| Training set 45k–75k rows, training < 25s | `tests/test_determinism.py::test_training_budget` |

| P1 check | Where it's enforced |
|---|---|
| Steward graph: retry on invalid proposal, `interrupt()` pause, resume after restart (SQLite checkpoint), reject writes nothing | `tests/test_agents_p1.py` |
| Briefing graph: cache hit on rerun, input-injection block, output-boundary block, citation/entity evals | `tests/test_agents_p1.py` |
| Drift report (26 features PSI/KS, score shift, retrain flag trips on a storm) | `tests/test_drift_failure_p1.py` |
| Weather-feed kill → no-weather model + `degraded_no_weather`; GIS corruption → 40 `UNSCORED`, excluded from patrol, restore rescores | `tests/test_drift_failure_p1.py` |
| New feeds never silently drop (Bronze = Silver + quarantine for LiDAR, sensors, poles) | `tests/test_hub.py` |
| Agent eval suite meets every stage threshold; red-team prompts and human decisions flow into regression cases | `tests/test_agents_p1_evals.py` |
| Storm Planner: limits checked in code, invented numbers refused, step/time/cost limits, approval before any write | `tests/test_planner.py` |
| Feed catalog covers every model feature; what-if is monotone in gust, zone-scoped and not persisted | `tests/test_insights.py` |
| Cold start: empty `DATA_DIR` auto-seeds + trains in the FastAPI lifespan before serving | `tests/test_drift_failure_p1.py::test_cold_start_auto_bootstrap` |

### LLM modes (P1 agents)

| `LLM_MODE` / key | Behaviour |
|---|---|
| `ANTHROPIC_API_KEY` set (default) | Live Claude: drafts on `CLAUDE_MODEL` (claude-sonnet-5-5), guardrail triage on `CLAUDE_FAST_MODEL` (claude-haiku-5-5). Structured output via `with_structured_output(method="json_schema")`; no sampling params are passed. |
| `LLM_MODE=offline` | Deterministic template drafts, clearly labelled "OFFLINE TEMPLATE". Graph, RAG, guardrails, evals, approvals and audit are still real. Good fallback if the network fails mid-demo. |
| no key, no `LLM_MODE` | `/agents` shows "ANTHROPIC_API_KEY not configured". Everything else works. |

## Deploy

**Backend → Render** (Blueprint in `render.yaml`): New → Blueprint → pick this repo. Set `ANTHROPIC_API_KEY`
(and optionally `LANGSMITH_API_KEY`) as secret env vars, and `CORS_ORIGINS` to your Vercel URL. The service
auto-bootstraps on every cold start, so an ephemeral disk is fine. Free/Starter instances have 512 MB RAM; the
bootstrap peaks near that, so use a 1 GB+ plan if you see OOM restarts. Free instances sleep when idle —
open the site a few minutes before presenting.

**Ask Lone Star Grid on Databricks (optional):** to have `/ask` use the Databricks agent instead of the API's local
hybrid RAG, set `DATABRICKS_HOST` and `DATABRICKS_TOKEN` (a token that can query the
`agents_workspace-lonestar_ml-app_assistant_agent` endpoint) as secret env vars on the API. The token never reaches
`web/`. After changing docs or code, refresh the API's offline snapshot with `python3 databricks/rag/build_app_corpus.py`.

**Front end → Vercel:** import the repo, set **Root Directory = `web`**, and add env var
`API_BASE_URL=https://<your-render-service>.onrender.com`. Deploy.

## Pinned versions (resolved)

| Front end | Version | Back end | Version |
|---|---|---|---|
| next | 16.5.1 | python | 3.12.3 |
| react / react-dom | 19.3.1 | fastapi | 0.166.0 |
| typescript | 5.9.3 | uvicorn | 0.56.0 |
| tailwindcss | 4.3.3 | pydantic | 2.14.4 |
| leaflet | 1.9.4 | duckdb | 2.0.1 |
| react-leaflet | 5.0.0 | pandas / numpy | 3.1.2 / 2.5.5 |
| recharts | 3.11.3 | lightgbm | 4.7.0 |
| | | scikit-learn | 1.10.0 |
| | | shap | 0.54.1 |
| | | rank-bm25 | 0.2.2 |
| | | langchain-core / langchain-anthropic | 1.9.3 / 1.9.0 |
| | | langgraph / langgraph-checkpoint-sqlite | 1.3.0 / 3.1.3 |

Full lock: `api/requirements.txt`, `web/package-lock.json`. No PyTorch or `sentence-transformers`.

## 5-minute demo script

1. **0:00–0:50 · Live Grid Map (`/`)** — 1,200 segments on 40 feeders scored by the trained LightGBM. Click the
   #1 segment: calibrated 72h probability, SHAP waterfall (rose = pushes risk up, blue = down), escalation risk.
2. **0:50–1:45 · Data Hub (`/data-hub`) → Model Lab (`/model-lab`)** — every seeded defect caught in Silver with a
   reason code; Gold PIT features. Champion vs challenger, PR-AUC, Precision@96, LOSO backtest, calibration curve,
   drag the threshold slider.
3. **1:45–2:45 · Storm Operations (`/storm`)** — trigger **Storm Alpha** (forecast-only). ~375 segments flag
   High/Critical; 12 crews × 8 = 96 assigned by `prob × customers`, grouped by feeder; unpatrolled risk surfaced.
   Export CSV.
4. **2:45–3:30 · Patrol Feedback (`/patrol`)** — **Quick Finding: No issue** on the #1 segment → live rescore
   (e.g. 92% → 63%), SHAP diff shows "Clean patrol 0 days ago" pulling risk down; label appended to
   `gold_patrol_labels`. Try **Quick Finding: Vegetation** to show risk going up.
5. **3:30–5:00 · Agents (`/agents`) → Drift (`/drift`) → Audit (`/audit`)** — Run **Storm Briefing**: nodes light
   up live over SSE, Hybrid RAG hits (BM25 + LSA, RRF), evals (groundedness / entity faithfulness / policy), then the
   graph pauses at `interrupt()`; approve (or edit) in the queue. Click **Test Guardrail** to show the unauthorized
   dispatch prompt blocked on input *and* output. Optionally **Inject bad data → Run Data Steward** → approve → 7
   rows quarantined. On `/drift`, show feature PSI/KS + "Retraining Recommended" during the storm, Champion vs
   Challenger, then **Kill Weather Feed** (amber DEGRADED banner everywhere, no-weather model) and **Corrupt GIS**
   (40 segments UNSCORED, never guessed). Restore both. Close on the append-only audit trail.

The **5-Min Demo Guide** dock (bottom-right) walks these steps with presenter cues. **Reset Demo** (top bar or
footer) regenerates everything from the active SEED in ~20s.

### Honesty lines

- "This is my own synthetic-data demo built to prove the architecture and feedback loop end to end — not EY's or
  Eversource's system, and none of their data or internals are in it."
- "The LightGBM champion, LogisticRegression challenger, LOSO backtest, isotonic calibration, and TreeSHAP
  explanations are real; the data is synthetic, so metrics prove pipeline soundness rather than field accuracy."
- "Storm scoring uses forecast weather only; observed weather is excluded and enforced by automated leakage tests."
- "During a storm the drift monitor flags the forecast features by design; the flag goes to a human, it doesn't
  auto-retrain. Without the weather feed the fallback model can't see the storm. That's the honest answer, and why
  the banner is loud."
- "Agents propose quarantine actions and draft briefings with cited SOPs; humans approve everything via LangGraph
  `interrupt()`, and nothing dispatches crews or touches operations."

### Design notes worth mentioning if asked

- **Calibration:** `IsotonicRegression` is fit on the chronological validation window with inverse-sampling weights
  (quiet days are 15%-sampled in Gold), so probabilities reflect the real population. Plateaus are interpolated
  between their midpoints so the mapping stays monotone without flat steps.
  There are two tables: one from all days, and one from ordinary days (forecast gust under 40 mph). The forecast gust picks
  between them, with a smooth mix from 35 to 45 mph. One table for all days expected about twice the real outages on ordinary days.
- **Monotone constraints** on domain-obvious features (condition, canopy, trim overdue, momentaries, forecast
  weather, days since clean patrol) keep explanations and field-feedback directionally sane.
- **Point-in-time:** Gold features for date *t* come from cumulative sums over the half-open window `[t-w, t)`;
  labels look forward `[t, t+3d)`. `test_features_are_point_in_time` mutates the future and asserts features don't move.
