"use client";

// What Learning mode adds to a step or a layer: how to say it aloud, and likely follow-up questions with answers.

import { LearnOnly } from "@/components/ui";

export type Practice = { say?: React.ReactNode; asked?: { q: string; a: React.ReactNode }[] };

export function Spoken({ step }: { step: Practice }) {
  if (!step.say && !step.asked?.length) return null;
  return (
    <LearnOnly>
      <section className="rounded-xl border border-violet/30 bg-violet-soft/70 p-4 text-sm leading-relaxed text-foreground">
        {step.say && <><h3 className="font-semibold text-violet">How to say it</h3><div className="mt-1">{step.say}</div></>}
        {!!step.asked?.length && (
          <div className={step.say ? "mt-4" : ""}>
            <h3 className="font-semibold text-violet">If they ask</h3>
            {step.asked.map((x) => (
              <details key={x.q} className="border-t border-violet/30 py-2 first-of-type:mt-1">
                <summary className="cursor-pointer font-medium text-foreground">{x.q}</summary>
                <div className="mt-1 pl-4">{x.a}</div>
              </details>))}
          </div>)}
      </section>
    </LearnOnly>
  );
}
