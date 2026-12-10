"use client";

import { Term } from "@/components/ui";
import { fmtNum, fmtPct } from "@/lib/api";
import type { PatrolPlan } from "@/lib/types";
import { RiskPill } from "./ui";

export function PatrolPlanTable({ plan, onSelect, maxRows }: { plan: PatrolPlan; onSelect?: (id: string) => void; maxRows?: number }) {
  const rows = maxRows ? plan.segments.slice(0, maxRows) : plan.segments;
  return (
    <div className="max-h-[460px] overflow-auto rounded-lg border border-slate-200">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
          <tr><th className="px-2 py-2">Rank</th><th>Crew</th><th>Segment</th><th>Feeder</th><th>Zone</th><th className="text-right"><Term align="right">Prob</Term></th><th><Term>Band</Term></th><th className="text-right"><Term align="right">Cust.</Term></th><th className="px-2 text-right"><Term align="right">Prob×Cust</Term></th></tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((s) => (
            <tr key={s.segment_id} onClick={() => onSelect?.(s.segment_id)} className="cursor-pointer border-t border-slate-100 hover:bg-sky-50">
              <td className="px-2 py-1.5 text-slate-400">{s.rank}</td>
              <td className="font-medium text-sky-700">{s.crew_id}</td>
              <td className="font-medium">{s.segment_id}</td>
              <td className="text-slate-600">{s.feeder_id}</td>
              <td className="text-xs text-slate-500">{s.zone}</td>
              <td className="text-right font-semibold">{fmtPct(s.calibrated_prob)}</td>
              <td><RiskPill band={s.band} /></td>
              <td className="text-right">{fmtNum(s.customers)}</td>
              <td className="px-2 text-right">{fmtNum(s.expected_customer_impact, 1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
