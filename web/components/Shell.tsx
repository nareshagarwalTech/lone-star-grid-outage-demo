"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { api, modeLabel } from "@/lib/api";
import { useApp } from "./AppState";
import { PAGE_NOTES } from "@/lib/learning";
import { HOW_IT_WORKS } from "@/lib/howItWorks";
import { Hint, Spinner, TouchTitles } from "./ui";
import { BANNER } from "@/lib/banner";
import { isLearningPage, nextPage, pageLabel } from "@/lib/nav";
import { agentRun } from "@/lib/agentRun";
import { forget, useDismiss, usePersisted } from "@/lib/persist";
import { clearAsk } from "./AskChat";
import { AskWidget } from "./AskWidget";
import { PasscodeDialog } from "./PasscodeDialog";
import { QuickSearch } from "./QuickSearch";
import { SegmentDrawer } from "./SegmentDrawer";
import { Sidebar } from "./Sidebar";
import { UnderHood } from "./UnderHood";


const GUIDE = [
  { href: "/", cue: "Normal day: 1,200 segments scored by the trained LightGBM. Click the top segment → calibrated probability + SHAP." },
  { href: "/data-hub", cue: "Bronze → Silver quarantine (every seeded defect caught, nothing silently dropped) → Gold PIT features." },
  { href: "/model-lab", cue: "Champion LightGBM vs LogReg challenger, LOSO backtest, calibration, and the threshold ROI slider." },
  { href: "/storm", cue: "Trigger Storm Alpha (forecast-only, leakage-tested). 369 flagged; 12 crews × 8 = 96 ranked by prob × customers × criticality. Flip Critical-load priority OFF/ON to show hospitals jump the queue (Storm Charlie: 11% hospital line ranks #36)." },
  { href: "/patrol", cue: "Quick Finding on the #1 segment → live LightGBM rescore + SHAP diff, appended to gold_patrol_labels." },
];

function ResetButton({ compact = false }: { compact?: boolean }) {
  const { bump, refresh, toast, setBusy, busy, markReset } = useApp();
  const [open, setOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(box, open, close);
  const go = async () => {
    setOpen(false);
    setResetting(true);
    setBusy("Resetting demo to the normal-day baseline…");
    try {
      await api.seedReset();
      toast("Demo reset: normal day, baseline model, failure toggles off");
      clearAsk();
      agentRun.clear();
      forget("plannerRun");
      forget("plannerRecording");
      markReset();
      await refresh(); // the pages must know it is a normal day before they load again
      bump();
    } catch (e) {
      toast(`Reset failed: ${e instanceof Error ? e.message : e}`, "error");
    } finally {
      setBusy(null);
      setResetting(false);
    }
  };
  return (
    <div ref={box} className="relative">
      <Hint text="Back to the normal-day baseline in about a second: baseline model and scores, failure drills off, patrol findings and approvals cleared. It asks first.">
      <button onClick={() => setOpen((o) => !o)} disabled={!!busy} aria-expanded={open}
        className={`inline-flex items-center gap-1.5 rounded-lg font-medium ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-50 ${compact ? "px-2 py-0.5 text-xs" : "px-3 py-1.5 text-sm"}`}>
        {resetting && <Spinner className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} />}
        {resetting ? "Resetting…" : "Reset Demo"}
      </button>
      </Hint>
      {open && (
        <div role="group" aria-label="Confirm reset" className={`absolute right-0 z-50 w-72 whitespace-normal rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-lg ${compact ? "bottom-8" : "top-10"}`}>
          <div className="font-semibold text-slate-900">Reset the demo?</div>
          <p className="mt-1 text-xs text-slate-500">Restores the normal-day baseline in about a second: baseline model and scores, failure toggles off, patrol findings and approvals cleared. Nothing is retrained.</p>
          <div className="mt-3 flex justify-end gap-2">
            <button className="rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100" onClick={() => setOpen(false)}>Cancel</button>
            <button className="rounded-md bg-rose-600 px-2 py-1 text-xs font-medium text-white hover:bg-rose-500" onClick={go}>Reset now</button>
          </div>
        </div>
      )}
    </div>
  );
}

