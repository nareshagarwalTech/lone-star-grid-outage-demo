"use client";

// One layer of Inside the System told as a path: a list of steps, one step on screen, and the step in the address
// (?layer=…&step=…). Steps bring all the text. "say" and "asked" are shown in Learning mode only.

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { Card } from "@/components/ui";
import { nextLayer, type LayerId } from "@/lib/inside";
import { Spoken } from "./Spoken";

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

/** The way on when a layer ends. The last layer leads back to the overview. */
export function NextLayer({ layer }: { layer: LayerId }) {
  const next = nextLayer(layer);
  return <Link href={next ? `/inside?layer=${next.id}` : "/inside"} className={`${link} bg-foreground text-background ring-foreground hover:bg-foreground/90`}>{next ? `Next layer: ${next.label}` : "All layers"}</Link>;
}

export function Walk({ layer, steps }: { layer: LayerId; steps: WalkStep[] }) {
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
      <label className="block text-sm text-foreground @wide:hidden">Step {at + 1} of {steps.length}
        <select value={step.id} onChange={(e) => router.push(`/inside?layer=${layer}&step=${e.target.value}`, { scroll: false })} className="mt-1 block w-full rounded-md border border-border bg-card px-2 py-2 text-sm text-foreground">
          {steps.map((s, i) => <option key={s.id} value={s.id}>{i + 1}. {s.label}</option>)}
        </select>
      </label>
      <nav aria-label="Steps" className="hidden self-start @wide:block">
        <ol className="space-y-1">
          {steps.map((s, i) => (
            <li key={s.id}>
              <Link href={href(s)} scroll={false} aria-current={i === at ? "step" : undefined}
                className={`grid grid-cols-[1.5rem_1fr] rounded-lg px-2 py-1.5 text-sm ${i === at ? "bg-secondary-hover font-semibold text-foreground" : "text-foreground hover:bg-muted"}`}>
                <span className="tabular-nums">{i + 1}.</span><span>{s.label}</span>
              </Link>
            </li>))}
        </ol>
      </nav>
      <div ref={top} tabIndex={-1} aria-label={`Step ${at + 1} of ${steps.length}: ${step.title}`} className="min-w-0 scroll-mt-20 space-y-4 outline-none">
        <Card title={step.title}>
          <div className="mb-5 max-w-[70ch] text-base leading-relaxed text-foreground">{step.lead}</div>
          <div key={step.id}>{step.body}</div>
        </Card>
        <Spoken step={step} />
        <div className="flex justify-between gap-3">
          {before ? <Link href={href(before)} scroll={false} className={`${link} bg-card text-foreground ring-border hover:bg-muted`}>Back<span className="hidden @mid:inline">: {before.label}</span></Link> : <span />}
          {!after ? <NextLayer layer={layer} /> : <Link href={href(after)} scroll={false} className={`${link} bg-foreground text-background ring-foreground hover:bg-foreground/90`}>Next: {after.label}</Link>}
        </div>
      </div>
    </div>
  );
}
