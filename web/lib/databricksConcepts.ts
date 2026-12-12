// Databricks concept atlas for the Lone Star Grid demo.
// Single source of truth for the "Databricks concepts" tab, the Databricks scenes of the animated
// walkthrough and the coverage counts. `where` points at the real code in databricks/ (PR 21 bundle).
// Status:
//   built     – built and run green on the Databricks workspace
//   ondemand  – built, but kept off between demos to save credit (paused trigger, torn-down endpoint)
//   planned   – being added to the workspace by the Databricks build
//   explained – covered by explanation only (no sensible place to run it in a demo workspace)

export type ConceptStatus = "built" | "ondemand" | "planned" | "explained";

export interface Concept {
  id: string;
  name: string;
  cat: CategoryId;
  status: ConceptStatus;
  /** What it is, in one sentence. */
  what: string;
  /** How Lone Star Grid uses it. */
  use: string;
  /** Notebook, file or workspace location. */
  where?: string;
  /** Learning-mode interview line. */
  say?: string;
}

export type CategoryId = "delta" | "ingest" | "transform" | "orchestrate" | "model" | "govern" | "ml" | "genai" | "bi" | "apps" | "devops";

export const CATEGORIES: { id: CategoryId; title: string; tone: string }[] = [
  { id: "delta", title: "Delta Lake & storage", tone: "#d97706" },
  { id: "ingest", title: "Ingestion", tone: "#0284c7" },
  { id: "transform", title: "Pipelines & transformation", tone: "#475569" },
  { id: "orchestrate", title: "Orchestration (Lakeflow Jobs)", tone: "#0891b2" },
  { id: "model", title: "Data modeling & semantics", tone: "#ca8a04" },
  { id: "govern", title: "Unity Catalog governance", tone: "#7c3aed" },
  { id: "ml", title: "ML & MLOps", tone: "#059669" },
  { id: "genai", title: "Mosaic AI (GenAI)", tone: "#c026d3" },
  { id: "bi", title: "Analytics & BI", tone: "#2563eb" },
  { id: "apps", title: "Apps & operational data", tone: "#db2777" },
  { id: "devops", title: "DevOps, compute & cost", tone: "#16a34a" },
];

export const STATUS_META: Record<ConceptStatus, { label: string; pill: string; dot: string }> = {
  built: { label: "Built & run", pill: "bg-emerald-50 text-emerald-800 ring-emerald-200", dot: "#10b981" },
  ondemand: { label: "Built · on demand", pill: "bg-sky-50 text-sky-800 ring-sky-200", dot: "#0ea5e9" },
  planned: { label: "Being added", pill: "bg-amber-50 text-amber-800 ring-amber-200", dot: "#f59e0b" },
  explained: { label: "Explained", pill: "bg-slate-100 text-slate-600 ring-slate-300", dot: "#94a3b8" },
};

const NB = "databricks/notebooks/";

