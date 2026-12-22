"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { centerInScroller, revealIfStacked } from "@/lib/layout";
import { Button, Card, LearnNote } from "@/components/ui";

/**
 * Detailed, interactive architecture map with two views:
 *  - "app":        this repo as built (Next.js on Vercel → FastAPI on Render → domain modules → DuckDB / SQLite / Claude)
 *  - "databricks": the production target from the databricks/ Asset Bundle (Delta + Unity Catalog medallion, MLflow, Mosaic AI)
 * Hover a component to highlight its connections; click for details. "Trace" animates one request end to end.
 */

type View = "app" | "databricks";
interface N {
  id: string; lane: number; label: string; tech: string; what: string;
  where?: string; href?: string; tone?: string;
}
interface E { from: string; to: string; label?: string }
interface Lane { title: string; tone: string }
interface Bar { label: string; text: string; tone: string }
interface Model { lanes: Lane[]; nodes: N[]; edges: E[]; bars: Bar[]; trace: { edges: [string, string][]; text: string[] } }

const APP: Model = {
  lanes: [
    { title: "Browser · Next.js 16 App Router on Vercel", tone: "#e0f2fe" },
    { title: "API · FastAPI on Render", tone: "#ede9fe" },
    { title: "Data & ML core · api/domain", tone: "#dcfce7" },
    { title: "GenAI layer · api/domain", tone: "#fae8ff" },
    { title: "State & external services", tone: "#fef3c7" },
  ],
  nodes: [
    { id: "ops", lane: 0, label: "Ops screens", tech: "Leaflet map · Storm · Patrol", what: "Live grid map, storm operations with the patrol plan and critical-load toggle, and crew patrol feedback. Leaflet loads via next/dynamic with ssr:false.", where: "web/app/{page,storm,patrol}", href: "/storm" },
    { id: "mlui", lane: 0, label: "Data & model screens", tech: "Data Hub · Model Lab · Drift", what: "Bronze/Silver/Gold counts and quarantine, champion vs challenger with the ROI slider, drift and failure toggles.", where: "web/app/{data-hub,model-lab,drift}", href: "/model-lab" },
    { id: "agui", lane: 0, label: "Agents & audit", tech: "SSE stream · approvals", what: "Streams LangGraph node events over SSE and shows the approval queue; audit and agent traces.", where: "web/app/{agents,audit}", href: "/agents" },
    { id: "explain", lane: 0, label: "Explain pages", tech: "Architecture · Walkthrough · Playground", what: "How-it-works pages, the what-if simulator and this walkthrough. Learning content only renders in Learning mode.", where: "web/app/{architecture,walkthrough,…}", href: "/architecture" },
    { id: "proxy", lane: 0, label: "/api/* rewrite", tech: "next.config.ts", what: "Server-side rewrite of /api/:path* to API_BASE_URL. The browser only ever calls relative /api paths, so no API keys or hosts reach the client.", where: "web/next.config.ts · web/lib/api.ts" },

    { id: "r_hub", lane: 1, label: "seed · hub", tech: "/api/seed/reset · /api/hub/*", what: "Reset to the normal-day baseline snapshot (~0.1 s) or rebuild the medallion idempotently.", where: "api/routers/{system,hub}.py" },
    { id: "r_model", lane: 1, label: "model", tech: "/api/model/*", what: "Train, metrics, calibration bins, threshold ROI curve, champion vs challenger.", where: "api/routers/model.py" },
    { id: "r_score", lane: 1, label: "scoring", tech: "/api/scoring/{run,storm}", what: "Normal-day and forecast-only storm scoring; patrol plan with crews × segments cap and critical-load priority.", where: "api/routers/scoring.py" },
    { id: "r_patrol", lane: 1, label: "patrol", tech: "/api/patrol/findings", what: "Append a crew finding and rescore the segment; returns before/after score, band and reasons.", where: "api/routers/patrol.py" },
    { id: "r_agents", lane: 1, label: "agents · rag", tech: "/api/agents/*/stream (SSE)", what: "Runs the steward and briefing graphs, streams node_start/node_end/eval_scores/interrupted_for_approval, resumes with the human decision.", where: "api/routers/agents.py" },
    { id: "r_ops", lane: 1, label: "drift · audit · health", tech: "/api/drift · /api/audit", what: "Drift metrics, failure toggles, audit log and traces, health and live architecture counts.", where: "api/routers/{drift,audit,system}.py" },

    { id: "gen", lane: 2, label: "generators + topology", tech: "SEED=42 · NumPy", what: "8 substations → 40 feeders → 1,200 segments; 13 feeds with planted defects; 3 historical storms and 3 forecast scenarios.", where: "api/domain/{generators,topology}.py" },
    { id: "hub", lane: 2, label: "medallion hub", tech: "bronze → silver → gold", what: "Append-only Bronze, rule-coded quarantine in Silver, point-in-time Gold. All writes behind one threading.Lock.", where: "api/domain/hub.py · db.py", href: "/data-hub" },
    { id: "feat", lane: 2, label: "feature registry", tech: "26 features · PIT rules", what: "Single source of truth for names, PIT rules, groups and SHAP sentence templates, used by training and scoring.", where: "api/domain/features.py", href: "/training" },
    { id: "model", lane: 2, label: "model training", tech: "LightGBM · Isotonic · LOSO", what: "LightGBM champion, LogReg challenger, escalation model and no-weather fallback; isotonic calibration; Leave-One-Storm-Out backtest.", where: "api/domain/model.py", href: "/model-lab" },
    { id: "score", lane: 2, label: "scoring + criticality", tech: "TreeSHAP · prob × customers × weight", what: "Calibrated probability, band, top-3 TreeSHAP reasons; capacity-capped patrol ranking with critical-load weights.", where: "api/domain/{scoring,criticality}.py", href: "/storm" },
    { id: "patrol", lane: 2, label: "patrol feedback", tech: "labels → features → rescore", what: "Findings update real model features (canopy, condition, days since clean patrol) and rescore in the active mode.", where: "api/domain/patrol.py", href: "/patrol" },
    { id: "drift", lane: 2, label: "drift & resilience", tech: "PSI · KS · fallbacks", what: "Feature PSI/KS vs training baseline, retrain flag at PSI > 0.2, no-weather fallback and UNSCORED on broken GIS.", where: "api/domain/drift.py", href: "/drift" },

    { id: "guard", lane: 3, label: "guardrails", tech: "rules + Haiku triage", what: "Blocks prompt injection on input and operational commands on output: no dispatch, no switching, no customer contact.", where: "api/domain/guardrails.py", tone: "#e11d48" },
    { id: "rag", lane: 3, label: "hybrid RAG", tech: "BM25 + TF-IDF/SVD · RRF k=60", what: "18 synthetic SOP chunks; lexical and LSA rankings fused with Reciprocal Rank Fusion. No PyTorch.", where: "api/domain/rag.py" },
    { id: "agents", lane: 3, label: "LangGraph agents", tech: "StateGraph · interrupt() · Command(resume)", what: "steward_graph and briefing_graph with a validator retry loop and a side-effect-free human approval gate. Writes happen downstream of the gate.", where: "api/domain/agents.py", href: "/agents" },
    { id: "evals", lane: 3, label: "evals", tech: "groundedness · faithfulness · policy", what: "Scores every draft before review: citations found in retrieved SOPs, IDs found in Gold, operational policy pass/fail.", where: "api/domain/evals.py", href: "/agent-evals" },
    { id: "llm", lane: 3, label: "model router", tech: "CLAUDE_MODEL · CLAUDE_FAST_MODEL", what: "Sonnet for drafting, Haiku for triage; read from env so models swap without code edits. No temperature/top_p/top_k on Sonnet.", where: "api/domain/llm.py" },
    { id: "audit", lane: 3, label: "audit + traces", tech: "append-only", what: "Every action and graph run: tokens, latency, cache hits, retries, guardrail status, eval scores.", where: "api/domain/audit.py", href: "/audit" },

    { id: "duck", lane: 4, label: "DuckDB hub.duckdb", tech: "bronze · silver · gold · meta", what: "The lakehouse on one machine: medallion schemas, model_runs, agent_cache, agent_traces, audit_log.", where: "data/hub.duckdb" },
    { id: "art", lane: 4, label: "model artifacts", tech: "data/models/{run}", what: "Booster, calibrator and challenger per run; a baseline snapshot powers the 0.1 s Reset Demo.", where: "data/models · data/baseline" },
    { id: "ckpt", lane: 4, label: "LangGraph checkpoints", tech: "SqliteSaver", what: "Graph state per thread, so an interrupted briefing can resume after approval, even after a restart.", where: "data/langgraph_checkpoints.db" },
    { id: "claude", lane: 4, label: "Claude API", tech: "Sonnet 5.5 · Haiku 5.5", what: "Structured drafting and fast triage. ANTHROPIC_API_KEY stays server-side on Render; without it, the app shows a clean not-configured state.", tone: "#7c3aed" },
    { id: "lsmith", lane: 4, label: "LangSmith", tech: "optional tracing", what: "Enabled automatically when LANGSMITH_TRACING=true and LANGSMITH_API_KEY are set." },
  ],
  edges: [
    { from: "ops", to: "proxy" }, { from: "mlui", to: "proxy" }, { from: "agui", to: "proxy" }, { from: "explain", to: "proxy" },
    { from: "proxy", to: "r_hub" }, { from: "proxy", to: "r_model" }, { from: "proxy", to: "r_score" }, { from: "proxy", to: "r_patrol" }, { from: "proxy", to: "r_agents", label: "SSE" }, { from: "proxy", to: "r_ops" },
    { from: "r_hub", to: "gen" }, { from: "r_hub", to: "hub" }, { from: "r_model", to: "model" }, { from: "r_score", to: "score" }, { from: "r_patrol", to: "patrol" }, { from: "r_ops", to: "drift" },
    { from: "gen", to: "hub", label: "13 feeds" }, { from: "hub", to: "feat" }, { from: "feat", to: "model" }, { from: "feat", to: "score" }, { from: "model", to: "score", label: "champion" }, { from: "patrol", to: "score", label: "rescore" }, { from: "drift", to: "score", label: "fallback" },
    { from: "r_agents", to: "agents" }, { from: "agents", to: "guard" }, { from: "agents", to: "rag" }, { from: "agents", to: "evals" }, { from: "agents", to: "llm" }, { from: "agents", to: "audit" }, { from: "score", to: "agents", label: "storm context" }, { from: "hub", to: "agents", label: "anomalies" },
    { from: "hub", to: "duck" }, { from: "model", to: "art" }, { from: "agents", to: "ckpt" }, { from: "llm", to: "claude" }, { from: "audit", to: "duck" }, { from: "agents", to: "lsmith" }, { from: "r_ops", to: "audit" },
  ],
  bars: [
    { label: "Bootstrap", text: "On FastAPI startup: seed → hub rebuild → train → normal score if hub.duckdb or the active model is missing. Render runs it at build time so startup is instant.", tone: "#0ea5e9" },
    { label: "Safety", text: "Single DuckDB write lock · leakage test on storm scoring · interrupt() gate is side-effect free · secrets only in api/ · fictional utility only.", tone: "#e11d48" },
    { label: "Ship", text: "Push to main: Vercel redeploys web automatically; Render serves the API (free plan, sleeps when idle). pytest + npm run build after every change.", tone: "#16a34a" },
  ],
  trace: {
    edges: [["agui", "proxy"], ["proxy", "r_agents"], ["r_agents", "agents"], ["agents", "guard"], ["score", "agents"], ["agents", "rag"], ["agents", "llm"], ["llm", "claude"], ["agents", "evals"], ["agents", "ckpt"], ["agents", "audit"], ["audit", "duck"]],
    text: [
      "Duty officer presses Generate briefing; the browser calls relative /api.",
      "Vercel rewrites to the FastAPI service; the response is an SSE stream.",
      "The router starts briefing_graph on a new thread.",
      "guardrail_in screens the request (rules + Haiku triage).",
      "load_storm_context pulls the live patrol plan and forecast from scoring.",
      "retrieve_sops runs BM25 + LSA and fuses them with RRF.",
      "draft_briefing goes through the model router to Sonnet…",
      "…which returns a structured draft with [SOP-xxx] citations.",
      "evaluate_draft scores groundedness, faithfulness and policy.",
      "human_approval_gate calls interrupt(); state is checkpointed in SQLite.",
      "On approve, issue_briefing marks it ISSUED and audit_log records it…",
      "…in the append-only audit table in DuckDB.",
    ],
  },
};

