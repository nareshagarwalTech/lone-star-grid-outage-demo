"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { api, modeLabel } from "@/lib/api";
import { useApp } from "./AppState";
import { Hint, Spinner, TouchTitles } from "./ui";
import { BANNER } from "@/lib/banner";
import { isLearningPage, pageLabel } from "@/lib/nav";
import { storyAt } from "@/lib/story";
import { agentRun } from "@/lib/agentRun";
import { forget, useDismiss, usePersisted } from "@/lib/persist";
import { LearningPanel } from "./LearningPanel";
import { clearAsk } from "./AskChat";
import { AskWidget } from "./AskWidget";
import { PasscodeDialog } from "./PasscodeDialog";
import { QuickSearch } from "./QuickSearch";
import { SegmentDrawer } from "./SegmentDrawer";
import { Sidebar } from "./Sidebar";
import { UnderHood } from "./UnderHood";


const GUIDE = [
  { href: "/", cue: "A normal day. Click the first row of the table: the model gives a percentage, then its reasons." },
  { href: "/data-hub", cue: "Raw records are cleaned in three layers. Bad rows are set aside with a reason, never thrown away." },
  { href: "/model-lab", cue: "Proof on days the model has not seen. Move the threshold slider: more outages caught, more wasted trips." },
  { href: "/storm", cue: "Trigger Storm Alpha. The same model reads a new forecast, and 12 crews get the 96 lines that matter most." },
  { href: "/patrol", cue: "Report that the crew found no problem. The facts change, and the risk is scored again straight away." },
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
        className={`inline-flex items-center gap-1.5 rounded-lg font-medium ring-1 ring-border hover:bg-muted disabled:opacity-50 ${compact ? "px-2 py-0.5 text-xs" : "px-3 py-1.5 text-sm"}`}>
        {resetting && <Spinner className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} />}
        {resetting ? "Resetting…" : "Reset Demo"}
      </button>
      </Hint>
      {open && (
        <div role="group" aria-label="Confirm reset" className={`absolute right-0 z-50 w-72 whitespace-normal rounded-xl border border-border bg-card p-3 text-sm shadow-lg ${compact ? "bottom-8" : "top-10"}`}>
          <div className="font-semibold text-foreground">Reset the demo?</div>
          <p className="mt-1 text-xs text-muted-foreground">Restores the normal-day baseline in about a second: baseline model and scores, failure toggles off, patrol findings and approvals cleared. Nothing is retrained.</p>
          <div className="mt-3 flex justify-end gap-2">
            <button className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted" onClick={() => setOpen(false)}>Cancel</button>
            <button className="sui-btn sui-btn-destructive sui-btn-sm text-xs" onClick={go}>Reset now</button>
          </div>
        </div>
      )}
    </div>
  );
}

