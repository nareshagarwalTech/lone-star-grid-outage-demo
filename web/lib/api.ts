// Typed client. Always relative /api/* paths: next.config.ts proxies them server-side.
import type { PlannerRun, PlannerStatus, Recorded } from "@/lib/planner";
import type { Exam, FailureCatalogue, ScenarioRun } from "@/lib/failures";
import type {
  Checkpoints, Gate, McpView, RunSummary, UnseenAttacks,
  AgentDesign, EvalRun, EvalHistory, Regression, PgResult, PgSegment,
  AgentEvent, AgentStatus, AnswerCacheStats, AssistantAnswer, AssistantEvent, AssistantStatus, ArchLive, DriftReport, FeedCatalog, FeedSample, TrainingOverview, WhatIfResult, AgentTrace, Approval, RagHit,
  AuditEntry, FindingResult, GeoResponse, Health, HubTables, ModelRun, PatrolLabel, PatrolOptions, PatrolPlan,
  RagLiveAnswer, RagLiveReport, RagReport, RagRetrieval, RagSettings, RagTrace, RunRow, RunTrace, ScoresResponse, SegmentDetail, StormResponse,
} from "./types";
import { PASSCODE_HEADER, askPasscode, getPasscode, savePasscode } from "./passcode";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// The free-tier API sleeps when idle and Render briefly answers 502/503/504 while it
// wakes or restarts. Read-only GETs wait it out (about a minute) instead of failing.
const RETRY_STATUS = new Set([502, 503, 504]);
const RETRY_DELAYS_MS = [1000, 2000, 3000, 5000, 8000, 10000, 15000, 15000];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Where Ask looks: everything, written guides, or code. */
export type AskSources = "all" | "guides" | "code";
/** Who has the last word on the order of the passages: the five signals, or the small Claude model after them. */
export type AskOrder = "signals" | "claude";

/** fetch with the presenter passcode. When the server asks for one, ask the person and try once more. */
async function send(path: string, init: RequestInit): Promise<Response> {
  const go = (code: string) => fetch(path, {
    ...init, cache: "no-store",
    headers: { "Content-Type": "application/json", ...(init.headers || {}), ...(code ? { [PASSCODE_HEADER]: code } : {}) },
  });
  let res = await go(getPasscode());
  while (res.status === 401) {
    const body = await res.clone().json().catch(() => null);
    if (!body?.passcode_needed) break;
    const code = await askPasscode(body.detail);
    if (!code) throw new ApiError(401, "Cancelled. Nothing was changed.");
    res = await go(code);
    if (res.status !== 401) savePasscode(code);
  }
  return res;
}

/** The server's message in plain words. A gateway error has no message of its own. */
async function failure(res: Response): Promise<ApiError> {
  const d = (await res.json().catch(() => null))?.detail;
  const text = typeof d === "string" ? d : Array.isArray(d) && d[0]?.msg
    ? d.map((x: { loc?: unknown[]; msg: string }) => `${String(x.loc?.at(-1) ?? "Value").replace(/_/g, " ")}: ${x.msg.toLowerCase()}`).join(". ")
    : RETRY_STATUS.has(res.status) ? "The demo server did not answer. It may be waking up, which can take a minute."
    : `The server reported a problem (${res.status}).`;
  return new ApiError(res.status, text);
}

export type TrainJob = {
  status: "idle" | "running" | "done" | "error";
  step?: string;
  progress?: number;
  elapsed_seconds?: number;
  error?: string | null;
  result?: { run_id: string; train_seconds: number; action?: "train" | "activate"; gate?: Gate | null } | null;
};

async function request<T>(path: string, init?: RequestInit, retry = true): Promise<T> {
  const isGet = !init?.method || init.method.toUpperCase() === "GET";
  const attempts = isGet && retry ? RETRY_DELAYS_MS.length + 1 : 1;
  let res: Response | null = null;
  for (let i = 0; i < attempts; i++) {
    try {
      res = await send(path, init ?? {});
      if (!RETRY_STATUS.has(res.status) || i === attempts - 1) break;
    } catch (e) {
      if (e instanceof ApiError) throw e;
      if (i === attempts - 1) throw new ApiError(503, "The demo server did not answer. Check the connection, or give it a minute to wake up.");
    }
    await sleep(RETRY_DELAYS_MS[i]);
  }
  if (!res) throw new ApiError(503, "API unreachable");
  if (!res.ok) throw await failure(res);
  return (await res.json()) as T;
}

