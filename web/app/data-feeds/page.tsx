"use client";

import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/components/AppState";
import { Card, ErrorBox, Kpi, PageHeader, Skeleton } from "@/components/ui";
import { api, fmtNum } from "@/lib/api";
import type { Feed, FeedCatalog } from "@/lib/types";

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

function FeedDetail({ f }: { f: Feed }) {
  return (
    <div className="grid grid-cols-2 gap-4">
      <div>
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">In this demo</div>
        <p className="mt-1 text-sm text-slate-700">{f.demo}</p>
        <p className="mt-2 rounded-lg bg-slate-50 p-2 text-sm text-slate-700"><b>Why it matters:</b> {f.role}</p>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg border border-slate-200 p-2"><div className="text-lg font-bold tabular-nums">{fmtNum(f.bronze_rows)}</div><div className="text-[11px] text-slate-500">Bronze rows</div></div>
          <div className="rounded-lg border border-slate-200 p-2"><div className={`text-lg font-bold tabular-nums ${f.quarantined ? "text-rose-600" : "text-emerald-600"}`}>{f.quarantined}</div><div className="text-[11px] text-slate-500">Quarantined</div></div>
          <div className="rounded-lg border border-slate-200 p-2"><div className="text-lg font-bold tabular-nums">{f.features.length}</div><div className="text-[11px] text-slate-500">Model features</div></div>
        </div>
        {f.quarantine_reasons.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {f.quarantine_reasons.map((q) => <span key={q.reason_code} className="rounded bg-rose-50 px-1.5 py-0.5 font-mono text-[11px] text-rose-700 ring-1 ring-rose-200">{q.reason_code} × {q.n}</span>)}
          </div>
        )}
        <div className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Raw fields</div>
        <div className="mt-1 flex flex-wrap gap-1">{f.fields.map((x) => <span key={x} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px]">{x}</span>)}</div>
        <div className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Model features (point-in-time rule)</div>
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
      </div>
      <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-indigo-700">In a real utility</div>
        <dl className="mt-2 space-y-2 text-sm">
          {ENT_ROWS.map(([k, label]) => (
            <div key={k}><dt className="text-[11px] font-semibold uppercase text-slate-500">{label}</dt><dd className="text-slate-800">{f.enterprise[k]}</dd></div>
          ))}
        </dl>
      </div>
    </div>
  );
}

export default function DataFeeds() {
  const { version } = useApp();
  const [d, setD] = useState<FeedCatalog | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sel, setSel] = useState("lidar");
  useEffect(() => {
    api.feeds().then(setD).catch((e) => setErr(String(e instanceof Error ? e.message : e)));
  }, [version]);
  const cur = useMemo(() => d?.feeds.find((f) => f.id === sel) ?? d?.feeds[0], [d, sel]);
  const totals = useMemo(() => d && {
    rows: d.feeds.filter((f) => f.id !== "gis").reduce((a, f) => a + f.bronze_rows, 0),
    q: d.feeds.reduce((a, f) => a + f.quarantined, 0),
  }, [d]);

  return (
    <div>
      <PageHeader step="Explain · Inputs" title="Data Feeds"
        subtitle="Every input the model uses: what it is here, which features it drives, live row and quarantine counts, and how a real utility would source, ingest and govern it." />
      {err && <ErrorBox error={err} />}
      {!d || !cur || !totals ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-4 grid grid-cols-4 gap-3">
            <Kpi label="Input feeds" value={String(d.feeds.length)} hint="3 new: LiDAR, line sensors, poles" />
            <Kpi label="Raw rows ingested" value={fmtNum(totals.rows)} hint="Bronze, as delivered" />
            <Kpi label="Rows quarantined" value={String(totals.q)} hint="with reason codes, never dropped" tone="rose" />
            <Kpi label="Model features covered" value={`${d.feature_coverage.covered}/${d.feature_coverage.total}`} hint="every feature traces to a feed" tone="emerald" />
          </div>
          <div className="grid grid-cols-[300px_minmax(0,1fr)] gap-4">
            <Card title="Feeds" subtitle="Click a feed">
              <div className="space-y-1">
                {d.feeds.map((f) => (
                  <button key={f.id} onClick={() => setSel(f.id)}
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
            <Card title={cur.name} subtitle={`Bronze table: ${cur.bronze}`}>
              <FeedDetail f={cur} />
            </Card>
          </div>

          <Card className="mt-4" title="Feed → feature → model map" subtitle="Which feed feeds which model feature">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-left uppercase text-slate-500"><tr><th className="py-1">Feed</th><th>Latency (enterprise)</th><th>Features</th></tr></thead>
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

          <Card className="mt-4" title="Next feeds for an enterprise roll-out" subtitle="Not modelled here: what each would add and the capability it unlocks">
            <div className="grid grid-cols-3 gap-3">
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
