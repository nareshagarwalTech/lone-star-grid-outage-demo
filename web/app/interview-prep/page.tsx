"use client";

import Link from "next/link";
import { useState } from "react";
import { useApp } from "@/components/AppState";
import { PageHeader } from "@/components/ui";
import { QA_BANK } from "@/lib/learning";

export default function InterviewPrep() {
  const { learning } = useApp();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [all, setAll] = useState(false);
  if (!learning)
    return (
      <div className="mx-auto mt-16 max-w-md rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground shadow-sm">
        <div className="font-semibold text-foreground">There is no page here.</div>
        <div className="mt-3"><Link href="/" className="text-xs font-semibold text-info hover:underline">Back to Live Grid Map</Link></div>
      </div>
    );
  const isOpen = (k: string) => all || !!open[k];
  return (
    <div>
      <PageHeader title="Interview Q&A"
        subtitle="Short, spoken-style answers to the questions most likely to come up, with a link to the screen that proves each one. Only visible in Learning mode."
        right={<button onClick={() => { setAll((a) => !a); setOpen({}); }} className="rounded-lg px-3 py-1.5 text-xs font-semibold ring-1 ring-border hover:bg-card">{all ? "Collapse all" : "Expand all"}</button>} />
      <div className="grid grid-cols-1 gap-6 @mid:grid-cols-[180px_minmax(0,1fr)] @wide:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="On this page" className="h-fit gap-x-1 text-sm @max-mid:flex @max-mid:flex-wrap @mid:sticky @mid:top-24 @mid:space-y-1 @wide:top-20">
          {QA_BANK.map((s, i) => (
            <a key={s.title} href={`#sec-${i}`} className="block rounded-md px-2 py-1 pointer-coarse:py-2.5 text-muted-foreground hover:bg-card hover:text-foreground">{s.title}</a>
          ))}
        </nav>
        <div className="space-y-6">
          {QA_BANK.map((s, i) => (
            <section key={s.title} id={`sec-${i}`} className="scroll-mt-20">
              <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-violet">{s.title}</h2>
              <div className="divide-y divide-border rounded-xl border border-border bg-card shadow-sm">
                {s.items.map((it) => {
                  const k = `${i}:${it.q}`;
                  return (
                    <div key={k}>
                      <button onClick={() => setOpen((o) => ({ ...o, [k]: !isOpen(k) }))}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold text-foreground hover:bg-muted">
                        <span>{it.q}</span>
                        <span className="text-xs text-muted-foreground">{isOpen(k) ? "▴" : "▾"}</span>
                      </button>
                      {isOpen(k) && (
                        <div className="space-y-2 px-4 pb-4 text-[13px] leading-relaxed text-foreground">
                          {it.a.map((p) => <p key={p}>{p}</p>)}
                          {it.href && <Link href={it.href} className="inline-block text-xs font-semibold text-info hover:underline">Show it on screen: {it.link} →</Link>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
