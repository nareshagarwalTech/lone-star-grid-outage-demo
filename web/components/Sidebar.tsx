"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { HOW_IT_WORKS } from "@/lib/howItWorks";
import { isActive, NAV_GROUPS, type NavItem } from "@/lib/nav";
import { useDismiss, usePersisted } from "@/lib/persist";
import { useApp } from "./AppState";
import { ReadyCheck } from "./ReadyCheck";
import { Hint } from "./ui";

function Choice({ label, options, value, onPick }: { label: string; options: [boolean, string][]; value: boolean; onPick: (v: boolean) => void }) {
  return (
    <div role="group" aria-label={label}>
      <div className="mb-1 text-slate-400">{label}</div>
      <div className="flex rounded-lg bg-slate-800 p-0.5 font-semibold">
        {options.map(([v, l]) => (
          <button key={l} onClick={() => onPick(v)} aria-pressed={value === v}
            className={`flex-1 rounded-md px-2 py-1 max-lg:py-2 ${value === v ? "bg-slate-950 text-white shadow-sm" : "text-slate-300 hover:text-white"}`}>{l}</button>
        ))}
      </div>
    </div>
  );
}

function SettingsMenu({ rail }: { rail: boolean }) {
  const { learning, setLearning, plain, setPlain } = useApp();
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(box, open, close);
  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-label="Settings" title="Settings" aria-expanded={open}
        className={`grid h-6 w-6 place-items-center rounded-md text-sm text-slate-400 hover:bg-slate-800 hover:text-slate-200 max-lg:h-10 max-lg:w-10 max-lg:text-lg ${rail ? "lg:h-9 lg:w-9 lg:text-base" : ""}`}>⚙</button>
      {open && (
        <div className={`absolute bottom-8 left-0 z-50 w-60 rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs text-slate-300 shadow-xl max-lg:bottom-11 max-lg:left-auto max-lg:right-0 ${rail ? "lg:bottom-0 lg:left-11" : ""}`}>
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Settings</div>
          {learning && ( // Demo mode is screen-shared, so nothing in it shows that another mode exists
            <div className="mb-3">
              <Choice label="Presentation" options={[[false, "Demo"], [true, "Learning"]]} value={learning} onPick={(v) => { setLearning(v); setOpen(false); }} />
              <p className="mt-1 leading-snug text-slate-400">Shortcut, both ways: Ctrl/⌘ + Shift + L</p>
            </div>
          )}
          <div><Choice label="Explanations" options={[[true, "Plain English"], [false, "Technical"]]} value={plain} onPick={setPlain} /></div>
          <p className="mt-1 leading-snug text-slate-400">Plain English for any audience; Technical shows model, rule and pipeline details.</p>
          <button onClick={() => { setOpen(false); setReady(true); }} className="mt-3 w-full rounded-lg bg-slate-800 px-2 py-1.5 text-left font-semibold text-slate-200 hover:bg-slate-700 max-lg:py-2.5">Get ready: load every page once</button>
        </div>
      )}
      {ready && <ReadyCheck onClose={() => setReady(false)} />}
    </div>
  );
}

/** Always visible from 1024px wide, where it can shrink to a strip of icons (`rail`).
 *  Below that it is a menu that slides in over the page (opened from the top bar) and is always full width. */
