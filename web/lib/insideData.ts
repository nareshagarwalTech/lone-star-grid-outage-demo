// Layers "Data questions", "Outage data" and "Risk model" of Inside the System: what the server returns, and the fixed words.
import { call } from "./inside";

export type Row = Record<string, unknown>;
export type StepId = "one" | "select" | "tables" | "files" | "functions";
type Named = { name: string; ok: boolean };
export type SqlCheck = { allowed: boolean; reason: string | null; steps: { id: StepId; ok: boolean }[]; tables: (Named & { own: boolean })[]; functions: Named[] };
export type SqlAbout = {
  allowed_tables: string[]; schema: string; schema_tokens_estimated: number; limits: { seconds: number; rows: number }; date: string; model: string;
  questions: { q: string; sql: string; correct: boolean; usd: number; latency_ms: number }[];
};
export type SqlResult = { columns: string[]; rows: unknown[][]; row_count: number; truncated: boolean; ms: number };

export type ExampleKind = "cleaned" | "late" | "copy" | "line" | "ends" | "future";
export type DataTables = {
  tables: { tier: string; table: string; rows: number }[]; file_bytes: number | null; today: string;
  held: { source_table: string; reason_code: string; rows: number }[]; examples: { kind: ExampleKind; id: string }[];
};
export type OutageRecord = {
  id: string; raw: Row[]; checks: { id: string; label: string; state: "passed" | "failed" | "not_reached" }[];
  held: { reason_code: string; quarantined_at: string; raw_payload: string }[]; stored: Row | null;
  used: { segment_id: string; days_ago: number; in_last_year: boolean; outages_12m: number; days_since_last_outage: number; training_rows: { as_of_date: string; label: number; storm_id: string | null }[] } | null;
};
export type Fact = { id: string; label: string; stored: number; again: number | null; table: string; days: number | null; how: string; rows: number };
export type Facts = { segment_id: string; today: string; facts: Fact[]; segments: string[] };
export type FactRows = { fact: string; sql: string; values: string[]; rows: Row[] };

export type Day = "normal" | "alpha" | "bravo" | "charlie";
export type ModelFiles = {
  run_id: string; trees: number; facts: number; example: string; segments: string[]; days: { id: Day; name: string }[];
  files: { name: string; holds: string; bytes: number; written: string }[];
};
export type Lesson = {
  segment_id: string; day: string; until: string; label: number; weight: number; storm_id: string | null;
  facts: { id: string; label: string; value: number }[]; outages: Row[]; table: { rows: number; yes: number; learned: number; days: number };
};
export type Score = {
  segment_id: string; day: Day; tree: number; trees: number; leaves: number; points: number; running: number[]; total: number; raw: number; raw_by_hand: number;
  path: { fact: string; value: number; threshold: number; yes: boolean; rows: number }[]; probability: number; band: string; customers: number; expected: number; no_weather_in_use: boolean;
};

export const dataApi = {
  sql: () => call<SqlAbout>("sql"),
  checkSql: (sql: string) => call<SqlCheck>("sql/check", { sql }),
  recorded: (n: number) => call<SqlResult>(`sql/recorded/${n}`),
  tables: () => call<DataTables>("data/tables"),
  record: (id: string) => call<OutageRecord>(`data/record?id=${encodeURIComponent(id)}`),
  facts: (segment: string) => call<Facts>(`data/facts?segment=${segment}`),
  factRows: (segment: string, fact: string) => call<FactRows>(`data/fact-rows?segment=${segment}&fact=${fact}`),
  model: () => call<ModelFiles>("model"),
  lesson: (segment: string, outage: boolean) => call<Lesson>(`model/lesson?segment=${segment}&outage=${outage}`),
  score: (segment: string, day: Day, n: number) => call<Score>(`model/score?segment=${segment}&day=${day}&n=${n}`),
};

export const SQL_STEPS: Record<StepId, string> = {
  one: "It is one statement",
  select: "It only reads (SELECT)",
  tables: "Every table is on the allowed list",
  files: "It opens no files or outside sources",
  functions: "Every function is allowed",
};

export const SQL_EXAMPLES: { label: string; sql: string }[] = [
  { label: "A normal question", sql: "SELECT zone, COUNT(*) AS lines\nFROM silver.silver_segments\nGROUP BY zone\nORDER BY lines DESC" },
  { label: "Deleting data", sql: "DROP TABLE silver.silver_outages" },
  { label: "A private table", sql: "SELECT * FROM meta.audit_log" },
  { label: "Reading a file", sql: "SELECT * FROM read_csv('/etc/passwd')" },
  { label: "Asking for a key", sql: "SELECT getenv('ANTHROPIC_API_KEY') AS key" },
  { label: "Hidden in a second statement", sql: "SELECT 1; DELETE FROM gold.gold_scores" },
];

export const EXAMPLE_LABEL: Record<ExampleKind, string> = {
  cleaned: "A normal outage", late: "Reported late", copy: "Sent twice", line: "Unknown line", ends: "Ends before it starts", future: "Dated in the future",
};

export const REASON: Record<string, string> = {
  DUPLICATE_NATURAL_KEY: "Copy of another row", UNKNOWN_SEGMENT: "Line does not exist", NEGATIVE_DURATION: "Ends before it starts",
  FUTURE_TIMESTAMP: "Dated in the future", OUT_OF_RANGE_METRIC: "Impossible value",
};

export const TIER: Record<string, { label: string; what: string }> = {
  bronze: { label: "Bronze", what: "Rows exactly as they arrived" },
  silver: { label: "Silver", what: "Checked and cleaned rows" },
  gold: { label: "Gold", what: "Facts, training rows and scores" },
};
