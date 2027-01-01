"use client";

// Ask Lone Star Grid chat: used by the floating panel (AskWidget) and the /ask page.

import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CacheBadge, CacheLine } from "@/components/AnswerCache";
import { AnswerQuality } from "@/components/LiveQuality";
import { Button, ErrorBox, InfoTip, LearnNote, Hint, Term, fmtElapsed, useElapsed } from "@/components/ui";
import { api, fmtUsd, type AskOrder, type AskSources } from "@/lib/api";
import { openTrace, setRunOnScreen } from "@/lib/hood";
import type { AssistantAnswer, AssistantHit, AssistantStatus, AssistantStep, LLMCallCost, SqlTable } from "@/lib/types";

type Turn = { role: "user" | "assistant"; content: string; meta?: AssistantAnswer; steps?: AssistantStep[] };

export const SUGGESTED = [
  "How does Storm Mode avoid data leakage?",
  "How many vegetation outages were there last summer, by zone?",
  "How does the human approval work in the LangGraph agents?",
  "Which zones had the worst SAIDI (average outage minutes per customer) in the last 12 months?",
  "How does the DQ gate stop a bad load from reaching Gold?",
  "What are the non-negotiable architecture rules?",
  "Which Databricks resources bill while idle and how do I tear them down?",
  "How are agents versioned and promoted in Unity Catalog?",
];

const BACKEND_LABEL: Record<AssistantAnswer["backend"], { text: string; tone: string }> = {
  databricks: { text: "Databricks agent", tone: "bg-orange-soft text-orange ring-orange/30" },
  local: { text: "API hybrid RAG", tone: "bg-info-soft text-info ring-info/30" },
  guardrail: { text: "Refused by guardrail", tone: "bg-destructive-soft text-destructive ring-destructive/30" },
};

const CITE = /\[([\w./-]+\.(?:md|py|ts|tsx|ya?ml|sql|sh))(?: § ([^\]]+))?\]|\[live: (\w+)\]/g;

/** One numbered source of an answer: a doc chunk, a live tool, or the SQL that produced the numbers. */
type Source = {
  n: number;
  key: string;
  kind: "doc" | "live" | "sql" | "retrieved";
  title: string;
  section?: string | null;
  verified?: boolean; retrieved?: boolean;
  inline: boolean;
  snippet?: string | null;
  sql?: string;
  tables?: string[];
};

const SQL_TOOLS = new Set(["sql", "ask_genie", "run_sql"]);

