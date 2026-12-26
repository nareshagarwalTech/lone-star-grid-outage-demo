"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { centerInScroller } from "@/lib/layout";
import { useApp } from "@/components/AppState";
import { Button, Card, PageHeader } from "@/components/ui";
import { api } from "@/lib/api";
import { usePersisted } from "@/lib/persist";
import type { ArchLive } from "@/lib/types";
import AiArchitecture from "@/components/architecture/AiArchitecture";
import PlatformTable from "@/components/architecture/PlatformTable";
import LakehouseDiagram from "@/components/LakehouseDiagram";

const FLOW = [
  { t: "T-72h", lane: "Weather vendor / System", title: "Forecast issued", detail: "A new 72-hour forecast arrives. In this demo a person starts storm scoring with one click. In production the arrival would start it.", kpi: "Time from forecast to plan: minutes", href: "/storm" },
  { t: "T-71h", lane: "Model & data platform", title: "Risk scored, plan built", detail: "Every segment gets a calibrated 72h outage probability with SHAP reasons. Patrol plan ranks by probability × customers, capped at crews × segments per crew.", kpi: "Flagged vs capacity; customers at risk", href: "/storm" },
  { t: "T-70h", lane: "AI agents", title: "Briefing drafted", detail: "The briefing agent pulls SOPs, drafts with citations, passes guardrails and evals, then pauses for a human.", kpi: "Groundedness, policy PASS", href: "/agents" },
  { t: "T-68h", lane: "Storm duty officer", title: "Human approves", detail: "Duty officer reviews the plan and briefing, edits if needed, approves. No system dispatches crews by itself.", kpi: "Approval time; edits made", href: "/agents" },
  { t: "T-66h → T-12h", lane: "Field crews", title: "Pre-storm patrols", detail: "Crews patrol the ranked segments and log findings (vegetation, damaged equipment, no issue).", kpi: "Patrol hit rate (findings / patrols)", href: "/patrol" },
  { t: "continuous", lane: "Model & data platform", title: "Findings → rescore", detail: "Each finding is stored, updates that segment’s features and rescores it live. The plan adjusts.", kpi: "Risk removed before landfall", href: "/patrol" },
  { t: "T-12h", lane: "Leadership", title: "Residual-risk briefing", detail: "Leadership sees unpatrolled flagged segments and customers at risk, to request mutual aid early.", kpi: "Unpatrolled customers at risk", href: "/storm" },
  { t: "T+0 → T+72h", lane: "Weather vendor / System", title: "Storm hits, restore", detail: "Outages land in OMS; actual outcomes are captured. If feeds fail, the system falls back safely.", kpi: "SAIDI / CMI avoided", href: "/drift" },
  { t: "After action", lane: "Model risk / MLOps", title: "Learn & retrain gate", detail: "Actual outages become training labels. Drift and calibration are checked, a new model is compared with the current one on the same data, and a person decides which one is used.", kpi: "PR-AUC, calibration, hit-rate trend", href: "/model-lab" },
];
const FLOW_LANES = ["Weather vendor / System", "Model & data platform", "AI agents", "Storm duty officer", "Field crews", "Leadership", "Model risk / MLOps"];

function BusinessFlow() {
  const [sel, setSel] = useState(0);
  const [playing, setPlaying] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => { centerInScroller(scroller.current, scroller.current?.querySelector("[data-on=true]"), 104); }, [sel]);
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
            <div className="grid grid-cols-[150px_repeat(9,minmax(0,1fr))] gap-1 text-center text-[10px] font-semibold text-slate-500 @max-wide:grid-cols-[104px_repeat(9,minmax(0,1fr))]">
              <div />
              {FLOW.map((s, i) => <div key={i} className={sel === i ? "text-sky-700" : ""}>{s.t}</div>)}
            </div>
            {FLOW_LANES.map((lane) => (
              <div key={lane} className="mt-1 grid grid-cols-[150px_repeat(9,minmax(0,1fr))] items-center gap-1 @max-wide:grid-cols-[104px_repeat(9,minmax(0,1fr))]">
                <div className="rounded-l-lg bg-slate-100 px-2 py-3 @max-wide:sticky @max-wide:left-0 @max-wide:z-10 @max-wide:flex @max-wide:h-full @max-wide:items-center @max-wide:shadow-[4px_0_6px_-2px_rgb(15_23_42/0.18)] text-[11px] font-semibold text-slate-600">{lane}</div>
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
            <li>• <b>Learns from the field:</b> a crew finding rescores its line at once. Outages become labels for the next training run.</li>
            <li>• <b>Safe under failure:</b> weather or GIS outages degrade gracefully, never silently.</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}

const TABS = [["ai", "AI architecture"], ["lakehouse", "Databricks end-to-end"], ["platforms", "Azure, AWS, Databricks"], ["flow", "Business flow"]] as const;
type Tab = (typeof TABS)[number][0];

export default function ArchitecturePage() {
  const { version } = useApp();
  const [saved, setTab] = usePersisted("architectureTab", "ai");
  const tab = (TABS.some(([id]) => id === saved) ? saved : "ai") as Tab;
  const [live, setLive] = useState<ArchLive | null>(null);
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get("tab");
    if (asked && TABS.some(([id]) => id === asked)) setTab(asked);
    else if (/[?&](view|flow)=/.test(window.location.search)) setTab("ai"); // a link into the diagram
  }, [setTab]);
  useEffect(() => { api.archLive().then(setLive).catch(() => setLive(null)); }, [version]);
  return (
    <div>
      <PageHeader about="Every part and flow" title="Architecture & Flow"
        subtitle="Every part of the system and every path through it. Play a flow, zoom into a part, or watch something fail." />
      <div className="mb-4 flex max-w-full flex-wrap gap-1 rounded-lg bg-slate-200/60 p-1 text-sm font-semibold" style={{ width: "fit-content" }}>
        {TABS.map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} aria-pressed={tab === id} className={`rounded-md px-3 py-1.5 transition @xl:px-4 ${tab === id ? "bg-white shadow" : "text-slate-600"}`}>{label}</button>
        ))}
      </div>
      {tab === "ai" ? <AiArchitecture live={live} onDatabricks={() => { setTab("lakehouse"); window.scrollTo({ top: 0 }); }} />
        : tab === "lakehouse" ? <LakehouseDiagram /> : tab === "platforms" ? <PlatformTable /> : <BusinessFlow />}
    </div>
  );
}
