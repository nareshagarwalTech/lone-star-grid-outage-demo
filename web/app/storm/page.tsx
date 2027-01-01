"use client";

import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useApp } from "@/components/AppState";
import { MapPanel } from "@/components/MapPanel";
import { CriticalPriorityCard } from "@/components/CriticalPriorityCard";
import { PatrolPlanTable } from "@/components/PatrolPlanTable";
import { StormNumbers, StormZones, useStormForecasts } from "@/components/StormForecast";
import { SegmentDrawer } from "@/components/SegmentDrawer";
import { Button, Card, ErrorBox, Kpi, PageHeader, Refreshing, Skeleton, Term } from "@/components/ui";
import { WeatherOff } from "@/components/WeatherOff";
import { api, fmtNum } from "@/lib/api";
import { explain } from "@/lib/glossary";
import type { PatrolOptions, ScoreRow, ScoreSummary, StormResponse } from "@/lib/types";

const SCEN = [
  { id: "alpha", name: "Storm Alpha", desc: "Gulf squall line: damaging gusts, rain and heavy lightning, worst near the coast" },
  { id: "bravo", name: "Storm Bravo", desc: "Slow tropical rain: far more rain than the others, moderate wind" },
  { id: "charlie", name: "Storm Charlie", desc: "Dry cold front: high wind, little rain, worst in the north" },
];

const WHAT_HAPPENS = [
  { title: "Read the forecast", text: "Wind, rain and lightning for the next 72 hours, for each zone. Never the weather that really happened." },
  { title: "Score every line again", text: "The same trained model scores all 1,200 lines with this forecast. Nothing is retrained." },
  { title: "Send the crews", text: "The list is cut to what the crews can visit. Lines beyond that are shown as not covered." },
];

const clamp = (v: string | number, max: number) => Math.min(max, Math.max(1, Math.round(Number(v)) || 1));

