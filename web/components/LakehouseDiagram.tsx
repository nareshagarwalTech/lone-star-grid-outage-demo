"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { centerInScroller, revealIfStacked } from "@/lib/layout";
import { Button, Card, LearnNote, LearnOnly } from "@/components/ui";

/**
 * Production-scale, end-to-end Databricks lakehouse path for the outage model:
 * sources → ingestion → Bronze → Silver → features + MLflow scoring → Gold → consumers,
 * with orchestration and Unity Catalog governance across the whole chain.
 * The "demo" field on every node shows the laptop-scale equivalent in this app (DuckDB stands in for the lakehouse).
 */

type Kind = "node" | "mover";
interface Item {
  id: string; col: number; kind: Kind; label: string; sub?: string;
  plain: string; db: string; demo: string; tables?: string[]; href?: string;
}

const COLS = [
  { title: "1 · Sources", tone: "bg-muted", hint: "Where data is born" },
  { title: "2 · Ingest", tone: "bg-info-soft", hint: "How it gets in" },
  { title: "3 · Bronze", tone: "bg-warning-soft", hint: "Raw, as received" },
  { title: "4 · Silver", tone: "bg-muted", hint: "Clean & conformed" },
  { title: "5 · Features & ML", tone: "bg-primary-soft", hint: "Model reads silver" },
  { title: "6 · Gold", tone: "bg-warning-soft", hint: "Shaped for a use" },
  { title: "7 · Consumers", tone: "bg-success-soft", hint: "Read only gold" },
];

