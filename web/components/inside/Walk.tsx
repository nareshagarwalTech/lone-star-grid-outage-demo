"use client";

// One layer of Inside the System told as a path: a list of steps, one step on screen, and the step in the address
// (?layer=…&step=…). Steps bring all the text. "say" and "asked" are shown in Learning mode only.

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { Card, LearnOnly } from "@/components/ui";

export type WalkStep = {
  id: string;
  /** Two or three words for the list. */
  label: string;
  /** The question this step answers. */
  title: string;
  /** The answer in a sentence or two, before any numbers. */
  lead: React.ReactNode;
  body: React.ReactNode;
  /** How to explain the step aloud. */
  say?: React.ReactNode;
  /** Likely follow-up questions, each answered. */
  asked?: { q: string; a: React.ReactNode }[];
};

const link = "rounded-lg px-4 py-2 text-sm font-medium ring-1";

function Spoken({ step }: { step: WalkStep }) {
  if (!step.say && !step.asked?.length) return null;
  return (
    <LearnOnly>
      <section className="rounded-xl border border-violet-200 bg-violet-50/70 p-4 text-sm leading-relaxed text-slate-800">
        {step.say && <><h3 className="font-semibold text-violet-800">How to say it</h3><div className="mt-1">{step.say}</div></>}
        {!!step.asked?.length && (
          <div className={step.say ? "mt-4" : ""}>
            <h3 className="font-semibold text-violet-800">If they ask</h3>
            {step.asked.map((x) => (
              <details key={x.q} className="border-t border-violet-200 py-2 first-of-type:mt-1">
                <summary className="cursor-pointer font-medium text-slate-900">{x.q}</summary>
                <div className="mt-1 pl-4">{x.a}</div>
              </details>))}
          </div>)}
      </section>
    </LearnOnly>
  );
}

export function Walk({ layer, steps }: { layer: string; steps: WalkStep[] }) {
  const router = useRouter();
  const asked = useSearchParams().get("step");
  const at = Math.max(0, steps.findIndex((s) => s.id === asked));
  const step = steps[at];
  const href = (s: WalkStep) => `/inside?layer=${layer}&step=${s.id}`;
  const top = useRef<HTMLDivElement>(null);
  const shown = useRef(step.id);
  useEffect(() => { // a new step starts at its title, for the eye and for a screen reader
    if (shown.current === step.id) return;
    shown.current = step.id;
    top.current?.scrollIntoView({ block: "start" });
    top.current?.focus({ preventScroll: true });
  }, [step.id]);
  const before = steps[at - 1], after = steps[at + 1];
  return (
    <div className="grid grid-cols-1 gap-4 @wide:grid-cols-[13rem_minmax(0,1fr)]">
      <label className="block text-sm text-slate-700 @wide:hidden">Step {at + 1} of {steps.length}
        <select value={step.id} onChange={(e) => router.push(`/inside?layer=${layer}&step=${e.target.value}`, { scroll: false })} className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900">
          {steps.map((s, i) => <option key={s.id} value={s.id}>{i + 1}. {s.label}</option>)}
        </select>
      </label>
      <nav aria-label="Steps" className="hidden self-start @wide:block">
        <ol className="space-y-1">
          {steps.map((s, i) => (
            <li key={s.id}>
              <Link href={href(s)} scroll={false} aria-current={i === at ? "step" : undefined}
                className={`grid grid-cols-[1.5rem_1fr] rounded-lg px-2 py-1.5 text-sm ${i === at ? "bg-slate-200 font-semibold text-slate-900" : "text-slate-700 hover:bg-slate-100"}`}>
                <span className="tabular-nums">{i + 1}.</span><span>{s.label}</span>
              </Link>
            </li>))}
        </ol>
      </nav>
      <div ref={top} tabIndex={-1} aria-label={`Step ${at + 1} of ${steps.length}: ${step.title}`} className="min-w-0 scroll-mt-20 space-y-4 outline-none">
        <Card title={step.title}>
          <div className="mb-5 max-w-[70ch] text-base leading-relaxed text-slate-800">{step.lead}</div>
          <div key={step.id}>{step.body}</div>
        </Card>
        <Spoken step={step} />
        <div className="flex justify-between gap-3">
          {before ? <Link href={href(before)} scroll={false} className={`${link} bg-white text-slate-800 ring-slate-300 hover:bg-slate-50`}>Back<span className="hidden @mid:inline">: {before.label}</span></Link> : <span />}
          {after && <Link href={href(after)} scroll={false} className={`${link} bg-slate-900 text-white ring-slate-900 hover:bg-slate-800`}>Next: {after.label}</Link>}
        </div>
      </div>
    </div>
  );
}
