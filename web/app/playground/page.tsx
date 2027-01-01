"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceDot, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { useApp } from "@/components/AppState";
import { BAND_COLORS, Button, Card, ErrorBox, InfoTip, PageHeader, Refreshing, RiskPill, Skeleton, Spinner, Term } from "@/components/ui";
import { WeatherOff } from "@/components/WeatherOff";
import { api, fmtNum, fmtPct } from "@/lib/api";
import type { PgInput, PgResult, PgSegment, PgStage } from "@/lib/types";

type Overrides = Record<string, number>;

const STAGE_META: Record<PgStage["key"], { plain: string; tech: string; icon: string }> = {
  inputs: { plain: "Your inputs", tech: "Raw inputs", icon: "①" },
  quality: { plain: "Sanity checks", tech: "Quality + leakage gates", icon: "②" },
  features: { plain: "Build the facts", tech: "Feature vector (26)", icon: "③" },
  model: { plain: "Model thinks", tech: "LightGBM raw score", icon: "④" },
  calibration: { plain: "Make it a true %", tech: "Isotonic calibration", icon: "⑤" },
  band: { plain: "Risk level", tech: "Band + expected customers", icon: "⑥" },
  shap: { plain: "Why", tech: "TreeSHAP attribution", icon: "⑦" },
  patrol: { plain: "Crew priority", tech: "Patrol rank (capacity 96)", icon: "⑧" },
};

const PRESETS: { name: string; plainWhy: string; apply: (b: Record<string, number>) => Overrides }[] = [
  { name: "🌳 Trim the trees", plainWhy: "A tree crew clears the line: no branches within 15 ft, trim reset to zero.",
    apply: () => ({ lidar_min_clearance_ft: 15, years_since_trim: 0, canopy_density: 0.35 }) },
  { name: "🌪 Storm intensifies", plainWhy: "The forecast gets worse: +25 mph gusts, +80 mm rain, more lightning.",
    apply: (b) => ({ forecast_max_wind_gust: Math.min(110, b.forecast_max_wind_gust + 25), forecast_rainfall_mm: Math.min(300, b.forecast_rainfall_mm + 80),
      forecast_lightning_density: Math.min(20, b.forecast_lightning_density + 6) }) },
  { name: "👷 Crew patrolled", plainWhy: "A crew walked the line today and found it clean; sensors are quiet.",
    apply: () => ({ days_since_clean_patrol: 0, sensor_anomalies_30d: 0 }) },
  { name: "☀️ Calm day", plainWhy: "No storm: light wind, no rain, no lightning.",
    apply: () => ({ forecast_max_wind_gust: 15, forecast_rainfall_mm: 0, forecast_lightning_density: 0 }) },
  { name: "🪵 Weak old poles", plainWhy: "Inspection finds a pole at 35% strength on 55-year-old equipment.",
    apply: () => ({ pole_min_strength_pct: 35, asset_age_years: 55 }) },
];

const fmtIn = (i: PgInput, v: number) => (i.name === "canopy_density" ? `${Math.round(v * 100)}%` : `${Number(v.toFixed(i.step < 1 ? 1 : 0))} ${i.unit}`);
const delta = (a: number, b: number, d = 1, pct = false) => {
  const x = b - a; if (Math.abs(x) < 1e-9) return null;
  return <span className={x > 0 ? "text-destructive" : "text-success"}>{x > 0 ? "▲" : "▼"} {pct ? `${(Math.abs(x) * 100).toFixed(d)} pts` : Math.abs(x).toFixed(d)}</span>;
};

