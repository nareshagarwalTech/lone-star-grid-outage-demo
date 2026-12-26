"use client";

import Link from "next/link";
import type { Chance, Saved } from "@/lib/insideLlm";
import { Origin } from "../parts";

export type Props = { d: Saved };
export const pct = (v: number, digits = 0) => (v > 0 && v < 0.5 / 10 ** (digits + 2) ? `under ${(1 / 10 ** digits).toFixed(digits)}%` : `${(v * 100).toFixed(digits)}%`);
// In WebKit a long chosen option pushes a select past its box, and the page with it. Hence contain: paint.
export const Stack = ({ children }: { children: React.ReactNode }) => <div className="space-y-6 [&_select]:max-w-full [&_select]:[contain:paint]">{children}</div>;
export const P = ({ children }: { children: React.ReactNode }) => <p className="max-w-[70ch] text-sm leading-relaxed text-slate-700">{children}</p>;
export const B = ({ children }: { children: React.ReactNode }) => <b className="tabular-nums text-slate-900">{children}</b>;
export const Head = ({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) => (
  <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-slate-900">{children}</h3>{right}</div>
);
export const Go = ({ to, children }: { to: string; children: React.ReactNode }) => <Link href={to} className="text-sky-800 underline">{children}</Link>;
export const Docs = ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to} target="_blank" rel="noreferrer" className="text-sky-800 underline">{children}</a>;
export const step = (id: string) => `/inside?layer=llm&step=${id}`;

// Which model a value comes from. Every value on these steps carries one of these.
export const FromGpt2 = () => <Origin>Saved from GPT-2 small</Origin>;
export const LiveGpt2 = () => <Origin>GPT-2’s tokenizer, live</Origin>;
export const ByHand = () => <Origin>Our own small example, live</Origin>;
export const FromDocs = () => <Origin>From Anthropic’s documentation</Origin>;

/** A token as text. A space in front belongs to the token, so it is drawn as a dot. */
export const shown = (text: string) => text.replaceAll("\n", "↵").replace(/^ /, "·") || "(empty)";
export const Tok = ({ children }: { children: string }) => <code className="whitespace-pre-wrap rounded bg-slate-100 px-1 font-mono text-[0.92em] text-slate-900 [overflow-wrap:anywhere]">{shown(children)}</code>;

/** Shares from 0 to 100%, on one scale. `mark` picks out one row, `out` greys rows that can't be chosen. */
export function Shares({ rows, digits = 0, full = 1 }: { rows: { id: string; label: React.ReactNode; p: number; mark?: boolean; out?: boolean; note?: string }[]; digits?: number; full?: number }) {
  return (
    <ul className="space-y-2">{rows.map((r) => (
      <li key={r.id} className={r.out ? "opacity-60" : ""}>
        <div className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 text-slate-900 [overflow-wrap:anywhere]">{r.label}</span>
          <span className="shrink-0 tabular-nums text-slate-900">{r.out ? "Left out" : pct(r.p, digits)}{r.note && <span className="ml-3 inline-block min-w-16 text-right text-slate-700">{r.note}</span>}</span></div>
        <div className="mt-0.5 h-1.5 rounded-full bg-slate-100"><div className={`h-full rounded-full ${r.mark ? "bg-orange-600" : "bg-blue-600"}`} style={{ width: `${r.out ? 0 : Math.min(1, r.p / full) * 100}%` }} /></div>
      </li>))}</ul>
  );
}
export const Top = ({ words, mark, digits = 1 }: { words: Chance[]; mark?: string; digits?: number }) => (
  <Shares digits={digits} rows={words.map((w) => ({ id: w.word, label: <Tok>{w.word}</Tok>, p: w.p, mark: w.word === mark }))} />
);

/** Text columns first, then `numbers` columns aligned right. */
export function Table({ head, rows, numbers = 0 }: { head: string[]; rows: { id: string; cells: React.ReactNode[]; strong?: boolean }[]; numbers?: number }) {
  const side = (i: number) => (i >= head.length - numbers ? "text-right tabular-nums" : "text-left");
  return (
    <div className="scroll-x rounded-lg ring-1 ring-slate-200"><table className="w-full text-sm text-slate-800">
      <thead className="bg-slate-100 text-xs text-slate-700"><tr>{head.map((h, i) => <th key={h} scope="col" className={`px-3 py-2 font-semibold ${side(i)}`}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id} className={`border-t border-slate-200 align-top ${r.strong ? "bg-sky-50 font-semibold text-slate-900" : ""}`}>{r.cells.map((c, i) => <td key={i} className={`px-3 py-2 ${side(i)}`}>{c}</td>)}</tr>)}</tbody>
    </table></div>
  );
}

export function Slide({ label, value, min, max, step: by, onChange }: { label: React.ReactNode; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return <label className="block text-sm text-slate-800">{label}<input type="range" min={min} max={max} step={by} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-2 block w-full" /></label>;
}

/** What the model was given, then what it added. */
export const Story = ({ given, added }: { given: string; added: string }) => (
  <blockquote className="whitespace-pre-wrap border-l-4 border-slate-300 bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-700 [overflow-wrap:anywhere]">{given}<b className="font-semibold text-slate-900">{added}</b></blockquote>
);
