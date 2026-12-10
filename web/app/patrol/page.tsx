"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/components/AppState";
import { PatrolPlanTable } from "@/components/PatrolPlanTable";
import { Button, Card, ErrorBox, PageHeader, RiskPill, ShapBars, Skeleton, Term } from "@/components/ui";
import { api, fmtPct, modeLabel } from "@/lib/api";
import type { FindingResult, PatrolLabel, PatrolPlan } from "@/lib/types";

const TYPES = ["VEGETATION_ENCROACHMENT", "DAMAGED_EQUIPMENT", "ANIMAL_GUARD_MISSING", "NO_ISSUE_FOUND", "OTHER"];

export default function Patrol() {
  const { version, toast, bump, health } = useApp();
  const [plan, setPlan] = useState<PatrolPlan | null>(null);
  const [labels, setLabels] = useState<PatrolLabel[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState({ segment_id: "", finding_type: "VEGETATION_ENCROACHMENT", severity: 4, notes: "", crew_id: "Crew-01" });
  const [result, setResult] = useState<FindingResult | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search).get("segment");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (qs) setForm((f) => ({ ...f, segment_id: qs }));
  }, []);
  useEffect(() => {
    api.patrolPlan().then((p) => {
      setPlan(p);
      setForm((f) => (f.segment_id || !p.segments[0] ? f : { ...f, segment_id: p.segments[0].segment_id, crew_id: p.segments[0].crew_id }));
    }).catch((e) => setErr(String(e)));
    api.labels().then(setLabels).catch(() => undefined);
  }, [version]);

  const submit = async (override?: Partial<typeof form>) => {
    const body = { ...form, ...override };
    if (!body.segment_id) return;
    setSubmitting(true);
    try {
      const r = await api.submitFinding(body);
      setResult(r);
      toast(`${r.segment_id}: ${fmtPct(r.before_score)} → ${fmtPct(r.after_score)} (${r.before_band} → ${r.after_band})`);
      bump();
    } catch (e) {
      toast(String(e), "error");
    } finally {
      setSubmitting(false);
    }
  };
  const top = plan?.segments[0];
  const maxAbs = result ? Math.max(...[...result.before_shap, ...result.after_shap].map((s) => Math.abs(s.contribution))) : 1;

  return (
    <div>
      <PageHeader step="Step 4 · Feedback loop" title="Patrol Feedback"
        subtitle="Field findings — including NO_ISSUE_FOUND negatives — become labels in gold_patrol_labels, update the segment's real model features, and trigger an immediate LightGBM rescore."
        right={<span className="text-xs text-slate-500">Active mode: <b>{health ? modeLabel(health.mode) : "—"}</b></span>} />
      {err && <ErrorBox error={err} />}
      <div className="grid grid-cols-[380px_minmax(0,1fr)] gap-4">
        <div className="space-y-4">
          <Card title="Quick Finding" subtitle="1-click finding on the #1 ranked patrol segment">
            {top ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span><b>{top.segment_id}</b> · {top.feeder_id}</span>
                  <span className="tabular-nums">{fmtPct(top.calibrated_prob)} <RiskPill band={top.band} /></span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button disabled={submitting} onClick={() => submit({ segment_id: top.segment_id, crew_id: top.crew_id, finding_type: "NO_ISSUE_FOUND", severity: 1, notes: "Quick Finding: clean patrol" })}>
                    Quick Finding: No issue
                  </Button>
                  <Button variant="secondary" disabled={submitting} onClick={() => submit({ segment_id: top.segment_id, crew_id: top.crew_id, finding_type: "VEGETATION_ENCROACHMENT", severity: 4, notes: "Quick Finding: limbs in primary" })}>
                    Quick Finding: Vegetation
                  </Button>
                </div>
              </div>
            ) : plan ? <div className="text-sm text-slate-500">No segments currently flagged (≥ 25%). Trigger a storm or log a finding manually below.</div> : <Skeleton className="h-16" />}
          </Card>
          <Card title="Log a patrol finding">
            <div className="space-y-2 text-sm">
              <label className="block text-xs text-slate-500">Segment ID
                <input value={form.segment_id} onChange={(e) => setForm({ ...form, segment_id: e.target.value.toUpperCase() })} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1" />
              </label>
              <label className="block text-xs text-slate-500">Finding type
                <select value={form.finding_type} onChange={(e) => setForm({ ...form, finding_type: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1">
                  {TYPES.map((t) => <option key={t}>{t}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs text-slate-500">Severity (1–5)
                  <input type="number" min={1} max={5} value={form.severity} onChange={(e) => setForm({ ...form, severity: Number(e.target.value) })} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1" />
                </label>
                <label className="block text-xs text-slate-500">Crew
                  <input value={form.crew_id} onChange={(e) => setForm({ ...form, crew_id: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1" />
                </label>
              </div>
              <label className="block text-xs text-slate-500">Notes
                <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1" />
              </label>
              <Button className="w-full" disabled={submitting || !form.segment_id} onClick={() => submit()}>Submit finding & rescore</Button>
            </div>
          </Card>
        </div>
        <div className="space-y-4">
          {result ? (
            <Card title={`Live rescore · ${result.segment_id} · ${result.finding_type}`} subtitle={`Label ${result.label_id} appended to gold_patrol_labels`}>
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
                <div className="rounded-lg bg-slate-50 p-3 text-center">
                  <div className="text-xs text-slate-500">Before</div>
                  <div className="text-3xl font-semibold tabular-nums">{fmtPct(result.before_score)}</div>
                  <RiskPill band={result.before_band} />
                </div>
                <div className="text-2xl text-slate-400">→</div>
                <div className={`rounded-lg p-3 text-center ${result.after_score > result.before_score ? "bg-rose-50" : "bg-emerald-50"}`}>
                  <div className="text-xs text-slate-500">After</div>
                  <div className="text-3xl font-semibold tabular-nums">{fmtPct(result.after_score)}</div>
                  <RiskPill band={result.after_band} />
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                {Object.entries(result.feature_updates).map(([k, v]) => (
                  <span key={k} className="rounded-full bg-sky-50 px-2 py-0.5 text-sky-800 ring-1 ring-sky-200">
                    <span className="font-mono">{k}</span>: {Number(v.before).toFixed(2)} → <b>{Number(v.after).toFixed(2)}</b>
                  </span>
                ))}
              </div>
              <div className="mt-4 grid grid-cols-2 gap-6">
                <div><div className="mb-2 text-sm font-semibold"><Term>SHAP before</Term></div><ShapBars items={result.before_shap.slice(0, 6)} max={maxAbs} /></div>
                <div><div className="mb-2 text-sm font-semibold"><Term>SHAP after</Term></div><ShapBars items={result.after_shap.slice(0, 6)} max={maxAbs} /></div>
              </div>
            </Card>
          ) : (
            <Card title="Live rescore"><p className="text-sm text-slate-500">Submit a finding to see the before/after calibrated score and SHAP diff.</p></Card>
          )}
          <Card title="Current patrol plan" subtitle={plan ? `${plan.assigned} of ${plan.flagged_total} flagged segments assigned · ${modeLabel(plan.mode)}` : ""}>
            {plan ? <PatrolPlanTable plan={plan} onSelect={(id) => setForm((f) => ({ ...f, segment_id: id }))} maxRows={30} /> : <Skeleton className="h-40" />}
          </Card>
          <Card title="Patrol labels (gold_patrol_labels)">
            {labels.length === 0 ? <p className="text-sm text-slate-500">No findings logged yet.</p> : (
              <table className="w-full text-sm tabular-nums">
                <thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-1">Segment</th><th>Finding</th><th>Sev</th><th>Crew</th><th className="text-right">Before</th><th className="text-right">After</th></tr></thead>
                <tbody>
                  {labels.map((l) => (
                    <tr key={l.label_id} className="border-t border-slate-100">
                      <td className="py-1.5 font-medium">{l.segment_id}</td><td className="text-xs">{l.finding_type}</td><td>{l.severity}</td><td className="text-xs">{l.crew_id}</td>
                      <td className="text-right">{fmtPct(l.before_score)}</td><td className="text-right font-semibold">{fmtPct(l.after_score)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
