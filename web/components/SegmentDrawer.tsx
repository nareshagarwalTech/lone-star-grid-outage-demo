"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { api, fmtNum, fmtPct } from "@/lib/api";
import type { SegmentDetail } from "@/lib/types";
import { useApp } from "./AppState";
import { CriticalBadge } from "./PatrolPlanTable";
import { RiskPill, ShapBars, Skeleton, Term } from "./ui";

const never = () => () => undefined;

export function SegmentDrawer({ segmentId, onClose }: { segmentId: string | null; onClose: () => void }) {
  const [d, setD] = useState<SegmentDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { version } = useApp();
  useEffect(() => {
    if (!segmentId) return;
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setD(null);
    setErr(null);
    api.segment(segmentId).then((x) => live && setD(x)).catch((e) => live && setErr(String(e)));
    return () => { live = false; };
  }, [segmentId, version]);

  const open = !!segmentId;
  const closeButton = useRef<HTMLButtonElement>(null);
  // The keyboard moves into the panel when it opens and back to where it was when it closes.
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    closeButton.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); before?.focus?.({ preventScroll: true }); };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- pages pass a new onClose each render; it always does the same
  }, [open]);
  const f = d?.features ?? {};
  const num = (k: string) => (typeof f[k] === "number" ? (f[k] as number) : null);
  // Portalled: the page area is a size container, and in some browsers "fixed" inside one follows it, not the screen.
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  if (!inBrowser) return null;
  return createPortal(
    <div role="dialog" aria-label={`Segment ${segmentId ?? ""}`} className={`fixed inset-y-0 right-0 z-[1000] flex w-[440px] max-w-full flex-col border-l border-border bg-card text-foreground shadow-lg transition-[translate,visibility] duration-300 ${open ? "translate-x-0" : "invisible translate-x-full"}`}>
      <div className="flex items-center justify-between border-b border-border px-5 py-3">
        <div>
          <div className="text-xs uppercase tracking-wide text-muted-foreground">Segment detail</div>
          <div className="text-lg font-semibold">{segmentId}</div>
        </div>
        <button ref={closeButton} onClick={onClose} aria-label="Close" className="rounded-md px-2 py-1 text-muted-foreground hover:bg-muted max-lg:px-4 max-lg:py-2">✕</button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {err && <div className="text-sm text-destructive">{err}</div>}
        {!d && !err && <div className="space-y-3"><Skeleton className="h-20" spinner={false} /><Skeleton className="h-48" label="Explaining this segment (TreeSHAP)…" /></div>}
        {d && (
          <div className="space-y-5">
            <div className="text-xs text-muted-foreground">{String(d.geo?.path ?? `${d.substation_id} > ${d.feeder_id} > ${d.segment_id}`)} · {d.zone}</div>
            {d.critical && (
              <div className="rounded-lg border border-violet/30 bg-violet-soft p-2.5 text-xs text-violet">
                <div className="flex items-center gap-2"><CriticalBadge type={d.critical.critical_type} label={d.critical.critical_label} weight={d.critical.criticality_weight} /><b>{d.critical.critical_site}</b></div>
                <div className="mt-1 text-foreground">This segment {d.critical.critical_role}. The probability above is the model&apos;s, unchanged. The patrol plan multiplies its priority by {d.critical.criticality_weight} and lists it from 10% risk instead of 25%.</div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg bg-muted p-3">
                <div className="text-xs text-muted-foreground"><Term>Calibrated 72h outage probability</Term></div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-3xl font-semibold tabular-nums">{fmtPct(d.calibrated_prob)}</span>
                  <RiskPill band={d.band} />
                </div>
                {d.normal && (
                  <div className="mt-1 text-xs text-muted-foreground">Normal day {fmtPct(d.normal.calibrated_prob)} ({d.normal.band})</div>
                )}
              </div>
              <div className="rounded-lg bg-muted p-3">
                <div className="text-xs text-muted-foreground"><Term>Momentary → sustained escalation (24h)</Term></div>
                <div className="mt-1 text-3xl font-semibold tabular-nums">{fmtPct(d.escalation_prob)}</div>
                <div className="mt-1 text-xs text-muted-foreground">If a momentary occurs now (escalation model)</div>
              </div>
            </div>
            <div>
              <div className="mb-2 text-sm font-semibold"><Term k="Top reason">Top reasons</Term></div>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-foreground">
                {d.top_reasons.map((r) => <li key={r}>{r}</li>)}
              </ol>
            </div>
            <div>
              <div className="mb-2 text-sm font-semibold"><Term>SHAP waterfall</Term></div>
              <ShapBars items={d.shap} />
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
              {[
                ["Customers", fmtNum(d.customers)],
                ["Expected customer impact", fmtNum(d.expected_customer_impact, 1)],
                ["Asset age", `${fmtNum(num("asset_age_years"), 0)} yrs`],
                ["Condition (5=worst)", fmtNum(num("condition_score"))],
                ["Overhead", num("is_overhead") ? "Yes" : "No"],
                ["Canopy density", fmtPct(num("canopy_density"), 0)],
                ["Trim overdue", `${fmtNum(num("trim_overdue_years"), 1)} yrs`],
                ["Days since clean patrol", fmtNum(num("days_since_clean_patrol"))],
                ["Momentaries (30d)", fmtNum(num("momentaries_30d"))],
                ["AMI coverage", fmtPct(num("ami_coverage_ratio"), 0)],
                ["Forecast gust", `${fmtNum(num("forecast_max_wind_gust"))} mph`],
                ["Model", d.model_version],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-2 border-b border-border py-1">
                  <span className="text-muted-foreground"><Term>{k}</Term></span><span className={`text-right font-medium tabular-nums ${k === "Model" ? "min-w-0 [overflow-wrap:anywhere]" : "whitespace-nowrap"}`}>{v}</span>
                </div>
              ))}
            </div>
            {d.labels.length > 0 && (
              <div>
                <div className="mb-1 text-sm font-semibold"><Term>Patrol findings</Term></div>
                {d.labels.map((l) => (
                  <div key={l.label_id} className="text-xs text-muted-foreground">
                    {l.finding_type} (sev {l.severity}) · {fmtPct(l.before_score)} → {fmtPct(l.after_score)}
                  </div>
                ))}
              </div>
            )}
            <Link href={`/patrol?segment=${d.segment_id}`}
              className="block w-full rounded-lg bg-foreground px-4 py-2 text-center text-sm font-medium text-background hover:bg-foreground/90">
              Log Patrol on This Segment
            </Link>
          </div>
        )}
      </div>
    </div>,
    document.body);
}