const DBX: Model = {
  lanes: [
    { title: "Sources", tone: "#f1f5f9" },
    { title: "Ingest", tone: "#e0f2fe" },
    { title: "Bronze & Silver · Delta in Unity Catalog", tone: "#fef3c7" },
    { title: "Gold & semantic layer", tone: "#fef9c3" },
    { title: "ML & AI · MLflow, Model Serving, Mosaic AI", tone: "#e0e7ff" },
    { title: "Consumers", tone: "#dcfce7" },
  ],
  nodes: [
    { id: "s_ot", lane: 0, label: "SCADA · line sensors", tech: "OT events, seconds", what: "Breaker operations, fault currents, sensor anomalies. Published to Kafka / Event Hubs from the OT DMZ." },
    { id: "s_ami", lane: 0, label: "AMI meters", tech: "last gasps · blinks", what: "Smart-meter pings and daily aggregates; coverage gaps are a feature, not an error." },
    { id: "s_biz", lane: 0, label: "OMS · EAM · CIS", tech: "outages · assets · customers", what: "Outage log, asset registry (with change feed for SCD2), customer accounts including critical sites." },
    { id: "s_wx", lane: 0, label: "Weather vendors", tech: "observed + 72h forecasts", what: "Each forecast issuance versioned so storm scoring stays forecast-only." },
    { id: "s_files", lane: 0, label: "LiDAR · poles · GIS", tech: "periodic files", what: "LiDAR flights, pole inspections, GIS topology snapshots and vegetation work." },
    { id: "s_field", lane: 0, label: "Crew findings", tech: "app write-back", what: "Patrol results including 'no issue found', written back for labels." },

    { id: "i_stream", lane: 1, label: "Structured Streaming", tech: "Kafka / Event Hubs", what: "Exactly-once micro-batches into streaming Bronze tables via checkpoints." },
    { id: "i_al", lane: 1, label: "Auto Loader", tech: "cloudFiles · availableNow", what: "Loads each new file in the UC Volume once, with schema inference, _rescued_data, _source_file and _ingest_ts. File-arrival trigger in production.", where: "databricks/notebooks/01_bronze_autoloader.py" },
    { id: "i_cdc", lane: 1, label: "Lakeflow Connect CDC", tech: "inserts · updates · deletes", what: "Only changed rows from SAP / OMS / CIS; feeds AUTO CDC for history." },

    { id: "bronze", lane: 2, label: "Bronze tables", tech: "lonestar_bronze.*_raw", what: "Append-only, as received, replayable. 13 feeds land as monthly files in /Volumes/…/raw_landing first.", where: "00_land_raw · 01_bronze_autoloader" },
    { id: "silver", lane: 2, label: "Silver pipeline", tech: "Lakeflow Declarative", what: "Typed, deduped, conformed tables; expect_all_or_drop with pass rates in the pipeline UI. Serverless, Photon.", where: "databricks/notebooks/02_silver_pipeline.py" },
    { id: "quar", lane: 2, label: "Quarantine", tech: "reason codes", what: "Failed rows routed with a reason; on seed 42 exactly the 97 planted defects land here.", tone: "#e11d48" },
    { id: "scd2", lane: 2, label: "assets_history", tech: "SCD Type 2 · AUTO CDC", what: "Asset changes kept as versions with valid_from / valid_to, so features use the asset as it was on day t." },

    { id: "dq", lane: 3, label: "DQ gate", tech: "03a check · 03b hold", what: "Gold is only built if the quarantine matches expectations; otherwise the job holds and alerts.", where: "03a_dq_check · 03b_dq_hold" },
    { id: "feat", lane: 3, label: "Feature tables", tech: "26 PIT features · liquid clustered", what: "Segment × day features using only data before t; training set and SAIFI/SAIDI/CAIDI KPIs.", where: "databricks/notebooks/03_gold.py" },
    { id: "star", lane: 3, label: "Star schema", tech: "dim_* · fact_*", what: "dim_date, dim_zone, dim_feeder (SCD1), dim_segment (SCD2), dim_cause, dim_storm (unknown member); fact_outage, fact_segment_day, fact_zone_month.", where: "databricks/notebooks/09_gold_star.py" },
    { id: "mv", lane: 3, label: "mv_reliability", tech: "UC metric view", what: "SAIFI, SAIDI and CAIDI defined once, sliceable by zone and time, so BI and Genie agree on the number." },
    { id: "risk", lane: 3, label: "segment_risk_latest", tech: "scores + top-3 SHAP", what: "Latest-day calibrated risk per segment with TreeSHAP drivers; what the app, dashboard and agent read." },

    { id: "mlflow", lane: 4, label: "MLflow + UC registry", tech: "outage_risk_72h@champion", what: "LightGBM + isotonic trained in a job, tracked in MLflow, registered in Unity Catalog with a champion alias.", where: "databricks/notebooks/04_train_model.py" },
    { id: "serve", lane: 4, label: "Model Serving", tech: "scale to zero · inference table", what: "Real-time risk endpoint; a check asserts real-time scores equal batch scores. AI Gateway inference table logs requests.", where: "07_serve_risk_model.py" },
    { id: "vs", lane: 4, label: "Vector Search", tech: "gte-large-en · Delta Sync", what: "Managed embeddings over lonestar_ml.sop_chunks (Change Data Feed on) for the 18 SOPs.", where: "06_sop_index.py" },
    { id: "agent", lane: 4, label: "Mosaic AI agent", tech: "ResponsesAgent · 3 tools", what: "SOP search, top-risk segments, segment detail. Refuses dispatch/switching/customer messages before any LLM call; ADVISORY + human approval. mlflow.genai.evaluate on 20 questions.", where: "databricks/agent/storm_agent.py · 08_storm_agent.py" },
    { id: "gw", lane: 4, label: "AI Gateway", tech: "rate limits · usage · guardrails", what: "Governs the LLM and agent endpoints: rate limits, usage tracking, inference tables." },
    { id: "fserve", lane: 4, label: "UC feature table", tech: "point-in-time lookups", what: "Segment features with a primary key and a time-series key, so training joins them point-in-time with no future leakage. Online feature serving for real-time rescoring is explained only.", where: "14_ml_quality.py" },
    { id: "mon", lane: 4, label: "Lakehouse Monitoring", tech: "drift · quality", what: "Monitor on the Jun–Nov 2026 inference log of @champion: drift, prediction distribution and model quality per week, with a generated dashboard.", where: "14_ml_quality.py" },

    { id: "app", lane: 5, label: "Storm ops app", tech: "Databricks Apps / portal", what: "The control room: map, plan, approvals. Built as the lonestar-storm-desk Databricks App, reading Gold as its own service principal with SELECT-only grants (stopped between demos).", where: "16_apps_lakebase.py · apps/storm_desk" },
    { id: "dash", lane: 5, label: "AI/BI dashboard", tech: "lvdash.json in the bundle", what: "SAIDI trend and by zone, patrol list with SHAP drivers, causes, storms, data quality.", where: "databricks/dashboards/lonestar_reliability.lvdash.json" },
    { id: "genie", lane: 5, label: "Genie space", tech: "ask your outage data", what: "Natural-language questions over the star schema and metric view, with instructions and example SQL.", where: "databricks/genie/space.json" },
    { id: "review", lane: 5, label: "Review App", tech: "human feedback", what: "Subject-matter experts rate agent answers; feedback flows into evaluation datasets." },
    { id: "lakebase", lane: 5, label: "Lakebase", tech: "managed Postgres", what: "Managed Postgres with a synced table from Gold, read over Postgres with an OAuth token; scales to zero after 5 idle minutes. Production home for crew findings and approvals.", where: "16_apps_lakebase.py" },
    { id: "share", lane: 5, label: "Delta Sharing", tech: "partners · regulator", what: "Live, read-only share of zone reliability KPIs to a regulator or mutual-aid partner, no copies. Built as a share of the Gold reliability tables.", where: "15_platform.py" },
    { id: "wo", lane: 5, label: "Work orders", tech: "EAM API", what: "Approved patrol plan becomes work orders; nothing is dispatched without a person." },
  ],
  edges: [
    { from: "s_ot", to: "i_stream" }, { from: "s_ami", to: "i_stream" }, { from: "s_biz", to: "i_cdc" }, { from: "s_wx", to: "i_al" }, { from: "s_files", to: "i_al" }, { from: "s_field", to: "i_al" },
    { from: "i_stream", to: "bronze" }, { from: "i_al", to: "bronze" }, { from: "i_cdc", to: "bronze" }, { from: "i_cdc", to: "scd2", label: "AUTO CDC" },
    { from: "bronze", to: "silver" }, { from: "silver", to: "quar", label: "expectations" }, { from: "silver", to: "dq" }, { from: "quar", to: "dq" },
    { from: "dq", to: "feat" }, { from: "silver", to: "star" }, { from: "scd2", to: "star", label: "dim_segment" }, { from: "star", to: "mv" },
    { from: "feat", to: "mlflow", label: "train" }, { from: "mlflow", to: "risk", label: "batch score" }, { from: "mlflow", to: "serve" }, { from: "serve", to: "mon" },
    { from: "vs", to: "agent" }, { from: "risk", to: "agent" }, { from: "agent", to: "gw" }, { from: "serve", to: "gw" },
    { from: "risk", to: "app" }, { from: "mv", to: "dash" }, { from: "risk", to: "dash" }, { from: "mv", to: "genie" }, { from: "agent", to: "app" }, { from: "agent", to: "review" }, { from: "app", to: "wo", label: "approved" },
  ],
  bars: [
    { label: "Unity Catalog", text: "Catalog per environment, schema per layer (lonestar_bronze / silver / gold / ml / restricted). Column masks on name and phone, east-storm-desk row filter, PII tags, lineage from file to dashboard.", tone: "#7c3aed" },
    { label: "Lakeflow Jobs", text: "medallion job: land → Bronze → Silver pipeline → DQ gate → Gold → star → train + score → governance. Serverless, ~8 min. For-each monthly backfill and a recovery drill notebook.", tone: "#0ea5e9" },
    { label: "Asset Bundles + CI", text: "databricks.yml defines pipeline, jobs and dashboard; dev and demo targets. GitHub Actions: pytest on the notebooks → bundle validate → deploy on main.", tone: "#16a34a" },
    { label: "FinOps", text: "Cost views over system.billing per pipeline and job; scale-to-zero serving; teardown script for Vector Search between demos.", tone: "#d97706" },
  ],
  trace: {
    edges: [["s_wx", "i_al"], ["i_al", "bronze"], ["bronze", "silver"], ["silver", "quar"], ["silver", "dq"], ["dq", "feat"], ["feat", "mlflow"], ["mlflow", "risk"], ["risk", "agent"], ["vs", "agent"], ["agent", "app"], ["app", "wo"], ["risk", "dash"]],
    text: [
      "A 72h storm forecast file lands in the UC Volume.",
      "Auto Loader picks it up once into Bronze.",
      "The Silver pipeline types and conforms it.",
      "Rows that fail expectations go to quarantine with a reason.",
      "The DQ gate checks quarantine before anything reaches Gold.",
      "Point-in-time features are rebuilt for every segment.",
      "The @champion model from MLflow scores them…",
      "…into segment_risk_latest with SHAP drivers.",
      "The agent's top-risk tool reads Gold…",
      "…and grounds its briefing in SOPs from Vector Search.",
      "The duty officer reviews it in the storm app.",
      "Approved plans become EAM work orders.",
      "The AI/BI dashboard shows the same numbers.",
    ],
  },
};

