"use client";

// Live quality check on new Ask answers: one line under each chat answer, and the section on /rag-quality.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Fold, LiveMath } from "@/components/RagTrace";
import { Button, Card, ErrorBox, LearnNote, LearnOnly, Skeleton, Term, InfoTip } from "@/components/ui";
import { api, fmtPct } from "@/lib/api";
import { BASIS, KPI } from "@/lib/ragQuality";
import type { RagLiveAnswer, RagLiveReport } from "@/lib/types";

const POLL_MS = 2500;
const POLLS = 24; // about a minute

/** Under a chat answer (`reusedFrom`: the question it was first written for, when the cache reused it): "checking", then its scores. Shows nothing if the check is gone (server restarted). */
export function AnswerQuality({ id, reusedFrom }: { id: string; reusedFrom?: string }) {
  const [a, setA] = useState<RagLiveAnswer | null>(null);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = (left: number) => {
      api.ragLiveOne(id).then((x) => {
        if (!live) return;
        setA(x);
        if (x.status !== "checking") return;
        if (left > 0) timer = setTimeout(() => poll(left - 1), POLL_MS);
        else setGone(true);
      }).catch(() => { if (live) setGone(true); });
    };
    poll(POLLS);
    return () => { live = false; clearTimeout(timer); };
  }, [id]);

  if (gone) return null;
  const s = a?.scores;
  const parts: { text: string; ok: boolean }[] = [];
  if (a?.status === "scored" && s && a.judge) {
    if (s.faithfulness.den) parts.push({ text: `${s.faithfulness.num} of ${s.faithfulness.den} claims backed by the sources`, ok: s.faithfulness.num === s.faithfulness.den });
    if (a.judge.declined) parts.push({ text: "Said it could not answer", ok: true });
    else parts.push({ text: a.judge.answers_question ? "Answers the question" : "Does not answer the question", ok: a.judge.answers_question });
    if (s.citation_accuracy.den) parts.push({ text: `${s.citation_accuracy.num} of ${s.citation_accuracy.den} citations point to text it was given`, ok: s.citation_accuracy.num === s.citation_accuracy.den });
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-2 text-[11px] text-muted-foreground" aria-live="polite">
      <span className="font-semibold text-muted-foreground"><Term>Quality check</Term></span>
      {(!a || a.status === "checking") && <span>Checking the answer against its sources…</span>}
      {a?.status === "failed" && <span>Not scored. {a.note}</span>}
      {parts.map((p) => <span key={p.text} className={p.ok ? "text-success" : "font-medium text-warning"}>{p.ok ? "✓" : "!"} {p.text}</span>)}
      {reusedFrom && a?.status === "scored" && <span>Scored when it answered &ldquo;{reusedFrom}&rdquo;</span>}
      {a?.status === "scored" && <Link href={`/rag-quality?check=${id}#live`} className="underline">Details</Link>}
    </div>
  );
}

function pill(a: RagLiveAnswer): { text: string; tone: string } {
  if (a.status === "checking") return { text: "Checking…", tone: "bg-muted text-muted-foreground" };
  if (a.status === "failed" || !a.judge) return { text: "Not scored", tone: "bg-muted text-muted-foreground" };
  const f = a.scores.faithfulness;
  if (f.num < f.den) return { text: "Claim not backed", tone: "bg-destructive-soft text-destructive" };
  if (a.judge.declined) return { text: "Could not answer", tone: "bg-warning-soft text-warning" };
  if (!a.judge.answers_question) return { text: "Off the question", tone: "bg-destructive-soft text-destructive" };
  if (a.scores.citation_accuracy.num < a.scores.citation_accuracy.den) return { text: "Bad citation", tone: "bg-warning-soft text-warning" };
  return { text: "Good", tone: "bg-success-soft text-success" };
}

const when = (ts: string) => new Date(ts).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function Detail({ a }: { a: RagLiveAnswer }) {
  const bad = a.citations.filter((c) => !c.ok);
  return (
    <div className="mb-3 grid grid-cols-1 gap-4 @2xl:ml-7 rounded-lg bg-muted p-3 text-xs leading-relaxed text-foreground @mid:grid-cols-2">
      <div>
        <div className="mb-1 font-semibold text-foreground">Answer</div>
        <div className="max-h-72 overflow-y-auto [overflow-wrap:anywhere] whitespace-pre-wrap break-words rounded-md bg-card p-2 ring-1 ring-border">{a.answer}</div>
        <div className="mt-1.5 text-muted-foreground">{(a.latency_ms / 1000).toFixed(1)} s{a.usd !== null && ` · $${a.usd.toFixed(3)}`} · from {a.source === "data" ? "a SQL result" : "the documents"} · {a.model}</div>
      </div>
      <div>
        <div className="mb-1 font-semibold text-foreground">What the judge checked</div>
        {!a.judge ? <p>{a.note ?? "The judge is still reading this answer."}</p> : (
          <>
            {a.judge.claims.length === 0 && <p>The answer made no factual claims.</p>}
            <ul className="max-h-72 space-y-1 overflow-y-auto">{[...a.judge.claims].sort((x, y) => Number(x.backed) - Number(y.backed)).map((c, i) => (
              <li key={i} className={`flex gap-2 rounded-md px-2 py-1 ring-1 ${c.backed ? "bg-card ring-border" : "bg-destructive-soft text-destructive ring-destructive/30"}`}>
                <span className="min-w-0 flex-1 break-words">{c.claim}</span><span className={`shrink-0 font-semibold ${c.backed ? "text-success" : ""}`}>{c.backed ? "Backed" : "Not backed"}</span>
              </li>))}</ul>
            {bad.map((c) => <div key={c.citation} className="mt-1.5 rounded-md bg-warning-soft p-2 text-warning"><b>Citation not among its sources:</b> {c.citation}</div>)}
          </>
        )}
      </div>
      {a.judge && <LearnOnly><Fold title="Show how each number is calculated" className="@mid:col-span-2"><LiveMath a={a} /></Fold></LearnOnly>}
    </div>
  );
}

