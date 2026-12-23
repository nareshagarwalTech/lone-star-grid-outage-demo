// Learning-mode Q&A: Databricks fundamentals, in the three levels interviewers usually use.
// Every answer points at where the Lone Star Grid demo shows it (notebook, job or screen), plus one trap.
// Rendered on /interview-prep through QA_BANK (learning.ts); never shown in Demo mode.

import type { QASection } from "./learning";

const DBX = "/walkthrough?tab=databricks";
const LAKE = "/architecture?tab=lakehouse";

export const DATABRICKS_QA: QASection[] = [
  {
    title: "Databricks fundamentals: beginner",
    items: [
      { q: "What is Databricks?", a: [
        "A managed data and AI platform on Azure, AWS and Google Cloud, built on Apache Spark and Delta Lake, with Unity Catalog governing everything: data engineering, SQL/BI, ML and GenAI on one copy of the data.",
        "In the demo: 7+ jobs, a declarative pipeline, MLflow models, Vector Search agents, a dashboard, Genie and an App, all deployed from one Asset Bundle.",
      ], href: DBX, link: "Databricks concepts" },
      { q: "What is Apache Spark, and how does Databricks relate to it?", a: [
        "An open-source distributed engine: a driver splits work into tasks that run in parallel, in memory, across workers. Databricks runs Spark for you and adds Photon, Delta, Unity Catalog and serverless compute.",
        "Notebook 27 runs the same query as Spark SQL and as a DataFrame and shows they produce the same plan.",
      ], href: DBX, link: "Spark engine scene" },
      { q: "What are Databricks notebooks good for, and not good for?", a: [
        "Interactive, multi-language, collaborative documents with Markdown, visualisations and Git folders for version control. Good for exploration and narrated runs.",
        "Production logic still runs as jobs deployed from Git through bundles and CI; the demo's 28 notebooks are tasks in bundle jobs, not hand-run.",
      ] },
      { q: "What are magic commands?", a: [
        "A first-line prefix that changes one cell: %sql, %python, %scala, %r for languages, %md for text, %fs for files, %sh for the driver shell, %pip for libraries, %run to include another notebook.",
        "Notebook 27 mixes %md, %sql, %fs and %python cells. Trap: %sh runs only on the driver, and %pip should come first because it restarts Python.",
      ] },
      { q: "What is a cluster? Driver vs worker?", a: [
        "A set of VMs running Spark. The driver holds the SparkSession, builds plans and schedules tasks; workers run executors, and each core runs one task on one partition.",
        "Notebook 27 runs a 96-partition shuffle and, on the classic cluster, reports executors and parallelism. Trap: collect() pulls everything to the driver, a classic out-of-memory cause.",
      ], href: DBX, link: "Spark engine scene" },
      { q: "Interactive vs job clusters?", a: [
        "Interactive (all-purpose) clusters stay up for people exploring and cost more per DBU; set auto-termination. Job clusters are created for one run and terminated after it, at the cheaper Jobs Compute rate.",
        "Demo: lonestar-dev-interactive is single-node with a 15-minute auto-stop; spark_engine_classic runs on its own job cluster. Everything else runs serverless. Never schedule production on someone's interactive cluster.",
      ] },
      { q: "What is Delta Lake?", a: [
        "An open table format: Parquet files plus a transaction log (_delta_log) that adds ACID transactions, schema enforcement, time travel, MERGE and file statistics on cheap cloud storage.",
        "Every Bronze, Silver and Gold table in the demo is Delta.",
      ], href: LAKE, link: "Databricks end-to-end" },
      { q: "What do ACID transactions mean in Delta?", a: [
        "Atomic: a write commits fully or not at all. Consistent: constraints and schema hold. Isolated: readers see a snapshot, writers use optimistic concurrency. Durable: the commit is in the log.",
        "Notebook 12 inserts two rows where one breaks a CHECK constraint: the whole insert is rejected and the row count doesn't move.",
      ] },
      { q: "What is a Databricks Job?", a: [
        "A scheduled or triggered workflow of tasks (notebooks, Python, SQL, pipelines, dbt) with retries, timeouts, parameters, alerts and run history.",
        "The medallion job runs ingest → silver pipeline → DQ check → if/else gate → gold → train → score, serverless, in about 8 minutes.",
      ] },
      { q: "How does auto-scaling work?", a: [
        "The cluster adds workers when tasks queue and removes idle ones, between a min and max. Optimized autoscaling on job clusters scales down quickly.",
        "spark_engine_classic autoscales 1–3 workers and notebook 27 lists the resize events. Trap: autoscaling doesn't fix skew; one huge partition still runs on one core (AQE's skew join does).",
      ] },
      { q: "What is a lakehouse?", a: [
        "Data-lake storage (cheap, open, any data type) with warehouse reliability (ACID, schema, governance) and compute next to it, so BI, ML and GenAI share one governed copy.",
        "The demo's medallion: Bronze raw, Silver clean with quarantine, Gold star schema, features and scores, all in Unity Catalog.",
      ], href: LAKE, link: "Databricks end-to-end" },
    ],
  },
  {
    title: "Databricks fundamentals: intermediate",
    items: [
      { q: "How is a lakehouse different from a traditional warehouse like Teradata?", a: [
        "A warehouse stores structured data in its own format, fed by separate ETL; ML usually copies data out. A lakehouse keeps open Delta files that BI, ML and streaming all read in place.",
        "Warehouses still win on simplicity for pure BI. The demo's UniForm table and Delta Sharing show other engines reading the same files without a copy.",
      ] },
      { q: "What is Spark SQL?", a: [
        "The SQL front end to Spark: SQL over Delta, Parquet, Volumes or federated databases, compiled by the same optimizer as the DataFrame API.",
        "Notebook 27: the SQL and DataFrame versions of the zone query return identical rows. Pick the one that is easier to read and test.",
      ] },
      { q: "What does the Catalyst optimizer do?", a: [
        "It turns a query into four plans: parsed (unresolved), analyzed (names resolved in the catalog), optimized (predicate pushdown, column pruning, constant folding, join reordering) and physical (join and aggregate strategies).",
        "Notebook 27 prints all four with EXPLAIN EXTENDED. Trap: a Python UDF is a black box Catalyst can't push filters through.",
      ], href: DBX, link: "Spark engine scene" },
      { q: "How does Delta time travel work?", a: [
        "Each commit is a table version in the transaction log, so you can query VERSION AS OF or TIMESTAMP AS OF, and RESTORE a table to an earlier version.",
        "Notebook 11: a bad load multiplies durations by 60, SAIDI jumps, RESTORE brings it back, all on a shallow clone. Trap: VACUUM removes old files, so history only reaches back as far as the retention period.",
      ] },
      { q: "What is the transaction log?", a: [
        "The _delta_log folder: ordered JSON commits (add/remove file actions, metadata, per-file statistics) with periodic Parquet checkpoints. It is the source of truth for which files make up the table.",
        "Notebook 12 shows the commits through DESCRIBE HISTORY. Readers use the log to see a consistent snapshot, and writers use it for optimistic concurrency control.",
      ] },
      { q: "Schema enforcement vs schema evolution?", a: [
        "Enforcement rejects writes whose columns or types don't match the table. Evolution adds or widens columns on purpose: mergeSchema on a write, ALTER TABLE ADD COLUMNS, or Auto Loader's addNewColumns mode.",
        "Notebook 12: an extra column and a wrong type are both rejected, then mergeSchema adds crew_id deliberately. Auto Loader's _rescued_data keeps surprises instead of failing.",
      ] },
      { q: "What is Structured Streaming?", a: [
        "Spark's incremental engine: a stream is an unbounded table processed in micro-batches (or continuously), with checkpoints for exactly-once. Sources include Kafka, Event Hubs, Kinesis and files through Auto Loader.",
        "In the demo, Auto Loader runs as a stream with availableNow (notebook 01), and notebook 28 windows breaker events. availableNow processes all new data and then stops, so it runs like a batch job.",
      ], href: DBX, link: "Ingest scene" },
      { q: "How do you get exactly-once processing?", a: [
        "A replayable source plus a checkpoint (offsets and state) plus an idempotent, transactional sink. Delta commits are atomic, and the checkpoint records which batch committed.",
        "Notebook 28: rerunning with the same checkpoint adds nothing, while a fresh checkpoint re-reads every file. Trap: foreachBatch writes need a MERGE or txnVersion to stay idempotent.",
      ] },
      { q: "How is access controlled (RBAC)?", a: [
        "Unity Catalog grants to groups synced from Entra ID or IAM Identity Center via SCIM, at catalog, schema, table, view, volume, function and model level, plus column masks and row filters for finer control.",
        "Demo: grants to groups, masks on name and phone, and a row filter for the east desk. Because they're on the table, SQL, dashboards, Genie and agents all enforce the same rules.",
      ] },
      { q: "What are private endpoints, and why do they matter?", a: [
        "Private network paths: Private Link to the control plane for users and to compute (front and back end), and private endpoints on storage and Key Vault, so nothing goes over the public internet. Serverless reaches them through a network connectivity configuration.",
        "Explained in the Azure translation note, since the demo's trial workspace uses default networking. Decide it at workspace creation; it is hard to retrofit.",
      ] },
      { q: "When should you cache?", a: [
        "When the same DataFrame is reused several times in one job, like an iterative algorithm or a join reused across reports. cache() or persist() keeps it in executor memory; unpersist() afterwards.",
        "Notebook 27 on the classic cluster times a cold and a cached pass. On serverless, cache() is refused because the platform manages caching. The disk cache is separate and automatic.",
      ] },
      { q: "Managed vs external (unmanaged) tables?", a: [
        "Managed: Unity Catalog owns metadata and files in managed storage. DROP deletes the data (UNDROP within 7 days), and predictive optimization applies. External: UC owns only metadata; the files live at your path and survive a DROP.",
        "Notebook 12 shows Type MANAGED, and with an external location it drops an external copy and lists the files still there. Use external only when another system must own the files.",
      ] },
      { q: "How do you orchestrate multi-step workflows?", a: [
        "Lakeflow Jobs: a DAG of tasks with depends_on, condition (if/else) tasks, for-each tasks, task values, retries, timeouts, alerts, and schedule, file-arrival or table-update triggers. Defined as code in an Asset Bundle.",
        "Demo: an if/else DQ gate, a for-each backfill over months, and a file-arrival trigger; GitHub Actions validates and deploys.",
      ] },
    ],
  },
  {
    title: "Databricks fundamentals: advanced",
    items: [
      { q: "What is Tungsten, and how does Photon relate?", a: [
        "Tungsten is Spark's CPU and memory layer: compact binary rows off-heap, and whole-stage code generation that fuses operators into one Java function (WholeStageCodegen in plans).",
        "Photon is Databricks' vectorized C++ engine that replaces those operators. Notebook 27 shows Photon on serverless and WholeStageCodegen on the job cluster with Photon off.",
      ] },
      { q: "How do data skipping and file statistics work?", a: [
        "Delta stores min, max and null counts per file (first 32 columns by default) in the log. A filter skips every file whose range can't match, before reading anything.",
        "Notebook 12 checks a zone-and-quarter filter against every file's range: almost nothing is skipped in 200 random files, and most files are skipped after Z-order.",
      ] },
      { q: "What does Adaptive Query Execution do?", a: [
        "It re-optimizes at each shuffle from real runtime statistics: coalesces small shuffle partitions, switches sort-merge to broadcast joins when a side is small, and splits skewed partitions.",
        "Notebook 27 shows AdaptiveSparkPlan isFinalPlan=false before the run and the final plan after it on classic compute. It is on by default.",
      ] },
      { q: "Z-ordering vs liquid clustering?", a: [
        "Z-order (OPTIMIZE ZORDER BY) co-locates related values in files so filters on those columns skip more, but it rewrites data and its columns are fixed per run.",
        "Liquid clustering (CLUSTER BY, or CLUSTER BY AUTO) replaces partitioning and Z-order: incremental, keys can change. The demo uses liquid on Gold and shows Z-order in notebook 12.",
      ] },
      { q: "What is a watermark in Structured Streaming?", a: [
        "A threshold on event time: max event time seen minus the allowed lateness. Windows older than it are final and their state is dropped, and events older than it are ignored.",
        "Notebook 28 uses a 30-minute watermark: an event 15 minutes late is counted, one an hour late is dropped. Trap: this is not the migration's high watermark, which is the last key copied from the source.",
      ], href: DBX, link: "Ingest scene" },
      { q: "What does Auto Loader give you over spark.read?", a: [
        "Incremental discovery of new files (directory listing or file notifications) with a checkpoint so each file is loaded exactly once, schema inference and evolution, and _rescued_data for unexpected values.",
        "Notebook 01 loads 13 feeds this way with _source_file and _ingest_ts on every row; rerunning loads nothing twice.",
      ] },
      { q: "What is MLflow used for?", a: [
        "Tracking runs (params, metrics, artifacts), packaging models with their environment, registering and serving them, and now tracing and evaluating GenAI apps.",
        "Notebook 04 logs LightGBM + isotonic runs with PR-AUC, ROC-AUC and Brier; the agents use MLflow tracing and mlflow.genai evaluation.",
      ] },
      { q: "How does the model registry handle versions and promotion?", a: [
        "In Unity Catalog the registry is catalog.schema.model with numbered versions, grants and lineage. Aliases like @champion replace the old Staging/Production stages.",
        "Demo: lonestar_ml.outage_risk_72h@champion. The notebook moves the alias on each run, and rollback moves it back. In production, a comparison on a held-out storm and a sign-off would come first.",
      ] },
      { q: "What does Unity Catalog govern?", a: [
        "Tables, views, volumes, functions, models and connections across workspaces: a three-level namespace, grants, masks and row filters, tags, automatic lineage, audit and system tables, plus Delta Sharing.",
        "Demo: lonestar_bronze/silver/gold/ml schemas, masks, a row filter, PII tags, lineage, and system-table cost and audit views.",
      ], href: DBX, link: "Govern scene" },
      { q: "How do spot instances cut cost safely?", a: [
        "Use spot for workers on fault-tolerant batch jobs, keep the driver on-demand (first_on_demand: 1), and use SPOT_WITH_FALLBACK so a reclaimed node is replaced on-demand. Spark re-runs the lost tasks.",
        "spark_engine_classic does exactly this and notebook 27 lists which nodes were spot. Never put a streaming job's driver, or a latency-critical job, on spot.",
      ] },
      { q: "What is a checkpoint, and what happens if you lose it?", a: [
        "The stream's memory: source offsets, committed batches, state store and watermark, at checkpointLocation. On restart the query resumes exactly where it stopped.",
        "Lose it and the query starts over: re-reading everything (duplicates) or skipping data, depending on the starting offsets. Notebook 28 shows the duplicates a fresh checkpoint causes. One checkpoint per query, never shared.",
      ] },
    ],
  },
];