const ITEMS: Item[] = [
  // 1 · Sources
  { id: "src-files", col: 0, kind: "node", label: "Files & batch", sub: "LiDAR · pole inspections · GIS · weather files",
    plain: "Big files that arrive now and then: annual LiDAR flights, inspection exports, GIS network snapshots and weather vendor drops.",
    db: "Vendors drop files into cloud storage (ADLS / S3). Auto Loader picks up new files automatically and remembers what it already read.",
    demo: "Seeded generators write LiDAR, pole, GIS and weather tables.", href: "/data-feeds" },
  { id: "src-stream", col: 0, kind: "node", label: "Streaming telemetry", sub: "SCADA · line sensors · AMI pings",
    plain: "Readings that never stop: breaker trips, fault currents, sensor alarms and smart-meter 'last gasp' pings.",
    db: "Published to Kafka or Azure Event Hubs, read by Spark Structured Streaming in seconds.",
    demo: "Seeded SCADA, line-sensor and AMI tables, loaded in batch.", href: "/data-feeds" },
  { id: "src-biz", col: 0, kind: "node", label: "Business systems", sub: "SAP work orders · OMS · CIS customers",
    plain: "The systems people use every day: work orders and assets, the outage log, the customer list (incl. critical sites).",
    db: "Change Data Capture (CDC) copies only the rows that changed, via Lakeflow Connect, Fivetran or Debezium.",
    demo: "Seeded OMS outages, asset registry, patrol history and critical-site list.", href: "/data-feeds" },

  // 2 · Ingest
  { id: "in-autoloader", col: 1, kind: "mover", label: "Auto Loader", sub: "files → bronze",
    plain: "Watches a folder. When a new file lands, it loads it once, even if it's late or the schema grows a column.",
    db: "cloudFiles source with schema inference/evolution; its checkpoint remembers every file, so each one is loaded exactly once even after a restart. Runs as a streaming table on a schedule or continuously.",
    demo: "hub.load_bronze() reads the seeded files on Reset Demo." },
  { id: "in-stream", col: 1, kind: "mover", label: "Structured Streaming", sub: "Kafka / Event Hubs → bronze",
    plain: "Reads the never-ending feed in small micro-batches, so a SCADA trip is in the lakehouse within seconds.",
    db: "readStream from Kafka/Event Hubs → streaming table; checkpoint guarantees exactly-once into Delta. Windowed counts use a watermark (e.g. 30 min): late events inside it still count, older ones are dropped so state stays bounded.",
    demo: "Not streamed in the app; on Databricks, notebook 28 streams breaker events with a 30-minute watermark." },
  { id: "in-cdc", col: 1, kind: "mover", label: "CDC", sub: "inserts · updates · deletes",
    plain: "Instead of copying the whole SAP table every night, only the changed rows come over.",
    db: "Lakeflow Connect (SAP, Salesforce, SQL Server…) or Fivetran/Debezium change feeds; APPLY CHANGES INTO keeps history (SCD1/SCD2).",
    demo: "Full reload of seeded OMS/asset tables." },

  // 3 · Bronze
  { id: "bronze", col: 2, kind: "node", label: "Bronze tables", sub: "one table per source · append-only",
    plain: "The receipt. Everything stored exactly as received, with arrival time and source file. You can always replay from here.",
    db: "Managed Delta tables in Unity Catalog (e.g. prod.bronze.scada_raw). Append-only, _ingest_ts and _source_file columns, long retention. Every write is an ACID commit in the transaction log; schema enforcement rejects mismatched appends, new columns are added on purpose (schema evolution). External tables only where another system must own the files.",
    demo: "DuckDB bronze schema: 13 raw tables.",
    tables: ["bronze.scada_raw", "bronze.ami_raw", "bronze.weather_raw", "bronze.lidar_raw", "bronze.sap_workorders_cdc", "bronze.oms_outages_cdc"], href: "/data-hub" },

  // 4 · Silver
  { id: "silver", col: 3, kind: "node", label: "Silver tables", sub: "deduped · typed · IDs matched",
    plain: "Cleaned and joined. Duplicates removed, units and time zones fixed, meter → transformer → feeder segment matched.",
    db: "Lakeflow Declarative Pipelines (formerly Delta Live Tables). Late data handled with MERGE / APPLY CHANGES. Weather joined per segment-hour.",
    demo: "DuckDB silver schema (silver_events, silver_weather_daily, silver_lidar…).",
    tables: ["silver.segment_hourly", "silver.outages", "silver.assets", "silver.vegetation"], href: "/data-hub" },
  { id: "quarantine", col: 3, kind: "node", label: "Quarantine", sub: "bad rows + reason code",
    plain: "Bad records are set aside with a reason, never silently dropped, so data stewards can fix the source.",
    db: "Expectations (e.g. voltage BETWEEN x AND y, segment_id IS NOT NULL) with warn / drop / fail; failed rows routed to a quarantine table; metrics in the event log.",
    demo: "silver_quarantine with rule codes; every seeded defect is caught.",
    tables: ["silver.quarantine"], href: "/data-hub" },

  // 5 · Features & ML
  { id: "features", col: 4, kind: "node", label: "Feature tables", sub: "point-in-time, segment × day",
    plain: "Turns clean history into model inputs: wind gusts, tree clearance, asset age, recent faults, only using data known before the day.",
    db: "Databricks Feature Engineering in Unity Catalog; point-in-time lookups so training and scoring use identical definitions.",
    demo: "gold_segment_features / gold_training_set (26 features).", href: "/training" },
  { id: "mlflow", col: 4, kind: "node", label: "Train + MLflow", sub: "LightGBM · isotonic · SHAP",
    plain: "Trains the model, records every run, and keeps a champion. The notebook moves the @champion alias on each run. In production, a comparison and a sign-off would come first.",
    db: "Job cluster trains; MLflow tracks params/metrics; model registered in Unity Catalog with a @champion alias and approval.",
    demo: "model.train(): LightGBM + IsotonicRegression, Leave-One-Storm-Out backtest.", href: "/model-lab" },
  { id: "score", col: 4, kind: "node", label: "Batch scoring", sub: "forecast → risk",
    plain: "When a storm forecast arrives, every segment gets a calibrated outage probability and its top reasons.",
    db: "Load the @champion model as a Spark UDF (or Model Serving for on-demand) and write results to gold.",
    demo: "FastAPI /api/scoring/* with TreeSHAP reasons.", href: "/storm" },

  // 6 · Gold
  { id: "gold-risk", col: 5, kind: "node", label: "gold.risk_scores", sub: "segment · probability · SHAP reasons",
    plain: "The model's answer, one row per segment per forecast, with why.",
    db: "Delta table, liquid-clustered (or Z-ordered) by date and feeder, so per-file min/max statistics let a filtered query skip most files (data skipping); certified and shared to downstream apps.",
    demo: "gold_scores.", tables: ["gold.risk_scores", "gold.features_daily"], href: "/" },
  { id: "gold-plan", col: 5, kind: "node", label: "gold.patrol_plan", sub: "risk × customers × critical sites",
    plain: "The ranked to-do list for crews, capped at crew capacity, with hospitals and other critical loads pulled forward.",
    db: "SQL/Python transform over risk_scores + CIS critical-site flags; one row per crew assignment.",
    demo: "Patrol plan on Storm Operations (critical-load priority).", href: "/storm" },
  { id: "gold-kpi", col: 5, kind: "node", label: "gold.saidi_kpis", sub: "reliability & hit rate",
    plain: "Business KPIs leadership reads: SAIDI/SAIFI, customers at risk, patrol hit rate.",
    db: "Aggregate tables or materialized views; the semantic layer (metric views) holds the agreed definitions.",
    demo: "KPI tiles on Model Lab and Storm Operations.", href: "/model-lab" },

  // 7 · Consumers
  { id: "bi", col: 6, kind: "node", label: "Power BI / BI", sub: "via Databricks SQL warehouse",
    plain: "Dashboards for managers. They don't cook data; they show what gold already prepared.",
    db: "Serverless SQL warehouse + Power BI (DirectQuery or import); metric views keep 'SAIDI' the same everywhere.",
    demo: "Not in the demo; the KPI tiles play this role." },
  { id: "app", col: 6, kind: "node", label: "Storm ops app", sub: "map · plan · approvals",
    plain: "The control-room app the duty officer uses to approve the patrol plan.",
    db: "Databricks Apps or the utility's portal reading gold via SQL; crew findings written back to bronze.",
    demo: "This Next.js app on Vercel.", href: "/storm" },
  { id: "agents", col: 6, kind: "node", label: "AI agents + RAG", sub: "briefings · data steward",
    plain: "Agents read gold scores and SOPs to draft a cited storm briefing, then wait for a human to approve.",
    db: "Mosaic AI Agent Framework, Vector Search over SOPs, Claude via AI Gateway with guardrails and tracing.",
    demo: "LangGraph + Hybrid RAG (BM25 + TF-IDF/SVD + RRF) + Claude.", href: "/agents" },

  // Compute band (below the columns): what the Spark engine runs on
  { id: "cmp-serverless", col: 7, kind: "node", label: "Serverless compute", sub: "default for every job",
    plain: "Databricks runs the machines. Each job gets compute in seconds and nothing is left running afterwards.",
    db: "Serverless jobs, pipelines, SQL and serving; Photon on; Databricks sizes and scales the workers and manages caching.",
    demo: "Every Lone Star Grid job on the workspace runs serverless.", href: "/walkthrough?tab=databricks" },
  { id: "cmp-job", col: 7, kind: "node", label: "Job cluster", sub: "one run · autoscale · spot",
    plain: "A cluster made for one run and deleted after it, so you only pay while the job works. It adds workers when there is more to do.",
    db: "new_cluster on the job: autoscale 1–3 workers, driver on-demand, workers spot with fallback, Jobs Compute price; terminated when the run ends.",
    demo: "spark_engine_classic job (notebook 27 on classic compute).", href: "/walkthrough?tab=databricks" },
  { id: "cmp-interactive", col: 7, kind: "node", label: "Interactive cluster", sub: "people exploring",
    plain: "A cluster that stays on while people explore in notebooks, and turns itself off when idle.",
    db: "All-purpose cluster with a cluster policy (size caps, tags) and auto-termination; never used for scheduled production jobs.",
    demo: "lonestar-dev-interactive: single node, auto-stops after 15 idle minutes.", href: "/walkthrough?tab=databricks" },
  { id: "cmp-engine", col: 7, kind: "node", label: "Spark engine", sub: "Catalyst · AQE · Photon/Tungsten",
    plain: "Turns a query into the cheapest plan before it runs, fixes the plan while it runs, then executes it fast across the workers.",
    db: "Spark SQL / DataFrame → Catalyst (parsed, analyzed, optimized, physical) → AQE re-plans at shuffles → Photon (vectorized C++) or Tungsten whole-stage codegen. Driver schedules one task per core per partition; cache() for reused data on classic compute.",
    demo: "Notebook 27 prints each plan on serverless and on the job cluster.", href: "/walkthrough?tab=databricks" },
];

