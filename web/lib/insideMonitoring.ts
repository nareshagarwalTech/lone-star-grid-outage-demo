// Layer "Drift and monitoring" of Inside the System: what the server returns, and the alarm rules tried on the page.
import { call } from "./inside";
import type { Gate } from "./insideTraining";
import type { RagLiveAnswer } from "./types";

/** One replayed morning. km_: the wind arrives in km/h. cable_: a bad batch of underground cable. Both only from the fault day on. */
export type ReplayDay = {
  day: string; storm: boolean; score: number; facts: number; calm_facts: number; ks: number; wind: number; expected: number;
  /** What the same trees would have expected with one calibration table for all days, as the app had it before 30 December 2026. */
  expected_one_table: number; real: number; flagged: number; hits: number; expected_under: number; real_under: number;
  km_wind?: number; km_score?: number; km_expected?: number; km_flagged?: number;
  cable_score?: number; cable_flagged?: number; cable_real?: number; cable_expected?: number; cable_expected_under?: number; cable_real_under?: number; cable_calm_facts?: number;
};
export type RepairId = "keep" | "recalibrate" | "app_way" | "all_days" | "recent";
export type Saved = {
  recorded_at: string; lines: number; underground: number; fault_day: string; cable_chance: number; days: ReplayDay[];
  chance: { lines: number; middle: number; high: number; largest: number }[];
  yardsticks: {
    facts: { id: string; label: string; all: number; short: number; full: number }[]; feeders: number; record_starts: string; feeder_rate: { short: number; full: number; now: number };
    months: { id: string; label: string; month: number; all_year: number; same_month: number; values: number }[];
  };
  waiting: { day: string; expected: number; real: number; known: { hours: number; lines: number }[]; reports: number; middle_hours: number; over_3_days: number; longest_days: number };
  ages: { learned_until: string; rows: number; all: number; quiet: number; storm: number }[];
  repair: {
    from: string; days: number; real: number; real_under: number; known_rows: number; recent_rows: number; trees_learned_until: string; fault_from: string; gate: Gate;
    models: { id: RepairId; expected: number; expected_under: number; pr_auc: number; hits: number; storm_hits: number | null }[];
  };
};
export type Overview = { saved: Saved; saved_fits: boolean; watch: number; act: number; claude: { now: string; judge: string; live: boolean; tested: string; tested_on: string } };

export const monitoring = { overview: () => call<Overview>("monitoring") };

export const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / (v.length || 1);
export const ordinary = (s: Saved) => s.days.filter((d) => !d.storm);
/** The days with both planted faults, all of them ordinary days. */
export const faulty = (s: Saved) => ordinary(s).filter((d) => d.day >= s.fault_day);

export type SignalId = "facts" | "score" | "flagged" | "wind" | "outcomes";
type World = "real" | "wind" | "cable";
export const SIGNALS: { id: SignalId; label: string; limits: number[]; start: number; wait: number; what: string; read: (d: ReplayDay, w: World) => number }[] = [
  { id: "score", label: "Drift score of the risk scores", limits: [0.02, 0.05, 0.1, 0.2], start: 0.2, wait: 0, what: "What the app uses, with a limit of 0.2.",
    read: (d, w) => (w === "wind" ? d.km_score : w === "cable" ? d.cable_score : undefined) ?? d.score },
  { id: "facts", label: "Number of facts with a large shift", limits: [0, 1, 2, 3], start: 0, wait: 0, what: "Facts with a drift score above 0.2. Weather and season are left out, as in the app.",
    read: (d, w) => (w === "cable" ? d.cable_calm_facts : undefined) ?? d.calm_facts },
  { id: "flagged", label: "Lines flagged for a patrol", limits: [5, 10, 20, 40], start: 20, wait: 0, what: "How many lines reach the 25% bar that day.",
    read: (d, w) => (w === "wind" ? d.km_flagged : w === "cable" ? d.cable_flagged : undefined) ?? d.flagged },
  { id: "wind", label: "Forecast wind ÷ measured wind", limits: [1.05, 1.1, 1.2, 1.5], start: 1.2, wait: 3, what: "A second source for the same thing. The measured wind is complete three days later.",
    read: (d, w) => (w === "wind" ? d.km_wind : undefined) ?? d.wind },
  { id: "outcomes", label: "Real outages on underground lines", limits: [1, 1.5, 2, 4], start: 2, wait: 3, what: "Lines with an outage in the next 72 hours, averaged over seven days. The answers are complete three days later.",
    read: (d, w) => (w === "cable" ? d.cable_real_under : undefined) ?? d.real_under },
];

/** Tries one alarm rule on the replayed days. Storm days are left out: the app expects its scores to move then. */
export function tryRule(s: Saved, id: SignalId, limit: number, inARow: number) {
  const signal = SIGNALS.find((x) => x.id === id)!, days = ordinary(s), from = days.findIndex((d) => d.day >= s.fault_day);
  const values = (w: World) => {
    const v = days.map((d) => signal.read(d, w));
    return id === "outcomes" ? v.map((_, i) => mean(v.slice(Math.max(0, i - 6), i + 1))) : v;
  };
  const rings = (v: number[]) => v.map((_, i) => i + 1 >= inARow && v.slice(i + 1 - inARow, i + 1).every((x) => x > limit));
  const real = values("real"), quiet = rings(real);
  /** Days from the start of the fault until the first alarm that the fault caused, with the wait for the answers. */
  const noticed = (w: World) => {
    const i = rings(values(w)).findIndex((r, k) => k >= from && r && !quiet[k]);
    return i < 0 ? null : Math.round((Date.parse(days[i].day) - Date.parse(s.fault_day)) / 864e5) + signal.wait;
  };
  return { days: days.length, falseAlarms: quiet.filter(Boolean).length, wind: noticed("wind"), cable: noticed("cable"), series: days.map((d, i) => ({ day: d.day, real: real[i], wind: values("wind")[i], cable: values("cable")[i] })) };
}

/** Answers needed before and after, so that a real drop is found 4 times in 5 with 1 false alarm in 20. The usual rule of thumb. */
export function answersNeeded(before: number, after: number) {
  const middle = (before + after) / 2;
  return Math.ceil((16 * middle * (1 - middle)) / (before - after) ** 2);
}

/** New answers by the day they were given, newest day first. */
export function byDay(answers: RagLiveAnswer[]) {
  const days = [...new Set(answers.map((a) => a.ts.slice(0, 10)))].sort().reverse();
  return days.map((day) => {
    const mine = answers.filter((a) => a.ts.startsWith(day)), scored = mine.filter((a) => a.status === "scored");
    const speed = mine.map((a) => a.latency_ms).sort((a, b) => a - b), sum = (k: "num" | "den") => scored.reduce((t, a) => t + a.scores.faithfulness[k], 0);
    return { day, answers: mine.length, declined: scored.filter((a) => a.judge?.declined).length, scored: scored.length, backed: sum("num"), claims: sum("den"),
      usd: mean(mine.map((a) => a.usd ?? 0)), ms: speed[Math.floor((speed.length - 1) / 2)], models: [...new Set(mine.map((a) => a.model))] };
  });
}
