"use client";

import type { Overview, Run, ToolUse } from "@/lib/insideAgentTools";
import { EXAMPLE } from "@/lib/insideAgentTools";
import { Origin } from "../parts";

export const link = "text-sky-800 underline";
export const P = ({ children }: { children: React.ReactNode }) => <p className="max-w-[70ch] text-sm leading-relaxed text-slate-700">{children}</p>;
export const B = ({ children }: { children: React.ReactNode }) => <b className="tabular-nums text-slate-900">{children}</b>;
export const Stack = ({ children }: { children: React.ReactNode }) => <div className="space-y-6">{children}</div>;
export const Head = ({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) => (
  <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-slate-900">{children}</h3>{right}</div>
);
export const Live = () => <Origin>Live from the server</Origin>;
export const Recorded = ({ o }: { o: Overview }) => <Origin>{`Recorded with Claude, ${o.recorded.date}`}</Origin>;
export const Measured = ({ o }: { o: Overview }) => <Origin>{`Measured without Claude, ${o.saved.recorded}`}</Origin>;

export const example = (o: Overview) => o.recorded.runs.find((r) => r.id === EXAMPLE)!;
export const calls = (r: Run) => r.turns.flatMap((t) => t.calls);
/** A call can be refused, or run and report a plan that breaks a limit. */
export const outcome = (c: ToolUse) => (!c.ok ? ["✗", "Refused", "text-rose-800"] : c.failed_check ? ["!", "Failed a check", "text-amber-800"] : ["✓", "Done", "text-emerald-800"]) as [string, string, string];

/** The first column is text. On a phone the table scrolls inside its frame. */
export function Table({ head, rows, numbers = false }: { head: string[]; rows: { id: string; cells: React.ReactNode[]; strong?: boolean }[]; numbers?: boolean }) {
  const side = (i: number) => (numbers && i ? "text-right" : "text-left");
  return (
    <div className="scroll-x rounded-lg ring-1 ring-slate-200"><table className="w-full text-sm tabular-nums text-slate-800">
      <thead className="bg-slate-100 text-xs text-slate-700"><tr>{head.map((h, i) => <th key={h} scope="col" className={`px-3 py-2 font-semibold ${side(i)}`}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id} className={`border-t border-slate-200 align-top ${r.strong ? "bg-sky-50 font-semibold text-slate-900" : ""}`}>{r.cells.map((c, i) => <td key={i} className={`px-3 py-2 ${side(i)}`}>{c}</td>)}</tr>)}</tbody>
    </table></div>
  );
}