function ModeBadge() {
  const { health } = useApp();
  if (!health) return <span className="h-6 w-24 animate-pulse rounded-full bg-secondary-hover" />;
  if (health.weather_degraded)
    return (
      <Hint focusable text="The weather feed is switched off, so scores come from the backup model that uses no weather. Restore the feed on Drift & Resilience.">
        <span className="rounded-full bg-warning-soft px-2.5 py-1 text-xs font-semibold text-warning ring-1 ring-warning/30">DEGRADED</span>
      </Hint>
    );
  const storm = health.mode.startsWith("storm:");
  return (
    <Hint focusable text={storm
      ? "Every page is showing scores for this storm's forecast. Use Back to Normal Day on Storm Operations to leave."
      : "Every page is showing scores for the everyday forecast. Trigger a storm on Storm Operations to change it."}>
      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${storm ? "bg-destructive-soft text-destructive ring-destructive/30" : "bg-success-soft text-success ring-success/30"}`}>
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
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-border bg-card px-6 max-lg:h-auto max-lg:flex-wrap max-lg:gap-x-2 max-lg:gap-y-1 max-lg:px-4 max-lg:py-1.5 short:flex-nowrap">
      {working && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden" aria-hidden>
          <div className="lsg-indeterminate absolute inset-y-0 w-1/3 bg-info" />
        </div>
      )}
      <button ref={menuButton} onClick={onMenu} aria-label="Open menu" aria-expanded={menuOpen} aria-controls="main-menu"
        className="-ml-2 grid h-9 w-10 shrink-0 place-items-center rounded-lg text-xl text-foreground hover:bg-muted lg:hidden">☰</button>
      <span className="mr-auto min-w-0 flex-1 basis-0 truncate text-sm font-semibold text-foreground max-md:hidden lg:hidden short:hidden">Lone Star Grid — Demo Utility</span>
      <div className="flex items-center gap-3 max-lg:order-last max-lg:w-full max-lg:flex-wrap max-lg:gap-x-3 max-lg:gap-y-1 short:order-none short:w-auto short:min-w-0 short:flex-1">
        <span className="rounded-full bg-warning-soft px-3 py-1 text-xs font-medium text-warning ring-1 ring-warning/30 max-lg:rounded-md max-lg:px-2 max-lg:py-0.5 max-lg:text-[11px] max-lg:leading-snug">{BANNER}</span>
        {healthError && <span className="flex items-center gap-1.5 text-xs text-warning"><Spinner className="h-3 w-3" /> Connecting to the demo server. Data will load in a moment…</span>}
        {!health && !healthError && <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Spinner className="h-3 w-3" /> Connecting…</span>}
      </div>
      <div className="flex shrink-0 items-center gap-3 whitespace-nowrap max-lg:gap-2 max-md:ml-auto max-sm:gap-1.5">
        {learning && <span className="rounded-full bg-violet-soft px-2.5 py-1 text-xs font-semibold text-violet ring-1 ring-violet/30" title="Interview notes are visible. Switch to Demo in Settings (⚙, bottom-left) or press Ctrl/⌘+Shift+L before sharing your screen.">Learning<span className="max-sm:hidden"> mode</span></span>}
        <div className={`flex ${learning ? "max-[359px]:hidden" : ""}`}><ModeBadge /></div>
        <div className="max-sm:hidden short:hidden"><ResetButton /></div>
        {learning && path !== "/traces" && <button onClick={onGuide} className={`${BAR_BUTTON} text-foreground ring-1 ring-border hover:bg-muted`}>Guide</button>}
        {!path.startsWith("/ask") && <button onClick={onAsk} className={`${BAR_BUTTON} bg-foreground text-background hover:bg-foreground/90`}>✦ Ask</button>}
      </div>
    </header>
  );
}

function Footer() {
  const { health } = useApp();
  return (
    <footer className="flex items-center justify-between gap-4 border-t border-border bg-card px-6 py-2 text-xs text-muted-foreground max-lg:items-end max-lg:px-4 lg:pr-32">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 tabular-nums">
        <Hint focusable text="The number that generates the synthetic data. The same seed always gives the same data."><span>SEED <b className="text-foreground">{health?.active_seed ?? "—"}</b></span></Hint>
        <Hint focusable text="Id of the trained model that produced the scores you see. It changes after a retrain."><span>Model <b className="text-foreground">{health?.active_model_version ?? "—"}</b></span></Hint>
        <Hint focusable text="Which forecast the scores are for: a normal day or one of the storms."><span>Scoring mode <b className="text-foreground">{health ? modeLabel(health.mode) : "—"}{health?.weather_degraded ? " (no-weather fallback)" : ""}</b></span></Hint>
        <span className="text-muted-foreground">{BANNER}</span>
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

/** The five-page version of the demo. A small button on a laptop until it is opened, so it never covers a table by itself.
 *  Below 1024px it is opened from the top bar (`small`). */
function DemoGuideDock({ small, onSmallClose }: { small: boolean; onSmallClose: () => void }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const router = useRouter();
  const idx = GUIDE.findIndex((g) => g.href === path); // -1 on the pages the short demo leaves out
  const go = (i: number) => router.push(GUIDE[i].href);
  const close = () => { setOpen(false); onSmallClose(); };
  return (
    <>
    {!open && (
      <button onClick={() => setOpen(true)} className="fixed bottom-20 right-5 z-40 rounded-full bg-foreground px-3 py-1.5 text-xs font-medium text-background shadow-lg max-lg:hidden">
        5-minute demo
      </button>
    )}
    <section aria-label="Demo guide" className={`fixed bottom-20 right-5 z-40 w-80 rounded-xl border border-border bg-card shadow-lg max-lg:bottom-[max(0.75rem,env(safe-area-inset-bottom))] max-lg:right-3 max-sm:left-3 max-sm:w-auto ${small ? "" : "max-lg:hidden"} ${open ? "" : "lg:hidden"}`}>
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <h2 className="text-xs font-semibold text-foreground">5-minute demo{idx >= 0 && ` · Page ${idx + 1} of ${GUIDE.length}`}</h2>
        <button className="-my-1 px-2 py-1 text-xs text-muted-foreground hover:text-foreground" onClick={close}>Close</button>
      </div>
      <div className="px-3 py-2">
        <p className="text-xs leading-relaxed text-muted-foreground">{idx >= 0 ? GUIDE[idx].cue : "The short demo uses five pages. This page is not one of them."}</p>
        <div className="mt-2 flex justify-between">
          {idx < 0 ? <button onClick={() => go(0)} className="rounded bg-foreground px-2 py-1 text-xs text-background max-lg:px-4 max-lg:py-2">Start at the Live Grid Map</button> : (
            <>
              <button disabled={idx === 0} onClick={() => go(idx - 1)} className="rounded px-2 py-1 text-xs ring-1 ring-border disabled:opacity-40 max-lg:px-4 max-lg:py-2">Back</button>
              <button disabled={idx === GUIDE.length - 1} onClick={() => go(idx + 1)} className="rounded bg-foreground px-2 py-1 text-xs text-background disabled:opacity-40 max-lg:px-4 max-lg:py-2">Next</button>
            </>
          )}
        </div>
      </div>
    </section>
    </>
  );
}

function Toasts() {
  const { toasts, dismissToast, busy } = useApp();
  return (
    <div role="status" aria-live="polite" className="fixed left-1/2 top-16 z-50 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col items-center gap-2 max-lg:top-24 short:top-14">
      {busy && (
        <div className="flex items-center gap-2 rounded-lg bg-foreground px-4 py-2 text-sm text-background shadow-lg">
          <Spinner className="h-3.5 w-3.5" /> {busy}
        </div>
      )}
      {toasts.map((t) => (
        <div key={t.id} role={t.kind === "error" ? "alert" : undefined} className={`flex items-start gap-3 rounded-lg py-2 pl-4 pr-2 text-sm text-background shadow-lg ${t.kind === "error" ? "bg-destructive" : t.kind === "info" ? "bg-info" : "bg-success"}`}>
          <span className="min-w-0 [overflow-wrap:anywhere]">{t.text}</span>
          <button onClick={() => dismissToast(t.id)} aria-label="Dismiss message" className="-my-0.5 rounded px-2 py-0.5 hover:bg-background/20">✕</button>
        </div>
      ))}
    </div>
  );
}

function DegradedBanner() {
  const { health } = useApp();
  if (!health?.weather_degraded) return null;
  return (
    <div className="border-b border-warning/30 bg-warning-soft px-6 py-2 text-sm font-semibold max-lg:px-4 text-warning">
      DEGRADED MODE — Weather feed unavailable (no-weather fallback model)
    </div>
  );
}

/** Where this page stands in the demo and the question it answers, in both modes. */
function StoryStrip({ path }: { path: string }) {
  const at = storyAt(path);
  if (!at) return null;
  const link = "rounded-lg px-2 py-1 font-medium text-muted-foreground hover:bg-card hover:text-foreground pointer-coarse:py-2.5";
  return (
    <nav aria-label="Demo steps" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border pb-2 text-sm">
      <span className="shrink-0 rounded-full bg-foreground px-2.5 py-0.5 text-xs font-semibold text-background">Step {at.step} of {at.total}</span>
      <span className="min-w-0 flex-1 basis-64 font-medium text-foreground">{at.here.question}</span>
      <span className="-mx-2 flex shrink-0 text-xs">
        {at.prev ? <Link href={at.prev.href} title={at.prev.label} className={link}>← Back</Link> : <Link href="/walkthrough" className={link}>Watch the short tour</Link>}
        {at.next && <Link href={at.next.href} title={at.next.label} className={link}>Next →</Link>}
      </span>
    </nav>
  );
}

/** The way on at the end of a page: the next question, or the detailed layers after the last one. */
function NextLink({ path }: { path: string }) {
  const at = storyAt(path);
  if (!at) return null;
  const next = at.next ?? { href: "/inside", label: "Inside the System", question: "What is really inside each part?" };
  return (
    <div className="mt-8 flex justify-end border-t border-border pt-3">
      <Link href={next.href} className="rounded-lg px-3 py-2 text-right text-sm text-muted-foreground hover:bg-card hover:text-foreground">
        <span className="block text-muted-foreground">{next.question}</span>
        <span className="font-medium">Next: {next.label} →</span>
      </Link>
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
    <div className="min-h-dvh bg-background text-foreground">
      <title>{`${(learning || !isLearningPage(path) ? pageLabel(path) : null) ?? "Page not found"} · Lone Star Grid — Demo Utility`}</title>
      <a href="#content" className="sr-only z-[70] rounded-lg bg-foreground px-4 py-2 text-sm font-semibold text-background focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to the page content</a>
      <Sidebar open={menu} onClose={closeMenu} rail={rail} onRail={toggleRail} onSearch={() => { setMenu(false); setSearch(true); }} />
      {/* While the slide-in menu is open the page behind it cannot be reached with the keyboard. */}
      <div inert={menu} className={`@container flex min-h-dvh flex-col lg:transition-[margin] lg:duration-200 ${rail ? "lg:ml-16" : "lg:ml-60"}`}>
        <TopBar menuButton={menuButton} menuOpen={menu} onMenu={() => setMenu(true)} onGuide={() => { setAsk(false); setGuide((g) => !g); }} onAsk={() => { setGuide(false); setAsk((a) => !a); }} />
        <DegradedBanner />
        <main id="content" tabIndex={-1} className="flex-1 px-6 py-5 outline-none max-lg:px-4 max-lg:py-4"><StoryStrip path={path} />{path !== "/inside" && <LearningPanel path={path} />}<Fragment key={resets}>{children}</Fragment><NextLink path={path} /></main>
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
