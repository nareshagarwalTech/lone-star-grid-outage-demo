// Layer "Data platform" of Inside the System: what the server returns, and how each idea is built here and in Databricks.
import { call } from "./inside";
import type { Day, Row } from "./insideData";

export type Tier = "bronze" | "silver" | "gold";
export type ColumnCase = { id: string; error: string | null; clean?: number; usual_minutes?: number; unknown_cause?: number; customers_type?: string; held?: number };
export type Change = { segment_id: string; change_type: string; condition_score: number; loading_pct: number; change_ts: string; exported_at: string };
export type ArrivalRule = { id: "happened" | "by_midnight" | "before_midnight"; rows: number; rows_changed: number; facts: Record<string, number>; held_back: number; taught_before: number; storm_mean: number };
export type Saved = {
  recorded_at: string; seed: number; raw_rows: number; rebuild_seconds: number; unchecked_copies: Record<string, number>;
  history: { changes: number; lines: number; downgraded: number; late: number; training_rows: number; rows_wrong_condition: number; example: Change[] };
  arrival: { rules: ArrivalRule[] }; columns: ColumnCase[];
};
export type Feed = { feed: string; table: string; rows: number; usual_s: number; longest_s: number; after: number; at_midnight: number };
export type Overview = {
  today: string; seed: number; rows: Record<Tier, number>; held: number; file_bytes: number | null; rows_a_day: number; lines: number; sql_tables: number; all_tables: number;
  raw_or_clean: { rows_raw: number; rows_clean: number; lines_wrong: number; lines_unknown: number; causes_raw: number; causes_clean: number; spellings: string[]; examples: { segment_id: string; raw: number; clean: number }[] };
  reconciled: { raw_table: string; clean_table: string; raw: number; clean: number; held: number; unexplained: number }[];
  arrivals: Feed[]; rules: { source_table: string; reason_code: string; rows: number }[];
  audit: { rows: number; newest: { ts: string; kind: string; actor: string }[]; actors: { actor: string; n: number }[] };
  saved: Saved; saved_fits: boolean;
};
export type Way = "append" | "exact" | "replace" | "files" | "first" | "merge";
export type Delivery = "same" | "renamed" | "corrected" | "next";
type Sent = { outage_id: string; start_ts: string; end_ts: string; customers_affected: number; file: string };
export type Loaded = { rows: (Omit<Sent, "file"> & { problem: "twice" | "old" | null })[]; extra: number; lost: number; old: number };
export type Reload = { first: Sent[]; second: Record<Delivery, Sent[]>; sql: Record<Way, string>; grid: Record<string, Loaded> };
export type Stream = {
  wait: number; events: number; counted: number; waiting: number; dropped: number; final: { window: string; count: number; after_file: number }[]; open: { window: string; count: number }[];
  files: { file: number; limit_before: string | null; newest: string; limit: string; closed: number; dropped: number; events: { zone: string; at: string; window: string; dropped: boolean; late_by: number }[] }[];
};
export type LateRecord = { kind: "pole" | "outage"; segment_id: string; happened: string; arrived: string; used: number; known: number; chance_used: number; chance_known: number };
export type Late = { day: Day; records: LateRecord[]; lines_changed: number; capacity: number; list_changed: number };
export type Lineage = {
  segment_id: string; number: number; since: string; clean: Row[]; raw: Row[]; held: { raw_key: string; reason_code: string }[]; fact_tables: string[];
  touches: { outage_id: string; feeder_id: string; lines: number; facts: number; neighbours: number; answers: number } | null;
};
export type Seen = { groups: string[]; all: number; mask: string; row_filter: string; rows: Row[] };

export const platform = {
  overview: () => call<Overview>("platform"),
  reload: () => call<Reload>("platform/reload"),
  stream: (wait: number) => call<Stream>(`platform/stream?wait=${wait}`),
  late: (day: Day) => call<Late>(`platform/late?day=${day}`),
  lines: () => call<string[]>("platform/lines"),
  lineage: (segment: string) => call<Lineage>(`platform/lineage?segment=${segment}`),
  seen: (pii: boolean, zones: boolean) => call<Seen>(`platform/seen?pii=${pii}&zones=${zones}`),
};

