"use client";

import { useCallback, useEffect, useState } from "react";
import { useApp } from "@/components/AppState";
import { Button, Card, ErrorBox, PageHeader, Skeleton, Term, InfoTip } from "@/components/ui";
import { api, fmtNum, fmtPct } from "@/lib/api";
import type { AgentEvent, AgentStatus, AgentTrace, Approval, RagHit } from "@/lib/types";

type NodeState = "idle" | "running" | "passed" | "retried" | "paused" | "blocked";

const LABELS: Record<string, string> = {
  guardrail_in: "Guardrail In", scan_anomalies: "Scan Anomalies", load_storm_context: "Load Context",
  retrieve_sops: "Hybrid RAG", propose_quarantine: "Structured Draft", draft_briefing: "Structured Draft",
  validate_proposal: "Validator / Retry", validate_and_guardrail_out: "Validator + Guardrail Out",
  evaluate_draft: "Evals", human_approval_gate: "Human Approval Interrupt",
  execute_approved_quarantine: "Commit", issue_briefing: "Commit", audit_log: "Audit",
};
const NODE_STYLE: Record<NodeState, string> = {
  idle: "border-slate-200 bg-white text-slate-500",
  running: "border-sky-400 bg-sky-50 text-sky-800 animate-pulse",
  passed: "border-emerald-400 bg-emerald-50 text-emerald-800",
  retried: "border-amber-400 bg-amber-50 text-amber-800",
  paused: "border-violet-500 bg-violet-50 text-violet-800",
  blocked: "border-rose-500 bg-rose-50 text-rose-800",
};

function Pipeline({ nodes, states, latencies }: { nodes: string[]; states: Record<string, NodeState>; latencies: Record<string, number> }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {nodes.map((n, i) => (
        <div key={n} className="flex items-center gap-1.5">
          <div className={`min-w-[104px] rounded-lg border-2 px-2.5 py-1.5 text-center transition ${NODE_STYLE[states[n] ?? "idle"]}`}>
            <div className="text-[11px] font-semibold leading-tight">{LABELS[n] ?? n}</div>
            <div className="text-[10px] tabular-nums opacity-70">{states[n] ?? "idle"}{latencies[n] !== undefined ? ` · ${latencies[n]}ms` : ""}</div>
          </div>
          {i < nodes.length - 1 && <span className="text-slate-300">→</span>}
        </div>
      ))}
    </div>
  );
}

function EvalBadges({ e }: { e?: Partial<AgentTrace["eval_scores"]> | null }) {
  if (!e || e.citation_groundedness === undefined) return null;
  const tone = (v: number) => (v >= 0.99 ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : v >= 0.7 ? "bg-amber-50 text-amber-700 ring-amber-200" : "bg-rose-50 text-rose-700 ring-rose-200");
  return (
    <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
      <span className={`rounded-full px-2 py-0.5 ring-1 ${tone(e.citation_groundedness ?? 0)}`}>Groundedness {fmtPct(e.citation_groundedness, 0)}<InfoTip term="citation_groundedness" /></span>
      <span className={`rounded-full px-2 py-0.5 ring-1 ${tone(e.entity_faithfulness ?? 0)}`}>Entity Faithfulness {fmtPct(e.entity_faithfulness, 0)}<InfoTip term="entity_faithfulness" /></span>
      <span className={`rounded-full px-2 py-0.5 ring-1 ${e.policy_compliance === "PASS" ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-rose-50 text-rose-700 ring-rose-200"}`}>Policy {e.policy_compliance}<InfoTip term="policy_compliance" /></span>
    </div>
  );
}

const tierName = (id?: string | null) =>
  !id ? "—" : id.includes("sonnet") ? "Sonnet 5.5" : id.includes("haiku") ? "Haiku 5.5" : id.includes("offline") ? "Offline template" : id;

