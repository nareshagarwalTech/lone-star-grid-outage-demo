"use client";

import { ErrorBox, Skeleton } from "@/components/ui";
import { evaluation, type Overview, type Question } from "@/lib/insideEvaluation";
import { Origin, Pick, useLoad } from "../parts";

export const pct = (v: number, digits = 0) => `${(v * 100).toFixed(digits)}%`;
export const Live = () => <Origin>Live from the server</Origin>;
export const Kept = ({ date }: { date: string }) => <Origin>{`Recorded ${date}`}</Origin>;
export const P = ({ children }: { children: React.ReactNode }) => <p className="max-w-[70ch] text-sm leading-relaxed text-slate-700">{children}</p>;
export const B = ({ children }: { children: React.ReactNode }) => <b className="tabular-nums text-slate-900">{children}</b>;
export const Stack = ({ children }: { children: React.ReactNode }) => <div className="space-y-6">{children}</div>;
export const Head = ({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) => (
  <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-slate-900">{children}</h3>{right}</div>
);
export const Yes = ({ ok, yes = "Yes", no = "No" }: { ok: boolean; yes?: string; no?: string }) => (
  <span className={`whitespace-nowrap font-semibold ${ok ? "text-emerald-800" : "text-rose-800"}`}>{ok ? `✓ ${yes}` : `✗ ${no}`}</span>
);

/** Text columns first, then `numbers` columns aligned right. */
export function Table({ head, rows, numbers = 0 }: { head: string[]; rows: { id: string; cells: React.ReactNode[]; strong?: boolean }[]; numbers?: number }) {
  const side = (i: number) => (i >= head.length - numbers ? "text-right tabular-nums" : "text-left");
  return (
    <div className="scroll-x rounded-lg ring-1 ring-slate-200"><table className="w-full text-sm text-slate-800">
      <thead className="bg-slate-100 text-xs text-slate-700"><tr>{head.map((h, i) => <th key={h} scope="col" className={`px-3 py-2 font-semibold ${side(i)}`}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id} className={`border-t border-slate-200 align-top ${r.strong ? "bg-sky-50" : ""}`}>{r.cells.map((c, i) => <td key={i} className={`px-3 py-2 ${side(i)}`}>{c}</td>)}</tr>)}</tbody>
    </table></div>
  );
}

export function Loaded<T>({ load, id, children }: { load: () => Promise<T>; id: string; children: (d: T) => React.ReactNode }) {
  const { data, loading, err, retry } = useLoad(load, id);
  return err ? <ErrorBox error={err} onRetry={retry} /> : !data || loading ? <Skeleton className="h-64" label="Loading…" /> : <>{children(data)}</>;
}

export type Chosen = { o: Overview; id: string; onId: (id: string) => void };
/** The steps that follow one test question share the choice. */
export function OneQuestion({ o, id, onId, children }: Chosen & { children: (q: Question) => React.ReactNode }) {
  return (
    <div className="space-y-6">
      <Pick label="Test question" value={id} onChange={onId} options={o.questions.filter((q) => q.kind === "docs").map((q) => ({ id: q.id, label: q.q }))} />
      <Loaded key={id} load={() => evaluation.question(id)} id={id}>{children}</Loaded>
    </div>
  );
}