const VW = 1200;
const LANE_H = 112;
const TOP = 14;
const NW = 138, NH = 64;

function layout(m: Model) {
  const pos: Record<string, { x: number; y: number }> = {};
  m.lanes.forEach((_, li) => {
    const ns = m.nodes.filter((n) => n.lane === li);
    const left = 150, right = VW - 12;
    const step = (right - left) / ns.length;
    ns.forEach((n, i) => { pos[n.id] = { x: left + step * i + (step - NW) / 2, y: TOP + li * LANE_H + (LANE_H - NH) / 2 }; });
  });
  return pos;
}

function edgePath(a: { x: number; y: number }, b: { x: number; y: number }) {
  if (Math.abs(a.y - b.y) < 2) {
    const y = a.y + NH / 2;
    const x1 = a.x < b.x ? a.x + NW : a.x, x2 = a.x < b.x ? b.x : b.x + NW;
    return { d: `M${x1},${y} L${x2},${y}`, mx: (x1 + x2) / 2, my: y - 4 };
  }
  const down = b.y > a.y;
  const x1 = a.x + NW / 2, y1 = down ? a.y + NH : a.y, x2 = b.x + NW / 2, y2 = down ? b.y : b.y + NH;
  const my = (y1 + y2) / 2;
  return { d: `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`, mx: (x1 + x2) / 2, my };
}

