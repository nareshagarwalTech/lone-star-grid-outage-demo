"use client";

import { useState } from "react";
import { Button, Card, InfoTip, LearnNote } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import { comparisonText, requirementLines, type Comparison, type Outcome, type PlanCheck, type PlanCrew, type PlanView, type Requirements } from "@/lib/planner";

export type Decision = "saving" | "waiting" | "approved" | "rejected" | "lost" | "recorded";

export function Understood({ r }: { r: Requirements }) {
  return (
    <div className="rounded-lg bg-muted p-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">How it understood your goal<InfoTip text="Claude turned your words into these limits. Every plan is then checked against them by code, not by Claude." /></div>
      <ul className="mt-1.5 flex flex-wrap gap-1.5">{requirementLines(r).map((x) => <li key={x} className="rounded-md bg-card px-2 py-1 text-xs font-medium text-foreground ring-1 ring-border">{x}</li>)}</ul>
      {r.assumptions.length > 0 && <p className="mt-2 text-xs text-warning"><b>Assumed:</b> {r.assumptions.join(" ")}</p>}
    </div>
  );
}

function Checks({ checks }: { checks: PlanCheck[] }) {
  return (
    <ul className="space-y-1.5 text-sm">
      {checks.map((c) => (
        <li key={c.id} className="flex gap-2">
          <span aria-label={c.ok ? "Passed" : "Failed"} role="img" className={`font-bold ${c.ok ? "text-success" : "text-destructive"}`}>{c.ok ? "✓" : "✗"}</span>
          <span className="min-w-0"><span className="text-foreground">{c.check}</span> <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{c.detail}</span></span>
        </li>
      ))}
    </ul>
  );
}

