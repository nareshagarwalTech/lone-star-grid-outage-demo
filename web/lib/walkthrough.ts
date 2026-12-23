// Scene script for the animated end-to-end walkthrough (/walkthrough).
// Every fact here is grounded in the repo: BUILD_SPEC.md, api/domain/*, and the databricks/ bundle.
// `say` lines are interview talk tracks and only render in Learning mode.

export type SceneId =
  | "grid" | "feeds" | "silver" | "features" | "train" | "explain" | "storm"
  | "plan" | "briefing" | "steward" | "loop" | "monitor" | "databricks"
  | "dbx-engine" | "dbx-ingest" | "dbx-pipeline" | "dbx-ml" | "dbx-genai" | "dbx-consume" | "dbx-govern" | "dbx-operate" | "scale";

export interface Scene {
  id: SceneId;
  chapter: string;
  title: string;
  /** Plain-English caption (default view). */
  plain: string;
  /** Technical caption (Technical view in ⚙ Settings). */
  tech: string;
  /** Learning-mode talk track. */
  say: string;
  /** Duration at 1× speed, in seconds. */
  dur: number;
  href?: string;
}

export const CHAPTERS = ["The problem", "Data", "Model", "Operations", "AI agents", "Run & improve", "Production", "Databricks deep dive"] as const;