const COMPUTE_TITLE = "8 · Compute & Spark engine";

/** Labelled hand-offs between columns: what actually moves data from one layer to the next. */
const HANDOFFS = [
  { label: "land", detail: "Files to storage, events to Kafka/Event Hubs, DB changes to CDC" },
  { label: "append", detail: "Ingest writes append-only into Bronze Delta tables" },
  { label: "clean", detail: "Declarative pipeline + expectations (quality gate)" },
  { label: "build", detail: "Point-in-time feature tables read Silver" },
  { label: "score", detail: "MLflow @champion model writes scores to Gold" },
  { label: "serve", detail: "SQL warehouse, apps and agents read Gold only" },
];

const JOURNEY = ["src-stream", "in-stream", "bronze", "silver", "quarantine", "features", "mlflow", "score", "gold-risk", "gold-plan", "app", "agents", "bi"];
const JOURNEY_TEXT = [
  "A breaker on feeder 12 trips. SCADA publishes the event to Kafka.",
  "Structured Streaming reads it within seconds.",
  "It lands in bronze.scada_raw exactly as sent, with arrival time and source.",
  "Silver dedupes it, fixes the time zone and matches it to feeder segment S-12-04.",
  "A duplicate with a missing segment_id fails an expectation and goes to quarantine with a reason code.",
  "The trip becomes a feature: 'faults on this segment in the last 30 days'.",
  "That feature was part of training; MLflow holds the champion model that learned from it.",
  "A storm forecast arrives; the job scores every segment with the champion model.",
  "S-12-04 gets 38% outage risk, with 'recent faults' as a top SHAP reason.",
  "It ranks high in the patrol plan because it also feeds a hospital.",
  "The duty officer sees it in the storm app and approves the plan.",
  "The briefing agent cites the vegetation SOP and drafts the crew note.",
  "Power BI shows customers at risk and the patrol hit rate from the same gold tables.",
];

