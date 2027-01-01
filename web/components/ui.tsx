"use client";

import type { Band } from "@/lib/types";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { explain, type Tip } from "@/lib/glossary";
import { TIP_DETAIL } from "@/lib/learning";
import { useApp } from "./AppState";
import { groupLabel } from "@/lib/nav";
import { HoodButton } from "./HoodButton";

// `hex` is the risk scale drawn on the map canvas, which cannot read CSS variables. It is data, not an interface colour.
export const BAND_COLORS: Record<Band, { pill: string; hex: string }> = { // standard-ui-ignore
  Low: { pill: "bg-success-soft text-success ring-success/30", hex: "#10b981" }, // standard-ui-ignore
  Medium: { pill: "bg-warning-soft text-warning ring-warning/30", hex: "#f59e0b" }, // standard-ui-ignore
  High: { pill: "bg-orange-soft text-orange ring-orange/30", hex: "#f97316" }, // standard-ui-ignore
  Critical: { pill: "bg-destructive-soft text-destructive ring-destructive/30", hex: "#e11d48" }, // standard-ui-ignore
  UNSCORED: { pill: "bg-muted text-muted-foreground ring-border", hex: "#94a3b8" }, // standard-ui-ignore
};

type PopPos = { x: number; y: number; up: boolean };

/** A popover is never wider than the window. */
const fitWidth = (w: number) => Math.min(w, window.innerWidth - 16);

/** Where a popover of width `w` and roughly `h` tall fits next to `el`, kept inside the window. */
function place(el: HTMLElement, w: number, h: number, side?: "right"): PopPos {
  const r = el.getBoundingClientRect();
  if (side === "right") return { x: r.right + 10, y: Math.max(8, Math.min(r.top, window.innerHeight - h - 8)), up: false };
  const up = r.bottom + h > window.innerHeight && r.top > h;
  // On a phone held sideways neither side may have room: then it covers the element rather than leave the screen.
  const y = up ? r.top - 6 : Math.max(8, Math.min(r.bottom + 6, Math.max(r.top, window.innerHeight - h - 8)));
  return { x: Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8), y, up };
}

/** Rough height, only used to choose between above and below. */
const popHeight = (chars: number, w: number) => 24 + Math.ceil(chars / (w / 6)) * 17;

/** Portalled with fixed positioning so scrollable tables and cards never clip it.
 *  Escape, scrolling, a change of window size, or a press anywhere but on `anchor` closes it. */
function Popover({ id, pos, width, anchor, onClose, children }: {
  id: string; pos: PopPos; width: number; anchor: React.RefObject<Element | null>; onClose: () => void; children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    const onPress = (e: PointerEvent) => { if (!anchor.current?.contains(e.target as Node)) onClose(); };
    window.addEventListener("scroll", onClose, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("pointerdown", onPress, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onClose, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("pointerdown", onPress, true);
    };
  }, [onClose, anchor]);
  return createPortal(
    <span id={id} role="tooltip" style={{ left: pos.x, top: pos.y, width, transform: pos.up ? "translateY(-100%)" : undefined }}
      className="pointer-events-none fixed z-[1100] whitespace-normal rounded-lg bg-foreground px-3 py-2 text-left text-xs font-normal normal-case leading-snug tracking-normal text-background shadow-lg">
      {children}
    </span>, document.body);
}

/** Small ⓘ icon that explains a term on hover, keyboard focus or tap. Pass a glossary term, a Tip, or plain text. */
export function InfoTip({ term, tip, text }: { term?: string; tip?: Tip; text?: string; align?: "center" | "left" | "right" }) {
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();
  const touched = useRef(false); // the current press is a finger: open on the tap itself, not on the focus that comes with it
  const [pos, setPos] = useState<PopPos | null>(null);
  const close = useCallback(() => setPos(null), []);
  const { learning } = useApp();
  const t = tip ?? (text ? { what: text } : explain(term));
  if (!t) return null;
  const detail = learning && typeof term === "string" ? TIP_DETAIL[term] : undefined;
  const W = detail ? 340 : 272;
  const show = () => {
    const chars = t.what.length + (learning ? t.why?.length ?? 0 : 0) + (detail?.length ?? 0);
    const w = fitWidth(W);
    if (ref.current) setPos(place(ref.current, w, popHeight(chars, w)));
  };
  return (
    <span ref={ref} tabIndex={0} role="img" aria-label={t.what} onBlur={close}
      onPointerEnter={(e) => { if (e.pointerType !== "touch") show(); }} onPointerLeave={(e) => { if (e.pointerType !== "touch") close(); }}
      onPointerDown={(e) => { touched.current = e.pointerType === "touch"; }}
      onFocus={() => { if (!touched.current) show(); }}
      onClick={(e) => {
        e.preventDefault(); e.stopPropagation(); // inside a label or a clickable row, tapping the icon only explains
        if (touched.current) { if (pos) close(); else show(); }
        touched.current = false;
      }}
      className="relative ml-1 inline-flex pointer-coarse:before:absolute pointer-coarse:before:-inset-2.5 pointer-coarse:before:content-[''] h-3.5 w-3.5 shrink-0 cursor-help items-center justify-center rounded-full bg-secondary-hover align-middle text-[9px] font-bold normal-case leading-none tracking-normal text-muted-foreground hover:bg-info hover:text-info-foreground focus:bg-info focus:text-info-foreground focus:outline-none">
      i
      {pos && (
        <Popover id={id} pos={pos} width={fitWidth(W)} anchor={ref} onClose={close}>
          {t.what}
          {learning && t.why && <span className="mt-1 block text-info">Why it matters: {t.why}</span>}
          {detail && <span className="mt-1.5 block border-t border-foreground pt-1.5 text-violet">Learning: {detail}</span>}
        </Popover>
      )}
    </span>
  );
}

