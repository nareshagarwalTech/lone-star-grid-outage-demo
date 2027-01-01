"use client";

import Link from "next/link";
import { useState } from "react";
import { Call } from "@/components/trace/Calls";
import { Card, ErrorBox, LearnNote, Refreshing, Skeleton } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import { SEARCH_EXAMPLES, searchApi, type Comparison, type SearchResult } from "@/lib/insideSearch";
import type { RunCall } from "@/lib/types";
import { AskForm, Bars, Facts, Mono, Origin, Sub, VectorBars, useLoad } from "./parts";

const LIVE = <Origin>Live from the server</Origin>;

function Question({ d }: { d: SearchResult }) {
  const words = d.ranking.query_words;
  return (
    <div className="space-y-6">
      <div>
        <Sub>For the word search: which words, and how rare they are</Sub>
        <p className="mb-3 text-sm text-foreground">A word found in few of the {fmtNum(d.ranking.searched)} chunks counts for more.</p>
        <div className="scroll-x"><table className="w-full text-left text-sm tabular-nums text-foreground">
          <thead className="text-xs text-muted-foreground"><tr><th className="py-1 pr-4 font-medium">Word</th><th className="py-1 pr-4 text-right font-medium">Chunks with it</th><th className="py-1 text-right font-medium">Weight</th></tr></thead>
          <tbody>{words.map((w) => <tr key={w.word} className="border-t border-border"><th className="py-1.5 pr-4 font-semibold text-foreground">{w.word}</th><td className="py-1.5 pr-4 text-right">{fmtNum(w.documents)}</td><td className="py-1.5 text-right">{w.idf.toFixed(2)}</td></tr>)}</tbody>
        </table></div>
      </div>
      <div>
        <Sub>For the vector search: {d.ranking.dimensions} numbers</Sub>
        <p className="mb-3 text-sm text-foreground">They are made from the words of the question, the same way as for the chunks. Texts that use the same words, or words that often appear together, get similar numbers.</p>
        {d.vector ? <VectorBars vector={d.vector} label="Vector of the question" /> : <p className="text-sm text-foreground">None of these words are in the index, so there is no vector.</p>}
      </div>
    </div>
  );
}

/** Two vectors, and the multiplication that turns them into one closeness. */
export function PairMath({ d }: { d: Comparison }) {
  if (!d.question) return <p className="text-sm text-foreground">The question has no vector to compare.</p>;
  return (
    <div className="space-y-6">
      <div className="grid gap-6 @wide:grid-cols-2">
        <div><Sub>The question</Sub><VectorBars vector={d.question} label="Vector of the question" /></div>
        <div><Sub>The chunk</Sub><VectorBars vector={d.chunk} label={`Vector of ${d.chunk_id}`} /></div>
      </div>
      <p className="text-sm text-foreground">Closeness (cosine): <b className="text-lg tabular-nums text-foreground">{d.cosine.toFixed(4)}</b>. Each number of the question is multiplied by the chunk’s number in the same position, and the results are added up.</p>
      <div className="scroll-x"><table className="w-full text-right text-sm tabular-nums text-foreground">
        <thead className="text-xs text-muted-foreground"><tr><th className="py-1 pr-4 text-left font-medium">Position</th><th className="py-1 pr-4 font-medium">Question</th><th className="py-1 pr-4 font-medium">Chunk</th><th className="py-1 font-medium">Multiplied</th></tr></thead>
        <tbody>
          {d.top.map((t) => <tr key={t.position} className="border-t border-border"><td className="py-1.5 pr-4 text-left">{t.position}</td><td className="py-1.5 pr-4">{t.question.toFixed(4)}</td><td className="py-1.5 pr-4">{t.chunk.toFixed(4)}</td><td className="py-1.5">{t.product.toFixed(4)}</td></tr>)}
          <tr className="border-t border-border"><td className="py-1.5 text-left" colSpan={3}>The other {d.chunk.length - d.top.length} positions</td><td className="py-1.5">{d.rest.toFixed(4)}</td></tr>
          <tr className="border-t border-input font-semibold text-foreground"><td className="py-1.5 text-left" colSpan={3}>Total</td><td className="py-1.5">{d.cosine.toFixed(4)}</td></tr>
        </tbody>
      </table></div>
    </div>
  );
}