const BARS = [
  { id: "orch", label: "Orchestration · Lakeflow Jobs", text: "ingest → silver → features → score → gold → refresh BI, one job with retries, alerts and run history. Job clusters or serverless start and stop per run.", demo: "Demo: pipeline.bootstrap_if_needed() runs seed → hub → train → score." },
  { id: "gov", label: "Governance · Unity Catalog", text: "One catalog per environment (dev / test / prod), one schema per layer. Access control, column masking for customer PII, and automatic lineage from source to dashboard.", demo: "Demo: audit log + lineage shown on Data Hub." },
  { id: "ops", label: "Quality, monitoring & cost", text: "Pipeline event log and expectations metrics, Lakehouse Monitoring for drift, system tables + tags per pipeline for FinOps; auto-terminate and spot for batch.", demo: "Demo: Drift & Resilience page, failure toggles, audit traces." },
];

function Arrow({ i, active }: { i: number; active: boolean }) {
  const h = HANDOFFS[i];
  return (
    <div className="flex flex-col items-center justify-center gap-1 px-0.5" title={h.detail}>
      <div className={`text-lg leading-none ${active ? "text-info" : "text-muted-foreground"}`}>➜</div>
      <div className={`rounded px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide ${active ? "bg-info-soft text-info" : "bg-card text-muted-foreground ring-1 ring-border"}`}>{h.label}</div>
    </div>
  );
}