/** ran: it finished in a Databricks workspace. code: written, and no run is on record. off: written, and its trigger is switched off. */
export type State = "ran" | "code" | "off";
export const STATE: Record<State, { mark: string; word: string; tone: string }> = {
  ran: { mark: "✓", word: "Ran in Databricks", tone: "text-emerald-800" },
  code: { mark: "–", word: "Code only, no run on record", tone: "text-amber-800" },
  off: { mark: "–", word: "Code only, switched off", tone: "text-amber-800" },
};
export type Pair = { step: string; idea: string; here: string; there: string; file: string; code: string; state: State; /** Its id in lib/databricksConcepts.ts. */ concept: string };

/** Every idea twice: on this site, and in the Databricks code. A test checks that `code` is in `file` and that `state` agrees with the list of concepts. */
export const PAIRS: Pair[] = [
  { step: "tiers", idea: "Three layers", here: "Three groups of tables in one DuckDB file", there: "Delta tables in three Unity Catalog schemas", file: "databricks/notebooks/02_silver_pipeline.py", code: "lonestar_bronze", state: "ran", concept: "medallion" },
  { step: "again", idea: "Read each file once", here: "No files. A rebuild replaces every table", there: "Auto Loader keeps a list of the files it has read", file: "databricks/notebooks/01_bronze_autoloader.py", code: "checkpointLocation", state: "ran", concept: "autoloader" },
  { step: "again", idea: "Update a row, not add it again", here: "Exact copies are dropped", there: "MERGE on the outage number", file: "databricks/notebooks/09_gold_star.py", code: "MERGE INTO {G}.fact_outage", state: "ran", concept: "merge" },
  { step: "batch", idea: "Load what is new, then stop", here: "Everything is rebuilt", there: "A stream that ends when it has caught up", file: "databricks/notebooks/01_bronze_autoloader.py", code: "trigger(availableNow=True)", state: "ran", concept: "streaming" },
  { step: "batch", idea: "Start when a file arrives", here: "Not here", there: "A job with a file trigger", file: "databricks.yml", code: "file_arrival", state: "off", concept: "filetrigger" },
  { step: "wait", idea: "Limit the wait for late events", here: "The replay on this page", there: "A 30-minute watermark", file: "databricks/notebooks/28_streaming_watermarks.py", code: 'withWatermark("event_ts", "30 minutes")', state: "code", concept: "watermark" },
  { step: "late", idea: "Mark late outages", here: "Marked when more than 3 days late", there: "The same rule", file: "databricks/notebooks/02_silver_pipeline.py", code: '.alias("is_late")', state: "ran", concept: "sdp" },
  { step: "join", idea: "Facts as of a day", here: "Counted by the day something happened", there: "The same. Windows end the day before", file: "databricks/notebooks/03_gold.py", code: "1 PRECEDING", state: "ran", concept: "pitfeatures" },
  { step: "join", idea: "Look up the newest earlier row", here: "Not here", there: "Feature Engineering lookup, also by event day", file: "databricks/notebooks/14_ml_quality.py", code: 'timestamp_lookup_key="event_date"', state: "ran", concept: "fe" },
  { step: "columns", idea: "Accept a new column", here: "Ignored until code uses it", there: "Auto Loader adds it to Bronze", file: "databricks/notebooks/01_bronze_autoloader.py", code: '.option("mergeSchema", "true")', state: "ran", concept: "autoloader" },
  { step: "columns", idea: "Refuse a wrong type", here: "Not checked", there: "Delta rejects the write", file: "databricks/notebooks/12_delta_internals.py", code: "Schema enforcement", state: "code", concept: "schema" },
  { step: "quality", idea: "Rules and quarantine", here: "Rules in Python, bad rows kept with a reason", there: "Expectations, bad rows kept with a reason", file: "databricks/notebooks/02_silver_pipeline.py", code: "expect_all_or_drop", state: "ran", concept: "expect" },
  { step: "quality", idea: "Stop before Gold", here: "No stop. The counts are shown", there: "A check that must pass before Gold is built", file: "databricks.yml", code: "dq_gate", state: "ran", concept: "ifelse" },
  { step: "history", idea: "Every version of a line’s record", here: "Only today’s version", there: "One row per version, with start and end", file: "databricks/notebooks/02_silver_pipeline.py", code: "stored_as_scd_type=2", state: "ran", concept: "autocdc" },
  { step: "history", idea: "Undo a bad load", here: "Rebuild from the seed", there: "Restore an earlier table version", file: "databricks/notebooks/11_recovery_demo.py", code: "RESTORE TABLE", state: "ran", concept: "timetravel" },
  { step: "lineage", idea: "Which table feeds which", here: "Read from the code, shown on this page", there: "Recorded by Unity Catalog as queries run", file: "databricks/notebooks/15_platform.py", code: "system.access.table_lineage", state: "ran", concept: "lineage" },
  { step: "access", idea: "Hide a column", here: "The rule runs on sample accounts", there: "A mask on name and phone", file: "databricks/notebooks/05_governance.py", code: "SET MASK", state: "ran", concept: "masks" },
  { step: "access", idea: "Hide rows", here: "The rule runs on sample accounts", there: "A row filter by zone", file: "databricks/notebooks/05_governance.py", code: "SET ROW FILTER", state: "ran", concept: "rowfilter" },
  { step: "audit", idea: "Who did what", here: "Changes only, without a real name", there: "Unity Catalog’s own audit table", file: "databricks/notebooks/15_platform.py", code: "system.access.audit", state: "ran", concept: "audit" },
  { step: "places", idea: "Deploy from code", here: "Render and Vercel deploy from GitHub", there: "A bundle describes jobs and pipelines", file: "databricks.yml", code: "name: lonestar-grid-demo", state: "ran", concept: "dab" },
  { step: "cost", idea: "Read less for each question", here: "One small file", there: "Tables sorted by day and zone", file: "databricks/notebooks/03_gold.py", code: 'cluster_by="as_of_date, zone"', state: "ran", concept: "liquid" },
  { step: "cost", idea: "Know what it cost", here: "A fixed-price server", there: "Cost views on the billing tables", file: "databricks/notebooks/05_governance.py", code: "system.billing.usage", state: "ran", concept: "systables" },
  { step: "map", idea: "Search text by meaning", here: "Vectors in memory", there: "Vector Search, removed after each demo to stop its cost", file: "databricks/notebooks/06_sop_index.py", code: "create_delta_sync_index", state: "ran", concept: "vs" },
];

