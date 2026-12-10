"use client";

import type { Band } from "@/lib/types";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { explain, type Tip } from "@/lib/glossary";
import { TIP_DETAIL } from "@/lib/learning";
import { useApp } from "./AppState";

export const BAND_COLORS: Record<Band, { pill: string; hex: string }> = {
  Low: { pill: "bg-emerald-50 text-emerald-700 ring-emerald-200", hex: "#10b981" },
  Medium: { pill: "bg-amber-50 text-amber-700 ring-amber-200", hex: "#f59e0b" },
  High: { pill: "bg-orange-50 text-orange-700 ring-orange-300", hex: "#f97316" },
  Critical: { pill: "bg-rose-50 text-rose-700 ring-rose-300", hex: "#e11d48" },
  UNSCORED: { pill: "bg-slate-100 text-slate-600 ring-slate-300", hex: "#94a3b8" },
};

export function RiskPill({ band }: { band: Band }) {
  const c = BAND_COLORS[band] ?? BAND_COLORS.UNSCORED;
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${c.pill}`}>
      {band}
    </span>
  );
}

/** Small ⓘ icon with a hover/focus popover. Pass a glossary term, a Tip, or plain text.
 *  The popover is portalled with fixed positioning so scrollable tables and cards never clip it. */
export function InfoTip({ term, tip, text }: { term?: string; tip?: Tip; text?: string; align?: "center" | "left" | "right" }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number; up: boolean } | null>(null);
  const { learning } = useApp();
  const t = tip ?? (text ? { what: text } : explain(term));
  if (!t) return null;
  const detail = learning && typeof term === "string" ? TIP_DETAIL[term] : undefined;
  const W = detail ? 340 : 272;
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const x = Math.min(Math.max(8, r.left + r.width / 2 - W / 2), window.innerWidth - W - 8);
    const up = r.bottom + (detail ? 240 : 140) > window.innerHeight;
    setPos({ x, y: up ? r.top - 6 : r.bottom + 6, up });
  };
  return (
    <span ref={ref} tabIndex={0} aria-label={t.what} onMouseEnter={show} onMouseLeave={() => setPos(null)} onFocus={show} onBlur={() => setPos(null)}
      className="ml-1 inline-flex h-3.5 w-3.5 shrink-0 cursor-help items-center justify-center rounded-full bg-slate-200 align-middle text-[9px] font-bold normal-case leading-none tracking-normal text-slate-600 hover:bg-sky-600 hover:text-white focus:bg-sky-600 focus:text-white focus:outline-none">
      i
      {pos && typeof document !== "undefined" && createPortal(
        <span role="tooltip" style={{ left: pos.x, top: pos.y, width: W, transform: pos.up ? "translateY(-100%)" : undefined }}
          className="pointer-events-none fixed z-[1000] rounded-lg bg-slate-900 px-3 py-2 text-left text-xs font-normal normal-case leading-snug tracking-normal text-slate-100 shadow-xl">
          {t.what}
          {learning && t.why && <span className="mt-1 block text-sky-300">Why it matters: {t.why}</span>}
          {detail && <span className="mt-1.5 block border-t border-slate-700 pt-1.5 text-violet-300">Learning: {detail}</span>}
        </span>, document.body)}
    </span>
  );
}

function ShapCaption() {
  const { plain } = useApp();
  return <div className="pt-1 text-[11px] text-slate-400">{plain ? "Red bars push the risk up, blue bars push it down. Longer bar = bigger effect." : "TreeSHAP log-odds contributions · rose pushes risk up, blue pushes risk down"}</div>;
}

/** Label text followed by a glossary tooltip when one exists. */
export function Term({ children, k, align }: { children: React.ReactNode; k?: string; align?: "center" | "left" | "right" }) {
  const key = k ?? (typeof children === "string" ? children : undefined);
  return <>{children}<InfoTip term={key} align={align} /></>;
}

export function Card({ title, subtitle, right, children, className = "", tip }: {
  title?: React.ReactNode; subtitle?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; className?: string; tip?: string;
}) {
  return (
    <section className={`rounded-xl border border-slate-200 bg-white shadow-sm ${className}`}>
      {(title || right) && (
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
          <div>
            {title && <h2 className="text-sm font-semibold text-slate-900">{title}<InfoTip term={typeof title === "string" ? title : undefined} text={tip} align="left" /></h2>}
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          {right}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Kpi({ label, value, hint, tone = "slate", tip }: {
  label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "slate" | "rose" | "amber" | "emerald" | "sky"; tip?: string;
}) {
  const tones: Record<string, string> = {
    slate: "text-slate-900", rose: "text-rose-600", amber: "text-amber-600", emerald: "text-emerald-600", sky: "text-sky-600",
  };
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}<InfoTip term={label} text={tip} align="left" /></div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${tones[tone]}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

export function Skeleton({ className = "h-24" }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-slate-200/70 ${className}`} />;
}

