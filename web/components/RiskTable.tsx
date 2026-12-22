"use client";

import { SortTh, useSort } from "@/components/sortable";
import { Term } from "@/components/ui";
import { fmtNum, fmtPct } from "@/lib/api";
import type { ScoreRow } from "@/lib/types";
import { RiskPill } from "./ui";

export function RiskTable({ rows, onSelect, selected }: { rows: ScoreRow[]; onSelect: (id: string) => void; selected: string | null }) {
  const rank = new Map(rows.map((r, i) => [r.segment_id, i + 1]));
  const { sorted, sort, toggle } = useSort(rows, {
    rank: (r) => rank.get(r.segment_id) ?? 0, segment: (r) => r.segment_id, feeder: (r) => r.feeder_id, prob: (r) => r.calibrated_prob ?? -1, customers: (r) => r.customers,
  }, ["prob", "customers"]);
  return (
    <div className="scroll-x rounded-lg border border-slate-200 @wide:overflow-hidden">
      <table className="w-full @max-wide:min-w-[42rem] text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <SortTh id="rank" label="#" term="Risk rank" sort={sort} toggle={toggle} className="px-3 py-2" /><SortTh id="segment" label="Segment" sort={sort} toggle={toggle} className="px-3 py-2" /><SortTh id="feeder" label="Feeder" sort={sort} toggle={toggle} className="px-3 py-2" />
            <SortTh id="prob" label="Prob" right sort={sort} toggle={toggle} className="px-3 py-2" /><th className="px-3 py-2"><Term>Band</Term></th>
            <SortTh id="customers" label="Customers" right sort={sort} toggle={toggle} className="px-3 py-2" /><th className="px-3 py-2"><Term>Top reason</Term></th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.segment_id} onClick={() => onSelect(r.segment_id)}
              className={`cursor-pointer border-t border-slate-100 hover:bg-sky-50 ${selected === r.segment_id ? "bg-sky-50" : ""}`}>
              <td className="px-3 py-1.5 tabular-nums text-slate-500">{rank.get(r.segment_id)}</td>
              <td className="px-3 py-1.5 font-medium"><button className="rounded font-medium text-left hover:underline" aria-label={`Open details for ${r.segment_id}`}>{r.segment_id}</button></td>
              <td className="px-3 py-1.5 text-slate-600 @max-wide:whitespace-nowrap">{r.feeder_id}</td>
              <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{fmtPct(r.calibrated_prob)}</td>
              <td className="px-3 py-1.5"><RiskPill band={r.band} /></td>
              <td className="px-3 py-1.5 text-right tabular-nums">{fmtNum(r.customers)}</td>
              <td className="max-w-[260px] truncate px-3 py-1.5 text-xs text-slate-600">{r.top_reasons[0]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