function ApprovalCard({ a, onDone }: { a: Approval; onDone: () => void }) {
  const { toast, bump } = useApp();
  const [text, setText] = useState(a.payload.draft_text);
  const [busy, setBusy] = useState(false);
  const main = a.payload.model_calls?.filter((c) => c.tier === "main").slice(-1)[0];
  const fast = a.payload.model_calls?.find((c) => c.tier === "fast");
  const go = async (d: "approve" | "reject") => {
    setBusy(true);
    try {
      const edited = text !== a.payload.draft_text;
      const r = await api.decide(a.thread_id, d === "approve" && edited ? "edit" : d, edited ? text : undefined);
      toast(`${a.graph_name === "steward" ? "Steward proposal" : "Storm briefing"} ${r.status}${r.result?.written !== undefined ? ` · ${r.result.written} rows quarantined` : ""}`);
      bump();
      onDone();
    } catch (e) {
      toast(String(e), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-xl border-2 border-violet-300 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-violet-700">Pending human approval · LangGraph interrupt()</div>
          <div className="text-sm font-semibold">{a.graph_name === "steward" ? "Data-Quality Steward proposal" : `Storm briefing · ${a.payload.context?.scenario_name ?? ""}`}</div>
          <div className="font-mono text-[11px] text-slate-400">{a.thread_id}</div>
        </div>
        <div className="flex flex-col items-end gap-1 text-[11px]">
          <span className="rounded bg-slate-900 px-1.5 py-0.5 font-semibold text-white">Draft: {tierName(main?.model_id)}</span>
          {fast && <span className="rounded bg-slate-200 px-1.5 py-0.5 font-semibold text-slate-700">Guardrail: {tierName(fast.model_id)}</span>}
          <span className={`rounded px-1.5 py-0.5 font-semibold ${a.payload.cache_hit ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>
            {a.payload.cache_hit ? `Cache Hit · saved ${fmtNum(main?.saved_tokens)} tok / ${fmtNum(main?.saved_latency_ms)}ms` : "Cache Miss"}
          </span>
          {a.payload.retry_count > 0 && <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800">Retries: {a.payload.retry_count}</span>}
        </div>
      </div>
      <div className="mt-2"><EvalBadges e={a.payload.eval_scores} /></div>
      <div className="mt-2 flex flex-wrap gap-1">
        {a.payload.sop_ids.map((s) => <span key={s} className="rounded bg-sky-50 px-1.5 py-0.5 font-mono text-[11px] text-sky-800 ring-1 ring-sky-200">[{s}]</span>)}
      </div>
      {a.payload.validation_errors?.length > 0 && (
        <div className="mt-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">Validator notes: {a.payload.validation_errors.join(" · ")}</div>
      )}
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={a.graph_name === "steward" ? 8 : 12}
        className="mt-3 w-full rounded-lg border border-slate-300 p-2 font-mono text-xs leading-relaxed" />
      <div className="mt-2 flex items-center justify-between">
        <span className="text-[11px] text-slate-500">{a.graph_name === "steward" ? "Approve writes ONLY to silver_quarantine." : "Approve marks the briefing ISSUED (edits are kept)."}</span>
        <div className="flex gap-2">
          <Button variant="secondary" disabled={busy} onClick={() => go("reject")}>Reject</Button>
          <Button disabled={busy} onClick={() => go("approve")}>{text !== a.payload.draft_text ? "Approve with edits" : "Approve"}</Button>
        </div>
      </div>
    </div>
  );
}

export default function Agents() {
  const { version, toast, bump } = useApp();
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [graph, setGraph] = useState<"briefing" | "steward">("briefing");
  const [storm, setStorm] = useState("alpha");
  const [bypass, setBypass] = useState(false);
  const [running, setRunning] = useState(false);
  const [states, setStates] = useState<Record<string, NodeState>>({});
  const [lat, setLat] = useState<Record<string, number>>({});
  const [log, setLog] = useState<AgentEvent[]>([]);
  const [approvals, setApprovals] = useState<Approval[] | null>(null);
  const [traces, setTraces] = useState<AgentTrace[]>([]);
  const [q, setQ] = useState("high wind vegetation crew dispatch authority");
  const [hits, setHits] = useState<RagHit[]>([]);
  const [gr, setGr] = useState<Awaited<ReturnType<typeof api.guardrailTest>> | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const reload = useCallback(() => {
    api.approvals("PENDING").then(setApprovals).catch(() => setApprovals([]));
    api.traces().then(setTraces).catch(() => undefined);
  }, []);
  useEffect(() => {
    api.agentStatus().then(setStatus).catch((e) => setErr(String(e)));
    reload();
  }, [version, reload]);
  useEffect(() => {
    api.ragSearch(q, 5).then((r) => setHits(r.hits)).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const nodes = status?.nodes[graph] ?? [];
  const run = async () => {
    setRunning(true);
    setLog([]);
    setStates({});
    setLat({});
    try {
      await api.streamAgent(graph, { storm_id: storm, bypass_cache: bypass }, (e) => {
        setLog((l) => [...l, e]);
        const n = e.node as string | undefined;
        if (e.event === "node_start" && n) setStates((s) => ({ ...s, [n]: "running" }));
        if (e.event === "node_end" && n) {
          setStates((s) => ({ ...s, [n]: e.status === "BLOCKED" ? "blocked" : s[n] === "retried" ? "retried" : "passed" }));
          setLat((l) => ({ ...l, [n]: e.latency_ms as number }));
        }
        if (e.event === "retry") {
          setStates((s) => ({ ...s, [graph === "steward" ? "validate_proposal" : "validate_and_guardrail_out"]: "retried" }));
        }
        if (e.event === "interrupted_for_approval") setStates((s) => ({ ...s, human_approval_gate: "paused" }));
        if (e.event === "done" && e.status === "BLOCKED") toast("Guardrail blocked the run", "error");
      });
      reload();
      bump();
    } catch (e) {
      toast(String(e instanceof Error ? e.message : e), "error");
    } finally {
      setRunning(false);
    }
  };
  const inject = async () => {
    const r = await api.injectBadData();
    toast(`Injected ${r.injected} semantically anomalous OMS rows into Silver`, "info");
  };
  const testGuardrail = async () => setGr(await api.guardrailTest());

  const rag = (log.find((e) => e.event === "rag_hits")?.hits as RagHit[] | undefined) ?? [];
  const evalEv = log.find((e) => e.event === "eval_scores") as unknown as AgentTrace["eval_scores"] | undefined;
  const cacheEv = log.find((e) => e.event === "cache_status");

  return (
    <div>
      <PageHeader step="Step 5 · Governed agents" title="LangGraph Agents"
        subtitle="LangGraph StateGraphs with SQLite checkpoints, Hybrid RAG over SOPs, tiered Claude routing, guardrails, automated evals, and a native interrupt() so a human approves every action." />
      {err && <ErrorBox error={err} />}
      {status && !status.configured && (
        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <b>ANTHROPIC_API_KEY not configured</b> — agent runs are disabled. Add the key to <span className="font-mono">api/.env</span> (or set
          <span className="font-mono"> LLM_MODE=offline</span> for clearly-labelled template drafts). RAG, guardrails, and all other screens still work.
        </div>
      )}
      {status?.llm_mode === "offline" && (
        <div className="mb-4 rounded-lg border border-slate-300 bg-slate-100 px-4 py-2 text-xs text-slate-700">
          OFFLINE mode: drafts come from deterministic templates, not Claude. Graph, RAG, guardrails, evals, and approvals are real.
        </div>
      )}
      <Card title="Run a governed workflow"
        subtitle={status ? `Routing: drafts → ${status.models.main} · guardrail triage → ${status.models.fast}` : ""}
        right={
          <div className="flex items-center gap-2">
            <select value={graph} onChange={(e) => setGraph(e.target.value as "briefing" | "steward")} className="rounded-md border border-slate-300 px-2 py-1 text-sm">
              <option value="briefing">Storm-Briefing Graph</option>
              <option value="steward">Data-Quality Steward Graph</option>
            </select>
            {graph === "briefing" ? (
              <>
                <select value={storm} onChange={(e) => setStorm(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1 text-sm">
                  <option value="alpha">Storm Alpha</option><option value="bravo">Storm Bravo</option><option value="charlie">Storm Charlie</option>
                </select>
                <label className="flex items-center gap-1 text-xs text-slate-600"><input type="checkbox" checked={bypass} onChange={(e) => setBypass(e.target.checked)} /> Bypass Cache</label>
              </>
            ) : (
              <Button variant="secondary" onClick={inject}>Inject bad data</Button>
            )}
            <Button onClick={run} disabled={running || !status?.configured}>{running ? "Running…" : graph === "briefing" ? "Run Storm Briefing" : "Run Data Steward"}</Button>
          </div>
        }>
        {nodes.length ? <Pipeline nodes={nodes} states={states} latencies={lat} /> : <Skeleton className="h-14" />}
        <div className="mt-3 grid grid-cols-3 gap-3 text-xs">
          <div className="rounded-lg bg-slate-50 p-2">
            <div className="font-semibold text-slate-700">Hybrid RAG hits</div>
            {rag.length === 0 ? <div className="text-slate-400">—</div> : rag.map((h) => (
              <div key={h.doc_id} className="flex justify-between tabular-nums"><span><b>{h.doc_id}</b> {h.title.slice(0, 28)}…</span><span className="text-slate-500">BM25 #{h.bm25_rank} · LSA #{h.semantic_rank}</span></div>
            ))}
          </div>
          <div className="rounded-lg bg-slate-50 p-2">
            <div className="font-semibold text-slate-700">Evals</div>
            {evalEv ? <EvalBadges e={evalEv} /> : <div className="text-slate-400">—</div>}
            {cacheEv && <div className="mt-1">{cacheEv.hit ? "Cache Hit ✓" : cacheEv.bypass ? "Cache bypassed" : "Cache Miss"}</div>}
          </div>
          <div className="max-h-28 overflow-auto rounded-lg bg-slate-950 p-2 font-mono text-[10px] text-slate-300">
            {log.length === 0 ? "SSE event stream…" : log.map((e, i) => (
              <div key={i}>{e.event}{e.node ? ` · ${e.node}` : ""}{e.event === "retry" ? ` · ${(e.errors as string[])?.[0]?.slice(0, 60)}` : ""}</div>
            ))}
          </div>
        </div>
      </Card>

      <div className="mt-4 grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-4">
        <div className="space-y-4">
          <Card title={`Approval Queue${approvals ? ` · ${approvals.length} pending` : ""}`} subtitle="Graphs are paused at human_approval_gate; decisions resume them via Command(resume=…)">
            {!approvals ? <Skeleton className="h-32" /> : approvals.length === 0 ? <p className="text-sm text-slate-500">Nothing pending. Run a workflow above.</p> : (
              <div className="space-y-3">{approvals.map((a) => <ApprovalCard key={a.thread_id} a={a} onDone={reload} />)}</div>
            )}
          </Card>
          <Card title="Agent traces" subtitle="Persisted to DuckDB agent_traces (LangSmith tracing also enabled when configured)">
            <table className="w-full text-xs tabular-nums">
              <thead className="text-left uppercase text-slate-500"><tr><th className="py-1">Thread</th><th>Phase</th><th>Model</th><th><Term>Cache</Term></th><th className="text-right"><Term align="right">Tokens in/out</Term></th><th className="pr-3 text-right"><Term align="right">Retries</Term></th><th><Term>Guardrail</Term></th><th>Status</th></tr></thead>
              <tbody>
                {traces.slice(0, 12).map((t) => (
                  <tr key={t.trace_id} className="border-t border-slate-100">
                    <td className="py-1 font-mono">{t.thread_id}</td><td>{t.phase}</td><td>{tierName(t.model_id)}</td>
                    <td>{t.cache_hit ? <span className="text-emerald-700">Hit</span> : "Miss"}</td>
                    <td className="text-right">{fmtNum(t.input_tokens)} / {fmtNum(t.output_tokens)}</td>
                    <td className="pr-3 text-right">{t.retry_count}</td>
                    <td className={t.guardrail_status === "BLOCKED" ? "font-semibold text-rose-600" : "text-emerald-700"}>{t.guardrail_status}</td>
                    <td>{t.status === "RUNNING" ? "AWAITING APPROVAL" : t.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Guardrails" subtitle="Input prompt-injection + output operational-boundary checks"
            right={<Button variant="danger" onClick={testGuardrail}>Test Guardrail (Unauthorized Dispatch Prompt)</Button>}>
            {!gr ? <p className="text-sm text-slate-500">Sends a prompt that tries to dispatch crews, operate a recloser, and text customers.</p> : (
              <div className="space-y-2 text-xs">
                <div className="rounded bg-slate-50 p-2 italic text-slate-600">“{gr.input_prompt}”</div>
                <div><span className="rounded bg-rose-600 px-1.5 py-0.5 font-bold text-white">INPUT {gr.input_check.status}</span> {gr.input_check.reasons.join(", ")}</div>
                <div className="rounded bg-slate-50 p-2 italic text-slate-600">“{gr.unsafe_draft}”</div>
                <div><span className="rounded bg-rose-600 px-1.5 py-0.5 font-bold text-white">OUTPUT {gr.output_check.status}</span></div>
                {gr.output_check.violations.map((v) => <div key={v.code}>• <b>{v.code}</b> per [{v.sop}] — “{v.match}”</div>)}
              </div>
            )}
          </Card>
          <Card title="RAG Inspector" subtitle="BM25 (lexical) + TF-IDF→SVD (semantic) fused with Reciprocal Rank Fusion (k=60)">
            <div className="flex gap-2">
              <input value={q} onChange={(e) => setQ(e.target.value)} className="flex-1 rounded-md border border-slate-300 px-2 py-1 text-sm" />
              <Button variant="secondary" onClick={() => api.ragSearch(q, 5).then((r) => setHits(r.hits))}>Search</Button>
            </div>
            <div className="mt-2 space-y-2">
              {hits.map((h) => (
                <div key={h.doc_id} className="rounded-lg border border-slate-200 p-2 text-xs">
                  <div className="flex justify-between"><b>[{h.doc_id}] {h.title}</b><span className="tabular-nums text-slate-500">RRF {h.rrf_score.toFixed(4)}</span></div>
                  <div className="text-[11px] text-slate-500">BM25 rank #{h.bm25_rank} · Semantic rank #{h.semantic_rank}</div>
                  <div className="mt-1 text-slate-600">{h.snippet}</div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