/** Things that already do something when tapped. Their explanation shows on press-and-hold instead. */
const ACTION = "a, button, input, select, textarea, label, summary, .cursor-pointer";

/** Tooltip on the thing itself (a button, badge or link) with no ⓘ icon. Waits a moment, so passing over it shows nothing.
 *  On a touch screen a badge explains itself on tap; a button does its job on tap and explains itself on press-and-hold.
 *  Set `focusable` when the child cannot take keyboard focus on its own. */
export function Hint({ text, term, children, side, focusable, className = "inline-flex" }: {
  text?: string; term?: string; children: React.ReactNode; side?: "right"; focusable?: boolean; className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const press = useRef<"none" | "touch" | "held">("none");
  const [pos, setPos] = useState<PopPos | null>(null);
  const close = useCallback(() => { if (timer.current) clearTimeout(timer.current); setPos(null); }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const what = text ?? explain(term)?.what;
  if (!what) return <>{children}</>;
  const show = () => { const w = fitWidth(272); if (ref.current) setPos(place(ref.current, w, popHeight(what.length, w), side)); };
  const wait = (ms: number, then: () => void) => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(then, ms); };
  const cancelHold = () => { if (press.current === "touch" && timer.current) clearTimeout(timer.current); };
  return (
    <span ref={ref} className={`hold-hint ${className}`} tabIndex={focusable ? 0 : undefined} aria-describedby={pos ? id : undefined}
      onPointerEnter={(e) => { if (e.pointerType !== "touch") wait(350, show); }} onPointerLeave={(e) => { if (e.pointerType !== "touch") close(); }}
      onPointerDown={(e) => {
        if (e.pointerType !== "touch") { press.current = "none"; close(); return; }
        press.current = "touch";
        if (side !== "right") wait(500, () => { press.current = "held"; show(); }); // menu links: holding is for the browser's own link menu
      }}
      onPointerUp={cancelHold} onPointerCancel={cancelHold}
      onContextMenu={(e) => { if (press.current === "held") e.preventDefault(); }}
      onClickCapture={(e) => {
        const was = press.current;
        press.current = "none";
        if (was === "held") { e.preventDefault(); e.stopPropagation(); } // the hold only explains
        else if (was === "touch" && !(e.target as Element).closest(ACTION)) { if (pos) close(); else show(); }
      }}
      onFocus={(e) => { if (e.target.matches(":focus-visible")) show(); }} onBlur={close}>
      {children}
      {pos && <Popover id={id} pos={pos} width={fitWidth(272)} anchor={ref} onClose={close}>{what}</Popover>}
    </span>
  );
}

/** Browser `title` tooltips never show on a touch screen. This opens the same text when such an element is tapped. */
export function TouchTitles() {
  const anchor = useRef<Element | null>(null);
  const id = useId();
  const [tip, setTip] = useState<{ text: string; pos: PopPos } | null>(null);
  const close = useCallback(() => setTip(null), []);
  useEffect(() => {
    let finger = false;
    const onDown = (e: PointerEvent) => { finger = e.pointerType === "touch"; };
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element).closest?.("[title]");
      const text = el?.getAttribute("title");
      if (!finger || !el || !text || (e.target as Element).closest("a, button, input, select, textarea, label")) return;
      const w = fitWidth(272);
      anchor.current = el;
      setTip((cur) => (cur?.text === text ? null : { text, pos: place(el as HTMLElement, w, popHeight(text.length, w)) }));
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("click", onClick);
    return () => { document.removeEventListener("pointerdown", onDown, true); document.removeEventListener("click", onClick); };
  }, []);
  return tip && <Popover id={id} pos={tip.pos} width={fitWidth(272)} anchor={anchor} onClose={close}>{tip.text}</Popover>;
}