export default function SystemMap() {
  const [view, setView] = useState<View>("app");
  const m = view === "app" ? APP : DBX;
  const pos = useMemo(() => layout(m), [m]);
  const [hover, setHover] = useState<string | null>(null);
  const [sel, setSel] = useState<string>(view === "app" ? "agents" : "silver");
  const [step, setStep] = useState<number | null>(null);
  const vh = TOP + m.lanes.length * LANE_H + 8;

  useEffect(() => {
    if (step === null) return;
    if (step >= m.trace.edges.length) { const t = setTimeout(() => setStep(null), 2500); return () => clearTimeout(t); }
    const t = setTimeout(() => setStep((s) => (s === null ? null : s + 1)), 2200);
    return () => clearTimeout(t);
  }, [step, m]);

  const switchView = (v: View) => { setView(v); setStep(null); setHover(null); setSel(v === "app" ? "agents" : "silver"); };

  const focus = hover ?? (step === null ? sel : null);
  const traceSet = new Set(step === null ? [] : m.trace.edges.slice(0, step + 1).map(([a, b]) => `${a}>${b}`));
  const traceNodes = new Set(step === null ? [] : m.trace.edges.slice(0, step + 1).flat());
  const connected = new Set<string>();
  if (focus) m.edges.forEach((e) => { if (e.from === focus || e.to === focus) { connected.add(e.from); connected.add(e.to); } });
  const shownId = step !== null ? m.trace.edges[Math.min(step, m.trace.edges.length - 1)][1] : sel;
  const scroller = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  useEffect(() => { if (step !== null) centerInScroller(scroller.current, scroller.current?.querySelector(`[data-node="${shownId}"]`)); }, [step, shownId]);
  const node = m.nodes.find((n) => n.id === shownId) ?? m.nodes[0];
  const ins = m.edges.filter((e) => e.to === node.id).map((e) => m.nodes.find((n) => n.id === e.from)!);
  const outs = m.edges.filter((e) => e.from === node.id).map((e) => m.nodes.find((n) => n.id === e.to)!);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 @wide:grid-cols-[minmax(0,1fr)_320px]">
        <Card title="Detailed architecture" subtitle="Hover or tap a component to see what it talks to. Trace follows one request end to end."
          right={
            <div className="flex flex-wrap items-center gap-2 @wide:flex-nowrap">
              <div className="flex max-w-full flex-wrap rounded-lg bg-slate-100 p-0.5">
                {([["app", "This app (as built)"], ["databricks", "Production on Databricks"]] as const).map(([id, l]) => (
                  <button key={id} onClick={() => switchView(id)}
                    className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold transition ${view === id ? "bg-white text-slate-900 shadow" : "text-slate-500"}`}>{l}</button>
                ))}
              </div>
              <Button hint="Follows one request through the diagram, step by step." className="whitespace-nowrap" variant={step === null ? "primary" : "secondary"} onClick={() => { setStep(step === null ? 0 : null); setHover(null); }}>
                {step === null ? (view === "app" ? "▶ Trace a storm briefing" : "▶ Trace a forecast") : "■ Stop"}
              </Button>
            </div>
          }>
          <div ref={scroller} className="scroll-x">
          <svg viewBox={`0 0 ${VW} ${vh}`} className="block h-auto w-full min-w-[54rem] select-none @wide:min-w-0" onPointerLeave={() => setHover(null)}>
            <defs>
              <marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#94a3b8" /></marker>
              <marker id="ahOn" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#0284c7" /></marker>
            </defs>
            {m.lanes.map((l, i) => (
              <g key={l.title}>
                <rect x={2} y={TOP + i * LANE_H + 3} width={VW - 4} height={LANE_H - 6} rx={12} fill={l.tone} />
                <foreignObject x={10} y={TOP + i * LANE_H + 8} width={132} height={LANE_H - 16}>
                  <div className="flex h-full items-center text-[11px] font-bold uppercase leading-tight tracking-wide text-slate-500">{l.title}</div>
                </foreignObject>
              </g>
            ))}
            {m.edges.map((e, i) => {
              const a = pos[e.from], b = pos[e.to];
              if (!a || !b) return null;
              const { d, mx, my } = edgePath(a, b);
              const onTrace = traceSet.has(`${e.from}>${e.to}`);
              const lit = onTrace || (focus !== null && (e.from === focus || e.to === focus));
              const dim = (focus !== null || step !== null) && !lit;
              return (
                <g key={i} opacity={dim ? 0.15 : 1}>
                  <path d={d} fill="none" stroke={lit ? "#0284c7" : "#94a3b8"} strokeWidth={lit ? 2.4 : 1.3} markerEnd={`url(#${lit ? "ahOn" : "ah"})`}
                    className={lit ? "lsg-flow" : undefined} strokeDasharray={lit ? "7 5" : undefined} />
                  {e.label && (lit || focus === null) && (
                    <text x={mx} y={my} fontSize={10} textAnchor="middle" fill={lit ? "#0369a1" : "#64748b"} fontWeight={600} paintOrder="stroke" stroke="#fff" strokeWidth={3}>{e.label}</text>
                  )}
                </g>
              );
            })}
            {m.nodes.map((n) => {
              const q = pos[n.id];
              const isSel = sel === n.id;
              const lit = traceNodes.has(n.id) || (focus !== null && connected.has(n.id)) || isSel;
              const dim = (focus !== null && !connected.has(n.id) && focus !== n.id) || (step !== null && !traceNodes.has(n.id));
              return (
                <g key={n.id} transform={`translate(${q.x},${q.y})`} opacity={dim ? 0.35 : 1} className="cursor-pointer" data-node={n.id}
                  onPointerEnter={(e) => e.pointerType !== "touch" && step === null && setHover(n.id)} onClick={() => { setStep(null); setSel(n.id); revealIfStacked(detail.current); }}>
                  <rect width={NW} height={NH} rx={10} fill="#fff" stroke={isSel ? "#0284c7" : lit ? "#38bdf8" : (n.tone ?? "#cbd5e1")} strokeWidth={isSel ? 2.6 : lit ? 2 : 1.2} />
                  {n.tone && <rect width={5} height={NH} rx={2} fill={n.tone} />}
                  <foreignObject x={8} y={5} width={NW - 14} height={NH - 10}>
                    <div className="flex h-full flex-col justify-center leading-tight">
                      <div className="text-[12px] font-semibold text-slate-900">{n.label}</div>
                      <div className="mt-0.5 text-[10px] text-slate-500">{n.tech}</div>
                    </div>
                  </foreignObject>
                </g>
              );
            })}
          </svg>
          </div>
          <div className="mt-2 grid gap-1.5">
            {m.bars.map((b) => (
              <div key={b.label} className="flex items-start gap-3 rounded-lg bg-slate-50 px-3 @max-xl:flex-col @max-xl:gap-0.5 py-1.5 text-[11px] text-slate-700" style={{ boxShadow: `inset 3px 0 0 ${b.tone}` }}>
                <div className="w-36 shrink-0 font-bold" style={{ color: b.tone }}>{b.label}</div>
                <div className="flex-1">{b.text}</div>
              </div>
            ))}
          </div>
        </Card>
        <div ref={detail} className="min-w-0 scroll-mt-24 space-y-3">
          {step !== null && (
            <div className="rounded-xl border-2 border-sky-400 bg-sky-50 p-3 text-sm">
              <div className="text-[11px] font-bold uppercase text-sky-700">Trace · step {Math.min(step + 1, m.trace.text.length)}/{m.trace.text.length}</div>
              <div className="mt-1 text-sky-950">{m.trace.text[Math.min(step, m.trace.text.length - 1)]}</div>
            </div>
          )}
          <Card title={node.label} subtitle={`${m.lanes[node.lane].title} · ${node.tech}`}>
            <p className="text-sm text-slate-700">{node.what}</p>
            {node.where && <div className="mt-2 rounded bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-600">{node.where}</div>}
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div>
                <div className="mb-1 font-semibold text-slate-500">Receives from</div>
                {ins.length ? ins.map((n) => <button key={n.id} onClick={() => setSel(n.id)} className="block text-left text-sky-700 hover:underline">← {n.label}</button>) : <span className="text-slate-500">—</span>}
              </div>
              <div>
                <div className="mb-1 font-semibold text-slate-500">Sends to</div>
                {outs.length ? outs.map((n) => <button key={n.id} onClick={() => setSel(n.id)} className="block text-left text-sky-700 hover:underline">→ {n.label}</button>) : <span className="text-slate-500">—</span>}
              </div>
            </div>
            {node.href && <Link href={node.href} className="mt-3 inline-block text-sm font-semibold text-sky-700 hover:underline">Open this in the demo →</Link>}
          </Card>
          <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-600">
            {view === "app"
              ? <><b>Read it top-down:</b> screens never talk to the database. They call relative /api paths, FastAPI calls the domain modules, and only the domain layer touches DuckDB, model files, checkpoints or Claude.</>
              : <><b>Same medallion, governed:</b> every box is a Delta table, pipeline, job or endpoint in the bundle under databricks/. Consumers read Gold only; Unity Catalog governs all of it.</>}
          </div>
        </div>
      </div>
      <LearnNote title="How to walk this diagram in an interview">
        <ul className="space-y-1">
          <li>• Start with the request path (press Trace), then zoom into one box they care about. Hover shows its neighbours, which answers &quot;what does it depend on&quot;.</li>
          <li>• <b>App view:</b> 3 tiers plus a GenAI layer. Call out the server-side /api rewrite (no keys in the browser), the single DuckDB write lock, and the side-effect-free interrupt() gate.</li>
          <li>• <b>Databricks view:</b> Auto Loader / Streaming / CDC → Bronze → declarative Silver with expectations and SCD2 → DQ gate → Gold features, star schema and metric view → MLflow @champion → serving, Vector Search and the Mosaic AI agent → app, AI/BI and Genie. Governance and CI are the bars underneath.</li>
          <li>• Mapping line: DuckDB → Delta + UC, pickle → UC registry, SqliteSaver → Postgres checkpointer, BM25 + LSA → Vector Search hybrid, LangSmith → MLflow tracing.</li>
        </ul>
      </LearnNote>
    </div>
  );
}
