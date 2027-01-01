"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { revealIfStacked } from "@/lib/layout";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, ReferenceLine } from "recharts";
import { useApp } from "@/components/AppState";
import { Card, ErrorBox, LearnNote, PageHeader, Skeleton, Term } from "@/components/ui";
import { api, fmtNum, fmtPct } from "@/lib/api";
import type { TrainingOverview } from "@/lib/types";

type O = TrainingOverview;
interface Step { id: string; title: string; short: string; body: (o: O) => React.ReactNode; enterprise: string; href?: string }

const Fact = ({ k, v }: { k: string; v: React.ReactNode }) => (
  <div className="rounded-lg border border-border bg-card px-3 py-2"><div className="text-[11px] uppercase text-muted-foreground"><Term>{k}</Term></div><div className="text-lg font-bold tabular-nums">{v}</div></div>
);

const STEPS: Step[] = [
  {
    id: "label", title: "Define the question (label)", short: "Will this segment have a sustained outage in the next 72 hours?",
    body: (o) => (
      <>
        <p>Every training row is one <b>segment on one day</b>. The label is <b>1</b> if the OMS shows a sustained outage on that segment in the
          following 72 hours <span className="font-mono text-xs">[t, t+3 days)</span>, else <b>0</b>. Outages are rare, so the classes are imbalanced.</p>
        <div className="mt-3 grid grid-cols-1 gap-2 @xl:grid-cols-3">
          <Fact k="Positive rows" v={fmtNum(o.data.positives)} /><Fact k="72h outage rate, all history" v={fmtPct(o.data.population_rate, 1)} /><Fact k="Rate in sampled training set" v={fmtPct(o.data.base_rate, 1)} />
        </div>
      </>
    ),
    enterprise: "Labels are finalised only after the 72h window closes and late OMS records arrive; momentaries and planned outages are excluded by rule.",
  },
  {
    id: "features", title: "Build point-in-time features", short: "Only use what was known before day t.",
    body: (o) => (
      <>
        <p>{o.features.total} features from 13 feeds, each defined once in a registry with its <b>point-in-time rule</b>. For day t, counts use the
          half-open window <span className="font-mono text-xs">[t-w, t)</span>, so nothing from day t or later can leak in. Weather enters only as the
          <b> forecast issued at t</b>, never the weather that actually happened.</p>
        <div className="mt-3 grid grid-cols-1 gap-2 text-xs @xl:grid-cols-2">
          {Object.entries(o.features.groups).map(([g, fs]) => (
            <div key={g} className="rounded-lg bg-muted p-2"><div className="font-semibold capitalize">{g} · {fs.length}</div><div className="text-muted-foreground">{fs.join(", ")}</div></div>
          ))}
        </div>
      </>
    ),
    enterprise: "Features are computed once in Gold and published to a feature store (offline for training, online for scoring) so training and serving can't drift apart.",
    href: "/data-feeds",
  },
  {
    id: "sample", title: "Assemble the training set", short: "Storm days in full, quiet days sampled and re-weighted.",
    body: (o) => (
      <>
        <p>Two years × 1,200 segments would be ~870k rows, mostly quiet. We keep <b>every storm-window row and every positive</b>, sample
          <b> {Math.round(o.data.quiet_sample_rate * 100)}%</b> of quiet rows every 3 days, and give sampled rows a weight of
          <b> {(1 / o.data.quiet_sample_rate).toFixed(1)}×</b> so the model and the calibrator still see the true population.</p>
        <div className="mt-3 grid grid-cols-1 gap-2 @xl:grid-cols-3">
          <Fact k="Training rows" v={fmtNum(o.data.rows)} /><Fact k="Storm-window rows" v={fmtNum(o.data.storm_rows)} /><Fact k="Window" v={`${o.data.date_start.slice(0, 7)} → ${o.data.date_end.slice(0, 7)}`} />
        </div>
      </>
    ),
    enterprise: "Same recipe on Spark: stratified sampling in Databricks / Synapse / EMR, with the sampling rate stored in the run metadata.",
  },
  {
    id: "split", title: "Split by time + guard against leakage", short: "Train on the past, validate on the future.",
    body: (o) => (
      <>
        <p>No random shuffling: rows before <b>{o.data.cut_date}</b> train the model, later rows validate it, just like real life. A
          <b> leakage guard</b> refuses any scoring frame containing observed-weather columns, and an automated test mutates future data to
          prove features don&apos;t move.</p>
        <div className="mt-3">
          <div className="flex h-8 overflow-hidden rounded-lg text-[11px] font-semibold text-background">
            <div className="flex items-center justify-center bg-primary" style={{ width: `${(o.data.train_rows / o.data.rows) * 100}%` }}>Train · {fmtNum(o.data.train_rows)} rows · {fmtNum(o.data.train_positives)} pos</div>
            <div className="flex items-center justify-center bg-warning" style={{ width: `${(o.data.val_rows / o.data.rows) * 100}%` }}>Validate · {fmtNum(o.data.val_rows)}</div>
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-muted-foreground"><span>{o.data.date_start}</span><span>cut {o.data.cut_date}</span><span>{o.data.date_end}</span></div>
        </div>
      </>
    ),
    enterprise: "Leakage and point-in-time tests run in CI before any training job; a failed test blocks the pipeline.",
  },
  {
    id: "models", title: "Train champion vs challenger", short: "LightGBM against a simple, auditable baseline.",
    body: (o) => (
      <>
        <p><b>Champion:</b> LightGBM gradient-boosted trees with <b>monotone constraints</b>, so more wind, more momentaries or less clearance can
          never lower risk. <b>Challenger:</b> scaled logistic regression on the identical split, so the gain from complexity is visible.
          A <b>no-weather</b> fallback is trained too, for when the weather feed fails.</p>
        <div className="mt-3 grid grid-cols-1 gap-2 text-xs @xl:grid-cols-2">
          <div className="rounded-lg bg-success-soft p-2"><b>Always increases risk:</b> {o.features.monotone_up.join(", ")}</div>
          <div className="rounded-lg bg-info-soft p-2"><b>Always decreases risk:</b> {o.features.monotone_down.join(", ")}</div>
        </div>
        {o.hyperparams && (
          <div className="mt-2 flex flex-wrap gap-1 text-[11px]">
            {["n_estimators", "learning_rate", "num_leaves", "min_child_samples", "scale_pos_weight"].filter((k) => k in o.hyperparams!).map((k) => (
              <span key={k} className="rounded bg-muted px-1.5 py-0.5 font-mono">{k}={String(o.hyperparams![k])}</span>
            ))}
          </div>
        )}
      </>
    ),
    enterprise: "Training runs as a pipeline job (Azure ML / SageMaker Pipelines / Databricks Jobs) with MLflow tracking every parameter, metric and artifact.",
    href: "/model-lab",
  },
  {
    id: "calibrate", title: "Calibrate probabilities", short: "So '30%' really means 30 out of 100.",
    body: (o) => (
      <>
        <p>Raw tree scores aren&apos;t probabilities. An <b>isotonic regression</b> fitted on the validation window (with the sampling weights)
          maps them to real frequencies, which is what lets us multiply probability × customers and compare to crew capacity. There are two maps: one from all days, one from ordinary days only. The forecast wind decides which one counts, because with a single map
          ordinary days came out about twice too risky.</p>
        <div className="mt-3 h-48">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={o.calibration.filter((b) => b.mean_pred !== null && b.n > 0)}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="mean_pred" type="number" domain={[0, 1]} tickFormatter={(v) => `${Math.round(v * 100)}%`} tick={{ fontSize: 11 }} />
              <YAxis domain={[0, 1]} tickFormatter={(v) => `${Math.round(v * 100)}%`} tick={{ fontSize: 11 }} />
              <Tooltip formatter={(v) => fmtPct(Number(v), 1)} labelFormatter={(v) => `predicted ${fmtPct(Number(v), 1)}`} />
              <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 1, y: 1 }]} stroke="var(--input)" strokeDasharray="4 4" />
              <Line dataKey="observed" name="Observed" stroke="var(--info)" strokeWidth={2} dot isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="text-center text-[11px] text-muted-foreground">Predicted (x) vs observed outage rate (y). Measured on dates the calibrator had not seen. On the dashed line = perfectly calibrated. Brier score {o.champion.brier_score.toFixed(4)}.</div>
      </>
    ),
    enterprise: "Calibration is re-checked every month on realised outages; drift in calibration triggers a recalibration or retrain.",
  },
  {
    id: "evaluate", title: "Evaluate like operations will use it", short: "PR-AUC, precision at crew capacity, and storm-by-storm backtests.",
    body: (o) => (
      <>
        <p>Accuracy is meaningless when only {fmtPct(o.data.population_rate, 1)} of segment-days have an outage: predicting &quot;never&quot; is {fmtPct(1 - o.data.population_rate, 0)} accurate. We use <b>PR-AUC</b> (ranking quality on rare events),
          <b> precision at patrol capacity</b> (of the 96 segments crews can visit, how many really fail) and <b>Leave-One-Storm-Out</b>:
          retrain without a storm, then predict it.</p>
        <div className="scroll-x"><table className="@max-wide:min-w-[28rem] mt-3 w-full text-xs tabular-nums">
          <thead className="text-left uppercase text-muted-foreground"><tr><th>Model</th><th className="text-right"><Term align="right">PR-AUC</Term></th><th className="text-right"><Term align="right">ROC-AUC</Term></th><th className="text-right"><Term align="right">Prec @ capacity</Term></th><th className="text-right"><Term align="right">Brier</Term></th></tr></thead>
          <tbody>
            {([["Champion · LightGBM", o.champion], ["Challenger · LogReg", o.challenger], ["Fallback · no weather", o.no_weather]] as const).map(([n, m]) => (
              <tr key={n} className="border-t border-border"><td className="py-1">{n}</td><td className="text-right font-semibold">{m.pr_auc.toFixed(3)}</td><td className="text-right">{m.roc_auc.toFixed(3)}</td><td className="text-right">{fmtPct(m.precision_at_capacity, 1)}</td><td className="text-right">{m.brier_score.toFixed(4)}</td></tr>
            ))}
          </tbody>
        </table></div>
        <div className="mt-3 text-xs font-semibold text-muted-foreground">Leave-One-Storm-Out backtest</div>
        <div className="scroll-x"><table className="@max-wide:min-w-[28rem] mt-1 w-full text-xs tabular-nums">
          <thead className="text-left uppercase text-muted-foreground"><tr><th><Term>Held-out storm</Term></th><th className="text-right"><Term>Rows</Term></th><th className="text-right"><Term>Outages</Term></th><th className="text-right"><Term align="right">PR-AUC</Term></th><th className="text-right"><Term align="right">Prec @ capacity</Term></th></tr></thead>
          <tbody>
            {o.loso.map((l) => (
              <tr key={l.storm_id} className="border-t border-border"><td className="py-1">{l.storm_id}</td><td className="text-right">{fmtNum(l.n)}</td><td className="text-right">{l.positives}</td><td className="text-right font-semibold">{l.pr_auc.toFixed(3)}</td><td className="text-right">{fmtPct(l.precision_at_capacity, 1)}</td></tr>
            ))}
          </tbody>
        </table></div>
      </>
    ),
    enterprise: "This app compares a new model with the active one on PR-AUC and the Brier score, and refuses a worse one. A utility would add a held-out storm, each zone, and a model-risk reviewer who signs off.",
    href: "/model-lab",
  },
  {
    id: "explain", title: "Explain every score", short: "TreeSHAP turns each score into plain-language reasons.",
    body: (o) => (
      <>
        <p><b>TreeSHAP</b> runs directly on the LightGBM booster and splits each prediction into feature contributions, rendered as sentences like
          &quot;Forecast wind gust 66 mph&quot; or &quot;LiDAR: closest vegetation 1.8 ft&quot;. Below: what the model leans on overall.</p>
        <div className="mt-3 h-96">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={o.importance} layout="vertical" margin={{ left: 40 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} />
              <XAxis type="number" hide />
              <YAxis type="category" dataKey="label" width={170} interval={0} tick={{ fontSize: 11 }} />
              <Tooltip formatter={(v) => fmtNum(Math.round(Number(v)))} />
              <Bar dataKey="gain" name="Total gain" fill="var(--primary)" isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </>
    ),
    enterprise: "Explanations are stored with each score for audit; regulators and operators see the same reasons.",
    href: "/",
  },
  {
    id: "deploy", title: "Register, deploy, score", short: "Versioned model, forecast-triggered scoring.",
    body: (o) => (
      <>
        <p>The run is saved with all artifacts (booster, calibrators, challenger, fallback) and metrics under <span className="font-mono text-xs">{o.run_id}</span>.
          It waits as a candidate until someone makes it active on Model Lab, and a model that scores worse is refused. Scoring loads the active version; every new forecast issuance re-scores all segments, and patrol findings re-score single segments instantly.</p>
        <div className="mt-3 grid grid-cols-1 gap-2 @xl:grid-cols-3">
          <Fact k="Training time" v={o.train_seconds ? `${o.train_seconds.toFixed(1)} s` : "—"} /><Fact k="Feature version" v={o.feature_version} /><Fact k="Models per run" v="4" />
        </div>
      </>
    ),
    enterprise: "MLflow / Azure ML / SageMaker model registry with stages; batch endpoints triggered by Event Grid / EventBridge; shadow-score the next storm before cut-over.",
    href: "/storm",
  },
  {
    id: "monitor", title: "Monitor & retrain", short: "Drift, calibration and field feedback decide when to retrain.",
    body: () => (
      <>
        <p>Feature <b>PSI/KS</b> versus the training baseline, score-distribution shift, and calibration on realised outages are what
          a utility watches. This demo advises a retrain only when the scores shift on a normal day (PSI above 0.2). A real utility would also retrain after a major storm, or when patrols find less than expected. Crew findings
          (including &quot;no issue&quot;) are stored as labels. This demo does not read them when it retrains; a production pipeline would.</p>
        <ul className="mt-2 list-disc pl-5 text-sm text-foreground">
          <li>Scheduled: quarterly retrain on the latest 2 years</li>
          <li>Triggered: drift, new storm season, feed changes (e.g. a new LiDAR flight)</li>
          <li>Safe failure: no-weather fallback model; UNSCORED when GIS is broken</li>
        </ul>
      </>
    ),
    enterprise: "Azure ML model monitoring / SageMaker Model Monitor / Databricks Lakehouse Monitoring raise alerts; the retrain pipeline is the same CI/CD job with the same promotion gate.",
    href: "/drift",
  },
];