const BAND_TIP: Record<Band, string> = {
  Low: "Low: less than a 12% chance of a sustained outage in the next 72 hours.",
  Medium: "Medium: a 12% to 25% chance of a sustained outage in the next 72 hours.",
  High: "High: a 25% to 45% chance of a sustained outage in the next 72 hours. Flagged for patrol from here up.",
  Critical: "Critical: a 45% or higher chance of a sustained outage in the next 72 hours.",
  UNSCORED: "Not scored: the map data does not say which feeder this segment belongs to, so the system will not guess.",
};

export function RiskPill({ band }: { band: Band }) {
  const c = BAND_COLORS[band] ?? BAND_COLORS.UNSCORED;
  return (
    <Hint text={BAND_TIP[band]}>
      <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${c.pill}`}>
        {band}
      </span>
    </Hint>
  );
}

function ShapCaption() {
  const { plain } = useApp();
  return <div className="pt-1 text-[11px] text-muted-foreground">{plain ? "Red bars push the risk up, blue bars push it down. Longer bar = bigger effect." : "TreeSHAP log-odds contributions · rose pushes risk up, blue pushes risk down"}</div>;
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
    <section className={`rounded-lg border border-border bg-card text-card-foreground shadow-sm ${className}`}>
      {(title || right) && (
        <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 @wide:flex-nowrap">
          <div className="min-w-0 flex-1 basis-56 @wide:min-w-auto @wide:flex-initial @wide:basis-auto">
            {title && <h2 className="text-sm font-semibold text-foreground">{title}<InfoTip term={typeof title === "string" ? title : undefined} text={tip} align="left" /></h2>}
            {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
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
    slate: "text-foreground", rose: "text-destructive", amber: "text-warning", emerald: "text-success", sky: "text-info",
  };
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3 shadow-sm">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}<InfoTip term={label} text={tip} align="left" /></div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${tones[tone]}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

/** Circular spinner. Inherits text colour; size in Tailwind units (h/w). */
export function Spinner({ className = "h-4 w-4", label }: { className?: string; label?: string }) {
  return (
    <span role="status" aria-label={label ?? "Loading"} className={`inline-block shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent opacity-80 ${className}`} />
  );
}

/** Seconds since `active` became true (0 when inactive). Used for long-running actions. */
export function useElapsed(active: boolean) {
  const [s, setS] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t0 = Date.now();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setS(0);
    const t = setInterval(() => setS(Math.floor((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(t);
  }, [active]);
  return active ? s : 0;
}

export const fmtElapsed = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Loading placeholder: pulsing block with a centred spinner and optional label.
 *  If loading drags on (free-tier API waking from sleep) a reassuring hint appears. */
export function Skeleton({ className = "h-24", label, spinner = true }: { className?: string; label?: string; spinner?: boolean }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!label) return;
    const t = setTimeout(() => setSlow(true), 7000);
    return () => clearTimeout(t);
  }, [label]);
  return (
    <div aria-busy="true" className={`relative overflow-hidden rounded-lg bg-secondary-hover/60 ${className}`}>
      <div className="absolute inset-0 animate-pulse bg-secondary-hover/60" />
      {spinner && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-center text-muted-foreground">
          <Spinner className={label ? "h-6 w-6" : "h-4 w-4"} label={label} />
          {label && <div className="text-sm font-medium text-muted-foreground">{label}</div>}
          {label && slow && <div className="max-w-sm text-xs text-muted-foreground">Still working. The demo server sleeps when idle and can take up to a minute to wake.</div>}
        </div>
      )}
    </div>
  );
}

/** Wraps content that is being refreshed in place: dims it and floats a status pill on top. */
export function Refreshing({ active, label = "Updating…", children, className = "", blockInput = true }: {
  active: boolean; label?: string; children: React.ReactNode; className?: string;
  /** false keeps the content interactive (e.g. live sliders inside the refreshed area). */
  blockInput?: boolean;
}) {
  return (
    <div className={`relative ${className}`} aria-busy={active}>
      <div className={`transition-opacity duration-200 ${active ? (blockInput ? "pointer-events-none opacity-60" : "opacity-90") : ""}`}>{children}</div>
      {active && (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center">
          <span className="flex items-center gap-2 rounded-full bg-foreground/90 px-3 py-1.5 text-xs font-medium text-background shadow-lg">
            <Spinner className="h-3.5 w-3.5" /> {label}
          </span>
        </div>
      )}
    </div>
  );
}

/** Thin indeterminate progress bar (top of a card or the page). */
export function ProgressBar({ value, className = "" }: { value?: number; className?: string }) {
  return (
    <div className={`relative h-1.5 w-full overflow-hidden rounded-full bg-secondary-hover ${className}`}>
      {value === undefined
        ? <div className="lsg-indeterminate absolute inset-y-0 w-1/3 rounded-full bg-info" />
        : <div className="h-full rounded-full bg-info transition-[width] duration-500" style={{ width: `${Math.max(2, Math.min(100, value))}%` }} />}
    </div>
  );
}

export function Button({ children, onClick, variant = "primary", disabled, loading = false, className = "", type = "button", hint }: {
  children: React.ReactNode; onClick?: () => void; variant?: "primary" | "secondary" | "danger" | "ghost";
  disabled?: boolean; loading?: boolean; className?: string; type?: "button" | "submit";
  /** What pressing it does, as a tooltip. */
  hint?: string;
}) {
  const v: Record<string, string> = {
    // The Standard UI button looks: one primary for each view, secondary (outlined) beside it.
    primary: "sui-btn-primary",
    secondary: "sui-btn-outline",
    danger: "sui-btn-destructive",
    ghost: "sui-btn-ghost",
  };
  const button = (
    <button type={type} onClick={onClick} disabled={disabled || loading} aria-busy={loading}
      className={`sui-btn gap-1.5 ${loading ? "disabled:opacity-80" : ""} ${v[variant]} ${className}`}>
      {loading && <Spinner className="h-3.5 w-3.5" />}
      {children}
    </button>
  );
  return hint ? <Hint text={hint} className={className.includes("w-full") ? "flex w-full" : "inline-flex shrink-0 max-sm:max-w-full max-sm:shrink"}>{button}</Hint> : button;
}

// Plain-English page intros used when the app is in Plain English view.
const PLAIN_INTRO: Record<string, string> = {
  "Live Grid Map": "Every section of power line gets a score: the chance it loses power in the next 72 hours. Red means likely, green means unlikely. Click any line to see why.",
  "Reliability Data Hub": "Raw data from grid systems is cleaned in stages. Anything that looks wrong is set aside with a reason, never silently thrown away.",
  "Model Lab & ROI": "How good the prediction model is, and how many customers it helps protect per day depending on how many lines we choose to flag.",
  "Storm Operations": "Before a storm arrives, the model uses only the forecast (never hindsight) to rank which lines crews should check first.",
  "Drift & Resilience": "Watches whether today's conditions look different from what the model learned, and shows the system keeps working when a data feed fails.",
  "Failure Scenarios": "Break one part of the system on purpose and see where it fails, who notices, and how it is fixed. The fault is planted, but the app's response to it is real.",
  "Audit Log": "A record of what happened in the system and who did it. The app only adds rows, and Reset Demo keeps them.",
  "What-If Simulator": "Move the sliders to imagine a storm and see instantly which areas would be at risk. Nothing is saved.",
}

export function PageHeader({ about, title, subtitle, right }: {
  /** A few words on what the page is about, shown after its menu group. */
  about?: string; title: string; subtitle?: string; right?: React.ReactNode;
}) {
  const { plain } = useApp();
  const group = groupLabel(usePathname());
  if (plain && PLAIN_INTRO[title]) subtitle = PLAIN_INTRO[title];
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-2 @wide:flex-nowrap">
      <div className="min-w-0 flex-1 basis-72 @wide:min-w-auto @wide:flex-initial @wide:basis-auto">
        <div className="text-xs font-semibold uppercase tracking-wider text-info">{[group, about].filter(Boolean).join(" · ")}</div>
        <h1 className="text-xl font-semibold text-foreground">{title}</h1>
        {subtitle && <p className="mt-0.5 max-w-3xl text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{right}<HoodButton /></div>
    </div>
  );
}

/** What went wrong, in words. Pass `onRetry` where loading again can help. */
export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  const text = error.replace(/^(\w*Error: )+/, "");
  const offline = /failed to fetch|load failed|networkerror|unreachable|^50[234]/i.test(text);
  return (
    <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive-soft px-4 py-3 text-sm text-destructive">
      <span className="min-w-0 [overflow-wrap:anywhere]">{offline ? "The demo server did not answer. It may be waking up, which can take a minute." : text}</span>
      {onRetry && <button onClick={onRetry} className="rounded-lg bg-card px-3 py-1.5 font-medium text-foreground ring-1 ring-border hover:bg-muted">Try again</button>}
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
            <div className="truncate text-right text-foreground max-lg:whitespace-normal" title={i.text}>{i.text}</div>
            <div className="flex items-center gap-1.5">
              <div className="h-3.5 shrink-0 rounded-sm" style={{ width: `calc((100% - 3rem) * ${Math.max(w, 2) / 100})`, background: up ? "var(--destructive)" : "var(--info)" }} />
              <span className={`tabular-nums ${up ? "text-destructive" : "text-info"}`}>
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
    <div className={`rounded-xl border border-violet/30 bg-violet-soft/70 p-3 text-xs leading-relaxed text-foreground ${className}`}>
      <div className="mb-0.5 text-[11px] font-bold uppercase tracking-wide text-violet">{title}</div>
      {children}
    </div>
  );
}
