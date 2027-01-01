"use client";

import { useState } from "react";
import { fmtUsd } from "@/lib/api";
import type { SqlRun } from "@/lib/types";
import { Card } from "./ui";

/** Did the generated SQL return the right rows? One saved run against queries written by hand. */
export function SqlRunCard({ run }: { run: SqlRun }) {
  const [open, setOpen] = useState<string | null>(null);
  const right = run.questions.filter((q) => q.correct).length;
  return (
    <Card title="Is the generated SQL right?" subtitle={`${right} of ${run.questions.length} questions returned the same rows as a query written by hand. Run on ${run.date} with ${run.model}.`}>
      <ul className="-my-2">{run.questions.map((q) => (
        <li key={q.q} className="border-t border-border text-sm first:border-t-0">
          <button aria-expanded={open === q.q} onClick={() => setOpen(open === q.q ? null : q.q)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 py-2 text-left hover:bg-muted">
            <span className="min-w-0 flex-1 basis-64">{q.q}</span>
            <span className="text-xs tabular-nums text-muted-foreground">{(q.latency_ms / 1000).toFixed(1)} s · {fmtUsd(q.usd)}</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${q.correct ? "bg-success-soft text-success" : "bg-destructive-soft text-destructive"}`}>{q.correct ? "Same rows" : "Different"}</span>
          </button>
          {open === q.q && <div className="mb-3 grid grid-cols-1 gap-3 text-xs @3xl:grid-cols-2">{([["Claude wrote", q.sql ?? "No query"], ["Written by hand", q.reference]] as const).map(([t, sql]) => (
            <div key={t} className="min-w-0"><b>{t}</b><pre className="mt-1 whitespace-pre-wrap rounded-lg bg-foreground p-3 text-background [overflow-wrap:anywhere]">{sql}</pre></div>))}</div>}
        </li>))}</ul>
      <p className="mt-3 text-xs text-muted-foreground">{run.questions.length} questions are too few for a rate. They show the kind of question it handles.</p>
    </Card>
  );
}
