"use client";

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Overview } from "@/lib/insideTraining";
import { Origin } from "../parts";

export const pct = (p: number, digits = 1) => `${(p * 100).toFixed(digits)}%`;
export const COLOR = { learned: "var(--primary)", held: "var(--orange)", storm: "var(--success)" };
export const AXIS = { fontSize: 12, fill: "var(--foreground)" };
export const Live = () => <Origin>Live from the server</Origin>;
export const Kept = ({ o }: { o: Overview }) => (
  <Origin>{`Saved results, ${o.saved.recorded_at.slice(0, 10)}${o.saved_fits ? "" : ". The app’s data or seed has changed since"}`}</Origin>
);
export const P = ({ children }: { children: React.ReactNode }) => <p className="max-w-[70ch] text-sm leading-relaxed text-foreground">{children}</p>;
export const B = ({ children }: { children: React.ReactNode }) => <b className="tabular-nums text-foreground">{children}</b>;
export const Stack = ({ children }: { children: React.ReactNode }) => <div className="space-y-6">{children}</div>;
export const Head = ({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) => (
  <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-foreground">{children}</h3>{right}</div>
);

/** A line and a day, each kept in one piece. */
export const LineDay = ({ line, day }: { line: string; day: string }) => <><span className="whitespace-nowrap">{line}</span> <span className="whitespace-nowrap">{day}</span></>;

/** The first column is text, the rest are numbers. `strong` marks the row the app uses. */
export function Table({ head, rows, strong }: { head: string[]; rows: { id: string; cells: React.ReactNode[] }[]; strong?: string }) {
  return (
    <div className="scroll-x rounded-lg ring-1 ring-border"><table className="w-full text-sm tabular-nums text-foreground">
      <thead className="bg-muted text-xs text-foreground"><tr>{head.map((h, i) => <th key={h} scope="col" className={`px-3 py-2 font-semibold ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id} className={`border-t border-border ${r.id === strong ? "bg-info-soft font-semibold text-foreground" : ""}`}>{r.cells.map((c, i) => <td key={i} className={`px-3 py-2 ${i ? "text-right" : "text-left"}`}>{c}</td>)}</tr>)}</tbody>
    </table></div>
  );
}

export type Series = { key: string; name: string; color: string };
/** Scores after more and more trees. The legend names the lines, and a tooltip reads all of them at one point. */
export function TreesChart({ rows, series, mark }: { rows: Record<string, number>[]; series: Series[]; mark?: { x: number; label: string } }) {
  const last = rows[rows.length - 1].trees;
  return (
    <div>
      <ul className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-foreground">{series.map((s) => <li key={s.key} className="flex items-center gap-2"><span aria-hidden className="h-0.5 w-5" style={{ background: s.color }} />{s.name}</li>)}</ul>
      <div className="h-64 w-full"><ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 16, right: 16, bottom: 20, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="trees" type="number" domain={[1, last]} ticks={[1, ...(last > 100 ? [100, 200, 300] : [25, 50, 75]), last]} tick={AXIS} label={{ value: "Number of trees", position: "insideBottom", offset: -12, ...AXIS }} />
          <YAxis width={40} domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tick={AXIS} />
          <Tooltip formatter={(v, n) => [Number(v).toFixed(3), n]} labelFormatter={(n) => `After ${n} ${n === 1 ? "tree" : "trees"}`} />
          {mark && <ReferenceLine x={mark.x} stroke="var(--input)" strokeDasharray="4 4" label={{ value: mark.label, position: "top", ...AXIS }} />}
          {series.map((s) => <Line key={s.key} dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={false} isAnimationActive={false} />)}
        </LineChart>
      </ResponsiveContainer></div>
    </div>
  );
}
