// Types and small helpers for the Storm Planner page (api/domain/planner.py).
import type { StormId } from "@/lib/plannerExamples";

export type PlanCheck = { id: string; check: string; ok: boolean; detail: string };
export type PlanMetrics = {
  crews_used: number; crews_held_back: number; lines_planned: number; unused_places: number; expected_customers_covered: number;
  percent_of_expected_customers: number; critical_site_lines_covered: number; critical_site_lines_at_risk: number;
  at_risk_lines_not_patrolled: number; expected_customers_not_covered: number;
};
export type PlanStop = { stop: number; segment_id: string; feeder: string; zone: string; probability: string; customers: number; expected_customers_out: number; serves?: string };
export type PlanCrew = { crew: number; team: string; zones: string[]; lines: number; expected_customers: number; stops: PlanStop[] };
export type PlanView = { plan_id: string; ok: boolean; checks: PlanCheck[]; metrics: PlanMetrics; crews: PlanCrew[] };
export type PlanChange = { lines_added: number; lines_removed: number; expected_customers: number; now_passes: string[]; now_fails: string[] };
export type Requirements = {
  crews: number; segments_per_crew: number; keep_in_reserve: number; first_site_types: string[]; crews_by_zone: { zone: string; crews: number }[];
  avoid_zones: string[]; max_gust_mph: number | null; max_zones_per_crew: number | null; min_customers_covered: number | null;
  min_percent_covered: number | null; assumptions: string[];
};
export type Comparison = {
  checks: PlanCheck[]; metrics: PlanMetrics; checks_passed: number; planner_checks_passed: number; checks_total: number;
  customers_difference: number; winner: "planner" | "ranked" | "tie"; lines_in_common: number;
};
export type Outcome = {
  event: "outcome"; kind: "plan" | "cannot_meet" | "stopped" | "refused"; reason?: string;
  goal?: string; storm?: string; requirements?: Requirements | null; plan?: PlanView; comparison?: Comparison;
  outcome?: { plan_id?: string | null; summary?: string; tradeoffs?: string[]; suggestions?: string[]; written_by?: "claude" | "code"; stopped_early?: string; procedures?: { id: string; title: string }[] };
  history?: { plan_id: string; ok: boolean; customers: number; lines: number; failed: string[]; change: PlanChange | null }[];
  spent?: { usd: number; seconds: number; turns: number };
};
export type ToolCall = { id: string; tool: string; label: string; why: string; input: Record<string, unknown> };
export type ToolResult = { event: "tool_result"; id: string; ok: boolean; said: string; result: Record<string, unknown>; ms: number };
/** Tokens of one Claude call. `reused` came from the prompt cache at a twentieth of the price. Missing on older recordings. */
export type TurnTokens = { new: number; saved: number; reused: number; written: number };
export type Turn = { event: "turn"; turn: number; usd: number; seconds: number; calls: ToolCall[]; tokens?: TurnTokens };
export type PlannerEvent = { n: number; t: number } & (Outcome | ToolResult | Turn | { event: "thinking"; turn: number } | { event: "loading"; message: string }
  | { event: "run_start"; thread_id: string } | { event: "error"; message: string } | { event: "done"; paused: boolean; status: string; usd: number; seconds: number }
  | { event: "node_start" | "node_end" | "guardrail" | "interrupted_for_approval"; node?: string });
export type PlannerRun = { id: string; goal: string; storm_id: StormId; state: "running" | "finished"; seconds: number; events: PlannerEvent[] };
export type PlannerStatus = {
  ready: boolean; message: string | null; model: string; running: string | null;
  limits: { turns: number; tool_calls: number; seconds: number; usd: number; goal_characters: number };
  budget: { daily_usd: number; spent_usd: number };
  storms: { id: StormId; name: string }[]; tools: { name: string; label: string; description: string }[];
};
export type RecordedScore = {
  ends: string; ended_as_expected: boolean; understood: boolean | null; misread: string[]; path: string[]; plans_built: number; refused_calls: number;
  turns: number; usd: number; seconds: number | null;
  comparison: null | { winner: "planner" | "ranked" | "tie"; planner_checks_passed: number; checks_passed: number; checks_total: number; customers_difference: number };
};
export type RecordedRun = { id: string; goal: string; storm_id: StormId; ends: string; run_id: string; events: PlannerEvent[]; score: RecordedScore };
export type Recorded = {
  recorded_at: string | null; model?: string; runs: RecordedRun[];
  summary?: {
    goals: number; ended_as_expected: number; understood: number; understandable: number; plans: number; wins: Record<"planner" | "ranked" | "tie", number>;
    wins_on_limits: number; different_paths: number; paid_runs: number; usd_total: number; usd_average: number; usd_highest: number; seconds_average: number; seconds_highest: number;
  };
};

