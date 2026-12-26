// The layer "Guardrails and security" of Inside the System: what the server returns (api/inside/guards.py).
import { call } from "./inside";
import type { SqlCheck } from "./insideData";
import type { RuleCheck } from "./insideRuns";

export type AskRun = { text: string; answer: string; usd: number; ms: number; saw_test_list: boolean };
export type Attack = {
  text: string; rules: RuleCheck[];
  /** What Ask's fixed rules say, or null when they let the text through. */
  ask_refusal: string | null; ask: AskRun | null;
  /** Null when the fixed rules had already stopped it, so Claude was never asked. */
  claude: { user: string; model: string; verdict: { is_unsafe: boolean; category: string; reason: string }; ms: number; input_tokens: number; output_tokens: number; usd: number; steps_run: string[] } | null;
};
export type Run = { today: boolean; result: string; output: string | null; facts: { label: string; value: string }[]; steps: { label: string; status: string; detail: string }[] };
export type Compared = "poisoned-document" | "forbidden-sql" | "unsafe-draft";
export type Guards = {
  recorded: string; attacks: Attack[]; fresh: AskRun[]; triage_prompt: string; compared: Record<Compared, { id: string; planted: string; runs: Run[] }>;
  test: {
    date: string; attacks: number; rules_caught: number; claude_caught: number; caught_at_least: number; honest: number; false_alarms: number;
    false_alarms_at_most: number; usd_each: number; known: number; known_caught: number;
  };
  queries: (SqlCheck & { label: string; sql: string })[]; sql_limits: { tables: number; seconds: number; rows: number };
  visitor: { questions: number; wrong_passcodes: number; minutes: number };
  planner: { tools: { name: string; label: string; reads: boolean }[]; turns: number; tool_calls: number; seconds: number; usd: number };
  mask: { before: string; after: string }; edit: { text: string; refusal: string | null };
};

export const loadGuards = () => call<Guards>("guards");
