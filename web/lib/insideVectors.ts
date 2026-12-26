// Layer "Embeddings" of Inside the System: what the server returns, and the fixed words of the last step.
import { call } from "./inside";
import type { Comparison } from "./insideSearch";

/** A question, with its vector when the browser made one. A saved question goes without, because the server has it. */
export type Asked = { text: string; vector?: number[]; tokens?: string[]; ms?: number };
export type Place = { id: string; section: string; text: string; cut: boolean; words: number; counts: number; neural: number; cosine: number; sent: boolean };
export type TwoSearches = {
  question: string; from_browser: boolean; tokens: string[] | null; vector: number[]; ms: number; chunks: number;
  by_counts: Place[]; by_neural: Place[];
  /** Only for the example that Ask misses: the chunks that answer it. */
  answers: Place[];
};
export type Stage = "alone" | "with_words" | "full";
export type Score = { held_back: boolean; stage: Stage; vectors: "counts" | "neural"; questions: number; found: number; facts: number; hit: number };
export type ScaleRow = { n: number; exact_ms: number; build_s: number; index_mb: number; vectors_mb: number; widths: { width: number; ms: number; found: number }[] };
export type About = {
  made: string; current: boolean; chunks: number; size: number; limit: number; word_size: number; bytes: number;
  questions: string[]; missed: string; example: string; typical_tokens: number; too_long: number;
  averaged: { id: string; place: number; cosine: number; pieces: { text: string; cosine: number; place: number }[] };
  same_word: { word: string; sentences: string[]; cosine: number[][] };
  look_alikes: { pairs: { same: boolean; a: string; b: string; cosine: number }[] };
  scores: Score[];
  compressed: { way: "float32" | "int8" | "bit" | "bit_rescored"; bytes_per_vector: number; kept: number }[];
  scale: { measured: string; asked: number; closest: number; size: number; source: string; rows: ScaleRow[] };
};
export type When = "inside" | "after";
export type QueryResult = {
  sql: string; rows: { chunk_id: string; kind: string; closeness: number }[]; ms: number; plan: string[]; file_bytes: number;
  kinds: { kind: string; chunks: number }[]; row: { chunk_id: string; kind: string; embedding: number[] };
};
export type Named = { row: number; id: string; section: string; cosine: number };
export type GraphWalk = {
  width: number; total: number; compared: number[]; moves: { level: number; row: number; id: string; cosine: number }[];
  found: Named[]; exact: (Named & { found: boolean })[];
};
export type FlatMap = { points: [number, number][]; levels: number[]; links: number };

const body = (q: Asked) => ({ text: q.text, vector: q.vector ?? null });
export const vectorsApi = {
  about: () => call<About>("vectors"),
  map: () => call<FlatMap>("vectors/map"),
  search: (q: Asked) => call<TwoSearches>("vectors/search", body(q)),
  compare: (q: Asked, chunk_id: string) => call<{ counts: Comparison; neural: Comparison; tokens: number }>("vectors/compare", { ...body(q), chunk_id }),
  query: (q: Asked, kind: string | null, when: When) => call<QueryResult>("vectors/query", { ...body(q), kind, when }),
  walk: (q: Asked, width: number) => call<GraphWalk>("vectors/walk", { ...body(q), width }),
};

/** The slowest-changing choice: what runs here, what the Databricks code sets up, and when to move. A test finds each `code` in notebook 25. */
export const CHOICES: { what: string; here: string; there: string; code: string }[] = [
  { what: "Model", here: "Word counts reduced to 128 numbers", there: "GTE Large, 1,024 numbers", code: "databricks-gte-large-en" },
  { what: "Where vectors live", here: "One table in the server's memory", there: "A Vector Search index", code: "create_delta_sync_index" },
  { what: "How a search runs", here: "Compares every chunk", there: "Approximate, joined with word search", code: "HYBRID" },
  { what: "When a file changes", here: "Everything is made again at a release", there: "A sync embeds the changed rows", code: "pipeline_type=\"TRIGGERED\"" },
];

export const WIDTHS = [6, 10, 20, 50, 100];