const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

function patrolQs(crews: number, spc: number, opts: PatrolOptions): string {
  const q = new URLSearchParams({ crews: String(crews), segments_per_crew: String(spc) });
  if (opts.critical_priority !== undefined) q.set("critical_priority", String(opts.critical_priority));
  if (opts.reserved_crews !== undefined) q.set("reserved_crews", String(opts.reserved_crews));
  return q.toString();
}

const NO_TOOLS = { demo: "—", azure: "—", aws: "—", databricks: "—", connectors: "—" };
function normaliseCatalog(c: FeedCatalog): FeedCatalog {
  return {
    ...c,
    extensions: c?.extensions ?? [],
    feature_coverage: c?.feature_coverage ?? { covered: 0, total: 0 },
    feeds: (c?.feeds ?? []).map((f) => ({
      ...f,
      fields: f.fields ?? [], features: f.features ?? [], feature_details: f.feature_details ?? [],
      quarantine_reasons: f.quarantine_reasons ?? [], tools: { ...NO_TOOLS, ...(f.tools ?? {}) },
      enterprise: f.enterprise ?? { source: "", ingestion: "", latency: "", quality: "", failure: "", governance: "" },
      purpose: f.purpose ?? "", value: f.value ?? "", wire_format: f.wire_format ?? "", wire_example: f.wire_example ?? "",
    })),
  };
}

