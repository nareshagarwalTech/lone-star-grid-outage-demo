"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { centerInScroller, revealIfStacked } from "@/lib/layout";
import { useApp } from "@/components/AppState";
import { Button, Card, PageHeader } from "@/components/ui";
import { api, fmtNum } from "@/lib/api";
import type { ArchLive } from "@/lib/types";
import LakehouseDiagram from "@/components/LakehouseDiagram";

type Platform = "demo" | "azure" | "aws" | "databricks";
const PLATFORMS: { id: Platform; label: string }[] = [
  { id: "demo", label: "This demo" }, { id: "azure", label: "Azure" }, { id: "aws", label: "AWS" }, { id: "databricks", label: "Databricks" },
];

interface Node {
  id: string; label: string; lane: number; what: string; href?: string; file?: string;
  live?: (l: ArchLive) => string; map: Record<Platform, string>;
}
const LANES = ["Sources", "Ingest", "Governed lakehouse", "ML platform", "GenAI layer", "People & systems"];
const LANE_TONE = ["bg-slate-100", "bg-sky-50", "bg-emerald-50", "bg-indigo-50", "bg-violet-50", "bg-amber-50"];

const NODES: Node[] = [
  { id: "ot", label: "Grid telemetry", lane: 0, what: "SCADA/ADMS events, AMI meters and line sensors. The earliest warning signals.", href: "/data-feeds",
    live: (l) => `${l.feeds} feeds total`, map: { demo: "Seeded generators (SCADA, AMI, line sensors)", azure: "ADMS / PI historian via DMZ; Azure IoT Hub for sensors", aws: "ADMS / PI historian via DMZ; AWS IoT Core for sensors", databricks: "Same OT sources; Databricks on the customer's cloud" } },
  { id: "it", label: "Enterprise systems", lane: 0, what: "OMS outages, EAM asset registry, GIS topology, pole inspections, vegetation work.", href: "/data-feeds",
    map: { demo: "Seeded OMS, EAM, GIS, vegetation, pole tables", azure: "Oracle NMS / Maximo / ArcGIS via Data Factory CDC", aws: "Oracle NMS / Maximo / ArcGIS via DMS + Glue", databricks: "Lakeflow Connect / partner CDC into Delta" } },
  { id: "env", label: "Weather & LiDAR", lane: 0, what: "Observed weather, 72h forecasts (each issuance versioned) and annual LiDAR flights.", href: "/data-feeds",
    map: { demo: "Seeded weather, 3 storm scenarios, 4 LiDAR flights", azure: "Vendor APIs (DTN, NWS) via Functions; LiDAR drops to ADLS", aws: "Vendor APIs via Lambda; LiDAR drops to S3", databricks: "Auto Loader on vendor drops" } },
  { id: "field", label: "Field findings", lane: 0, what: "Crew patrol results, including 'no issue found'. Ground truth that closes the loop.", href: "/patrol",
    live: (l) => `${l.patrol_labels} findings logged`, map: { demo: "/patrol screen → gold_patrol_labels", azure: "Field Maps / Maximo Mobile → API Management → Functions", aws: "Field app → API Gateway → Lambda", databricks: "App → Model Serving / SQL endpoint" } },
  { id: "stream", label: "Streaming ingest", lane: 1, what: "Low-latency events (seconds): SCADA, AMI last gasps, sensor anomalies.",
    map: { demo: "Batch load on Reset Demo", azure: "Event Hubs (Kafka API) / IoT Hub → ADX for hot telemetry", aws: "Kinesis Data Streams or MSK; IoT Core", databricks: "Structured Streaming / DLT from Kafka (watermarks, checkpoints)" } },
  { id: "batch", label: "Batch / CDC ingest", lane: 1, what: "Daily or hourly loads: OMS CDC, assets, inspections, forecasts, LiDAR.",
    map: { demo: "hub.load_bronze()", azure: "Data Factory / Fabric pipelines", aws: "Glue, AppFlow, DMS", databricks: "Lakeflow / Auto Loader" } },
  { id: "bronze", label: "Bronze (raw)", lane: 2, what: "Everything exactly as delivered, with ingest time and source system. Replayable.", href: "/data-hub", file: "api/domain/hub.py",
    live: (l) => `${fmtNum(l.bronze_rows)} rows`, map: { demo: "DuckDB bronze schema", azure: "ADLS Gen2 + Delta (Fabric OneLake / Databricks)", aws: "S3 + Iceberg/Delta", databricks: "Delta tables in Unity Catalog" } },
  { id: "silver", label: "Silver + quarantine", lane: 2, what: "Conformed, deduped, validated. Bad rows go to quarantine with a reason code, never silently dropped.", href: "/data-hub", file: "api/domain/hub.py",
    live: (l) => `${l.quarantined} rows quarantined`, map: { demo: "silver schema + silver_quarantine", azure: "Databricks expectations / Fabric DQ; Purview", aws: "Glue Data Quality; Lake Formation", databricks: "DLT expectations; Unity Catalog lineage" } },
  { id: "gold", label: "Gold features (PIT)", lane: 2, what: "Point-in-time features: for day t only data before t. Same definitions for training and scoring.", href: "/model-lab", file: "api/domain/features.py",
    live: (l) => `${fmtNum(l.training_rows)} training rows`, map: { demo: "gold_segment_features / gold_training_set", azure: "Azure ML managed feature store / Databricks FS", aws: "SageMaker Feature Store", databricks: "Databricks Feature Store (online + offline)" } },
  { id: "compute", label: "Compute", lane: 2, what: "Where the transformations run: serverless by default, job clusters for scheduled work, interactive clusters for people exploring.",
    map: { demo: "One FastAPI process with DuckDB on Render", azure: "Azure Databricks job clusters on spot VMs, or Synapse / Fabric Spark pools", aws: "EMR on EC2 spot, EMR Serverless or Glue", databricks: "Serverless jobs; job clusters with autoscale + spot workers; interactive clusters with auto-stop" } },
  { id: "train", label: "Train & backtest", lane: 3, what: "LightGBM champion vs LogReg challenger, isotonic calibration, Leave-One-Storm-Out backtest, TreeSHAP.", href: "/model-lab", file: "api/domain/model.py",
    live: (l) => (l.pr_auc ? `PR-AUC ${l.pr_auc.toFixed(3)}` : "—"), map: { demo: "model.train() < 25 s", azure: "Azure ML pipelines + MLflow", aws: "SageMaker Pipelines + Experiments", databricks: "Jobs + MLflow" } },
  { id: "registry", label: "Model registry", lane: 3, what: "Versioned champion with metrics; promotion needs to beat the champion on a held-out storm, plus human sign-off.",
    live: (l) => l.model_version ?? "—", map: { demo: "meta.model_runs + data/models/{run}", azure: "Azure ML registry (approval stages)", aws: "SageMaker Model Registry", databricks: "Unity Catalog model registry (@champion aliases replace stages)" } },
  { id: "score", label: "Scoring", lane: 3, what: "Normal-day, storm (forecast-only, leakage-guarded) and what-if scoring; patrol plan capped at crew capacity.", href: "/storm", file: "api/domain/scoring.py",
    live: (l) => `${l.scored} scored · ${l.flagged} flagged`, map: { demo: "FastAPI /api/scoring/*", azure: "Azure ML batch endpoint triggered by Event Grid", aws: "SageMaker Batch Transform via EventBridge", databricks: "Model Serving + Jobs" } },
  { id: "drift", label: "Drift & resilience", lane: 3, what: "PSI/KS per feature, score shift, retrain flag; no-weather fallback and UNSCORED on broken GIS.", href: "/drift", file: "api/domain/drift.py",
    live: (l) => (l.weather_degraded || l.gis_corrupted ? "DEGRADED" : "healthy"), map: { demo: "drift.py + failure toggles", azure: "Azure ML model monitoring", aws: "SageMaker Model Monitor + Clarify", databricks: "Lakehouse Monitoring" } },
  { id: "rag", label: "Hybrid RAG (SOPs)", lane: 4, what: "BM25 + semantic search over operating procedures, fused with RRF; every claim cites an SOP.", href: "/agents", file: "api/domain/rag.py",
    live: (l) => `${l.sops} SOPs indexed`, map: { demo: "rank-bm25 + TF-IDF/SVD + RRF", azure: "Azure AI Search (hybrid + semantic ranker)", aws: "OpenSearch hybrid / Bedrock Knowledge Bases", databricks: "Mosaic AI Vector Search (hybrid)" } },
  { id: "agents", label: "LangGraph agents", lane: 4, what: "Storm-briefing and data-steward graphs with checkpoints, retries and an interrupt() for human approval.", href: "/agents", file: "api/domain/agents.py",
    live: (l) => `${l.agent_traces} traces`, map: { demo: "LangGraph + SqliteSaver; Claude Sonnet/Haiku", azure: "LangGraph on Container Apps; Claude in Microsoft Foundry; Postgres checkpoints", aws: "LangGraph on Bedrock AgentCore; Claude on Bedrock", databricks: "Mosaic AI Agent Framework; Claude via external models" } },
  { id: "guard", label: "Guardrails & evals", lane: 4, what: "Prompt-injection block in, operational-boundary block out (no dispatch, switching or customer contact); groundedness evals.", href: "/agents", file: "api/domain/guardrails.py",
    map: { demo: "guardrails.py + evals.py", azure: "Content Safety / Prompt Shields + Foundry evaluations", aws: "Bedrock Guardrails + evaluations", databricks: "Agent Evaluation + AI Gateway guardrails" } },
  { id: "ops", label: "Ops control room", lane: 5, what: "Map, storm operations, patrol plan, approvals. A human decides; the system recommends.", href: "/storm",
    live: (l) => `${l.approvals_pending} approvals pending`, map: { demo: "Next.js on Vercel", azure: "Static Web Apps / App Service + Entra ID", aws: "Amplify / CloudFront + Cognito/IAM IC", databricks: "Databricks Apps or the utility's portal" } },
  { id: "wo", label: "Work orders & alerts", lane: 5, what: "Approved patrol plan becomes work orders; leadership gets residual-risk briefing.", href: "/patrol",
    map: { demo: "CSV export", azure: "Logic Apps → Maximo / SAP PM; Teams", aws: "Step Functions → Maximo / SAP PM; SNS", databricks: "Workflows → EAM API" } },
  { id: "network", label: "Network & identity", lane: 5, what: "Who can reach the platform and the data, and over which network path. Role-based access at catalog, schema, table and column level.",
    map: { demo: "Public HTTPS; API keys stay server-side", azure: "VNet injection, Private Link, private endpoints on ADLS and Key Vault; Entra ID groups", aws: "Customer VPC, PrivateLink, S3 VPC endpoints; IAM Identity Center groups", databricks: "Private Link front and back end, NCC for serverless; SCIM groups with Unity Catalog grants (RBAC)" } },
  { id: "audit", label: "Audit & observability", lane: 5, what: "Append-only audit of every action; agent traces with tokens, latency, cache, guardrail status.", href: "/audit", file: "api/domain/audit.py",
    live: (l) => `${l.audit_entries} audit entries`, map: { demo: "meta.audit_log + agent_traces", azure: "Azure Monitor / App Insights; Purview; LangSmith", aws: "CloudWatch / X-Ray; LangSmith", databricks: "System tables + MLflow tracing" } },
];

