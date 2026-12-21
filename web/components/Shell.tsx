"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { api, modeLabel } from "@/lib/api";
import { useApp } from "./AppState";
import { PAGE_NOTES } from "@/lib/learning";
import { HOW_IT_WORKS } from "@/lib/howItWorks";
import { Hint, Spinner } from "./ui";
import { AskWidget } from "./AskWidget";

export const BANNER = "Synthetic demo data — fictional utility. Not an EY or Eversource system.";

const NAV = [
  { href: "/", label: "Live Grid Map" },
  { href: "/data-hub", label: "Reliability Data Hub" },
  { href: "/model-lab", label: "Model Lab & ROI" },
  { href: "/storm", label: "Storm Operations" },
  { href: "/patrol", label: "Patrol Feedback" },
];
const OPS = [
  { href: "/agents", label: "LangGraph Agents", icon: "✦" },
  { href: "/rag-quality", label: "RAG Quality", icon: "◈" },
  { href: "/drift", label: "Drift & Resilience", icon: "≈" },
  { href: "/failures", label: "Failure Scenarios", icon: "⚠" },
  { href: "/audit", label: "Audit & Traces", icon: "☰" },
];
const EXPLAIN = [
  { href: "/walkthrough", label: "End-to-End Walkthrough", icon: "▶" },
  { href: "/architecture", label: "Architecture & Flow", icon: "◇" },
  { href: "/data-feeds", label: "Data Feeds", icon: "≋" },
  { href: "/training", label: "How We Train", icon: "◎" },
  { href: "/playground", label: "Model Playground", icon: "◉" },
  { href: "/what-if", label: "What-If Simulator", icon: "⚡" },
  { href: "/agent-evals", label: "How Agents Work", icon: "✦" },
  { href: "/ask", label: "Ask Lone Star Grid", icon: "?" },
];

const GUIDE = [
  { href: "/", cue: "Normal day: 1,200 segments scored by the trained LightGBM. Click the top segment → calibrated probability + SHAP." },
  { href: "/data-hub", cue: "Bronze → Silver quarantine (every seeded defect caught, nothing silently dropped) → Gold PIT features." },
  { href: "/model-lab", cue: "Champion LightGBM vs LogReg challenger, LOSO backtest, calibration, and the threshold ROI slider." },
  { href: "/storm", cue: "Trigger Storm Alpha (forecast-only, leakage-tested). ~400 flagged; 12 crews × 8 = 96 ranked by prob × customers × criticality. Flip Critical-load priority OFF/ON to show hospitals jump the queue (Storm Charlie: 11% hospital line ranks #36)." },
  { href: "/patrol", cue: "Quick Finding on the #1 segment → live LightGBM rescore + SHAP diff, appended to gold_patrol_labels." },
];

function SettingsMenu() {
  const { learning, setLearning, plain, setPlain } = useApp();
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-label="Settings" title="Settings"
        className="grid h-6 w-6 place-items-center rounded-md text-sm text-slate-500 hover:bg-slate-800 hover:text-slate-200">⚙</button>
      {open && (
        <div className="absolute bottom-8 left-0 z-50 w-60 rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs text-slate-300 shadow-xl">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Settings</div>
          <div className="mb-1 text-slate-400">Presentation</div>
          <div className="flex rounded-lg bg-slate-800 p-0.5 font-semibold">
            {([[false, "Demo"], [true, "Learning"]] as [boolean, string][]).map(([v, l]) => (
              <button key={l} onClick={() => { setLearning(v); setOpen(false); }}
                className={`flex-1 rounded-md px-2 py-1 ${learning === v ? "bg-slate-950 text-white shadow-sm" : "text-slate-400 hover:text-slate-200"}`}>{l}</button>
            ))}
          </div>
          <p className="mt-1 leading-snug text-slate-500">Shortcut: Ctrl/⌘ + Shift + L</p>
          <div className="mb-1 mt-3 text-slate-400">Explanations</div>
          <div className="flex rounded-lg bg-slate-800 p-0.5 font-semibold">
            {([[true, "Plain English"], [false, "Technical"]] as [boolean, string][]).map(([v, l]) => (
              <button key={l} onClick={() => setPlain(v)}
                className={`flex-1 rounded-md px-2 py-1 ${plain === v ? "bg-slate-950 text-white shadow-sm" : "text-slate-400 hover:text-slate-200"}`}>{l}</button>
            ))}
          </div>
          <p className="mt-1 leading-snug text-slate-500">Plain English for any audience; Technical shows model, rule and pipeline details.</p>
        </div>
      )}
    </div>
  );
}