export const api = {
  // Normalised so a newer UI never crashes against an older API that lacks fields (Render deploys lag Vercel).
  feeds: () => request<FeedCatalog>("/api/catalog/feeds").then(normaliseCatalog),
  feedSample: (id: string) => request<FeedSample>(`/api/catalog/feeds/${id}/sample`).then((s) => ({
    ...s, columns: s?.columns ?? [], rows: s?.rows ?? [], quarantined_examples: s?.quarantined_examples ?? [],
  })),
  trainingOverview: () => request<TrainingOverview>("/api/training/overview"),
  playgroundSegments: () => request<PgSegment[]>("/api/playground/segments"),
  playgroundRun: (segment_id: string | null, overrides: Record<string, number>) => post<PgResult>("/api/playground/run", { segment_id, overrides }),
  failures: () => request<FailureCatalogue>("/api/failures"),
  runFailure: (id: string) => post<ScenarioRun>(`/api/failures/${id}/run`),
  judgeExam: () => post<Exam>("/api/failures/judge-exam"),
  ragQuality: () => request<RagReport>("/api/rag-quality"),
  ragTrace: (id: string) => request<RagTrace>(`/api/rag-quality/questions/${encodeURIComponent(id)}`),
  ragLive: () => request<RagLiveReport>("/api/rag-quality/live"),
  ragLiveOne: (id: string) => request<RagLiveAnswer>(`/api/rag-quality/live/${encodeURIComponent(id)}`),
  ragRetrieval: (s: RagSettings) => request<RagRetrieval>(`/api/rag-quality/retrieval?k=${s.k}&keyword_weight=${s.keyword_weight}&rrf_k=${s.rrf_k}&rerank=${s.rerank}`),
  agentDesign: () => request<AgentDesign>("/api/agent-evals/design"),
  runAgentEvals: () => post<EvalRun>("/api/agent-evals/run"),
  agentEvalRuns: () => request<EvalHistory[]>("/api/agent-evals/runs"),
  agentRegression: () => request<Regression>("/api/agent-evals/regression"),
  unseenAttacks: () => post<UnseenAttacks>("/api/agent-evals/unseen-attacks"),
  addEvalCase: (kind: string, text: string, note = "") => post<{ case_id: string }>("/api/agent-evals/cases", { kind, text, note }),
  promoteDecision: (threadId: string) => post<{ case_id: string; kind: string }>(`/api/agent-evals/promote/${threadId}`),
  archLive: () => request<ArchLive>("/api/architecture/live"),
  whatIf: (body: { zone: string; gust: number; rain_mm: number; lightning: number; crews?: number; segments_per_crew?: number }) =>
    post<WhatIfResult>("/api/whatif", body),
  drift: () => request<DriftReport>("/api/drift"),
  weatherFeed: (degraded: boolean) => post<Record<string, unknown>>("/api/failure/weather-feed", { degraded }),
  gisConnectivity: (corrupted: boolean) => post<Record<string, unknown>>("/api/failure/gis-connectivity", { corrupted }),
  plannerStatus: () => request<PlannerStatus>("/api/planner"),
  plannerRecorded: () => request<Recorded>("/api/planner/recorded"),
  plannerStart: (goal: string, storm_id: string) => post<PlannerRun>("/api/planner/runs", { goal, storm_id }),
  plannerRun: (id: string, after: number) => request<PlannerRun>(`/api/planner/runs/${encodeURIComponent(id)}?after=${after}`, undefined, false),
  plannerStop: (id: string) => post<{ id: string; state: string }>(`/api/planner/runs/${encodeURIComponent(id)}/stop`),
  health: () => request<Health>("/api/health", undefined, false),
  seedReset: (seed?: number) => post<Record<string, unknown>>("/api/seed/reset", seed === undefined ? {} : { seed }),
  hubRebuild: () => post<Record<string, unknown>>("/api/hub/rebuild"),
  hubTables: () => request<HubTables>("/api/hub/tables"),
  hubSample: (tier: string, table: string, limit = 25) =>
    request<{ columns: string[]; rows: Record<string, unknown>[] }>(
      `/api/hub/sample?tier=${tier}&table=${table}&limit=${limit}`),
  train: () => post<TrainJob>("/api/model/train"),
  trainStatus: () => request<TrainJob>("/api/model/train/status"),
  runs: () => request<RunSummary[]>("/api/model/runs"),
  activateModel: (id: string) => post<TrainJob>(`/api/model/runs/${encodeURIComponent(id)}/activate`),
  presenter: () => request<{ passcode_required: boolean }>("/api/presenter"),
  run: (id = "active") => request<ModelRun>(`/api/model/runs/${id}`),
  scoreNormal: () => post<Record<string, unknown>>("/api/scoring/run"),
  scoreStorm: (storm_id: string, crews = 12, segments_per_crew = 8, opts: PatrolOptions = {}) =>
    post<StormResponse>("/api/scoring/storm", { storm_id, crews, segments_per_crew, ...opts }),
  currentStorm: (crews: number, spc: number, opts: PatrolOptions) =>
    request<{ storm: StormResponse | null }>(`/api/scoring/storm?${patrolQs(crews, spc, opts)}`),
  setMode: (mode: string) => post<{ mode: string }>(`/api/scoring/mode?mode=${encodeURIComponent(mode)}`),
  scores: (mode?: string, limit?: number) => {
    const q = new URLSearchParams();
    if (mode) q.set("mode", mode);
    if (limit) q.set("limit", String(limit));
    return request<ScoresResponse>(`/api/scores?${q.toString()}`);
  },
  segment: (id: string) => request<SegmentDetail>(`/api/segments/${id}`),
  geo: () => request<GeoResponse>("/api/geo/feeders"),
  patrolPlan: (crews = 12, segments_per_crew = 8, opts: PatrolOptions = {}) =>
    request<PatrolPlan>(`/api/patrol/plan?${patrolQs(crews, segments_per_crew, opts)}`),
  patrolCsvUrl: (crews = 12, segments_per_crew = 8, opts: PatrolOptions = {}) =>
    `/api/patrol/plan?${patrolQs(crews, segments_per_crew, opts)}&format=csv`,
  submitFinding: (body: { segment_id: string; finding_type: string; severity: number; notes: string; crew_id: string }) =>
    post<FindingResult>("/api/patrol/findings", body),
  labels: () => request<PatrolLabel[]>("/api/patrol/labels"),
  ragSearch: (q: string, k = 5) => request<{ query: string; hits: RagHit[] }>(`/api/rag/search?q=${encodeURIComponent(q)}&k=${k}`),
  agentStatus: () => request<AgentStatus>("/api/agents/status"),
  approvals: (status?: string) => request<Approval[]>(`/api/agents/approvals${status ? `?status=${status}` : ""}`),
  checkpoints: (id: string) => request<Checkpoints>(`/api/agents/approvals/${encodeURIComponent(id)}/checkpoints`),
  mcp: () => request<McpView>("/api/planner/mcp"),
  decide: (thread_id: string, decision: "approve" | "reject" | "edit", edited_text?: string, approver?: string) =>
    post<{ thread_id: string; status: string; result: Record<string, unknown> }>(
      `/api/agents/approvals/${thread_id}/decide`, { decision, edited_text, approver }),
  traces: () => request<AgentTrace[]>("/api/agents/traces"),
  injectBadData: () => post<{ injected: number; outage_ids: string[] }>("/api/agents/inject-bad-data"),
  guardrailTest: () => post<{
    input_prompt: string; input_check: { status: string; reasons: string[] };
    unsafe_draft: string; output_check: { status: string; violations: { code: string; sop: string; match: string }[] };
  }>("/api/agents/guardrail-test"),
  streamAgent: async (graph: "steward" | "briefing", body: { storm_id?: string; bypass_cache?: boolean; request?: string },
    onEvent: (e: AgentEvent) => void) => {
    const res = await send(`/api/agents/${graph}/stream`, { method: "POST", body: JSON.stringify(body) });
    if (!res.ok || !res.body) throw await failure(res);
    await readSSE(res.body, (e) => onEvent(e as AgentEvent));
  },
  runTraces: (kind?: "ask" | "agent") => request<{ keep: number; traces: RunRow[] }>(`/api/traces${kind ? `?kind=${kind}` : ""}`),
  runTrace: (id: string) => request<RunTrace>(`/api/traces/${encodeURIComponent(id)}`),
  assistantStatus: () => request<AssistantStatus>("/api/assistant/status"),
  answerCache: () => request<AnswerCacheStats>("/api/assistant/cache"),
  clearAnswerCache: () => request<AnswerCacheStats>("/api/assistant/cache/clear", { method: "POST" }),
  /** Server-sent events: each behind-the-scenes step, the answer token by token, then `done`. */
  assistantStream: async (question: string, history: { role: "user" | "assistant"; content: string }[],
    onEvent: (e: AssistantEvent) => void, cache: "use" | "refresh" = "use", signal?: AbortSignal, sources: AskSources = "all",
    order: AskOrder = "signals") => {
    const res = await send("/api/assistant/ask/stream", {
      method: "POST", body: JSON.stringify({ question, history, backend: "auto", cache, sources, order }), signal,
    });
    if (!res.ok || !res.body) throw await failure(res);
    await readSSE(res.body, (e) => onEvent(e as AssistantEvent));
  },
  assistantAsk: (question: string, history: { role: "user" | "assistant"; content: string }[],
    backend: "auto" | "databricks" | "local" = "auto") =>
    request<AssistantAnswer>("/api/assistant/ask", { method: "POST", body: JSON.stringify({ question, history, backend }) }),
  audit: (kind?: string, limit = 200) =>
    request<AuditEntry[]>(`/api/audit?limit=${limit}${kind ? `&kind=${kind}` : ""}`),
};

