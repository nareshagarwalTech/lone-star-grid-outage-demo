"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/components/AppState";
import { MapPanel } from "@/components/MapPanel";
import { RiskTable } from "@/components/RiskTable";
import { SegmentDrawer } from "@/components/SegmentDrawer";
import { Card, ErrorBox, Kpi, PageHeader, Skeleton } from "@/components/ui";
import { api, fmtNum, fmtPct, modeLabel } from "@/lib/api";
import type { ScoresResponse } from "@/lib/types";

export default function Home() {
  const { version, health, bump } = useApp();
  const [data, setData] = useState<ScoresResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const mode = health?.mode;
  useEffect(() => {
    if (!mode) return;
    api.scores(mode).then((d) => { setData(d); setErr(null); }).catch((e) => setErr(String(e)));
  }, [version, mode]);

  const s = data?.summary;
  return (
    <div>
      <PageHeader about={mode?.startsWith("storm:") ? modeLabel(mode) : "Every line, scored"} title="Live Grid Map"
        subtitle="Every segment is scored by the trained LightGBM champion + isotonic calibrator. Click a segment for its calibrated probability and TreeSHAP explanation."
        right={data && <span className="text-xs text-slate-500">Showing <b>{modeLabel(data.mode)}</b> scores</span>} />
      {err && <ErrorBox error={err} onRetry={bump} />}
      <div className="mb-4 grid grid-cols-2 gap-3 [&>:last-child]:col-span-2 @3xl:grid-cols-5 @3xl:[&>:last-child]:col-span-1">
        {s ? (
          <>
            <Kpi label="Segments scored" value={fmtNum(s.scored)} hint="8 substations · 40 feeders" />
            <Kpi label="Critical" value={fmtNum(s.bands?.Critical)} tone="rose" hint="≥ 45% in 72h" />
            <Kpi label="High" value={fmtNum(s.bands?.High)} tone="amber" hint="25–45%" />
            <Kpi label="Fleet mean risk" value={fmtPct(s.mean_prob, 2)} hint="calibrated 72h probability" />
            <Kpi label="Expected customers at risk" value={fmtNum(s.customers_at_risk)} tone="sky" hint="Σ prob × customers (flagged)" />
          </>
        ) : Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20" spinner={false} />)}
      </div>
      <div className="grid grid-cols-1 gap-4 @wide:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <MapPanel scores={data?.scores ?? []} selected={sel} onSelect={setSel} />
        <Card title="Top 20 risk segments" subtitle="Ranked by calibrated probability — click a row for details">
          {data ? <RiskTable rows={data.scores.slice(0, 20)} onSelect={setSel} selected={sel} /> : <Skeleton className="h-96" label="Loading top-risk segments…" />}
        </Card>
      </div>
      <SegmentDrawer segmentId={sel} onClose={() => setSel(null)} />
    </div>
  );
}
