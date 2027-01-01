"use client";

import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useApp } from "@/components/AppState";
import { Button, Card, ErrorBox, Kpi, PageHeader, Skeleton, Term } from "@/components/ui";
import { api, fmtPct } from "@/lib/api";
import type { DriftReport, Metrics } from "@/lib/types";

const STATUS: Record<string, string> = {
  green: "bg-success-soft text-success ring-success/30",
  amber: "bg-warning-soft text-warning ring-warning/30",
  red: "bg-destructive-soft text-destructive ring-destructive/30",
  expected: "bg-info-soft text-info ring-info/30",
};

/** What the monitor advises. Only a shift in the scores themselves, with no known cause, asks for a retrain. */
const ADVICE: Record<DriftReport["advice"], { title: string; text: string; box: string; tone: string }> = {
  stable: { title: "No retrain needed", text: "The scores still look like the training scores.", box: "border-success/30 bg-success-soft", tone: "text-success" },
  expected_storm: { title: "Expected: storm scoring", text: "The scores moved because a storm is loaded. This is not a reason to retrain.", box: "border-info/30 bg-info-soft", tone: "text-info" },
  expected_fallback: { title: "Expected: weather feed down", text: "The no-weather model is scoring. Restore the feed, do not retrain.", box: "border-warning/30 bg-warning-soft", tone: "text-warning" },
  retrain: { title: "Look into retraining", text: "The scores moved with no storm and no outage to explain it. A person decides.", box: "border-destructive bg-destructive-soft", tone: "text-destructive" },
};

function ChampChall({ champ, chall }: { champ: Metrics; chall: Metrics }) {
  const rows: [string, keyof Metrics, (v: number | null) => string, boolean][] = [
    ["PR-AUC (validation)", "pr_auc", (v) => (v ?? 0).toFixed(3), true],
    ["ROC-AUC", "roc_auc", (v) => (v ?? 0).toFixed(3), true],
    ["Precision @ patrol capacity", "precision_at_capacity", (v) => fmtPct(v, 1), true],
    ["Recall @ threshold", "recall_at_threshold", (v) => fmtPct(v, 1), true],
    ["Brier score (lower is better)", "brier_score", (v) => (v ?? 0).toFixed(4), false],
  ];
  return (
    <div className="scroll-x"><table className="@max-wide:min-w-[28rem] w-full text-sm tabular-nums">
      <thead className="text-left text-xs uppercase text-muted-foreground">
        <tr><th className="py-1"><Term>Metric</Term></th><th className="text-right"><Term k="Champion">Champion · LightGBM</Term></th><th className="text-right"><Term k="Challenger">Challenger · LogReg</Term></th></tr>
      </thead>
      <tbody>
        {rows.map(([label, k, f, higher]) => {
          const a = champ[k] as number | null, b = chall[k] as number | null;
          const champWins = a !== null && b !== null && (higher ? a >= b : a <= b);
          return (
            <tr key={k} className="border-t border-border">
              <td className="py-1.5"><Term>{label}</Term></td>
              <td className={`text-right ${champWins ? "font-semibold text-success" : ""}`}>{f(a)}</td>
              <td className={`text-right ${!champWins ? "font-semibold text-success" : ""}`}>{f(b)}</td>
            </tr>
          );
        })}
      </tbody>
    </table></div>
  );
}

