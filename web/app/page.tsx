"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useApp } from "@/components/AppState";
import { MapPanel } from "@/components/MapPanel";
import { RiskTable } from "@/components/RiskTable";
import { SegmentDrawer } from "@/components/SegmentDrawer";
import { Card, ErrorBox, Kpi, PageHeader, Skeleton } from "@/components/ui";
import { api, fmtNum, fmtPct, modeLabel } from "@/lib/api";
import { explain } from "@/lib/glossary";
import type { ScoresResponse } from "@/lib/types";

export default function Home() {
  const { version, health, bump, plain } = useApp();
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
      <PageHeader title="Live Grid Map"
        subtitle="Every segment is scored by the trained LightGBM champion + isotonic calibrator. Click a segment for its calibrated probability and TreeSHAP explanation."
        right={data && <span className="text-xs text-muted-foreground">Showing <b>{modeLabel(data.mode)}</b> scores</span>} />
      {err && <ErrorBox error={err} onRetry={bump} />}
      <div className="mb-4 grid grid-cols-2 gap-3 [&>:last-child]:col-span-2 @3xl:grid-cols-5 @3xl:[&>:last-child]:col-span-1">
        {s ? (
          <>
            <Kpi label="Segments scored" value={fmtNum(s.scored)} hint={plain ? "1 segment = 1 section of line" : "8 substations · 40 feeders"} />
            <Kpi label="Critical" value={fmtNum(s.bands?.Critical)} tone="rose" hint={plain ? "45% chance or more" : "≥ 45% in 72h"} />
            <Kpi label="High" value={fmtNum(s.bands?.High)} tone="amber" hint={plain ? "25% to 45% chance" : "25–45%"} />
            <Kpi label={plain ? "Average risk" : "Fleet mean risk"} tip={explain("Fleet mean risk")?.what} value={fmtPct(s.mean_prob, plain ? 1 : 2)} hint={plain ? "across all lines, next 72 hours" : "calibrated 72h probability"} />
            <Kpi label="Expected customers at risk" value={fmtNum(s.customers_at_risk)} tone="sky" hint={plain ? "chance × customers, flagged lines" : "Σ prob × customers (flagged)"} />
          </>
        ) : Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20" spinner={false} />)}
      </div>
      {mode === "normal" && s && s.flagged < 20 && (
        <p className="mb-4 text-sm text-muted-foreground">On a calm day almost every line is green. <Link href="/storm" className="font-medium text-info underline">Trigger a storm</Link> to see the map change.</p>
      )}
      <div className="grid grid-cols-1 gap-4 @wide:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <MapPanel scores={data?.scores ?? []} selected={sel} onSelect={setSel} />
        <Card title="Top 20 risk segments" subtitle={plain ? "Highest chance of an outage first. Click a row to see why." : "Ranked by calibrated probability. Click a row for details."}>
          {data ? <RiskTable rows={data.scores.slice(0, 20)} onSelect={setSel} selected={sel} /> : <Skeleton className="h-96" label="Loading top-risk segments…" />}
        </Card>
      </div>
      <SegmentDrawer segmentId={sel} onClose={() => setSel(null)} />
    </div>
  );
}