function Compare({ d }: { d: SearchResult }) {
  const ids = [...d.ranking.candidates.map((c) => c.id), ...(d.expected ? [d.expected.id] : [])];
  const [picked, setPicked] = useState<string | null>(null);
  const id = picked && ids.includes(picked) ? picked : d.expected?.id ?? ids[0];
  const c = useLoad(() => searchApi.compare(d.question, id), `${d.question}|${id}`);
  return (
    <>
      <label className="block text-sm text-foreground">Chunk
        <select value={id} onChange={(e) => setPicked(e.target.value)} className="mt-1 block w-full rounded-md border border-border bg-card px-2 py-2 text-sm text-foreground @xl:w-auto">
          {ids.map((x) => <option key={x} value={x}>{x}{x === d.expected?.id ? " (holds the answer)" : ""}</option>)}
        </select>
      </label>
      <div className="mt-4">
        {c.err ? <ErrorBox error={c.err} onRetry={c.retry} /> : !c.data ? <Skeleton className="h-72" label="Comparing…" /> : (
          <Refreshing active={c.loading} label="Comparing…">
            <PairMath d={c.data} />
          </Refreshing>)}
      </div>
    </>
  );
}

function Missed({ e, searched }: { e: NonNullable<SearchResult["expected"]>; searched: number }) {
  return (
    <div className="mb-4 rounded-lg bg-destructive-soft p-4 text-sm text-foreground ring-1 ring-destructive/30">
      <b className="block text-foreground">Search misses the rule that answers this.</b>
      <p className="mt-1"><Mono>{e.id}</Mono> says that all database writes wait behind one lock. It is number {fmtNum(e.bm25_rank)} of {fmtNum(searched)} in the word search and number {fmtNum(e.semantic_rank)} in the vector search, so it is not sent to Claude.</p>
      <p className="mt-1">The question and the rule use different words. The chunk has “{e.words_found.join("”, “")}” but not “{e.words_missing.join("”, “")}”. <Link href="/inside?layer=vectors&step=miss" className="text-info underline">See the same question with a neural model</Link>.</p>
    </div>
  );
}

function Places({ d }: { d: SearchResult }) {
  const r = d.ranking;
  const th = "py-1 pr-3 text-right font-medium", td = "py-2 pr-3 text-right align-top";
  return (
    <>
      {d.expected && <Missed e={d.expected} searched={r.searched} />}
      <Facts items={[["Chunks compared", fmtNum(r.searched)], ["Reranked", fmtNum(r.reranked ?? 0)], ["Sent to Claude", fmtNum(r.k)], ["Time on the server", `${Math.round(d.ms)} ms`]]} />
      <p className="mt-4 text-sm text-foreground">The place of each chunk in every list, where 1 is best:</p>
      <div className="scroll-x mt-1"><table className="w-full text-left text-sm tabular-nums text-foreground">
        <thead className="text-xs text-muted-foreground"><tr><th className="py-1 pr-3 font-medium">Chunk</th><th className={th}>Word search</th><th className={th}>Vector search</th><th className={th}>Merged</th><th className={th}>Final</th></tr></thead>
        <tbody>{r.candidates.map((c) => (
          <tr key={c.id} className={`border-t border-border ${c.chosen ? "bg-success-soft" : ""}`}>
            <th className="py-2 pr-3 font-normal"><span className="block font-semibold text-foreground [overflow-wrap:anywhere]">{c.id}</span><span className="text-xs text-muted-foreground">{c.section}</span></th>
            <td className={td}>{c.bm25_rank}</td><td className={td}>{c.semantic_rank}</td><td className={td}>{c.fused_rank}</td>
            <td className={`${td} font-semibold text-foreground`}>{c.rank}{c.chosen && <span className="block text-xs font-medium text-success">Sent</span>}</td>
          </tr>))}</tbody>
      </table></div>
      <LearnNote title="Why there are four places" className="mt-4">
        <p>The two searches give scores on different scales, so the scores can’t be added. Merging uses the places only: 1 / ({r.rrf_k} + place) from each list, added together.</p>
        <p className="mt-1">Merging is quick but never looks at the question and the chunk together. Reranking does, for the best {d.pool}.</p>
      </LearnNote>
    </>
  );
}