export const CONCEPTS: Concept[] = [
  // ---------------- Delta Lake & storage ----------------
  { id: "delta", cat: "delta", name: "Delta Lake tables", status: "built",
    what: "Open-format tables with ACID transactions, schema enforcement and a transaction log on cloud storage.",
    use: "Every Bronze, Silver, Gold and ML table in the lonestar_* schemas is a Delta table.", where: "all notebooks",
    say: "Delta gives warehouse reliability on lake storage: ACID writes, schema enforcement and time travel on cheap Parquet files." },
  { id: "medallion", cat: "delta", name: "Medallion architecture", status: "built",
    what: "Bronze (raw), Silver (clean, conformed) and Gold (business-ready) layers.",
    use: "lonestar_bronze → lonestar_silver → lonestar_gold, exactly the app's DuckDB layers at scale.", where: `${NB}00–03` },
  { id: "volumes", cat: "delta", name: "Unity Catalog Volumes", status: "built",
    what: "Governed storage for non-tabular files (CSV, JSON, images, models).",
    use: "13 synthetic feeds land as monthly files in /Volumes/workspace/lonestar_bronze/raw_landing.", where: `${NB}00_land_raw.py` },
  { id: "liquid", cat: "delta", name: "Liquid clustering", status: "built",
    what: "Replaces partitioning and Z-order: CLUSTER BY keys that can change without rewriting the table.",
    use: "Gold features clustered by segment and date; facts by (date_key, zone_key) so zone/date queries skip files.", where: `${NB}03_gold.py · 09_gold_star.py` },
  { id: "timetravel", cat: "delta", name: "Time travel & RESTORE", status: "built",
    what: "Query or restore any earlier table version (VERSION AS OF / TIMESTAMP AS OF).",
    use: "Recovery drill: a bad load multiplies durations by 60, SAIDI jumps, RESTORE brings the totals back.", where: `${NB}11_recovery_demo.py` },
  { id: "clone", cat: "delta", name: "Shallow / deep CLONE", status: "built",
    what: "Copy a table's metadata (shallow) or data (deep) in seconds for dev, test or backup.",
    use: "The recovery drill runs on a shallow clone of fact_outage in lonestar_dev, so dashboards are never touched.", where: `${NB}11_recovery_demo.py` },
  { id: "cdf", cat: "delta", name: "Change Data Feed", status: "built",
    what: "Row-level change log (insert/update/delete) readable by downstream jobs.",
    use: "sop_chunks has CDF on, so the Vector Search Delta Sync index updates incrementally.", where: `${NB}06_sop_index.py` },
  { id: "constraints", cat: "delta", name: "Constraints & identity columns", status: "built",
    what: "NOT NULL, CHECK, informational PRIMARY/FOREIGN KEY (RELY) and GENERATED IDENTITY keys.",
    use: "Star schema surrogate keys are IDENTITY columns; PK/FK with RELY so Catalog Explorer draws the ER diagram and the optimizer can use them.", where: `${NB}09_gold_star.py` },
  { id: "optimize", cat: "delta", name: "OPTIMIZE, Z-order & VACUUM", status: "built",
    what: "Compact small files, remove old unreferenced files, and collect statistics.",
    use: "Small files compacted with OPTIMIZE + Z-order (file count before/after, files skipped by a filter); VACUUM dry run shows what no version needs.", where: `${NB}12_delta_internals.py` },
  { id: "predictive", cat: "delta", name: "Predictive optimization", status: "built",
    what: "Databricks runs OPTIMIZE/VACUUM/ANALYZE automatically for UC managed tables.",
    use: "Turned on so Databricks runs OPTIMIZE/VACUUM/ANALYZE itself; CLUSTER BY AUTO lets it pick clustering keys too.", where: `${NB}12_delta_internals.py` },
  { id: "dv", cat: "delta", name: "Deletion vectors", status: "built",
    what: "Mark deleted rows without rewriting files, making DELETE/UPDATE/MERGE much faster.",
    use: "A DELETE marks rows instead of rewriting files; REORG purges them later.", where: `${NB}12_delta_internals.py` },
  { id: "uniform", cat: "delta", name: "UniForm (Iceberg reads)", status: "built",
    what: "Write Delta once, readable as Apache Iceberg by other engines.",
    use: "A Gold table with UniForm on, so Iceberg engines (Snowflake, Athena, Trino) read the same files without a copy.", where: `${NB}12_delta_internals.py` },

  // ---------------- Ingestion ----------------
  { id: "autoloader", cat: "ingest", name: "Auto Loader", status: "built",
    what: "Incrementally loads new files from cloud storage exactly once (cloudFiles).",
    use: "availableNow loads each landing file once, with schema inference, _rescued_data, _source_file and _ingest_ts.", where: `${NB}01_bronze_autoloader.py`,
    say: "Auto Loader remembers what it read via checkpoints, handles schema evolution, and rescues unexpected columns instead of failing." },
  { id: "streaming", cat: "ingest", name: "Structured Streaming", status: "explained",
    what: "Spark's incremental engine for continuous or micro-batch processing with exactly-once checkpoints.",
    use: "Real-time Structured Streaming of SCADA events is explained only; the built incremental path is Auto Loader plus a SQL streaming table." },
  { id: "sttables", cat: "ingest", name: "Streaming tables", status: "built",
    what: "Declarative tables that process only new rows from a stream source.",
    use: "oms_outages_stream reads the landing Volume with read_files and processes only new files on each refresh.", where: "databricks/sql/streaming_table_and_mv.sql" },
  { id: "filetrigger", cat: "ingest", name: "File-arrival trigger", status: "ondemand",
    what: "Starts a job when new files land in a Volume or storage path.",
    use: "Incremental ingest job fires when a new outage file lands (paused between demos to save credit).", where: "databricks.yml · incremental job" },
  { id: "connect", cat: "ingest", name: "Lakeflow Connect", status: "explained",
    what: "Managed connectors that ingest from SaaS apps and databases (SAP, Salesforce, SQL Server) with CDC.",
    use: "Production path for OMS, EAM and CIS change data; simulated here by the asset change feed file." },
  { id: "federation", cat: "ingest", name: "Lakehouse Federation", status: "explained",
    what: "Query external databases (Postgres, SQL Server, Snowflake) in place through Unity Catalog.",
    use: "Production would read a reference table live from the utility's SQL Server or Postgres; no external database exists in the demo workspace." },

  // ---------------- Pipelines & transformation ----------------
  { id: "sdp", cat: "transform", name: "Lakeflow Declarative Pipelines", status: "built",
    what: "Declare tables and their logic; Databricks runs them in dependency order, incrementally (formerly DLT).",
    use: "The Silver pipeline: typed, deduped, conformed tables on serverless with Photon.", where: `${NB}02_silver_pipeline.py`,
    say: "You declare 'silver = clean(bronze)' and the engine handles order, retries, incrementality and data-quality metrics." },
  { id: "expect", cat: "transform", name: "Expectations & quarantine", status: "built",
    what: "Data-quality rules in the pipeline that warn, drop or fail, with pass rates in the UI.",
    use: "expect_all_or_drop plus a quarantine table with reason codes: exactly the 97 planted defects are caught.", where: `${NB}02_silver_pipeline.py` },
  { id: "autocdc", cat: "transform", name: "AUTO CDC → SCD Type 2", status: "built",
    what: "Apply a change feed into a table keeping history (valid_from / valid_to) or latest only (SCD1).",
    use: "assets_history tracks every asset change, so features use the asset as it was on day t.", where: `${NB}02_silver_pipeline.py` },
  { id: "merge", cat: "transform", name: "MERGE INTO (SCD Type 1)", status: "built",
    what: "Upsert: update matching rows, insert new ones, optionally delete.",
    use: "dim_feeder is SCD1 via MERGE; the SOP index upserts chunks.", where: `${NB}09_gold_star.py` },
  { id: "mv", cat: "transform", name: "Materialized views", status: "built",
    what: "Precomputed query results that refresh incrementally when sources change.",
    use: "mv_daily_outages_by_zone: daily outages by zone, refreshed incrementally instead of rebuilt.", where: "databricks/sql/streaming_table_and_mv.sql" },
  { id: "photon", cat: "transform", name: "Photon engine", status: "built",
    what: "Vectorized C++ query engine for faster SQL and DataFrame workloads.",
    use: "Enabled on the Silver pipeline; on by default in serverless SQL.", where: "databricks.yml" },
  { id: "pandasudf", cat: "transform", name: "Pandas UDFs / applyInPandas", status: "explained",
    what: "Run pandas or Python code per group in parallel across the cluster.",
    use: "Per-zone TreeSHAP explanations could run in parallel with applyInPandas; the demo data is small enough for one driver." },

  // ---------------- Orchestration ----------------
  { id: "jobs", cat: "orchestrate", name: "Lakeflow Jobs (multi-task)", status: "built",
    what: "DAGs of notebook, pipeline, SQL and Python tasks with dependencies, retries and run history.",
    use: "One medallion job: land → Bronze → Silver pipeline → DQ gate → Gold → star → train + score → governance, ~8 min serverless.", where: "databricks.yml" },
  { id: "ifelse", cat: "orchestrate", name: "If/else condition task", status: "built",
    what: "Branch a job on a task value or parameter.",
    use: "DQ gate: Gold is built only when the quarantine matches expectations; otherwise the hold branch runs.", where: `${NB}03a_dq_check.py · 03b_dq_hold.py` },
  { id: "foreach", cat: "orchestrate", name: "For-each task", status: "built",
    what: "Run the same task once per input, in parallel.",
    use: "Backfill any list of months in parallel; rerunning a month gives the same numbers (idempotent).", where: `${NB}10_backfill_month.py` },
  { id: "params", cat: "orchestrate", name: "Job parameters & task values", status: "built",
    what: "Pass parameters into jobs and values between tasks.",
    use: "catalog and months are job parameters; the DQ check passes its verdict to the condition task.", where: "databricks.yml" },
  { id: "tabletrigger", cat: "orchestrate", name: "Table-update trigger & schedules", status: "explained",
    what: "Start a job when an upstream table changes, or on a cron schedule.",
    use: "Rescore when segment_features updates, or a nightly schedule; the built trigger is the file-arrival one." },

  // ---------------- Data modeling ----------------
  { id: "star", cat: "model", name: "Star schema (Kimball)", status: "built",
    what: "Fact tables at a clear grain surrounded by conformed dimensions.",
    use: "6 dims (date, zone, feeder, segment, cause, storm) and 3 facts (outage, segment-day, zone-month).", where: `${NB}09_gold_star.py`,
    say: "Three fact grains: a transaction fact, a daily snapshot and a dense periodic snapshot, plus an unknown-member storm row." },
  { id: "scd2dim", cat: "model", name: "SCD Type 2 dimension", status: "built",
    what: "Keep a new dimension row per change with validity dates.",
    use: "dim_segment comes from the AUTO CDC history, so outages join to the segment version of their date.", where: `${NB}09_gold_star.py` },
  { id: "metricview", cat: "model", name: "Unity Catalog metric views", status: "built",
    what: "Define measures and dimensions once in UC so every tool computes them the same way.",
    use: "mv_reliability defines SAIFI, SAIDI and CAIDI; Genie and dashboards read it.", where: `${NB}09_gold_star.py` },
  { id: "pitfeatures", cat: "model", name: "Point-in-time feature tables", status: "built",
    what: "Features as of each day using only earlier data, to avoid leakage.",
    use: "26 features per segment-day, liquid clustered, shared by training and scoring.", where: `${NB}03_gold.py` },

  // ---------------- Governance ----------------
  { id: "uc", cat: "govern", name: "Unity Catalog (catalog.schema.table)", status: "built",
    what: "One governance layer for tables, volumes, models, functions and AI assets.",
    use: "workspace.lonestar_{bronze,silver,gold,ml,restricted}; models and indexes live in UC too.", where: "databricks.yml · var.catalog" },
  { id: "masks", cat: "govern", name: "Column masks", status: "built",
    what: "SQL functions that redact a column unless the reader is in an allowed group.",
    use: "Customer name and phone masked unless you're in lonestar_pii_readers (synthetic accounts only).", where: `${NB}05_governance.py` },
  { id: "rowfilter", cat: "govern", name: "Row filters", status: "built",
    what: "Restrict which rows a user sees, enforced everywhere the table is read.",
    use: "The east storm desk sees only its three zones unless in lonestar_all_zones.", where: `${NB}05_governance.py` },
  { id: "tags", cat: "govern", name: "Tags & classification", status: "built",
    what: "Key-value tags on catalogs, tables and columns for search, policy and cost.",
    use: "Domain, data class and PII tags; star tables tagged model=star.", where: `${NB}05_governance.py · 09_gold_star.py` },
  { id: "lineage", cat: "govern", name: "Lineage", status: "built",
    what: "Automatic table- and column-level lineage captured from every query.",
    use: "Catalog Explorer traces any Gold table back to the landing files; no code needed." },
  { id: "grants", cat: "govern", name: "Grants & groups (least privilege)", status: "built",
    what: "GRANT SELECT / MODIFY / USE on securables to groups, with ownership.",
    use: "The storm desk app's service principal gets only USE CATALOG, USE SCHEMA and SELECT on Gold.", where: `${NB}16_apps_lakebase.py` },
  { id: "systables", cat: "govern", name: "System tables", status: "built",
    what: "Account-wide operational data: billing, audit, lineage, jobs, queries.",
    use: "Gold views over system tables: cost by product, recent audit events and table lineage.", where: `${NB}05_governance.py · 15_platform.py` },
  { id: "audit", cat: "govern", name: "Audit logs (system.access.audit)", status: "built",
    what: "Who accessed or changed what, when.",
    use: "v_audit_recent in Gold lists who did what from system.access.audit.", where: `${NB}15_platform.py` },
  { id: "sharing", cat: "govern", name: "Delta Sharing", status: "built",
    what: "Share live tables with other organisations without copying, over an open protocol.",
    use: "A share of the Gold reliability tables, ready to hand to a regulator or mutual-aid partner.", where: `${NB}15_platform.py` },
  { id: "marketplace", cat: "govern", name: "Databricks Marketplace", status: "explained",
    what: "Find and install shared datasets, models and notebooks from providers.",
    use: "Weather or vegetation datasets from a provider would land as shared tables; the demo generates synthetic weather." },
  { id: "cleanroom", cat: "govern", name: "Clean Rooms", status: "explained",
    what: "Joint analysis with a partner where neither side sees the other's raw data.",
    use: "With a telecom partner: correlate pole-attachment data with outages without exchanging customer data." },
  { id: "secrets", cat: "govern", name: "Secrets", status: "built",
    what: "Store credentials outside code; secret scopes in the workspace, repo secrets in CI.",
    use: "A workspace secret scope (the value is redacted when a notebook prints it); CI uses repo secrets.", where: `${NB}15_platform.py · .github/workflows/databricks-bundle.yml` },

  // ---------------- ML & MLOps ----------------
  { id: "mlflow", cat: "ml", name: "MLflow tracking", status: "built",
    what: "Log parameters, metrics, artifacts and models for every run.",
    use: "LightGBM + isotonic runs with PR-AUC, ROC-AUC and Brier logged.", where: `${NB}04_train_model.py` },
  { id: "registry", cat: "ml", name: "UC model registry & aliases", status: "built",
    what: "Versioned models in Unity Catalog with aliases like @champion.",
    use: "lonestar_ml.outage_risk_72h@champion; promotion = move the alias after it beats the champion.", where: `${NB}04_train_model.py`,
    say: "Aliases decouple consumers from versions: jobs and endpoints load @champion, so promotion and rollback are one metadata change." },
  { id: "fe", cat: "ml", name: "Feature Engineering in UC", status: "built",
    what: "Feature tables with primary keys; FeatureLookup joins them at training and serving time.",
    use: "Segment features as a UC feature table with a primary key and a time-series key, so training uses point-in-time lookups (no future leakage).", where: `${NB}14_ml_quality.py` },
  { id: "online", cat: "ml", name: "Online feature serving", status: "explained",
    what: "Low-latency key lookups of features for real-time models.",
    use: "Real-time feature lookups for rescoring after a crew finding are explained only; batch scoring covers the demo." },
  { id: "serving", cat: "ml", name: "Model Serving", status: "built",
    what: "Managed REST endpoints for models, scaling to zero when idle.",
    use: "Risk endpoint on Small CPU; a check asserts real-time scores equal batch scores.", where: `${NB}07_serve_risk_model.py` },
  { id: "inftables", cat: "ml", name: "Inference tables", status: "built",
    what: "Every request and response to an endpoint logged to a Delta table.",
    use: "AI Gateway inference table on the risk endpoint feeds monitoring and audits.", where: `${NB}07_serve_risk_model.py` },
  { id: "monitoring", cat: "ml", name: "Lakehouse Monitoring (data & model quality)", status: "built",
    what: "Profile and drift metrics on tables and inference logs, with a generated dashboard.",
    use: "A monitor on the Jun–Nov 2026 inference log of @champion: drift, prediction distribution and model quality per week, with a generated dashboard.", where: `${NB}14_ml_quality.py` },
  { id: "batchinf", cat: "ml", name: "Batch inference", status: "built",
    what: "Score whole tables in a job with the registered model.",
    use: "Latest-day risk for every segment with top-3 TreeSHAP drivers into segment_risk_latest.", where: `${NB}04_train_model.py` },
  { id: "tuning", cat: "ml", name: "Hyperparameter tuning", status: "explained",
    what: "Distributed search over model settings (Optuna on Spark), every trial logged in MLflow.",
    use: "Tune LightGBM leaves and learning rate with Optuna against PR-AUC on held-out storms; the demo keeps fixed settings." },
  { id: "automl", cat: "ml", name: "AutoML", status: "explained",
    what: "Generates baseline models and editable notebooks from a table.",
    use: "A quick challenger baseline; the hand-built LightGBM stays champion because of calibration and SHAP needs." },

  // ---------------- Mosaic AI ----------------
  { id: "vs", cat: "genai", name: "Vector Search", status: "ondemand",
    what: "Managed vector index synced from a Delta table, with managed embeddings and hybrid search.",
    use: "Delta Sync index over 18 SOP chunks with databricks-gte-large-en; torn down after demos (it bills hourly).", where: `${NB}06_sop_index.py` },
  { id: "fmapi", cat: "genai", name: "Foundation Model APIs", status: "built",
    what: "Pay-per-token access to hosted open and external LLMs.",
    use: "The agent runs on databricks-meta-llama-3-3-70b-instruct.", where: "databricks/agent/storm_agent.py" },
  { id: "agentfw", cat: "genai", name: "Agent Framework (ResponsesAgent)", status: "built",
    what: "Author, log, register and deploy tool-calling agents as MLflow models.",
    use: "Storm-briefing agent with 3 tools (SOP search, top-risk segments, segment detail), deployed with agents.deploy.", where: "databricks/agent/storm_agent.py · 08_storm_agent.py" },
  { id: "tracing", cat: "genai", name: "MLflow tracing", status: "built",
    what: "Span-level traces of every LLM, tool and retrieval call.",
    use: "Each briefing is traced; evaluation scorers read the traces.", where: `${NB}08_storm_agent.py` },
  { id: "evals", cat: "genai", name: "Agent evaluation (mlflow.genai)", status: "built",
    what: "LLM judges and code scorers over an evaluation set.",
    use: "20 questions: safety, refusals, tool errors, invented segments, SOP citations, relevance.", where: `${NB}08_storm_agent.py` },
  { id: "review", cat: "genai", name: "Review App", status: "built",
    what: "Experts chat with the agent and label answers; feedback lands in evaluation data.",
    use: "Deployed with the agent so a duty officer can rate briefings." },
  { id: "gateway", cat: "genai", name: "AI Gateway", status: "built",
    what: "Governance for model endpoints: rate limits, usage tracking, guardrails, inference tables.",
    use: "Per-user rate limit and usage tracking on the LLM endpoint.", where: `${NB}07–08` },
  { id: "aifunc", cat: "genai", name: "AI Functions (ai_query, ai_classify…)", status: "built",
    what: "Call LLMs or served models from SQL over whole tables.",
    use: "ai_classify sorts raw outage cause text (98.8% agree with the rule mapping), ai_query writes storm impact summaries, ai_forecast projects daily outages.", where: `${NB}13_ai_functions.py · sql/streaming_table_and_mv.sql` },
  { id: "ucfunc", cat: "genai", name: "UC functions as agent tools", status: "explained",
    what: "Governed SQL/Python functions that agents can call as tools.",
    use: "top_risk_segments() as a UC function would let the agent, Genie and SQL users share one governed tool; the agent uses Python tools today." },

  // ---------------- Analytics & BI ----------------
  { id: "warehouse", cat: "bi", name: "Databricks SQL (serverless warehouse)", status: "built",
    what: "SQL compute for BI and ad-hoc queries, starting in seconds.",
    use: "Serverless Starter Warehouse runs the dashboard, Genie and the agent's SQL tools." },
  { id: "aibi", cat: "bi", name: "AI/BI dashboards", status: "built",
    what: "Dashboards defined as code and deployed with the bundle.",
    use: "SAIDI trend and by zone, patrol list with SHAP drivers, causes, storms, data quality.", where: "databricks/dashboards/lonestar_reliability.lvdash.json" },
  { id: "genie", cat: "bi", name: "Genie spaces", status: "built",
    what: "Natural-language questions over curated tables, with instructions and example SQL.",
    use: "'Ask your outage data': answers SAIDI questions from the metric view and the star.", where: "databricks/genie/space.json" },
  { id: "alerts", cat: "bi", name: "SQL alerts", status: "explained",
    what: "Scheduled SQL that notifies when a condition is met.",
    use: "A saved SQL query in the SQL editor is built and can be scheduled or alerted on; no alert runs, to keep the demo quiet.", where: `${NB}15_platform.py` },
  { id: "sqleditor", cat: "bi", name: "SQL editor & saved queries", status: "built",
    what: "Write, save and share SQL in the workspace; saved queries can be scheduled or alerted on.",
    use: "A saved query over Gold that anyone can open from the SQL editor.", where: `${NB}15_platform.py` },
  { id: "powerbi", cat: "bi", name: "Power BI / partner tools", status: "explained",
    what: "External BI connects to a SQL warehouse (DirectQuery or import).",
    use: "Leadership dashboards in the utility's existing Power BI, on the same Gold tables and metric view." },

  // ---------------- Apps ----------------
  { id: "apps", cat: "apps", name: "Databricks Apps", status: "ondemand",
    what: "Host data and AI apps (Streamlit, Dash, Node) inside the workspace with UC auth.",
    use: "lonestar-storm-desk reads Gold as its own service principal behind workspace SSO; stopped between demos to save credit.", where: `${NB}16_apps_lakebase.py · apps/storm_desk` },
  { id: "lakebase", cat: "apps", name: "Lakebase (managed Postgres)", status: "built",
    what: "Operational Postgres database integrated with Unity Catalog and synced from Delta.",
    use: "A Lakebase project with a synced table from Gold, read over Postgres with an OAuth token; scales to zero after 5 idle minutes.", where: `${NB}16_apps_lakebase.py` },

  // ---------------- DevOps & compute ----------------
  { id: "dab", cat: "devops", name: "Databricks Asset Bundles", status: "built",
    what: "Jobs, pipelines, dashboards and endpoints defined as code (databricks.yml) and deployed per target.",
    use: "dev and demo targets; dev prefixes names and pauses triggers.", where: "databricks.yml",
    say: "Everything is code: the same bundle deploys to dev, staging and prod with different catalogs and identities." },
  { id: "cicd", cat: "devops", name: "CI/CD with GitHub Actions", status: "built",
    what: "Test, validate and deploy bundles from Git.",
    use: "pytest on the notebooks → bundle validate → deploy on main (41 checks).", where: ".github/workflows/databricks-bundle.yml" },
  { id: "gitfolders", cat: "devops", name: "Git folders (Repos)", status: "built",
    what: "Git-backed folders in the workspace for branching and pull requests.",
    use: "The repo is cloned into the workspace as a Git folder; bundles still deploy the merged result.", where: `${NB}15_platform.py` },
  { id: "serverless", cat: "devops", name: "Serverless compute", status: "built",
    what: "Compute that starts in seconds and is managed by Databricks; pay per use.",
    use: "Jobs, the pipeline, SQL and serving all run serverless: nothing left running.", where: "databricks.yml" },
  { id: "classic", cat: "devops", name: "Classic clusters & cluster policies", status: "built",
    what: "Customer-managed clusters with policies that cap size, runtime and cost.",
    use: "A cluster policy caps classic clusters (size, auto-stop, tags); the demo itself stays serverless.", where: `${NB}15_platform.py` },
  { id: "finops", cat: "devops", name: "Cost views & tags", status: "built",
    what: "Track spend from system.billing and attribute it with tags.",
    use: "Cost by product and per pipeline run in Gold views; teardown script for Vector Search and the app.", where: `${NB}05_governance.py · scripts/teardown_ai.sh` },
  { id: "budgets", cat: "devops", name: "Budgets & budget alerts", status: "explained",
    what: "Account-level spend limits that email when a workspace or tag crosses a threshold.",
    use: "Production would set a monthly budget per environment tag; the demo watches cost through the Gold cost views." },
  { id: "cli", cat: "devops", name: "Databricks CLI & SDK", status: "built",
    what: "Command-line and Python SDK for automation.",
    use: "bundle deploy/run from the Mac with a CLI profile; Genie space created via the SDK.", where: "databricks/genie/create_space.py" },
];

export const conceptById = Object.fromEntries(CONCEPTS.map((c) => [c.id, c])) as Record<string, Concept>;

export function coverage() {
  const by = { built: 0, ondemand: 0, planned: 0, explained: 0 } as Record<ConceptStatus, number>;
  CONCEPTS.forEach((c) => { by[c.status] += 1; });
  return { total: CONCEPTS.length, ...by };
}
