"use client";

// Ask Lone Star Grid chat: used by the floating panel (AskWidget) and the /ask page.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button, ErrorBox, LearnNote } from "@/components/ui";
import { api } from "@/lib/api";
import type { AssistantAnswer, AssistantStatus } from "@/lib/types";

type Turn = { role: "user" | "assistant"; content: string; meta?: AssistantAnswer };

export const SUGGESTED = [
  "What are the non-negotiable architecture rules?",
  "How does Storm Mode avoid data leakage?",
  "What does the guardrail block on input?",
  "How does the DQ gate stop a bad load from reaching Gold?",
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

function Sources({ a }: { a: AssistantAnswer }) {
  const [open, setOpen] = useState(false);
  if (!a.citations.length && !a.hits.length) return null;
  return (
    <div className="mt-3 border-t border-slate-100 pt-2">
      <div className="flex flex-wrap gap-1.5">
        {a.citations.map((c) => (
          <span key={c.citation} title={c.citation}
            className={`rounded-md px-2 py-0.5 text-[11px] ring-1 ${c.verified ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-amber-50 text-amber-800 ring-amber-200"}`}>
            {c.verified ? "✓" : "?"} {c.path}{c.section ? ` § ${c.section}` : ""}
          </span>
        ))}
      </div>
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

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [turns, busy]);

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    setErr(null);
    setQ("");
    const history = turns.map(({ role, content }) => ({ role, content }));
    setTurns((t) => [...t, { role: "user", content: question }]);
    setBusy(true);
    try {
      const a = await api.assistantAsk(question, history);
      setTurns((t) => [...t, { role: "assistant", content: a.answer, meta: a }]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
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
                <span className={`rounded-full px-2 py-0.5 font-semibold ring-1 ${BACKEND_LABEL[t.meta.backend].tone}`}>{BACKEND_LABEL[t.meta.backend].text}</span>
                {!compact && t.meta.model && <span className="text-slate-400">{t.meta.model}</span>}
                {t.meta.tools_used.length > 0 && <span className="text-slate-400">tools: {[...new Set(t.meta.tools_used)].join(", ")}</span>}
                <span className="text-slate-400">{(t.meta.latency_ms / 1000).toFixed(1)} s</span>
              </div>
            )}
            <Markdown text={t.content} />
            {t.meta && <Sources a={t.meta} />}
            {t.meta?.fallback_reason && (
              <LearnNote title="Fallback" className="mt-2">{t.meta.fallback_reason}. Answered by the API&apos;s hybrid RAG over the same corpus.</LearnNote>
            )}
          </div>
        ))}
        {busy && <div className="text-sm text-slate-500">Searching the docs and code…</div>}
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