function Sidebar() {
  const path = usePathname();
  const { health, learning } = useApp();
  return (
    <aside className="fixed inset-y-0 left-0 z-30 flex w-60 flex-col bg-slate-950 text-slate-300">
      <div className="border-b border-slate-800 px-5 py-4">
        <div className="flex items-center gap-2">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-amber-400 text-lg font-black text-slate-950">★</div>
          <div>
            <div className="text-sm font-semibold leading-tight text-white">Lone Star Grid</div>
            <div className="text-[11px] leading-tight text-slate-400">— Demo Utility</div>
          </div>
        </div>
        <div className="mt-2 text-[10px] uppercase tracking-wider text-slate-500">Grid Operations Control Center</div>
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4">
        {NAV.map((n, i) => {
          const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
          return (
            <Hint key={n.href} text={HOW_IT_WORKS[n.href].what} side="right" className="block">
            <Link href={n.href}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${active ? "bg-slate-800 text-white" : "hover:bg-slate-900 hover:text-white"}`}>
              <span className={`grid h-5 w-5 place-items-center rounded text-[11px] font-semibold tabular-nums ${active ? "bg-sky-500 text-white" : "bg-slate-800 text-slate-400"}`}>{i + 1}</span>
              <span className="flex-1">{n.label}</span>
            </Link>
            </Hint>
          );
        })}
        <div className="px-3 pb-1 pt-4 text-[10px] font-semibold uppercase tracking-wider text-slate-500">AI Agents &amp; Ops</div>
        {OPS.map((n) => {
          const active = path.startsWith(n.href);
          return (
            <Hint key={n.href} text={HOW_IT_WORKS[n.href].what} side="right" className="block">
            <Link href={n.href}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${active ? "bg-slate-800 text-white" : "hover:bg-slate-900 hover:text-white"}`}>
              <span className={`grid h-5 w-5 place-items-center rounded text-[11px] ${active ? "bg-emerald-400 text-slate-950" : "bg-slate-800 text-slate-400"}`}>{n.icon}</span>
              <span className="flex-1">{n.label}</span>
              {n.href === "/agents" && (health?.pending_approvals ?? 0) > 0 && (
                <span className="rounded-full bg-amber-400 px-1.5 text-[11px] font-bold text-slate-950">{health?.pending_approvals}</span>
              )}
            </Link>
            </Hint>
          );
        })}
        <div className="px-3 pb-1 pt-4 text-[10px] font-semibold uppercase tracking-wider text-slate-500">How it works</div>
        {EXPLAIN.map((n) => {
          const active = path.startsWith(n.href);
          return (
            <Hint key={n.href} text={HOW_IT_WORKS[n.href].what} side="right" className="block">
            <Link href={n.href}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${active ? "bg-slate-800 text-white" : "hover:bg-slate-900 hover:text-white"}`}>
              <span className={`grid h-5 w-5 place-items-center rounded text-[11px] ${active ? "bg-amber-400 text-slate-950" : "bg-slate-800 text-slate-400"}`}>{n.icon}</span>
              <span className="flex-1">{n.label}</span>
            </Link>
            </Hint>
          );
        })}
        {learning && (
          <>
            <div className="px-3 pb-1 pt-4 text-[10px] font-semibold uppercase tracking-wider text-violet-400">Learning</div>
            <Hint text={HOW_IT_WORKS["/traces"].what} side="right" className="block">
            <Link href="/traces"
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${path.startsWith("/traces") ? "bg-slate-800 text-white" : "hover:bg-slate-900 hover:text-white"}`}>
              <span className={`grid h-5 w-5 place-items-center rounded text-[11px] ${path.startsWith("/traces") ? "bg-violet-400 text-slate-950" : "bg-slate-800 text-violet-300"}`}>⇣</span>
              <span className="flex-1">Step-by-Step Traces</span>
            </Link>
            </Hint>
            <Link href="/interview-prep"
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${path.startsWith("/interview-prep") ? "bg-slate-800 text-white" : "hover:bg-slate-900 hover:text-white"}`}>
              <span className={`grid h-5 w-5 place-items-center rounded text-[11px] ${path.startsWith("/interview-prep") ? "bg-violet-400 text-slate-950" : "bg-slate-800 text-violet-300"}`}>?</span>
              <span className="flex-1">Interview Q&amp;A</span>
            </Link>
            <Link href="/model-deep-dive"
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${path.startsWith("/model-deep-dive") ? "bg-slate-800 text-white" : "hover:bg-slate-900 hover:text-white"}`}>
              <span className={`grid h-5 w-5 place-items-center rounded text-[11px] ${path.startsWith("/model-deep-dive") ? "bg-violet-400 text-slate-950" : "bg-slate-800 text-violet-300"}`}>∑</span>
              <span className="flex-1">Model Deep-Dive</span>
            </Link>
          </>
        )}
      </nav>
      <div className="flex items-start gap-2 border-t border-slate-800 px-5 py-3 text-[11px] leading-relaxed text-slate-500">
        <span className="flex-1">Fictional utility · synthetic data only. LightGBM + Isotonic + TreeSHAP; LangGraph for SOP reasoning.</span>
        <SettingsMenu />
      </div>
    </aside>
  );
}

