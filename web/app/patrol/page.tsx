"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/components/AppState";
import { PatrolPlanTable } from "@/components/PatrolPlanTable";
import { Button, Card, ErrorBox, PageHeader, RiskPill, ShapBars, Skeleton, Term } from "@/components/ui";
import { api, fmtPct, modeLabel } from "@/lib/api";
import { explain } from "@/lib/glossary";
import type { FindingResult, PatrolLabel, PatrolPlan } from "@/lib/types";

const TYPES = ["VEGETATION_ENCROACHMENT", "DAMAGED_EQUIPMENT", "ANIMAL_GUARD_MISSING", "NO_ISSUE_FOUND", "OTHER"];
const FINDING: Record<string, { label: string; next: string }> = {
  VEGETATION_ENCROACHMENT: { label: "Trees or branches too close to the line", next: "Schedule a tree-trim crew for this segment." },
  DAMAGED_EQUIPMENT: { label: "Damaged equipment", next: "Raise a repair work order." },
  ANIMAL_GUARD_MISSING: { label: "Animal guard missing", next: "Raise a work order to fit an animal guard." },
  NO_ISSUE_FOUND: { label: "Checked: no problem found", next: "The segment can move down the patrol list." },
  OTHER: { label: "Other", next: "Review the crew's notes." },
};
const FEATURE_NAME: Record<string, string> = {
  canopy_density: "Tree cover over the line", trim_overdue_years: "Tree trimming overdue (years)", years_since_trim: "Years since last trim",
  condition_score: "Equipment condition (1 good – 5 poor)", days_since_clean_patrol: "Days since a clean patrol",
};
/** The page opens on the first planned line below this, because a finding hardly moves a line that is already near 100%. */
const ROOM_TO_MOVE = 0.6;
const fmtFeat = (k: string, v: number) => (k === "canopy_density" ? `${Math.round(v * 100)}%` : Number(v).toFixed(k === "condition_score" || k === "days_since_clean_patrol" ? 0 : 1));

function explainChange(r: FindingResult): { headline: string; body: string; tone: string } {
  const d = r.after_score - r.before_score;
  const f = FINDING[r.finding_type] ?? FINDING.OTHER;
  if (d > 0.005) return { tone: "bg-destructive-soft text-destructive", headline: `Risk went up from ${fmtPct(r.before_score)} to ${fmtPct(r.after_score)}.`,
    body: `The crew found a problem, so the model now rates this segment as more likely to fail. Next step: ${f.next}` };
  if (d < -0.005) return { tone: "bg-success-soft text-success", headline: `Risk went down from ${fmtPct(r.before_score)} to ${fmtPct(r.after_score)}.`,
    body: `The crew's check lowers the chance of an outage here. ${f.next}` };
  if (r.finding_type === "NO_ISSUE_FOUND") return { tone: "bg-muted text-foreground", headline: `Risk stayed at ${fmtPct(r.after_score)}.`,
    body: "Nothing was wrong on the ground, but the main driver here is the storm forecast (wind, lightning), which a patrol can't change. The finding is still saved." };
  return { tone: "bg-warning-soft text-warning", headline: `Risk stays ${r.after_band} at ${fmtPct(r.after_score)}. The crew confirmed what the model expected.`,
    body: `This segment was already rated ${r.before_band.toLowerCase()} (near the top of the scale), so the finding confirms the risk rather than raising it further. The segment's details were updated (see below) and the finding is saved. Next step: ${f.next}` };
}