export function Button({ children, onClick, variant = "primary", disabled, className = "", type = "button" }: {
  children: React.ReactNode; onClick?: () => void; variant?: "primary" | "secondary" | "danger" | "ghost";
  disabled?: boolean; className?: string; type?: "button" | "submit";
}) {
  const v: Record<string, string> = {
    primary: "bg-slate-900 text-white hover:bg-slate-800",
    secondary: "bg-white text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50",
    danger: "bg-rose-600 text-white hover:bg-rose-500",
    ghost: "text-slate-600 hover:bg-slate-100",
  };
  return (
    <button type={type} onClick={onClick} disabled={disabled}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${v[variant]} ${className}`}>
      {children}
    </button>
  );
}

// Plain-English page intros used when the app is in Plain English view.
const PLAIN_INTRO: Record<string, string> = {
  "Live Grid Map": "Every section of power line gets a score: the chance it loses power in the next 72 hours. Red means likely. Click any line to see why.",
  "Reliability Data Hub": "Raw data from grid systems is cleaned in stages. Anything that looks wrong is set aside with a reason, never silently thrown away.",
  "Model Lab & ROI": "How good the prediction model is, and how many customers it helps protect per day depending on how many lines we choose to flag.",
  "Storm Operations": "Before a storm arrives, the model uses only the forecast (never hindsight) to rank which lines crews should check first.",
  "Drift & Resilience": "Watches whether today's conditions look different from what the model learned, and shows the system keeps working when a data feed fails.",
  "Append-only audit log": "A permanent record of everything that happened in the system and who did it. Nothing here can be edited or deleted.",
  "What-If Storm Simulator": "Move the sliders to imagine a storm and see instantly which areas would be at risk. Nothing is saved.",
}

export function PageHeader({ step, title, subtitle, right }: {
  step?: string; title: string; subtitle?: string; right?: React.ReactNode;
}) {
  const { plain, learning } = useApp();
  if (plain && PLAIN_INTRO[title]) subtitle = PLAIN_INTRO[title];
  if (!learning && step?.startsWith("Explain · ")) step = "How it works · " + step.slice(10);
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div>
        {step && <div className="text-xs font-semibold uppercase tracking-wider text-sky-700">{step}</div>}
        <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
        {subtitle && <p className="mt-0.5 max-w-3xl text-sm text-slate-500">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

export function ErrorBox({ error }: { error: string }) {
  return (
    <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
      {error}
    </div>
  );
}

export function ShapBars({ items, max }: { items: { label: string; text: string; contribution: number }[]; max?: number }) {
  const m = max ?? Math.max(0.01, ...items.map((i) => Math.abs(i.contribution)));
  return (
    <div className="space-y-1.5">
      {items.map((i) => {
        const w = Math.min(100, (Math.abs(i.contribution) / m) * 100);
        const up = i.contribution >= 0;
        return (
          <div key={i.label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 text-xs">
            <div className="truncate text-right text-slate-700" title={i.text}>{i.text}</div>
            <div className="flex items-center gap-1.5">
              <div className="h-3.5 rounded-sm" style={{ width: `${Math.max(w, 2)}%`, background: up ? "#e11d48" : "#0ea5e9" }} />
              <span className={`tabular-nums ${up ? "text-rose-600" : "text-sky-600"}`}>
                {up ? "+" : "−"}{Math.abs(i.contribution).toFixed(2)}
              </span>
            </div>
          </div>
        );
      })}
      <ShapCaption />
    </div>
  );
}

/** Renders children only in Learning mode. */
export function LearnOnly({ children }: { children: React.ReactNode }) {
  const { learning } = useApp();
  return learning ? <>{children}</> : null;
}

/** Violet interview-prep note, visible only in Learning mode. */
export function LearnNote({ title = "Learning note", children, className = "" }: { title?: string; children: React.ReactNode; className?: string }) {
  const { learning } = useApp();
  if (!learning) return null;
  return (
    <div className={`rounded-xl border border-violet-200 bg-violet-50/70 p-3 text-xs leading-relaxed text-slate-700 ${className}`}>
      <div className="mb-0.5 text-[11px] font-bold uppercase tracking-wide text-violet-700">{title}</div>
      {children}
    </div>
  );
}
