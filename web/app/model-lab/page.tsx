"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";
import { useApp } from "@/components/AppState";
import { Button, Card, ErrorBox, Kpi, PageHeader, ProgressBar, Skeleton, Spinner, Term, fmtElapsed } from "@/components/ui";
import { ModelRuns } from "@/components/ModelRuns";
import { api, fmtNum, fmtPct, type TrainJob } from "@/lib/api";
import { openHood } from "@/lib/hood";
import type { Metrics, ModelRun } from "@/lib/types";

const CAPACITY = 96;

function ModelCard({ name, kind, m, champion }: { name: string; kind: string; m: Metrics; champion?: boolean }) {
  return (
    <div className={`rounded-xl border-2 p-4 ${champion ? "border-info bg-info-soft/50" : "border-border bg-card"}`}>
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"><Term>{champion ? "Champion" : "Challenger"}</Term></div>
          <div className="text-base font-semibold">{name}</div>
          <div className="text-xs text-muted-foreground">{kind}</div>
        </div>
        {champion && <span className="rounded-full bg-info px-2 py-0.5 text-xs font-semibold text-info-foreground">Active</span>}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-center @md:grid-cols-3">
        {[
          ["PR-AUC", m.pr_auc.toFixed(3)], ["ROC-AUC", m.roc_auc.toFixed(3)], ["Precision@96", fmtPct(m.precision_at_capacity, 0)],
          ["Recall@0.25", fmtPct(m.recall_at_threshold, 0)], ["Brier", m.brier_score.toFixed(4)], ["Base rate, test period", fmtPct(m.base_rate, 1)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg bg-background/80 p-2 ring-1 ring-border">
            <div className="text-[11px] text-muted-foreground"><Term k={k.split(",")[0]}>{k}</Term></div>
            <div className="text-lg font-semibold tabular-nums">{v}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** What the extra complexity of LightGBM buys, in one line. */
function Versus({ a, b }: { a: Metrics; b: Metrics }) {
  const pa = a.precision_at_capacity ?? 0, pb = b.precision_at_capacity ?? 0;
  const same = Math.abs(pa - pb) < 0.02;
  return (
    <p className="mt-3 rounded-lg bg-muted px-4 py-2.5 text-sm text-foreground">
      {same ? <>For the {CAPACITY} lines crews can visit, <b>both models do equally well</b> ({fmtPct(pa, 0)} and {fmtPct(pb, 0)}).</>
        : <>For the {CAPACITY} lines crews can visit, LightGBM finds {fmtPct(pa, 0)} real outages and the simple model {fmtPct(pb, 0)}.</>}
      {" "}LightGBM has the better overall PR-AUC, <b>{a.pr_auc.toFixed(3)}</b> against <b>{b.pr_auc.toFixed(3)}</b>, because it puts storm and quiet days on one scale. Within one day the two are close.
      {a.capacity_dates !== undefined && <> Precision@{CAPACITY} comes from only {a.capacity_dates} dates, all in one storm.</>}
      {" "}<button onClick={() => openHood("days")} className="font-semibold text-info hover:underline">Storm and quiet days</button>
    </p>
  );
}

export default function ModelLab() {
  const { version, toast, setBusy, bump } = useApp();
  const [run, setRun] = useState<ModelRun | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [thrIdx, setThrIdx] = useState(4);
  const [job, setJob] = useState<TrainJob | null>(null);
  useEffect(() => {
    api.run("active").then((x) => { setRun(x); setErr(null); }).catch((e) => setErr(String(e)));
  }, [version]);

  const polling = useRef(false);
  const follow = useCallback(async (job: TrainJob) => {
    // Retrain runs as a background job on the API (minutes on the free-tier server);
    // poll its progress instead of holding one long request open.
    if (polling.current) return;
    polling.current = true;
    try {
      let j = job;
      setJob(j);
      while (j.status === "running") {
        setJob(j);
        const mins = Math.floor((j.elapsed_seconds ?? 0) / 60);
        const secs = Math.round((j.elapsed_seconds ?? 0) % 60);
        setBusy(`Working on the model (${j.progress ?? 0}%, ${mins}:${String(secs).padStart(2, "0")}) · ${j.step ?? "starting"}…`);
        await new Promise((r) => setTimeout(r, 3000));
        try { j = await api.trainStatus(); } catch { /* API busy or waking: keep polling */ }
      }
      if (j.status === "done" && j.result) {
        toast(j.result.action === "activate" ? `${j.result.run_id} is active and every segment was scored again`
          : `${j.result.run_id} is trained. Compare it under Trained models before you switch.`);
        bump();
      } else if (j.status === "error") {
        toast(`The model job failed: ${j.error}`, "error");
      }
    } finally {
      polling.current = false;
      setBusy(null);
      setJob(null);
    }
  }, [setBusy, toast, bump]);

  // If a retrain is already running (page reload, another tab), pick its progress back up.
  useEffect(() => {
    api.trainStatus().then((j) => { if (j.status === "running") void follow(j); }).catch(() => {});
  }, [follow]);

  const retrain = async () => {
    setJob({ status: "running", step: "starting", progress: 0, elapsed_seconds: 0 });
    setBusy("Starting retrain…");
    try {
      await follow(await api.train());
    } catch (e) {
      toast(String(e), "error");
      setBusy(null);
      setJob(null);
    }
  };
  const training = job?.status === "running";
  const activate = async (id: string) => {
    try { await follow(await api.activateModel(id)); } catch (e) { toast(e instanceof Error ? e.message : String(e), "error"); }
  };

  if (err) return <ErrorBox error={err} onRetry={bump} />;
  if (!run) return <Skeleton className="h-96" label="Loading model metrics…" />;
  const curve = run.threshold_curve;
  const pt = curve[Math.min(thrIdx, curve.length - 1)];
  const calib = run.calibration_bins.filter((b) => b.mean_pred !== null).map((b) => ({ pred: b.mean_pred, obs: b.observed, n: b.n }));
  const imp = run.feature_importance.slice(0, 12).map((f) => ({ ...f, gain: Math.round(f.gain) }));
  return (
    <div>
      <PageHeader title="Model Lab & ROI"
        subtitle={`Run ${run.run_id} · ${fmtNum(run.n_rows)} gold training rows (${run.date_start.slice(0, 10)} → ${run.date_end.slice(0, 10)}) · trained in ${run.train_seconds}s · ${run.feature_version}`}
        right={<Button hint="Trains new models on the current data in the background. Takes a few minutes on the hosted demo. The active model keeps working: the new one waits until you make it active." onClick={retrain} loading={training}>{training ? `Retraining… ${job?.progress ?? 0}%` : "Retrain models"}</Button>} />
      {training && (
        <div className="mb-4 rounded-xl border border-info/30 bg-info-soft px-4 py-3" role="status">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm text-info">
            <span className="flex items-center gap-2 font-medium"><Spinner className="h-4 w-4 text-info" /> {job?.step ?? "Starting"}…</span>
            <span className="tabular-nums text-xs text-info">{job?.progress ?? 0}% · {fmtElapsed(Math.round(job?.elapsed_seconds ?? 0))} elapsed</span>
          </div>
          <ProgressBar className="mt-2" value={job?.progress ?? 0} />
          <p className="mt-1.5 text-xs text-info/80">Runs in the background on the API. The other pages keep working while you wait.</p>
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 @mid:grid-cols-2">
        <ModelCard champion name="LightGBM — Segment 72h Risk" kind="LGBMClassifier · scale_pos_weight · monotone constraints · Isotonic calibration" m={run.champion_metrics} />
        <ModelCard name="Logistic Regression baseline" kind="StandardScaler + LogisticRegression · same split & features" m={run.challenger_metrics} />
      </div>
      <Versus a={run.champion_metrics} b={run.challenger_metrics} />
      <ModelRuns busy={training} onActivate={activate} />

      <div className="mt-4 grid grid-cols-1 gap-4 @wide:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Card title="Decision threshold ROI" subtitle="Validation window (chronological 20% hold-out, population-weighted)">
          <div className="flex items-center gap-4">
            <input type="range" aria-label="Threshold" min={0} max={curve.length - 1} value={thrIdx} onChange={(e) => setThrIdx(Number(e.target.value))} className="min-w-0 flex-1 accent-info" />
            <div className="w-28 rounded-lg bg-foreground px-3 py-1.5 text-center text-background">
              <div className="text-[10px] uppercase tracking-wide text-muted-foreground"><Term>Threshold</Term></div>
              <div className="text-xl font-semibold tabular-nums">{pt.threshold.toFixed(2)}</div>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 @2xl:grid-cols-4">
            <Kpi label="Precision" value={fmtPct(pt.precision, 0)} />
            <Kpi label="Recall" value={fmtPct(pt.recall, 0)} />
            <Kpi label="Flagged segs / day" value={fmtNum(pt.flagged_per_day, 1)} tone="amber" />
            <Kpi label="Customers protected / day" value={fmtNum(pt.customers_protected_per_day, 0)} tone="emerald" />
          </div>
          <div className="mt-3 h-44">
            <ResponsiveContainer>
              <LineChart data={curve.map((c) => ({ ...c, precision: c.precision ?? undefined }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="threshold" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 1]} tick={{ fontSize: 11 }} tickFormatter={(v) => `${Math.round(v * 100)}%`} />
                <Tooltip formatter={(v) => (typeof v === "number" ? `${(v * 100).toFixed(1)}%` : String(v))} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="precision" stroke="var(--info)" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="recall" stroke="var(--destructive)" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Calibration (reliability curve)" subtitle={run.champion_metrics.brier_same_rows === undefined ? "Predicted against observed 72h outage rate, on the rows the calibrator was fitted on" : "Predicted against observed 72h outage rate, on dates the calibrator had not seen"}>
          <div className="h-72">
            <ResponsiveContainer>
              <ScatterChart margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="pred" type="number" domain={[0, 1]} tick={{ fontSize: 11 }} tickFormatter={(v) => `${Math.round(v * 100)}%`} name="Predicted" />
                <YAxis dataKey="obs" type="number" domain={[0, 1]} tick={{ fontSize: 11 }} tickFormatter={(v) => `${Math.round(v * 100)}%`} name="Observed" />
                <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 1, y: 1 }]} stroke="var(--input)" strokeDasharray="4 4" ifOverflow="extendDomain" />
                <Tooltip cursor={{ strokeDasharray: "3 3" }} content={({ active, payload }) => {
                  const d = active && payload?.[0]?.payload as { pred: number; obs: number; n: number } | undefined;
                  if (!d) return null;
                  return (
                    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-sm">
                      <div className="font-semibold">Calibration bin · {d.n.toLocaleString()} segment-days</div>
                      <div>Predicted (mean in bin): <b>{(d.pred * 100).toFixed(1)}%</b></div>
                      <div>Observed outage rate: <b>{(d.obs * 100).toFixed(1)}%</b></div>
                      <div className="mt-0.5 text-muted-foreground">Closer to the dashed line = better calibrated</div>
                    </div>
                  );
                }} />
                <Scatter data={calib} fill="var(--info)" isAnimationActive={false} />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 @mid:grid-cols-2 @wide:grid-cols-3 @mid:@max-wide:[&>:last-child]:col-span-2">
        <Card title="Leave-One-Storm-Out backtest" subtitle="Each historical storm held out; model trained on the rest">
          <div className="scroll-x"><table className="@max-wide:min-w-[22rem] w-full text-sm tabular-nums">
            <thead className="text-left text-xs uppercase text-muted-foreground"><tr><th className="py-1"><Term k="Held-out storm">Storm</Term></th><th className="text-right"><Term align="right">PR-AUC</Term></th><th className="text-right"><Term align="right">ROC</Term></th><th className="text-right"><Term align="right">P@96</Term></th><th className="text-right"><Term align="right">Base</Term></th></tr></thead>
            <tbody>
              {run.loso.map((l) => (
                <tr key={l.storm_id} className="border-t border-border">
                  <td className="py-1.5 font-medium">{l.storm_id}</td>
                  <td className="text-right">{l.pr_auc.toFixed(3)}</td>
                  <td className="text-right">{l.roc_auc.toFixed(3)}</td>
                  <td className="text-right">{fmtPct(l.precision_at_capacity, 0)}</td>
                  <td className="text-right text-muted-foreground">{fmtPct(l.base_rate, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <p className="mt-2 text-xs text-muted-foreground">H1 squall line · H2 tropical rain · H3 Gulf tropical system</p>
        </Card>
        <Card title="Secondary & fallback models">
          <div className="space-y-3 text-sm">
            <div>
              <div className="font-semibold">Momentary escalation (event-level LightGBM)</div>
              <div className="text-xs text-muted-foreground">P(momentary → sustained outage within 24h) · {fmtNum(run.escalation_metrics.n_events)} events</div>
              <div className="mt-1 flex flex-wrap gap-x-4 tabular-nums"><span>PR-AUC <b>{run.escalation_metrics.pr_auc.toFixed(3)}</b></span><span>ROC <b>{run.escalation_metrics.roc_auc.toFixed(3)}</b></span><span>Base <b>{fmtPct(run.escalation_metrics.base_rate)}</b></span></div>
            </div>
            <div className="border-t border-border pt-3">
              <div className="font-semibold">No-weather fallback (segment_risk_no_weather)</div>
              <div className="text-xs text-muted-foreground">Excludes forecast_* and soil_saturation — used if the weather feed fails</div>
              <div className="mt-1 flex flex-wrap gap-x-4 tabular-nums"><span>PR-AUC <b>{run.no_weather_metrics.pr_auc.toFixed(3)}</b></span><span>ROC <b>{run.no_weather_metrics.roc_auc.toFixed(3)}</b></span></div>
            </div>
          </div>
        </Card>
        <Card title="Feature importance (gain)" subtitle="Champion LightGBM">
          <div className="h-96">
            <ResponsiveContainer>
              <BarChart data={imp} layout="vertical" margin={{ left: 10 }}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="label" width={150} interval={0} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="gain" fill="var(--info)" radius={[0, 3, 3, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
      <Card className="mt-4" title="Feature registry (single source of truth)" subtitle="Every feature with its point-in-time rule — features for date t only use events strictly before t">
        <div className="grid grid-cols-1 gap-x-6 text-xs @wide:grid-cols-2">
          {run.features.map((f) => (
            <div key={f.name} className="flex flex-wrap justify-between gap-x-2 border-b border-border py-1">
              <span><span className="font-mono">{f.name}</span> <span className="text-muted-foreground">· {f.group}</span></span>
              <span className="text-right text-muted-foreground">{f.pit_rule}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