export const REASON: Record<string, string> = {
  DUPLICATE_NATURAL_KEY: "Same record twice", UNKNOWN_SEGMENT: "Line does not exist", NEGATIVE_DURATION: "Ends before it starts", FUTURE_TIMESTAMP: "Dated in the future", OUT_OF_RANGE_METRIC: "Impossible reading",
};
export const COLUMN_CASES: Record<string, { change: string; seen: "nothing" | "stopped" | "missed"; result: string; there: string }> = {
  added: { change: "A new column", seen: "nothing", result: "Works. The new column is ignored.", there: "The load stops once, then adds the column." },
  reordered: { change: "Columns in another order", seen: "nothing", result: "Works. Columns are read by name.", there: "Works the same way." },
  renamed_cause: { change: "“cause_raw” gets a new name", seen: "stopped", result: "The load stops with an error.", there: "Every cause becomes UNKNOWN. No rule notices." },
  renamed_end: { change: "“end_ts” gets a new name", seen: "stopped", result: "The load stops with an error.", there: "Outages without an end go to quarantine, and Gold is held." },
  number_as_text: { change: "“142” sent as “142 customers”", seen: "missed", result: "Goes through. The column is now text.", there: "The value is set aside in an extra column, and customers is empty." },
  us_dates: { change: "Dates as 11/30/2026", seen: "stopped", result: "The load stops with an error.", there: "Not tried." },
  in_seconds: { change: "Outages 60 times too long, as when seconds are read as minutes", seen: "missed", result: "Goes through every rule.", there: "Goes through as well." },
};