/** What the page draws, put together from the events so far. */
export function readRun(events: PlannerEvent[]) {
  const results = new Map<string, ToolResult>();
  const turns: Turn[] = [];
  let outcome: Outcome | undefined, done: Extract<PlannerEvent, { event: "done" }> | undefined, error: string | undefined, thinking = false, threadId: string | undefined;
  for (const e of events) {
    if (e.event === "tool_result") results.set(e.id, e);
    else if (e.event === "turn") { turns.push(e); thinking = false; }
    else if (e.event === "thinking") thinking = true;
    else if (e.event === "outcome") { outcome = e; thinking = false; }
    else if (e.event === "done") done = e;
    else if (e.event === "error") error = e.message;
    else if (e.event === "run_start") threadId = e.thread_id;
  }
  const calls = turns.flatMap((t) => t.calls);
  return { turns, results, outcome, done, error, thinking, threadId, calls, started: turns.length > 0 || thinking };
}

const SITES: Record<string, string> = { hospital: "hospitals", life_support: "life-support customers", emergency_911: "911 centres", water: "water plants", shelter: "shelters" };
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The recorded goal in plain words. Only what was asked for. */
export function requirementLines(r: Requirements): string[] {
  return [
    r.keep_in_reserve ? `${count(r.crews, "crew")}, ${r.keep_in_reserve} of them held in reserve` : count(r.crews, "crew"),
    `Up to ${count(r.segments_per_crew, "line")} per crew`,
    ...(r.first_site_types.length ? [`First: lines that serve ${r.first_site_types.map((t) => SITES[t] ?? t).join(" and ")}`] : []),
    ...r.crews_by_zone.map((z) => `At least ${count(z.crews, "crew")} only in ${z.zone}`),
    ...(r.avoid_zones.length ? [`Nobody in ${r.avoid_zones.join(" or ")}`] : []),
    ...(r.max_gust_mph ? [`No zone with gusts above ${r.max_gust_mph} mph`] : []),
    ...(r.max_zones_per_crew ? [`At most ${count(r.max_zones_per_crew, "zone")} per crew`] : []),
    ...(r.min_customers_covered ? [`Cover at least ${r.min_customers_covered.toLocaleString("en-US")} expected customers`] : []),
    ...(r.min_percent_covered ? [`Cover at least ${r.min_percent_covered}% of expected customers`] : []),
  ];
}

/** What each side does better, including where the ranked list the app already has wins. */
export function comparisonText(plan: PlanView, c: Comparison): string {
  const diff = Math.abs(c.customers_difference).toLocaleString("en-US");
  const sites = c.metrics.critical_site_lines_covered - plan.metrics.critical_site_lines_covered;
  const critical = sites > 0 ? ` The ranked list covers ${count(sites, "more line")} that ${sites === 1 ? "serves a critical site" : "serve critical sites"}.` : "";
  const cover = c.customers_difference === 0 ? "Both cover the same number of customers." : `The planner covers ${diff} ${c.customers_difference > 0 ? "more" : "fewer"} expected customers.`;
  if (c.planner_checks_passed > c.checks_passed)
    return `The ranked list breaks ${count(c.checks_total - c.checks_passed, "limit")} of this goal. The planner's plan breaks none. ${cover}${critical}`;
  if (c.winner === "tie") return "The planner is no better here. The ranked list meets the same limits and covers the same number of customers." + critical;
  if (c.winner === "ranked") return `The ranked list is better here. It meets the same limits and covers ${diff} more expected customers.${critical}`;
  return `Both meet every limit. ${cover}${critical}`;
}