export default function Patrol() {
  const { version, toast, bump, health, plain } = useApp();
  const [plan, setPlan] = useState<PatrolPlan | null>(null);
  const [labels, setLabels] = useState<PatrolLabel[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState({ segment_id: "", finding_type: "VEGETATION_ENCROACHMENT", severity: 4, notes: "", crew_id: "Crew-01" });
  const [result, setResult] = useState<FindingResult | null>(null);
  const [submitting, setSubmitting] = useState<string | null>(null);

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search).get("segment");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (qs) setForm((f) => ({ ...f, segment_id: qs }));
  }, []);
  useEffect(() => {
    api.patrolPlan().then((p) => {
      setPlan(p);
      setErr(null);
      const first = p.segments.find((s) => s.calibrated_prob < ROOM_TO_MOVE) ?? p.segments[0];
      setForm((f) => (f.segment_id || !first ? f : { ...f, segment_id: first.segment_id, crew_id: first.crew_id }));
    }).catch((e) => setErr(e instanceof Error ? e.message : String(e)));
    api.labels().then(setLabels).catch(() => undefined);
  }, [version]);

  const submit = async (override?: Partial<typeof form>) => {
    const body = { ...form, ...override };
    if (!body.segment_id) return;
    setSubmitting(override?.finding_type && override.notes?.startsWith("Quick") ? override.finding_type : "form");
    try {
      const r = await api.submitFinding(body);
      setResult(r);
      setForm((f) => ({ ...f, segment_id: r.segment_id, crew_id: body.crew_id }));
      toast(`${r.segment_id}: ${fmtPct(r.before_score)} → ${fmtPct(r.after_score)} (${r.before_band} → ${r.after_band})`);
      bump();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setSubmitting(null);
    }
  };
  // A quick finding is logged on the chosen line only, also when that line is not in the plan. Never on another one.
  const chosen = form.segment_id.trim();
  const top = plan?.segments.find((x) => x.segment_id === chosen);
  const quick = { segment_id: chosen, crew_id: top?.crew_id ?? form.crew_id };
  const maxAbs = result ? Math.max(...[...result.before_shap, ...result.after_shap].map((s) => Math.abs(s.contribution))) : 1;

  return (
    <div>
      <PageHeader title="Patrol Feedback"
        subtitle={plain
          ? "When a crew checks a line, they report what they found. The system updates that segment's details straight away, re-scores its risk, and saves the finding, including when nothing was wrong."
          : "Field findings — including NO_ISSUE_FOUND negatives — are stored in gold_patrol_labels, update the segment's real model features, and trigger an immediate LightGBM rescore."}
        right={<span className="text-xs text-muted-foreground">Active mode: <b>{health ? modeLabel(health.mode) : "—"}</b></span>} />
      {err && <ErrorBox error={err} onRetry={bump} />}
      <div className="grid grid-cols-1 gap-4 @mid:grid-cols-[320px_minmax(0,1fr)] @wide:grid-cols-[380px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card title="Quick Finding" subtitle={plain ? "Report a finding for the selected segment in one click" : "1-click finding on the selected patrol segment"}>
            {plan && chosen ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span><b>{chosen}</b>{top && ` · ${top.feeder_id}`}</span>
                  {top ? <span className="tabular-nums">{fmtPct(top.calibrated_prob)} <RiskPill band={top.band} /></span> : <span className="text-xs text-muted-foreground">Not in the current plan</span>}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button disabled={!!submitting} loading={submitting === "NO_ISSUE_FOUND"} onClick={() => submit({ ...quick, finding_type: "NO_ISSUE_FOUND", severity: 1, notes: "Quick Finding: clean patrol" })}>
                    {plain ? "Crew found no problem" : "Quick Finding: No issue"}
                  </Button>
                  <Button variant="secondary" disabled={!!submitting} loading={submitting === "VEGETATION_ENCROACHMENT"} onClick={() => submit({ ...quick, finding_type: "VEGETATION_ENCROACHMENT", severity: 4, notes: "Quick Finding: limbs in primary" })}>
                    {plain ? "Crew found trees too close" : "Quick Finding: Vegetation"}
                  </Button>
                </div>
                {top && top.calibrated_prob >= ROOM_TO_MOVE && <p className="text-xs text-muted-foreground">This line is already near the top of the scale, so a finding may change it only a little.</p>}
              </div>
            ) : plan ? <div className="text-sm text-muted-foreground">No segments currently flagged (≥ 25%). Trigger a storm or log a finding manually below.</div> : <Skeleton className="h-16" />}
          </Card>
          <Card title="Log a patrol finding">
            <div className="space-y-2 text-sm">
              <label className="block text-xs text-muted-foreground"><Term>Segment ID</Term>
                <input value={form.segment_id} onChange={(e) => setForm({ ...form, segment_id: e.target.value.toUpperCase() })} className="mt-1 w-full rounded-md border border-border px-2 py-1" />
              </label>
              <label className="block text-xs text-muted-foreground"><Term>Finding type</Term>
                <select value={form.finding_type} onChange={(e) => setForm({ ...form, finding_type: e.target.value })} className="mt-1 w-full rounded-md border border-border px-2 py-1">
                  {TYPES.map((t) => <option key={t} value={t}>{plain ? FINDING[t].label : t}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs text-muted-foreground"><Term k="Severity">{plain ? "How serious (1 minor – 5 urgent)" : "Severity (1–5)"}</Term>
                  <input type="number" min={1} max={5} value={form.severity} onChange={(e) => setForm({ ...form, severity: Math.min(5, Math.max(1, Math.round(Number(e.target.value)) || 1)) })} className="mt-1 w-full rounded-md border border-border px-2 py-1" />
                </label>
                <label className="block text-xs text-muted-foreground"><Term k="Patrol crew">Crew</Term>
                  <input value={form.crew_id} onChange={(e) => setForm({ ...form, crew_id: e.target.value })} className="mt-1 w-full rounded-md border border-border px-2 py-1" />
                </label>
              </div>
              <label className="block text-xs text-muted-foreground"><Term>Notes</Term>
                <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} className="mt-1 w-full rounded-md border border-border px-2 py-1" />
              </label>
              <Button className="w-full" disabled={!!submitting || !form.segment_id} loading={submitting === "form"} onClick={() => submit()}>{submitting === "form" ? (plain ? "Saving and updating risk…" : "Rescoring…") : plain ? "Save finding and update risk" : "Submit finding & rescore"}</Button>
            </div>
          </Card>
        </div>
        <div className="min-w-0 space-y-4">
          {submitting ? (
            <Skeleton className="h-64" label={plain ? "Saving the finding and recalculating risk…" : "Appending label, rebuilding features and rescoring (TreeSHAP)…"} />
          ) : result ? (
            <Card tip={explain("Live rescore")?.what} title={plain ? `Result for ${result.segment_id}: ${FINDING[result.finding_type]?.label ?? result.finding_type}` : `Live rescore · ${result.segment_id} · ${result.finding_type}`}
              subtitle={plain ? "The finding is saved, and the segment's details and risk are updated." : `Label ${result.label_id} appended to gold_patrol_labels`}>
              {(() => { const x = explainChange(result); return (
                <div className={`mb-3 rounded-lg p-3 text-sm ${x.tone}`}><div className="font-semibold">{x.headline}</div><div className="mt-0.5">{x.body}</div></div>
              ); })()}
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 @xl:gap-4">
                <div className="rounded-lg bg-muted p-3 text-center">
                  <div className="text-xs text-muted-foreground"><Term>Before</Term></div>
                  <div className="text-3xl font-semibold tabular-nums">{fmtPct(result.before_score)}</div>
                  <RiskPill band={result.before_band} />
                </div>
                <div className="text-2xl text-muted-foreground">→</div>
                <div className={`rounded-lg p-3 text-center ${result.after_score > result.before_score ? "bg-destructive-soft" : "bg-success-soft"}`}>
                  <div className="text-xs text-muted-foreground"><Term>After</Term></div>
                  <div className="text-3xl font-semibold tabular-nums">{fmtPct(result.after_score)}</div>
                  <RiskPill band={result.after_band} />
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                {Object.entries(result.feature_updates).map(([k, v]) => (
                  <span key={k} className="rounded-full bg-info-soft px-2 py-0.5 text-info ring-1 ring-info/30">
                    {plain ? <>{FEATURE_NAME[k] ?? k}: {fmtFeat(k, v.before)} → <b>{fmtFeat(k, v.after)}</b></> : <><span className="font-mono">{k}</span>: {Number(v.before).toFixed(2)} → <b>{Number(v.after).toFixed(2)}</b></>}
                  </span>
                ))}
              </div>
              <div className="mt-4 grid grid-cols-1 gap-6 @wide:grid-cols-2">
                <div><div className="mb-2 text-sm font-semibold">{plain ? <Term k="SHAP before">Why it was risky (before)</Term> : <Term>SHAP before</Term>}</div><ShapBars items={result.before_shap.slice(0, 6)} max={maxAbs} /></div>
                <div><div className="mb-2 text-sm font-semibold">{plain ? <Term k="SHAP after">Why it is risky (after)</Term> : <Term>SHAP after</Term>}</div><ShapBars items={result.after_shap.slice(0, 6)} max={maxAbs} /></div>
              </div>
            </Card>
          ) : (
            <Card title="Live rescore"><p className="text-sm text-muted-foreground">{plain ? "Report a finding to see how the segment's risk changes and why." : "Submit a finding to see the before/after calibrated score and SHAP diff."}</p></Card>
          )}
          <Card title="Current patrol plan" subtitle={plan ? `${plan.assigned} of ${plan.flagged_total} flagged segments assigned · ${modeLabel(plan.mode)}` : ""}>
            {plan ? <PatrolPlanTable plan={plan} onSelect={(id) => setForm((f) => ({ ...f, segment_id: id }))} maxRows={30} /> : <Skeleton className="h-40" label="Building patrol plan…" />}
          </Card>
          <Card title={plain ? "Findings reported so far" : "Patrol labels (gold_patrol_labels)"} tip={explain("Patrol labels (gold_patrol_labels)")?.what}>
            {labels.length === 0 ? <p className="text-sm text-muted-foreground">No findings logged yet.</p> : (
              <div className="scroll-x"><table className="@max-wide:min-w-[34rem] w-full text-sm tabular-nums">
                <thead className="text-left text-xs uppercase text-muted-foreground"><tr><th className="py-1"><Term>Segment</Term></th><th><Term>Finding</Term></th><th><Term>Sev</Term></th><th><Term k="Patrol crew">Crew</Term></th><th className="text-right"><Term>Before</Term></th><th className="text-right"><Term>After</Term></th></tr></thead>
                <tbody>
                  {labels.map((l) => (
                    <tr key={l.label_id} className="border-t border-border">
                      <td className="py-1.5 font-medium">{l.segment_id}</td><td className="text-xs">{plain ? FINDING[l.finding_type]?.label ?? l.finding_type : l.finding_type}</td><td>{l.severity}</td><td className="text-xs">{l.crew_id}</td>
                      <td className="text-right">{fmtPct(l.before_score)}</td><td className="text-right font-semibold">{fmtPct(l.after_score)}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