function ResetButton({ compact = false }: { compact?: boolean }) {
  const { bump, toast, setBusy, busy } = useApp();
  const [open, setOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const go = async () => {
    setOpen(false);
    setResetting(true);
    setBusy("Resetting demo to the normal-day baseline…");
    try {
      await api.seedReset();
      toast("Demo reset: normal day, baseline model, failure toggles off");
      bump();
    } catch (e) {
      toast(`Reset failed: ${e instanceof Error ? e.message : e}`, "error");
    } finally {
      setBusy(null);
      setResetting(false);
    }
  };
  return (
    <div className="relative">
      <Hint text="Back to the normal-day baseline in about a second: baseline model and scores, failure drills off, patrol findings and approvals cleared. It asks first.">
      <button onClick={() => setOpen((o) => !o)} disabled={!!busy}
        className={`inline-flex items-center gap-1.5 rounded-lg font-medium ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-50 ${compact ? "px-2 py-0.5 text-xs" : "px-3 py-1.5 text-sm"}`}>
        {resetting && <Spinner className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} />}
        {resetting ? "Resetting…" : "Reset Demo"}
      </button>
      </Hint>
      {open && (
        <div className={`absolute right-0 z-50 w-72 rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-lg ${compact ? "bottom-8" : "top-10"}`}>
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

function TopBar() {
  const { healthError, learning, busy, health } = useApp();
  const working = !!busy || !!healthError || !health;
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-6">
      {working && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden" aria-hidden>
          <div className="lsg-indeterminate absolute inset-y-0 w-1/3 bg-sky-500" />
        </div>
      )}
      <div className="flex items-center gap-3">
        <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-900 ring-1 ring-amber-300">{BANNER}</span>
        {healthError && <span className="flex items-center gap-1.5 text-xs text-amber-700"><Spinner className="h-3 w-3" /> Connecting to the demo server. Data will load in a moment…</span>}
        {!health && !healthError && <span className="flex items-center gap-1.5 text-xs text-slate-500"><Spinner className="h-3 w-3" /> Connecting…</span>}
      </div>
      <div className="flex items-center gap-3">
        {learning && <span className="rounded-full bg-violet-100 px-2.5 py-1 text-xs font-semibold text-violet-800 ring-1 ring-violet-300" title="Interview notes are visible. Switch to Demo in Settings (⚙, bottom-left) or press Ctrl/⌘+Shift+L before sharing your screen.">Learning mode</span>}
        <ModeBadge />
        <ResetButton />
      </div>
    </header>
  );
}

function Footer() {
  const { health } = useApp();
  return (
    <footer className="flex items-center justify-between gap-4 border-t border-slate-200 bg-white px-6 py-2 text-xs text-slate-500">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 tabular-nums">
        <Hint focusable text="The number that generates the synthetic data. The same seed always gives the same data."><span>SEED <b className="text-slate-800">{health?.active_seed ?? "—"}</b></span></Hint>
        <Hint focusable text="Id of the trained model that produced the scores you see. It changes after a retrain."><span>Model <b className="text-slate-800">{health?.active_model_version ?? "—"}</b></span></Hint>
        <Hint focusable text="Which forecast the scores are for: a normal day or one of the storms."><span>Scoring mode <b className="text-slate-800">{health ? modeLabel(health.mode) : "—"}{health?.weather_degraded ? " (no-weather fallback)" : ""}</b></span></Hint>
        <span className="text-slate-400">{BANNER}</span>
      </div>
      <ResetButton compact />
    </footer>
  );
}

function GuideIfLearning() {
  const { learning } = useApp();
  const path = usePathname();
  return learning && path !== "/traces" ? <DemoGuideDock /> : null; // it would cover the values on a trace
}

function DemoGuideDock() {
  const [open, setOpen] = useState(true);
  const [hidden, setHidden] = useState(false);
  const path = usePathname();
  const router = useRouter();
  const idx = Math.max(0, GUIDE.findIndex((g) => g.href === path));
  const go = (i: number) => router.push(GUIDE[i].href);
  if (hidden)
    return (
      <button onClick={() => setHidden(false)} className="fixed bottom-20 right-5 z-40 rounded-full bg-slate-900 px-3 py-1.5 text-xs font-medium text-white shadow-lg">
        5-Min Demo Guide
      </button>
    );
  return (
    <div className="fixed bottom-20 right-5 z-40 w-80 rounded-xl border border-slate-200 bg-white shadow-xl">
      <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
        <button className="text-xs font-semibold text-slate-800" onClick={() => setOpen((o) => !o)}>
          5-Min Demo Guide · Step {idx + 1}/5 {open ? "▾" : "▸"}
        </button>
        <button className="text-xs text-slate-400 hover:text-slate-700" onClick={() => setHidden(true)}>Hide</button>
      </div>
      {open && (
        <div className="px-3 py-2">
          <p className="text-xs leading-relaxed text-slate-600">{GUIDE[idx].cue}</p>
          <div className="mt-2 flex justify-between">
            <button disabled={idx === 0} onClick={() => go(idx - 1)} className="rounded px-2 py-1 text-xs ring-1 ring-slate-300 disabled:opacity-40">Back</button>
            <button disabled={idx === GUIDE.length - 1} onClick={() => go(idx + 1)} className="rounded bg-slate-900 px-2 py-1 text-xs text-white disabled:opacity-40">Next</button>
          </div>
        </div>
      )}
    </div>
  );
}

const PANEL_KEY = "howItWorksOpen";
const PANEL_EVENT = "lsg-how-panel";
const panelOpen = () => { try { return localStorage.getItem(PANEL_KEY) !== "0"; } catch { return true; } };
const subscribePanel = (cb: () => void) => {
  window.addEventListener(PANEL_EVENT, cb);
  return () => window.removeEventListener(PANEL_EVENT, cb);
};

/** Learning mode only: what the page does, step by step, with the interview notes folded inside.
 *  Open or closed is remembered across pages and visits. */
function HowItWorksPanel() {
  const { learning, plain } = useApp();
  const path = usePathname();
  const open = useSyncExternalStore(subscribePanel, panelOpen, () => true);
  const [notes, setNotes] = useState(false);
  const h = HOW_IT_WORKS[path];
  const n = PAGE_NOTES[path];
  if (!learning || !h) return null;
  const toggle = () => {
    try { localStorage.setItem(PANEL_KEY, open ? "0" : "1"); } catch { /* private window: the choice is not kept */ }
    window.dispatchEvent(new Event(PANEL_EVENT));
  };
  return (
    <section className="mb-4 rounded-xl border border-violet-200 bg-violet-50/70 text-sm text-slate-700">
      <button onClick={toggle} aria-expanded={open} aria-controls="how-it-works" className="flex w-full items-baseline justify-between gap-4 px-4 py-2.5 text-left">
        <span className="min-w-0">
          <span className="font-semibold text-violet-900">How this page works</span>
          <span className="ml-2 text-[13px] text-slate-600">{h.what}</span>
        </span>
        <span className="shrink-0 text-xs font-medium text-violet-700">{open ? "Hide ▴" : "Show ▾"}</span>
      </button>
      {open && (
        <div id="how-it-works" className="px-4 pb-3">
          <ol className="grid gap-x-5 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
            {h.steps.map((s, i) => (
              <li key={s.title} className="flex gap-2 text-[13px] leading-relaxed">
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-violet-600 text-[11px] font-semibold text-white">{i + 1}</span>
                <span className="min-w-0"><b className="text-slate-900">{s.title}</b><br />{plain ? s.plain : s.tech}</span>
              </li>
            ))}
          </ol>
          <div className="mt-3 grid gap-x-5 gap-y-1 border-t border-violet-200 pt-2.5 text-[13px] leading-relaxed sm:grid-cols-2">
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
  const { toasts, busy } = useApp();
  return (
    <div className="fixed left-1/2 top-16 z-50 flex -translate-x-1/2 flex-col items-center gap-2">
      {busy && (
        <div className="flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm text-white shadow-lg">
          <Spinner className="h-3.5 w-3.5" /> {busy}
        </div>
      )}
      {toasts.map((t) => (
        <div key={t.id} className={`rounded-lg px-4 py-2 text-sm shadow-lg ${t.kind === "error" ? "bg-rose-600 text-white" : t.kind === "info" ? "bg-sky-600 text-white" : "bg-emerald-600 text-white"}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

function DegradedBanner() {
  const { health } = useApp();
  if (!health?.weather_degraded) return null;
  return (
    <div className="border-b border-amber-300 bg-amber-100 px-6 py-2 text-sm font-semibold text-amber-900">
      DEGRADED MODE — Weather feed unavailable (no-weather fallback model)
    </div>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Sidebar />
      <div className="ml-60 flex min-h-screen flex-col">
        <TopBar />
        <DegradedBanner />
        <main className="flex-1 px-6 py-5"><HowItWorksPanel />{children}</main>
        <Footer />
      </div>
      <GuideIfLearning />
      <AskWidget />
      <Toasts />
    </div>
  );
}
