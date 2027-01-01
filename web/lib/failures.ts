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
  handled: { label: "Handled", tone: "bg-success-soft text-success ring-success/30", what: "The app recovers or blocks it by itself." },
  flagged: { label: "Flagged", tone: "bg-warning-soft text-warning ring-warning/30", what: "The app shows a warning, and a person has to act." },
  missed: { label: "Not caught", tone: "bg-destructive-soft text-destructive ring-destructive/30", what: "Nothing in the running app notices it today." },
};
export const OUTCOMES: Outcome[] = ["handled", "flagged", "missed"];

export const VERDICT: Record<Verdict, { icon: string; box: string; text: string }> = {
  good: { icon: "✓", box: "border-success/30 bg-success-soft", text: "text-success" },
  warn: { icon: "!", box: "border-warning/30 bg-warning-soft", text: "text-warning" },
  bad: { icon: "✕", box: "border-destructive/30 bg-destructive-soft", text: "text-destructive" },
};

export const STEP: Record<string, { icon: string; tone: string }> = {
  done: { icon: "✓", tone: "bg-success-soft text-success" },
  warning: { icon: "!", tone: "bg-warning-soft text-warning" },
  failed: { icon: "✕", tone: "bg-destructive-soft text-destructive" },
  blocked: { icon: "■", tone: "bg-destructive text-destructive-foreground" },
  skipped: { icon: "–", tone: "bg-muted text-muted-foreground" },
};
