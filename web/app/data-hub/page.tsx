"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useApp } from "@/components/AppState";
import { Button, Card, ErrorBox, PageHeader, Refreshing, Skeleton, Term } from "@/components/ui";
import { api, fmtNum } from "@/lib/api";
import { explain } from "@/lib/glossary";
import { TABLE } from "@/lib/hubTables";
import { pageLabel } from "@/lib/nav";
import type { HubTables } from "@/lib/types";

const TIER_STYLE: Record<string, string> = {
  bronze: "border-warning/30 bg-warning-soft/60",
  silver: "border-border bg-muted",
  gold: "border-warning bg-warning-soft/70",
};
const TIER_DESC: Record<string, string> = {
  bronze: "Append-only raw payloads + ingested_at, source_system. No cleaning.",
  silver: "Deduped, conformed, connectivity-resolved. Invalid rows quarantined with reason codes.",
  gold: "Strict point-in-time features (events < t). Forecast-only weather for scoring.",
};
const TIER_PLAIN: Record<string, string> = {
  bronze: "Raw. Everything is stored exactly as it arrived, mistakes included.",
  silver: "Clean. Duplicates and impossible values are set aside with a reason.",
  gold: "Ready for the model. Clean data turned into facts about each line.",
};
export default function DataHub() {
  const { version, toast, setBusy, bump, plain } = useApp();
  const [t, setT] = useState<HubTables | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sample, setSample] = useState<{ columns: string[]; rows: Record<string, unknown>[] } | null>(null);
  const [pick, setPick] = useState({ tier: "silver", table: "silver_quarantine" });

  useEffect(() => {
    api.hubTables().then((x) => { setT(x); setErr(null); }).catch((e) => setErr(String(e)));
  }, [version]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSample(null);
    api.hubSample(pick.tier, pick.table, 25).then(setSample).catch(() => setSample({ columns: [], rows: [] }));
  }, [pick, version]);

  const sampleBox = useRef<HTMLDivElement>(null);
  const choose = (tier: string, table: string) => {
    setPick({ tier, table });
    sampleBox.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const [rebuilding, setRebuilding] = useState(false);
  const rebuild = async () => {
    setRebuilding(true);
    setBusy("Rebuilding Bronze → Silver → Gold…");
    try {
      const r = (await api.hubRebuild()) as { seconds: number };
      toast(`Hub rebuilt idempotently in ${r.seconds}s — counts unchanged`);
      bump();
    } catch (e) {
      toast(String(e), "error");
    } finally {
      setBusy(null);
      setRebuilding(false);
    }
  };

  const q = (reason: string, feed = "") => t?.quarantine.filter((x) => x.reason_code === reason && x.source_table.includes(feed)).reduce((a, b) => a + b.n, 0) ?? 0;
  const m = Object.fromEntries((t?.seed_manifest ?? []).map((x) => [x.defect, x.injected]));
  const totalQ = t?.quarantine.reduce((a, b) => a + b.n, 0) ?? 0;

  return (
    <div>
      <PageHeader title="Reliability Data Hub"
        subtitle="DuckDB medallion hub. Every seeded data defect is caught in Silver with a reason code — nothing is silently dropped."
        right={<Button hint="Runs all three layers again from the raw data. Counts stay the same, because the same input always gives the same output." onClick={rebuild} loading={rebuilding}>{rebuilding ? "Rebuilding hub…" : plain ? "Run the three layers again" : "Rebuild hub (idempotent)"}</Button>} />
      {err && <ErrorBox error={err} onRetry={bump} />}
      {!t ? <Skeleton className="h-64" label="Loading Bronze / Silver / Gold tables…" /> : (
        <Refreshing active={rebuilding} label="Rebuilding Bronze → Silver → Gold…">
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">Click a table to see its rows. All of them are kept in one DuckDB database file on the server.</p>
          <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-3">
            {(["bronze", "silver", "gold"] as const).map((tier) => (
              <div key={tier} className={`rounded-xl border-2 p-4 ${TIER_STYLE[tier]}`}>
                <div className="flex items-baseline justify-between">
                  <h2 className="text-sm font-bold uppercase tracking-wider"><Term k={tier[0].toUpperCase() + tier.slice(1)}>{tier}</Term></h2>
                  <span className="text-xs text-muted-foreground">{tier === "bronze" ? "→" : tier === "silver" ? "→" : ""}</span>
                </div>
                <p className="mb-2 mt-1 text-xs text-muted-foreground">{(plain ? TIER_PLAIN : TIER_DESC)[tier]}</p>
                {t.tables.filter((x) => x.tier === tier).map((x) => (
                  <button key={x.table} onClick={() => choose(tier, x.table)} aria-pressed={pick.table === x.table}
                    className={`flex w-full justify-between gap-2 rounded px-2 py-1 pointer-coarse:py-2 text-left text-xs hover:bg-card ${pick.table === x.table ? "bg-card font-semibold ring-1 ring-info" : ""}`}>
                    <span className="min-w-0 break-words">{TABLE[x.table] ? <>{TABLE[x.table].name} <span className="block font-mono text-[11px] font-normal text-muted-foreground">{x.table}</span></> : <span className="font-mono">{x.table}</span>}</span>
                    <span className="tabular-nums">{fmtNum(x.rows)}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div ref={sampleBox} className="scroll-mt-20 max-lg:scroll-mt-28">
          <Card title={<span><Term>Sample rows</Term> · {TABLE[pick.table]?.name ?? "Table"} <span className="font-mono font-normal text-muted-foreground">{pick.tier}.{pick.table}</span></span>}
            subtitle={<>{TABLE[pick.table]?.holds}{TABLE[pick.table]?.seen && <> Used on <Link href={TABLE[pick.table].seen!} className="font-medium text-info underline">{pageLabel(TABLE[pick.table].seen!)}</Link>.</>} First 25 rows.</>}>
            {!sample ? <Skeleton className="h-40" label="Loading sample rows…" /> : sample.rows.length === 0 ? <div className="text-sm text-muted-foreground">No rows.</div> : (
              <div tabIndex={0} role="region" aria-label="Sample rows" className="scroll-x max-h-64 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted text-left">
                    <tr>{sample.columns.map((c) => <th key={c} className="whitespace-nowrap px-2 py-1 font-mono">{c}</th>)}</tr>
                  </thead>
                  <tbody>
                    {sample.rows.map((r, i) => (
                      <tr key={i} className="border-t border-border">
                        {sample.columns.map((c) => (
                          <td key={c} className="max-w-[220px] truncate whitespace-nowrap px-2 py-1 tabular-nums" title={String(r[c] ?? "")}>
                            {typeof r[c] === "number" ? Number(r[c]).toLocaleString("en-US", { maximumFractionDigits: 3 }) : String(r[c] ?? "")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          </div>
          <div className="grid grid-cols-1 gap-4 @wide:grid-cols-2">
            <Card title={plain ? "Mistakes planted and caught" : "Seeded defects vs. Silver quarantine"} tip={explain("Seeded defects vs. Silver quarantine")?.what} subtitle={`${fmtNum(totalQ)} rows set aside with a reason · each rule checked against what was planted`}>
              <div className="scroll-x"><table className="@max-wide:min-w-[34rem] w-full text-sm">
                <thead className="text-left text-xs uppercase text-muted-foreground">
                  <tr><th className="py-1"><Term>Defect injected in Bronze</Term></th><th className="pr-2 text-right"><Term>Injected</Term></th><th className="pr-2 text-right"><Term>Caught</Term></th><th className="pl-3"><Term>Rule / reason code</Term></th></tr>
                </thead>
                <tbody className="tabular-nums">
                  {[
                    ["Duplicate outage records", m.oms_duplicates, q("DUPLICATE_NATURAL_KEY", "oms_outages"), "DUPLICATE_NATURAL_KEY"],
                    ["Duplicate line sensor events", m.sensor_duplicates, q("DUPLICATE_NATURAL_KEY", "line_sensor"), "DUPLICATE_NATURAL_KEY"],
                    ["Outages on unknown segments", m.oms_unknown_segment, q("UNKNOWN_SEGMENT", "oms_outages"), "UNKNOWN_SEGMENT"],
                    ["SCADA events on unknown segments", m.scada_unknown_segment, q("UNKNOWN_SEGMENT", "scada"), "UNKNOWN_SEGMENT"],
                    ["Negative outage durations", m.oms_negative_duration, q("NEGATIVE_DURATION"), "NEGATIVE_DURATION"],
                    ["Future timestamps", m.oms_future_timestamp, q("FUTURE_TIMESTAMP"), "FUTURE_TIMESTAMP"],
                    ["Impossible smart meter values", m.ami_out_of_range, q("OUT_OF_RANGE_METRIC", "ami"), "OUT_OF_RANGE_METRIC"],
                    ["Impossible LiDAR values", m.lidar_out_of_range, q("OUT_OF_RANGE_METRIC", "lidar"), "OUT_OF_RANGE_METRIC"],
                    ["Impossible pole test values", m.pole_out_of_range, q("OUT_OF_RANGE_METRIC", "pole"), "OUT_OF_RANGE_METRIC"],
                    ["Late-arriving records", m.oms_late_arrivals, t.late_arrivals, "kept · is_late = true"],
                    ["Unknown cause codes", m.oms_unknown_cause, t.unknown_cause, "kept · conformed"],
                  ].map(([a, inj, got, code]) => (
                    <tr key={String(a)} className="border-t border-border">
                      <td className="py-1.5">{a}</td>
                      <td className="text-right">{fmtNum(inj as number)}</td>
                      <td className={`text-right font-semibold ${(got as number) >= (inj as number) ? "text-success" : "text-destructive"}`}>{fmtNum(got as number)} {(got as number) >= (inj as number) ? "✓" : "missed"}</td>
                      <td className="pl-3 font-mono text-[11px] text-muted-foreground">{code}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </Card>
            <Card title={plain ? "What each cleaning rule did" : "Silver rule metrics"} tip={explain("Silver rule metrics")?.what} subtitle={plain ? "Rows that passed, and rows set aside" : "Pass / quarantine counts per rule"}>
              <div className="scroll-x"><table className="@max-wide:min-w-[34rem] w-full text-sm">
                <thead className="text-left text-xs uppercase text-muted-foreground">
                  <tr><th className="py-1"><Term>Rule</Term></th><th><Term>Source</Term></th><th className="text-right"><Term>Passed</Term></th><th className="text-right"><Term align="right">Quarantined</Term></th></tr>
                </thead>
                <tbody className="tabular-nums">
                  {t.rule_metrics.map((r) => (
                    <tr key={r.rule} className="border-t border-border">
                      <td className="py-1.5 font-mono text-xs">{r.rule}</td>
                      <td className="text-xs text-muted-foreground">{r.source_table}</td>
                      <td className="text-right">{fmtNum(r.passed)}</td>
                      <td className={`text-right ${r.quarantined ? "font-semibold text-destructive" : "text-muted-foreground"}`}>{fmtNum(r.quarantined)}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                {t.cause_mix.map((c) => (
                  <span key={c.cause_code} className="rounded-full bg-muted px-2 py-0.5">{c.cause_code} <b className="tabular-nums">{fmtNum(c.n)}</b></span>
                ))}
              </div>
            </Card>
          </div>
        </div>
        </Refreshing>
      )}
    </div>
  );
}