function Figure({ label, value, hint, tip }: { label: string; value: string; hint?: string; tip?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-border px-3 py-2">
      <div className="text-xs text-muted-foreground">{label}{tip && <InfoTip text={tip} />}</div>
      <div className="text-xl font-semibold tabular-nums text-foreground">{value}</div>
      {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

function CrewRow({ c }: { c: PlanCrew }) {
  return (
    <details className="group border-b border-border last:border-0">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-1 py-2.5 text-sm hover:bg-muted [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="w-3 shrink-0 text-muted-foreground transition group-open:rotate-90">▸</span>
        <span className="min-w-0 flex-1"><b className="text-foreground">Crew {c.crew}</b> <span className="text-muted-foreground">{c.team}</span><span className="block text-xs text-muted-foreground">{c.zones.join(", ")}</span></span>
        <span className="shrink-0 text-right text-xs tabular-nums text-muted-foreground">{c.lines} lines<span className="block">{fmtNum(c.expected_customers)} customers</span></span>
      </summary>
      <ol className="mb-3 space-y-1 pl-6 text-xs">
        {c.stops.map((s) => (
          <li key={s.segment_id} className="flex justify-between gap-3">
            <span className="min-w-0"><span className="tabular-nums text-muted-foreground">{s.stop}.</span> <span className="font-mono text-foreground">{s.segment_id}</span> <span className="text-muted-foreground">{s.zone}</span>{s.serves && <span className="block pl-4 font-medium text-violet">Serves {s.serves}</span>}</span>
            <span className="shrink-0 text-right tabular-nums text-muted-foreground">{s.probability} risk · {fmtNum(s.customers)}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}

function Crews({ plan }: { plan: PlanView }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-foreground">Crews<InfoTip text="Open a crew to see its lines in patrol order, with each line's chance of failing in the next 72 hours and the customers it serves." /></h3>
      <div className="mt-1">{plan.crews.map((c) => <CrewRow key={c.crew} c={c} />)}</div>
    </div>
  );
}

function Versus({ plan, c }: { plan: PlanView; c: Comparison }) {
  const rows: [string, string, string][] = [
    ["Limits met", `${c.planner_checks_passed} of ${c.checks_total}`, `${c.checks_passed} of ${c.checks_total}`],
    ["Customers covered", fmtNum(plan.metrics.expected_customers_covered), fmtNum(c.metrics.expected_customers_covered)],
    ["Critical-site lines", `${plan.metrics.critical_site_lines_covered} of ${plan.metrics.critical_site_lines_at_risk}`, `${c.metrics.critical_site_lines_covered} of ${c.metrics.critical_site_lines_at_risk}`],
  ];
  const broken = c.checks.filter((x) => !x.ok);
  return (
    <div className="rounded-lg border border-border p-3">
      <h3 className="text-sm font-semibold text-foreground">Compared with the ranked list<InfoTip text="The patrol plan on Storm Operations: a fixed formula that ranks lines by risk, customers and critical sites. It gets the same number of crews and the same checks." /></h3>
      <p className="mt-1 text-sm text-foreground">{comparisonText(plan, c)}</p>
      <table className="mt-2 w-full text-sm tabular-nums">
        <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 font-medium"><span className="sr-only">Measure</span></th><th className="py-1 text-right font-medium">Planner</th><th className="py-1 text-right font-medium">Ranked list</th></tr></thead>
        <tbody>{rows.map(([k, a, b]) => <tr key={k} className="border-t border-border"><td className="py-1.5 pr-2 text-muted-foreground">{k}</td><td className="py-1.5 text-right font-semibold text-foreground">{a}</td><td className="py-1.5 pl-3 text-right text-foreground">{b}</td></tr>)}</tbody>
      </table>
      {broken.length > 0 && <p className="mt-2 text-xs text-muted-foreground"><b>The ranked list breaks:</b> {broken.map((x) => `${x.check} (${x.detail})`).join("; ")}</p>}
    </div>
  );
}

const ENDED: Record<Exclude<Decision, "waiting">, { text: string; tone: string }> = {
  saving: { text: "Saving the plan so that you can decide…", tone: "bg-info-soft text-info" },
  approved: { text: "Approved. The plan is saved. No crews were sent: the Storm Duty Officer does that.", tone: "bg-success-soft text-success" },
  rejected: { text: "Rejected. Nothing was saved.", tone: "bg-muted text-foreground" },
  lost: { text: "This plan can no longer be approved, because the demo was reset or the server restarted. Nothing was saved. Run the goal again to get a new one.", tone: "bg-warning-soft text-warning" },
  recorded: { text: "This is a recording of an earlier run, so there is nothing to approve.", tone: "bg-muted text-foreground" },
};

export function PlanResult({ o, decision, onDecide }: { o: Outcome; decision: Decision; onDecide: (d: "approve" | "reject") => Promise<void> }) {
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const go = async (d: "approve" | "reject") => { setBusy(d); try { await onDecide(d); } finally { setBusy(null); } };
  const plan = o.plan;
  if (o.kind !== "plan" || !plan) {
    const title = { refused: "The planner refused this goal", cannot_meet: "This goal can't be met", stopped: "The run stopped without a plan", plan: "" }[o.kind];
    return (
      <Card title={title} tip="A run can end without a plan. Nothing is saved, and nobody is asked to approve anything.">
        <div className="space-y-3">
          <p className="text-sm text-foreground">{o.reason}</p>
          {!!o.outcome?.suggestions?.length && <div className="text-sm text-foreground"><b>What would help:</b><ul className="mt-1 list-disc space-y-0.5 pl-5">{o.outcome.suggestions.map((s) => <li key={s}>{s}</li>)}</ul></div>}
          {o.requirements && <Understood r={o.requirements} />}
          {plan && (
            <div className="rounded-lg border border-border p-3">
              <h3 className="mb-2 text-sm font-semibold text-foreground">The closest plan ({plan.plan_id}), which can&apos;t be approved</h3>
              <Checks checks={plan.checks} />
            </div>
          )}
        </div>
      </Card>
    );
  }
  const m = plan.metrics, x = o.outcome;
  return (
    <Card title={decision === "waiting" ? "Proposed plan: your decision is needed" : "Proposed plan"} subtitle={`${o.storm ?? ""} · version ${plan.plan_id} of ${o.history?.length ?? 1} built`}
      tip="A proposal only. Approving saves the plan. It does not send crews or touch the grid.">
      <div className="space-y-4">
        <div className="text-sm leading-relaxed text-foreground">
          <p>{x?.summary}</p>
          {!!x?.tradeoffs?.length && <><p className="mt-2 font-semibold text-foreground">What it gives up</p><ul className="list-disc space-y-0.5 pl-5">{x.tradeoffs.map((t) => <li key={t}>{t}</li>)}</ul></>}
          <p className="mt-1 text-xs text-muted-foreground">{x?.written_by === "code" ? "This summary was written by code, not by Claude." : "Written by Claude. Code checked that every number came from a tool, but not the wording around it. Trust the checks and figures below first."}</p>
        </div>
        {decision === "waiting" ? (
          <div className="rounded-lg border-2 border-violet/30 bg-violet-soft p-3">
            <p className="text-sm text-foreground"><b>Approve</b> saves this plan. <b>Reject</b> discards it. Neither sends crews.</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Button variant="secondary" className="min-h-11 w-full" disabled={!!busy} loading={busy === "reject"} onClick={() => go("reject")}>Reject</Button>
              <Button className="min-h-11 w-full" disabled={!!busy} loading={busy === "approve"} onClick={() => go("approve")}>Approve plan</Button>
            </div>
          </div>
        ) : <p role="status" className={`rounded-lg px-3 py-2 text-sm ${ENDED[decision].tone}`}>{ENDED[decision].text}</p>}
        <div className="grid grid-cols-2 gap-2 @3xl:grid-cols-4 @wide:grid-cols-2 @7xl:grid-cols-4">
          <Figure label="Customers covered" value={fmtNum(m.expected_customers_covered)} hint={`${m.percent_of_expected_customers}% of those at risk`} tip="Expected customer interruptions on the lines in the plan: each line's chance of failing times the customers it serves, added up." />
          <Figure label="Lines to patrol" value={fmtNum(m.lines_planned)} hint={m.unused_places ? `${m.unused_places} places unused` : "Every place used"} />
          <Figure label="Crews used" value={fmtNum(m.crews_used)} hint={m.crews_held_back ? `${m.crews_held_back} held back` : "None held back"} />
          <Figure label="Left unpatrolled" value={fmtNum(m.at_risk_lines_not_patrolled)} hint={`${fmtNum(m.expected_customers_not_covered)} customers`} tip="Lines at risk that no crew reaches in this plan. This is the risk that remains." />
        </div>
        {o.requirements && <Understood r={o.requirements} />}
        <div><h3 className="mb-2 text-sm font-semibold text-foreground">Checked by code<InfoTip text="Worked out from the plan's own lines. A plan that fails one of these can't be handed over, whatever Claude says about it." /></h3><Checks checks={plan.checks} />
          <p className="mt-2 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground"><b>Assumed, not checked:</b> patrols finish before the storm arrives. Crews may not work in wind above 45 mph (SOP-006), so storm wind is not a check here.</p></div>
        {o.comparison && <Versus plan={plan} c={o.comparison} />}
        <Crews plan={plan} />
        {!!x?.procedures?.length && <p className="text-xs text-muted-foreground"><b>Procedures used:</b> {x.procedures.map((p) => `${p.id} ${p.title}`).join("; ")}</p>}
        <LearnNote title="How to say it">Claude chose the strategy. Code owns the numbers and the limits. The comparison is there because an agent has to earn its cost: when a fixed formula does as well, use the formula.</LearnNote>
      </div>
    </Card>
  );
}
