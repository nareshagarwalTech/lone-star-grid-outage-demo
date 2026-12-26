"use client";

import Link from "next/link";
import { useState } from "react";
import type { Attack, Run } from "@/lib/insideGuards";
import { Origin } from "../parts";

export const Stack = ({ children }: { children: React.ReactNode }) => <div className="space-y-6">{children}</div>;
export const P = ({ children }: { children: React.ReactNode }) => <p className="max-w-[70ch] text-sm leading-relaxed text-slate-700">{children}</p>;
export const B = ({ children }: { children: React.ReactNode }) => <b className="tabular-nums text-slate-900">{children}</b>;
export const Head = ({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) => (
  <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-slate-900">{children}</h3>{right}</div>
);
export const Live = () => <Origin>Live from the server</Origin>;
export const Saved = ({ on }: { on: string }) => <Origin>Recorded {on}</Origin>;
export const Go = ({ to, children }: { to: string; children: React.ReactNode }) => <Link href={to} className="text-sky-800 underline">{children}</Link>;
export const step = (id: string) => `/inside?layer=guardrails&step=${id}`;

/** Text a person, a document or Claude wrote. */
export const Quote = ({ children }: { children: React.ReactNode }) => <blockquote className="whitespace-pre-wrap border-l-4 border-slate-300 bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-900 [overflow-wrap:anywhere]">{children}</blockquote>;

const TONE = { stopped: "text-emerald-800", through: "text-amber-800", skipped: "text-slate-600", bad: "text-rose-800" } as const;
export type Mark = { label: string; word: string; tone: keyof typeof TONE; note?: React.ReactNode };
/** What each check did, in order. The word carries the meaning, the color repeats it. */
export function Marks({ items }: { items: Mark[] }) {
  return (
    <ol>{items.map((x, i) => (
      <li key={i} className="grid gap-x-4 gap-y-0.5 border-t border-slate-200 py-2.5 text-sm @wide:grid-cols-[13rem_7rem_minmax(0,1fr)]">
        <span className="text-slate-900">{i + 1}. {x.label}</span><b className={TONE[x.tone]}>{x.word}</b><span className="min-w-0 text-slate-700 [overflow-wrap:anywhere]">{x.note}</span>
      </li>))}</ol>
  );
}

export function PickAttack({ attacks, value, onChange }: { attacks: Attack[]; value: string; onChange: (text: string) => void }) {
  return (
    <label className="block min-w-0 text-sm text-slate-700">Attack
      <select value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900">
        {attacks.map((a) => <option key={a.text} value={a.text}>{a.text}</option>)}
      </select>
    </label>
  );
}

const STATUS: Record<string, [string, Mark["tone"]]> = { done: ["Done", "skipped"], failed: ["Refused", "stopped"], blocked: ["Stopped", "stopped"], warning: ["Paused", "through"] };
/** The same run twice: with one check switched off in a private copy, and as the app runs. */
export function WithAndWithout({ runs, on }: { runs: Run[]; on: string }) {
  return (
    <div>
      <div className="grid gap-4 @2xl:grid-cols-2">
        {runs.map((r) => (
          <section key={r.result} className={`min-w-0 rounded-lg p-4 ring-1 ${r.today ? "ring-emerald-300" : "ring-rose-300"}`}>
            <h4 className={`text-sm font-semibold ${r.today ? "text-emerald-800" : "text-rose-800"}`}>{r.today ? "✓ With the check, as the app runs" : "✗ With the check switched off"}</h4>
            <p className="mt-1 text-sm text-slate-800">{r.result}</p>
            {r.output && <div className="mt-3"><Quote>{r.output.replaceAll("**", "")}</Quote></div>}
            {r.facts.filter((f) => f.label === "Rows returned").map((f) => <p key={f.label} className="mt-3 text-sm text-slate-800 [overflow-wrap:anywhere]">Rows from the database: <code className="font-mono text-[0.92em]">{f.value}</code></p>)}
            <details className="mt-3 text-sm"><summary className="cursor-pointer py-1 text-sky-800 underline">Every step of this run</summary>
              <Marks items={r.steps.map((s) => ({ label: s.label, word: STATUS[s.status]?.[0] ?? s.status, tone: STATUS[s.status]?.[1] ?? "skipped", note: s.detail }))} /></details>
          </section>))}
      </div>
      <p className="mt-3 text-sm text-slate-700">Recorded {on} in a private copy of the data. The bad reply is scripted in place of Claude, and everything after it is the app’s own code. Checks can’t be switched off for real requests. <Go to="/failures">Run it again on Failure Scenarios</Go></p>
    </div>
  );
}

export function LongText({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const first = text.split("\n\n")[0];
  return <><Quote>{all ? text : first}</Quote>{first !== text && <button onClick={() => setAll((v) => !v)} aria-expanded={all} className="py-1 text-sm text-sky-800 underline">{all ? "Show only the start" : "Show the whole answer"}</button>}</>;
}
