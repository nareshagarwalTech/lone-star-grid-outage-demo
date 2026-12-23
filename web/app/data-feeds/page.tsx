"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { revealIfStacked } from "@/lib/layout";
import { useApp } from "@/components/AppState";
import { Card, ErrorBox, Kpi, PageHeader, Skeleton, Term } from "@/components/ui";
import { api, fmtNum } from "@/lib/api";
import type { Feed, FeedCatalog, FeedSample } from "@/lib/types";

const CAT_COLOR: Record<string, string> = {
  "Grid telemetry": "bg-sky-100 text-sky-800",
  Operations: "bg-violet-100 text-violet-800",
  Assets: "bg-amber-100 text-amber-900",
  Environment: "bg-emerald-100 text-emerald-800",
  Weather: "bg-cyan-100 text-cyan-800",
};
const NEW_FEEDS = new Set(["lidar", "sensors", "poles"]);
const ENT_ROWS: [keyof Feed["enterprise"], string][] = [
  ["source", "Source system"], ["ingestion", "Ingestion pattern"], ["latency", "Latency / cadence"],
  ["quality", "Quality checks"], ["failure", "When it fails"], ["governance", "Governance"],
];

const TOOL_ROWS: [keyof Feed["tools"], string, string][] = [
  ["demo", "This demo", "bg-slate-50"], ["azure", "Azure", "bg-sky-50"], ["aws", "AWS", "bg-amber-50"],
  ["databricks", "Databricks", "bg-rose-50"], ["connectors", "Typical source products / connectors", "bg-emerald-50"],
];

const fmtCell = (v: string) => (/^\d{4}-\d\d-\d\d[T ]\d\d:/.test(v) ? v.replace("T", " ").slice(0, 19) : v.length > 40 ? `${v.slice(0, 40)}…` : v);