export function Sidebar({ open, onClose, rail, onRail, onSearch }: {
  open: boolean; onClose: () => void; rail: boolean; onRail: () => void; onSearch: () => void;
}) {
  const path = usePathname();
  const { health, learning } = useApp();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [closed, setClosed] = usePersisted("navClosedGroups", "");
  const closedIds = closed.split(",").filter(Boolean);
  const pending = health?.pending_approvals ?? 0;

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const wide = rail ? "lg:hidden" : ""; // text that the strip of icons has no room for
  const link = (n: NavItem, accent: string, dim: string) => {
    const active = isActive(n.href, path);
    const badge = n.href === "/agents" && pending > 0;
    const what = HOW_IT_WORKS[n.href]?.what;
    return (
      <li key={n.href}>
        <Hint text={rail ? [n.label, what].filter(Boolean).join(": ") : what} side="right" className="block">
          <Link href={n.href} aria-current={active ? "page" : undefined} aria-label={badge ? `${n.label}, ${pending} waiting for approval` : n.label}
            className={`relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition max-lg:py-2.5 ${rail ? "lg:justify-center lg:px-0" : ""} ${active ? "bg-slate-800 text-white" : "hover:bg-slate-900 hover:text-white"}`}>
            <span aria-hidden className={`grid h-5 w-5 shrink-0 place-items-center rounded text-[11px] font-semibold tabular-nums ${rail ? "lg:h-7 lg:w-7 lg:text-sm" : ""} ${active ? accent : dim}`}>{n.icon}</span>
            <span className={`flex-1 ${wide}`}>{n.label}</span>
            {badge && <span className={`rounded-full bg-amber-400 px-1.5 text-[11px] font-bold text-slate-950 ${rail ? "lg:absolute lg:right-0.5 lg:top-0.5" : ""}`}>{pending}</span>}
          </Link>
        </Hint>
      </li>
    );
  };

  return (
    <>
      {open && <div className="fixed inset-0 z-[55] bg-slate-950/50 lg:hidden" onClick={onClose} aria-hidden />}
      <aside id="main-menu" onClick={(e) => { if ((e.target as Element).closest("a")) onClose(); }}
        className={`fixed inset-y-0 left-0 z-30 flex w-60 flex-col bg-slate-950 text-slate-300 lg:transition-[width] lg:duration-200 max-lg:z-[60] max-lg:w-72 max-lg:max-w-[85vw] max-lg:overscroll-contain max-lg:pb-[env(safe-area-inset-bottom)] max-lg:pl-[env(safe-area-inset-left)] max-lg:shadow-2xl max-lg:transition-[translate,visibility] max-lg:duration-200 short:overflow-y-auto ${rail ? "lg:w-16" : ""} ${open ? "" : "max-lg:invisible max-lg:-translate-x-full"}`}>
        <div className={`relative border-b border-slate-800 px-5 py-4 ${rail ? "lg:px-0" : ""}`}>
          <button ref={closeRef} onClick={onClose} aria-label="Close menu"
            className="absolute right-2 top-2 grid h-10 w-10 place-items-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden">✕</button>
          <div className={`flex items-center gap-2 ${rail ? "lg:flex-col" : ""}`}>
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-amber-400 text-lg font-black text-slate-950" aria-hidden>★</div>
            <div className={`min-w-0 flex-1 ${wide}`}>
              <div className="text-sm font-semibold leading-tight text-white">Lone Star Grid</div>
              <div className="text-[11px] leading-tight text-slate-400">— Demo Utility</div>
            </div>
            <Hint text={`${rail ? "Show the full menu" : "Shrink the menu to icons"} (Ctrl/⌘ + B)`} side="right" className="hidden lg:inline-flex">
              <button onClick={onRail} aria-label={rail ? "Expand menu" : "Collapse menu"} aria-expanded={!rail} aria-controls="main-menu"
                className="grid h-7 w-7 place-items-center rounded-md text-base text-slate-400 hover:bg-slate-800 hover:text-white">{rail ? "»" : "«"}</button>
            </Hint>
          </div>
          <div className={`mt-2 text-[10px] uppercase tracking-wider text-slate-400 ${wide}`}>Grid Operations Control Center</div>
        </div>
        <div className={`px-3 pt-3 ${rail ? "lg:px-2" : ""}`}>
          <Hint text="Find a page or a power line by name (Ctrl/⌘ + K)" side="right" className="block">
            <button onClick={onSearch} aria-label="Search pages and power lines"
              className={`flex w-full items-center gap-2 rounded-lg bg-slate-900 px-3 py-1.5 text-sm text-slate-400 ring-1 ring-slate-700 hover:text-white max-lg:py-2.5 ${rail ? "lg:justify-center lg:px-0" : ""}`}>
              <span aria-hidden>⌕</span><span className={`flex-1 text-left ${wide}`}>Search</span>
              <kbd className={`rounded border border-slate-700 px-1 font-sans text-[10px] max-lg:hidden ${wide}`}>⌘K</kbd>
            </button>
          </Hint>
        </div>
        <nav aria-label="Main" className={`flex-1 overflow-y-auto px-3 pb-4 pt-1 short:flex-none short:overflow-visible ${rail ? "lg:px-2" : ""}`}>
          {NAV_GROUPS.filter((g) => !g.learning || learning).map((g) => {
            const isClosed = closedIds.includes(g.id);
            const dim = g.learning ? "bg-slate-800 text-violet-300" : "bg-slate-800 text-slate-300";
            // A closed group still shows the page you are on. The strip of icons always shows every page.
            const shown = isClosed && !rail ? g.items.filter((n) => isActive(n.href, path)) : g.items;
            const waiting = isClosed && pending > 0 && g.id === "ops" && !shown.length;
            return (
              <div key={g.id} className="pt-2">
                <button onClick={() => setClosed((isClosed ? closedIds.filter((x) => x !== g.id) : [...closedIds, g.id]).join(","))}
                  aria-expanded={!isClosed} aria-controls={`nav-${g.id}`}
                  className={`flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider hover:bg-slate-900 max-lg:py-2.5 max-lg:text-[11px] ${g.learning ? "text-violet-300" : "text-slate-400 hover:text-slate-200"} ${wide}`}>
                  <span className="flex-1 text-left">{g.label}</span>
                  {waiting && <span className="rounded-full bg-amber-400 px-1.5 text-[11px] font-bold text-slate-950">{pending}</span>}
                  <span aria-hidden className={`text-xs transition-transform ${isClosed ? "-rotate-90" : ""}`}>▾</span>
                </button>
                {rail && <div className="mx-3 mb-2 hidden border-t border-slate-800 lg:block" />}
                <ul id={`nav-${g.id}`} className="space-y-0.5">{shown.map((n) => link(n, g.accent, dim))}</ul>
              </div>
            );
          })}
        </nav>
        <div className={`flex items-start gap-2 border-t border-slate-800 px-5 py-3 text-[11px] leading-relaxed text-slate-400 ${rail ? "lg:justify-center lg:px-0" : ""}`}>
          <span className={`flex-1 ${wide}`}>Fictional utility · synthetic data only. LightGBM + Isotonic + TreeSHAP; LangGraph for SOP reasoning.</span>
          <SettingsMenu rail={rail} />
        </div>
      </aside>
    </>
  );
}
