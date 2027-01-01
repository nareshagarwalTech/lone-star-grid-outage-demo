"use client";

import { useEffect, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, ErrorBox, Kpi, PageHeader, Refreshing, RiskPill, Skeleton, Spinner, Term } from "@/components/ui";
import { api, fmtNum, fmtPct } from "@/lib/api";
import type { WhatIfResult } from "@/lib/types";

const ZONES = ["ALL", "Bayou North", "Cypress Creek", "Katy Prairie", "Sugar Land South", "Pinewood Heights", "Spring Woods", "Gulf Coast East", "Clear Lake"];
const PRESETS = [
  { name: "Calm day", gust: 22, rain: 3, ltg: 0 },
  { name: "Thunderstorm", gust: 48, rain: 45, ltg: 6 },
  { name: "Squall line", gust: 66, rain: 50, ltg: 9 },
  { name: "Tropical rain", gust: 48, rain: 220, ltg: 2 },
  { name: "Dry cold front", gust: 72, rain: 4, ltg: 0.5 },
];

function Slider({ label, value, min, max, step, unit, onChange }: {
  label: string; value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <div className="flex justify-between text-xs font-semibold text-muted-foreground"><span><Term>{label}</Term></span><span className="tabular-nums text-foreground">{value} {unit}</span></div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 w-full accent-info" />
    </label>
  );
}