export const SCENES: Scene[] = [
  {
    id: "grid", chapter: "The problem", title: "Which power lines fail in the next 72 hours?", dur: 9, href: "/",
    plain: "Lone Star Grid serves its customers through 8 substations, 40 feeders and 1,200 line segments. Before a storm, crews can only check a few of them. The question is which ones.",
    tech: "Topology: 8 substations → 40 feeders → 1,200 segments (30–280 customers each). Target: P(sustained outage on segment within 72h). Capacity: 12 crews × 8 segments = 96 patrols a day.",
    say: "Frame it as a ranking problem under a capacity limit: 1,200 candidates, 96 patrol slots. Everything after this is about getting the top 96 right and explaining why.",
  },
  {
    id: "feeds", chapter: "Data", title: "13 utility feeds land raw in Bronze", dur: 9, href: "/data-feeds",
    plain: "Signals come from many systems: outage logs, breaker trips, smart meters, line sensors, weather, LiDAR flights, pole inspections, tree trimming and crew patrols. Each one is stored exactly as it arrived.",
    tech: "13 append-only Bronze tables (bronze_scada_events, bronze_ami_daily, bronze_oms_outages, bronze_lidar_survey, bronze_pole_inspections, …) with ingested_at and source_system. No cleaning, no dedup, no drops at this layer.",
    say: "Bronze is the receipt: replayable, append-only, nothing thrown away. That is what makes an audit or a reprocess possible after a bug in Silver.",
  },
  {
    id: "silver", chapter: "Data", title: "Silver cleans it, and quarantines what's wrong", dur: 9, href: "/data-hub",
    plain: "Duplicates, unknown lines, negative durations and future dates are pulled aside with a reason. Nothing is silently thrown away, so a data steward can fix the source.",
    tech: "Dedupe on natural keys; rule-coded quarantine into silver_quarantine(source_table, raw_key, reason_code): DUPLICATE_NATURAL_KEY, UNKNOWN_SEGMENT, NEGATIVE_DURATION, FUTURE_TIMESTAMP, OUT_OF_RANGE_METRIC. Late arrivals flagged is_late. Pass/quarantine counts per rule.",
    say: "Every seeded defect is caught and counted. On Databricks the same rules are expectations in a Lakeflow Declarative Pipeline, and the 97 planted defects land in quarantine exactly.",
  },
  {
    id: "features", chapter: "Data", title: "Gold: 26 features, point-in-time", dur: 9, href: "/training",
    plain: "For any day, the model only sees what was known before that day. No peeking at the future. History, assets, trees and the weather forecast become 26 inputs per line segment.",
    tech: "gold_segment_features: features for date t use only events strictly < t. 26 features in one registry (features.py): reliability 6, asset & telemetry 10 (incl. line sensors, pole strength), vegetation 5 (incl. LiDAR clearance), forecast weather 5.",
    say: "Point-in-time correctness is the most common silent bug in outage models. One feature registry serves training and scoring, so there is no train/serve skew.",
  },
  {
    id: "train", chapter: "Model", title: "Train, backtest on whole storms, calibrate", dur: 10, href: "/model-lab",
    plain: "A tree model learns from two years of history. It is tested on storms it never saw, compared with a simpler model, and its scores are adjusted so that 30% really means 30%.",
    tech: "LightGBM champion (scale_pos_weight) vs LogisticRegression challenger on the same split. Chronological 80/20 + 3-fold Leave-One-Storm-Out backtest. Post-hoc IsotonicRegression on validation scores. Headline metric PR-AUC, plus Precision@96 and Brier.",
    say: "Why isotonic and not CalibratedClassifierCV: calibration is fit post hoc, and TreeSHAP runs on the raw booster. Wrapping the booster would break the explainer.",
  },
  {
    id: "explain", chapter: "Model", title: "Every score comes with reasons", dur: 9, href: "/",
    plain: "Each line gets a risk score and the top reasons behind it, in words a crew lead understands: 'trees 2.4 years overdue', 'gusts of 59 mph forecast'.",
    tech: "shap.TreeExplainer on the LightGBM booster → exact per-feature log-odds contributions; top 3 rendered through each feature's shap_template. Bands: Low < 0.12 ≤ Medium < 0.25 ≤ High < 0.45 ≤ Critical.",
    say: "TreeSHAP is exact for trees and takes milliseconds. The bars add up to the score, so the explanation is faithful, not a surrogate.",
  },
  {
    id: "storm", chapter: "Operations", title: "A storm forecast arrives", dur: 10, href: "/storm",
    plain: "When a storm is forecast, every line is re-scored using the forecast only, never what actually happened. Risk lights up across the network in minutes.",
    tech: "POST /api/scoring/storm injects ONLY forecast_* columns (tests/test_leakage.py enforces it). Storm Alpha is tuned so ~350–450 segments cross ≥ 0.25 naturally. Deltas vs normal day returned per segment.",
    say: "The leakage guard is a test, not a promise. Observed weather never reaches the scoring frame, which is exactly what would happen live 72 hours out.",
  },
  {
    id: "plan", chapter: "Operations", title: "12 crews × 8 = 96 patrols, critical loads first", dur: 10, href: "/storm",
    plain: "Lines are ranked by risk times customers affected. Hospitals, 911 centres and water pumps count extra, so a hospital line can jump the queue even at lower risk.",
    tech: "Rank by calibrated_prob × customers × criticality weight (hospital 10, life support 10, 911 8, water 5, shelter 3). Critical loads join at 10% instead of 25%, 1 crew reserved. Cap = min(flagged, crews × segments_per_crew); residual customers at risk reported.",
    say: "Calibration is what makes prob × customers a real expected-impact number. The criticality weight is a business layer on top, not a model change: Storm Charlie's 11% hospital line ranks #36.",
  },
  {
    id: "briefing", chapter: "AI agents", title: "Storm-briefing agent drafts, a human approves", dur: 13, href: "/agents",
    plain: "An AI assistant reads the plan and the utility's procedures, drafts a briefing with citations, checks itself, then stops and waits for a person to approve it.",
    tech: "LangGraph StateGraph + SqliteSaver: guardrail_in (Haiku triage + rules) → load_storm_context → retrieve_sops (BM25 + LSA, RRF k=60) → draft_briefing (Claude Sonnet, structured output, [SOP-xxx] cites) → validate_and_guardrail_out (1 retry) → evaluate_draft → human_approval_gate (interrupt()) → issue_briefing → audit_log.",
    say: "The interrupt() node has no side effects because LangGraph re-runs it on resume; the write happens in issue_briefing. Evals score citation groundedness, entity faithfulness and policy compliance before a human ever sees it.",
  },
  {
    id: "steward", chapter: "AI agents", title: "Data-steward agent proposes fixes, never applies them alone", dur: 9, href: "/agents",
    plain: "A second assistant finds data problems, proposes what to quarantine and why, and fixes its own mistakes. Nothing is changed until a person says yes.",
    tech: "steward_graph: guardrail_in → scan_anomalies → retrieve_sops → propose_quarantine (QuarantineProposal) ⇄ validate_proposal (Pydantic + business rules, max 2 retries) → evaluate_draft → human_approval_gate → execute_approved_quarantine (only on approve) → audit_log.",
    say: "The validator loop is the reliability trick: schema and business-rule failures go back to the model with feedback, bounded at two retries.",
  },
  {
    id: "loop", chapter: "Run & improve", title: "Crew findings rescore the map instantly", dur: 9, href: "/patrol",
    plain: "When a crew reports what they found, even 'no issue', it is stored, updates the line's data and re-scores it on the spot. The plan adjusts.",
    tech: "POST /api/patrol/findings → append gold_patrol_labels; VEGETATION_ENCROACHMENT raises canopy/trim overdue, DAMAGED_EQUIPMENT raises condition_score, NO_ISSUE_FOUND resets days_since_clean_patrol = 0 → live LightGBM rescore with before/after SHAP.",
    say: "Negative findings are first-class labels. Most utilities throw 'no issue found' away, and it is exactly the signal that fixes false positives.",
  },
  {
    id: "monitor", chapter: "Run & improve", title: "Watch for drift, fail safely, promote carefully", dur: 10, href: "/drift",
    plain: "The system watches whether today looks different from what it learned, keeps working if a data feed breaks, and compares a new model with the current one before a person switches.",
    tech: "PSI/KS per feature vs training baseline; score PSI > 0.2 with no storm or outage to explain it → look into retraining. Kill weather feed → segment_risk_no_weather fallback, DEGRADED banner. Corrupt GIS → 40 segments UNSCORED, excluded from the plan. Champion/challenger comparison + audit log.",
    say: "Degrade loudly, never silently. And a person decides which model is used, with the comparison in front of them.",
  },
  {
    id: "databricks", chapter: "Production", title: "The same design on Databricks", dur: 13, href: "/architecture?tab=lakehouse",
    plain: "At utility scale the same steps run on a lakehouse: files and streams land, get cleaned, become features and scores, and feed dashboards, a question-answering space and the AI agent.",
    tech: "Asset Bundle, one serverless Lakeflow Job (~8 min): Auto Loader → Bronze Delta → Lakeflow Declarative Silver (expectations, quarantine, SCD2 via AUTO CDC) → Gold features + star schema + mv_reliability metric view → MLflow @champion in UC → Model Serving, Vector Search, Mosaic AI agent → AI/BI dashboard + Genie. Unity Catalog masks, row filters, lineage; GitHub Actions validates and deploys.",
    say: "DuckDB plays the lakehouse on a laptop. On Databricks it's the same medallion, but governed by Unity Catalog and shipped as code with Asset Bundles and CI.",
  },
  {
    id: "dbx-engine", chapter: "Databricks deep dive", title: "How Spark runs a query, and on what compute", dur: 13, href: "/walkthrough?tab=databricks",
    plain: "A question becomes a plan, the plan is improved before and during the run, and a driver hands the work to a team of workers that grows when there is more to do.",
    tech: "Spark SQL or DataFrame → Catalyst: parsed → analyzed → optimized (predicate pushdown, column pruning) → physical plan → AQE re-plans at each shuffle from real sizes → Photon (serverless) or Tungsten whole-stage codegen (classic, Photon off). Driver schedules tasks on workers. Compute: serverless for every job; spark_engine_classic on a job cluster (autoscale 1–3, workers spot with fallback, driver on-demand); lonestar-dev-interactive single-node, auto-stop 15 min. cache() only on classic.",
    say: "Catalyst plans from estimates, AQE fixes the plan with real sizes, Photon executes it. Production runs on job clusters or serverless; spot only on workers.",
  },
  {
    id: "dbx-ingest", chapter: "Databricks deep dive", title: "Land and ingest: Volumes, Auto Loader, streaming", dur: 11, href: "/walkthrough?tab=databricks",
    plain: "Files land in governed storage and are loaded exactly once; live sensor events stream in; business systems send only what changed.",
    tech: "UC Volume raw_landing → Auto Loader (cloudFiles, availableNow, _rescued_data, checkpoints) → Bronze Delta, exactly once. Structured Streaming over breaker events: 15-min windows, 30-min watermark (an event 15 min late counts, one an hour late is dropped), checkpoint replay adds nothing. SQL streaming table over the Volume, file-arrival trigger. Explained only: Kafka / Event Hubs sources, Lakeflow Connect CDC and Lakehouse Federation.",
    say: "Three ingestion patterns, one rule: append-only Bronze with lineage columns. Auto Loader for files, Structured Streaming for events, CDC for databases.",
  },
  {
    id: "dbx-pipeline", chapter: "Databricks deep dive", title: "Declarative Silver, SCD2 and the Gold star", dur: 12, href: "/walkthrough?tab=databricks",
    plain: "A declared pipeline cleans the data with quality rules, keeps the history of every asset change, and builds a star model with one shared definition of SAIDI.",
    tech: "Delta: ACID commits in the transaction log; schema enforcement rejects a bad append, mergeSchema evolves on purpose; managed tables (external on an external location). Lakeflow Declarative Pipeline (serverless, Photon): expect_all_or_drop + quarantine, AUTO CDC → assets_history SCD2, MERGE SCD1, materialized view mv_daily_outages_by_zone. Gold: 26 PIT features (liquid clustered), star schema with IDENTITY keys and PK/FK RELY, mv_reliability metric view.",
    say: "Expectations give data-quality metrics for free; AUTO CDC gives SCD2 without hand-written MERGE logic; the metric view stops 'which SAIDI?' arguments.",
  },
  {
    id: "dbx-ml", chapter: "Databricks deep dive", title: "MLflow, feature tables, registry and serving", dur: 12, href: "/walkthrough?tab=databricks",
    plain: "The model is trained and tracked, stored with a 'champion' label, served on demand, and watched for drift.",
    tech: "UC feature table (PK + time-series key, point-in-time lookups) → MLflow tracking → UC registry outage_risk_72h@champion → batch inference and Model Serving (scale to zero, inference tables) → Lakehouse Monitoring on the inference log (drift, quality per week).",
    say: "Consumers load @champion, never a version number, so promotion and rollback are one alias move, gated on beating the champion on a held-out storm.",
  },
  {
    id: "dbx-genai", chapter: "Databricks deep dive", title: "Mosaic AI: Vector Search, agent, evals, gateway", dur: 12, href: "/walkthrough?tab=databricks",
    plain: "Procedures are indexed for search, an assistant uses tools to read real risk data, every answer is traced and scored, and a gateway limits and logs usage.",
    tech: "sop_chunks (CDF) → Vector Search Delta Sync (gte-large-en) → ResponsesAgent on Foundation Model APIs with 3 Python tools → MLflow tracing → mlflow.genai.evaluate (judges + code scorers) → Review App; AI Gateway rate limits + usage; AI Functions from SQL: ai_classify on cause text (98.8% agree with the rules), ai_query storm summaries, ai_forecast.",
    say: "Same guardrail principle as the app: refuse dispatch, switching or customer contact before any LLM call; everything is ADVISORY until a human approves.",
  },
  {
    id: "dbx-consume", chapter: "Databricks deep dive", title: "Consume: SQL, AI/BI, Genie, Apps, Lakebase", dur: 11, href: "/walkthrough?tab=databricks",
    plain: "Managers get dashboards, anyone can ask questions in plain English, and the storm desk gets an app, all reading the same Gold tables.",
    tech: "Serverless SQL warehouse → AI/BI dashboard (lvdash in the bundle), Genie space on the star + metric view, saved SQL queries, the storm desk Databricks App (own service principal), a Lakebase synced table over Postgres (scale to zero), UniForm so Iceberg engines read Gold.",
    say: "Consumers read Gold only. Genie answers from the metric view, so its SAIDI equals the dashboard's.",
  },
  {
    id: "dbx-govern", chapter: "Databricks deep dive", title: "Govern with Unity Catalog", dur: 12, href: "/walkthrough?tab=databricks",
    plain: "One place controls who sees what: private customer fields are hidden, each desk sees only its zones, and every table can be traced back to its source.",
    tech: "catalog.schema.table; grants to groups; column masks (name, phone) and a row filter (east desk) on synthetic accounts; tags + PII classification; automatic lineage; system-table views for cost, audit and lineage; a secret scope; a Delta Sharing share of Gold. Explained only: Clean Rooms and Marketplace.",
    say: "Masks and filters live on the table, so SQL, notebooks, dashboards, Genie and agents all enforce the same rule.",
  },
  {
    id: "dbx-operate", chapter: "Databricks deep dive", title: "Operate and ship: Jobs, bundles, CI, recovery, cost", dur: 12, href: "/walkthrough?tab=databricks",
    plain: "Everything runs as one scheduled job with a quality gate, ships from Git through automated checks, can be rolled back in seconds, and its cost is tracked.",
    tech: "Lakeflow Jobs: if/else DQ gate, for-each backfill, parameters, file-arrival trigger. Asset Bundles (dev/demo targets) + GitHub Actions (pytest → validate → deploy). Time travel, RESTORE, shallow CLONE drill. OPTIMIZE + Z-order with data skipping measured (files read vs skipped), liquid and auto clustering, deletion vectors, VACUUM, predictive optimization. Git folder, cluster policy, serverless, cost views, teardown.",
    say: "Infrastructure as code plus serverless means nothing idles: the job spins up, runs in about 8 minutes and disappears.",
  },
  {
    id: "scale", chapter: "Databricks deep dive", title: "From demo to production", dur: 10, href: "/architecture",
    plain: "Every local piece swaps for a managed one without changing the logic. The system recommends; people decide.",
    tech: "DuckDB → Delta + Unity Catalog · batch → Structured Streaming · pickled model → UC registry @champion · SqliteSaver → Postgres checkpointer · FastAPI → Model Serving / Apps · env vars → secret scopes / Key Vault · built-in trace recorder → MLflow tracing.",
    say: "Close on the principle: same logic, managed services, human in the loop. Then offer to open any screen live.",
  },
];

export const TOTAL_SECONDS = SCENES.reduce((a, s) => a + s.dur, 0);