export default function Training() {
  const { version, bump } = useApp();
  const [o, setO] = useState<O | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sel, setSel] = useState(0);
  const detail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    api.trainingOverview().then((x) => { setO(x); setErr(null); }).catch((e) => setErr(String(e instanceof Error ? e.message : e)));
  }, [version]);
  const s = STEPS[sel];
  return (
    <div>
      <PageHeader title="How We Train"
        subtitle="Ten steps from raw outage records to a calibrated, explainable risk score, with live numbers from the model that is running right now." />
      {err && <ErrorBox error={err} onRetry={bump} />}
      {!o ? <Skeleton className="h-96" label="Loading training pipeline…" /> : (
        <div className="grid grid-cols-1 gap-4 @mid:grid-cols-[300px_minmax(0,1fr)]">
          <Card title="Training pipeline" subtitle={`Active model ${o.run_id}`}>
            <ol className="space-y-1">
              {STEPS.map((st, i) => (
                <li key={st.id}>
                  <button onClick={() => { setSel(i); revealIfStacked(detail.current); }}
                    className={`flex w-full gap-2 rounded-lg px-2 py-1.5 text-left transition ${sel === i ? "bg-foreground text-background" : "hover:bg-muted"}`}>
                    <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${sel === i ? "bg-info text-foreground" : i < sel ? "bg-success text-success-foreground" : "bg-secondary-hover text-muted-foreground"}`}>{i + 1}</span>
                    <span>
                      <span className="block text-sm font-semibold leading-tight">{st.title}</span>
                      <span className={`block text-[11px] leading-tight ${sel === i ? "text-muted-foreground" : "text-muted-foreground"}`}>{st.short}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </Card>
          <div ref={detail} className="min-w-0 scroll-mt-24 space-y-4">
            <Card title={`${sel + 1}. ${s.title}`} subtitle={s.short}
              right={<div className="flex gap-1">
                <button disabled={sel === 0} onClick={() => setSel(sel - 1)} className="rounded-md px-2 py-1 text-sm ring-1 ring-border disabled:opacity-40">← Back</button>
                <button disabled={sel === STEPS.length - 1} onClick={() => setSel(sel + 1)} className="rounded-md bg-foreground px-2 py-1 text-sm text-background disabled:opacity-40">Next →</button>
              </div>}>
              <div className="text-sm leading-relaxed text-foreground">{s.body(o)}</div>
              <div className="mt-4 rounded-xl border border-primary/30 bg-primary-soft/50 p-3 text-sm">
                <div className="text-[11px] font-bold uppercase text-primary">In an enterprise MLOps setup</div>
                <div className="mt-0.5 text-foreground">{s.enterprise}</div>
              </div>
              {s.href && <Link href={s.href} className="mt-3 inline-block text-sm font-semibold text-info hover:underline">See this in the demo →</Link>}
            </Card>
            <LearnNote title="One-line answer for an interviewer">
              &quot;We predict a 72-hour outage label per segment from {o.features.total} point-in-time features,
              train a monotone-constrained LightGBM against a logistic baseline on a time-based split, calibrate with isotonic regression,
              judge it by PR-AUC, precision at crew capacity and leave-one-storm-out backtests, explain it with TreeSHAP, and retrain on drift
              or new labels from the field.&quot;
            </LearnNote>
          </div>
        </div>
      )}
    </div>
  );
}