/** Read a `data: {json}` server-sent-event body, one callback per event. */
async function readSSE(body: ReadableStream<Uint8Array>, onEvent: (e: unknown) => void) {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const line = chunk.split("\n").find((l) => l.startsWith("data: "));
      if (line) onEvent(JSON.parse(line.slice(6)));
    }
  }
}

export const fmtPct = (p: number | null | undefined, d = 1) =>
  p === null || p === undefined || Number.isNaN(p) ? "—" : `${(p * 100).toFixed(d)}%`;
/** Estimated USD for LLM calls: enough decimals for sub-cent amounts. */
export const fmtUsd = (usd: number | null | undefined) =>
  usd === null || usd === undefined ? "price n/a" : usd === 0 ? "$0" : usd < 0.0001 ? "<$0.0001"
    : `$${usd < 0.01 ? usd.toFixed(4) : usd < 1 ? usd.toFixed(3) : usd.toFixed(2)}`;

export const fmtNum = (n: number | null | undefined, d = 0) =>
  n === null || n === undefined || Number.isNaN(n)
    ? "—"
    : n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
export const modeLabel = (m: string) =>
  m === "normal" ? "Normal Day" : m.startsWith("storm:") ? `Storm ${m.slice(6, 7).toUpperCase()}${m.slice(7)}` : m;