const SIGNAL: Record<string, string> = {
  fused: "Merged score", coverage: "How much of the question the chunk covers", heading: "The same, for its title only", guide: "It is a written guide, not code", short: "It is very short",
};

function Reranking({ d }: { d: SearchResult }) {
  const [at, setAt] = useState(0);
  const again = d.ranking.candidates.filter((c) => c.signals);
  const c = again[Math.min(at, again.length - 1)];
  if (!c?.signals) return null;
  return (
    <>
      <label className="block text-sm text-foreground">Chunk
        <select value={Math.min(at, again.length - 1)} onChange={(e) => setAt(Number(e.target.value))} className="mt-1 block w-full rounded-md border border-border bg-card px-2 py-2 text-sm text-foreground @xl:w-auto">
          {again.map((x, i) => <option key={x.id} value={i}>{x.rank}. {x.id}</option>)}
        </select>
      </label>
      <div className="scroll-x mt-4"><table className="w-full text-right text-sm tabular-nums text-foreground">
        <thead className="text-xs text-muted-foreground"><tr><th className="py-1 pr-4 text-left font-medium">Signal</th><th className="py-1 pr-4 font-medium">Value</th><th className="py-1 pr-4 font-medium">Weight</th><th className="py-1 font-medium">Points</th></tr></thead>
        <tbody>
          {Object.entries(c.signals).map(([k, v]) => <tr key={k} className="border-t border-border"><td className="py-1.5 pr-4 text-left">{SIGNAL[k] ?? k}</td><td className="py-1.5 pr-4">{v.toFixed(3)}</td><td className="py-1.5 pr-4">× {d.weights[k]}</td><td className="py-1.5">{(v * d.weights[k]).toFixed(3)}</td></tr>)}
          <tr className="border-t border-input font-semibold text-foreground"><td className="py-1.5 text-left" colSpan={3}>Final score</td><td className="py-1.5">{c.rerank_score?.toFixed(3)}</td></tr>
        </tbody>
      </table></div>
      <p className="mt-3 text-sm text-foreground">{c.fused_rank === c.rank ? `It stays at place ${c.rank}.` : `It moves from place ${c.fused_rank} to place ${c.rank}.`} The weights were chosen on a set of test questions and checked on another set.</p>
      <div className="mt-6"><Sub>Final scores</Sub><Bars rows={again.map((x) => ({ id: x.id, label: `${x.rank}. ${x.id}`, value: Math.max(0, x.rerank_score ?? 0) }))} /></div>
    </>
  );
}

export function Search() {
  const [text, setText] = useState(SEARCH_EXAMPLES[0].question);
  const [asked, setAsked] = useState(text);
  const { data: d, loading, err, retry } = useLoad(() => searchApi.search(asked), asked);
  const wait = err ? <ErrorBox error={err} onRetry={retry} /> : <Skeleton className="h-48" label="Searching…" />;
  const show = (body: (d: SearchResult) => React.ReactNode) => (err || !d ? wait : <Refreshing active={loading} label="Searching…">{body(d)}</Refreshing>);
  return (
    <div className="space-y-4">
      <Card title="1. Ask a question" subtitle="It is searched the way Ask searches. Claude is not called, so it costs nothing. “DQ” in the first example is short for data quality." right={LIVE}>
        <AskForm value={text} onChange={setText} onAsk={(q) => setAsked(q.trim())} busy={loading} action="Search" examples={SEARCH_EXAMPLES} />
      </Card>
      <Card title="2. Which chunks win" subtitle="Two searches run side by side. Their lists are merged, and the best are reranked." right={LIVE}>{show((x) => <Places d={x} />)}</Card>
      {!err && <>
        <Card title="3. The question in the form each search needs" right={LIVE}>{show((x) => <Question d={x} />)}</Card>
        <Card title="4. Two vectors side by side" right={LIVE}>{show((x) => <Compare key={x.question} d={x} />)}</Card>
        <Card title="5. Reranking" subtitle="Five signals, each with a fixed weight." right={LIVE}>{show((x) => <Reranking key={x.question} d={x} />)}</Card>
        <Card title="6. Every score, worked out" right={LIVE}>{show((x) => <Call c={x.ranking as RunCall} />)}</Card>
      </>}
    </div>
  );
}
