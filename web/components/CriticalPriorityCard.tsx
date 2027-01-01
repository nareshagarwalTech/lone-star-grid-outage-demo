"use client";

import { useApp } from "@/components/AppState";
import { CriticalBadge } from "@/components/PatrolPlanTable";
import { Card, LearnNote, Term, Hint } from "@/components/ui";
import { fmtNum, fmtPct } from "@/lib/api";
import { explain } from "@/lib/glossary";
import type { PatrolPlan } from "@/lib/types";

const WEIGHT_LABEL: Record<string, string> = {
  hospital: "Hospital", life_support: "Life-support", emergency_911: "911 dispatch", water: "Water / wastewater", shelter: "Shelter",
};

/** Risk vs consequence: the business rule that sits after the model in the patrol ranking. */
export function CriticalPriorityCard({ plan, reserved, onChange, busy, onSelect }: {
  plan: PatrolPlan;
  reserved: number;
  onChange: (o: { critical_priority: boolean; reserved_crews: number }) => void;
  busy?: boolean;
  onSelect?: (id: string) => void;
}) {
  const { plain } = useApp();
  const c = plan.critical;
  if (!c) return null;
  const on = c.enabled;
  const lf = c.leapfrogs[0];
  return (
    <Card className="mt-4" tip={explain("Critical sites")?.what} title={plain ? "Critical sites: risk vs consequence" : "Critical-load priority (business layer after the model)"}
      subtitle={plain
        ? "The model says how likely a line is to fail. This rule adds how bad it would be: hospitals, life-support customers, 911 centres and water pumps go up the list."
        : "priority = calibrated_prob × customers × criticality_weight · critical loads join at a lower bar · optional reserved crews. The model and its probabilities are unchanged."}
      right={
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="whitespace-nowrap text-muted-foreground"><Term>Reserved crews</Term></span>
          <select aria-label="Reserved crews" disabled={!on || busy} value={reserved} onChange={(e) => onChange({ critical_priority: on, reserved_crews: Number(e.target.value) })}
            className="rounded-md border border-border px-1.5 py-1 tabular-nums disabled:opacity-50">
            {[0, 1, 2].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <Hint text="Turns the critical-site rule on or off. Only the order of the patrol list changes, not the risk scores.">
          <button disabled={busy} onClick={() => onChange({ critical_priority: !on, reserved_crews: reserved })}
            className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold ring-1 transition disabled:opacity-50 ${on ? "bg-violet text-violet-foreground ring-violet" : "bg-card text-muted-foreground ring-border"}`}>
            Critical-load priority: {on ? "ON" : "OFF"}
          </button>
          </Hint>
        </div>
      }>
      <div className="grid grid-cols-1 gap-4 text-sm @mid:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-violet-soft p-2 ring-1 ring-violet/30">
              <div className="text-2xl font-semibold tabular-nums text-violet">{c.assigned}</div>
              <div className="text-[11px] text-muted-foreground"><Term k="Critical on plan">critical segments on the plan</Term></div>
            </div>
            <div className="rounded-lg bg-violet-soft p-2 ring-1 ring-violet/30">
              <div className="text-2xl font-semibold tabular-nums text-violet">{c.added_below_threshold}</div>
              <div className="text-[11px] text-muted-foreground"><Term k="Critical added">{`added below the ${fmtPct(c.flag_threshold, 0)} bar`}</Term></div>
            </div>
            <div className={`rounded-lg p-2 ring-1 ${c.unpatrolled ? "bg-destructive-soft ring-destructive/30" : "bg-success-soft ring-success/30"}`}>
              <div className={`text-2xl font-semibold tabular-nums ${c.unpatrolled ? "text-destructive" : "text-success"}`}>{c.unpatrolled}</div>
              <div className="text-[11px] text-muted-foreground"><Term k="Critical unpatrolled">critical segments left unpatrolled</Term></div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
            {Object.entries(c.weights).map(([k, w]) => (
              <span key={k} className="rounded-full bg-muted px-2 py-0.5 ring-1 ring-border">{WEIGHT_LABEL[k] ?? k} <b>×{w}</b></span>
            ))}
            <span className="rounded-full bg-muted px-2 py-0.5 ring-1 ring-border">Everything else <b>×1</b></span>
          </div>
          <div className="mt-2 text-xs text-muted-foreground">
            {on
              ? <>Critical sites join the list at <b>{fmtPct(c.threshold, 0)}</b> (others at {fmtPct(c.flag_threshold, 0)}). {c.reserved_crews > 0 ? <>{c.reserved_crews} crew{c.reserved_crews > 1 ? "s" : ""} held for critical sites ({c.reserved_used} of {c.reserved_slots} slots used, the rest go back to the general pool).</> : "No crews reserved."}</>
              : <>OFF: plain ranking by probability × customers. Critical sites are found by the {fmtPct(c.flag_threshold, 0)} bar only, so {c.flagged - c.assigned > 0 ? <b>{c.flagged - c.assigned} of {c.flagged}</b> : "some"} critical segments the model flags miss the crews.</>}
          </div>
        </div>
        <div>
          {on && lf ? (
            <button onClick={() => onSelect?.(lf.segment_id)} className="w-full rounded-xl border border-violet/30 bg-violet-soft/60 p-3 text-left hover:bg-violet-soft">
              <div className="mb-1 flex flex-wrap items-center gap-2"><CriticalBadge type={plan.segments.find((s) => s.segment_id === lf.segment_id)?.critical_type ?? null} label={lf.critical_label} weight={lf.weight} /><span className="text-xs text-muted-foreground">Example from this storm</span></div>
              <div className="font-semibold text-foreground">
                {lf.segment_id} feeds {lf.critical_site}. It is only <span className="text-violet">{fmtPct(lf.prob, 0)}</span> likely to fail, yet it ranks <span className="text-violet">#{lf.rank}</span>, ahead of {lf.beats_segment_id} in {lf.beats_zone} at <span className="text-destructive">{fmtPct(lf.beats_prob, 0)}</span> (#{lf.beats_rank}).
              </div>
              <div className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {plain
                  ? <>A failure there would cut power to {lf.critical_label === "Hospital" ? "a hospital" : `a ${lf.critical_label.toLowerCase()} site`}, so its priority is multiplied by {lf.weight}. The model&apos;s {fmtPct(lf.prob, 0)} is not changed; only the order of the patrol list is. In all, it is ahead of {fmtNum(lf.beats_count)} ordinary segments that are more likely to fail.</>
                  : <>Priority {fmtPct(lf.prob, 0)} × {lf.customers} cust × {lf.weight} = {fmtNum(lf.prob * lf.customers * lf.weight, 0)} vs {fmtPct(lf.beats_prob, 0)} × {lf.beats_customers} cust × 1 = {fmtNum(lf.beats_prob * lf.beats_customers, 0)}. Outranks {fmtNum(lf.beats_count)} higher-probability ordinary segments. Calibrated probability untouched.</>}
              </div>
            </button>
          ) : (
            <div className="rounded-xl border border-border bg-muted p-3 text-xs text-muted-foreground">
              {on ? "No critical segment outranks a higher-probability line in this storm." : "Turn critical-load priority ON to see a low-probability hospital or water-pump line move ahead of higher-probability lines."}
            </div>
          )}
          {on && c.leapfrogs.length > 1 && (
            <div className="mt-2 space-y-0.5 text-xs text-muted-foreground">
              {c.leapfrogs.slice(1, 4).map((l) => (
                <div key={l.segment_id}><button className="font-medium text-info hover:underline" onClick={() => onSelect?.(l.segment_id)}>{l.segment_id}</button> · {l.critical_site}: {fmtPct(l.prob, 0)} → rank #{l.rank}, ahead of a {fmtPct(l.beats_prob, 0)} line</div>
              ))}
            </div>
          )}
        </div>
      </div>
      <LearnNote className="mt-3" title="Risk vs consequence: how to say it">
        <p>&quot;I keep risk and consequence separate. The model predicts the chance of failure, from physics and data; a hospital doesn&apos;t make a pole weaker, so criticality never goes into the model. A business layer multiplies the probability by impact: customers × a criticality weight. Critical sites also join the list at {fmtPct(c.threshold, 0)} instead of {fmtPct(c.flag_threshold, 0)}, and one crew can be reserved so they are never crowded out by a big storm.&quot;</p>
        <p className="mt-1">Analogy: an ER nurse. The model says how sick each patient is; triage also asks who they are. Weights are set by operations and regulators (critical-customer registries), not learned, and can be changed without retraining.</p>
      </LearnNote>
    </Card>
  );
}
