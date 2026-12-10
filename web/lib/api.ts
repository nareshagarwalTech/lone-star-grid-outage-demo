// Typed client. Always relative /api/* paths: next.config.ts proxies them server-side.
import type {
  AuditEntry, FindingResult, GeoResponse, Health, HubTables, ModelRun, PatrolLabel, PatrolPlan,
  ScoresResponse, SegmentDetail, StormResponse,
} from "./types";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    cache: "no-store",
  });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      msg = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail ?? body);
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, msg);
  }
  return (await res.json()) as T;
}

const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

export const api = {
  health: () => request<Health>("/api/health"),
  seedReset: (seed?: number) => post<Record<string, unknown>>("/api/seed/reset", seed === undefined ? {} : { seed }),
  hubRebuild: () => post<Record<string, unknown>>("/api/hub/rebuild"),
  hubTables: () => request<HubTables>("/api/hub/tables"),
  hubSample: (tier: string, table: string, limit = 25) =>
    request<{ columns: string[]; rows: Record<string, unknown>[] }>(
      `/api/hub/sample?tier=${tier}&table=${table}&limit=${limit}`),
  train: () => post<Record<string, unknown>>("/api/model/train"),
  runs: () => request<{ run_id: string; created_at: string; is_active: boolean; train_seconds: number }[]>("/api/model/runs"),
  run: (id = "active") => request<ModelRun>(`/api/model/runs/${id}`),
  scoreNormal: () => post<Record<string, unknown>>("/api/scoring/run"),
  scoreStorm: (storm_id: string, crews = 12, segments_per_crew = 8) =>
    post<StormResponse>("/api/scoring/storm", { storm_id, crews, segments_per_crew }),
  setMode: (mode: string) => post<{ mode: string }>(`/api/scoring/mode?mode=${encodeURIComponent(mode)}`),
  scores: (mode?: string, limit?: number) => {
    const q = new URLSearchParams();
    if (mode) q.set("mode", mode);
    if (limit) q.set("limit", String(limit));
    return request<ScoresResponse>(`/api/scores?${q.toString()}`);
  },
  segment: (id: string) => request<SegmentDetail>(`/api/segments/${id}`),
  geo: () => request<GeoResponse>("/api/geo/feeders"),
  patrolPlan: (crews = 12, segments_per_crew = 8) =>
    request<PatrolPlan>(`/api/patrol/plan?crews=${crews}&segments_per_crew=${segments_per_crew}`),
  patrolCsvUrl: (crews = 12, segments_per_crew = 8) =>
    `/api/patrol/plan?crews=${crews}&segments_per_crew=${segments_per_crew}&format=csv`,
  submitFinding: (body: { segment_id: string; finding_type: string; severity: number; notes: string; crew_id: string }) =>
    post<FindingResult>("/api/patrol/findings", body),
  labels: () => request<PatrolLabel[]>("/api/patrol/labels"),
  audit: (kind?: string, limit = 200) =>
    request<AuditEntry[]>(`/api/audit?limit=${limit}${kind ? `&kind=${kind}` : ""}`),
};

export const fmtPct = (p: number | null | undefined, d = 1) =>
  p === null || p === undefined || Number.isNaN(p) ? "—" : `${(p * 100).toFixed(d)}%`;
export const fmtNum = (n: number | null | undefined, d = 0) =>
  n === null || n === undefined || Number.isNaN(n)
    ? "—"
    : n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
export const modeLabel = (m: string) =>
  m === "normal" ? "Normal Day" : m.startsWith("storm:") ? `Storm ${m.slice(6, 7).toUpperCase()}${m.slice(7)}` : m;
