"use client";

import { SortTh, useSort } from "@/components/sortable";
import { Term } from "@/components/ui";
import { fmtNum, fmtPct } from "@/lib/api";
import type { ScoreRow } from "@/lib/types";
import { RiskPill } from "./ui";

export function RiskTable({ rows, onSelect, selected }: { rows: ScoreRow[]; onSelect: (id: string) => void; selected: string | null }) {
  const rank = new Map(rows.map((r, i) => [r.segment_id, i + 1]));
  const { sorted, sort, toggle } = useSort(rows, {
    rank: (r) => rank.get(r.segment_id) ?? 0, segment: (r) => r.segment_id, prob: (r) => r.calibrated_prob ?? -1, customers: (r) => r.customers,
  }, ["prob", "customers"]);
  return (
    <div className="scroll-x rounded-lg border border-border @wide:overflow-hidden">
      <table className="w-full text-sm">
        <thead className="bg-muted text-left text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <SortTh id="rank" label="#" term="Risk rank" sort={sort} toggle={toggle} className="px-2 py-2 @max-mid:hidden" /><SortTh id="segment" label="Segment" sort={sort} toggle={toggle} className="px-2 py-2 @max-mid:w-1/2" />
            <SortTh id="prob" label="Prob" right sort={sort} toggle={toggle} className="px-2 py-2" /><th className="px-2 py-2"><Term>Band</Term></th>
            <SortTh id="customers" label="Customers" right sort={sort} toggle={toggle} className="px-2 py-2" />
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.segment_id} onClick={() => onSelect(r.segment_id)}
              className={`cursor-pointer border-t border-border hover:bg-info-soft ${selected === r.segment_id ? "bg-info-soft" : ""}`}>
              <td className="px-2 py-1.5 tabular-nums text-muted-foreground @max-mid:hidden">{rank.get(r.segment_id)}</td>
              <td className="px-2 py-1.5 font-medium"><button className="rounded font-medium text-left hover:underline" aria-label={`Open details for ${r.segment_id}`}>{r.segment_id}</button>
                <div className="text-xs font-normal text-muted-foreground"><span className="whitespace-nowrap">{r.feeder_id}</span> · {r.top_reasons[0]}</div></td>
              <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{fmtPct(r.calibrated_prob)}</td>
              <td className="px-2 py-1.5"><RiskPill band={r.band} /></td>
              <td className="px-2 py-1.5 text-right tabular-nums">{fmtNum(r.customers)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
