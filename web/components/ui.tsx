"use client";

import type { Band } from "@/lib/types";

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

export function Card({ title, subtitle, right, children, className = "" }: {
  title?: React.ReactNode; subtitle?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; className?: string;
}) {
  return (
    <section className={`rounded-xl border border-slate-200 bg-white shadow-sm ${className}`}>
      {(title || right) && (
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
          <div>
            {title && <h2 className="text-sm font-semibold text-slate-900">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          {right}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Kpi({ label, value, hint, tone = "slate" }: {
  label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "slate" | "rose" | "amber" | "emerald" | "sky";
}) {
  const tones: Record<string, string> = {
    slate: "text-slate-900", rose: "text-rose-600", amber: "text-amber-600", emerald: "text-emerald-600", sky: "text-sky-600",
  };
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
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

export function PageHeader({ step, title, subtitle, right }: {
  step?: string; title: string; subtitle?: string; right?: React.ReactNode;
}) {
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
      <div className="pt-1 text-[11px] text-slate-400">TreeSHAP log-odds contributions · rose pushes risk up, blue pushes risk down</div>
    </div>
  );
}
