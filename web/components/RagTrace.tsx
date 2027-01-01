"use client";

// Learning mode on /rag-quality: one question's scores worked out from start to finish, with the real text and numbers.

import { useEffect, useState } from "react";
import { ErrorBox, Skeleton } from "@/components/ui";
import { api, fmtPct } from "@/lib/api";
import { DEFINITIONS } from "@/lib/ragMath";
import type { RagLiveAnswer, RagQuestion, RagTrace, RagTraceChunk } from "@/lib/types";

const FACT_TONE = ["bg-info-soft", "bg-warning-soft", "bg-success-soft", "bg-destructive-soft", "bg-violet-soft", "bg-lime-soft", "bg-orange-soft"];
const tone = (f: number) => FACT_TONE[f % FACT_TONE.length];
const n2 = (v: number) => v.toFixed(2);
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

export function Fold({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`rounded-lg border border-violet/30 bg-violet-soft/60 text-xs leading-relaxed text-foreground ${className}`}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-2 text-left font-semibold text-violet hover:bg-violet-soft/60">
        <span className="text-violet">{open ? "▾" : "▸"}</span>{title}
      </button>
      {open && <div className="border-t border-violet/30 p-3">{children}</div>}
    </div>
  );
}

export function Definitions() {
  return (
    <Fold title="What the words mean: useful chunk, fact, claim, backed" className="mb-3">
      <div className="scroll-x"><table className="w-full @max-mid:min-w-[34rem]">
        <thead className="text-left text-muted-foreground"><tr><th className="w-36 py-1 pr-3 font-medium">Word</th><th className="py-1 pr-3 font-medium">What it means here</th><th className="py-1 font-medium">Where it can mislead</th></tr></thead>
        <tbody>{DEFINITIONS.map((x) => (
          <tr key={x.term} className="border-t border-violet/30 align-top"><td className="py-1.5 pr-3 font-semibold text-foreground">{x.term}</td><td className="py-1.5 pr-3">{x.what}</td><td className="py-1.5">{x.careful}</td></tr>))}</tbody>
      </table></div>
    </Fold>
  );
}

/** The chunk as the model read it, with the words that prove each fact highlighted. */
function Marked({ c }: { c: RagTraceChunk }) {
  const marks = [...c.marks].sort((a, b) => a.start - b.start);
  const out: React.ReactNode[] = [];
  let at = 0;
  marks.forEach((m, i) => {
    const start = Math.max(m.start, at);
    if (m.end <= start) return;
    out.push(c.text.slice(at, start), <mark key={i} title={`Fact ${m.fact + 1}`} className={`rounded px-0.5 text-foreground ${tone(m.fact)}`}>{c.text.slice(start, m.end)}</mark>);
    at = m.end;
  });
  out.push(c.text.slice(at));
  return <div className="max-h-56 overflow-y-auto whitespace-pre-wrap break-words rounded bg-card p-2 font-mono text-[11px] leading-snug ring-1 ring-border">{out}</div>;
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section>
      <h4 className="mb-1 font-semibold text-foreground">Step {n}. {title}</h4>
      {children}
    </section>
  );
}

function Sum({ label, math, result }: { label: string; math: string; result: string }) {
  return (
    <tr className="border-t border-border align-top"><td className="w-36 py-1.5 pr-3 font-semibold text-foreground">{label}</td><td className="py-1.5 pr-3 tabular-nums">{math}</td><td className="w-16 py-1.5 text-right font-semibold tabular-nums text-foreground">{result}</td></tr>
  );
}

const Panel = ({ children }: { children: React.ReactNode }) => <div className="scroll-x rounded-md bg-card px-3 py-1 ring-1 ring-border">{children}</div>;