const JOURNEY = ["env", "batch", "bronze", "silver", "gold", "score", "rag", "agents", "guard", "ops", "wo", "field", "gold", "score", "drift", "audit"];
const JOURNEY_TEXT: Record<number, string> = {
  0: "A 72h storm forecast lands from the weather vendor.", 1: "It's ingested as a new, versioned forecast issuance.",
  2: "Stored raw in Bronze, exactly as received.", 3: "Validated in Silver; anything malformed is quarantined with a reason.",
  4: "Joined to point-in-time segment features in Gold.", 5: "The champion model scores every segment from the forecast only; patrol plan is capped at crew capacity.",
  6: "Agents retrieve the SOPs that govern a storm briefing.", 7: "The briefing graph drafts with citations, then pauses at interrupt().",
  8: "Guardrails block anything that dispatches crews or contacts customers; evals check grounding.", 9: "The duty officer approves or edits.",
  10: "The approved plan becomes work orders for 12 crews.", 11: "Crews report findings, including 'no issue found'.",
  12: "Findings become Gold labels and update features…", 13: "…and the segment is rescored immediately.",
  14: "Drift monitoring watches the population; the system degrades safely when feeds fail.", 15: "Every step is in the append-only audit trail.",
};

const FLOW = [
  { t: "T-72h", lane: "Weather vendor / System", title: "Forecast issued", detail: "New 72h forecast issuance arrives and triggers storm scoring automatically.", kpi: "Time from forecast to plan: minutes", href: "/storm" },
  { t: "T-71h", lane: "Model & data platform", title: "Risk scored, plan built", detail: "Every segment gets a calibrated 72h outage probability with SHAP reasons. Patrol plan ranks by probability × customers, capped at crews × segments per crew.", kpi: "Flagged vs capacity; customers at risk", href: "/storm" },
  { t: "T-70h", lane: "AI agents", title: "Briefing drafted", detail: "The briefing agent pulls SOPs, drafts with citations, passes guardrails and evals, then pauses for a human.", kpi: "Groundedness, policy PASS", href: "/agents" },
  { t: "T-68h", lane: "Storm duty officer", title: "Human approves", detail: "Duty officer reviews the plan and briefing, edits if needed, approves. No system dispatches crews by itself.", kpi: "Approval time; edits made", href: "/agents" },
  { t: "T-66h → T-12h", lane: "Field crews", title: "Pre-storm patrols", detail: "Crews patrol the ranked segments and log findings (vegetation, damaged equipment, no issue).", kpi: "Patrol hit rate (findings / patrols)", href: "/patrol" },
  { t: "continuous", lane: "Model & data platform", title: "Findings → rescore", detail: "Each finding is stored as a label, updates features and rescores the segment live; the plan adjusts.", kpi: "Risk removed before landfall", href: "/patrol" },
  { t: "T-12h", lane: "Leadership", title: "Residual-risk briefing", detail: "Leadership sees unpatrolled flagged segments and customers at risk, to request mutual aid early.", kpi: "Unpatrolled customers at risk", href: "/storm" },
  { t: "T+0 → T+72h", lane: "Weather vendor / System", title: "Storm hits, restore", detail: "Outages land in OMS; actual outcomes are captured. If feeds fail, the system falls back safely.", kpi: "SAIDI / CMI avoided", href: "/drift" },
  { t: "After action", lane: "Model risk / MLOps", title: "Learn & retrain gate", detail: "Outcomes become labels; drift and calibration are checked; a new model is promoted only if it beats the champion and is signed off.", kpi: "PR-AUC, calibration, hit-rate trend", href: "/model-lab" },
];
const FLOW_LANES = ["Weather vendor / System", "Model & data platform", "AI agents", "Storm duty officer", "Field crews", "Leadership", "Model risk / MLOps"];