function narrate(s: PgStage, r: PgResult, plain: boolean): string {
  const pick = (a: string, b: string) => (plain ? a : b);
  switch (s.key) {
    case "inputs": return s.changed?.length ? pick(`You changed ${s.changed.length} input${s.changed.length > 1 ? "s" : ""}. Everything else is this segment's real data.`, `${s.changed.length} overrides applied: ${s.changed.join(", ")}.`)
      : pick("Using this segment's real data as it is today.", "No overrides; baseline frame from gold_segment_features + scenario forecast.");
    case "quality": { const bad = s.checks?.filter((c) => !c.ok).length ?? 0;
      return bad ? pick(`${bad} check${bad > 1 ? "s" : ""} raised a flag. Values were corrected before scoring.`, `${bad} gate(s) failed; values clipped.`)
        : pick("All values are realistic, only forecast weather is used (no hindsight), and the line's map location is known.", "Range checks pass; assert_no_leakage passes; connectivity_ok."); }
    case "features": return pick("The inputs are turned into the 26 facts the model was trained on, e.g. 'trim overdue' is worked out from years since trim.",
      `26-feature PIT vector; trim_overdue_years derived (cycle ${s.derived?.trim_cycle_years} y).`);
    case "model": return pick(`The model runs ${s.trees} decision trees, each adding or removing a little risk, and combines them into a raw score.`,
      `${s.model}: ${s.trees} trees → logit ${s.logit!.value.toFixed(3)} (raw p ${fmtPct(s.raw_prob!.value, 1)}).`);
    case "calibration": return pick(`The raw score is adjusted so that "${fmtPct(s.prob!.value, 0)}" really means about ${Math.round(s.prob!.value * 100)} in 100 such lines fail.${s.storm_share ? ` ${s.storm_share.value === 0 ? "The wind is that of an ordinary day" : s.storm_share.value === 1 ? "The wind is that of a storm" : "The wind is between an ordinary day and a storm"}, so the adjustment for that is used.` : ""}`,
      `Isotonic map${s.storm_share ? ` (${Math.round(s.storm_share.value * 100)}% all-days table, rest ordinary-day table, by forecast gust)` : ""}: raw ${fmtPct(r.stages.find((x) => x.key === "model")?.raw_prob?.value ?? 0, 1)} → calibrated ${fmtPct(s.prob!.value, 1)}.`);
    case "band": return pick(`That puts it in the ${s.band!.value} level: about ${fmtNum(s.expected_customers!.value, 0)} of its ${r.segment.customers} customers are expected to lose power if nothing is done.`,
      `band=${s.band!.value}; flagged=${s.flagged!.value} (≥${s.threshold}); E[customers]=${s.expected_customers!.value.toFixed(1)}.`);
    case "shap": { const top = s.rows![0]; return pick(`Biggest reason: ${top.text}. Red bars push risk up, blue bars push it down.`,
      `TreeSHAP log-odds; base ${s.base_value!.toFixed(2)} + Σφ = logit. Top: ${top.feature} ${top.value >= 0 ? "+" : ""}${top.value.toFixed(2)}.`); }
    case "patrol": { const v = s.value!; return v.rank == null ? pick("Below the 25% line, so it drops off the crew patrol list.", "Not flagged → not ranked.")
      : pick(`It ranks #${v.rank} of ${v.flagged_total} flagged lines; crews can cover 96, so it is ${v.in_plan ? "on" : "NOT on"} today's patrol list.`,
        `Rank ${v.rank}/${v.flagged_total} by expected customer impact; ${v.in_plan ? "within" : "outside"} capacity ${s.capacity}.`); }
  }
}