export default function Storm() {
  const { toast, setBusy, bump, health, version, plain } = useApp();
  const forecasts = useStormForecasts(version);
  const [storm, setStorm] = useState("alpha");
  const [crews, setCrews] = useState<string | number>(12); // text while typing, checked on leaving the box
  const [spc, setSpc] = useState<string | number>(8);
  const [res, setRes] = useState<StormResponse | null>(null);
  const [scores, setScores] = useState<ScoreRow[]>([]);
  const [normal, setNormal] = useState<ScoreSummary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [scoring, setScoring] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [crit, setCrit] = useState<Required<PatrolOptions>>({ critical_priority: true, reserved_crews: 1 });
  const [replanning, setReplanning] = useState(false);

  useEffect(() => {
    api.scores("normal", 1).then((d) => setNormal(d.summary)).catch(() => undefined);
  }, [version]);
  // The storm the app is on, with its plan, so the page is complete after a reload or when you come back to it.
  const mode = health?.mode;
  const shownMode = res ? `storm:${res.storm_id}` : null;
  useEffect(() => {
    if (!mode || scoring || mode === shownMode) return;
    let stop = false;
    if (mode === "normal") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRes(null); setScores([]);
      return;
    }
    setRestoring(true);
    Promise.all([api.currentStorm(clamp(crews, 60), clamp(spc, 30), crit), api.scores(mode)]).then(([c, sc]) => {
      if (stop || !c.storm) return;
      setStorm(c.storm.storm_id);
      setRes(c.storm);
      setScores(sc.scores);
      setErr(null);
    }).catch((e) => { if (!stop) setErr(e instanceof Error ? e.message : String(e)); }).finally(() => setRestoring(false));
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the capacity boxes apply on the next run, not here
  }, [mode, shownMode, scoring, version]);

  const run = async () => {
    setScoring(true);
    setBusy(`Scoring ${storm} with forecast-only features…`);
    try {
      const r = await api.scoreStorm(storm, clamp(crews, 60), clamp(spc, 30), crit);
      setRes(r);
      const s = await api.scores(`storm:${storm}`);
      setScores(s.scores);
      setErr(null);
      toast(`${SCEN.find((x) => x.id === storm)?.name}: ${r.flagged} segments flagged High/Critical`);
      bump();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      setScoring(false);
    }
  };
  // Re-rank only (no re-scoring): the business rule sits after the model, so this is instant.
  const replan = async (o: Required<PatrolOptions>) => {
    setCrit(o);
    if (!res) return;
    setReplanning(true);
    try {
      const p = await api.patrolPlan(res.patrol_plan.crews, res.patrol_plan.segments_per_crew, o);
      setRes((r) => (r ? { ...r, patrol_plan: p } : r));
    } catch (e) {
      toast(String(e instanceof Error ? e.message : e), "error");
    } finally {
      setReplanning(false);
    }
  };
  const backToNormal = async () => {
    setLeaving(true);
    try {
      await api.setMode("normal");
      setRes(null);
      setScores([]);
      toast("Returned to Normal Day scoring", "info");
      bump();
    } catch (e) {
      toast(String(e instanceof Error ? e.message : e), "error");
    } finally {
      setLeaving(false);
    }
  };

  const bandData = res && normal ? (["Low", "Medium", "High", "Critical"] as const).map((b) => ({
    band: b, "Normal day": normal.bands[b], [res.scenario_name.split(" —")[0]]: res.bands[b],
  })) : [];
  const plan = res?.patrol_plan;

  return (
    <div>
      <PageHeader title="Storm Operations"
        subtitle="Forecast-only scoring: only forecast_* columns from the scenario feed reach the model — observed weather is excluded and enforced by automated leakage tests."
        right={health?.mode.startsWith("storm:") ? <Button variant="secondary" hint="Every page goes back to the everyday forecast scores." loading={leaving} onClick={backToNormal}>Back to Normal Day</Button> : undefined} />
      <WeatherOff />
      {err && <ErrorBox error={err} onRetry={bump} />}
      <div className="grid grid-cols-1 gap-4 @wide:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid grid-cols-1 gap-3 @xl:grid-cols-3">
          {SCEN.map((s) => (
            <button key={s.id} onClick={() => setStorm(s.id)}
              aria-pressed={storm === s.id}
              className={`flex flex-col rounded-xl border-2 p-4 text-left transition ${storm === s.id ? "border-destructive bg-destructive-soft" : "border-border bg-card hover:border-border"}`}>
              <div className="text-sm font-semibold">{s.name}</div>
              <div className="mb-3 mt-1 text-xs text-muted-foreground">{s.desc}</div>
              <StormNumbers forecasts={forecasts} id={s.id} />
            </button>
          ))}
        </div>
        <Card title="Crew capacity">
          <div className="grid grid-cols-2 gap-2 text-sm">
            <label className="text-xs text-muted-foreground"><Term>Crews</Term>
              <input type="number" min={1} max={60} value={crews} onChange={(e) => setCrews(e.target.value)} onBlur={() => setCrews(clamp(crews, 60))} className="mt-1 w-full rounded-md border border-border px-2 py-1 tabular-nums" />
            </label>
            <label className="text-xs text-muted-foreground"><Term>Segments / crew</Term>
              <input type="number" min={1} max={30} value={spc} onChange={(e) => setSpc(e.target.value)} onBlur={() => setSpc(clamp(spc, 30))} className="mt-1 w-full rounded-md border border-border px-2 py-1 tabular-nums" />
            </label>
          </div>
          <div className="mt-2 text-xs text-muted-foreground">Capacity: <b className="tabular-nums">{clamp(crews, 60) * clamp(spc, 30)}</b> segments</div>
          <Button className="mt-3 w-full" variant="danger" hint="Scores all 1,200 segments with this storm's forecast and builds the patrol plan. The whole app then shows this storm." loading={scoring} onClick={run}>{scoring ? "Scoring forecast…" : <>Trigger {SCEN.find((x) => x.id === storm)?.name}</>}</Button>
        </Card>
      </div>
      <StormZones forecasts={forecasts} id={storm} name={SCEN.find((x) => x.id === storm)?.name ?? ""} />

      {!res && !scoring && !restoring && mode === "normal" && (
        <Card className="mt-4" title="What happens when you trigger a storm">
          <ol className="grid grid-cols-1 gap-4 text-sm @3xl:grid-cols-3">
            {WHAT_HAPPENS.map((w, i) => (
              <li key={w.title} className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-foreground text-xs font-semibold text-background">{i + 1}</span>
                <span><b className="text-foreground">{w.title}</b><br /><span className="text-muted-foreground">{w.text}</span></span>
              </li>
            ))}
          </ol>
        </Card>
      )}
      {(scoring || restoring) && !res && <Skeleton className="mt-4 h-64" label={scoring ? "Scoring 1,200 segments with forecast-only features…" : "Loading the current storm and its plan…"} />}
      {res && plan && (
        <Refreshing active={scoring} label="Re-scoring storm…">
          <div className="mt-5 flex flex-wrap items-baseline gap-x-3 text-sm">
            <h2 className="font-semibold text-foreground">Results for {res.scenario_name}</h2>
            {storm !== res.storm_id && <span className="text-warning">You picked {SCEN.find((x) => x.id === storm)?.name}. Trigger it to see its results.</span>}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 [&>:last-child]:col-span-2 @3xl:grid-cols-5 @3xl:[&>:last-child]:col-span-1">
            <Kpi label="Flagged High / Critical" value={fmtNum(res.flagged)} tone="rose" hint={`vs ${fmtNum(normal?.flagged)} on a normal day`} />
            <Kpi label="Assigned to crews" value={`${fmtNum(plan.assigned)} / ${fmtNum(plan.capacity)}`} hint={`${plan.crews} crews × ${plan.segments_per_crew}`} />
            <Kpi label="Unpatrolled flagged" value={fmtNum(plan.unpatrolled_flagged)} tone="amber" hint="beyond crew capacity" />
            <Kpi label="Expected cust. covered" value={fmtNum(plan.assigned_expected_customers)} tone="emerald" hint={plain ? "chance × customers" : "Σ prob × customers"} />
            <Kpi label="Expected cust. unpatrolled" value={fmtNum(plan.unpatrolled_expected_customers)} tone="rose" hint={plain ? "still at risk, shown openly" : "residual risk surfaced"} />
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 @mid:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <MapPanel scores={scores} selected={sel} onSelect={setSel} height={460} />
            <div className="space-y-4">
              <Card title="Band shift vs. normal day" subtitle={`${fmtNum(res.band_changed)} segments changed band · mean Δ ${(res.mean_delta_prob * 100).toFixed(1)} pts`}>
                <div className="h-44">
                  <ResponsiveContainer>
                    <BarChart data={bandData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis dataKey="band" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="Normal day" fill="var(--input)" />
                      <Bar dataKey={res.scenario_name.split(" —")[0]} fill="var(--destructive)" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>
              <Card title="Forecast feed by zone (72h)" subtitle="The only weather inputs the model sees">
                <table className="w-full text-xs tabular-nums">
                  <thead className="text-left uppercase text-muted-foreground"><tr><th><Term>Zone</Term></th><th className="text-right"><Term align="right">Max gust</Term></th><th className="text-right"><Term align="right">Rain</Term></th><th className="text-right"><Term align="right">Lightning</Term></th></tr></thead>
                  <tbody>
                    {res.forecast_by_zone.map((z) => (
                      <tr key={z.zone} className="border-t border-border">
                        <td className="py-1">{z.zone}</td>
                        <td className="text-right">{z.forecast_max_wind_gust.toFixed(0)} mph</td>
                        <td className="text-right">{z.forecast_rainfall_mm.toFixed(0)} mm</td>
                        <td className="text-right">{z.forecast_lightning_density.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </div>
          </div>
          <CriticalPriorityCard plan={plan} reserved={crit.reserved_crews} onChange={replan} busy={replanning} onSelect={setSel} />
          <Refreshing active={replanning} label="Re-ranking patrol plan…">
          <Card className="mt-4" tip={explain("Patrol plan")?.what} title={`Capacity-bounded patrol plan · ${plan.assigned} segments`}
            subtitle={plan.critical?.enabled
              ? "Ranked by priority = calibrated prob × customers × criticality weight, grouped by zone/feeder into crews"
              : "Ranked by expected customer impact = calibrated prob × customers, grouped by zone/feeder into crews"}
            right={<a href={api.patrolCsvUrl(plan.crews, plan.segments_per_crew, crit)} className="rounded-lg px-3 py-1.5 text-sm font-medium ring-1 ring-border hover:bg-muted">Export CSV</a>}>
            <div className="mb-3 flex flex-wrap gap-2">
              {plan.crew_summary.map((c) => (
                <div key={c.crew_id} className="rounded-lg bg-muted px-2.5 py-1.5 text-xs ring-1 ring-border">
                  <b>{c.crew_id}</b>{c.reserved && <span className="text-violet"> (critical sites)</span>} · {c.segments} segs · {c.feeders.join(", ")} · <span className="tabular-nums">{fmtNum(c.expected_customers)}</span> exp. cust.
                </div>
              ))}
            </div>
            <PatrolPlanTable plan={plan} onSelect={setSel} />
          </Card>
          </Refreshing>
        </Refreshing>
      )}
      {!res && !health && <Skeleton className="mt-4 h-64" label="Connecting to the scoring service…" />}
      <SegmentDrawer segmentId={sel} onClose={() => setSel(null)} />
    </div>
  );
}
