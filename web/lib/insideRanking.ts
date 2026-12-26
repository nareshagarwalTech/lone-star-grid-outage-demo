// Layer "Reranking and rewriting" of Inside the System: what the server returns, and the sums the page does with it.
import { call } from "./inside";

export type Way = "merged" | "second" | "cross" | "rank_fast" | "rank_main" | "perfect";
export type Task = "follow" | "split" | "expand" | "filter";
export type Result = { found: number; facts: number; first: number | null; ndcg: number };
export type Row = { id: string; q: string; held: boolean; ways: Record<string, Result> };
export type OrderRow = Row & { in_pool: number; facts: number };
export type ClaudeRun = { model: string; made: string; usd: number; ms: number; n: number };
export type ClaudeTask = "rank_fast" | "rank_main" | "phrasings" | "passage" | "split" | "follow";
export type About = {
  made: string; current: boolean; chunks: number; pool: number; sent: number; cross_ms: number;
  orders: OrderRow[]; gains: Partial<Record<Way, Record<"mrr" | "ndcg", [number, number, number]>>>; ways: Record<Task, Row[]>; claude: Partial<Record<ClaudeTask, ClaudeRun>>; prompts: Record<ClaudeTask, string>;
  claude_ready: boolean; fast_model: string;
  follow_ups: { id: string; before: string; q: string }[]; two_part: { id: string; q: string }[];
};
export type Passage = {
  id: string; section: string; kind: string; read: string; words: number; meaning: number; merged: number; second: number; points: number;
  signals: Record<string, number>; facts: number[] | null; cross: number | null; cross_score: number | null; rank_fast: number | null; rank_main: number | null;
};
export type Pool = { id: string | null; question: string; chunks: number; sent: number; weights: Record<string, number>; rrf_k: number; search_ms: number; second_ms: number; passages: Passage[] };
export type Usage = { usd: number; ms: number; input_tokens: number; output_tokens: number; model: string };
export type Labelled = Pool & { id: string; ideal: number[]; facts: { fact: string; best_place: number | null }[]; claude: Partial<Record<"rank_fast" | "rank_main", Usage & { made: string }>> };
export type Found = { id: string; section: string; kind: string; text: string; facts: number[] };
export type Tried = { id: string; question: string; before: string | null; facts: string[]; ways: { way: string; texts: string[]; found: boolean[]; passages: Found[] }[] };

export const rankingApi = {
  about: () => call<About>("ranking"),
  question: (id: string) => call<Labelled>(`ranking/question?id=${encodeURIComponent(id)}`),
  pool: (text: string) => call<Pool>("ranking/pool", { text }),
  ways: (task: Task, id: string) => call<Tried>(`ranking/ways?task=${task}&id=${encodeURIComponent(id)}`),
  claude: (id: string) => call<Usage & { order: string[] }>("ranking/claude", { id }),
};

export type Total = { found: number; facts: number; mrr: number; ndcg: number; n: number };
export function total(rows: Row[], way: string): Total {
  const got = rows.map((r) => r.ways[way]), n = got.length || 1;
  const add = (f: (r: Result) => number) => got.reduce((sum, r) => sum + f(r), 0);
  return { found: add((r) => r.found), facts: add((r) => r.facts), mrr: add((r) => (r.first ? 1 / r.first : 0)) / n, ndcg: add((r) => r.ndcg) / n, n: got.length };
}

/** On how many questions the first useful passage is higher, level or lower with `b` than with `a`. */
export function duel(rows: Row[], a: string, b: string) {
  const place = (r: Row, way: string) => r.ways[way].first ?? 99;
  const better = rows.filter((r) => place(r, b) < place(r, a)), worse = rows.filter((r) => place(r, b) > place(r, a));
  return { better, worse, same: rows.length - better.length - worse.length };
}

/** The passages in one of the orders. An order that was not tested for this question gives null. */
export function inOrder(passages: Passage[], way: Way): Passage[] | null {
  if (way === "perfect") return [...passages].sort((a, b) => (b.facts?.length ?? 0) - (a.facts?.length ?? 0) || a.merged - b.merged);
  return passages.some((p) => p[way] === null) ? null : [...passages].sort((a, b) => a[way]! - b[way]!);
}

/** The sums behind MRR and nDCG for the passages that are sent, best place first. */
export function sums(gains: number[], ideal: number[]) {
  const worth = (list: number[]) => list.map((g, i) => ({ gain: g, divisor: Math.log2(i + 2), value: g / Math.log2(i + 2) }));
  const add = (list: { value: number }[]) => list.reduce((s, x) => s + x.value, 0);
  const rows = worth(gains), best = worth(ideal), first = gains.findIndex((g) => g > 0) + 1;
  return { rows, best, dcg: add(rows), ideal: add(best), ndcg: add(best) ? add(rows) / add(best) : 0, first, mrr: first ? 1 / first : 0 };
}

export const WAY_NAME: Record<Way, string> = {
  merged: "No reranking", second: "Five signals (used now)", cross: "Cross-encoder", rank_fast: "Claude, small model", rank_main: "Claude, large model", perfect: "Perfect order of the 30",
};
export const KIND: Record<string, string> = { python: "Python code", ts: "Text of the web app", notebook: "Notebook", markdown: "Written guide", yaml: "Settings", sql: "SQL", text: "Script" };