export function LiveAnswers() {
  const [d, setD] = useState<RagLiveReport | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => api.ragLive().then((x) => { setD(x); setErr(null); }).catch((e) => setErr(e instanceof Error ? e.message : String(e))), []);
  useEffect(() => {
    // /rag-quality?check=<check_id>#live opens that answer.
    load().then(() => { const id = new URLSearchParams(window.location.search).get("check"); if (id) setOpen(id); });
  }, [load]);
  const checking = d?.counts.checking ?? 0;
  useEffect(() => {
    if (!checking) return;
    const t = setTimeout(load, POLL_MS);
    return () => clearTimeout(t);
  }, [checking, d, load]);

  return (
    <div id="live" className="scroll-mt-20">
      <Card title="New answers from Ask, checked as they come in" subtitle="Real questions have no answer key, so recall, ranking and correctness cannot be calculated here. These four scores can."
        right={<Button variant="secondary" hint="Loads the latest checked answers." onClick={load}>Refresh</Button>}>
        {err && <ErrorBox error={err} />}
        {!d ? (!err && <Skeleton className="h-32" label="Loading checked answers…" />) : (
          <>
            {!d.enabled && <p className="mb-3 rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning">Checking is off: the API has no model configured to judge answers.</p>}
            <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
              {d.kpis.map((k) => (
                <div key={k.key} className="rounded-lg p-3 ring-1 ring-border">
                  <div className="text-xs font-semibold text-foreground">{KPI[k.key].label}<InfoTip text={KPI[k.key].asks} /></div>
                  <div className="text-xl font-semibold tabular-nums text-foreground">{k.value === null ? "–" : fmtPct(k.value, 0)}</div>
                  <div className="text-xs tabular-nums text-muted-foreground">{k.den ? `${k.num} of ${k.den}` : "Nothing to score yet"} · {BASIS[k.basis].label}</div>
                  {k.met !== null && <div className={`text-xs font-semibold ${k.met ? "text-success" : "text-warning"}`}>{k.met ? "✓ On target" : "! Below target"} (≥ {fmtPct(k.target, 0)})</div>}
                </div>))}
            </div>
            <p className="my-3 text-xs leading-relaxed text-muted-foreground">
              {d.since ? `${d.counts.answers} ${d.counts.answers === 1 ? "answer" : "answers"} since ${when(d.since)}: ${d.counts.scored} scored${d.counts.checking ? `, ${d.counts.checking} being checked` : ""}${d.counts.failed ? `, ${d.counts.failed} not scored` : ""}. ` : ""}
              {d.counts.declined > 0 && `${d.counts.declined} said it could not answer, which is left out of answer relevance. `}
              {d.counts.scored > 0 && `Judging cost $${d.judge_usd.toFixed(4)}, on top of $${d.answer_usd.toFixed(3)} for the answers. `}
              Judge: {d.judge_model}, one pass, no human review. The newest {d.keep} answers are kept, and the list can start again when the server restarts. Refused questions are not stored. Emails, phone numbers and keys are masked.
            </p>
            <LearnNote title="Two kinds of evaluation" className="mb-3">
              <p><b>Offline</b> (the test questions): the right answers are known, so every score can be calculated. Use it to decide whether a change is safe to ship.</p>
              <p className="mt-1.5"><b>Online</b> (this section): real questions and no answer key. Use it to notice trouble after shipping. A run of &quot;Could not answer&quot; points to missing content or weak search: add those questions to the test set.</p>
              <p className="mt-1.5">A smaller, different model does the judging in the background, after the answer is on screen, so it adds no waiting time.</p>
            </LearnNote>
            {d.answers.length === 0 && <p className="rounded-lg bg-muted p-4 text-sm text-muted-foreground">No answers checked yet. <Link href="/ask" className="font-medium text-info underline">Ask a question</Link> and its scores will appear here.</p>}
            {d.answers.map((a) => {
              const p = pill(a);
              const f = a.scores.faithfulness;
              return (
                <div key={a.id} className="border-t border-border">
                  <button onClick={() => setOpen(open === a.id ? null : a.id)} aria-expanded={open === a.id} className="flex w-full items-center gap-3 px-1 py-2 text-left text-sm hover:bg-muted">
                    <span className="text-xs text-muted-foreground">{open === a.id ? "▾" : "▸"}</span>
                    <span className="min-w-0 flex-1 break-words text-foreground">{a.question}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{f.den ? `${f.num} of ${f.den} claims backed · ` : ""}{when(a.ts)}</span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${p.tone}`}>{p.text}</span>
                  </button>
                  {open === a.id && <Detail a={a} />}
                </div>);
            })}
          </>
        )}
      </Card>
    </div>
  );
}