export default function LakehouseDiagram() {
  const [sel, setSel] = useState("bronze");
  const [step, setStep] = useState<number | null>(null);
  const [showDemo, setShowDemo] = useState(false);

  useEffect(() => {
    if (step === null) return;
    const next = step + 1;
    const t = setTimeout(() => {
      if (next >= JOURNEY.length) setStep(null);
      else { setStep(next); setSel(JOURNEY[next]); }
    }, 2600);
    return () => clearTimeout(t);
  }, [step]);

  const scroller = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  useEffect(() => { if (step !== null) centerInScroller(scroller.current, scroller.current?.querySelector("[data-on=true]")); }, [sel, step]);
  const item = ITEMS.find((n) => n.id === sel)!;
  const path = useMemo(() => new Set(step === null ? [] : JOURNEY.slice(0, step + 1)), [step]);
  const activeCol = item.col;

  return (
    <div className="space-y-4">
      <div className="space-y-4">
        <Card title="End-to-end on Databricks" subtitle="Production-scale path from grid feeds to decisions. Click any box."
          right={
            <div className="flex flex-wrap items-center gap-2 @wide:flex-nowrap">
              <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                <input type="checkbox" checked={showDemo} onChange={(e) => setShowDemo(e.target.checked)} />
                Show this demo&apos;s equivalent
              </label>
              <Button hint="Lights up the boxes in the order the data moves." variant={step === null ? "primary" : "secondary"} onClick={() => { if (step !== null) setStep(null); else { setStep(0); setSel(JOURNEY[0]); } }}>
                {step === null ? "▶ Follow one SCADA event" : "■ Stop"}
              </Button>
            </div>
          }>
          <div ref={scroller} className="scroll-x">
            <div className="min-w-[1080px]">
              <div className="grid items-stretch" style={{ gridTemplateColumns: "repeat(6, minmax(0,1fr) 44px) minmax(0,1fr)" }}>
                {COLS.map((c, ci) => (
                  <div key={c.title} className="contents">
                    <div className={`flex flex-col gap-1.5 rounded-xl ${c.tone} p-1.5 ${ci === 2 || ci === 3 || ci === 5 ? "ring-1 ring-inset ring-border" : ""}`}>
                      <div className="px-1">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{c.title}</div>
                        <div className="text-[10px] text-muted-foreground">{c.hint}</div>
                      </div>
                      {ITEMS.filter((n) => n.col === ci).map((n) => {
                        const active = sel === n.id;
                        const onPath = path.has(n.id);
                        return (
                          <button key={n.id} data-on={sel === n.id} onClick={() => { setStep(null); setSel(n.id); revealIfStacked(detail.current); }}
                            className={`flex-1 rounded-lg border-2 px-2 py-1.5 text-left transition ${n.kind === "mover" ? "border-dashed bg-background/70" : "bg-card"} ${n.id === "quarantine" ? "bg-destructive-soft" : ""} ${active ? "border-info shadow-md ring-2 ring-info/30" : onPath ? "border-info/30" : "border-border hover:border-input"}`}>
                            <div className={`text-xs font-semibold leading-tight [overflow-wrap:anywhere] ${n.id === "quarantine" ? "text-destructive" : ""}`}>{n.label}</div>
                            {n.sub && <div className="mt-0.5 text-[10px] leading-tight text-muted-foreground">{n.sub}</div>}
                            {showDemo && <div className="mt-1 border-t border-border pt-0.5 text-[10px] leading-tight text-success">Demo: {n.demo}</div>}
                          </button>
                        );
                      })}
                    </div>
                    {ci < COLS.length - 1 && <Arrow i={ci} active={activeCol === ci + 1 || (step !== null && path.has(ITEMS.find((x) => x.col === ci + 1)?.id ?? ""))} />}
                  </div>
                ))}
              </div>
              <div className="mt-2 rounded-xl bg-destructive-soft/60 p-1.5 ring-1 ring-inset ring-destructive/30">
                <div className="flex items-baseline gap-2 px-1">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{COMPUTE_TITLE}</div>
                  <div className="text-[10px] text-muted-foreground">What every step above runs on</div>
                </div>
                <div className="mt-1 grid grid-cols-4 gap-1.5">
                  {ITEMS.filter((n) => n.col === 7).map((n) => (
                    <button key={n.id} data-on={sel === n.id} onClick={() => { setStep(null); setSel(n.id); revealIfStacked(detail.current); }}
                      className={`rounded-lg border-2 bg-card px-2 py-1.5 text-left transition ${sel === n.id ? "border-info shadow-md ring-2 ring-info/30" : "border-border hover:border-input"}`}>
                      <div className="text-xs font-semibold leading-tight [overflow-wrap:anywhere]">{n.label}</div>
                      {n.sub && <div className="mt-0.5 text-[10px] leading-tight text-muted-foreground">{n.sub}</div>}
                      {showDemo && <div className="mt-1 border-t border-border pt-0.5 text-[10px] leading-tight text-success">Demo: {n.demo}</div>}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-2 grid gap-1.5">
                {BARS.map((b) => (
                  <div key={b.id} className={`flex items-start gap-3 rounded-lg px-3 py-1.5 text-[11px] ${b.id === "gov" ? "bg-violet-soft text-violet" : b.id === "orch" ? "bg-info-soft text-info" : "bg-muted text-foreground"}`}>
                    <div className="w-56 shrink-0 font-bold">{b.label}</div>
                    <div className="flex-1">{b.text}{showDemo && <span className="ml-1 text-success">{b.demo}</span>}</div>
                  </div>
                ))}
                <div className="flex items-center gap-2 rounded-lg border border-dashed border-warning bg-warning-soft px-3 py-1.5 text-[11px] text-warning">
                  <span className="font-bold">↺ Feedback loop:</span> crew findings and actual outages flow back into Bronze → become labels in Silver → retrain → compare with the champion and sign off (in production).
                </div>
              </div>
            </div>
          </div>
        </Card>

        <div ref={detail} className="grid scroll-mt-24 grid-cols-1 items-start gap-4 @mid:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="space-y-3">
          {step !== null && (
            <div className="rounded-xl border-2 border-info bg-info-soft p-3 text-sm">
              <div className="text-[11px] font-bold uppercase text-info">One event · step {Math.min(step + 1, JOURNEY.length)}/{JOURNEY.length}</div>
              <div className="mt-1 text-info">{JOURNEY_TEXT[Math.min(step, JOURNEY.length - 1)]}</div>
            </div>
          )}
          <Card title={item.label} subtitle={COLS[item.col]?.title ?? COMPUTE_TITLE}>
            <p className="text-sm text-foreground">{item.plain}</p>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="rounded-lg bg-primary-soft p-2 ring-1 ring-ring">
                <dt className="font-semibold text-primary">On Databricks</dt><dd className="text-foreground">{item.db}</dd>
              </div>
              <div className="rounded-lg bg-muted p-2">
                <dt className="font-semibold text-muted-foreground">In this demo</dt><dd className="text-foreground">{item.demo}</dd>
              </div>
            </dl>
            {item.tables && (
              <div className="mt-2 flex flex-wrap gap-1">
                {item.tables.map((t) => <span key={t} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">{t}</span>)}
              </div>
            )}
            {item.href && <Link href={item.href} className="mt-3 inline-block text-sm font-semibold text-info hover:underline">Open this in the demo →</Link>}
          </Card>
          </div>
          <div className="rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground">
            <b>Design rule:</b> Bronze keeps the receipt, Silver makes it trustworthy, Gold makes it useful. Apps, BI and agents read <b>only Gold</b>. Here, DuckDB plays the lakehouse role on one machine.
          </div>
        </div>
      </div>

      <LearnOnly>
        <div className="grid grid-cols-1 gap-4 @mid:grid-cols-2">
          <LearnNote title="What moves data between layers">
            <ul className="space-y-1">
              <li>• <b>Into Bronze:</b> Auto Loader for files, Structured Streaming for Kafka/Event Hubs, CDC (Lakeflow Connect, Fivetran, Debezium) for SAP/OMS/CIS. Store as received, append-only.</li>
              <li>• <b>Bronze → Silver:</b> Lakeflow Declarative Pipelines (formerly DLT). You declare &quot;silver = clean(bronze)&quot; and Databricks runs it in order, incrementally. MERGE handles late or changed rows.</li>
              <li>• <b>Quality gates:</b> expectations drop, quarantine or fail bad rows before they reach Gold.</li>
              <li>• <b>Silver → Gold:</b> features come from Silver; the MLflow champion model scores and writes to Gold.</li>
              <li>• <b>Orchestration:</b> one Lakeflow Job chains ingest → silver → features → score → gold → BI refresh.</li>
              <li>• <b>Incremental, not full reloads:</b> streaming tables and change feeds process only new rows, so cost grows with change, not size.</li>
            </ul>
          </LearnNote>
          <LearnNote title="Simple pictures">
            <p><b>Water plant:</b> raw water from many rivers (Bronze) is filtered and treated (Silver), then bottled for specific customers (Gold). Pipes and pumps are the pipelines; meters at every step are the expectations.</p>
            <p className="mt-2"><b>Restaurant:</b> the lakehouse is the <b>kitchen</b> (stores, cleans, cooks). The BI layer is the <b>menu in the dining room</b> (Power BI shows dishes, it doesn&apos;t cook). The <b>semantic layer is the recipe card</b>: &quot;SAIDI means this&quot;, so every dashboard shows the same number.</p>
            <p className="mt-2"><b>Lakehouse</b> = cheap lake storage + warehouse reliability (Delta tables: ACID, time travel, schema enforcement) + Spark/SQL compute next to it, so data engineering and ML share one copy.</p>
          </LearnNote>
          <LearnNote title="Databricks: pros">
            <ul className="space-y-1">
              <li>• One platform for data, SQL, ML and AI; no copying between warehouse and ML platform.</li>
              <li>• Handles huge, messy data (AMI, sensors, LiDAR, images), batch and streaming.</li>
              <li>• Built-in MLOps: MLflow tracking and registry, feature tables, model serving. Maps straight onto our LightGBM retrain loop.</li>
              <li>• Unity Catalog: access control and lineage, which regulators and NERC CIP reviews care about.</li>
              <li>• Open formats (Delta/Parquet), runs on Azure, AWS and GCP: less lock-in.</li>
            </ul>
          </LearnNote>
          <LearnNote title="Databricks: cons and how to handle them">
            <ul className="space-y-1">
              <li>• Cost can run away with idle or oversized clusters → auto-terminate, job clusters, serverless, tags + budgets.</li>
              <li>• More complex than a plain SQL warehouse; the team needs Spark/Python skills.</li>
              <li>• For pure BI, Snowflake or Fabric can be simpler and cheaper.</li>
              <li>• Very high-concurrency dashboards may still need a serving layer or extracts.</li>
              <li>• Governance only works if Unity Catalog is set up properly from day one.</li>
            </ul>
          </LearnNote>
          <LearnNote title="How it scales">
            <ul className="space-y-1">
              <li>• <b>Compute:</b> autoscaling job clusters or serverless per run; streaming for AMI/SCADA, batch for LiDAR/GIS; Photon for SQL.</li>
              <li>• <b>Storage:</b> liquid clustering on date and feeder/region; OPTIMIZE regularly so queries skip files.</li>
              <li>• <b>Organisation:</b> catalogs per environment, schemas per layer, access by group.</li>
              <li>• <b>Teams:</b> grid ops, customer and asset domains own their Bronze/Silver and share certified Gold (&quot;data mesh light&quot;).</li>
            </ul>
          </LearnNote>
          <LearnNote title="Compute and the Spark engine (interview basics)">
            <ul className="space-y-1">
              <li>• <b>Cluster:</b> a driver plans and schedules; workers run one task per core per partition.</li>
              <li>• <b>Interactive vs job cluster:</b> interactive stays up for people (auto-terminate it); a job cluster lives for one run at the cheaper Jobs price. Serverless removes both choices.</li>
              <li>• <b>Auto-scaling + spot:</b> scale workers 1–N on queued tasks; spot only on workers, driver on-demand, with fallback.</li>
              <li>• <b>Catalyst → AQE → Photon/Tungsten:</b> plan from estimates, re-plan at shuffles from real sizes, execute vectorized (Photon) or with generated code (Tungsten).</li>
              <li>• <b>Caching:</b> cache() only data reused several times and unpersist it; serverless and SQL warehouses cache for you.</li>
              <li>• <b>Data skipping:</b> per-file min/max in the Delta log; Z-order or liquid clustering keep ranges tight so filters skip files.</li>
              <li>• <b>Streaming:</b> watermark = how late an event may be; checkpoint = what was already processed (exactly-once). Not the same as a migration high watermark.</li>
            </ul>
          </LearnNote>
          <LearnNote title="Say it in one breath">
            &quot;SCADA and AMI stream into Bronze through Kafka and Structured Streaming, files come in with Auto Loader, and SAP and OMS come in by CDC. Declarative pipelines with expectations clean them into a Silver segment-hour table and quarantine bad rows. Features and the MLflow champion model produce Gold risk scores and the patrol plan, and Power BI, the storm app and the agents read only Gold. It&apos;s incremental, governed by Unity Catalog and orchestrated as one job. In the demo, DuckDB plays the lakehouse on a laptop.&quot;
          </LearnNote>
        </div>
      </LearnOnly>
    </div>
  );
}
