"use client";

// One run, step by step: what went in, what happened inside, what came out, and why the next step was chosen.

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, ErrorBox, Skeleton } from "@/components/ui";
import { ApiError, api, fmtUsd } from "@/lib/api";
import { fieldName, stepDoc } from "@/lib/traceSteps";
import type { RunMark, RunRow, RunStatus, RunStep, RunTrace } from "@/lib/types";
import { asText, Call, Fold, Grid } from "./Calls";

export const fmtMs = (ms: number) => (ms < 1 ? "under 1 ms" : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
const wait = (s: number) => (s < 90 ? `${s} seconds` : s < 5400 ? `${Math.round(s / 60)} minutes` : `${Math.round(s / 3600)} hours`);

export const RUN_STATUS: Record<RunStatus, { text: string; tone: string }> = {
  running: { text: "Running", tone: "bg-info-soft text-info" }, done: { text: "Finished", tone: "bg-success-soft text-success" },
  blocked: { text: "Blocked", tone: "bg-destructive-soft text-destructive" }, failed: { text: "Failed", tone: "bg-destructive-soft text-destructive" },
  waiting: { text: "Waiting for a person", tone: "bg-violet-soft text-violet" }, stopped: { text: "Stopped early", tone: "bg-secondary-hover text-foreground" },
};
const STEP_STATUS: Record<RunStep["status"], { text: string; tone: string; dot: string }> = {
  done: { text: "", tone: "", dot: "bg-success" }, running: { text: "Running", tone: "bg-info-soft text-info", dot: "bg-info" },
  failed: { text: "Failed", tone: "bg-destructive-soft text-destructive", dot: "bg-destructive" }, blocked: { text: "Blocked", tone: "bg-destructive-soft text-destructive", dot: "bg-destructive" },
  warning: { text: "Problem found", tone: "bg-warning-soft text-warning", dot: "bg-warning" }, skipped: { text: "Not run", tone: "bg-muted text-muted-foreground", dot: "bg-border" },
  paused: { text: "Paused", tone: "bg-violet-soft text-violet", dot: "bg-violet" }, stopped: { text: "Stopped", tone: "bg-secondary-hover text-foreground", dot: "bg-muted-foreground" },
};
const MARK: Record<RunMark, string> = { failed: "Step failed", blocked: "Blocked", warning: "Problem found", retried: "Retried", fallback: "Fallback used", "call failed": "Call failed" };
const Pill = ({ tone, children }: { tone: string; children: React.ReactNode }) => <span className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{children}</span>;

/** What did not go straight through. "Failed" and "Blocked" already show as the status, so they are not repeated. */
export function Marks({ row }: { row: RunRow }) {
  const keys = (Object.keys(row.marks) as RunMark[]).filter((m) => m !== row.status);
  return <>{row.cache === "hit" && <Pill tone="bg-success-soft text-success ring-1 ring-success/30">From cache</Pill>}{keys.map((m) => <Pill key={m} tone="bg-warning-soft text-warning">{MARK[m] ?? m}</Pill>)}</>;
}

/** The run's title in words. Agent runs carry the raw request, which the person never typed. */
export const runName = (r: { id: string; kind: string; title: string }) =>
  r.kind === "ask" ? r.title : `${r.id.startsWith("steward") ? "Data clean-up agent" : "Storm briefing agent"}: ${r.title}`;

type Passage = { text: string; citation?: string; doc_id?: string; title?: string };
/** A retrieved chunk or procedure: easier to read as its name and text than as JSON. */
const isPassage = (x: unknown): x is Passage => typeof x === "object" && x !== null && "text" in x && typeof x.text === "string" && ("citation" in x || "doc_id" in x);

function Value({ v }: { v: unknown }) {
  if (v === null || v === undefined || v === "") return <span className="text-muted-foreground">none</span>;
  if (typeof v === "boolean") return <>{v ? "yes" : "no"}</>;
  if (Array.isArray(v) && v.length === 0) return <span className="text-muted-foreground">empty</span>;
  if (typeof v === "string" || typeof v === "number") {
    const s = String(v);
    return s.length < 160 && !s.includes("\n") ? <span className="break-words">{s}</span>
      : <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-card p-2 font-mono text-[11px] ring-1 ring-border">{s}</pre>;
  }
  if (Array.isArray(v) && v.every((x) => typeof x === "string" && x.length < 160)) return <span className="break-words">{v.join(" · ")}</span>;
  if (Array.isArray(v) && v.every(isPassage))
    return <div className="mt-1 space-y-1">{v.map((x, i) => (
      <Fold key={i} title={`${i + 1}. ${x.citation ?? `[${x.doc_id}] ${x.title}`}`} note={`${x.text.length.toLocaleString()} characters`}><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-card p-2 font-mono text-[11px] ring-1 ring-border">{x.text}</pre></Fold>))}</div>;
  const text = asText(v);
  if (text.length < 160) return <span className="break-words font-mono text-[11px]">{JSON.stringify(v)}</span>;
  const n = Array.isArray(v) ? `${v.length} items` : `${Object.keys(v as object).length} fields`;
  return <Fold title={`Show ${n}`}><pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md bg-card p-2 font-mono text-[11px] ring-1 ring-border">{text}</pre></Fold>;
}

function Fields({ data, empty }: { data: Record<string, unknown>; empty: string }) {
  const { columns, rows, ...rest } = data;
  const table = Array.isArray(columns) && Array.isArray(rows);
  const items = Object.entries(table ? rest : data);
  if (!items.length && !table) return <p className="text-xs text-muted-foreground">{empty}</p>;
  return (
    <div className="space-y-2">
      {table && <Grid columns={columns as string[]} rows={rows as unknown[][]} />}
      <dl className="space-y-1.5 text-xs leading-relaxed text-foreground">
        {items.map(([k, v]) => <div key={k}><dt className="inline font-semibold text-foreground">{fieldName(k)}: </dt><dd className="inline"><Value v={v} /></dd></div>)}
      </dl>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="min-w-0"><h4 className="mb-1.5 text-xs font-semibold text-violet">{title}</h4>{children}</section>;
}

function Step({ s, t, open, toggle, saved }: { s: RunStep; t: RunTrace; open: boolean; toggle: () => void; saved: boolean }) {
  const doc = stepDoc(t.kind, s.id);
  const st = STEP_STATUS[s.status] ?? STEP_STATUS.done;
  const usd = s.calls.reduce((n, c) => n + (c.kind === "llm" ? c.cost?.usd ?? c.usd ?? 0 : 0), 0);
  const again = s.attempt > 1 || s.id.endsWith("-retry");
  const span = Math.max(1, t.active_ms);
  const next = s.next && (stepDoc(t.kind, s.next.to)?.name ?? s.next.to);
  return (
    <li id={`step-${s.n}`} className="scroll-mt-20 border-t max-lg:scroll-mt-24 border-border first:border-t-0">
      <button type="button" onClick={toggle} aria-expanded={open} className={`grid w-full grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 @2xl:grid-cols-[1.5rem_minmax(0,1fr)_7rem_4.5rem_4.5rem] @2xl:gap-3 py-2.5 text-left hover:bg-muted ${s.status === "skipped" ? "opacity-90" : ""}`}>
        <span className={`grid h-6 w-6 place-items-center rounded-full text-[11px] font-semibold tabular-nums ${s.status === "skipped" ? "bg-secondary-hover text-foreground" : `${st.dot} ${s.status === "warning" ? "text-foreground" : "text-background"}`}`}>{s.n}</span>
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">{doc?.name ?? s.label}{again && <Pill tone="bg-warning-soft text-warning">{s.id === "human_approval_gate" ? "Resumed" : s.id === "route-question" ? "Changed" : `Try ${Math.max(2, s.attempt)}`}</Pill>}{st.text && <Pill tone={st.tone}>{st.text}</Pill>}</span>
          <span className="block text-xs leading-relaxed text-muted-foreground">{s.summary || (s.next?.why ?? doc?.does)}</span>
        </span>
        <span className="relative h-2 rounded-full bg-muted @max-2xl:hidden" aria-hidden>
          {s.at_ms !== null && s.ms !== null && <span className="absolute inset-y-0 rounded-full bg-info" style={{ left: `${Math.min(97, (s.at_ms / span) * 100)}%`, width: `${Math.max(3, Math.min(100 - (s.at_ms / span) * 100, (s.ms / span) * 100))}%` }} />}
        </span>
        <span className="text-right text-xs tabular-nums text-muted-foreground">{s.ms !== null ? fmtMs(s.ms) : s.status === "skipped" ? "" : "not timed"}</span>
        <span className="text-right text-xs tabular-nums text-muted-foreground @max-2xl:col-start-3 @max-2xl:empty:hidden">{usd > 0 ? fmtUsd(usd) : ""}</span>
      </button>
      {open && (
        <div className="mx-4 mb-4 space-y-4 rounded-lg bg-muted p-4 ring-1 ring-border @xl:ml-[3.25rem] @max-xl:mx-2 @max-xl:p-3">
          {doc && <div className="max-w-3xl space-y-1 text-[13px] leading-relaxed text-foreground"><p><b className="text-foreground">What it does.</b> {doc.does}</p><p><b className="text-foreground">Why it is here.</b> {doc.why}</p></div>}
          {s.too_large ? <p className="text-xs text-muted-foreground">This run was too large to keep the values of each step.</p> : s.status !== "skipped" && (
            <>
              <Section title="What went in"><Fields data={s.input} empty="Nothing: this step takes no input." /></Section>
              <Section title="What happened inside">{s.calls.length ? <div className="space-y-2">{s.calls.map((c, i) => <Call key={i} c={c} />)}</div>
                : <p className="text-xs text-muted-foreground">Plain code only: no model, database or search call was recorded.</p>}</Section>
              <Section title="What came out">{s.status === "paused" ? <p className="text-xs text-foreground">Nothing yet. The run is saved and waits for a decision.</p> : <Fields data={s.output} empty="Nothing was returned." />}
                {s.id === "quality" && s.calls.length > 0 && !saved && <Link href={`/rag-quality?check=${t.facts.check_id}#live`} className="mt-2 inline-block text-xs font-semibold text-info hover:underline">See the math behind these scores →</Link>}</Section>
            </>)}
          {s.next && <p className="text-[13px] text-foreground"><b className="text-foreground">Then:</b> {next}. {s.next.why}</p>}
          {s.code && <p className="text-xs text-muted-foreground">Code: <span className="font-mono">{s.code}</span></p>}
        </div>)}
    </li>
  );
}

/** `body` shows a saved example instead of a trace that the server still keeps. */
export function TraceView({ id, step, body }: { id: string; step?: string | null; body?: RunTrace }) {
  const [t, setT] = useState<RunTrace | null>(body ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const jumped = useRef(false);
  const polls = useRef(0);
  const load = useCallback(() => api.runTrace(id).then((x) => { setT(x); setErr(null); }).catch((e) => setErr(
    e instanceof ApiError && e.status === 404 ? "This trace is no longer stored. The server keeps the newest 150 and loses them when it restarts or sleeps. Run it again to get a new one."
      : e instanceof Error ? e.message : String(e))), [id]);
  useEffect(() => { if (!body) load(); }, [load, body]);

  // The judge finishes a few seconds after the answer, so keep looking for about a minute.
  const judging = !body && (t?.steps.some((s) => s.id === "quality" && s.status === "running") ?? false);
  useEffect(() => {
    if (!judging || polls.current > 20) return;
    const timer = setTimeout(() => { polls.current += 1; load(); }, 3000);
    return () => clearTimeout(timer);
  }, [judging, t, load]);

  useEffect(() => {
    if (!t || jumped.current) return;
    jumped.current = true;
    // A step can run more than once: open the try that went wrong, or the last one.
    const tries = step ? t.steps.filter((s) => s.id === step || String(s.n) === step) : [];
    const target = tries.find((s) => ["failed", "blocked", "warning"].includes(s.status)) ?? tries.at(-1);
    if (!target) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(new Set([target.n]));
    requestAnimationFrame(() => document.getElementById(`step-${target.n}`)?.scrollIntoView({ block: "start" }));
  }, [t, step]);

  if (err && !t) return <ErrorBox error={err} />;
  if (!t) return <Skeleton className="h-64" label="Loading the trace…" />;
  const st = RUN_STATUS[t.status] ?? RUN_STATUS.done;
  const allOpen = open.size === t.steps.length;
  const f = t.facts;
  const judge = t.steps.find((s) => s.id === "quality")?.calls[0];
  return (
    <div className="rounded-xl border border-border bg-card shadow-sm">
      <div className="space-y-2 border-b border-border p-4">
        <div className="flex items-start justify-between gap-4 @max-xl:flex-wrap @max-xl:gap-2">
          <h2 className="min-w-0 break-words text-lg font-semibold text-foreground">{runName(t)}</h2>
          <div className="flex shrink-0 gap-2">
            {(t.status === "waiting" || judging) && <Button variant="secondary" onClick={load}>Refresh</Button>}
            <Button variant="secondary" onClick={() => setOpen(allOpen ? new Set() : new Set(t.steps.map((s) => s.n)))}>{allOpen ? "Close all steps" : "Open all steps"}</Button>
          </div>
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-muted-foreground">
          <Pill tone={st.tone}>{st.text}</Pill>
          <span>{new Date(t.created).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>
          <span>{fmtMs(t.active_ms)} of work</span>
          <span>{t.cost.calls} {t.cost.calls === 1 ? "Claude call" : "Claude calls"}</span>
          <span>{t.cost.calls ? `${t.cost.input_tokens.toLocaleString()} tokens in, ${t.cost.output_tokens.toLocaleString()} out, ${fmtUsd(t.cost.usd)}` : "$0"}{judge?.kind === "llm" && judge.usd ? `, plus ${fmtUsd(judge.usd)} to judge the answer` : ""}</span>
        </p>
        {f.cache === "hit" && t.kind === "ask" && <p className="rounded-lg bg-success-soft px-3 py-2 text-xs text-success">This answer came from the cache, so most steps did not run. {f.original_trace_id && <Link href={`/traces?id=${f.original_trace_id}`} className="font-semibold underline">Open the run that first wrote it</Link>}</p>}
        {f.planted && <p className="rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning">This run is a <Link href="/failures" className="font-semibold underline">failure scenario</Link>. The replies shown as Claude&apos;s were written in advance, and nothing was sent to Claude. The app&apos;s own steps are real.</p>}
        {f.fallback && <p className="rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning">Fallback used: {f.fallback}</p>}
        {f.first_half_missing && <p className="rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning">The first half of this run is no longer stored. Only the steps after the decision are shown.</p>}
        {f.decision && f.waited_s !== undefined && <p className="text-xs text-muted-foreground">A person decided “{f.decision}” after {wait(f.waited_s)}. That wait is not counted in the time.</p>}
        {t.outcome && t.status !== "done" && t.status !== "waiting" && <p className="text-xs text-foreground">{t.outcome}</p>}
      </div>
      <ol>{t.steps.map((s) => <Step key={s.n} s={s} t={t} saved={!!body} open={open.has(s.n)} toggle={() => setOpen((o) => { const n = new Set(o); if (!n.delete(s.n)) n.add(s.n); return n; })} />)}</ol>
      {f.answer && <div className="border-t border-border p-4"><Fold title="The final answer" open><div className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-sm leading-relaxed text-foreground">{f.answer}</div></Fold></div>}
    </div>
  );
}
