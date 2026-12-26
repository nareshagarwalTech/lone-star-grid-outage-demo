"use client";

// The starting page of Inside the System: the whole story in six parts, and every layer in the order it is best explained.

import Link from "next/link";
import { Card, LearnOnly } from "@/components/ui";
import { GROUPS, LAYERS, type LayerId } from "@/lib/inside";

const byId = (id: LayerId) => LAYERS.find((l) => l.id === id)!;
const go = "font-semibold text-sky-800 underline";

/** Two short routes for a live conversation, each stop with one sentence to say. `more` belongs to the longer one. */
const ROUTE: { href: string; label: string; say: string; more?: boolean }[] = [
  { href: "layer=data", label: "Outage data", say: "“Here is one real record in the system, from the raw feed to the facts the model uses.”" },
  { href: "layer=training&step=results", label: "Training results", say: "“Here is how good the model is, and how I tested it on days it had never seen.”" },
  { href: "layer=training&step=leakage", label: "Leakage", say: "“Here is how I know the model never saw the answer.”", more: true },
  { href: "layer=training&step=calibration", label: "Calibration", say: "“Here is why 30% means 30%.”", more: true },
  { href: "layer=search", label: "Search", say: "“Here is how it finds the text to answer from, and one question it gets wrong.”" },
  { href: "layer=vectors&step=proof", label: "Word counts against a neural model", say: "“I measured both before choosing.”", more: true },
  { href: "layer=prompt", label: "Prompt and answer", say: "“Here is everything Claude reads, and how each source is checked.”", more: true },
  { href: "layer=tools", label: "Agent tools", say: "“Claude asks for a tool. My code decides whether to run it.”" },
  { href: "layer=tools&step=pause", label: "Waiting for a person", say: "“The run stops, saves itself and waits for a person.”", more: true },
  { href: "layer=guardrails&step=without", label: "With a check off", say: "“Here is what gets through when one check is missing.”" },
  { href: "layer=evaluation", label: "Evaluation", say: "“Here is how I know the answers are good.”" },
  { href: "layer=evaluation&step=sure", label: "How sure we are", say: "“And here is how far to trust that number.”", more: true },
];

export function Overview() {
  return (
    <div className="space-y-4">
      <Card title="How the parts fit together">
        <p className="max-w-[70ch] text-base leading-relaxed text-slate-800">A model predicts which power lines will fail. Claude answers questions about it, and agents prepare plans from it. Then come the checks that make all of this safe to use, and what it takes to run it. The layers build on each other, so start with the first one if this is new to you.</p>
        <ol className="mt-5">
          {GROUPS.map((g, i) => (
            <li key={g.id} className="grid gap-x-8 gap-y-3 border-t border-slate-200 py-5 last:pb-0 @wide:grid-cols-[16rem_minmax(0,1fr)]">
              <div><h2 className="text-base font-semibold text-slate-900">{i + 1}. {g.label}</h2><p className="mt-1 text-sm text-slate-700">{g.what}</p></div>
              <ul className="space-y-3">{g.layers.map((id) => (
                <li key={id} className="text-sm"><Link href={`/inside?layer=${id}`} className={`${go} pointer-coarse:inline-block pointer-coarse:py-2`}>{byId(id).label}</Link><p className="mt-0.5 text-slate-700">{byId(id).what}</p></li>))}</ul>
            </li>))}
        </ol>
      </Card>
      <LearnOnly>
        <section className="rounded-xl border border-violet-200 bg-violet-50/70 p-4 text-sm leading-relaxed text-slate-800">
          <h2 className="font-semibold text-violet-800">A route for 10 minutes, or 25</h2>
          <p className="mt-1">The bold stops fill 10 minutes. With 25, take all of them. Leave the rest for questions.</p>
          <ol className="mt-2">{ROUTE.map((r) => <li key={r.href} className="border-t border-violet-200 py-2"><Link href={`/inside?${r.href}`} className={`text-sky-800 underline ${r.more ? "" : "font-bold"}`}>{r.label}</Link>: {r.say}</li>)}</ol>
        </section>
      </LearnOnly>
    </div>
  );
}
