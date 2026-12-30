"use client";

import Link from "next/link";
import { STEP, secs, type Overview, type StepTime } from "@/lib/insideCost";
import { Origin, Pick } from "../parts";

export const link = "text-sky-800 underline";
export const P = ({ children }: { children: React.ReactNode }) => <p className="max-w-[70ch] text-sm leading-relaxed text-slate-700">{children}</p>;
export const B = ({ children }: { children: React.ReactNode }) => <b className="tabular-nums text-slate-900">{children}</b>;
export const Stack = ({ children }: { children: React.ReactNode }) => <div className="space-y-6">{children}</div>;
export const Head = ({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) => (
  <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-slate-900">{children}</h3>{right}</div>
);
export const Live = () => <Origin>Live from the server</Origin>;
export const Recorded = ({ o }: { o: Overview }) => <Origin>{`Recorded on the live server, ${o.recorded.recorded}`}</Origin>;
export const Measured = ({ o, on }: { o: Overview; on?: string }) => <Origin>{`Measured on a test machine, ${on ?? o.measured.recorded}`}</Origin>;
export const WorkedOut = () => <Origin>Worked out, not measured</Origin>;
export const To = ({ href, children }: { href: string; children: React.ReactNode }) => <Link href={href} className={link}>{children}</Link>;
export const Out = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer" className={link}>{children}</a>;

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

/** The steps of one run in order. Each bar starts where the one before it ended. */
export function Timeline({ steps }: { steps: StepTime[] }) {
  const total = steps.reduce((s, x) => s + x.ms, 0) || 1;
  const starts = steps.map((_, i) => steps.slice(0, i).reduce((s, x) => s + x.ms, 0));
  return (
    <ol className="space-y-2">{steps.map((s, i) => (
      <li key={s.id} className="text-sm">
        <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 text-slate-800">{STEP[s.id] ?? s.id}</span><span className="shrink-0 tabular-nums text-slate-900">{secs(s.ms)}</span></div>
        <div aria-hidden className="mt-0.5 h-1.5 rounded-full bg-slate-100"><div className="h-full min-w-0.5 rounded-full bg-blue-600" style={{ marginLeft: `${Math.min(99, (starts[i] / total) * 100)}%`, width: `${(s.ms / total) * 100}%` }} /></div>
      </li>))}</ol>
  );
}

export function Slider({ label, value, shown, min, max, step = 1, onChange }: { label: string; value: number; shown?: string; min: number; max: number; step?: number; onChange: (v: number) => void }) {
  return (
    <label className="block min-w-0 text-sm text-slate-700">{label}: <B>{shown ?? value.toLocaleString("en-US")}</B>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-2 block w-full" />
    </label>
  );
}

/** A menu whose long options stay inside its own width. WebKit would widen the page for them. */
export const Menu = <T extends string>(props: React.ComponentProps<typeof Pick<T>>) => <div className="min-w-0 [contain:paint]"><Pick {...props} /></div>;
