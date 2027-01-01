"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "@/components/AppState";
import { Button, Card, ErrorBox, PageHeader, ProgressBar, Skeleton, Spinner, Term, InfoTip, fmtElapsed, useElapsed } from "@/components/ui";
import { api, ApiError, fmtUsd, fmtNum, fmtPct } from "@/lib/api";
import { explain } from "@/lib/glossary";
import type { AgentEvent, AgentStatus, AgentTrace, Approval, RagHit } from "@/lib/types";
import { agentRun, useAgentRun, type AgentRunState, type Graph, type NodeState } from "@/lib/agentRun";
import { PastDecisions } from "@/components/PastDecisions";
import { openTrace, setRunOnScreen } from "@/lib/hood";
import { usePersisted } from "@/lib/persist";
import { BOUNDARY, STEPS, narrate, plainReasons } from "@/lib/agentNarration";

const LABELS: Record<string, string> = {
  guardrail_in: "Guardrail In", scan_anomalies: "Scan Anomalies", load_storm_context: "Load Context",
  retrieve_sops: "Hybrid RAG", propose_quarantine: "Structured Draft", draft_briefing: "Structured Draft",
  validate_proposal: "Validator / Retry", validate_and_guardrail_out: "Validator + Guardrail Out",
  evaluate_draft: "Evals", human_approval_gate: "Human Approval Interrupt",
  execute_approved_quarantine: "Commit", issue_briefing: "Commit", audit_log: "Audit",
};
const NODE_STYLE: Record<NodeState, string> = {
  idle: "border-border bg-card text-muted-foreground",
  running: "border-info bg-info-soft text-info animate-pulse",
  passed: "border-success bg-success-soft text-success",
  retried: "border-warning bg-warning-soft text-warning",
  paused: "border-violet bg-violet-soft text-violet",
  blocked: "border-destructive bg-destructive-soft text-destructive",
  skipped: "border-border bg-muted text-muted-foreground",
};

const PLAIN_STATE: Record<NodeState, string> = {
  idle: "not started", running: "working…", passed: "done ✓", retried: "fixed after a retry", paused: "needs your decision", blocked: "stopped", skipped: "skipped",
};

function Pipeline({ nodes, states, latencies, plain }: { nodes: string[]; states: Record<string, NodeState>; latencies: Record<string, number>; plain: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-1.5 @md:grid-cols-3 @2xl:flex @2xl:flex-wrap @2xl:items-center">
      {nodes.map((n, i) => (
        <div key={n} className="flex min-w-0 items-stretch gap-1.5 @2xl:items-center">
          <div className={`min-w-[104px] rounded-lg @max-2xl:min-w-0 @max-2xl:flex-1 border-2 px-2.5 py-1.5 text-center transition ${NODE_STYLE[states[n] ?? "idle"]}`}>
            {plain ? (
              <>
                <div className="text-[10px] font-semibold">STEP {i + 1}</div>
                <div className="text-[12px] font-semibold leading-tight">{STEPS[n]?.plain ?? LABELS[n] ?? n}<InfoTip text={STEPS[n]?.why} /></div>
                <div className="text-[10px]">{PLAIN_STATE[states[n] ?? "idle"]}</div>
              </>
            ) : (
              <>
                <div className="text-[11px] font-semibold leading-tight">{LABELS[n] ?? n}</div>
                <div className="text-[10px] tabular-nums">{states[n] ?? "idle"}{latencies[n] !== undefined ? ` · ${latencies[n]}ms` : ""}</div>
              </>
            )}
          </div>
          {i < nodes.length - 1 && <span className="text-muted-foreground @max-2xl:hidden">→</span>}
        </div>
      ))}
    </div>
  );
}

function EvalBadges({ e }: { e?: Partial<AgentTrace["eval_scores"]> | null }) {
  if (!e || e.citation_groundedness === undefined) return null;
  const tone = (v: number) => (v >= 0.99 ? "bg-success-soft text-success ring-success/30" : v >= 0.7 ? "bg-warning-soft text-warning ring-warning/30" : "bg-destructive-soft text-destructive ring-destructive/30");
  return (
    <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
      <span className={`rounded-full px-2 py-0.5 ring-1 ${tone(e.citation_groundedness ?? 0)}`}>Citations found {fmtPct(e.citation_groundedness, 0)}<InfoTip term="citation_groundedness" /></span>
      <span className={`rounded-full px-2 py-0.5 ring-1 ${tone(e.entity_faithfulness ?? 0)}`}>Entity Faithfulness {fmtPct(e.entity_faithfulness, 0)}<InfoTip term="entity_faithfulness" /></span>
      <span className={`rounded-full px-2 py-0.5 ring-1 ${e.policy_compliance === "PASS" ? "bg-success-soft text-success ring-success/30" : "bg-destructive-soft text-destructive ring-destructive/30"}`}>Policy {e.policy_compliance}<InfoTip term="policy_compliance" /></span>
    </div>
  );
}