export default function WhatIf() {
  const [zone, setZone] = useState("ALL");
  const [gust, setGust] = useState(55);
  const [rain, setRain] = useState(40);
  const [ltg, setLtg] = useState(4);
  const [crews, setCrews] = useState(12);
  const [r, setR] = useState<WhatIfResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [again, setAgain] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    const id = ++seq.current;
    const t = setTimeout(() => {
      setLoading(true);
      api.whatIf({ zone, gust, rain_mm: rain, lightning: ltg, crews, segments_per_crew: 8 })
        .then((res) => { if (id === seq.current) { setR(res); setErr(null); } })
        .catch((e) => setErr(String(e instanceof Error ? e.message : e)))
        .finally(() => { if (id === seq.current) setLoading(false); });
    }, 250);
    return () => clearTimeout(t);
  }, [zone, gust, rain, ltg, crews, again]);

  return (
    <div>
      <PageHeader title="What-If Simulator"
        subtitle="Dial in a hypothetical 72h forecast and the real champion LightGBM + isotonic calibrator re-scores all 1,200 segments live. Nothing is saved; operations are unaffected." />
      {err && <ErrorBox error={err} onRetry={() => setAgain((n) => n + 1)} />}
      <div className="grid grid-cols-1 gap-4 @mid:grid-cols-[300px_minmax(0,1fr)] @wide:grid-cols-[320px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card title="Forecast inputs" subtitle="72h max gust, total rain, peak lightning"
            right={loading ? <span className="flex items-center gap-1.5 text-xs font-medium text-info"><Spinner className="h-3 w-3" /> Scoring…</span> : r ? <span className="text-xs text-success">✓ Up to date</span> : undefined}>
            <div className="space-y-4">
              <label className="block text-xs font-semibold text-muted-foreground"><Term>Apply to zone</Term>
                <select value={zone} onChange={(e) => setZone(e.target.value)} className="mt-1 w-full rounded-md border border-border px-2 py-1 text-sm font-normal">
                  {ZONES.map((z) => <option key={z} value={z}>{z === "ALL" ? "All 8 zones" : z}</option>)}
                </select>
              </label>
              <Slider label="Max wind gust" value={gust} min={10} max={100} step={1} unit="mph" onChange={setGust} />
              <Slider label="Rainfall (72h)" value={rain} min={0} max={300} step={5} unit="mm" onChange={setRain} />
              <Slider label="Lightning density" value={ltg} min={0} max={15} step={0.5} unit="/km²" onChange={setLtg} />
              <Slider label="Crews available" value={crews} min={2} max={40} step={1} unit="× 8 seg" onChange={setCrews} />
              <div>
                <div className="text-xs font-semibold text-muted-foreground">Presets</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {PRESETS.map((p) => (
                    <button key={p.name} onClick={() => { setGust(p.gust); setRain(p.rain); setLtg(p.ltg); }}
                      className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium hover:bg-secondary-hover">{p.name}</button>
                  ))}
                </div>
              </div>
            </div>
          </Card>
          <div className="rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground">
            Try &quot;what if the wind is 10 mph stronger?&quot; before sending crews. More wind, rain or lightning can never lower a line&apos;s risk: the model was built with that rule.
            {r?.degraded_no_weather && <div className="mt-2 font-semibold text-warning">The weather feed is switched off, so these sliders have no effect. Restore it on Drift &amp; Resilience.</div>}
          </div>
        </div>
        <Refreshing active={loading && !!r} label="Re-scoring 1,200 segments with the real model…">
        <div className="space-y-4">
          {!r ? !err && <Skeleton className="h-96" label="Scoring 1,200 segments with the what-if forecast…" /> : (
            <>
              <div className="grid grid-cols-2 gap-3 @wide:grid-cols-4">
                <Kpi label="Segments flagged (≥25%)" value={fmtNum(r.flagged)} hint={`normal day: ${r.baseline_flagged}`} tone={r.flagged > r.patrol.capacity ? "rose" : "sky"} />
                <Kpi label="Critical / High" value={`${r.bands.Critical} / ${r.bands.High}`} hint={`and ${fmtNum(r.bands.Medium)} Medium`} tone="amber" />
                <Kpi label="Patrol capacity" value={`${r.patrol.assigned}/${r.patrol.capacity}`} hint={r.patrol.unpatrolled ? `${r.patrol.unpatrolled} flagged left unpatrolled` : "all flagged segments covered"} tone={r.patrol.unpatrolled ? "rose" : "emerald"} />
                <Kpi label="Expected customers at risk" value={fmtNum(Math.round(r.customers_at_risk))} hint="chance × customers, flagged lines" />
              </div>
              <Card title="Average chance of an outage by zone, next 72 hours" subtitle="Your forecast next to a normal day">
                <div className="scroll-x"><div className="@max-wide:min-w-[40rem] h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={r.zones.map((z) => ({ zone: z.zone.replace(" ", "\n"), normal: z.base_mean, whatif: z.mean_prob }))}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="zone" tick={{ fontSize: 11 }} interval={0} />
                      <YAxis tickFormatter={(v) => `${Math.round(v * 100)}%`} tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v) => fmtPct(Number(v), 1)} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="normal" name="Normal day" fill="var(--input)" isAnimationActive={false} />
                      <Bar dataKey="whatif" name="What-if forecast" fill="var(--info)" isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div></div>
              </Card>
              <Card title="Top segments to patrol" subtitle="Ranked by chance × customers, with the model's own reasons">
                {r.top.length === 0 ? <p className="text-sm text-muted-foreground">No segment crosses the 25% flag threshold under this forecast.</p> : (
                  <div className="scroll-x"><table className="@max-wide:min-w-[38rem] w-full text-xs tabular-nums">
                    <thead className="text-left uppercase text-muted-foreground"><tr><th className="py-1"><Term>Segment</Term></th><th><Term>Zone</Term></th><th className="text-right"><Term>Normal</Term></th><th className="text-right"><Term>What-if</Term></th><th className="pl-2"><Term>Band</Term></th><th className="text-right"><Term align="right">Cust.</Term></th><th className="pl-3"><Term>Top reasons (TreeSHAP)</Term></th></tr></thead>
                    <tbody>
                      {r.top.map((s) => (
                        <tr key={s.segment_id} className="border-t border-border align-top">
                          <td className="py-1.5 font-mono">{s.segment_id}<div className="text-[10px] text-muted-foreground">{s.feeder_id}</div></td>
                          <td>{s.zone}</td>
                          <td className="text-right text-muted-foreground">{fmtPct(s.base_prob, 1)}</td>
                          <td className="text-right font-semibold">{fmtPct(s.prob, 1)}</td>
                          <td className="pl-2"><RiskPill band={s.band} /></td>
                          <td className="text-right">{s.customers}</td>
                          <td className="pl-3 text-muted-foreground">{s.reasons.join(" · ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                )}
              </Card>
            </>
          )}
        </div>
        </Refreshing>
      </div>
    </div>
  );
}
