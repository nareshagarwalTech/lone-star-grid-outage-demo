"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { closeHood, openHood, RUN_TAB, useHood, useRunOnScreen } from "@/lib/hood";
import { BANNER } from "@/lib/banner";
import { HOOD_LAYER, HOOD_STEP, LAYERS } from "@/lib/inside";
import { LAYER_STEPS } from "@/lib/insideSteps";
import { hoodTabs, type HoodTab } from "@/lib/underHood";
import { LIVE } from "./hood/Live";
import { HoodTable } from "./hood/Table";
import { TraceView } from "./trace/TraceView";

const RUN_PAGES = ["/ask", "/agents", "/planner"];
const H = ({ children }: { children: React.ReactNode }) => <h3 className="mb-1.5 text-sm font-semibold text-foreground">{children}</h3>;

function Tab({ t }: { t: HoodTab }) {
  const Live = t.live && LIVE[t.live];
  const layer = LAYERS.find((l) => l.id === HOOD_LAYER[t.id]);
  const step = LAYER_STEPS.find((s) => s.layer === layer?.id && s.id === HOOD_STEP[t.id]);
  return (
    <div className="space-y-5 text-sm leading-relaxed text-foreground">
      <p className="text-[15px] text-foreground">{t.lead}</p>
      {Live && <Live />}
      {t.flow && <section><H>What happens, in order</H><ol className="list-decimal space-y-1 pl-5">{t.flow.map((x) => <li key={x}>{x}</li>)}</ol></section>}
      {t.table && <HoodText {...t.table} />}
      {t.facts && <section><H>Facts</H><dl className="space-y-1.5">{t.facts.map(([k, v]) => <div key={k} className="grid gap-x-3 @lg:grid-cols-[11rem_minmax(0,1fr)]"><dt className="font-medium text-foreground">{k}</dt><dd>{v}</dd></div>)}</dl></section>}
      {t.choices && (
        <section><H>Choices and trade-offs</H>
          <ul className="space-y-3">{t.choices.map((c) => (
            <li key={c.what} className="border-l-2 border-info/30 pl-3"><b className="text-foreground">{c.what}.</b> {c.why}
              {c.production && <span className="mt-0.5 block text-muted-foreground"><b className="text-foreground">In production:</b> {c.production}</span>}</li>))}</ul></section>)}
      {layer && <p className="rounded-lg bg-info-soft p-3 ring-1 ring-info/30">{step?.title ?? layer.what} <Link href={`/inside?layer=${layer.id}${HOOD_STEP[t.id] ? `&step=${HOOD_STEP[t.id]}` : ""}`} onClick={closeHood} className="whitespace-nowrap font-semibold text-info hover:underline">See the raw data →</Link></p>}
      {t.link && <Link href={t.link.href} onClick={closeHood} className="inline-block font-semibold text-info hover:underline">{t.link.label} →</Link>}
      {t.code.length > 0 && <p className="border-t border-border pt-3 text-xs text-muted-foreground">Code: <span className="break-words font-mono">{t.code.join(", ")}</span></p>}
    </div>
  );
}

/** A table of sentences reads left to right, unlike a table of numbers. */
function HoodText({ head, rows }: { head: string[]; rows: string[][] }) {
  return <div className="[&_td]:text-left [&_th]:text-left"><HoodTable head={head} rows={rows} /></div>;
}

/** One drawer for every page, on the right. Closed by default, so it is only there when someone asks how it works. */
export function UnderHood() {
  const path = usePathname();
  const hood = useHood();
  const run = useRunOnScreen(path);
  const panel = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const tabs = hoodTabs(path);
  const trace = hood.trace ?? (run ? { id: run, step: undefined } : null);
  const showRun = !!trace || RUN_PAGES.includes(path);
  const open = hood.open && (tabs.length > 0 || showRun);
  const names = [...(showRun ? [{ id: RUN_TAB, label: "This run" }] : []), ...tabs.map((t) => ({ id: t.id, label: t.label }))];
  const current = names.find((n) => n.id === hood.tab)?.id ?? (run ? RUN_TAB : tabs[0]?.id ?? RUN_TAB);
  const tab = tabs.find((t) => t.id === current);

  // ?hood=<topic> opens a topic from a link. Leaving the page closes the drawer, unless the search opened it on the way.
  const seen = useRef<string | null>(null);
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("hood");
    if (wanted) openHood(wanted);
    else if (seen.current && seen.current !== path) closeHood();
    seen.current = path;
  }, [path]);

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const soon = setTimeout(() => closeButton.current?.focus({ preventScroll: true }), 220); // it can take the focus only once it has slid in
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") { e.preventDefault(); closeHood(); } // one press closes one panel, so the Ask panel stays
      if (e.key !== "Tab" || !box.current || box.current.offsetWidth < window.innerWidth * 0.9) return;
      const all = [...box.current.querySelectorAll<HTMLElement>("button:not(:disabled), a[href], input, summary")].filter((x) => x.offsetParent);
      const edge = e.shiftKey ? all[0] : all[all.length - 1]; // it covers the page, so Tab stays inside
      if (document.activeElement === edge || !box.current.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? all[all.length - 1] : all[0])?.focus(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => { clearTimeout(soon); window.removeEventListener("keydown", onKey, true); before?.focus?.({ preventScroll: true }); };
  }, [open]);
  useEffect(() => {
    panel.current?.scrollTo({ top: 0 });
    box.current?.querySelector('[role=tab][aria-selected=true]')?.scrollIntoView({ block: "nearest", inline: "nearest" }); // on a phone the topics are one long row
  }, [current, path, open]);

  return (
    <div ref={box} role="dialog" aria-label="Under the hood" className={`fixed inset-y-0 right-0 z-[950] flex w-[760px] max-w-full flex-col border-l border-border bg-card text-foreground shadow-lg transition-[translate,visibility] duration-200 ${open ? "translate-x-0" : "invisible translate-x-full"}`}>
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3 max-sm:px-4">
        <div className="min-w-0"><h2 className="text-lg font-semibold">Under the hood</h2><p className="text-[11px] leading-snug text-warning">{BANNER}</p></div>
        <button ref={closeButton} onClick={closeHood} aria-label="Close" className="rounded-md px-3 py-1.5 text-muted-foreground hover:bg-muted">✕</button>
      </div>
      {open && (
        <>
          {names.length > 1 && (
            <div role="tablist" aria-label="Topics" className="scroll-x flex shrink-0 flex-wrap gap-1.5 border-b border-border px-5 py-2.5 max-sm:flex-nowrap max-sm:px-4">
              {names.map((n) => (
                <button key={n.id} role="tab" aria-selected={n.id === current} onClick={() => openHood(n.id)}
                  className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium ${n.id === current ? "bg-foreground text-background" : "bg-muted text-foreground hover:bg-secondary-hover"}`}>{n.label}</button>))}
            </div>)}
          <div ref={panel} role="tabpanel" aria-label={names.find((n) => n.id === current)?.label} className="@container min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] max-sm:px-4">
            {tab ? <Tab key={path + tab.id} t={tab} /> : trace ? <TraceView key={trace.id} id={trace.id} step={trace.step} />
              : <p className="text-sm text-muted-foreground">Nothing has run on this page yet. Start one, and every step shows here with what went in, what came out, the time and the cost.</p>}
          </div>
        </>)}
    </div>
  );
}