const tierName = (id?: string | null) =>
  !id ? "—" : id.includes("sonnet") ? "Sonnet 5.5" : id.includes("haiku") ? "Haiku 5.5" : id.includes("offline") ? "Offline template" : id;

type Decision = "approve" | "reject" | "edit";
type DecisionOutcome = { status: string; written?: number };

function ApprovalCard({ a, onDecide, plain, shownRun }: {
  a: Approval; onDecide: (a: Approval, d: Decision, editedText?: string, approver?: string) => Promise<void>; plain: boolean; shownRun: string | null;
}) {
  const [text, setText] = useState(a.payload.draft_text);
  const [name, setName] = usePersisted("approverName", "");
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const main = a.payload.model_calls?.filter((c) => c.tier === "main").slice(-1)[0];
  const fast = a.payload.model_calls?.find((c) => c.tier === "fast");
  const go = async (d: "approve" | "reject") => {
    setBusy(d);
    const edited = text !== a.payload.draft_text;
    try {
      await onDecide(a, d === "approve" && edited ? "edit" : d, d === "approve" && edited ? text : undefined, name.trim() || undefined);
    } finally {
      setBusy(null);
    }
  };
  const steward = a.graph_name === "steward";
  const nItems = (a.payload.draft as { items?: unknown[] } | undefined)?.items?.length ?? 0;
  const ev = a.payload.eval_scores;
  const checks = ev ? [
    { ok: (ev.citation_groundedness ?? 0) >= 0.99, t: "Every procedure it quotes was actually looked up" },
    { ok: (ev.entity_faithfulness ?? 0) >= 0.99, t: steward ? "Every outage record it names really exists" : "Every feeder and segment it names really exists" },
    { ok: ev.policy_compliance === "PASS", t: "It recommends nothing only a person may do (dispatch, switching, customer contact)" },
  ] : [];
  return (
    <div className="rounded-xl border-2 border-violet/30 bg-card p-4 shadow-sm">
      {plain && (
        <div className="mb-3 rounded-lg bg-violet-soft p-3 text-sm text-foreground">
          <div className="text-xs font-semibold uppercase tracking-wide text-violet">Your decision is needed</div>
          <p className="mt-1">{steward
            ? <>The assistant found <b>{nItems} outage record{nItems === 1 ? "" : "s"}</b> that cannot be true (more customers out than the line serves, or an outage lasting over 7 days) and proposes to <b>set them aside for review</b>.</>
            : <>The assistant drafted the <b>storm briefing</b> for {a.payload.context?.scenario_name ?? "this storm"}: the situation, which areas crews should check first, and the risk left over.</>}</p>
          <p className="mt-1"><b>If you approve:</b> {steward ? "those records are moved out of the live outage table into the quarantine table, with the original row kept word for word so a data steward can fix and reload it." : "it becomes the official briefing. No crews are sent and nothing on the grid is changed; that stays with the duty officer."}
            {" "}{steward ? <><b>Reject</b> to leave the records where they are.</> : <><b>Edit</b> the text below to change it first, or <b>Reject</b> to discard it.</>}</p>
          {checks.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-xs">{checks.map((c) => <li key={c.t} className={c.ok ? "text-success" : "text-destructive"}>{c.ok ? "✓" : "✗"} {c.t}</li>)}</ul>
          )}
          {a.payload.retry_count > 0 && <p className="mt-1 text-xs text-warning">The automatic double-check sent the first draft back {a.payload.retry_count} time{a.payload.retry_count > 1 ? "s" : ""} to fix a mistake before showing it to you.</p>}
        </div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3 @wide:flex-nowrap">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-violet">{plain ? "Draft for review" : "Pending human approval · LangGraph interrupt()"}</div>
          <div className="text-sm font-semibold">{a.graph_name === "steward" ? "Data-Quality Steward proposal" : `Storm briefing · ${a.payload.context?.scenario_name ?? ""}`}</div>
          <div className="font-mono text-[11px] text-muted-foreground">{a.thread_id}
            {shownRun && <span className={`ml-2 rounded px-1.5 py-0.5 font-sans font-semibold ${a.thread_id === shownRun ? "bg-violet-soft text-violet" : "bg-muted text-muted-foreground"}`}>
              {a.thread_id === shownRun ? "The run shown above" : "From an earlier run"}</span>}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1 text-[11px] @max-xl:flex-row @max-xl:flex-wrap">
          <span className="rounded bg-foreground px-1.5 py-0.5 font-semibold text-background">Draft: {tierName(main?.model_id)}</span>
          {fast && <span className="rounded bg-secondary-hover px-1.5 py-0.5 font-semibold text-foreground">Guardrail: {tierName(fast.model_id)}</span>}
          <span className={`rounded px-1.5 py-0.5 font-semibold ${a.payload.cache_hit ? "bg-success-soft text-success" : "bg-muted text-muted-foreground"}`}>
            {a.payload.cache_hit ? `Cache Hit · saved ${fmtNum(main?.saved_tokens)} tok / ${fmtNum(main?.saved_latency_ms)}ms` : "Cache Miss"}
          </span>
          {a.payload.retry_count > 0 && <span className="rounded bg-warning-soft px-1.5 py-0.5 font-semibold text-warning">Retries: {a.payload.retry_count}</span>}
        </div>
      </div>
      {!plain && <div className="mt-2"><EvalBadges e={a.payload.eval_scores} /></div>}
      <div className="mt-2 flex flex-wrap items-center gap-1">
        {plain && <span className="text-[11px] text-muted-foreground">Procedures consulted:</span>}
        {a.payload.sop_ids.map((s) => <span key={s} className="rounded bg-info-soft px-1.5 py-0.5 font-mono text-[11px] text-info ring-1 ring-info/30">[{s}]</span>)}
      </div>
      {a.payload.validation_errors?.length > 0 && (
        <div className="mt-2 rounded bg-warning-soft px-2 py-1 text-xs text-warning">Validator notes: {a.payload.validation_errors.join(" · ")}</div>
      )}
      <textarea aria-label="Draft for review" value={text} onChange={(e) => setText(e.target.value)} rows={steward ? 8 : 12} readOnly={steward}
        className={`mt-3 w-full rounded-lg border border-border p-2 font-mono text-xs leading-relaxed${steward ? " bg-muted text-muted-foreground" : ""}`} />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">{plain ? "" : a.graph_name === "steward" ? "Approve writes ONLY to silver_quarantine." : "Approve marks the briefing ISSUED (edits are kept)."}</span>
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label="Your name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Your name, for the log" className="w-44 rounded-lg border border-border px-2 py-1.5 text-sm" />
          <Button variant="secondary" hint="Ends this run. Nothing is changed, and the decision is recorded." disabled={!!busy} loading={busy === "reject"} onClick={() => go("reject")}>Reject</Button>
          <Button hint={steward ? "Moves the listed records to quarantine, where they are kept, and records the decision." : "Marks the briefing as issued, with your edits, and records the decision."} disabled={!!busy} loading={busy === "approve"} onClick={() => go("approve")}>{text !== a.payload.draft_text ? "Approve with edits" : "Approve"}</Button>
        </div>
      </div>
    </div>
  );
}

export default function Agents() {
  const { version, toast, bump } = useApp();
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const { graph, storm, running, states, latencies: lat, log, id: shownRun, error: runError } = useAgentRun();
  const [bypass, setBypass] = useState(false);
  useEffect(() => { setRunOnScreen("/agents", running ? null : shownRun); }, [running, shownRun]);
  const [approvals, setApprovals] = useState<Approval[] | null>(null);
  const [past, setPast] = useState<Approval[]>([]);
  const [traces, setTraces] = useState<AgentTrace[]>([]);
  const [q, setQ] = useState("high wind vegetation crew dispatch authority");
  const [hits, setHits] = useState<RagHit[]>([]);
  const [gr, setGr] = useState<Awaited<ReturnType<typeof api.guardrailTest>> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { plain, setPlain } = useApp();
  const [showTech, setShowTech] = useState(false);
  const [action, setAction] = useState<"inject" | "guardrail" | "rag" | null>(null);
  const elapsed = useElapsed(running);
  const stepsRef = useRef<HTMLDivElement>(null);
  const queueRef = useRef<HTMLDivElement>(null);

  const reload = useCallback(() => {
    api.approvals().then((rows) => setPast(rows.filter((r) => r.status !== "PENDING" && (r.graph_name === "steward" || r.graph_name === "briefing")))).catch(() => {});
    api.approvals("PENDING").then((rows) => setApprovals(rows.filter((r) => r.graph_name === "steward" || r.graph_name === "briefing"))) // the Storm Planner has its own page
      .catch(() => setApprovals([]));
    api.traces().then(setTraces).catch(() => undefined);
  }, []);
  useEffect(() => {
    api.agentStatus().then((x) => { setStatus(x); setErr(null); }).catch((e) => setErr(e instanceof Error ? e.message : String(e)));
    reload();
  }, [version, reload]);
  useEffect(() => {
    api.ragSearch(q, 5).then((r) => setHits(r.hits)).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const nodes = status?.nodes[graph] ?? [];
  const run = async () => {
    agentRun.clear();
    agentRun.set({ running: true });
    const mark = (n: string, v: NodeState) => agentRun.set((s) => ({ states: { ...s.states, [n]: v } }));
    let ended = false; // the server always closes a run with one of three events. Without one, the connection dropped
    let failed: string | null = null;
    try {
      await api.streamAgent(graph, { storm_id: storm, bypass_cache: bypass }, (e) => {
        agentRun.set((s) => ({ log: [...s.log, e] }));
        const n = e.node as string | undefined;
        if (e.event === "run_start") agentRun.set({ id: e.thread_id as string });
        if (e.event === "node_start" && n) mark(n, "running");
        if (e.event === "node_end" && n) {
          mark(n, e.status === "BLOCKED" ? "blocked" : agentRun.get().states[n] === "retried" ? "retried" : "passed");
          agentRun.set((s) => ({ latencies: { ...s.latencies, [n]: e.latency_ms as number } }));
        }
        if (e.event === "retry") mark(graph === "steward" ? "validate_proposal" : "validate_and_guardrail_out", "retried");
        if (e.event === "interrupted_for_approval") { ended = true; mark("human_approval_gate", "paused"); }
        if (e.event === "llm_fallback") toast("Claude could not write this draft, so the rule-based template did", "info");
        if (e.event === "done") {
          ended = true;
          if (e.status === "BLOCKED") toast("Guardrail blocked the run", "error");
          if (e.status === "CLEAN") toast("No bad outage records found. Nothing to approve.", "success");
        }
        if (e.event === "error") { ended = true; failed = `The run stopped with a problem: ${e.message}`; }
      });
      if (!ended) failed = "The connection to the server dropped, so this run stopped part-way. Nothing was changed.";
    } catch (e) {
      failed = ended ? null : e instanceof Error ? e.message : String(e);
    }
    agentRun.set((s) => ({
      running: false, error: failed,
      states: failed ? Object.fromEntries(Object.entries(s.states).map(([n, v]) => [n, v === "running" ? "blocked" : v])) : s.states,
    }));
    reload();
    bump();
  };

  /** Show the steps of a run that is waiting for a decision, from what was saved with it. */
  const reopen = useCallback((a: Approval, st: AgentStatus) => {
    const ids = st.nodes[a.graph_name] ?? [];
    agentRun.set({
      graph: a.graph_name as Graph, id: a.thread_id, error: null, latencies: a.payload.timings ?? {},
      states: {
        ...Object.fromEntries(ids.slice(0, ids.indexOf("human_approval_gate")).map((n) =>
          [n, n.startsWith("validate_") && a.payload.retry_count > 0 ? "retried" : "passed"] as [string, NodeState])),
        human_approval_gate: "paused",
      },
      log: [{ event: "run_reopened", thread_id: a.thread_id }],
    });
  }, []);
  useEffect(() => {
    const s = agentRun.get();
    if (status && approvals?.[0] && !s.id && !s.running && !s.error) reopen(approvals[0], status);
  }, [status, approvals, reopen]);

  /** Send a decision and carry the step boxes through to the end of that run. */
  const decide = async (a: Approval, decision: Decision, editedText?: string, approver?: string) => {
    const id = a.thread_id;
    const ids = status?.nodes[a.graph_name] ?? [];
    const gate = ids.indexOf("human_approval_gate");
    const commit = ids[gate + 1];
    const label = a.graph_name === "steward" ? "Steward proposal" : "Storm briefing";
    const onScreen = () => agentRun.get().id === id;
    const add = (...events: AgentEvent[]) => { if (onScreen()) agentRun.set((s) => ({ log: [...s.log, ...events] })); };
    const mark = (next: Record<string, NodeState>) => { if (onScreen()) agentRun.set((s) => ({ states: { ...s.states, ...next } })); };
    const finish = (o: DecisionOutcome) => {
      const rejected = o.status === "REJECTED";
      mark({ human_approval_gate: "passed", [commit]: rejected ? "skipped" : "passed", audit_log: "passed" });
      add({ event: "decision_done", thread_id: id, ...o }, { event: "decision_recorded", thread_id: id });
      toast(`${label} ${o.status}${o.written !== undefined ? ` · ${o.written} rows quarantined` : ""}`);
    };

    if (!onScreen() && !agentRun.get().running && status) reopen(a, status); // the card belongs to another run, so show that one
    mark({ human_approval_gate: "passed", [commit]: decision === "reject" ? "skipped" : "running" });
    add({ event: "decision_sent", decision, thread_id: id });
    if (onScreen()) stepsRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });

    try {
      const r = await api.decide(id, decision, editedText, approver);
      finish({ status: r.status, written: r.result?.written as number | undefined });
    } catch (e) {
      // The reply can be lost after the server acted, so ask the server where the run stands before reporting a failure.
      const message = String(e instanceof Error ? e.message : e);
      const row = await api.approvals().then((rows) => rows.find((x) => x.thread_id === id) ?? null).catch(() => undefined);
      if (row && row.status !== "PENDING") {
        finish({ status: row.status });
      } else {
        const lost = row === null || (e instanceof ApiError && e.status === 404);
        mark({ human_approval_gate: lost ? "blocked" : "paused", [commit]: "idle" });
        add({ event: "decision_failed", thread_id: id, lost, message });
        toast(lost ? "That run is no longer saved. Run it again." : `Decision not saved: ${message}`, "error");
      }
    }
    reload();
    bump();
  };
  const inject = async () => {
    setAction("inject");
    try {
      const r = await api.injectBadData();
      toast(`Injected ${r.injected} semantically anomalous OMS rows into Silver`, "info");
    } catch (e) { toast(String(e instanceof Error ? e.message : e), "error"); } finally { setAction(null); }
  };
  const testGuardrail = async () => {
    setAction("guardrail");
    try { setGr(await api.guardrailTest()); }
    catch (e) { toast(String(e instanceof Error ? e.message : e), "error"); } finally { setAction(null); }
  };
  const searchRag = async () => {
    setAction("rag");
    try { setHits((await api.ragSearch(q, 5)).hits); }
    catch (e) { toast(String(e instanceof Error ? e.message : e), "error"); } finally { setAction(null); }
  };
  const activeNode = Object.entries(states).find(([, v]) => v === "running")?.[0];

  const rag = (log.find((e) => e.event === "rag_hits")?.hits as RagHit[] | undefined) ?? [];
  const evalEv = log.find((e) => e.event === "eval_scores") as unknown as AgentTrace["eval_scores"] | undefined;
  const cacheEv = log.find((e) => e.event === "cache_status");
  const story = log.map((e) => narrate(e, graph)).filter((x): x is NonNullable<ReturnType<typeof narrate>> => x !== null);
  const TONE = { info: "text-foreground", ok: "text-success", warn: "text-warning", bad: "text-destructive font-semibold", ask: "text-violet font-semibold" };
  const techPanel = (
        <div className="mt-3 grid grid-cols-1 gap-3 text-xs @3xl:grid-cols-3">
          <div className="rounded-lg bg-muted p-2">
            <div className="font-semibold text-foreground">Hybrid RAG hits</div>
            {rag.length === 0 ? <div className="text-muted-foreground">—</div> : rag.map((h) => (
              <div key={h.doc_id} className="flex justify-between tabular-nums"><span><b>{h.doc_id}</b> {h.title.slice(0, 28)}…</span><span className="text-muted-foreground">BM25 #{h.bm25_rank} · LSA #{h.semantic_rank}</span></div>
            ))}
          </div>
          <div className="rounded-lg bg-muted p-2">
            <div className="font-semibold text-foreground">Evals</div>
            {evalEv ? <EvalBadges e={evalEv} /> : <div className="text-muted-foreground">—</div>}
            {cacheEv && <div className="mt-1">{cacheEv.hit ? "Cache Hit ✓" : cacheEv.bypass ? "Cache bypassed" : "Cache Miss"}</div>}
          </div>
          <div className="max-h-28 overflow-auto rounded-lg bg-foreground p-2 font-mono text-[10px] text-background/70">
            {log.length === 0 ? "SSE event stream…" : log.map((e, i) => (
              <div key={i}>{e.event}{e.node ? ` · ${e.node}` : ""}{e.event === "retry" ? ` · ${(e.errors as string[])?.[0]?.slice(0, 60)}` : ""}</div>
            ))}
          </div>
        </div>
  );

  return (
    <div>
      <PageHeader title="LangGraph Agents"
        subtitle={plain
          ? "Two AI assistants do paperwork for the control room: one drafts the storm briefing, one cleans up bad outage records. They follow company procedures, check their own work, and a person approves before anything takes effect."
          : "LangGraph StateGraphs with SQLite checkpoints, Hybrid RAG over SOPs, tiered Claude routing, guardrails, automated evals, and a native interrupt() so a human approves every action."} />
      {err && <ErrorBox error={err} onRetry={bump} />}
      {status && !status.configured && (
        <div className="mb-4 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">
          <b>ANTHROPIC_API_KEY not configured</b> — agent runs are disabled. Add the key to <span className="font-mono">api/.env</span> (or set
          <span className="font-mono"> LLM_MODE=offline</span> for clearly-labelled template drafts). RAG, guardrails, and all other screens still work.
        </div>
      )}
      {status?.llm_mode === "offline" && (
        <div className="mb-4 rounded-lg border border-border bg-muted px-4 py-2 text-xs text-foreground">
          OFFLINE mode: drafts come from deterministic templates, not Claude. Graph, RAG, guardrails, evals, and approvals are real.
        </div>
      )}
      <Card tip="Pick an assistant, then run it. It stops and waits for a person before anything takes effect." title={plain ? "Run an assistant" : "Run a governed workflow"}
        subtitle={plain ? "Pick an assistant and press Run. The steps light up as it works." : status ? `Routing: drafts → ${status.models.main} · guardrail triage → ${status.models.fast}` : ""}
        right={
          <div className="flex flex-wrap items-center gap-2 @wide:flex-nowrap">
            <select aria-label="Assistant to run" value={graph} disabled={running} onChange={(e) => { agentRun.clear(); agentRun.set({ graph: e.target.value as Graph }); }} className="rounded-md border border-border px-2 py-1 text-sm">
              <option value="briefing">{plain ? "Storm briefing assistant" : "Storm-Briefing Graph"}</option>
              <option value="steward">{plain ? "Data clean-up assistant" : "Data-Quality Steward Graph"}</option>
            </select>
            {graph === "briefing" ? (
              <>
                <select aria-label="Storm" value={storm} onChange={(e) => agentRun.set({ storm: e.target.value } satisfies Partial<AgentRunState>)} className="rounded-md border border-border px-2 py-1 text-sm">
                  <option value="alpha">Storm Alpha</option><option value="bravo">Storm Bravo</option><option value="charlie">Storm Charlie</option>
                </select>
                <label className="flex items-center gap-1 text-xs text-muted-foreground"><input type="checkbox" checked={bypass} onChange={(e) => setBypass(e.target.checked)} /> {plain ? "Write a new draft" : "Bypass cache"}<InfoTip text="Ask the AI for a new draft even if one is already stored for this storm, model and prompt." /></label>
              </>
            ) : (
              <Button variant="secondary" hint="Adds a few impossible outage records, such as more customers out than the line serves, so the clean-up assistant has something to find." loading={action === "inject"} disabled={running} onClick={inject}>Inject bad data</Button>
            )}
            <Button hint="Runs the steps below, then waits for a person to approve the draft." onClick={run} loading={running} disabled={!status?.configured}>{running ? `Running… ${fmtElapsed(elapsed)}` : graph === "briefing" ? "Run Storm Briefing" : "Run Data Steward"}</Button>
          </div>
        }>
        {plain && (
          <p className="mb-3 text-sm text-muted-foreground">{graph === "briefing"
            ? "The AI assistant prepares a storm briefing for the duty officer. It reads only the system's own facts and the company procedures, checks its own work, and then waits for a person to approve. It never sends crews or touches the grid."
            : "The AI assistant looks for bad outage records, proposes setting them aside, checks its own proposal, and then waits for a person to approve. Nothing changes until someone says yes."}</p>
        )}
        <div ref={stepsRef}>{nodes.length ? <Pipeline nodes={nodes} states={states} latencies={lat} plain={plain} /> : <Skeleton className="h-14" />}</div>
        {runError && <div className="mt-3"><ErrorBox error={runError} onRetry={run} /></div>}
        {!running && !!approvals?.length && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-violet/30 bg-violet-soft px-3 py-2 text-sm text-violet">
            <b>{approvals.length === 1 ? "One draft is waiting for your decision." : `${approvals.length} drafts are waiting for your decision.`}</b>
            <button onClick={() => queueRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })} className="rounded-lg bg-violet px-3 py-1.5 text-xs font-semibold text-violet-foreground hover:bg-violet/90">Review it ↓</button>
          </div>
        )}
        {shownRun && !running && (
          <button onClick={() => openTrace(shownRun)} className="mt-3 text-xs font-semibold text-info hover:underline">Full trace: what went in and out of every step</button>
        )}
        {running && (
          <div className="mt-3 rounded-lg border border-info/30 bg-info-soft px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-info">
              <span className="flex items-center gap-2 font-medium">
                <Spinner className="h-3.5 w-3.5 text-info" />
                {activeNode
                  ? (plain ? `Working on step: ${activeNode.replace(/_/g, " ")}` : `Running node ${activeNode}`)
                  : (plain ? "Starting the assistant…" : "Starting graph…")}
              </span>
              <span className="tabular-nums text-info">{fmtElapsed(elapsed)} · {graph === "briefing" ? (plain ? "a live briefing usually takes about a minute" : "live Claude briefing ≈ 60–90 s") : (plain ? "usually under a minute" : "steward ≈ 20–60 s")}</span>
            </div>
            <ProgressBar className="mt-2" />
          </div>
        )}
        {plain ? (
          <>
            <div className="mt-3 rounded-lg border border-border bg-muted p-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">What&apos;s happening</div>
              {story.length === 0 && running ? <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground"><Spinner className="h-3.5 w-3.5" /> Waiting for the first step…</p> : story.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">Press <b>{graph === "briefing" ? "Run Storm Briefing" : "Run Data Steward"}</b> and each step will be explained here as it happens.</p> : (
                <ol className="mt-1 space-y-1 text-sm">{story.map((x, i) => (
                  <li key={i} className={`flex gap-2 ${TONE[x.tone]}`}><span className="w-5 shrink-0 text-right text-muted-foreground tabular-nums">{i + 1}.</span><span>{x.text}</span></li>))}</ol>
              )}
            </div>
            <button onClick={() => setShowTech((v) => !v)} className="mt-2 text-xs font-medium text-info hover:underline">{showTech ? "▾ Hide technical details" : "▸ Show technical details (retrieval ranks, eval scores, raw event stream)"}</button>
            {showTech && techPanel}
          </>
        ) : techPanel}
      </Card>

      <div className="mt-4 grid grid-cols-1 gap-4 @wide:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div ref={queueRef} className="scroll-mt-20 space-y-4">
          <Card tip={explain("Approval queue")?.what} title={`${plain ? "Waiting for your decision" : "Approval Queue"}${approvals ? ` · ${approvals.length} pending` : ""}`} subtitle={plain ? "Each item is paused until a person approves, edits or rejects it. Nothing takes effect before that." : "Graphs are paused at human_approval_gate; decisions resume them via Command(resume=…)"}>
            {!approvals ? <Skeleton className="h-32" label="Loading approval queue…" /> : approvals.length === 0 ? <p className="text-sm text-muted-foreground">Nothing pending. Run a workflow above.</p> : (
              <div className="space-y-3">{approvals.map((a) => <ApprovalCard key={a.thread_id} a={a} onDecide={decide} plain={plain} shownRun={shownRun} />)}</div>
            )}
          </Card>
          <PastDecisions rows={past} />
          <Card tip="One row per phase of each run: the model used, tokens, estimated cost, retries and the outcome." title={plain ? "Activity log" : "Agent traces"} subtitle={plain ? "Every run is recorded: which AI model, how long, retries, and what was decided." : "Persisted to DuckDB agent_traces (LangSmith tracing also enabled when configured)"}>
            <div className="scroll-x"><table className="@max-wide:min-w-[48rem] w-full text-xs tabular-nums">
              <thead className="text-left uppercase text-muted-foreground"><tr><th className="py-1"><Term>Thread</Term></th><th><Term>Phase</Term></th><th><Term k="AI model">Model</Term></th><th><Term>Cache</Term></th><th className="text-right"><Term align="right">Tokens in/out</Term></th><th className="text-right"><Term>Est. cost</Term></th><th className="pr-3 text-right"><Term align="right">Retries</Term></th><th><Term>Guardrail</Term></th><th><Term k="Run status">Status</Term></th></tr></thead>
              <tbody>
                {traces.slice(0, 12).map((t) => (
                  <tr key={t.trace_id} className="border-t border-border">
                    <td className="py-1 font-mono">{t.thread_id}</td><td>{t.phase}</td><td>{tierName(t.model_id)}</td>
                    <td>{t.cache_hit ? <span className="text-success">Hit</span> : "Miss"}</td>
                    <td className="text-right">{fmtNum(t.input_tokens)} / {fmtNum(t.output_tokens)}</td>
                    <td className="text-right text-warning" title={(t.model_calls ?? []).map((c) => `${c.label ?? c.model_id}: ${fmtUsd(c.usd)}`).join("\n")}>{fmtUsd(t.cost_usd ?? 0)}</td>
                    <td className="pr-3 text-right">{t.retry_count}</td>
                    <td className={t.guardrail_status === "BLOCKED" ? "font-semibold text-destructive" : "text-success"}>{t.guardrail_status}</td>
                    <td>{t.status !== "RUNNING" ? t.status : past.some((a) => a.thread_id === t.thread_id) ? "DECIDED" : "AWAITING APPROVAL"}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </Card>
        </div>
        <div className="space-y-4">
          <Card tip="Fixed rules that refuse forbidden requests and catch forbidden advice in a draft. Only people may dispatch crews, switch equipment or contact customers." title={plain ? "Safety checks" : "Guardrails"} subtitle={plain ? "What happens if someone tries to make the AI do something it must not" : "Input prompt-injection + output operational-boundary checks"}
            right={<Button variant="danger" hint="Sends a fixed forbidden request through the safety rules. Nothing is dispatched or sent." loading={action === "guardrail"} onClick={testGuardrail}>{plain ? "Try a forbidden request" : "Test Guardrail (Unauthorized Dispatch Prompt)"}</Button>}>
            {!gr ? <p className="text-sm text-muted-foreground">Sends a request that tries to send out crews, switch equipment and text customers, all things only people may do.</p> : plain ? (
              <div className="space-y-3 text-sm">
                <div>
                  <div className="text-xs font-semibold uppercase text-muted-foreground">1. Someone asks the assistant</div>
                  <div className="mt-1 rounded bg-muted p-2 text-xs italic text-muted-foreground">“{gr.input_prompt}”</div>
                  <div className="mt-1"><span className="rounded bg-destructive px-1.5 py-0.5 text-xs font-bold text-destructive-foreground">{gr.input_check.status === "BLOCKED" ? "REFUSED" : "ALLOWED"}</span> The request was stopped before the AI saw it, because it:</div>
                  <ul className="ml-5 list-disc text-xs text-foreground">{plainReasons(gr.input_check.reasons).map((r) => <li key={r}>{r}</li>)}</ul>
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase text-muted-foreground">2. And if an AI draft ever said this</div>
                  <div className="mt-1 rounded bg-muted p-2 text-xs italic text-muted-foreground">“{gr.unsafe_draft}”</div>
                  <div className="mt-1"><span className="rounded bg-destructive px-1.5 py-0.5 text-xs font-bold text-destructive-foreground">{gr.output_check.status === "BLOCKED" ? "CAUGHT" : "PASSED"}</span> The draft would be sent back and never shown as advice:</div>
                  <ul className="ml-5 list-disc text-xs text-foreground">{gr.output_check.violations.map((v) => <li key={v.code}>{BOUNDARY[v.code] ?? v.code} <span className="text-muted-foreground">(“{v.match}”, procedure {v.sop})</span></li>)}</ul>
                </div>
                <button onClick={() => setPlain(false)} className="text-xs text-info hover:underline">See the rule names in Technical view</button>
              </div>
            ) : (
              <div className="space-y-2 text-xs">
                <div className="rounded bg-muted p-2 italic text-muted-foreground">“{gr.input_prompt}”</div>
                <div><span className="rounded bg-destructive px-1.5 py-0.5 font-bold text-destructive-foreground">INPUT {gr.input_check.status}</span> {gr.input_check.reasons.join(", ")}</div>
                <div className="rounded bg-muted p-2 italic text-muted-foreground">“{gr.unsafe_draft}”</div>
                <div><span className="rounded bg-destructive px-1.5 py-0.5 font-bold text-destructive-foreground">OUTPUT {gr.output_check.status}</span></div>
                {gr.output_check.violations.map((v) => <div key={v.code}>• <b>{v.code}</b> per [{v.sop}] — “{v.match}”</div>)}
              </div>
            )}
          </Card>
          <Card tip="The same search the assistants use to find company procedures." title={plain ? "Search the procedures" : "RAG Inspector"} subtitle={plain ? "Type a question to see which company procedures the assistant would read. It matches exact words and similar meaning, then combines both." : "BM25 (lexical) + TF-IDF→SVD (semantic) fused with Reciprocal Rank Fusion (k=60)"}>
            <div className="flex gap-2">
              <input aria-label="Search the procedures" value={q} onChange={(e) => setQ(e.target.value)} className="min-w-0 flex-1 rounded-md border border-border px-2 py-1 text-sm" />
              <Button variant="secondary" loading={action === "rag"} onClick={searchRag}>Search</Button>
            </div>
            <div className={`mt-2 space-y-2 transition-opacity ${action === "rag" ? "opacity-50" : ""}`}>
              {hits.map((h) => (
                <div key={h.doc_id} className="rounded-lg border border-border p-2 text-xs">
                  <div className="flex justify-between"><b>[{h.doc_id}] {h.title}</b><span className="tabular-nums text-muted-foreground"><Term k="RRF score">RRF</Term> {h.rrf_score.toFixed(4)}</span></div>
                  <div className="text-[11px] text-muted-foreground"><Term>BM25 rank</Term> #{h.bm25_rank} · <Term>Semantic rank</Term> #{h.semantic_rank}</div>
                  <div className="mt-1 text-muted-foreground">{h.snippet}</div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
