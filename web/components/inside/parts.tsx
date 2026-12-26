"use client";

// Pieces shared by the layers of Inside the System.

import { useEffect, useState } from "react";
import { Button } from "@/components/ui";

export function useLoad<T>(load: () => Promise<T>, key: string) {
  const [state, setState] = useState<{ key: string; data: T | null; err: string | null }>({ key, data: null, err: null });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let on = true;
    load().then((data) => { if (on) setState({ key, data, err: null }); })
      .catch((e) => { if (on) setState({ key, data: null, err: e instanceof Error ? e.message : String(e) }); });
    return () => { on = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` says when to load again
  }, [key, again]);
  const current = state.key === key;
  return { data: state.data, loading: !current, err: current ? state.err : null, retry: () => setAgain((n) => n + 1) };
}

/** Says where the values come from, so a saved example is never taken for a live one. */
export function Origin({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex shrink-0 items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-slate-200">{children}</span>;
}

export function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 @xl:grid-cols-4">
      {items.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-slate-600">{k}</dt><dd className="text-sm font-semibold tabular-nums text-slate-900 [overflow-wrap:anywhere]">{v}</dd></div>)}
    </dl>
  );
}

export const Sub = ({ children }: { children: React.ReactNode }) => <h3 className="mb-2 text-sm font-semibold text-slate-900">{children}</h3>;

/** A long id on a phone breaks anywhere rather than widen the page. */
export const Mono = ({ children }: { children: React.ReactNode }) => <code className="font-mono text-[0.92em] text-slate-900 [overflow-wrap:anywhere]">{children}</code>;

/** One thin horizontal bar per row. Values are never negative. */
export function Bars({ rows, digits = 3 }: { rows: { id: string; label: React.ReactNode; value: number; onPick?: () => void }[]; digits?: number }) {
  const max = Math.max(...rows.map((r) => r.value), 1e-9);
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.id}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            {r.onPick ? <button onClick={r.onPick} className="min-w-0 py-0.5 text-left text-sky-800 underline [overflow-wrap:anywhere]">{r.label}</button> : <span className="min-w-0 text-slate-800 [overflow-wrap:anywhere]">{r.label}</span>}
            <span className="shrink-0 tabular-nums text-slate-900">{r.value.toFixed(digits)}</span>
          </div>
          <div className="mt-0.5 h-1.5 rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600" style={{ width: `${Math.max(0, r.value / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

/** Every number of a vector as a bar from the zero line. Point, tap or use the arrow keys to read one. */
export function VectorBars({ vector, label }: { vector: number[]; label: string }) {
  const [at, setAt] = useState(0);
  const [asNumbers, setAsNumbers] = useState(false);
  const max = Math.max(...vector.map(Math.abs), 1e-9);
  const n = vector.length;
  const i = Math.min(at, n - 1);
  const pick = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) / r.width) * n))));
  };
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-slate-700">
        <span className="tabular-nums">Number {i + 1} of {n}: <b className="text-slate-900">{vector[i].toFixed(4)}</b></span>
        <button onClick={() => setAsNumbers((v) => !v)} aria-expanded={asNumbers} className="py-1 text-sky-800 underline">{asNumbers ? "Hide the numbers" : "Show all numbers"}</button>
      </div>
      <svg viewBox={`0 0 ${n * 4} 100`} preserveAspectRatio="none" role="slider" tabIndex={0} aria-label={label} aria-valuemin={1} aria-valuemax={n}
        aria-valuenow={i + 1} aria-valuetext={`Number ${i + 1}: ${vector[i].toFixed(4)}`}
        onPointerMove={pick} onPointerDown={pick}
        onKeyDown={(e) => {
          const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
          if (step) { e.preventDefault(); setAt(Math.max(0, Math.min(n - 1, i + step))); }
        }}
        className="h-32 w-full touch-pan-y rounded bg-slate-50">
        <rect x={i * 4} width={4} y={0} height={100} className="fill-slate-300" />
        {vector.map((v, k) => {
          const h = (Math.abs(v) / max) * 48;
          return <rect key={k} x={k * 4 + 0.5} width={3} y={v >= 0 ? 50 - h : 50} height={h} className={v >= 0 ? "fill-blue-600" : "fill-orange-600"} />;
        })}
        <line x1={0} x2={n * 4} y1={50} y2={50} className="stroke-slate-500" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="mt-1 text-xs text-slate-600">Blue bars are above zero, orange bars are below.</div>
      {asNumbers && <p className="mt-2 max-h-48 overflow-y-auto rounded bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-800">[{vector.map((v) => v.toFixed(4)).join(", ")}]</p>}
    </div>
  );
}

/** A question to type or pick. Picking an example asks it at once. */
export function AskForm({ value, onChange, onAsk, busy, action, examples }: {
  value: string; onChange: (text: string) => void; onAsk: (text: string) => void; busy: boolean; action: string; examples: { label: string; question: string }[];
}) {
  return (
    <>
      <form onSubmit={(e) => { e.preventDefault(); if (value.trim() && !busy) onAsk(value); }} className="flex flex-wrap gap-2">
        <input value={value} onChange={(e) => onChange(e.target.value)} maxLength={300} aria-label="Your question" className="min-w-0 flex-1 basis-60 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <Button type="submit" loading={busy} disabled={!value.trim()}>{action}</Button>
      </form>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span className="text-slate-600">Examples:</span>
        {examples.map((x) => <button key={x.label} type="button" disabled={busy} onClick={() => { onChange(x.question); onAsk(x.question); }} className="py-1 text-sky-800 underline disabled:opacity-60">{x.label}</button>)}
      </div>
      <p className="mt-1 text-xs text-slate-600">Your question is not saved.</p>
    </>
  );
}
