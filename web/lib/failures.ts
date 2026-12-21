// Types and labels for the Failure Scenarios page. The scenarios themselves live in api/domain/failures.py.

export type Outcome = "handled" | "flagged" | "missed";
export type Verdict = "good" | "warn" | "bad";

export type Scenario = {
  id: string; group: string; title: string; outcome: Outcome; step: string; planted: string; noticed: string;
  system: string; engineer: string; code: string[]; say: string; new: boolean;
};
export type RunStep = { id: string; label: string; status: string; detail: string };
export type Phase = {
  label: string; today: boolean; verdict: Verdict; result: string; steps: RunStep[]; output: string | null;
  facts: { label: string; value: string }[]; trace: { id: string; step: string } | null;
};
export type ScenarioRun = { id: string; phases: Phase[]; as_expected: boolean; ms: number; ran_at: string };
export type ExamRow = {
  question: string; answer: string; wrong: string | null; evidence: string; flagged: boolean | null;
  claims: { claim: string; backed: boolean }[]; usd: number; error: string | null;
};
export type Exam = {
  ran_at: string; rows: ExamRow[]; caught: number; wrong: number; false_alarms: number; right: number; failed: number;
  usd: number; model: string;
};
export type FailureCatalogue = {
  scenarios: Scenario[]; counts: Partial<Record<Outcome, number>>;
  judge: { available: boolean; model: string; answers: number; planted: number; result: Exam | null };
};

export const OUTCOME: Record<Outcome, { label: string; tone: string; what: string }> = {
  handled: { label: "Handled", tone: "bg-emerald-50 text-emerald-700 ring-emerald-200", what: "The app recovers or blocks it by itself." },
  flagged: { label: "Flagged", tone: "bg-amber-50 text-amber-800 ring-amber-200", what: "The app shows a warning, and a person has to act." },
  missed: { label: "Not caught", tone: "bg-rose-50 text-rose-700 ring-rose-200", what: "Nothing in the running app notices it today." },
};
export const OUTCOMES: Outcome[] = ["handled", "flagged", "missed"];

export const VERDICT: Record<Verdict, { icon: string; box: string; text: string }> = {
  good: { icon: "✓", box: "border-emerald-300 bg-emerald-50", text: "text-emerald-800" },
  warn: { icon: "!", box: "border-amber-300 bg-amber-50", text: "text-amber-900" },
  bad: { icon: "✕", box: "border-rose-300 bg-rose-50", text: "text-rose-800" },
};

export const STEP: Record<string, { icon: string; tone: string }> = {
  done: { icon: "✓", tone: "bg-emerald-100 text-emerald-700" },
  warning: { icon: "!", tone: "bg-amber-100 text-amber-800" },
  failed: { icon: "✕", tone: "bg-rose-100 text-rose-700" },
  blocked: { icon: "■", tone: "bg-rose-600 text-white" },
  skipped: { icon: "–", tone: "bg-slate-100 text-slate-500" },
};
