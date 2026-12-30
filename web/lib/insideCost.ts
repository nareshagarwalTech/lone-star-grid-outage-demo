// Layer "Cost, speed and scaling" of Inside the System: what the server returns, and the sums the page does with it.
import { call } from "./inside";

export type Tokens = { for: string; model: string; input: number; output: number; usd: number };
export type StepTime = { id: string; ms: number };
export type Question = {
  id: string; question: string; kind: "docs" | "data"; first_after_start: boolean; first_word_s: number; done_s: number; server_ms: number;
  words: number; steps: StepTime[]; calls: Tokens[]; usd: number; judge: { usd: number; ms: number } | null; memory_mb: number;
};
type Used = { route_s: number; first_word_s: number; done_s: number; cpu_s: number };
/** health_s: the longest wait for the health check while the rest still loads. */
export type Start = { start_s: number; health_s: number; memory_before_mb: number; first: Used; second: Used; memory_after_mb: number };
export type CrowdRun = { people: number; answered: number; first_word_s: number; done_s: number; slowest_s: number; other_page_s: number; cpu_s_each: number; memory_mb: number };
export type Crowd = { size: "free" | "half" | "one"; share: number; runs: CrowdRun[] };
type Piece = { cpu_s: number; mb: number };
export type Plan = { id: string; name: string; usd: number; cpu: number; memory_mb: number };
export type Tier = { name: string; requests: number; input: number; output: number; month_usd: number };
export type Price = { model: string; input: number; output: number; cache_read: number | null };
export type Overview = {
  recorded: {
    recorded: string; before: { up_s: number; memory_mb: number }; questions: Question[];
    same_question_again: { kept: boolean; seconds: number; usd: number }[];
    prompt_cache: { recorded: string; without_usd: number; storing_usd: number; reusing_usd: number; reused_tokens: number };
    briefing: { done_s: number; usd: number; steps: StepTime[]; calls: Tokens[]; lines_scored: number };
  };
  measured: {
    recorded: string; claude_s: { router: number; first_word: number; answer: number };
    pieces: Record<"app" | "claude_library" | "client" | "search" | "storm", Piece>;
    first_question: Record<"as_it_was" | "not_compiled" | "loaded_early", Start>; first_question_recorded: string; crowds: Crowd[];
  };
  planner: { paid_runs: number; usd_average: number; usd_highest: number; seconds_average: number; seconds_highest: number; date: string; example: { goal: string; usd: number; seconds: number; turns: number } };
  test_set: { answers: number; date: string; usd: number; half_ms: number; most_ms: number; target_half_ms: number; target_most_ms: number; target_usd: number };
  prices: { as_of: string; cache_write: number; models: Price[] };
  others: { checked: string; plans: Plan[]; plans_source: string; claude: Tier[]; claude_source: string };
  limits: {
    asks: number; minutes: number; daily_usd: number; planner_run_usd: number; planner_daily_usd: number; planner_turns: number; planner_seconds: number;
    timeout_s: number; retries: number; judge_waiting: number; kept_answers: number; threads: number; ask_fixed_tokens: number;
  };
  now: { spent_usd: number; memory_bytes: number | null };
};

export const costApi = { overview: () => call<Overview>("cost") };

