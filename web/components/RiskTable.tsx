"use client";

import { Term } from "@/components/ui";
import { fmtNum, fmtPct } from "@/lib/api";
import type { ScoreRow } from "@/lib/types";
import { RiskPill } from "./ui";

export function RiskTable({ rows, onSelect, selected }: { rows: ScoreRow[]; onSelect: (id: string) => void; selected: string | null }) {
  return (
    <div className="scroll-x rounded-lg border border-slate-200 @wide:overflow-hidden">
      <table className="w-full @max-wide:min-w-[42rem] text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-3 py-2"><Term k="Risk rank">#</Term></th><th className="px-3 py-2"><Term>Segment</Term></th><th className="px-3 py-2"><Term>Feeder</Term></th>
            <th className="px-3 py-2 text-right"><Term align="right">Prob</Term></th><th className="px-3 py-2"><Term>Band</Term></th>
            <th className="px-3 py-2 text-right"><Term align="right">Customers</Term></th><th className="px-3 py-2"><Term>Top reason</Term></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.segment_id} onClick={() => onSelect(r.segment_id)}
              className={`cursor-pointer border-t border-slate-100 hover:bg-sky-50 ${selected === r.segment_id ? "bg-sky-50" : ""}`}>
              <td className="px-3 py-1.5 tabular-nums text-slate-400">{i + 1}</td>
              <td className="px-3 py-1.5 font-medium">{r.segment_id}</td>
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