function SampleData({ f }: { f: Feed }) {
  const [s, setS] = useState<FeedSample | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    api.feedSample(f.id).then((x) => { setS(x); setErr(null); }).catch((e) => setErr(String(e instanceof Error ? e.message : e)));
  }, [f.id, again]);
  return (
    <div className="space-y-4">
      <div>
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">1 · How it arrives from the source <span className="normal-case text-slate-500">({f.wire_format})</span></div>
        <pre className="mt-1 overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-emerald-200">{f.wire_example}</pre>
      </div>
      <div>
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">2 · As it lands in Bronze here <span className="normal-case text-slate-500">(5 real rows from {f.bronze})</span></div>
        {err && <ErrorBox error={err} onRetry={() => setAgain((n) => n + 1)} />}
        {!s ? !err && <Skeleton className="mt-1 h-32" label="Loading sample rows…" /> : (
          <div className="mt-1 overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-[11px] tabular-nums">
              <thead className="bg-slate-50 text-left text-slate-500"><tr>{s.columns.map((c) => <th key={c} className="whitespace-nowrap px-2 py-1 font-mono font-semibold">{c}</th>)}</tr></thead>
              <tbody>
                {s.rows.map((r, i) => (
                  <tr key={i} className="border-t border-slate-100">
                    {s.columns.map((c) => <td key={c} className="whitespace-nowrap px-2 py-1 font-mono">{r[c] === null ? <span className="text-slate-300">null</span> : typeof r[c] === "number" ? Number(r[c]).toLocaleString(undefined, { maximumFractionDigits: 3 }) : fmtCell(String(r[c]))}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {s && s.quarantined_examples.length > 0 && (
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-rose-600">3 · A row that was rejected and quarantined</div>
          {s.quarantined_examples.slice(0, 1).map((q, i) => (
            <div key={i} className="mt-1 rounded-lg border border-rose-200 bg-rose-50 p-2">
              <span className="rounded bg-rose-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">{q.reason_code}</span>
              <pre className="mt-1 overflow-x-auto whitespace-pre-wrap font-mono text-[10px] text-rose-900">{q.raw_payload}</pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function FeedDetail({ f }: { f: Feed }) {
  const [tab, setTab] = useState<"overview" | "sample" | "ingest">("overview");
  return (
    <div>
      <div className="mb-3 flex max-w-full flex-wrap gap-1 rounded-lg bg-slate-100 p-0.5 text-xs font-semibold" style={{ width: "fit-content" }}>
        {([["overview", "Purpose & value"], ["sample", "Sample data"], ["ingest", "Ingestion tools"]] as const).map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className={`rounded-md px-3 py-1 transition ${tab === id ? "bg-white shadow" : "text-slate-600"}`}>{label}</button>
        ))}
      </div>
      {tab === "overview" && (
        <div className="grid grid-cols-1 gap-4 @wide:grid-cols-2">
          <div>
            <div className="rounded-xl border border-sky-200 bg-sky-50 p-3">
              <div className="text-[11px] font-bold uppercase text-sky-700">What it is</div>
              <p className="mt-0.5 text-sm text-slate-800">{f.purpose}</p>
            </div>
            <div className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
              <div className="text-[11px] font-bold uppercase text-emerald-700">Value it adds to the prediction</div>
              <p className="mt-0.5 text-sm text-slate-800">{f.value}</p>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border border-slate-200 p-2"><div className="text-lg font-bold tabular-nums">{fmtNum(f.bronze_rows)}</div><div className="text-[11px] text-slate-500"><Term>Bronze rows</Term></div></div>
              <div className="rounded-lg border border-slate-200 p-2"><div className={`text-lg font-bold tabular-nums ${f.quarantined ? "text-rose-600" : "text-emerald-600"}`}>{f.quarantined}</div><div className="text-[11px] text-slate-500"><Term>Quarantined</Term></div></div>
              <div className="rounded-lg border border-slate-200 p-2"><div className="text-lg font-bold tabular-nums">{f.features.length}</div><div className="text-[11px] text-slate-500"><Term>Model features</Term></div></div>
            </div>
            {f.quarantine_reasons.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {f.quarantine_reasons.map((q) => <span key={q.reason_code} className="rounded bg-rose-50 px-1.5 py-0.5 font-mono text-[11px] text-rose-700 ring-1 ring-rose-200">{q.reason_code} × {q.n}</span>)}
              </div>
            )}
          </div>
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500"><Term>Model features (point-in-time rule)</Term></div>
            {f.feature_details.length === 0 ? (
              <p className="mt-1 text-xs text-slate-500">No direct feature: this feed is the join key / topology for everything else.</p>
            ) : (
              <table className="mt-1 w-full text-xs">
                <tbody>
                  {f.feature_details.map((d) => (
                    <tr key={d.name} className="border-t border-slate-100"><td className="py-1 font-medium">{d.label}</td><td className="font-mono text-[11px] text-slate-500">{d.pit_rule}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500"><Term>Raw fields</Term></div>
            <div className="mt-1 flex flex-wrap gap-1">{f.fields.map((x) => <span key={x} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px]">{x}</span>)}</div>
            <p className="mt-3 rounded-lg bg-slate-50 p-2 text-xs text-slate-600"><b>Role in the model:</b> {f.role}</p>
          </div>
        </div>
      )}
      {tab === "sample" && <SampleData key={f.id} f={f} />}
      {tab === "ingest" && (
        <div className="grid grid-cols-1 gap-4 @wide:grid-cols-2">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Ingestion tools</div>
            <div className="mt-1 space-y-1.5">
              {TOOL_ROWS.map(([k, label, bg]) => (
                <div key={k} className={`rounded-lg p-2 ${bg}`}><div className="text-[11px] font-bold uppercase text-slate-500">{label}</div><div className="text-sm text-slate-800">{f.tools[k]}</div></div>
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-indigo-700">Running it in a real utility</div>
            <dl className="mt-2 space-y-2 text-sm">
              {ENT_ROWS.map(([k, label]) => (
                <div key={k}><dt className="text-[11px] font-semibold uppercase text-slate-500">{label}</dt><dd className="text-slate-800">{f.enterprise[k]}</dd></div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}

export default function DataFeeds() {
  const { version } = useApp();
  const [d, setD] = useState<FeedCatalog | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const [sel, setSel] = useState("lidar");
  const detail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    api.feeds().then((x) => { setD(x); setErr(null); }).catch((e) => setErr(String(e instanceof Error ? e.message : e)));
  }, [version, again]);
  const cur = useMemo(() => d?.feeds.find((f) => f.id === sel) ?? d?.feeds[0], [d, sel]);
  const totals = useMemo(() => d && {
    rows: d.feeds.filter((f) => f.id !== "gis").reduce((a, f) => a + f.bronze_rows, 0),
    q: d.feeds.reduce((a, f) => a + f.quarantined, 0),
  }, [d]);

  return (
    <div>
      <PageHeader about="Inputs" title="Data Feeds"
        subtitle="Every input the model uses: what it is here, which features it drives, live row and quarantine counts, and how a real utility would source, ingest and govern it." />
      {err && <ErrorBox error={err} onRetry={() => setAgain((n) => n + 1)} />}
      {!d || !cur || !totals ? !err && <Skeleton className="h-96" label="Loading data feed catalog…" /> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 @3xl:grid-cols-4">
            <Kpi label="Input feeds" value={String(d.feeds.length)} hint="3 new: LiDAR, line sensors, poles" />
            <Kpi label="Raw rows ingested" value={fmtNum(totals.rows)} hint="Bronze, as delivered" />
            <Kpi label="Rows quarantined" value={String(totals.q)} hint="with reason codes, never dropped" tone="rose" />
            <Kpi label="Model features covered" value={`${d.feature_coverage.covered}/${d.feature_coverage.total}`} hint="every feature traces to a feed" tone="emerald" />
          </div>
          <div className="grid grid-cols-1 gap-4 @mid:grid-cols-[280px_minmax(0,1fr)] @wide:grid-cols-[300px_minmax(0,1fr)]">
            <Card title="Feeds" subtitle="Click a feed">
              <div className="space-y-1">
                {d.feeds.map((f) => (
                  <button key={f.id} onClick={() => { setSel(f.id); revealIfStacked(detail.current); }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm transition ${cur.id === f.id ? "bg-slate-900 text-white" : "hover:bg-slate-100"}`}>
                    <span>
                      <span className="font-medium">{f.name}</span>
                      {NEW_FEEDS.has(f.id) && <span className="ml-1.5 rounded bg-amber-400 px-1 text-[10px] font-bold text-slate-950">NEW</span>}
                      <span className={`ml-1.5 rounded px-1 text-[10px] ${cur.id === f.id ? "bg-slate-700 text-slate-200" : CAT_COLOR[f.category]}`}>{f.category}</span>
                    </span>
                    <span className={`text-[11px] tabular-nums ${cur.id === f.id ? "text-slate-300" : "text-slate-500"}`}>{f.features.length}f</span>
                  </button>
                ))}
              </div>
            </Card>
            <div ref={detail} className="min-w-0 scroll-mt-24">
            <Card className="h-full" title={cur.name} subtitle={`Bronze table: ${cur.bronze}`}>
              <FeedDetail f={cur} />
            </Card>
            </div>
          </div>

          <Card className="mt-4" title="Feed → feature → model map" subtitle="Which feed feeds which model feature">
            <div className="scroll-x">
              <table className="@max-wide:min-w-[44rem] w-full text-xs">
                <thead className="text-left uppercase text-slate-500"><tr><th className="py-1">Feed</th><th><Term>Latency (enterprise)</Term></th><th>Features</th></tr></thead>
                <tbody>
                  {d.feeds.map((f) => (
                    <tr key={f.id} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50" onClick={() => setSel(f.id)}>
                      <td className="py-1.5 font-medium">{f.name}</td>
                      <td className="text-slate-600">{f.enterprise.latency}</td>
                      <td><div className="flex flex-wrap gap-1">{f.feature_details.map((x) => <span key={x.name} className="rounded bg-sky-50 px-1.5 py-0.5 text-[11px] text-sky-800 ring-1 ring-sky-200">{x.label}</span>)}</div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="mt-4" title="Ingestion tools at a glance" subtitle="How each feed would be brought in on each platform (click a row for details)">
            <div className="scroll-x">
              <table className="@max-wide:min-w-[44rem] w-full text-xs">
                <thead className="text-left uppercase text-slate-500"><tr><th className="py-1 pr-2">Feed</th><th className="pr-2"><Term k="Ingestion pattern">Pattern</Term></th><th className="pr-2">Azure</th><th className="pr-2">AWS</th><th>Databricks</th></tr></thead>
                <tbody>
                  {d.feeds.map((f) => (
                    <tr key={f.id} className="cursor-pointer border-t border-slate-100 align-top hover:bg-slate-50" onClick={() => setSel(f.id)}>
                      <td className="py-1.5 pr-2 font-medium">{f.name}</td>
                      <td className="pr-2 text-slate-500">{f.wire_format}</td>
                      <td className="pr-2">{f.tools.azure}</td>
                      <td className="pr-2">{f.tools.aws}</td>
                      <td>{f.tools.databricks}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 rounded-lg bg-slate-50 p-2 text-xs text-slate-600">
              <b>Three ingestion patterns cover everything:</b> (1) <b>streaming</b> for telemetry (SCADA, AMI events, line sensors) via Kafka-compatible hubs;
              (2) <b>CDC / batch</b> for systems of record (OMS, EAM, GIS, inspections) via Data Factory, Glue/DMS or Fivetran/Lakeflow;
              (3) <b>API pull / file drop</b> for vendors (weather, forecasts, LiDAR) via scheduled functions or Auto Loader. All land raw in Bronze first.
            </p>
          </Card>

          <Card className="mt-4" title="Next feeds for an enterprise roll-out" subtitle="Not modelled here: what each would add and the capability it unlocks">
            <div className="grid grid-cols-1 gap-3 @xl:grid-cols-2 @mid:grid-cols-3">
              {d.extensions.map((x) => (
                <div key={x.name} className="rounded-xl border border-dashed border-slate-300 p-3">
                  <div className="text-sm font-semibold">{x.name}</div>
                  <div className="mt-1 text-xs text-slate-600">{x.adds}</div>
                  <div className="mt-2 text-xs"><span className="font-semibold text-emerald-700">Unlocks:</span> {x.capability}</div>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
