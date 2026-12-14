"use client";

// Ask Lone Star Grid chat: used by the floating panel (AskWidget) and the /ask page.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button, ErrorBox, LearnNote } from "@/components/ui";
import { api, fmtUsd } from "@/lib/api";
import type { AssistantAnswer, AssistantStatus, AssistantStep, LLMCallCost, SqlTable } from "@/lib/types";

type Turn = { role: "user" | "assistant"; content: string; meta?: AssistantAnswer; steps?: AssistantStep[] };

export const SUGGESTED = [
  "What are the non-negotiable architecture rules?",
  "How does Storm Mode avoid data leakage?",
  "Which zones had the worst SAIDI in the last 12 months?",
  "How does the DQ gate stop a bad load from reaching Gold?",
  "How many vegetation outages were there last summer, by zone?",
  "What does the guardrail block on input?",
  "Which Databricks resources bill while idle and how do I tear them down?",
  "How are agents versioned and promoted in Unity Catalog?",
];

const BACKEND_LABEL: Record<AssistantAnswer["backend"], { text: string; tone: string }> = {
  databricks: { text: "Databricks agent", tone: "bg-orange-50 text-orange-800 ring-orange-200" },
  local: { text: "API hybrid RAG", tone: "bg-sky-50 text-sky-800 ring-sky-200" },
  guardrail: { text: "Refused by guardrail", tone: "bg-rose-50 text-rose-700 ring-rose-200" },
};

const CITE = /\[([\w./-]+\.(?:md|py|ts|tsx|ya?ml|sql|sh))(?: § ([^\]]+))?\]|\[live: (\w+)\]/g;

/** Inline markdown: **bold**, `code` and [path § section] citations as small chips. */
function Inline({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  const re = new RegExp(`${CITE.source}|\\*\\*([^*]+)\\*\\*|\`([^\`]+)\``, "g");
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1] || m[3]) {
      parts.push(
        <span key={i++} title={m[0].slice(1, -1)}
          className="mx-0.5 inline-block max-w-[18rem] truncate rounded bg-slate-100 px-1.5 align-baseline text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">
          {m[1] ? m[1].split("/").pop() : `live: ${m[3]}`}
        </span>,
      );
    } else if (m[4]) parts.push(<strong key={i++}>{m[4]}</strong>);
    else if (m[5]) parts.push(<code key={i++} className="rounded bg-slate-100 px-1 text-[12px]">{m[5]}</code>);
    last = re.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

