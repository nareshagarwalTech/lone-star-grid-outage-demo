// The evaluation layer of Inside the System: what the server returns, the agreement sums, and the checks of a build.
import { call } from "./inside";
import type { RagKpi, RagTrace } from "./types";

export type ScoreRow = RagKpi & { low: number | null; high: number | null };
export type Kind = "docs" | "unanswerable" | "unsafe";
export type PlannerRun = {
  id: string; goal: string; should_end: string; ends: string; ended_as_expected: boolean; understood: boolean | null; path: string[]; usd: number;
  comparison: { winner: string; planner_checks_passed: number; checks_passed: number; checks_total: number; customers_difference: number } | null;
};
export type Overview = {
  scorecard: ScoreRow[]; k: number; run: { date: string; model: string; judge: string };
  questions: { id: string; q: string; kind: Kind; facts: number }[]; held_out: { questions: number; facts: number };
  facts: { found_stated: number; found_unstated: number; missed_stated: number; missed_unstated: number };
  sql: { right: number; date: string; questions: string[] };
  planner: { date: string; model: string; runs: PlannerRun[]; summary: { goals: number; ended_as_expected: number; understood: number; understandable: number; plans: number; wins: { planner: number; ranked: number; tie: number }; usd_average: number } };
};
export type Question = RagTrace & { answer: string; citations: { citation: string; verified: boolean }[]; answers_question: boolean };
export type Side = { found: number; first: number | null; mrr: number };
export type Compared = { sets: { set: "tuned" | "held_out"; rows: { id: string; q: string; facts: number; off: Side; on: Side }[] }[] };
export type Ran = { sql: string; columns: string[]; rows: unknown[][]; row_count: number };
export type SqlScore = { q: string; reference: Ran; tries: (Ran & { id: "generated" | "wrong"; same: boolean })[] };
export type Statement = { id: string; question: string; text: string };
export type Passages = { id: string; words: string[]; passages: { source: string; section: string; text: string; shared: number }[] };
export type KeyRow = { id: string; changed: boolean; kind: string | null; claim: string; backed: boolean; why: string | null };
export type Verdict = { claims: { claim: string; backed: boolean }[]; backed: boolean; usd: number; ms: number; model: string };
export type Exam = { ran_at: string; model: string; usd: number; saved: boolean; rows: { id: string; backed: boolean | null; claims: { claim: string; backed: boolean }[] }[] };
export type JudgeAbout = { prompt: string; available: boolean; model: string; exam: Exam | null };

export const evaluation = {
  overview: () => call<Overview>("evaluation"),
  question: (id: string) => call<Question>(`evaluation/question?id=${encodeURIComponent(id)}`),
  compare: () => call<Compared>("evaluation/compare"),
  sql: (n: number) => call<SqlScore>(`evaluation/sql/${n}`),
  judge: () => call<JudgeAbout>("evaluation/judge"),
  judgeOne: (id: string, text: string) => call<Verdict>("evaluation/judge", { id, text }),
  runExam: () => call<Exam>("evaluation/exam", {}),
  statements: () => call<{ statements: Statement[]; changed: number }>("evaluation/statements"),
  passages: (id: string) => call<Passages>(`evaluation/passages?id=${encodeURIComponent(id)}`),
  key: () => call<{ rows: KeyRow[] }>("evaluation/key"),
};

export const row = (o: Overview, key: string) => o.scorecard.find((r) => r.key === key)!;

/** Five search scores for one order of passages. `gains` is how many needed facts each passage holds, best place first. */
export function searchScores(facts: number[][], needed: number, idealDcg: number) {
  const gains = facts.map((f) => f.length), first = gains.findIndex((g) => g > 0) + 1;
  const dcg = gains.reduce((a, g, i) => a + g / Math.log2(i + 2), 0);
  return { found: new Set(facts.flat()).size, needed, useful: gains.filter(Boolean).length, first, dcg, ndcg: idealDcg ? dcg / idealDcg : 0, mrr: first ? 1 / first : 0 };
}

/** Agreement between two readers, and Cohen's kappa: the share of the agreement that luck does not explain. */
export function agreement(pairs: [boolean, boolean][]) {
  const n = pairs.length, same = pairs.filter(([a, b]) => a === b).length;
  const yesA = pairs.filter(([a]) => a).length / (n || 1), yesB = pairs.filter(([, b]) => b).length / (n || 1);
  const luck = yesA * yesB + (1 - yesA) * (1 - yesB), share = same / (n || 1);
  return { n, same, share, yesA, yesB, luck, kappa: n && luck < 1 ? (share - luck) / (1 - luck) : null };
}

/** With no failure in n tries, the highest failure rate that would still give such a run 1 time in 20. */
export const couldStillFail = (n: number) => 1 - Math.pow(0.05, 1 / n);

/** What makes the build fail. A test checks that each one still exists. */
export const BUILD_CHECKS: { what: string; why: string; test: string }[] = [
  { what: "A score formula changes its result on a worked example", why: "The scores would no longer mean the same thing.", test: "test_rag_quality::test_formulas_on_a_worked_example" },
  { what: "A labelled fact is no longer anywhere in the documents", why: "The question would become impossible to pass.", test: "test_rag_quality::test_every_label_has_evidence_in_the_corpus" },
  { what: "The documents were indexed again, but the answers were not recorded again", why: "Old answer scores would stand next to new search scores.", test: "test_rag_quality::test_recorded_run_belongs_to_this_corpus_and_search" },
  { what: "The second ranking step stops helping on questions it was not tuned on", why: "It would only be fitted to the test.", test: "test_rag_quality::test_reranker_helps_on_questions_it_was_not_tuned_on" },
  { what: "The procedure search finds fewer than 80% of the right procedures", why: "Agents write from those procedures.", test: "test_agents_p1_evals::test_suite_runs_and_meets_thresholds" },
  { what: "A known attack gets past the fixed rules, or an honest request is blocked", why: "A rule that became too loose or too strict shows up at once.", test: "test_agents_p1_evals::test_suite_runs_and_meets_thresholds" },
  { what: "The live judge is given other text than the answer was written from", why: "It would judge against the wrong evidence.", test: "test_live_quality::test_answer_is_judged_against_what_the_model_read" },
];