/** Tables a SQL statement reads (FROM/JOIN targets, minus CTE names). */
export function sqlTables(sql: string): string[] {
  const ctes = new Set<string>();
  for (const m of sql.matchAll(/(?:\bwith\s+(?:recursive\s+)?|,\s*)("?[\w]+"?)\s+as\s*\(/gi)) ctes.add(m[1].replace(/"/g, "").toLowerCase());
  const out: string[] = [];
  for (const m of sql.matchAll(/\b(?:from|join)\s+([\w."`]+)/gi)) {
    const t = m[1].replace(/["`]/g, "");
    if (/\b(?:extract|substring|trim|overlay)\s*\([^()]*$/i.test(sql.slice(0, m.index))) continue; // EXTRACT(year FROM x)
    if (!t || ctes.has(t.toLowerCase()) || /^(select|lateral|unnest)$/i.test(t)) continue;
    if (!out.includes(t)) out.push(t);
  }
  return out;
}

/** Number the citations in the order the answer uses them, then add the SQL and retrieved chunks it relied on. */
function buildSources(text: string, meta?: AssistantAnswer): { sources: Source[]; nums: Map<string, number> } {
  const sources: Source[] = [];
  const nums = new Map<string, number>();
  const hitBy = new Map<string, AssistantHit>((meta?.hits ?? []).map((h) => [h.citation, h]));
  const citeBy = new Map((meta?.citations ?? []).map((c) => [c.citation, c]));
  const add = (src: Omit<Source, "n">) => {
    const n = sources.length + 1;
    sources.push({ ...src, n });
    nums.set(src.key, n);
    return n;
  };
  for (const m of text.matchAll(new RegExp(CITE.source, "g"))) {
    const key = m[0];
    if (nums.has(key)) continue;
    const c = citeBy.get(key);
    if (m[3]) {
      const isSql = SQL_TOOLS.has(m[3]) && !!meta?.sql;
      add({
        key, kind: isSql ? "sql" : "live", inline: true, verified: c?.verified,
        title: isSql ? `${SQL_SOURCE[meta!.sql!.source] ?? meta!.sql!.source} query` : `Live tool: ${m[3]}`,
        sql: isSql ? meta!.sql!.query : undefined, tables: isSql ? sqlTables(meta!.sql!.query) : undefined,
        snippet: isSql ? undefined : c?.snippet,
      });
    } else {
      add({ key, kind: "doc", inline: true, title: m[1], section: m[2] ?? null, verified: c?.verified, retrieved: c?.retrieved,
        snippet: hitBy.get(key)?.text ?? c?.snippet ?? hitBy.get(key)?.snippet });
    }
  }
  if (meta?.sql && !sources.some((s) => s.kind === "sql")) {
    add({ key: "sql", kind: "sql", inline: false, verified: true,
      title: `${SQL_SOURCE[meta.sql.source] ?? meta.sql.source} query`, sql: meta.sql.query, tables: sqlTables(meta.sql.query) });
  }
  if (meta && meta.backend !== "guardrail" && !sources.some((s) => s.inline && s.kind === "doc") && !meta.sql) {
    for (const h of meta.hits.slice(0, 5)) {
      if (!nums.has(h.citation)) add({ key: h.citation, kind: "retrieved", inline: false, title: h.source_path, section: h.section, snippet: h.snippet });
    }
  }
  return { sources, nums };
}

const CiteCtx = createContext<{ nums: Map<string, number>; onCite?: (n: number) => void }>({ nums: new Map() });

/** Inline markdown: **bold**, `code` and [path § section] / [live: tool] citations as numbered markers. */
function Inline({ text }: { text: string }) {
  const { nums, onCite } = useContext(CiteCtx);
  const parts: React.ReactNode[] = [];
  const re = new RegExp(`${CITE.source}|\\*\\*([^*]+)\\*\\*|\`([^\`]+)\``, "g");
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1] || m[3]) {
      const n = nums.get(m[0]);
      const label = m[1] ? `${m[1]}${m[2] ? ` § ${m[2]}` : ""}` : `live: ${m[3]}`;
      parts.push(n ? (
        <sup key={i++}>
          <button type="button" data-inline onClick={() => onCite?.(n)} title={label} aria-label={`Source ${n}: ${label}`}
            className="relative mx-0.5 inline-block rounded bg-info-soft px-1 py-px pointer-coarse:mx-1 pointer-coarse:px-2 pointer-coarse:py-1 pointer-coarse:before:absolute pointer-coarse:before:-inset-2 pointer-coarse:before:content-[''] align-baseline text-[10px] font-semibold leading-none text-info ring-1 ring-info/30 hover:bg-info-soft/90">
            {n}
          </button>
        </sup>
      ) : (
        <span key={i++} title={label}
          className="mx-0.5 inline-block max-w-[18rem] truncate rounded bg-muted px-1.5 align-baseline text-[11px] font-medium text-muted-foreground ring-1 ring-border">
          {m[1] ? m[1].split("/").pop() : `live: ${m[3]}`}
        </span>
      ));
    } else if (m[4]) parts.push(<strong key={i++}>{m[4]}</strong>);
    else if (m[5]) parts.push(<code key={i++} className="rounded bg-muted px-1 text-[12px]">{m[5]}</code>);
    last = re.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

function Markdown({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="space-y-2 text-sm leading-relaxed text-foreground">
      {blocks.map((b, bi) => {
        const lines = b.split("\n");
        if (lines.every((l) => /^\s*([-*]|\d+\.)\s+/.test(l) || !l.trim())) {
          return (
            <ul key={bi} className="list-disc space-y-1 pl-5">
              {lines.filter((l) => l.trim()).map((l, li) => <li key={li}><Inline text={l.replace(/^\s*([-*]|\d+\.)\s+/, "")} /></li>)}
            </ul>
          );
        }
        const rows = lines.filter((l) => l.trim());
        if (rows.length >= 2 && rows.every((l) => l.trim().startsWith("|")) && /^\|?\s*:?-{2,}/.test(rows[1].trim())) {
          const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
          return (
            <div key={bi} className="scroll-x">
              <table className="w-full text-xs tabular-nums">
                <thead><tr className="border-b border-border text-left text-muted-foreground">{cells(rows[0]).map((c, ci) => <th key={ci} className="px-2 py-1 font-medium"><Inline text={c} /></th>)}</tr></thead>
                <tbody>{rows.slice(2).map((r, ri) => (
                  <tr key={ri} className="border-b border-border">{cells(r).map((c, ci) => <td key={ci} className="px-2 py-1"><Inline text={c} /></td>)}</tr>
                ))}</tbody>
              </table>
            </div>
          );
        }
        if (/^#{1,4}\s/.test(b)) return <div key={bi} className="font-semibold text-foreground"><Inline text={b.replace(/^#+\s/, "")} /></div>;
        if (b.trim() === "---") return <hr key={bi} className="border-border" />;
        return <p key={bi} className="whitespace-pre-line"><Inline text={b} /></p>;
      })}
    </div>
  );
}

const STEP_ICON: Record<AssistantStep["status"], { icon: string; tone: string }> = {
  running: { icon: "", tone: "text-info" },
  done: { icon: "✓", tone: "text-success" },
  failed: { icon: "✕", tone: "text-destructive" },
  blocked: { icon: "⛔", tone: "text-destructive" },
  skipped: { icon: "–", tone: "text-muted-foreground" },
  warning: { icon: "!", tone: "text-warning" },
};

/** One LLM call's estimated cost: model, tokens in/out and USD at list price. */
function CostChip({ c }: { c: LLMCallCost }) {
  const price = c.price_per_million ? `$${c.price_per_million.input}/M in, $${c.price_per_million.output}/M out` : "no price";
  const note = c.tokens_estimated ? " Tokens estimated from characters (the endpoint reported none)." : "";
  return (
    <div className="mt-1 inline-flex flex-wrap items-center gap-x-1.5 rounded-md bg-warning-soft px-1.5 py-0.5 text-[10px] text-warning ring-1 ring-warning/30"
      title={`${c.label} at ${price}. Estimated from list prices; not a bill.${note}`}>
      <span className="font-semibold">≈ {fmtUsd(c.usd)}</span>
      <span>{c.label}</span>
      <span className="tabular-nums">{c.input_tokens.toLocaleString()} in · {c.output_tokens.toLocaleString()} out{c.tokens_estimated ? " (est.)" : ""}</span>
    </div>
  );
}

/** A SQL statement and its result rows (text-to-SQL steps and answers). */
function SqlBlock({ sql, table, compact, max = 20 }: { sql?: string; table?: SqlTable; compact?: boolean; max?: number }) {
  return (
    <div className="mt-1 space-y-1">
      {sql && <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-foreground p-2 font-mono text-[10px] leading-snug text-background">{sql}</pre>}
      {table && table.columns.length > 0 && (
        <div className={`scroll-x overflow-y-auto rounded-md ring-1 ring-border ${compact ? "max-h-40" : "max-h-64"}`}>
          <table className="w-full text-[10px] tabular-nums">
            <thead className="sticky top-0 bg-muted text-left text-muted-foreground">
              <tr>{table.columns.map((c) => <th key={c} className="px-1.5 py-0.5 font-medium">{c}</th>)}</tr>
            </thead>
            <tbody>
              {table.rows.slice(0, max).map((r, i) => (
                <tr key={i} className="border-t border-border text-foreground">
                  {r.map((v, j) => <td key={j} className="px-1.5 py-0.5">{v === null || v === undefined ? "—" : String(v)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          {(table.row_count > max || table.truncated) && (
            <div className="bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
              Showing {Math.min(max, table.rows.length)} of {table.row_count}{table.truncated ? "+ (capped)" : ""} rows
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const SQL_SOURCE = { duckdb: "DuckDB (text-to-SQL)", genie: "Genie", uc_sql: "Unity Catalog SQL" } as const;

const stepCost = (steps: AssistantStep[]) => steps.reduce((n, s) => n + (s.data.llm?.usd ?? 0), 0);
const llmCount = (steps: AssistantStep[]) => steps.filter((s) => s.data.llm).length;

/** What happens behind the scenes for one question, step by step, as the API reports it. */
function Steps({ steps, live, compact }: { steps: AssistantStep[]; live: boolean; compact: boolean }) {
  const [open, setOpen] = useState(false);
  const show = live || open;
  const total = steps.reduce((n, s) => n + (s.ms ?? 0), 0);
  return (
    <div className="mb-2 rounded-lg bg-muted ring-1 ring-border">
      <button onClick={() => !live && setOpen(!open)} disabled={live}
        className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        <span>
          {live ? "Working behind the scenes…" : `Behind the scenes · ${steps.length} steps`}
          {llmCount(steps) > 0 && (
            <span className="ml-1.5 normal-case tracking-normal text-warning">
              · {llmCount(steps)} LLM call{llmCount(steps) > 1 ? "s" : ""} ≈ {fmtUsd(stepCost(steps))}{live ? " so far" : ""}
            </span>
          )}
        </span>
        {!live && <span className="font-normal normal-case tracking-normal">{show ? "Hide" : "Show"}</span>}
      </button>
      {show && (
        <ol className="space-y-1.5 border-t border-border px-2.5 py-2">
          {steps.map((st) => {
            const ic = STEP_ICON[st.status] ?? STEP_ICON.done;
            return (
              <li key={st.id} className="text-xs">
                <div className="flex items-start gap-2">
                  <span className={`mt-0.5 inline-flex w-4 shrink-0 justify-center ${ic.tone}`}>
                    {st.status === "running"
                      ? <span className="mt-0.5 h-2.5 w-2.5 animate-spin rounded-full border-2 border-info border-t-transparent" />
                      : ic.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className={`font-medium ${st.status === "running" ? "text-info" : "text-foreground"}`}>{st.label}</span>
                      {st.ms !== null && <span className="shrink-0 tabular-nums text-[10px] text-muted-foreground">{st.ms < 1000 ? `${st.ms} ms` : `${(st.ms / 1000).toFixed(1)} s`}</span>}
                    </div>
                    {st.detail && <div className="text-muted-foreground">{st.detail}</div>}
                    {st.data.llm && <CostChip c={st.data.llm} />}
                    {(st.data.sql || st.data.table) && <SqlBlock sql={st.data.sql} table={st.data.table} compact={compact} max={8} />}
                    {st.data.hits && st.data.hits.length > 0 && (
                      <div className="scroll-x"><table className="mt-1 w-full text-[10px] text-muted-foreground">
                        <thead><tr className="text-left text-muted-foreground"><th className="font-normal">chunk, best first</th><th className="font-normal"><Term k="BM25 rank">BM25</Term></th><th className="font-normal"><Term k="Semantic rank">semantic</Term></th><th className="font-normal"><Term k="RRF score">RRF</Term></th>{st.data.hits[0].fused_rank && <th className="font-normal"><Term k="Rank before" align="right">before re-rank</Term></th>}{st.data.hits[0].rank_before_claude && <th className="font-normal">before Claude</th>}</tr></thead>
                        <tbody>
                          {st.data.hits.map((h) => (
                            <tr key={h.citation}>
                              <td className={`truncate pr-2 ${compact ? "max-w-[11rem]" : "max-w-[24rem]"}`} title={h.citation}>{h.citation.slice(1, -1)}</td>
                              <td className="tabular-nums">#{h.bm25_rank}</td><td className="tabular-nums">#{h.semantic_rank}</td>
                              <td className="tabular-nums">{h.rrf_score.toFixed(4)}</td>
                              {h.fused_rank && <td className="tabular-nums">#{h.fused_rank}</td>}
                              {h.rank_before_claude && <td className="tabular-nums">#{h.rank_before_claude}</td>}
                            </tr>
                          ))}
                        </tbody>
                      </table></div>
                    )}
                    {st.data.citations && st.data.citations.length > 0 && (
                      <ul className="mt-1 space-y-0.5 text-[10px] text-muted-foreground">
                        {st.data.citations.map((c) => <li key={c} className="truncate" title={c}>{c.slice(1, -1)}</li>)}
                      </ul>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
          {!live && total > 0 && <li className="pl-6 text-[10px] text-muted-foreground">Timed steps total {(total / 1000).toFixed(1)} s</li>}
        </ol>
      )}
    </div>
  );
}

const KIND_TAG: Record<Source["kind"], { text: string; tone: string }> = {
  doc: { text: "doc", tone: "bg-muted text-muted-foreground" },
  live: { text: "live tool", tone: "bg-violet-soft text-violet" },
  sql: { text: "SQL", tone: "bg-primary-soft text-primary-soft-foreground" },
  retrieved: { text: "retrieved", tone: "bg-muted text-muted-foreground" },
};

/** Numbered sources under an answer; a row expands to the passage or the SQL it points to. */
function Sources({ a, sources, open, setOpen, idBase }:
  { a: AssistantAnswer; sources: Source[]; open: number | null; setOpen: (n: number | null) => void; idBase: string }) {
  const [showPassages, setShowPassages] = useState(false);
  if (a.backend === "guardrail") return null;
  const noClaude = a.model === "retrieval-only" || a.model === "query-result-only"; // the app answered with what it found
  const uncited = sources.length > 0 && sources.every((s) => !s.inline);
  return (
    <div className="mt-3 border-t border-border pt-2">
      <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        Sources{sources.length ? ` (${sources.length})` : ""}
      </div>
      {a.search_query && <div className="mb-1 text-[11px] text-muted-foreground">Searched for: “{a.search_query}”</div>}
      {sources.length === 0 && (
        <div className="text-xs text-warning">No sources were cited for this answer: treat it as unverified.</div>
      )}
      {uncited && sources.some((s) => s.kind === "retrieved") && (
        <div className="mb-1 text-[11px] text-warning">The answer cites no file inline; these are the passages it was given.</div>
      )}
      <ol className="space-y-1">
        {sources.map((s) => {
          const isOpen = open === s.n;
          const body = s.kind === "sql" || !!s.snippet;
          const tag = KIND_TAG[s.kind];
          return (
            <li key={s.key} id={`${idBase}-src-${s.n}`}
              className={`scroll-mt-4 rounded-lg text-xs ring-1 transition ${isOpen ? "bg-info-soft/60 ring-info/30" : "bg-muted ring-border"}`}>
              <button type="button" onClick={() => setOpen(isOpen ? null : s.n)} disabled={!body}
                className="flex w-full items-start gap-2 px-2 py-1.5 text-left disabled:cursor-default">
                <span className="mt-px grid h-4 min-w-4 shrink-0 place-items-center rounded bg-info-soft px-1 text-[10px] font-semibold text-info">{s.n}</span>
                <span className="min-w-0 flex-1">
                  <span className="break-all font-medium text-foreground">{s.title}</span>
                  {s.section && <span className="text-muted-foreground"> § {s.section}</span>}
                  {s.tables && s.tables.length > 0 && (
                    <span className="text-muted-foreground"> · tables: {s.tables.map((t) => <code key={t} className="mx-0.5 rounded bg-card px-1 text-[10px] ring-1 ring-border">{t}</code>)}</span>
                  )}
                </span>
                <span className={`shrink-0 rounded px-1 text-[10px] ${tag.tone}`}>{tag.text}</span>
                {s.verified !== undefined && (
                  <span className={`shrink-0 text-[10px] ${s.verified && s.retrieved !== false ? "text-success" : "text-warning"}`}
                    title={!s.verified ? "Not found in the index or the tools that ran" : s.retrieved === false ? "This passage exists, but search did not give it to Claude for this question"
                      : noClaude ? "Search or a tool returned this. Claude did not write this answer" : "This passage or tool result was given to Claude. Whether it supports the sentence is a separate check"}>
                    {!s.verified ? "? not found" : s.retrieved === false ? "exists, not retrieved" : noClaude ? "✓ found" : "✓ given to Claude"}
                  </span>
                )}
                {body && <span className="shrink-0 text-[10px] text-muted-foreground">{isOpen ? "▾" : "▸"}</span>}
              </button>
              {isOpen && (
                <div className="border-t border-border px-2 py-1.5">
                  {s.kind === "sql" && a.sql
                    ? <SqlBlock sql={a.sql.query} table={a.sql} max={50} />
                    : <div className="max-h-72 overflow-y-auto [overflow-wrap:anywhere] whitespace-pre-line text-muted-foreground">{s.snippet}</div>}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {a.hits.length > 0 && !uncited && (
        <button onClick={() => setShowPassages(!showPassages)} className="mt-2 text-xs font-medium text-muted-foreground hover:text-foreground">
          {showPassages ? "Hide" : "Show"} all retrieved passages ({a.hits.length})
        </button>
      )}
      {showPassages && (
        <div className="mt-2 space-y-1.5">
          {a.hits.map((h) => (
            <div key={h.chunk_id} className="rounded-lg bg-muted p-2 text-xs text-muted-foreground">
              <div className="mb-0.5 break-words font-medium text-foreground">{h.source_path} § {h.section}</div>
              <details>
                <summary className="cursor-pointer text-muted-foreground"><span className="line-clamp-2 whitespace-pre-line break-words">{h.snippet}</span></summary>
                <div className="mt-1 max-h-72 overflow-y-auto [overflow-wrap:anywhere] whitespace-pre-line rounded bg-card p-2 ring-1 ring-border">{h.text ?? h.snippet}</div>
              </details>
              <div className="mt-1 text-[10px] text-muted-foreground">
                BM25 #{h.bm25_rank} · semantic #{h.semantic_rank} · RRF {h.rrf_score.toFixed(4)}
                {h.fused_rank && h.rerank_score != null && ` · re-ranked from #${h.fused_rank} (score ${h.rerank_score.toFixed(2)}: covers ${Math.round((h.signals?.coverage ?? 0) * 100)}% of the question)`}
                {h.rank_before_claude && ` · Claude moved it from #${h.rank_before_claude}`}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** An answer's text with numbered citation markers wired to its Sources list. */
function Answer({ text, meta, live = false }: { text: string; meta?: AssistantAnswer; live?: boolean }) {
  const idBase = useId().replace(/:/g, "");
  const [open, setOpen] = useState<number | null>(null);
  const { sources, nums } = useMemo(() => buildSources(text, meta), [text, meta]);
  const onCite = (n: number) => {
    const s = sources.find((x) => x.n === n);
    if (s && (s.snippet || s.kind === "sql")) setOpen(n);
    requestAnimationFrame(() => document.getElementById(`${idBase}-src-${n}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  };
  return (
    <CiteCtx.Provider value={{ nums, onCite: live ? undefined : onCite }}>
      <Markdown text={text} />
      {meta && <Sources a={meta} sources={sources} open={open} setOpen={setOpen} idBase={idBase} />}
    </CiteCtx.Provider>
  );
}

const STORE = "lsg-ask-turns";

/** The question being answered. Kept outside the component, so opening another page does not lose it. */
type Running = { live: { steps: AssistantStep[]; text: string; stop: AbortController } | null; error: string | null };
const IDLE: Running = { live: null, error: null };
let running: Running = IDLE;
function setRunning(r: Running) {
  running = r;
  window.dispatchEvent(new Event("lsg-ask-sync"));
}

/** Empty the chat and stop the answer in progress (the Clear button and Reset Demo). */
export function clearAsk() {
  running.live?.stop.abort();
  mem = "[]";
  try { sessionStorage.removeItem(STORE); } catch { /* ignore */ }
  setRunning(IDLE);
}

/** Shared conversation (sessionStorage) so the floating panel and the /ask page show the same chat. */
const EMPTY: Turn[] = [];
let cache: { raw: string; val: Turn[] } = { raw: "[]", val: EMPTY };
let mem: string | null = null; // in-memory copy, seeded once from sessionStorage (survives reloads within the tab)
function readTurns(): Turn[] {
  if (mem === null) { try { mem = sessionStorage.getItem(STORE) || "[]"; } catch { mem = "[]"; } }
  const raw = mem;
  if (raw !== cache.raw) {
    try { cache = { raw, val: JSON.parse(raw) }; } catch { cache = { raw, val: EMPTY }; }
  }
  return cache.val;
}
function subscribe(cb: () => void) {
  window.addEventListener("lsg-ask-sync", cb);
  return () => window.removeEventListener("lsg-ask-sync", cb);
}
function useTurns(): [Turn[], (f: (t: Turn[]) => Turn[]) => void] {
  const turns = useSyncExternalStore(subscribe, readTurns, () => EMPTY);
  const update = (f: (t: Turn[]) => Turn[]) => {
    const next = f(readTurns()).slice(-30);
    mem = JSON.stringify(next);
    try { sessionStorage.setItem(STORE, mem); } catch { /* ignore */ }
    window.dispatchEvent(new Event("lsg-ask-sync"));
  };
  return [turns, update];
}

/** Cache key -> question, for the questions asked in this browser tab (the API never returns other people's). */
export function useAskedQuestions(): Map<string, string> {
  const [turns] = useTurns();
  return useMemo(() => {
    const out = new Map<string, string>();
    turns.forEach((t, i) => {
      const c = t.meta?.cache;
      if (c?.status === "hit") out.set(c.key, c.matched_question);
      else if (c?.status === "miss" && c.key && turns[i - 1]?.role === "user") out.set(c.key, turns[i - 1].content);
    });
    return out;
  }, [turns]);
}

export function useAssistantStatus() {
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  useEffect(() => { api.assistantStatus().then(setStatus).catch(() => setStatus(null)); }, []);
  return status;
}

/** The chat itself; `compact` for the floating panel (smaller type, scrolls inside the panel). */
export function AskChat({ compact = false, draft = "" }: { compact?: boolean; draft?: string }) {
  const [turns, setTurns] = useTurns();
  const [q, setQ] = useState(draft); // `draft` is only filled in, never sent on its own
  const [where, setWhere] = useState<AskSources>("all");
  const [order, setOrder] = useState<AskOrder>("signals");
  const { live, error: err } = useSyncExternalStore(subscribe, () => running, () => IDLE);
  const busy = !!live;
  const elapsed = useElapsed(busy);
  const last = turns.at(-1);
  const lastTrace = turns.findLast((t) => t.meta?.trace_id)?.meta?.trace_id ?? null;
  useEffect(() => { if (!compact) setRunOnScreen("/ask", lastTrace); }, [compact, lastTrace]);
  // A question with no answer and nothing running: the page was reloaded, or the connection dropped, before it came.
  const unanswered = !busy && last?.role === "user" ? last.content : null;

  // Show a new question and the start of its answer, not the end of a long one.
  const lastQuestion = useRef<HTMLDivElement>(null);
  const seen = useRef(compact ? 0 : turns.length);
  useEffect(() => {
    if (turns.length > seen.current) lastQuestion.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    seen.current = turns.length;
  }, [turns.length]);

  const send = async (text: string, cacheMode: "use" | "refresh" = "use", again = false) => {
    const question = text.trim();
    if (!question || running.live) return;
    setQ("");
    const before = again ? turns.slice(0, -1) : turns;
    const history = before.map(({ role, content }) => ({ role, content })).slice(-20); // the API accepts 20 turns
    if (!again) setTurns((t) => [...t, { role: "user", content: question }]);
    const stop = new AbortController();
    let steps: AssistantStep[] = [];
    let answer = "";
    setRunning({ live: { steps, text: "", stop }, error: null });
    const mine = () => running.live?.stop === stop; // false once the chat was cleared
    try {
      let result: AssistantAnswer | null = null;
      await api.assistantStream(question, history, (e) => {
        if (e.event === "step") {
          const { event: _ignored, ...st } = e; // eslint-disable-line @typescript-eslint/no-unused-vars
          const i = steps.findIndex((x) => x.id === st.id);
          steps = i >= 0 ? steps.map((x, j) => (j === i ? st : x)) : [...steps, st];
        } else if (e.event === "token") answer += e.text;
        else if (e.event === "reset") answer = "";
        else if (e.event === "error") throw new Error(e.message);
        else if (e.event === "done") result = e.result;
        if (mine()) setRunning({ live: { steps, text: answer, stop }, error: null });
      }, cacheMode, stop.signal, where, order);
      const final = result as AssistantAnswer | null;
      if (!final) throw new Error("The connection dropped before the answer was complete.");
      if (!mine()) return;
      setRunning(IDLE);
      setTurns((t) => [...t, { role: "assistant", content: final.answer, meta: final, steps }]);
    } catch (e) {
      if (mine()) setRunning({ live: null, error: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <div className={compact ? "flex h-full min-h-0 flex-col" : ""}>
      <div className={compact ? "min-h-0 flex-1 space-y-3 overflow-y-auto p-3" : "space-y-4"}>
        {turns.length === 0 && (
          <div className={compact ? "py-2" : "py-6"}>
            <div className="mb-2 text-sm text-muted-foreground">{compact ? "Ask anything about how this app works. Try:" : "Try one of these:"}</div>
            <div className="flex flex-wrap gap-2">
              {(compact ? SUGGESTED.slice(0, 4) : SUGGESTED).map((s) => (
                <button key={s} onClick={() => send(s)}
                  className={`rounded-full bg-muted px-3 py-1.5 text-left text-foreground hover:bg-secondary-hover ${compact ? "text-xs" : "text-sm"}`}>{s}</button>
              ))}
            </div>
          </div>
        )}
        {turns.map((t, i) => t.role === "user" ? (
          <div key={i} ref={i >= turns.length - 2 ? lastQuestion : undefined} className="flex scroll-mt-20 justify-end">
            <div className="max-w-[85%] rounded-xl rounded-br-sm bg-foreground px-3.5 py-2 text-sm text-background">{t.content}</div>
          </div>
        ) : (
          <div key={i} className={`rounded-xl rounded-bl-sm bg-card ring-1 ring-border ${compact ? "p-3" : "p-4"}`}>
            {t.meta && (
              <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px]">
                <Hint focusable term={t.meta.backend === "local" && t.meta.sql ? "Text-to-SQL" : BACKEND_LABEL[t.meta.backend].text}>
                  <span className={`rounded-full px-2 py-0.5 font-semibold ring-1 ${BACKEND_LABEL[t.meta.backend].tone}`}>
                    {t.meta.backend === "local" && t.meta.sql ? "API text-to-SQL" : BACKEND_LABEL[t.meta.backend].text}
                  </span>
                </Hint>
                {!compact && t.meta.model && <span className="text-muted-foreground">{t.meta.model}</span>}
                {t.meta.tools_used.length > 0 && <span className="text-muted-foreground">tools: {[...new Set(t.meta.tools_used)].join(", ")}</span>}
                {t.meta.cache && <CacheBadge c={t.meta.cache} />}
                <span className="text-muted-foreground">{t.meta.latency_ms < 100 ? `${t.meta.latency_ms} ms` : `${(t.meta.latency_ms / 1000).toFixed(1)} s`}</span>
                {t.meta.cost && (
                  <span className="rounded-full bg-warning-soft px-2 py-0.5 font-semibold text-warning ring-1 ring-warning/30"
                    title={`Estimated at list prices as of ${t.meta.cost.as_of} (Databricks at $${t.meta.cost.dbu_usd}/DBU); not a bill. ${t.meta.cost.input_tokens.toLocaleString()} input + ${t.meta.cost.output_tokens.toLocaleString()} output tokens over ${t.meta.cost.calls} LLM call(s).`}>
                    ≈ {fmtUsd(t.meta.cost.usd)} est.
                  </span>
                )}
              </div>
            )}
            {t.meta?.cache && (
              <CacheLine c={t.meta.cache} onFresh={busy || turns[i - 1]?.role !== "user" ? undefined
                : () => send(turns[i - 1].content, "refresh")} />
            )}
            {t.steps && t.steps.length > 0 && <Steps steps={t.steps} live={false} compact={compact} />}
            <Answer text={t.content} meta={t.meta} />
            {t.meta?.check_id && <AnswerQuality id={t.meta.check_id} reusedFrom={t.meta.cache?.status === "hit" ? t.meta.cache.matched_question : undefined} />}
            {t.meta?.trace_id && (
              <button onClick={() => openTrace(t.meta!.trace_id!)} className="mt-2 text-xs font-semibold text-info hover:underline">Full trace: what went in and out of every step</button>
            )}
            {t.meta?.fallback_reason && (
              <LearnNote title="Fallback" className="mt-2">{t.meta.fallback_reason}. Answered by the API&apos;s hybrid RAG over the same corpus.</LearnNote>
            )}
          </div>
        ))}
        {live && (
          <div className={`rounded-xl rounded-bl-sm bg-card ring-1 ring-border ${compact ? "p-3" : "p-4"}`}>
            <Steps steps={live.steps} live compact={compact} />
            {live.text
              ? <div className="relative"><Answer text={live.text} live /><span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-input align-text-bottom" /></div>
              : <div className="text-sm text-muted-foreground">Waiting for the first words… <span className="tabular-nums">{fmtElapsed(elapsed)}</span>{elapsed >= 20 && ". This is taking longer than usual. If Claude does not reply, you get the best passages instead."}</div>}
          </div>
        )}
        {err ? <ErrorBox error={err} onRetry={unanswered ? () => send(unanswered, "use", true) : undefined} />
          : unanswered && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning ring-1 ring-warning/30">
              This question was interrupted before the answer came.
              <button onClick={() => send(unanswered, "use", true)} className="rounded-lg bg-card px-3 py-1.5 font-medium text-foreground ring-1 ring-border hover:bg-muted">Ask again</button>
            </div>
          )}
      </div>
      <form className={`flex gap-2 ${compact ? "border-t border-border p-3" : "mt-4"}`} onSubmit={(e) => { e.preventDefault(); send(q); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={2000} aria-label="Question"
          placeholder={compact ? "Ask about Lone Star Grid…" : "e.g. How does patrol feedback change a segment's score?"}
          className="min-w-0 flex-1 rounded-lg border border-border px-3 py-2 text-sm focus:border-input focus:outline-none" />
        <Button type="submit" loading={busy} disabled={!q.trim()}>Ask</Button>
        {turns.length > 0 && <Button variant="ghost" onClick={clearAsk}>Clear</Button>}
      </form>
      {!compact && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground" role="group" aria-label="Where to search">
          Search in
          {([["all", "Everything"], ["guides", "Guides only"], ["code", "Code only"]] as const).map(([v, label]) => (
            <button key={v} type="button" aria-pressed={where === v} onClick={() => setWhere(v)}
              className={`rounded-full px-2.5 py-0.5 ring-1 ${where === v ? "bg-foreground text-background ring-foreground" : "bg-card text-foreground ring-border hover:bg-muted"}`}>{label}</button>
          ))}
          <label className="flex min-h-6 items-center gap-1.5 @lg:ml-3">
            <input type="checkbox" role="switch" checked={order === "claude"} onChange={(e) => setOrder(e.target.checked ? "claude" : "signals")} className="accent-info" />
            Let Claude reorder the passages
          </label>
          <InfoTip text="Off: a scorecard in code picks the 6 passages. On: a small Claude model reads the best 30 and picks them. In our tests the right passages came up higher on average, not on every question, for about 1 second and a tenth of a cent more. Questions about numbers don't use it." />
        </div>
      )}
      <p className={`text-[11px] text-muted-foreground ${compact ? "px-3 pb-2" : "mt-2"}`}>Questions and answers are saved for quality checks and shown on the RAG Quality page. Don&apos;t enter personal details.</p>
    </div>
  );
}