export const usd = (v: number, digits = 4) => `$${v.toFixed(digits)}`;
export const secs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : ms >= 1 ? `${Math.round(ms)} ms` : "under 1 ms");
export const middle = (v: number[]) => { const s = [...v].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const average = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

export const STEP: Record<string, string> = {
  guardrail: "Check the question (rules in code)", "route-question": "Choose where to look (Haiku)", retrieve: "Search the documents", order: "Put the passages in order (Haiku)", "sql-generate": "Write the database query (Sonnet)",
  "sql-validate": "Check the query (rules in code)", "sql-run": "Run the query", generate: "Write the answer (Sonnet)", verify: "Check the sources (rules in code)",
  guardrail_in: "Check the request (Haiku)", load_storm_context: "Load the storm, and score its lines if needed", retrieve_sops: "Search the procedures", draft_briefing: "Write the draft (Sonnet)",
  validate_and_guardrail_out: "Check the draft (rules in code)", evaluate_draft: "Score the draft (rules in code)",
};

/** Questions on a server that had already used Claude. */
export const warm = (o: Overview) => o.recorded.questions.filter((q) => !q.first_after_start);

/** The price of one call at another model's rates, with the same tokens. */
export const priceOf = (c: { input: number; output: number }, p: Price) => (c.input * p.input + c.output * p.output) / 1e6;

/** What one question needs, from the measurements. Used for the worked-out limits. */
export function perQuestion(o: Overview) {
  const qs = warm(o), sum = (q: Question, k: "input" | "output") => q.calls.filter((c) => c.model.includes("sonnet")).reduce((s, c) => s + c[k], 0);
  const crowd = o.measured.crowds.flatMap((c) => c.runs).filter((r) => r.people > 1);
  const free = o.measured.crowds[0].runs, first = free[0], last = free[free.length - 1];
  return {
    usd: o.test_set.usd, seconds: middle(qs.map((q) => q.server_ms)) / 1000, cpu_s: average(crowd.map((r) => r.cpu_s_each)),
    input: average(qs.map((q) => sum(q, "input"))), output: average(qs.map((q) => sum(q, "output"))),
    memory_mb: (last.memory_mb - first.memory_mb) / (last.people - first.people), base_mb: Math.max(...o.recorded.questions.map((x) => x.memory_mb)),
  };
}

export const HOURS = 8;
export type Pressure = { id: string; name: string; used: number; need: string; has: string };

/** How much of each limit some people would use, asking evenly through a working day. Over 1 means it does not fit. */
export function pressure(o: Overview, plan: Plan, people: number, perHour: number, oneOffice: boolean): Pressure[] {
  const q = perQuestion(o), perSecond = (people * perHour) / 3600, perMinute = perSecond * 60, day = people * perHour * HOURS, tier = o.others.claude[0], l = o.limits;
  const n = (v: number, d = 0) => v.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
  const waiting = perSecond * q.seconds, asks = (oneOffice ? people : 1) * (perHour / 60) * l.minutes;
  const claude = [{ name: "output tokens", need: perMinute * q.output, has: tier.output }, { name: "input tokens", need: perMinute * q.input, has: tier.input }, { name: "requests", need: perMinute * 2, has: tier.requests }]
    .sort((a, b) => b.need / b.has - a.need / a.has)[0];
  const row = (id: string, name: string, need: number, has: number, say: (v: number) => string): Pressure => ({ id, name, used: need / has, need: say(need), has: say(has) });
  return [
    row("money", "Claude budget for one day", day * q.usd, l.daily_usd, (v) => `$${n(v, 2)}`),
    row("address", "Questions from one internet address", asks, l.asks, (v) => `${n(v, v < 10 ? 1 : 0)} in ${l.minutes} minutes`),
    row("cpu", "Processor", perSecond * q.cpu_s, plan.cpu, (v) => `${n(v, 3)} processors`),
    row("threads", "Workers that wait for Claude", waiting, l.threads, (v) => `${n(v, v < 10 ? 1 : 0)} at once`),
    row("memory", "Memory", q.base_mb + waiting * q.memory_mb, plan.memory_mb, (v) => `${n(v)} MB`),
    row("claude", `Claude’s own limit (${claude.name})`, claude.need, claude.has, (v) => `${n(v)} a minute`),
  ].sort((a, b) => b.used - a.used);
}

export const WORKDAYS = 22;
export type Month = { people: number; questions: number; kept: number; briefings: number; plans: number; plan: Plan };
export function month(o: Overview, m: Month) {
  const asked = m.people * m.questions * WORKDAYS, paid = asked * (1 - m.kept / 100);
  const rows = [
    { id: "ask", label: "Questions", sum: `${Math.round(paid).toLocaleString("en-US")} × ${usd(o.test_set.usd, 3)}`, usd: paid * o.test_set.usd },
    { id: "briefing", label: "Storm briefings", sum: `${m.briefings} × ${usd(o.recorded.briefing.usd, 3)}`, usd: m.briefings * o.recorded.briefing.usd },
    { id: "planner", label: "Planner runs", sum: `${m.plans} × ${usd(o.planner.usd_average, 3)}`, usd: m.plans * o.planner.usd_average },
    { id: "server", label: `Server, ${m.plan.name}`, sum: "Fixed price", usd: m.plan.usd },
  ];
  return { asked, rows, total: rows.reduce((s, r) => s + r.usd, 0) };
}