export function QuestionTrace({ q }: { q: RagQuestion }) {
  const [t, setT] = useState<RagTrace | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    api.ragTrace(q.id).then((x) => { if (live) setT(x); }).catch((e) => { if (live) setErr(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, [q.id]);
  if (err) return <ErrorBox error={err} />;
  if (!t || !q.scores) return <Skeleton className="h-40" label="Loading the numbers for this question…" />;

  const found = t.facts.filter((f) => f.found).length, stated = t.facts.filter((f) => f.stated).length;
  const useful = t.chunks.filter((c) => c.gain).length, first = t.chunks.find((c) => c.gain)?.rank;
  const ok = t.claims.filter((c) => c.backed).length;
  const cited = q.citations.filter((c) => c.verified).length;
  const adds = (xs: { value: number }[]) => xs.filter((x) => x.value).map((x) => n2(x.value)).join(" + ") || "0";
  return (
    <div className="space-y-4">
      <Step n={1} title="Start from the answer key">
        <p className="mb-1">A full answer to &ldquo;{t.q}&rdquo; needs {t.facts.length} {t.facts.length === 1 ? "fact" : "facts"}. Each fact has text patterns that prove a chunk holds it. All of a fact&apos;s patterns must match. Inside a pattern, | means &ldquo;or&rdquo;.</p>
        <Panel>
          <table className="w-full @max-mid:min-w-[34rem]">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1 pr-3 font-medium">Fact</th><th className="py-1 pr-3 font-medium">Patterns that prove it</th><th className="py-1 pr-3 font-medium">Where it is in the library</th><th className="py-1 pr-3 font-medium">Found</th><th className="py-1 font-medium">Stated</th></tr></thead>
            <tbody>{t.facts.map((f, i) => (
              <tr key={f.fact} className="border-t border-border align-top">
                <td className="py-1.5 pr-3"><span className={`mr-1 rounded px-1 font-semibold text-foreground ${tone(i)}`}>{i + 1}</span>{f.fact}</td>
                <td className="max-w-xs py-1.5 pr-3">{f.patterns.map((p) => <code key={p} className="mb-0.5 mr-1 inline-block break-all rounded bg-muted px-1 text-[11px]">{p}</code>)}</td>
                <td className="py-1.5 pr-3">{f.holders} of {t.library.toLocaleString()} chunks hold it. {f.best_position === null ? "" : f.found ? `Search ranked the best one number ${f.best_position}.` : `Search ranked the best one number ${f.best_position}, outside the top ${t.k}, so the model never saw it.`}</td>
                {[f.found, f.stated].map((v, j) => <td key={j} className={`py-1.5 pr-3 font-semibold ${v ? "text-success" : "text-destructive"}`}>{v ? "Yes" : "No"}</td>)}
              </tr>))}</tbody>
          </table>
        </Panel>
      </Step>

      <Step n={2} title={`Search picks ${t.k} chunks`}>
        <p className="mb-1">Two searches each rank all {t.library.toLocaleString()} chunks: one by keyword, one by meaning. The final score is 1 ÷ ({t.rrf_k} + keyword rank) + 1 ÷ ({t.rrf_k} + meaning rank). The best 30 are then scored again by how much of the question each one covers, and the highest {t.k} go to the model. A chunk is <b>useful</b> when it holds at least one of the facts above. Click a chunk to read it, with the matching words highlighted.</p>
        <Panel>
          <table className="w-full tabular-nums @max-mid:min-w-[34rem]">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1 pr-3 font-medium">Position</th><th className="py-1 pr-3 font-medium">Chunk</th><th className="py-1 pr-3 font-medium">Why it is here</th><th className="py-1 pr-3 font-medium">Useful?</th></tr></thead>
            <tbody>{t.chunks.map((c) => (
              <tr key={c.rank} className="border-t border-border align-top">
                <td className="py-1.5 pr-3">{c.rank}</td>
                <td className="py-1.5 pr-3">
                  <button onClick={() => setShown(shown === c.rank ? null : c.rank)} aria-expanded={shown === c.rank} className="break-all text-left font-mono text-[11px] text-info underline">{c.source} · {c.section}</button>
                  {shown === c.rank && <div className="mt-1"><Marked c={c} />{c.cut && <p className="mt-0.5 text-muted-foreground">The model reads only the first {t.read_chars.toLocaleString()} characters. This chunk is longer.</p>}</div>}
                </td>
                <td className="whitespace-nowrap py-1.5 pr-3">1÷({t.rrf_k}+{c.keyword_rank}) + 1÷({t.rrf_k}+{c.meaning_rank}) = {c.rrf.toFixed(4)}<div className="whitespace-normal text-muted-foreground">Place {c.fused_rank} before the second look. Covers {fmtPct(c.signals.coverage, 0)} of the question, re-rank score {c.rerank_score.toFixed(2)}.</div></td>
                <td className="py-1.5 pr-3">{c.gain ? <span className="font-semibold text-success">Yes: fact {c.facts.map((f) => f + 1).join(", ")}</span> : <span className="text-muted-foreground">No: holds none of the {t.facts.length} facts</span>}</td>
              </tr>))}</tbody>
          </table>
        </Panel>
      </Step>

      <Step n={3} title="Score the search">
        <Panel>
          <table className="w-full"><tbody>
            <Sum label="Recall" math={`${count(found, "fact")} found ÷ ${t.facts.length} needed`} result={fmtPct(t.scores.recall, 0)} />
            <Sum label="Precision" math={`${count(useful, "useful chunk")} ÷ ${t.k} retrieved`} result={fmtPct(t.scores.precision, 0)} />
            <Sum label="Hit rate" math={first ? "At least one useful chunk, so this question is a hit" : "No useful chunk, so this question is a miss"} result={first ? "1" : "0"} />
            <Sum label="MRR" math={first ? `First useful chunk is number ${first}: 1 ÷ ${first}` : "No useful chunk, so 0"} result={n2(t.scores.mrr)} />
            <Sum label="nDCG" math={`${n2(t.dcg)} for our order ÷ ${n2(t.ideal_dcg)} for the best order (worked out below)`} result={n2(t.scores.ndcg)} />
          </tbody></table>
        </Panel>
        <p className="mb-1 mt-2"><b>nDCG in detail.</b> A chunk is worth the number of facts it holds, divided by log₂(position + 1), so the same chunk is worth less further down. The best order takes the {t.k} chunks with the most facts from the whole library.</p>
        <div className="grid grid-cols-1 gap-2 @mid:grid-cols-2">
          <Panel>
            <div className="py-1 font-semibold text-foreground">Our order</div>
            {t.chunks.map((c) => <div key={c.rank} className={`tabular-nums ${c.gain ? "" : "text-muted-foreground"}`}>{c.rank}. {c.gain} {c.gain === 1 ? "fact" : "facts"} ÷ log₂({c.rank + 1}) = {c.gain} ÷ {n2(c.discount)} = {n2(c.value)}</div>)}
            <div className="py-1 font-semibold tabular-nums text-foreground">{adds(t.chunks)} = {n2(t.dcg)}</div>
          </Panel>
          <Panel>
            <div className="py-1 font-semibold text-foreground">Best possible order</div>
            {t.ideal.map((c, i) => <div key={i} className="tabular-nums">{i + 1}. {count(c.gain, "fact")} ÷ {n2(Math.log2(i + 2))} = {n2(c.value)} <span className="break-all text-muted-foreground">{c.source}, which search ranked {c.position}</span></div>)}
            <div className="py-1 font-semibold tabular-nums text-foreground">{adds(t.ideal)} = {n2(t.ideal_dcg)}</div>
          </Panel>
        </div>
      </Step>

      <Step n={4} title={`Check the answer, claim by claim`}>
        <p className="mb-1">The answer makes {t.claims.length} claims. Each was compared with the text the model was given.</p>
        <ol className="max-h-72 space-y-1 overflow-y-auto">{t.claims.map((c, i) => (
          <li key={i} className={`flex gap-2 rounded-md px-2 py-1 ring-1 ${c.backed ? "bg-card ring-border" : "bg-destructive-soft text-destructive ring-destructive/30"}`}>
            <span className="w-5 shrink-0 text-right tabular-nums text-muted-foreground">{i + 1}</span><span className="min-w-0 flex-1 break-words">{c.claim}{c.why && <span className="block"><b>Why not:</b> {c.why}</span>}</span><span className={`shrink-0 font-semibold ${c.backed ? "text-success" : ""}`}>{c.backed ? "Backed" : "Not backed"}</span>
          </li>))}</ol>
      </Step>

      <Step n={5} title="Score the answer">
        <Panel>
          <table className="w-full"><tbody>
            <Sum label="Faithfulness" math={`${ok} backed claims ÷ ${t.claims.length} claims`} result={fmtPct(ok / t.claims.length, 0)} />
            <Sum label="Groundedness" math={ok === t.claims.length ? "Every claim is backed, so this answer passes" : `${count(t.claims.length - ok, "claim")} not backed, so the whole answer fails`} result={ok === t.claims.length ? "1" : "0"} />
            <Sum label="Correctness" math={`${count(stated, "fact")} stated ÷ ${t.facts.length} needed`} result={fmtPct(stated / t.facts.length, 0)} />
            <Sum label="Answer relevance" math={q.scores.relevance ? "It addresses the question" : "It does not address the question"} result={q.scores.relevance ? "1" : "0"} />
            <Sum label="Citation accuracy" math={q.citations.length ? `${cited} valid citations ÷ ${q.citations.length} in the answer` : "The answer has no citations, so there is nothing to score"} result={q.citations.length ? fmtPct(cited / q.citations.length, 0) : "–"} />
            <Sum label="Time and cost" math={`Read from the recorded run: ${(q.latency_ms / 1000).toFixed(2)} s and $${q.usd.toFixed(4)}`} result="" />
          </tbody></table>
        </Panel>
      </Step>

      <Step n={6} title="Add it to the overall scores">
        <p>This question adds {found} of {t.facts.length} facts to overall recall, {useful} of {t.k} chunks to precision, {ok} of {t.claims.length} claims to faithfulness and {stated} of {t.facts.length} facts to correctness. Its MRR ({n2(t.scores.mrr)}) and nDCG ({n2(t.scores.ndcg)}) are averaged with the other questions.</p>
      </Step>
    </div>
  );
}

/** A new Ask answer: the four scores it can have, worked out, and why it cannot have the others. */
export function LiveMath({ a }: { a: RagLiveAnswer }) {
  const [evidence, setEvidence] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    api.ragLiveOne(a.id).then((x) => { if (live) setEvidence(x.evidence ?? null); }).catch(() => { if (live) setEvidence(null); });
    return () => { live = false; };
  }, [a.id]);
  if (!a.judge) return null;
  const { faithfulness: f, citation_accuracy: c } = a.scores;
  return (
    <div className="space-y-3">
      <Panel>
        <table className="w-full"><tbody>
          <Sum label="Faithfulness" math={f.den ? `${f.num} backed claims ÷ ${f.den} claims` : "The answer makes no claims, so there is nothing to score"} result={f.den ? fmtPct(f.num / f.den, 0) : "–"} />
          <Sum label="Groundedness" math={!f.den ? "No claims, so there is nothing to score" : f.num === f.den ? "Every claim is backed, so this answer passes" : `${f.den - f.num} of ${f.den} claims not backed, so the whole answer fails`} result={!f.den ? "–" : f.num === f.den ? "1" : "0"} />
          <Sum label="Answer relevance" math={a.judge.declined ? "It said it could not answer, so it is left out" : a.judge.answers_question ? "The judge says it addresses the question" : "The judge says it does not address the question"} result={a.judge.declined ? "–" : a.judge.answers_question ? "1" : "0"} />
          <Sum label="Citation accuracy" math={c.den ? `${c.num} citations point to text it was given ÷ ${c.den} citations` : "No citations, so there is nothing to score"} result={c.den ? fmtPct(c.num / c.den, 0) : "–"} />
          <Sum label="Not possible here" math="Recall, precision, hit rate, MRR, nDCG and correctness all need a list of expected facts. Nobody has written one for a new question." result="–" />
        </tbody></table>
      </Panel>
      <div>
        <div className="mb-1 font-semibold text-foreground">The text the judge compared it with</div>
        {evidence === undefined ? <Skeleton className="h-16" label="Loading…" /> : evidence
          ? <div className="max-h-72 overflow-y-auto [overflow-wrap:anywhere] whitespace-pre-wrap break-words rounded bg-card p-2 font-mono text-[11px] leading-snug ring-1 ring-border">{evidence}</div>
          : <p>Not stored for this answer.</p>}
      </div>
    </div>
  );
}