function Architecture({ live }: { live: ArchLive | null }) {
  const [platform, setPlatform] = useState<Platform>("demo");
  const [sel, setSel] = useState("score");
  const [step, setStep] = useState<number | null>(null);
  const detail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (step === null) return;
    const next = step + 1;
    const t = setTimeout(() => {
      if (next >= JOURNEY.length) setStep(null);
      else { setStep(next); setSel(JOURNEY[next]); }
    }, 2600);
    return () => clearTimeout(t);
  }, [step]);
  const node = NODES.find((n) => n.id === sel)!;
  const path = useMemo(() => new Set(step === null ? [] : JOURNEY.slice(0, step + 1)), [step]);

  return (
    <div className="grid grid-cols-1 gap-4 @wide:grid-cols-[minmax(0,1fr)_340px]">
      <Card title="System architecture" subtitle="Click any box. Switch platform to see the same design on enterprise services."
        right={
          <div className="flex flex-wrap items-center gap-2 @wide:flex-nowrap">
            <div className="flex rounded-lg bg-slate-100 p-0.5">
              {PLATFORMS.map((p) => (
                <button key={p.id} onClick={() => setPlatform(p.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${platform === p.id ? "bg-white text-slate-900 shadow" : "text-slate-600"}`}>{p.label}</button>
              ))}
            </div>
            <Button hint="Lights up the boxes in the order a storm passes through them." variant={step === null ? "primary" : "secondary"} onClick={() => { if (step !== null) setStep(null); else { setStep(0); setSel(JOURNEY[0]); } }}>
              {step === null ? "▶ Play a storm through it" : "■ Stop"}
            </Button>
          </div>
        }>
        <div className="space-y-1.5">
          {LANES.map((lane, li) => (
            <div key={lane}>
              <div className={`flex items-stretch gap-2 rounded-xl ${LANE_TONE[li]} p-2 @max-2xl:flex-col @max-2xl:gap-1`}>
                <div className="flex w-24 shrink-0 @max-2xl:w-auto items-center text-[11px] font-bold uppercase tracking-wide text-slate-600">{lane}</div>
                <div className="grid flex-1 grid-cols-2 gap-2 @2xl:grid-cols-[repeat(var(--lane-n),minmax(0,1fr))]" style={{ "--lane-n": NODES.filter((n) => n.lane === li).length } as React.CSSProperties}>
                  {NODES.filter((n) => n.lane === li).map((n) => {
                    const active = sel === n.id;
                    const onPath = path.has(n.id);
                    return (
                      <button key={n.id} onClick={() => { setStep(null); setSel(n.id); revealIfStacked(detail.current); }}
                        className={`rounded-lg border-2 bg-white px-2 py-1.5 text-left transition ${active ? "border-sky-500 shadow-md ring-2 ring-sky-200" : onPath ? "border-sky-300" : "border-slate-200 hover:border-slate-400"}`}>
                        <div className="text-xs font-semibold leading-tight">{n.label}</div>
                        <div className={`mt-0.5 line-clamp-2 text-[10px] leading-tight ${platform === "demo" ? "text-slate-500" : "text-indigo-700"}`}>{n.map[platform]}</div>
                        {live && n.live && <div className="mt-0.5 text-[10px] font-semibold tabular-nums text-emerald-700">{n.live(live)}</div>}
                      </button>
                    );
                  })}
                </div>
              </div>
              {li < LANES.length - 1 && <div className="text-center text-xs leading-3 text-slate-300">▼</div>}
            </div>
          ))}
          <div className="flex items-center gap-2 rounded-lg border border-dashed @max-2xl:block border-amber-400 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
            <span className="font-bold">↺ Feedback loop:</span> Field findings → Gold labels → features updated → segment rescored → patrol plan adjusts. In production, the labels would also train the next model.
          </div>
        </div>
      </Card>
      <div ref={detail} className="min-w-0 scroll-mt-24 space-y-3">
        {step !== null && (
          <div className="rounded-xl border-2 border-sky-400 bg-sky-50 p-3 text-sm">
            <div className="text-[11px] font-bold uppercase text-sky-700">Storm journey · step {Math.min(step + 1, JOURNEY.length)}/{JOURNEY.length}</div>
            <div className="mt-1 text-sky-950">{JOURNEY_TEXT[Math.min(step, JOURNEY.length - 1)]}</div>
          </div>
        )}
        <Card title={node.label} subtitle={LANES[node.lane]}>
          <p className="text-sm text-slate-700">{node.what}</p>
          {live && node.live && <div className="mt-2 rounded bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800">Live now: {node.live(live)}</div>}
          <dl className="mt-3 space-y-2 text-xs">
            {PLATFORMS.map((p) => (
              <div key={p.id} className={`rounded-lg p-2 ${p.id === platform ? "bg-indigo-50 ring-1 ring-indigo-200" : "bg-slate-50"}`}>
                <dt className="font-semibold text-slate-600">{p.label}</dt><dd className="text-slate-800">{node.map[p.id]}</dd>
              </div>
            ))}
          </dl>
          {node.file && <div className="mt-2 font-mono text-[11px] text-slate-500">{node.file}</div>}
          {node.href && <Link href={node.href} className="mt-3 inline-block text-sm font-semibold text-sky-700 hover:underline">Open this in the demo →</Link>}
        </Card>
        <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-600">
          <b>Design principle:</b> every local piece swaps for a managed service without changing the logic: DuckDB → lakehouse, pickled model → registry, SQLite checkpoints → Postgres/Cosmos, env vars → Key Vault / Secrets Manager. Pick the cloud the utility already runs.
        </div>
      </div>
    </div>
  );
}

function BusinessFlow() {
  const [sel, setSel] = useState(0);
  const [playing, setPlaying] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => { centerInScroller(scroller.current, scroller.current?.querySelector("[data-on=true]")); }, [sel]);
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => setSel((s) => { if (s >= FLOW.length - 1) { setPlaying(false); return s; } return s + 1; }), 2400);
    return () => clearTimeout(t);
  }, [playing, sel]);
  const f = FLOW[sel];
  return (
    <div className="space-y-4">
      <Card title="Storm-day business flow" subtitle="Who does what, when. Click a step, or play it."
        right={<Button hint="Steps through the storm day from the forecast to the review." variant={playing ? "secondary" : "primary"} onClick={() => { if (!playing) setSel(0); setPlaying(!playing); }}>{playing ? "■ Stop" : "▶ Play the storm day"}</Button>}>
        <div ref={scroller} className="scroll-x">
          <div className="min-w-[1000px]">
            <div className="grid grid-cols-[150px_repeat(9,minmax(0,1fr))] gap-1 text-center text-[10px] font-semibold text-slate-500">
              <div />
              {FLOW.map((s, i) => <div key={i} className={sel === i ? "text-sky-700" : ""}>{s.t}</div>)}
            </div>
            {FLOW_LANES.map((lane) => (
              <div key={lane} className="mt-1 grid grid-cols-[150px_repeat(9,minmax(0,1fr))] items-center gap-1">
                <div className="rounded-l-lg bg-slate-100 px-2 py-3 text-[11px] font-semibold text-slate-600">{lane}</div>
                {FLOW.map((s, i) => (
                  <div key={i} className="h-full border-l border-dashed border-slate-200 px-0.5">
                    {s.lane === lane && (
                      <button data-on={sel === i} onClick={() => { setPlaying(false); setSel(i); }}
                        className={`w-full rounded-lg border-2 px-1.5 py-2 text-[11px] font-semibold leading-tight transition ${sel === i ? "border-sky-500 bg-sky-50 text-sky-900 shadow" : i < sel ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-slate-200 bg-white hover:border-slate-400"}`}>
                        <span className="mr-1 text-slate-500">{i + 1}</span>{s.title}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </Card>
      <div className="grid grid-cols-1 gap-4 @mid:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card title={`${sel + 1}. ${f.title}`} subtitle={`${f.t} · ${f.lane}`}>
          <p className="text-sm text-slate-700">{f.detail}</p>
          <div className="mt-2 rounded bg-slate-50 px-2 py-1 text-xs"><b>Measured by:</b> {f.kpi}</div>
          <Link href={f.href} className="mt-3 inline-block text-sm font-semibold text-sky-700 hover:underline">See it in the demo →</Link>
        </Card>
        <Card title="Business value" subtitle="What the utility gets">
          <ul className="space-y-1.5 text-sm text-slate-700">
            <li>• <b>Fewer, shorter outages:</b> patrol the right 96 segments before the storm, not a random 96.</li>
            <li>• <b>Earlier mutual aid:</b> residual risk is quantified at T-12h, not discovered at T+6h.</li>
            <li>• <b>Trust:</b> every score has reasons; every AI draft has citations and a human approval.</li>
            <li>• <b>Learns every storm:</b> crew findings and outcomes become labels automatically.</li>
            <li>• <b>Safe under failure:</b> weather or GIS outages degrade gracefully, never silently.</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}

export default function ArchitecturePage() {
  const { version } = useApp();
  const [tab, setTab] = useState<"arch" | "lakehouse" | "flow">("arch");
  const [live, setLive] = useState<ArchLive | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is only known in the browser
  useEffect(() => { if (new URLSearchParams(window.location.search).get("tab") === "lakehouse") setTab("lakehouse"); }, []);
  useEffect(() => { api.archLive().then(setLive).catch(() => setLive(null)); }, [version]);
  return (
    <div>
      <PageHeader step="Explain · How it works" title="Architecture & Business Flow"
        subtitle="How data moves from grid feeds to a decision, who acts at each step, and how the same design maps onto Azure, AWS or Databricks." />
      <div className="mb-4 flex max-w-full flex-wrap gap-1 rounded-lg bg-slate-200/60 p-1 text-sm font-semibold" style={{ width: "fit-content" }}>
        {([["arch", "System architecture"], ["lakehouse", "Databricks end-to-end"], ["flow", "Business flow"]] as const).map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className={`rounded-md px-4 py-1.5 transition ${tab === id ? "bg-white shadow" : "text-slate-600"}`}>{label}</button>
        ))}
      </div>
      {tab === "arch" ? <Architecture live={live} /> : tab === "lakehouse" ? <LakehouseDiagram /> : <BusinessFlow />}
    </div>
  );
}