function ModeBadge() {
  const { health } = useApp();
  if (!health) return <span className="h-6 w-24 animate-pulse rounded-full bg-slate-200" />;
  if (health.weather_degraded)
    return (
      <Hint focusable text="The weather feed is switched off, so scores come from the backup model that uses no weather. Restore the feed on Drift & Resilience.">
        <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-300">DEGRADED</span>
      </Hint>
    );
  const storm = health.mode.startsWith("storm:");
  return (
    <Hint focusable text={storm
      ? "Every page is showing scores for this storm's forecast. Use Back to Normal Day on Storm Operations to leave."
      : "Every page is showing scores for the everyday forecast. Trigger a storm on Storm Operations to change it."}>
      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${storm ? "bg-rose-50 text-rose-700 ring-rose-300" : "bg-emerald-50 text-emerald-700 ring-emerald-200"}`}>
        {modeLabel(health.mode)}
      </span>
    </Hint>
  );
}

const BAR_BUTTON = "h-9 shrink-0 rounded-lg px-2.5 text-sm font-semibold lg:hidden";

/** One row on a laptop. Below 1024px the banner gets its own line, and the menu, the demo guide and Ask are opened
 *  from here, so nothing floats over the page. */
function TopBar({ menuButton, menuOpen, onMenu, onGuide, onAsk }: { menuButton: React.RefObject<HTMLButtonElement | null>; menuOpen: boolean; onMenu: () => void; onGuide: () => void; onAsk: () => void }) {
  const { healthError, learning, busy, health } = useApp();
  const path = usePathname();
  const working = !!busy || !!healthError || !health;
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 max-lg:h-auto max-lg:flex-wrap max-lg:gap-x-2 max-lg:gap-y-1 max-lg:px-4 max-lg:py-1.5 short:flex-nowrap">
      {working && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden" aria-hidden>
          <div className="lsg-indeterminate absolute inset-y-0 w-1/3 bg-sky-500" />
        </div>
      )}
      <button ref={menuButton} onClick={onMenu} aria-label="Open menu" aria-expanded={menuOpen} aria-controls="main-menu"
        className="-ml-2 grid h-9 w-10 shrink-0 place-items-center rounded-lg text-xl text-slate-700 hover:bg-slate-100 lg:hidden">☰</button>
      <span className="mr-auto min-w-0 flex-1 basis-0 truncate text-sm font-semibold text-slate-900 max-md:hidden lg:hidden short:hidden">Lone Star Grid — Demo Utility</span>
      <div className="flex items-center gap-3 max-lg:order-last max-lg:w-full max-lg:flex-wrap max-lg:gap-x-3 max-lg:gap-y-1 short:order-none short:w-auto short:min-w-0 short:flex-1">
        <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-900 ring-1 ring-amber-300 max-lg:rounded-md max-lg:px-2 max-lg:py-0.5 max-lg:text-[11px] max-lg:leading-snug">{BANNER}</span>
        {healthError && <span className="flex items-center gap-1.5 text-xs text-amber-700"><Spinner className="h-3 w-3" /> Connecting to the demo server. Data will load in a moment…</span>}
        {!health && !healthError && <span className="flex items-center gap-1.5 text-xs text-slate-500"><Spinner className="h-3 w-3" /> Connecting…</span>}
      </div>
      <div className="flex shrink-0 items-center gap-3 whitespace-nowrap max-lg:gap-2 max-md:ml-auto max-sm:gap-1.5">
        {learning && <span className="rounded-full bg-violet-100 px-2.5 py-1 text-xs font-semibold text-violet-800 ring-1 ring-violet-300" title="Interview notes are visible. Switch to Demo in Settings (⚙, bottom-left) or press Ctrl/⌘+Shift+L before sharing your screen.">Learning<span className="max-sm:hidden"> mode</span></span>}
        <div className={`flex ${learning ? "max-[359px]:hidden" : ""}`}><ModeBadge /></div>
        <div className="max-sm:hidden short:hidden"><ResetButton /></div>
        {learning && path !== "/traces" && <button onClick={onGuide} className={`${BAR_BUTTON} text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50`}>Guide</button>}
        {!path.startsWith("/ask") && <button onClick={onAsk} className={`${BAR_BUTTON} bg-slate-900 text-white hover:bg-slate-800`}>✦ Ask</button>}
      </div>
    </header>
  );
}

function Footer() {
  const { health } = useApp();
  return (
    <footer className="flex items-center justify-between gap-4 border-t border-slate-200 bg-white px-6 py-2 text-xs text-slate-500 max-lg:items-end max-lg:px-4 lg:pr-32">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 tabular-nums">
        <Hint focusable text="The number that generates the synthetic data. The same seed always gives the same data."><span>SEED <b className="text-slate-800">{health?.active_seed ?? "—"}</b></span></Hint>
        <Hint focusable text="Id of the trained model that produced the scores you see. It changes after a retrain."><span>Model <b className="text-slate-800">{health?.active_model_version ?? "—"}</b></span></Hint>
        <Hint focusable text="Which forecast the scores are for: a normal day or one of the storms."><span>Scoring mode <b className="text-slate-800">{health ? modeLabel(health.mode) : "—"}{health?.weather_degraded ? " (no-weather fallback)" : ""}</b></span></Hint>
        <span className="text-slate-500">{BANNER}</span>
      </div>
      <div className="shrink-0 whitespace-nowrap"><ResetButton compact /></div>
    </footer>
  );
}

function GuideIfLearning(props: { small: boolean; onSmallClose: () => void }) {
  const { learning } = useApp();
  const path = usePathname();
  return learning && path !== "/traces" ? <DemoGuideDock {...props} /> : null; // it would cover the values on a trace
}

/** Docked bottom-right on a laptop. Below 1024px it stays closed until opened from the top bar (`small`). */
function DemoGuideDock({ small, onSmallClose }: { small: boolean; onSmallClose: () => void }) {
  const [open, setOpen] = useState(true);
  const [hidden, setHidden] = useState(false);
  const path = usePathname();
  const router = useRouter();
  const idx = Math.max(0, GUIDE.findIndex((g) => g.href === path));
  const go = (i: number) => router.push(GUIDE[i].href);
  return (
    <>
    {hidden && (
      <button onClick={() => setHidden(false)} className="fixed bottom-20 right-5 z-40 rounded-full bg-slate-900 px-3 py-1.5 text-xs font-medium text-white shadow-lg max-lg:hidden">
        5-Min Demo Guide
      </button>
    )}
    <section aria-label="Demo guide" className={`fixed bottom-20 right-5 z-40 w-80 rounded-xl border border-slate-200 bg-white shadow-xl max-lg:bottom-[max(0.75rem,env(safe-area-inset-bottom))] max-lg:right-3 max-sm:left-3 max-sm:w-auto ${small ? "" : "max-lg:hidden"} ${hidden ? "lg:hidden" : ""}`}>
      <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
        <button className="text-xs font-semibold text-slate-800" onClick={() => setOpen((o) => !o)}>
          5-Min Demo Guide · Step {idx + 1}/5 {open ? "▾" : "▸"}
        </button>
        <button className="text-xs text-slate-500 hover:text-slate-700 max-lg:hidden" onClick={() => setHidden(true)}>Hide</button>
        <button className="-my-1 px-2 py-1 text-xs text-slate-500 lg:hidden" onClick={onSmallClose}>Close</button>
      </div>
      {open && (
        <div className="px-3 py-2">
          <p className="text-xs leading-relaxed text-slate-600">{GUIDE[idx].cue}</p>
          <div className="mt-2 flex justify-between">
            <button disabled={idx === 0} onClick={() => go(idx - 1)} className="rounded px-2 py-1 text-xs ring-1 ring-slate-300 disabled:opacity-40 max-lg:px-4 max-lg:py-2">Back</button>
            <button disabled={idx === GUIDE.length - 1} onClick={() => go(idx + 1)} className="rounded bg-slate-900 px-2 py-1 text-xs text-white disabled:opacity-40 max-lg:px-4 max-lg:py-2">Next</button>
          </div>
        </div>
      )}
    </section>
    </>
  );
}

/** Learning mode only: what the page does, step by step, with the interview notes folded inside.
 *  Open or closed is remembered across pages and visits. */
function HowItWorksPanel() {
  const { learning, plain } = useApp();
  const path = usePathname();
  const [saved, setSaved] = usePersisted("howItWorksOpen", "1");
  const open = saved !== "0";
  const [notes, setNotes] = useState(false);
  const h = HOW_IT_WORKS[path];
  const n = PAGE_NOTES[path];
  if (!learning || !h) return null;
  const toggle = () => setSaved(open ? "0" : "1");
  return (
    <section className="mb-4 rounded-xl border border-violet-200 bg-violet-50/70 text-sm text-slate-700">
      <button onClick={toggle} aria-expanded={open} aria-controls="how-it-works" className="flex w-full items-baseline justify-between gap-4 px-4 py-2.5 text-left">
        <span className="min-w-0">
          <span className="font-semibold text-violet-900 [overflow-wrap:anywhere]">How this page works</span>
          <span className="ml-2 text-[13px] text-slate-600">{h.what}</span>
        </span>
        <span className="shrink-0 text-xs font-medium text-violet-700">{open ? "Hide ▴" : "Show ▾"}</span>
      </button>
      {open && (
        <div id="how-it-works" className="px-4 pb-3">
          <ol className="grid gap-x-5 gap-y-3 @xl:grid-cols-2 @wide:grid-cols-4">
            {h.steps.map((s, i) => (
              <li key={s.title} className="flex gap-2 text-[13px] leading-relaxed">
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-violet-600 text-[11px] font-semibold text-white">{i + 1}</span>
                <span className="min-w-0"><b className="text-slate-900">{s.title}</b><br />{plain ? s.plain : s.tech}</span>
              </li>
            ))}
          </ol>
          <div className="mt-3 grid gap-x-5 gap-y-1 border-t border-violet-200 pt-2.5 text-[13px] leading-relaxed @xl:grid-cols-2">
            <p><b className="text-slate-900">Try it:</b> {h.tryIt}</p>
            <p><b className="text-slate-900">Good to know:</b> {h.goodToKnow}</p>
          </div>
          {n && (
            <div className="mt-2.5 border-t border-violet-200 pt-2">
              <button onClick={() => setNotes((v) => !v)} aria-expanded={notes} className="text-xs font-semibold text-violet-700 hover:underline">
                {notes ? "▾ Hide interview notes" : "▸ Show interview notes"}
              </button>
              {notes && (
                <div className="mt-1.5">
                  <div className="text-[13px] font-semibold text-slate-900">{n.title}</div>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-[13px] leading-relaxed">
                    {n.points.map((p) => <li key={p}>{p}</li>)}
                  </ul>
                  {n.say && <p className="mt-2 text-[13px] italic text-violet-900">Say it like this: &ldquo;{n.say}&rdquo;</p>}
                  <Link href="/interview-prep" className="mt-2 inline-block text-xs font-semibold text-violet-700 hover:underline">Open the full interview Q&amp;A →</Link>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Toasts() {
  const { toasts, dismissToast, busy } = useApp();
  return (
    <div role="status" aria-live="polite" className="fixed left-1/2 top-16 z-50 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col items-center gap-2 max-lg:top-24 short:top-14">
      {busy && (
        <div className="flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm text-white shadow-lg">
          <Spinner className="h-3.5 w-3.5" /> {busy}
        </div>
      )}
      {toasts.map((t) => (
        <div key={t.id} role={t.kind === "error" ? "alert" : undefined} className={`flex items-start gap-3 rounded-lg py-2 pl-4 pr-2 text-sm text-white shadow-lg ${t.kind === "error" ? "bg-rose-700" : t.kind === "info" ? "bg-sky-700" : "bg-emerald-700"}`}>
          <span className="min-w-0 [overflow-wrap:anywhere]">{t.text}</span>
          <button onClick={() => dismissToast(t.id)} aria-label="Dismiss message" className="-my-0.5 rounded px-2 py-0.5 hover:bg-white/20">✕</button>
        </div>
      ))}
    </div>
  );
}

function DegradedBanner() {
  const { health } = useApp();
  if (!health?.weather_degraded) return null;
  return (
    <div className="border-b border-amber-300 bg-amber-100 px-6 py-2 text-sm font-semibold max-lg:px-4 text-amber-900">
      DEGRADED MODE — Weather feed unavailable (no-weather fallback model)
    </div>
  );
}

/** A quiet way on to the next page of the demo. */
function NextLink({ path }: { path: string }) {
  const next = nextPage(path);
  if (!next) return null;
  return (
    <div className="mt-8 flex justify-end border-t border-slate-200 pt-3">
      <Link href={next.href} className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-white hover:text-slate-900">Next: {next.label} →</Link>
    </div>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const { resets, learning } = useApp();
  const path = usePathname();
  const [menu, setMenu] = useState(false);
  const [ask, setAsk] = useState(false);
  const [draft, setDraft] = useState(""); // a question handed over by the quick search
  const [guide, setGuide] = useState(false); // below 1024px only; the laptop dock keeps its own state
  const [search, setSearch] = useState(false);
  const [segment, setSegment] = useState<string | null>(null);
  const [saved, setSaved] = usePersisted("navRail", "0");
  const rail = saved === "1";
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setMenu(false), []);
  const toggleRail = useCallback(() => setSaved(rail ? "0" : "1"), [rail, setSaved]);

  // The keyboard goes back to the menu button when the slide-in menu closes.
  useEffect(() => { const button = menuButton.current; if (menu) return () => button?.focus({ preventScroll: true }); }, [menu]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "k") { e.preventDefault(); setMenu(false); setSearch((s) => !s); }
      else if (k === "b" && window.innerWidth >= 1024) { e.preventDefault(); toggleRail(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleRail]);

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <title>{`${(learning || !isLearningPage(path) ? pageLabel(path) : null) ?? "Page not found"} · Lone Star Grid — Demo Utility`}</title>
      <a href="#content" className="sr-only z-[70] rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to the page content</a>
      <Sidebar open={menu} onClose={closeMenu} rail={rail} onRail={toggleRail} onSearch={() => { setMenu(false); setSearch(true); }} />
      {/* While the slide-in menu is open the page behind it cannot be reached with the keyboard. */}
      <div inert={menu} className={`@container flex min-h-dvh flex-col lg:transition-[margin] lg:duration-200 ${rail ? "lg:ml-16" : "lg:ml-60"}`}>
        <TopBar menuButton={menuButton} menuOpen={menu} onMenu={() => setMenu(true)} onGuide={() => { setAsk(false); setGuide((g) => !g); }} onAsk={() => { setGuide(false); setAsk((a) => !a); }} />
        <DegradedBanner />
        <main id="content" tabIndex={-1} className="flex-1 px-6 py-5 outline-none max-lg:px-4 max-lg:py-4"><HowItWorksPanel /><Fragment key={resets}>{children}</Fragment><NextLink path={path} /></main>
        <Footer />
      </div>
      <GuideIfLearning small={guide} onSmallClose={() => setGuide(false)} />
      <AskWidget open={ask} setOpen={setAsk} draft={draft} />
      {search && (
        <QuickSearch onClose={() => setSearch(false)} onSegment={setSegment}
          onAsk={path.startsWith("/ask") ? undefined : (q) => { setDraft(q); setGuide(false); setAsk(true); }} />
      )}
      <SegmentDrawer segmentId={segment} onClose={() => setSegment(null)} />
      <UnderHood />
      <TouchTitles />
      <PasscodeDialog />
      <Toasts />
    </div>
  );
}