export default function Playground() {
  const { plain, version } = useApp();
  const [segs, setSegs] = useState<PgSegment[]>([]);
  const [seg, setSeg] = useState<string | null>(null);
  const [ov, setOv] = useState<Overrides>({});
  const [res, setRes] = useState<PgResult | null>(null);
  const [lit, setLit] = useState(8);
  const [live, setLive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [preset, setPreset] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anim = useRef<ReturnType<typeof setInterval> | null>(null);
  const latest = useRef(0); // number of the newest run: an older one that ends later must not show its result or its error

  const loadSegs = useCallback(() => { api.playgroundSegments().then(setSegs).catch((e) => setErr(String(e))); }, []);
  useEffect(loadSegs, [loadSegs, version]);

  const runNow = useCallback(async (s: string | null, o: Overrides) => {
    if (timer.current) clearTimeout(timer.current); // this run replaces one that is still waiting to start
    const run = ++latest.current;
    setBusy(true); setErr(null);
    try {
      const r = await api.playgroundRun(s, o);
      if (run !== latest.current) return;
      setRes(r);
      if (!s) setSeg(r.segment.segment_id);
      if (anim.current) clearInterval(anim.current);
      setLit(0);
      let i = 0;
      anim.current = setInterval(() => { i += 1; setLit(i); if (i >= 8 && anim.current) clearInterval(anim.current); }, 140);
    } catch (e) { if (run === latest.current) setErr(String(e instanceof Error ? e.message : e)); } finally { if (run === latest.current) setBusy(false); }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- first run on load
  useEffect(() => { void runNow(null, {}); }, [runNow, version]);

  useEffect(() => () => { // leaving the page: nothing may still start or finish
    latest.current += 1;
    if (timer.current) clearTimeout(timer.current);
    if (anim.current) clearInterval(anim.current);
  }, []);

  const change = (o: Overrides, p: string | null = null) => {
    setOv(o); setPreset(p);
    if (live) { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => runNow(seg, o), 220); }
  };
  const base = Object.fromEntries((res?.inputs ?? []).map((i) => [i.name, i.base]));
  const st = Object.fromEntries((res?.stages ?? []).map((s) => [s.key, s])) as Record<PgStage["key"], PgStage>;
  const groups = [...new Set((res?.inputs ?? []).map((i) => i.group))];

  return (
    <div>
      <PageHeader title="Model Playground"
        subtitle={plain ? "Pick a power line, move the sliders, and watch the real prediction model work step by step: checks, facts, score, the reasons and where it lands on the crew list. Nothing is saved."
          : "Override one segment's inputs and trace the live pipeline: quality gates → PIT features → LightGBM logit → isotonic calibration → band → TreeSHAP → capacity-bounded patrol rank. Read-only."}
        right={res && <span className="text-xs text-muted-foreground">Model <b className="font-mono">{res.model_version}</b> · {res.segment.mode}</span>} />
      <WeatherOff />
      {err && <ErrorBox error={err} onRetry={() => { if (!segs.length) loadSegs(); void runNow(seg || null, ov); }} />}

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3 shadow-sm">
        <span className="text-xs font-semibold uppercase text-muted-foreground">Power line<InfoTip text="Listed by chance × customers, the way crews are sent. The Live Grid Map lists by chance alone, so its order differs." /></span>
        {segs.length === 0 && <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Spinner className="h-3 w-3" /> Loading power lines…</span>}
        <select aria-label="Power line" value={seg ?? ""} onChange={(e) => { setSeg(e.target.value); setOv({}); setPreset(null); void runNow(e.target.value, {}); }}
          className="rounded-md border border-border px-2 py-1 text-sm">
          {segs.map((s, i) => <option key={s.segment_id} value={s.segment_id}>#{i + 1} {s.segment_id} · {s.feeder_id} · {s.zone} · {fmtPct(s.calibrated_prob, 0)}</option>)}
        </select>
        <span className="mx-1 h-5 w-px bg-secondary-hover @max-wide:hidden" />
        {PRESETS.map((p) => (
          <button key={p.name} title={p.plainWhy} disabled={!res} onClick={() => change(p.apply(base), p.name)}
            className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 transition disabled:opacity-50 ${preset === p.name ? "bg-info text-info-foreground ring-info" : "bg-muted text-foreground ring-border hover:bg-info-soft"}`}>{p.name}</button>
        ))}
        <span className="ml-auto flex flex-wrap items-center gap-2 @max-xl:ml-0">
          <label className="flex items-center gap-1 text-xs text-muted-foreground"><input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} /> Live<InfoTip text="On: the model runs again each time you move a slider. Off: it waits until you press Run model." /></label>
          <Button variant="secondary" hint="Puts every slider back to this line's real values." onClick={() => { setOv({}); setPreset(null); void runNow(seg, {}); }}>↺ Reset sliders</Button>
          <Button hint="Scores this line with your settings. Nothing is saved." onClick={() => runNow(seg, ov)} loading={busy}>{busy ? "Running model…" : "▶ Run model"}</Button>
        </span>
      </div>
      {preset && <p className="-mt-2 mb-3 text-xs text-info">{PRESETS.find((p) => p.name === preset)?.plainWhy}</p>}

      {!res ? !err && <Skeleton className="h-96" label="Running the model on a power line…" /> : (
        <Refreshing active={busy} blockInput={false} label={plain ? "Running the model…" : "Scoring: features → LightGBM → isotonic → TreeSHAP…"}>
        <div className="grid grid-cols-1 gap-4 @mid:grid-cols-[290px_minmax(0,1fr)] @wide:grid-cols-[340px_minmax(0,1fr)]">
          {/* sliders */}
          <Card tip="The facts you can change for this line. The rest of the 26 keep their real values." title={plain ? "Change the conditions" : "Input overrides"} subtitle={plain ? "The grey tick is today's real value." : "Tick = baseline value from Gold."}>
            <div className="space-y-4">
              {groups.map((g) => (
                <div key={g}>
                  <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{g}</div>
                  <div className="space-y-3">
                    {res.inputs.filter((i) => i.group === g).map((i) => {
                      const v = ov[i.name] ?? i.base;
                      const changed = Math.abs(v - i.base) > 1e-9;
                      return (
                        <div key={i.name}>
                          <div className="flex items-baseline justify-between text-xs">
                            <span className="font-medium text-foreground">{plain ? i.plain : <span className="font-mono">{i.name}</span>}<InfoTip text={i.help} /></span>
                            <span className={`tabular-nums ${changed ? "font-semibold text-info" : "text-muted-foreground"}`}>{fmtIn(i, v)}{changed && <span className="ml-1 text-muted-foreground">(was {fmtIn(i, i.base)})</span>}</span>
                          </div>
                          <div className="relative">
                            <input type="range" min={i.min} max={i.max} step={i.step} value={v} aria-label={i.plain}
                              onChange={(e) => change({ ...ov, [i.name]: Number(e.target.value) })} className="w-full accent-info" />
                            <span className="pointer-events-none absolute top-0 h-2 w-0.5 bg-input" style={{ left: `${((i.base - i.min) / (i.max - i.min)) * 100}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <div className="space-y-4">
            <Outcome res={res} st={st} plain={plain} />
            <div className="flex justify-between text-[11px] text-muted-foreground"><span>{plain ? "How the model got there, step by step" : "Pipeline trace"}</span><span>total {res.total_ms} ms · nothing saved</span></div>
            {/* pipeline strip */}
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-foreground p-2 @md:grid-cols-4 @wide:flex @wide:items-stretch">
              {res.stages.map((s, i) => (
                <div key={s.key} className="flex min-w-0 flex-1 items-center gap-1">
                  <div className={`min-w-0 flex-1 rounded-lg px-1.5 py-1.5 text-center transition-all duration-300 ${i < lit ? "bg-info text-info-foreground shadow-[0_0_14px_rgba(14,165,233,0.7)]" : "bg-foreground text-background/70"}`}>
                    <div className="text-[10px]">{STAGE_META[s.key].icon}</div>
                    <div className="text-[11px] font-semibold leading-tight">{plain ? STAGE_META[s.key].plain : STAGE_META[s.key].tech}</div>
                    <div className="text-[10px] tabular-nums">{s.ms} ms</div>
                  </div>
                  {i < res.stages.length - 1 && <span className={`text-xs ${i < lit - 1 ? "text-info" : "text-muted-foreground"} @max-wide:hidden`}>▶</span>}
                </div>
              ))}
              
            </div>
            <div className="grid grid-cols-1 gap-4 @wide:grid-cols-2">
              {res.stages.map((s, i) => (
                <StageCard key={s.key} s={s} res={res} plain={plain} on={i < lit} className={s.key === "shap" || s.key === "features" ? "@wide:col-span-2" : ""} />
              ))}
            </div>
          </div>
        </div>
        </Refreshing>
      )}
    </div>
  );
}

function Outcome({ res, st, plain }: { res: PgResult; st: Record<PgStage["key"], PgStage>; plain: boolean }) {
  const p = st.calibration.prob!, b = st.band.band!, ec = st.band.expected_customers!, pr = st.patrol;
  return (
    <div className="grid grid-cols-2 gap-3 @wide:grid-cols-4">
      <div className="col-span-2 rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground"><Term k="Chance of an outage in 72h">{plain ? "Chance of an outage in 72h" : "Calibrated P(outage, 72h)"}</Term> · {res.segment.segment_id}</div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-4xl font-bold tabular-nums transition-all" style={{ color: BAND_COLORS[b.value].hex }}>{fmtPct(p.value, 1)}</span>
          <RiskPill band={b.value} />
          <span className="text-sm text-muted-foreground">was {fmtPct(p.base, 1)} {delta(p.base, p.value, 1, true)}</span>
        </div>
        <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-muted">
          <div className="relative h-full rounded-full transition-all duration-700" style={{ width: `${Math.max(1, p.value * 100)}%`, background: BAND_COLORS[b.value].hex }} />
        </div>
        <div className="relative h-3"><span className="absolute -top-3 h-4 w-0.5 bg-foreground" style={{ left: `${p.base * 100}%` }} title="before" /></div>
      </div>
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground"><Term k="Customers expected out">{plain ? "Customers expected out" : "E[customers]"}</Term></div>
        <div className="mt-1 text-2xl font-semibold tabular-nums">{fmtNum(ec.value, 0)}<span className="text-sm font-normal text-muted-foreground"> / {res.segment.customers}</span></div>
        <div className="text-xs">{delta(ec.base, ec.value, 0)}</div>
      </div>
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground"><Term k="Crew priority">{plain ? "Crew priority" : "Patrol rank"}</Term></div>
        <div className="mt-1 text-2xl font-semibold tabular-nums">{pr.value!.rank ? `#${pr.value!.rank}` : "—"}</div>
        <div className={`text-xs ${pr.value!.in_plan ? "text-success" : "text-muted-foreground"}`}>{pr.value!.in_plan ? "on today's patrol list" : pr.value!.rank ? "beyond crew capacity" : "not flagged"}
          {pr.base!.rank !== pr.value!.rank && <span className="ml-1 text-muted-foreground">(was {pr.base!.rank ? `#${pr.base!.rank}` : "—"})</span>}</div>
      </div>
    </div>
  );
}

function StageCard({ s, res, plain, on, className }: { s: PgStage; res: PgResult; plain: boolean; on: boolean; className: string }) {
  const m = STAGE_META[s.key];
  return (
    <section className={`rounded-xl border bg-card p-3 shadow-sm transition-all duration-500 ${on ? "border-info/30 opacity-100" : "translate-y-1 border-border opacity-40"} ${className}`}>
      <div className="flex items-center justify-between">
        <div className="text-sm font-semibold">{m.icon} {plain ? m.plain : m.tech}</div>
        <span className="font-mono text-[10px] text-muted-foreground">{s.ms} ms</span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{narrate(s, res, plain)}</p>
      <div className="mt-2"><StageBody s={s} res={res} plain={plain} /></div>
    </section>
  );
}

function StageBody({ s, res, plain }: { s: PgStage; res: PgResult; plain: boolean }) {
  switch (s.key) {
    case "inputs": {
      const ch = res.inputs.filter((i) => s.changed?.includes(i.name));
      return ch.length ? (
        <ul className="space-y-0.5 text-xs">{ch.map((i) => <li key={i.name} className="flex justify-between"><span>{plain ? i.plain : <span className="font-mono">{i.name}</span>}</span><span className="tabular-nums">{fmtIn(i, i.base)} → <b>{fmtIn(i, i.value)}</b></span></li>)}</ul>
      ) : <p className="text-xs text-muted-foreground">No changes yet. Move a slider or pick a scenario.</p>;
    }
    case "quality":
      return <ul className="space-y-0.5 text-xs">{s.checks!.slice(-3).concat(s.checks!.filter((c) => !c.ok && !s.checks!.slice(-3).includes(c))).map((c) => (
        <li key={c.check} className={c.ok ? "text-success" : "text-destructive"}>{c.ok ? "✓" : "✗"} {c.check} <span className="text-muted-foreground">· {c.detail}</span></li>))}
        <li className="text-success">✓ {s.checks!.length - 3} range checks on your inputs</li></ul>;
    case "features": {
      const ch = s.features!.filter((f) => Math.abs(f.value - f.base) > 1e-9);
      const show = ch.length ? ch : s.features!.slice(0, 6);
      return (
        <div>
          <div className="grid grid-cols-1 gap-x-4 @lg:grid-cols-2 @wide:grid-cols-3 gap-y-0.5 text-xs">{show.map((f) => (
            <div key={f.name} className={`flex justify-between gap-2 rounded px-1 ${ch.includes(f) ? "bg-info-soft" : ""}`}>
              <span className="truncate text-muted-foreground @max-wide:whitespace-normal">{plain ? f.label : <span className="font-mono">{f.name}</span>}</span>
              <span className="tabular-nums">{ch.includes(f) ? <>{f.base.toFixed(2)} → <b>{f.value.toFixed(2)}</b></> : f.value.toFixed(2)}</span></div>))}</div>
          <div className="mt-1 text-[11px] text-muted-foreground">{ch.length ? `${ch.length} of 26 facts changed` : "Showing 6 of 26 facts; none changed"}{s.derived && ` · trim overdue = years since trim − ${s.derived.trim_cycle_years}-yr cycle`}</div>
        </div>
      );
    }
    case "model":
      return (
        <div className="grid grid-cols-2 gap-2 text-center text-xs">
          <div className="rounded bg-muted p-2"><div className="text-muted-foreground">{plain ? "Raw score (log-odds)" : "logit"}</div><div className="text-lg font-semibold tabular-nums">{s.logit!.value.toFixed(2)}</div><div>{delta(s.logit!.base, s.logit!.value, 2)}</div></div>
          <div className="rounded bg-muted p-2"><div className="text-muted-foreground">{plain ? "Raw probability" : "σ(logit)"}</div><div className="text-lg font-semibold tabular-nums">{fmtPct(s.raw_prob!.value, 1)}</div><div>{delta(s.raw_prob!.base, s.raw_prob!.value, 1, true)}</div></div>
        </div>
      );
    case "calibration": {
      const raw = res.stages.find((x) => x.key === "model")!.raw_prob!;
      return (
        <div className="h-32">
          <ResponsiveContainer>
            <LineChart data={s.curve} margin={{ top: 4, right: 8, bottom: 0, left: -20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="raw" type="number" domain={[0, 1]} tick={{ fontSize: 11 }} tickFormatter={(v) => `${Math.round(v * 100)}%`} />
              <YAxis type="number" domain={[0, 1]} tick={{ fontSize: 11 }} tickFormatter={(v) => `${Math.round(v * 100)}%`} />
              <Line dataKey="cal_base" stroke="var(--border)" strokeDasharray="4 3" dot={false} isAnimationActive={false} />
              <Line dataKey="cal" stroke="var(--input)" dot={false} isAnimationActive={false} />
              <ReferenceDot x={raw.base} y={s.prob!.base} r={4} fill="var(--border)" stroke="var(--input)" />
              <ReferenceDot x={raw.value} y={s.prob!.value} r={6} fill="var(--info)" stroke="var(--info)" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      );
    }
    case "band":
      return (
        <div className="flex items-center gap-3 text-xs">
          <RiskPill band={s.band!.base} /> <span className="text-muted-foreground">→</span> <RiskPill band={s.band!.value} />
          <span className="text-muted-foreground">{plain ? "Flagged for attention:" : "flagged ≥25%:"} <b>{s.flagged!.value ? "yes" : "no"}</b></span>
        </div>
      );
    case "shap": {
      const rows = s.rows!;
      const mx = Math.max(0.3, ...rows.flatMap((r) => [Math.abs(r.base), Math.abs(r.value)]));
      return (
        <div className="space-y-1">
          {rows.map((r) => {
            const up = r.value >= 0, w = (Math.abs(r.value) / mx) * 50, wb = (Math.abs(r.base) / mx) * 50;
            return (
              <div key={r.feature} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_70px] @wide:grid-cols-[220px_minmax(0,1fr)_70px] items-center gap-2 text-xs">
                <span className="truncate text-right text-muted-foreground @max-wide:whitespace-normal" title={r.text}>{plain ? r.text : <span className="font-mono">{r.feature}</span>}</span>
                <div className="relative h-4 rounded bg-muted">
                  <span className="absolute left-1/2 top-0 h-full w-px bg-border" />
                  <span className="absolute top-0.5 h-3 rounded-sm border border-dashed border-input" style={{ width: `${wb}%`, left: r.base >= 0 ? "50%" : `${50 - wb}%` }} />
                  <span className="absolute top-0.5 h-3 rounded-sm transition-all duration-700" style={{ width: `${w}%`, left: up ? "50%" : `${50 - w}%`, background: up ? "var(--destructive)" : "var(--info)" }} />
                </div>
                <span className={`tabular-nums ${up ? "text-destructive" : "text-info"}`}>{up ? "+" : "−"}{Math.abs(r.value).toFixed(2)}{Math.abs(r.value - r.base) > 0.005 && <span className="ml-1 text-[10px] text-muted-foreground">({r.base >= 0 ? "+" : "−"}{Math.abs(r.base).toFixed(2)})</span>}</span>
              </div>
            );
          })}
          <div className="text-[11px] text-muted-foreground">{plain ? "Dashed outline = before your change. Solid bar = now." : `Dashed = baseline φ. base value ${s.base_value!.toFixed(2)} + Σφ (incl. ${s.other!.value.toFixed(2)} from other features) = logit.`}</div>
        </div>
      );
    }
    case "patrol": {
      const b = s.base!, v = s.value!;
      return (
        <div className="text-xs">
          <div className="flex items-center gap-2"><span className="text-muted-foreground">{plain ? "Position on crew list" : "rank"}</span>
            <b className="text-base tabular-nums">{b.rank ? `#${b.rank}` : "—"}</b><span className="text-muted-foreground">→</span><b className="text-base tabular-nums">{v.rank ? `#${v.rank}` : "—"}</b>
            <span className={`ml-auto rounded px-1.5 py-0.5 font-semibold ${v.in_plan ? "bg-success-soft text-success" : "bg-muted text-muted-foreground"}`}>{v.in_plan ? (plain ? "crew assigned" : "in plan") : (plain ? "no crew" : "not in plan")}</span></div>
          <div className="mt-1 text-muted-foreground">{plain ? "Customers at risk across all flagged lines" : "Σ E[customers] over flagged"}: <b className="text-foreground">{fmtNum(v.fleet_customers, 0)}</b> {delta(b.fleet_customers, v.fleet_customers, 0)}</div>
        </div>
      );
    }
  }
}