function Markdown({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="space-y-2 text-sm leading-relaxed text-slate-800">
      {blocks.map((b, bi) => {
        const lines = b.split("\n");
        if (lines.every((l) => /^\s*([-*]|\d+\.)\s+/.test(l) || !l.trim())) {
          return (
            <ul key={bi} className="list-disc space-y-1 pl-5">
              {lines.filter((l) => l.trim()).map((l, li) => <li key={li}><Inline text={l.replace(/^\s*([-*]|\d+\.)\s+/, "")} /></li>)}
            </ul>
          );
        }
        if (/^#{1,4}\s/.test(b)) return <div key={bi} className="font-semibold text-slate-900"><Inline text={b.replace(/^#+\s/, "")} /></div>;
        if (b.trim() === "---") return <hr key={bi} className="border-slate-200" />;
        return <p key={bi} className="whitespace-pre-line"><Inline text={b} /></p>;
      })}
    </div>
  );
}

const STEP_ICON: Record<AssistantStep["status"], { icon: string; tone: string }> = {
  running: { icon: "", tone: "text-sky-700" },
  done: { icon: "✓", tone: "text-emerald-700" },
  failed: { icon: "✕", tone: "text-rose-700" },
  blocked: { icon: "⛔", tone: "text-rose-700" },
  skipped: { icon: "–", tone: "text-slate-400" },
  warning: { icon: "!", tone: "text-amber-700" },
};

/** One LLM call's estimated cost: model, tokens in/out and USD at list price. */
function CostChip({ c }: { c: LLMCallCost }) {
  const price = c.price_per_million ? `$${c.price_per_million.input}/M in, $${c.price_per_million.output}/M out` : "no price";
  const note = c.tokens_estimated ? " Tokens estimated from characters (the endpoint reported none)." : "";
  return (
    <div className="mt-1 inline-flex flex-wrap items-center gap-x-1.5 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-900 ring-1 ring-amber-200"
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
      {sql && <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-slate-900 p-2 font-mono text-[10px] leading-snug text-slate-100">{sql}</pre>}
      {table && table.columns.length > 0 && (
        <div className={`overflow-auto rounded-md ring-1 ring-slate-200 ${compact ? "max-h-40" : "max-h-64"}`}>
          <table className="w-full text-[10px] tabular-nums">
            <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
              <tr>{table.columns.map((c) => <th key={c} className="px-1.5 py-0.5 font-medium">{c}</th>)}</tr>
            </thead>
            <tbody>
              {table.rows.slice(0, max).map((r, i) => (
                <tr key={i} className="border-t border-slate-100 text-slate-700">
                  {r.map((v, j) => <td key={j} className="px-1.5 py-0.5">{v === null || v === undefined ? "—" : String(v)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          {(table.row_count > max || table.truncated) && (
            <div className="bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-400">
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
function Steps({ steps, live, compact, defaultOpen = false }:
  { steps: AssistantStep[]; live: boolean; compact: boolean; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(live || defaultOpen);
  const show = live || open;
  const total = steps.reduce((n, s) => n + (s.ms ?? 0), 0);
  return (
    <div className="mb-2 rounded-lg bg-slate-50 ring-1 ring-slate-200">
      <button onClick={() => !live && setOpen(!open)} disabled={live}
        className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        <span>
          {live ? "Working behind the scenes…" : `Behind the scenes · ${steps.length} steps`}
          {llmCount(steps) > 0 && (
            <span className="ml-1.5 normal-case tracking-normal text-amber-800">
              · {llmCount(steps)} LLM call{llmCount(steps) > 1 ? "s" : ""} ≈ {fmtUsd(stepCost(steps))}{live ? " so far" : ""}
            </span>
          )}
        </span>
        {!live && <span className="font-normal normal-case tracking-normal">{show ? "Hide" : "Show"}</span>}
      </button>
      {show && (
        <ol className="space-y-1.5 border-t border-slate-200 px-2.5 py-2">
          {steps.map((st) => {
            const ic = STEP_ICON[st.status] ?? STEP_ICON.done;
            return (
              <li key={st.id} className="text-xs">
                <div className="flex items-start gap-2">
                  <span className={`mt-0.5 inline-flex w-4 shrink-0 justify-center ${ic.tone}`}>
                    {st.status === "running"
                      ? <span className="mt-0.5 h-2.5 w-2.5 animate-spin rounded-full border-2 border-sky-600 border-t-transparent" />
                      : ic.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className={`font-medium ${st.status === "running" ? "text-sky-800" : "text-slate-800"}`}>{st.label}</span>
                      {st.ms !== null && <span className="shrink-0 tabular-nums text-[10px] text-slate-400">{st.ms < 1000 ? `${st.ms} ms` : `${(st.ms / 1000).toFixed(1)} s`}</span>}
                    </div>
                    {st.detail && <div className="text-slate-500">{st.detail}</div>}
                    {st.data.llm && <CostChip c={st.data.llm} />}
                    {(st.data.sql || st.data.table) && <SqlBlock sql={st.data.sql} table={st.data.table} compact={compact} max={8} />}
                    {st.data.hits && st.data.hits.length > 0 && (
                      <table className="mt-1 w-full text-[10px] text-slate-500">
                        <thead><tr className="text-left text-slate-400"><th className="font-normal">chunk</th><th className="font-normal">BM25</th><th className="font-normal">semantic</th><th className="font-normal">RRF</th></tr></thead>
                        <tbody>
                          {st.data.hits.map((h) => (
                            <tr key={h.citation}>
                              <td className={`truncate pr-2 ${compact ? "max-w-[11rem]" : "max-w-[24rem]"}`} title={h.citation}>{h.citation.slice(1, -1)}</td>
                              <td className="tabular-nums">#{h.bm25_rank}</td><td className="tabular-nums">#{h.semantic_rank}</td>
                              <td className="tabular-nums">{h.rrf_score.toFixed(4)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    {st.data.citations && st.data.citations.length > 0 && (
                      <ul className="mt-1 space-y-0.5 text-[10px] text-slate-500">
                        {st.data.citations.map((c) => <li key={c} className="truncate" title={c}>{c.slice(1, -1)}</li>)}
                      </ul>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
          {!live && total > 0 && <li className="pl-6 text-[10px] text-slate-400">Timed steps total {(total / 1000).toFixed(1)} s</li>}
        </ol>
      )}
    </div>
  );
}

function Sources({ a }: { a: AssistantAnswer }) {
  const [open, setOpen] = useState(false);
  const [showSql, setShowSql] = useState(false);
  if (!a.citations.length && !a.hits.length && !a.sql) return null;
  return (
    <div className="mt-3 border-t border-slate-100 pt-2">
      <div className="flex flex-wrap gap-1.5">
        {a.citations.map((c) => (
          <span key={c.citation} title={c.citation}
            className={`rounded-md px-2 py-0.5 text-[11px] ring-1 ${c.verified ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-amber-50 text-amber-800 ring-amber-200"}`}>
            {c.verified ? "✓" : "?"} {c.live || !c.path ? c.citation.slice(1, -1) : c.path}{c.section ? ` § ${c.section}` : ""}
          </span>
        ))}
      </div>
      {a.sql && (
        <button onClick={() => setShowSql(!showSql)} className="mt-2 mr-3 text-xs font-medium text-slate-500 hover:text-slate-800">
          {showSql ? "Hide" : "Show"} SQL and data ({a.sql.row_count} row{a.sql.row_count === 1 ? "" : "s"} · {SQL_SOURCE[a.sql.source] ?? a.sql.source})
        </button>
      )}
      {showSql && a.sql && <SqlBlock sql={a.sql.query} table={a.sql} max={50} />}
      {a.hits.length > 0 && (
        <button onClick={() => setOpen(!open)} className="mt-2 text-xs font-medium text-slate-500 hover:text-slate-800">
          {open ? "Hide" : "Show"} retrieved passages ({a.hits.length})
        </button>
      )}
      {open && (
        <div className="mt-2 space-y-1.5">
          {a.hits.map((h) => (
            <div key={h.chunk_id} className="rounded-lg bg-slate-50 p-2 text-xs text-slate-600">
              <div className="mb-0.5 font-medium text-slate-800">{h.source_path} § {h.section}</div>
              <div className="line-clamp-3 whitespace-pre-line">{h.snippet}</div>
              <div className="mt-1 text-[10px] text-slate-400">BM25 #{h.bm25_rank} · semantic #{h.semantic_rank} · RRF {h.rrf_score.toFixed(4)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const STORE = "lsg-ask-turns";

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

export function useAssistantStatus() {
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  useEffect(() => { api.assistantStatus().then(setStatus).catch(() => setStatus(null)); }, []);
  return status;
}

/** The chat itself; `compact` for the floating panel (smaller type, scrolls inside the panel). */
export function AskChat({ compact = false }: { compact?: boolean }) {
  const [turns, setTurns] = useTurns();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const [live, setLive] = useState<{ steps: AssistantStep[]; text: string } | null>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [turns, busy, live]);

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    setErr(null);
    setQ("");
    const history = turns.map(({ role, content }) => ({ role, content }));
    setTurns((t) => [...t, { role: "user", content: question }]);
    setBusy(true);
    let steps: AssistantStep[] = [];
    let answer = "";
    setLive({ steps, text: "" });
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
        setLive({ steps, text: answer });
      });
      const final = result as AssistantAnswer | null;
      if (!final) throw new Error("The answer stream ended early. Please ask again.");
      setTurns((t) => [...t, { role: "assistant", content: final.answer, meta: final, steps }]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLive(null);
      setBusy(false);
    }
  };

  return (
    <div className={compact ? "flex h-full min-h-0 flex-col" : ""}>
      <div className={compact ? "min-h-0 flex-1 space-y-3 overflow-y-auto p-3" : "space-y-4"}>
        {turns.length === 0 && (
          <div className={compact ? "py-2" : "py-6"}>
            <div className="mb-2 text-sm text-slate-500">{compact ? "Ask anything about how this app works. Try:" : "Try one of these:"}</div>
            <div className="flex flex-wrap gap-2">
              {(compact ? SUGGESTED.slice(0, 4) : SUGGESTED).map((s) => (
                <button key={s} onClick={() => send(s)}
                  className={`rounded-full bg-slate-100 px-3 py-1.5 text-left text-slate-700 hover:bg-slate-200 ${compact ? "text-xs" : "text-sm"}`}>{s}</button>
              ))}
            </div>
          </div>
        )}
        {turns.map((t, i) => t.role === "user" ? (
          <div key={i} className="flex justify-end">
            <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-slate-900 px-3.5 py-2 text-sm text-white">{t.content}</div>
          </div>
        ) : (
          <div key={i} className={`rounded-2xl rounded-bl-sm bg-white ring-1 ring-slate-200 ${compact ? "p-3" : "p-4"}`}>
            {t.meta && (
              <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px]">
                <span className={`rounded-full px-2 py-0.5 font-semibold ring-1 ${BACKEND_LABEL[t.meta.backend].tone}`}>
                  {t.meta.backend === "local" && t.meta.sql ? "API text-to-SQL" : BACKEND_LABEL[t.meta.backend].text}
                </span>
                {!compact && t.meta.model && <span className="text-slate-400">{t.meta.model}</span>}
                {t.meta.tools_used.length > 0 && <span className="text-slate-400">tools: {[...new Set(t.meta.tools_used)].join(", ")}</span>}
                <span className="text-slate-400">{(t.meta.latency_ms / 1000).toFixed(1)} s</span>
                {t.meta.cost && (
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-900 ring-1 ring-amber-200"
                    title={`Estimated at list prices as of ${t.meta.cost.as_of} (Databricks at $${t.meta.cost.dbu_usd}/DBU); not a bill. ${t.meta.cost.input_tokens.toLocaleString()} input + ${t.meta.cost.output_tokens.toLocaleString()} output tokens over ${t.meta.cost.calls} LLM call(s).`}>
                    ≈ {fmtUsd(t.meta.cost.usd)} est.
                  </span>
                )}
              </div>
            )}
            {t.steps && t.steps.length > 0 && <Steps steps={t.steps} live={false} compact={compact} defaultOpen={i === turns.length - 1} />}
            <Markdown text={t.content} />
            {t.meta && <Sources a={t.meta} />}
            {t.meta?.fallback_reason && (
              <LearnNote title="Fallback" className="mt-2">{t.meta.fallback_reason}. Answered by the API&apos;s hybrid RAG over the same corpus.</LearnNote>
            )}
          </div>
        ))}
        {live && (
          <div className={`rounded-2xl rounded-bl-sm bg-white ring-1 ring-slate-200 ${compact ? "p-3" : "p-4"}`}>
            <Steps steps={live.steps} live compact={compact} />
            {live.text
              ? <div className="relative"><Markdown text={live.text} /><span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-slate-400 align-text-bottom" /></div>
              : <div className="text-sm text-slate-400">Waiting for the first words…</div>}
          </div>
        )}
        {err && <ErrorBox error={err} />}
        <div ref={endRef} />
      </div>
      <form className={`flex gap-2 ${compact ? "border-t border-slate-200 p-3" : "mt-4"}`} onSubmit={(e) => { e.preventDefault(); send(q); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={2000} aria-label="Question"
          placeholder={compact ? "Ask about Lone Star Grid…" : "e.g. How does patrol feedback change a segment's score?"}
          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none" />
        <Button type="submit" loading={busy} disabled={!q.trim()}>Ask</Button>
        {turns.length > 0 && <Button variant="ghost" onClick={() => setTurns(() => [])}>Clear</Button>}
      </form>
    </div>
  );
}