function Toggle({ title, desc, on, onLabel, offLabel, busy, onClick }: {
  title: string; desc: string; on: boolean; onLabel: string; offLabel: string; busy: boolean; onClick: () => void;
}) {
  return (
    <div className={`rounded-xl border-2 p-4 ${on ? "border-warning bg-warning-soft" : "border-border bg-card"}`}>
      <div className="flex items-start justify-between gap-3 @max-xs:flex-wrap">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <div className="text-sm font-semibold"><Term>{title}</Term></div>
          <div className="mt-0.5 text-xs text-muted-foreground">{desc}</div>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${on ? "bg-warning text-warning-foreground" : "bg-success-soft text-success"}`}>
          {on ? "FAILED" : "HEALTHY"}
        </span>
      </div>
      <Button className="mt-3" variant={on ? "secondary" : "danger"} loading={busy} onClick={onClick}>
        {busy ? "Rescoring…" : on ? offLabel : onLabel}
      </Button>
    </div>
  );
}

export default function Drift() {
  const { version, bump, toast, refresh } = useApp();
  const [d, setD] = useState<DriftReport | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    api.drift().then((r) => { setD(r); setErr(null); }).catch((e) => setErr(String(e instanceof Error ? e.message : e)));
  }, [version]);

  const toggle = async (kind: "weather" | "gis") => {
    if (!d) return;
    setBusy(kind);
    try {
      if (kind === "weather") {
        await api.weatherFeed(!d.weather_degraded);
        toast(d.weather_degraded ? "Weather feed restored · champion model rescored" : "Weather feed killed · no-weather fallback model active", d.weather_degraded ? "success" : "info");
      } else {
        await api.gisConnectivity(!d.gis_corrupted);
        toast(d.gis_corrupted ? "GIS connectivity restored · all segments rescored" : "GIS corrupted · 40 segments UNSCORED and excluded from patrol", d.gis_corrupted ? "success" : "info");
      }
      await refresh();
      bump();
    } catch (e) {
      toast(String(e instanceof Error ? e.message : e), "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <PageHeader title="Drift & Resilience"
        subtitle="Feature PSI and KS tests against the training baseline, score-distribution shift, the real Champion vs. Challenger comparison, and failure-mode drills." />
      {err && <ErrorBox error={err} onRetry={bump} />}
      {!d ? <Skeleton className="h-96" label="Computing drift report…" /> : (
        <>
          <div className="mb-4 grid grid-cols-1 gap-3 @2xs:grid-cols-2 @3xl:grid-cols-4">
            <Kpi label="Scoring population" value={d.mode === "normal" ? "Normal day" : d.mode.replace("storm:", "Storm ").replace(/ (\w)/, (m) => m.toUpperCase())} hint={`${d.current.rows.toLocaleString()} segments vs ${d.baseline.rows.toLocaleString()} training rows`} />
            <Kpi label="Features to watch (PSI > 0.2)" value={String(d.retraining_drivers.length)} hint={`of ${d.features.length}, not counting weather and season`} />
            <Kpi label="Score PSI" value={d.score_shift.psi.toFixed(3)} hint={`mean ${fmtPct(d.score_shift.baseline_mean, 1)} → ${fmtPct(d.score_shift.current_mean, 1)}`} />
            <div className={`rounded-xl border-2 p-4 ${ADVICE[d.advice].box}`}>
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"><Term>Retraining monitor</Term></div>
              <div className={`mt-1 text-lg font-bold [overflow-wrap:anywhere] @max-md:text-base ${ADVICE[d.advice].tone}`}>{ADVICE[d.advice].title}</div>
              <div className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{ADVICE[d.advice].text}</div>
            </div>
          </div>

          <div className="mb-4 rounded-lg border border-info/30 bg-info-soft px-4 py-2 text-xs text-info">
            One day has one forecast per zone and one season, so <b>weather and season features always differ from two years of training days</b>.
            They are marked “expected” and do not count. The advice follows the shift in the scores (score PSI above {d.thresholds.red}).
            {d.retraining_drivers.length > 0 && <> Worth watching: {d.features.filter((f) => d.retraining_drivers.includes(f.feature)).map((f) => f.label).join(", ")}.</>}
          </div>

          <div className="grid grid-cols-1 gap-4 @wide:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <Card title="Feature drift vs training baseline" subtitle={`PSI: green ≤ ${d.thresholds.amber} · amber ≤ ${d.thresholds.red} · red > ${d.thresholds.red}. KS on a ${"6,000"}-row weighted baseline sample.`}>
              <div className="scroll-x max-h-[460px] overflow-y-auto">
                <table className="@max-wide:min-w-[32rem] w-full text-xs tabular-nums [&_td+td]:pl-3 [&_th+th]:pl-3">
                  <thead className="sticky top-0 bg-card text-left uppercase text-muted-foreground">
                    <tr><th className="py-1"><Term>Feature</Term></th><th><Term>Group</Term></th><th className="text-right"><Term align="right">Baseline avg</Term></th><th className="text-right"><Term align="right">Current avg</Term></th><th className="text-right"><Term align="right">PSI</Term></th><th className="text-right"><Term align="right">KS</Term></th><th className="pl-3"><Term k="Drift status">Status</Term></th></tr>
                  </thead>
                  <tbody>
                    {d.features.map((f) => (
                      <tr key={f.feature} className="border-t border-border">
                        <td className="py-1 font-medium" title={f.feature}>{f.label}</td>
                        <td className="text-muted-foreground">{f.group}</td>
                        <td className="text-right">{f.baseline_mean}</td>
                        <td className="text-right">{f.current_mean}</td>
                        <td className="text-right font-semibold">{f.psi.toFixed(3)}</td>
                        <td className="text-right">{f.ks_stat.toFixed(3)}</td>
                        <td className="pl-3"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ring-1 ${STATUS[f.status]}`}>{f.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
            <div className="space-y-4">
              <Card title="Score distribution shift" subtitle="Champion calibrated probability: training baseline vs current scores (share of segments)">
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={d.score_shift.histogram}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="bin" tick={{ fontSize: 11 }} />
                      <YAxis tickFormatter={(v) => `${Math.round(v * 100)}%`} tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v) => `${(Number(v) * 100).toFixed(1)}%`} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="baseline" name="Training baseline" fill="var(--input)" isAnimationActive={false} />
                      <Bar dataKey="current" name="Current" fill="var(--info)" isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>
              <Card title="Champion vs Challenger" subtitle={`Same split and features · model ${d.model_version}`}>
                <ChampChall champ={d.champion} chall={d.challenger} />
              </Card>
            </div>
          </div>

          <Card className="mt-4" title="Failure-mode drills" subtitle="Each toggle rescores every active mode and writes an audit entry. The system degrades safely and never guesses.">
            <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2">
              <Toggle title="Kill weather feed" on={d.weather_degraded} busy={busy === "weather"}
                desc="Scoring switches to segment_risk_no_weather (no forecast or soil features). Scores are tagged degraded_no_weather and a DEGRADED banner shows on every screen."
                onLabel="Kill Weather Feed" offLabel="Restore Weather Feed" onClick={() => toggle("weather")} />
              <Toggle title="Corrupt GIS connectivity" on={d.gis_corrupted} busy={busy === "gis"}
                desc={`Detaches 40 seeded segments from their feeders. They become "UNSCORED — Connectivity Unknown" and are left out of patrol ranking.${d.gis_corrupted ? ` ${d.detached_segments} detached now.` : ""}`}
                onLabel="Corrupt GIS Connectivity" offLabel="Restore GIS & Rescore" onClick={() => toggle("gis")} />
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
