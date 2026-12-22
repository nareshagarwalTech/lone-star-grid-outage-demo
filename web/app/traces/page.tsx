"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useApp } from "@/components/AppState";
import { Marks, RUN_STATUS, TraceView, fmtMs, runName } from "@/components/trace/TraceView";
import { Button, Card, ErrorBox, PageHeader, Skeleton } from "@/components/ui";
import { ApiError, api, fmtUsd } from "@/lib/api";
import type { RunRow } from "@/lib/types";

const KINDS = [["", "All"], ["ask", "Ask questions"], ["agent", "Agent runs"]] as const;

function RunList() {
  const [kind, setKind] = useState<"" | "ask" | "agent">("");
  const [d, setD] = useState<{ keep: number; traces: RunRow[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api.runTraces(kind || undefined).then((x) => { setD(x); setErr(null); }).catch((e) => setErr(
    e instanceof ApiError && e.status === 404 ? "The API does not have traces yet. It needs a deploy." : e instanceof Error ? e.message : String(e))), [kind]);
  useEffect(() => { load(); }, [load]);
  return (
    <Card title="Recent runs" subtitle="Every new Ask question and agent run is recorded. Open one to follow it step by step."
      right={
        <div className="flex items-center gap-2">
          <select aria-label="Filter runs" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="rounded-md border border-slate-300 px-2 py-1.5 text-sm">{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <Button variant="secondary" onClick={load}>Refresh</Button>
        </div>}>
      {err && <ErrorBox error={err} />}
      {!d ? !err && <Skeleton className="h-48" label="Loading runs…" /> : d.traces.length === 0 ? (
        <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-700">No runs recorded since the server last started. <Link href="/ask" className="font-semibold text-sky-800 underline">Ask a question</Link> or <Link href="/agents" className="font-semibold text-sky-800 underline">run an agent</Link>, then come back.</p>
      ) : (
        <ul className="-mx-4 -my-2">{d.traces.map((r) => (
          <li key={r.id} className="border-t border-slate-100 first:border-t-0">
            <Link href={`/traces?id=${encodeURIComponent(r.id)}`} className="flex items-center gap-4 px-4 py-2.5 hover:bg-slate-50 @max-xl:flex-wrap @max-xl:gap-x-2 @max-xl:gap-y-1">
              <span className="min-w-0 flex-1 @max-xl:basis-full">
                <span className="line-clamp-2 break-words text-sm font-medium text-slate-900">{runName(r)}</span>
                <span className="text-xs tabular-nums text-slate-600">{new Date(r.created).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · {r.steps} steps · {r.llm_calls} {r.llm_calls === 1 ? "Claude call" : "Claude calls"} · {fmtMs(r.active_ms)} · {fmtUsd(r.usd)}</span>
              </span>
              <Marks row={r} />
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${(RUN_STATUS[r.status] ?? RUN_STATUS.done).tone}`}>{(RUN_STATUS[r.status] ?? RUN_STATUS.done).text}</span>
            </Link>
          </li>))}</ul>
      )}
      {d && <p className="mt-4 text-xs leading-relaxed text-slate-600">Anyone who can open this site can read these runs, including the questions and prompts. Emails, phone numbers and keys are masked. Refused questions are not listed. The newest {d.keep} runs are kept until the server restarts or sleeps.</p>}
    </Card>
  );
}

function Traces() {
  const q = useSearchParams();
  const id = q.get("id");
  const { learning, setLearning } = useApp();
  if (!learning)
    return (
      <div className="mx-auto mt-16 max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600 shadow-sm">
        <div className="font-semibold text-slate-900">This page is not available in the current view.</div>
        <button onClick={() => setLearning(true)} className="mt-4 rounded-lg px-3 py-1.5 text-xs ring-1 ring-slate-300 hover:bg-slate-50">Switch view</button>
        <div className="mt-3"><Link href="/" className="text-xs font-semibold text-sky-700 hover:underline">Back to Live Grid Map</Link></div>
      </div>
    );
  return (
    <div>
      <PageHeader step="Learning" title={id ? "One run, step by step" : "Step-by-step traces"}
        subtitle={id ? "Select a step to see what went in, what happened inside, and what came out. All values are from this run." : "What went into each step of a real run, what happened inside it, and what came out."}
        right={id ? <Link href="/traces" className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-sm font-medium text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50">All runs</Link> : undefined} />
      {id ? <TraceView key={id} id={id} step={q.get("step")} /> : <RunList />}
    </div>
  );
}

export default function TracesPage() {
  return <Suspense fallback={<Skeleton className="h-64" label="Loading…" />}><Traces /></Suspense>;
}
