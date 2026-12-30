// Layer "Model training" of Inside the System: what the server returns, and the fixed words for settings and tests.
import { call } from "./inside";
import type { Day, Row } from "./insideData";

type Check = { name: string; new: number; active: number; limit: number; passed: boolean };
export type Gate = { passed: boolean; checks: Check[]; compared_with?: string };
type Metrics = { pr_auc: number; roc_auc: number; precision_at_capacity: number; brier_score: number; base_rate: number; by_day_type?: { name: string; dates: number; rows: number; outages: number; base_rate: number; pr_auc: { champion: number; challenger: number } }[] };
export type SettingId = "as_used" | "trees_100" | "trees_1000" | "rate_high" | "leaves_7" | "leaves_127" | "no_directions" | "no_yes_weight" | "row_weights";
export type Saved = {
  recorded_at: string; seed: number; rows: number; storms: string[];
  settings: { id: SettingId; learned: number; held_back: number; within_day: number; storms: number[]; storm_mean: number; seconds: number }[];
  curve: { trees: number; learned: number; held_back: number; storm_mean: number }[];
  cheating: { id: "honest" | "past_only" | "same_days" | "flickers_after" | "gasps_after"; held_back: number }[];
  rivals: { id: "trees" | "logistic" | "gust"; held_back: number; within_day: number; storm_days: number; quiet_days: number }[];
  luck: { same_seed_identical: boolean; seeds: { seed: number; held_back: number }[] };
};
export type Overview = {
  example: string; possible: number; sample_rate: number; cadence: number; history_days: number; cut: number; cut_day: string; guard: string | null; late_inspections: number;
  counts: Record<"rows" | "yes" | "days" | "lines" | "quiet_rows" | "quiet_no" | "storm_rows" | "storm_yes" | "storm_days" | "real_rate" | "learned" | "learned_yes" | "held" | "held_yes" | "last_learned", number>;
  days: { day_idx: number; day: string; storm: string | null; rows: number; yes: number }[]; fixed_values: Record<string, number>;
  facts: { id: string; label: string; rule: string }[]; settings: Record<string, number>; up: string[]; down: string[];
  run: { run_id: string; created_at: string; seed: number; rows: number; seconds: number; from: string; to: string; facts_version: string; fingerprint: string };
  results: { trees: Metrics; logistic: Metrics; no_weather: Metrics };
  storms: { storm_id: string; n: number; positives: number; pr_auc: number; precision_at_capacity: number; base_rate: number }[];
  gate: Gate | null; simpler_gate: Gate; runs: { run_id: string; created_at: string; active: boolean; pr_auc: number; brier: number }[]; saved: Saved; saved_fits: boolean;
};
export type TrainingRow = {
  segment_id: string; day: string; last_day: string; storm: string | null; label: number; weight: number; outages_after: Row[]; label_again: number; measured_gust: number;
  facts: { id: string; label: string; stored: number; again: number; how: string; records: Row[]; count: number }[];
};
export type Hand = {
  facts: { id: string; label: string }[]; rate: number; lambda: number; start: number; rows: { segment_id: string; day: string; label: number; values: number[] }[];
  rounds: {
    winner: string; tried: { fact: string; label: string; cut?: number; gain?: number }[]; ends: { side: "yes" | "no"; rows: number; error_sum: number; room_sum: number; points: number }[];
    rows: { chance: number; error: number; yes: boolean; before: number; after: number; chance_after: number }[];
  }[];
};
export type Small = { learned_rows: number; learned_yes: number; checked_rows: number; checked_yes: number; trees: number; ms: number; best: number; curve: { trees: number; learned: number; held_back: number }[] };
export type Calibration = {
  groups: { from: number; to: number; rows: number; yes: number; counts_as: number; said: number; happened: number; calibrated: number }[];
  curve: { raw: number; p: number; ordinary: number }[]; blend: [number, number]; ordinary_below: number;
  day_types: { name: string; base_rate: number; mean_chance: { one_table: number; in_use: number } }[]; steps: number; brier: number; brier_raw: number; brier_same_rows: number; brier_base: number;
};
export type Ranking = { capacity: number; days: { day: string; lines: number; outages: number; raw: number[]; logistic: number[]; first: { segment_id: string; score: number; label: number }[] }[] };
export type Thresholds = { used: number; days: number; capacity: number; points: { at: number; hit: number; false: number; missed: number; precision: number; recall: number; storm_day: number; quiet_day: number }[] };
export type Reasons = { segment_id: string; day: Day; start: number; facts: { id: string; label: string; value: number; push: number }[]; sum: number; total: number; raw: number; probability: number };
export type Shift = { fact: string; label: string; day: Day; weather: boolean; psi: number; watch: number; act: number; bins: { from: number; to: number; then: number; now: number; adds: number }[] };

export const training = {
  overview: () => call<Overview>("training"),
  row: (segment: string, outage: boolean) => call<TrainingRow>(`training/row?segment=${segment}&outage=${outage}`),
  hand: () => call<Hand>("training/hand"),
  small: (rate: string, leaves: string) => call<Small>(`training/small?rate=${rate}&leaves=${leaves}`),
  calibration: () => call<Calibration>("training/calibration"),
  ranking: () => call<Ranking>("training/ranking"),
  thresholds: () => call<Thresholds>("training/thresholds"),
  reasons: (segment: string, day: Day) => call<Reasons>(`training/reasons?segment=${segment}&day=${day}`),
  shift: (fact: string, day: Day) => call<Shift>(`training/shift?fact=${fact}&day=${day}`),
};

export const SETTINGS: { id: string; name: string; what: string }[] = [
  { id: "n_estimators", name: "Number of trees", what: "Each new tree corrects what is still wrong. Too many, and they learn the examples by heart." },
  { id: "learning_rate", name: "Learning rate", what: "The share of each tree’s correction that is used. Small steps need more trees." },
  { id: "num_leaves", name: "Ends per tree", what: "How finely one tree may divide the rows." },
  { id: "min_child_samples", name: "Rows per end, at least", what: "An end may not be based on fewer rows than this." },
  { id: "subsample", name: "Share of rows per tree", what: "Each tree sees a different random part of the rows." },
  { id: "colsample_bytree", name: "Share of facts per tree", what: "Each tree sees a different random part of the facts." },
  { id: "reg_lambda", name: "Pull towards zero", what: "Makes the points of ends with few rows smaller." },
  { id: "scale_pos_weight", name: "Weight of a “yes” row", what: "“No” rows divided by “yes” rows, so both answers matter equally." },
  { id: "random_state", name: "Seed", what: "Fixes the random parts, so the same data gives the same model." },
];

export const TRIED: Record<SettingId, string> = {
  as_used: "As used in the app", trees_100: "100 trees", trees_1000: "1,000 trees", rate_high: "Learning rate 0.2", leaves_7: "7 ends per tree", leaves_127: "127 ends per tree",
  no_directions: "No fixed directions", no_yes_weight: "No extra weight for “yes”", row_weights: "Quiet rows count 6.67 times",
};
