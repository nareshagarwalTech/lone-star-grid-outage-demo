"use client";

import { SortTh, useSort } from "@/components/sortable";
import { Term } from "@/components/ui";
import { fmtNum, fmtPct } from "@/lib/api";
import type { PatrolPlan } from "@/lib/types";
import { RiskPill } from "./ui";

const CRIT_ICON: Record<string, string> = {
  hospital: "🏥", life_support: "❤️", emergency_911: "☎️", water: "💧", shelter: "🏠",
};

/** Small badge for a segment that feeds a critical load (hospital, water pump, 911 centre…). */
export function CriticalBadge({ type, label, weight, title }: { type: string | null; label: string | null; weight?: number; title?: string }) {
  if (!type) return null;
  return (
    <span title={title} className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-violet-soft px-1.5 py-0.5 text-[10px] font-semibold text-violet ring-1 ring-violet/30">
      <span aria-hidden>{CRIT_ICON[type] ?? "★"}</span>{label}{weight && weight > 1 ? ` ×${weight}` : ""}
    </span>
  );
}

export function PatrolPlanTable({ plan, onSelect, maxRows }: { plan: PatrolPlan; onSelect?: (id: string) => void; maxRows?: number }) {
  const rows = maxRows ? plan.segments.slice(0, maxRows) : plan.segments;
  const { sorted, sort, toggle } = useSort(rows, {
    rank: (s) => s.rank, crew: (s) => s.crew_id ?? "", segment: (s) => s.segment_id, feeder: (s) => s.feeder_id, zone: (s) => s.zone, prob: (s) => s.calibrated_prob,
    customers: (s) => s.customers, impact: (s) => s.expected_customer_impact, priority: (s) => s.priority_score ?? s.expected_customer_impact,
  }, ["prob", "customers", "impact", "priority"]);
  const th = { sort, toggle };
  const flagThreshold = plan.critical?.flag_threshold ?? 0.25;
  return (
    <div className="scroll-x max-h-[min(460px,70dvh)] overflow-y-auto @wide:max-h-[460px] rounded-lg border border-border">
      <table className="w-full text-sm @max-wide:min-w-[50rem]">
        <thead className="sticky top-0 z-10 bg-muted text-left text-xs uppercase tracking-wide text-muted-foreground">
          <tr><SortTh id="rank" label="Rank" {...th} className="px-2 py-2" /><SortTh id="crew" label="Crew" {...th} /><SortTh id="segment" label="Segment" {...th} /><SortTh id="feeder" label="Feeder" {...th} /><SortTh id="zone" label="Zone" {...th} /><SortTh id="prob" label="Prob" right {...th} /><th className="pl-3"><Term>Band</Term></th><SortTh id="customers" label="Cust." right {...th} /><SortTh id="impact" label="Prob×Cust" right {...th} /><SortTh id="priority" label="Priority" right {...th} className="px-2" /></tr>
        </thead>
        <tbody className="tabular-nums">
          {sorted.map((s) => (
            <tr key={s.segment_id} onClick={() => onSelect?.(s.segment_id)}
              className={`cursor-pointer border-t border-border hover:bg-info-soft ${s.is_critical && s.criticality_weight > 1 ? "bg-violet-soft/50" : ""}`}>
              <td className="px-2 py-1.5 align-top text-muted-foreground">{s.rank}</td>
              <td className="align-top font-medium text-info @max-wide:whitespace-nowrap">{s.crew_id}{s.reserved_slot && <div className="text-[10px] font-normal text-violet" title="A slot from the crews kept for critical sites">reserved</div>}</td>
              <td className="align-top">
                <div className="font-medium"><button className="rounded font-medium text-left hover:underline" aria-label={`Open details for ${s.segment_id}`}>{s.segment_id}</button></div>
                {s.critical_type && s.criticality_weight > 1 && (
                  <div className="mt-0.5 max-w-[260px]">
                    <CriticalBadge type={s.critical_type} label={s.critical_label} weight={s.criticality_weight} title={s.boost_reason ?? undefined} />
                    <div className="mt-0.5 text-[11px] leading-snug text-violet">{s.critical_site}</div>
                  </div>
                )}
              </td>
              <td className="align-top text-muted-foreground @max-wide:whitespace-nowrap">{s.feeder_id}</td>
              <td className="align-top text-xs text-muted-foreground">{s.zone}</td>
              <td className="text-right align-top font-semibold">
                {fmtPct(s.calibrated_prob)}
                {s.is_critical && s.criticality_weight > 1 && s.calibrated_prob < flagThreshold && (
                  <div className="text-[10px] font-normal text-violet" title={s.boost_reason ?? undefined}>below {fmtPct(flagThreshold, 0)} bar</div>
                )}
              </td>
              <td className="pl-3 align-top"><RiskPill band={s.band} /></td>
              <td className="text-right align-top">{fmtNum(s.customers)}</td>
              <td className="text-right align-top">{fmtNum(s.expected_customer_impact, 1)}</td>
              <td className="px-2 text-right align-top font-semibold">
                {fmtNum(s.priority_score ?? s.expected_customer_impact, 1)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
