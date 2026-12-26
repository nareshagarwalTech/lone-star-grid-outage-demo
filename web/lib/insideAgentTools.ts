// Layer "Agent tools and memory" of Inside the System: what the server returns, and the fixed words of its tables.
import { call } from "./inside";

type Json = Record<string, unknown>;
export type ToolInfo = { name: string; label: string; ends_run: boolean; over_mcp: boolean; definition: { name: string; description: string; input_schema: Json } };
export type ToolUse = { id: string; tool: string; label: string; why: string; input: Json; ok: boolean; failed_check: boolean; said: string };
export type Turn = { n: number; tokens: { new: number; saved: number; reused: number; written: number; sent: number }; usd: number; usd_no_cache: number; calls: ToolUse[] };
export type Run = {
  id: string; goal: string; storm: string; ended: "plan" | "cannot_meet" | "refused"; usd: number; seconds: number; turns: Turn[];
  against_list: { winner: string; planner_checks_passed: number; checks_passed: number; checks_total: number; customers_difference: number } | null;
};
export type Block = { type: string; id?: string; name?: string; input?: Json; tool_use_id?: string; content?: string; is_error?: boolean; text?: string };
export type Message = { role: "user" | "assistant"; content: string | Block[] };
export type Refusal = { id: string; label: string; tool: string; input: Json; answer: string };
type Approval = { status: string | null; error: string | null; plans_saved: number };
export type Saved = {
  recorded: string; replay: { calls: number; same: number };
  example: { system: string; messages: Message[]; states: { after: number; next: string[]; messages: number; bytes: number }[]; fields: Record<string, number> };
  restart: { kept: { first: Approval; second: Approval }; lost: Approval; middle: { next: string[]; messages: number; error: string; waiting_for_approval: number } };
  stuck: { turns: number; tool_calls: number; warned_after: number; warning: string; ended: string };
  twice: { first_approved: boolean; same_first_request: boolean; messages_in_first_request: number };
  refusals: Refusal[];
  mcp: { path: string; protocol: string; exchanges: { label: string; request: Json; status: number; answer: Json }[] };
};
export type Overview = {
  tools: ToolInfo[]; sizes: { instructions: number; tools: number; goal: number };
  limits: { turns: number; tool_calls: number; seconds: number; usd: number; daily_usd: number };
  price: { input: number; output: number; cache_read: number; cache_write: number };
  recorded: { date: string; model: string; runs: Run[]; summary: { goals: number; ended_as_expected: number; different_paths: number; paid_runs: number; usd_average: number; usd_highest: number; seconds_average: number } };
  saved: Saved;
};

export const agentTools = {
  overview: () => call<Overview>("agent-tools"),
  check: (tool: string, input: string) => call<{ accepted: boolean; answer: string }>("agent-tools/check", { tool, input }),
};

export const EXAMPLE = "hospitals";
export const usd = (v: number, digits = 4) => `$${v.toFixed(digits)}`;
/** The model's name for people: claude-sonnet-5-5 is Claude Sonnet 5.5. */
export const modelName = (id: string) => id.replace(/^claude-(\w)(\w*)-(\d+)-(\d+)$/, (_, a, b, x, y) => `Claude ${a.toUpperCase()}${b} ${x}.${y}`);

/** The steps of the planner's graph in words. A test checks that every step is here. */
export const PLANNER_STEPS: Record<string, string> = {
  check_goal: "Check the goal",
  choose_next: "Claude decides",
  use_tools: "The app runs the tools",
  human_approval_gate: "Wait for a person",
  save_plan: "Save the approved plan",
  audit_log: "Write the audit record",
};

/** Everything that is kept, from the shortest life to the longest. `read` says whether an agent ever looks at it again. */
export const KEPT: { what: string; where: string; until: string; read: string }[] = [
  { what: "The conversation of one run", where: "Run state, saved after every step", until: "The server restarts", read: "Yes, on every turn of that run" },
  { what: "The plans built so far", where: "The server’s memory", until: "The run pauses or ends", read: "Yes, by the tools of that run" },
  { what: "A run that waits for approval", where: "Run state in a file", until: "The server restarts", read: "Yes, when a person decides" },
  { what: "An Ask conversation", where: "The browser tab", until: "The tab is closed", read: "Yes, its last 6 messages go along with a new question" },
  { what: "A finished briefing draft", where: "The app’s database", until: "The server restarts", read: "Only for the very same input, to save a call" },
  { what: "Approved plans", where: "The app’s database", until: "The server restarts", read: "No" },
  { what: "The audit log", where: "The app’s database", until: "The server restarts", read: "No" },
];
