"use client";

// One call made inside a step of a trace: LLM, SQL, search, rules, checks, score or cache lookup.

import { useState } from "react";
import { fmtPct, fmtUsd } from "@/lib/api";
import { RULE } from "@/lib/traceSteps";
import type { RunCall, RunCandidate, RunLLMCall, RunLookupCall, RunMathCall, RunRulesCall, RunSearchCall, RunSqlCall } from "@/lib/types";

const PRE = "max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md p-2.5 font-mono text-[11px] leading-relaxed";
export const asText = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v, null, 2));

export function Fold({ title, note, open: initial = false, children }: { title: string; note?: string; open?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(initial);
  return (
    <div>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="text-left text-xs font-semibold text-info hover:underline">
        {open ? "▾" : "▸"} {title}{note && <span className="ml-1.5 font-normal text-muted-foreground">{note}</span>}
      </button>
      {open && <div className="mt-1">{children}</div>}
    </div>
  );
}

function Box({ title, note, bad, children }: { title: string; note?: React.ReactNode; bad?: boolean; children: React.ReactNode }) {
  return (
    <div className={`rounded-lg bg-card p-3 ring-1 ${bad ? "ring-destructive/30" : "ring-border"}`}>
      <div className="mb-1.5 text-xs text-muted-foreground"><b className="text-foreground">{title}</b>{note && <span className="ml-2 tabular-nums">{note}</span>}</div>
      <div className="space-y-1.5 text-xs leading-relaxed text-foreground">{children}</div>
    </div>
  );
}

export function Grid({ columns, rows }: { columns: string[]; rows: unknown[][] }) {
  return (
    <div className="scroll-x max-h-72 overflow-y-auto rounded-md ring-1 ring-border">
      <table className="w-full text-[11px] tabular-nums">
        <thead className="sticky top-0 bg-muted text-left text-muted-foreground"><tr>{columns.map((c, i) => <th key={i} className="px-2 py-1 font-semibold">{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={i} className="border-t border-border">{Array.isArray(r) ? r.map((v, j) => <td key={j} className="max-w-xs truncate px-2 py-1" title={asText(v ?? "")}>{v === null || v === undefined ? "—" : asText(v)}</td>)
            : <td colSpan={columns.length} className="px-2 py-1 text-muted-foreground">{String(r)}</td>}</tr>))}
        </tbody>
      </table>
    </div>
  );
}

function LLM({ c }: { c: RunLLMCall }) {
  const p = c.cost?.price_per_million;
  const ms = c.usage?.latency_ms;
  return (
    <Box title={`Claude call: ${c.cost?.label ?? c.model}`} bad={!!c.error}
      note={[ms ? `${(ms / 1000).toFixed(1)} s` : null, c.max_tokens ? `up to ${c.max_tokens.toLocaleString()} output tokens` : null, c.streamed ? "streamed word by word" : null].filter(Boolean).join(" · ")}>
      <Fold title="Sent: the rules (system prompt)" note={`${c.system.length.toLocaleString()} characters`}><pre className={`${PRE} bg-foreground text-background`}>{c.system}</pre></Fold>
      <Fold title="Sent: the material and the question (user prompt)" note={`${c.user.length.toLocaleString()} characters`}><pre className={`${PRE} bg-foreground text-background`}>{c.user}</pre></Fold>
      {!!c.output_schema && <Fold title="Sent: the form it must fill in (JSON schema)"><pre className={`${PRE} bg-foreground text-background`}>{asText(c.output_schema)}</pre></Fold>}
      {c.error ? <p className="font-medium text-destructive">Failed: {c.error}</p>
        : <Fold title="Got back" open><pre className={`${PRE} bg-muted text-foreground ring-1 ring-border`}>{asText(c.output)}</pre></Fold>}
      {c.usage?.stop_reason && c.usage.stop_reason !== "end_turn" && <p className="text-warning">It stopped early: {c.usage.stop_reason}.</p>}
      {c.cost && p && (
        <p className="tabular-nums"><b>Cost:</b> {c.cost.input_tokens.toLocaleString()} tokens in × ${p.input} per million + {c.cost.output_tokens.toLocaleString()} tokens out × ${p.output} per million = <b>${c.cost.usd?.toFixed(6)}</b>
          {c.cost.tokens_estimated && " (tokens estimated from the text length)"}</p>)}
      {!c.cost && c.usd !== undefined && c.usd !== null && <p><b>Cost:</b> {fmtUsd(c.usd)}</p>}
    </Box>
  );
}

function Sql({ c }: { c: RunSqlCall }) {
  return (
    <Box title={/^\s*(select|with)\b/i.test(c.sql) ? "Database read" : "Database write"} note={`${c.ms} ms${c.row_count !== null ? ` · ${c.row_count.toLocaleString()} ${c.row_count === 1 ? "row" : "rows"}` : ""}`}>
      <Fold title="SQL" note={c.sql.replace(/\s+/g, " ").trim().slice(0, 90)}><pre className={`${PRE} bg-foreground text-background`}>{c.sql.trim()}</pre>
        {c.params.length > 0 && <p className="mt-1 break-words"><b>Values for the ? marks:</b> {c.params.map((x) => asText(x).slice(0, 120)).join(" · ")}</p>}</Fold>
      {c.columns && c.rows && c.rows.length > 0 && (
        <Fold title="Rows" note={c.row_count !== null && c.row_count > c.rows.length ? `first ${c.rows.length} of ${c.row_count.toLocaleString()}` : undefined}><Grid columns={c.columns} rows={c.rows} /></Fold>)}
    </Box>
  );
}

/** The arithmetic behind one chunk's place in the ranking. */
function Working({ c, x }: { c: RunSearchCall; x: RunCandidate }) {
  const one = (r: number) => 1 / (c.rrf_k + r);
  const times = Object.fromEntries(c.query_words.map((w) => [w.word, w.times]));
  const size = (1 - c.bm25_b + c.bm25_b * (x.words / c.average_words)).toFixed(3);
  return (
    <div className="space-y-2.5 rounded-md bg-violet-soft p-3 text-xs leading-relaxed ring-1 ring-violet/30">
      <div className="font-semibold text-violet [overflow-wrap:anywhere]">How “{x.title}” got place {x.rank}</div>
      <div>
        <b>1. Word score (BM25) = {x.bm25.toFixed(4)}, place {x.bm25_rank} of {c.searched.toLocaleString()}.</b> Each question word that is in the chunk adds points. Rare words add more, and long chunks are marked down.
        This chunk has {x.words} words and the average is {c.average_words}, so its length factor is 1 − {c.bm25_b} + {c.bm25_b} × {x.words} / {c.average_words} = {size}.
        {x.terms.length === 0 ? <p className="mt-1">None of the question’s words are in this chunk, so the score is 0.</p> : (
          <div className="mt-1.5"><Grid columns={["Word", "Times in chunk", "Rarity (IDF)", "Rarity × times × (k1 + 1) / (times + k1 × length factor)", "Points"]}
            rows={[...x.terms.map((t) => [t.word, t.count, t.idf, `${t.idf} × ${t.count} × ${c.bm25_k1 + 1} / (${t.count} + ${c.bm25_k1} × ${size})${times[t.word] > 1 ? ` × ${times[t.word]} (asked ${times[t.word]} times)` : ""}`, t.score.toFixed(4)]),
              ["Total", "", "", "", x.bm25.toFixed(4)]]} /></div>)}
      </div>
      <div>
        <b>2. Vector score (cosine) = {x.cosine.toFixed(4)}, place {x.semantic_rank}.</b> The question and the chunk are each turned into {c.dimensions} numbers (TF-IDF, then SVD).
        The score says how closely the two lists point the same way: 1 is the same direction, 0 is unrelated.
        {c.query_terms.length > 0 && <> The heaviest terms in the question are {c.query_terms.slice(0, 5).map((t) => `“${t.term}” (${t.weight})`).join(", ")}.</>}
      </div>
      <div className="tabular-nums">
        <b>3. Combined score (RRF)</b> uses only the two places: 1 / ({c.rrf_k} + {x.bm25_rank}) + 1 / ({c.rrf_k} + {x.semantic_rank}) = {one(x.bm25_rank).toFixed(6)} + {one(x.semantic_rank).toFixed(6)} = <b>{x.rrf.toFixed(6)}</b>
      </div>
      {x.signals && x.rerank_score !== undefined && (
        <div>
          <b>4. Reranking = {x.rerank_score.toFixed(3)}, from place {x.fused_rank} to {x.rank}.</b> The best {c.reranked} results are scored again with the whole question in view.
          It covers {fmtPct(x.signals.coverage, 0)} of the question, counting rare words more, and {fmtPct(x.signals.heading, 0)} in its title. It is {x.signals.guide ? "a written guide, which adds a little" : "code, so it gets no guide bonus"}{x.signals.short ? ", and it is very short, which counts against it" : ""}.
        </div>
      )}
      <div>{x.chosen ? `It is in the top ${c.k}, so it goes into Claude’s prompt.` : `Only the top ${c.k} are kept, so Claude never sees this one.`}</div>
    </div>
  );
}

function Search({ c }: { c: RunSearchCall }) {
  const [sel, setSel] = useState(1);
  const x = c.candidates.find((y) => y.rank === sel) ?? c.candidates[0];
  return (
    <Box title={`Search over ${c.searched.toLocaleString()} chunks`} note={`keeps the best ${c.k}`}>
      <p><b>Searched for:</b> {c.query}</p>
      <p>Select a row to see how its scores were worked out. The grey rows just missed the cut.</p>
      <div className="scroll-x rounded-md ring-1 ring-border">
        <table className="w-full text-[11px] tabular-nums">
          <thead className="bg-muted text-left text-muted-foreground"><tr>{["Place", "Chunk", "Word score", "Word place", "Vector score", "Vector place", "Combined", ...(c.reranked ? ["Before reranking"] : [])].map((h) => <th key={h} className="whitespace-nowrap px-2 py-1 font-semibold">{h}</th>)}</tr></thead>
          <tbody>{c.candidates.map((y) => (
            <tr key={y.id} className={`border-t border-border ${y.rank === x?.rank ? "bg-violet-soft" : ""} ${y.chosen ? "" : "text-muted-foreground"}`}>
              <td className="px-2 py-1">{y.rank}</td>
              <td className="px-2 py-1"><button type="button" onClick={() => setSel(y.rank)} aria-pressed={y.rank === x?.rank} className={`break-words text-left hover:underline ${y.chosen ? "font-medium text-info" : ""}`}>{y.title}</button></td>
              <td className="px-2 py-1">{y.bm25.toFixed(2)}</td><td className="px-2 py-1">{y.bm25_rank}</td><td className="px-2 py-1">{y.cosine.toFixed(3)}</td><td className="px-2 py-1">{y.semantic_rank}</td><td className="px-2 py-1">{y.rrf.toFixed(5)}</td>{!!c.reranked && <td className="px-2 py-1">{y.fused_rank}</td>}
            </tr>))}</tbody>
        </table>
      </div>
      {x && <Working c={c} x={x} />}
    </Box>
  );
}

function Rules({ c }: { c: RunRulesCall }) {
  const hit = c.checks.filter((x) => x.matched !== null);
  return (
    <Box title={c.name} note={`${c.checks.length} patterns checked, ${hit.length} matched${c.version ? ` · version ${c.version}` : ""}`}>
      {hit.map((x, i) => <p key={i} className="font-medium text-warning">Matched “{x.matched}”: {RULE[x.rule] ?? x.rule}</p>)}
      <Fold title="Every pattern"><Grid columns={["Looks for", "Pattern (regular expression)", "Matched"]} rows={c.checks.map((x) => [RULE[x.rule] ?? x.rule, x.pattern, x.matched ?? "no"])} /></Fold>
    </Box>
  );
}

function Maths({ c }: { c: RunMathCall }) {
  return (
    <Box title={c.name}>
      <p>{c.formula}</p><p className="font-mono text-foreground">{c.working}</p>
      {Object.entries(c.parts).map(([k, v]) => <p key={k} className="break-words"><b className="capitalize">{k}:</b> {v.length ? v.join(", ") : "none"}</p>)}
    </Box>
  );
}

function Lookup({ c }: { c: RunLookupCall }) {
  if (!c.candidates)
    return (
      <Box title="1. Exactly the same question?" note={c.found ? "yes" : "no"}>
        <p><b>Question, tidied:</b> {c.normalised}</p>
        <p><b>Key:</b> <span className="font-mono">{c.key}</span>. This is a hash of the tidied question, the backend and the version of the documents, prompts and models, so changing any of them gives a new key.</p>
        <p>{c.stored_answers} stored {c.stored_answers === 1 ? "answer" : "answers"} to look through.</p>
      </Box>
    );
  return (
    <Box title="2. The same meaning in other words?" note={`${c.compared} stored questions compared`}>
      <p>A stored question must score at least {c.min_similarity} for closeness. Then the words that decide the answer must be the same on both sides.</p>
      <p><b>Deciding words in this question:</b> {c.key_words?.join(", ") || "none"}</p>
      {c.candidates.length === 0 ? <p>No stored question was close enough.</p> : (
        <Grid columns={["Stored question", "Closeness", "Only in the new one", "Only in the stored one", "Same question?"]}
          rows={c.candidates.map((x) => [x.question, x.similarity, x.only_new.join(", ") || "—", x.only_stored.join(", ") || "—", x.same ? "Yes, reuse it" : "No"])} />)}
    </Box>
  );
}

export function Call({ c }: { c: RunCall }) {
  switch (c.kind) {
    case "llm": return <LLM c={c} />;
    case "sql": return <Sql c={c} />;
    case "search": return <Search c={c} />;
    case "rules": return <Rules c={c} />;
    case "math": return <Maths c={c} />;
    case "lookup": return <Lookup c={c} />;
    case "checks": return (
      <Box title={c.name} bad={c.checks.some((x) => !x.ok)}>
        {c.checks.map((x) => <p key={x.check} className={x.ok ? "text-success" : "font-medium text-destructive"}>{x.ok ? "✓ Passed" : "✗ Failed"}: {x.check}</p>)}
      </Box>);
    default: return <pre className={`${PRE} bg-muted`}>{asText(c)}</pre>; // a newer API can record a kind this page does not know
  }
}
