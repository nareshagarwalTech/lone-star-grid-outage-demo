"use client";

import Link from "next/link";
import { useApp } from "./AppState";
import { CLICKS, NEWER_STEPS, type ClickScript } from "@/lib/clicks";
import { HOW_IT_WORKS, type HowItWorks } from "@/lib/howItWorks";
import { PAGE_NOTES } from "@/lib/learning";
import { usePersisted } from "@/lib/persist";

const TABS = { clicks: "Click by click", how: "How it works", notes: "Interview notes" };
type Tab = keyof typeof TABS;

/** Learning mode only: what to click and say, how the page works, and the interview notes.
 *  The open tab, and whether the panel is open at all, are remembered across pages and visits. */
export function LearningPanel({ path }: { path: string }) {
  const { learning } = useApp();
  const [saved, setSaved] = usePersisted("howItWorksOpen", "1");
  const [wanted, setTab] = usePersisted("learningTab", "clicks");
  const how = HOW_IT_WORKS[path], clicks = CLICKS[path], notes = PAGE_NOTES[path];
  if (!learning || !how) return null;
  const has: Record<Tab, boolean> = { clicks: !!clicks, how: true, notes: !!notes };
  const shown = (Object.keys(TABS) as Tab[]).filter((t) => has[t]);
  const tab = shown.find((t) => t === wanted) ?? shown[0];
  const open = saved !== "0";
  return (
    <section aria-label="Learning notes" className="mb-4 rounded-xl border border-violet-200 bg-violet-50/70 text-sm text-slate-700">
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1 px-3 py-2">
        {shown.map((t) => (
          <button key={t} onClick={() => { setTab(t); setSaved("1"); }} aria-pressed={open && t === tab}
            className={`rounded-lg px-3 py-1.5 text-[13px] font-semibold ${open && t === tab ? "bg-violet-700 text-white" : "text-violet-900 hover:bg-violet-100"}`}>{TABS[t]}</button>
        ))}
        <button onClick={() => setSaved(open ? "0" : "1")} aria-expanded={open} aria-controls="learning-notes" className="ml-auto rounded-lg px-2 py-1.5 text-xs font-medium text-violet-700 hover:bg-violet-100">{open ? "Hide ▴" : "Show ▾"}</button>
      </div>
      {open && (
        <div id="learning-notes" className="px-4 pb-3 pt-1 text-[13px] leading-relaxed">
          {tab === "clicks" ? <Clicks c={clicks} /> : tab === "how" ? <How h={how} path={path} /> : (
            <>
              <div className="font-semibold text-slate-900">{notes.title}</div>
              <ul className="mt-1 list-disc space-y-1 pl-5">{notes.points.map((p) => <li key={p}>{p}</li>)}</ul>
              {notes.say && <p className="mt-2 italic text-violet-900">Say it like this: &ldquo;{notes.say}&rdquo;</p>}
              <Link href="/interview-prep" className="mt-2 inline-block text-xs font-semibold text-violet-700 hover:underline">Open the full interview Q&amp;A →</Link>
            </>
          )}
        </div>
      )}
    </section>
  );
}

function Clicks({ c }: { c: ClickScript }) {
  const { plain } = useApp();
  return (
    <>
      <p><b className="text-slate-900">Start with:</b> <span className="text-violet-900">&ldquo;{c.open}&rdquo;</span></p>
      <ol className="mt-2.5 space-y-2.5">
        {c.clicks.map((s, i) => (
          <li key={s.click} className="flex gap-2">
            <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-violet-600 text-[11px] font-semibold text-white">{i + 1}</span>
            <span className="grid min-w-0 flex-1 gap-x-5 @3xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <span><b className="text-slate-900">{(!plain && s.tech) || s.click}</b><br />{s.see}</span>
              <span className="text-violet-900">&ldquo;{s.say}&rdquo;</span>
            </span>
          </li>
        ))}
      </ol>
      <dl className="mt-3 grid gap-x-5 gap-y-2 border-t border-violet-200 pt-2.5 @3xl:grid-cols-2">
        {c.asked.map((x) => (
          <div key={x.q}><dt className="font-semibold text-slate-900">If asked: {x.q}</dt><dd className="text-violet-900">&ldquo;{x.a}&rdquo;</dd></div>
        ))}
      </dl>
    </>
  );
}

function How({ h, path }: { h: HowItWorks; path: string }) {
  const { plain } = useApp();
  const steps = h.steps.map((s, i) => NEWER_STEPS[path]?.[i] ?? s);
  return (
    <>
      <p className="mb-2.5">{h.what}</p>
      <ol className="grid gap-x-5 gap-y-3 @xl:grid-cols-2 @wide:grid-cols-4">
        {steps.map((s, i) => (
          <li key={s.title} className="flex gap-2">
            <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-violet-600 text-[11px] font-semibold text-white">{i + 1}</span>
            <span className="min-w-0"><b className="text-slate-900">{s.title}</b><br />{plain ? s.plain : s.tech}</span>
          </li>
        ))}
      </ol>
      <div className="mt-3 grid gap-x-5 gap-y-1 border-t border-violet-200 pt-2.5 @xl:grid-cols-2">
        <p><b className="text-slate-900">Try it:</b> {h.tryIt}</p>
        <p><b className="text-slate-900">Good to know:</b> {h.goodToKnow}</p>
      </div>
    </>
  );
}
