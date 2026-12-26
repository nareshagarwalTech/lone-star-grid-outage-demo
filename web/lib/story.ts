// The question each demo page answers, in the order of the menu. Shown in both modes, so it stays neutral.
// Like clicks.ts, this file is not part of the Ask index (databricks/rag/app_docs.py), so its wording can change without a rebuild.
import { NAV_GROUPS, isActive } from "./nav";

const QUESTIONS: Record<string, string> = {
  "/": "Which power lines are most likely to lose power in the next 72 hours?",
  "/data-hub": "Where does the data come from, and how is it cleaned?",
  "/training": "How does the model learn from past outages?",
  "/model-lab": "How do we know the model is any good?",
  "/storm": "A storm is coming. Which lines should crews check first?",
  "/patrol": "A crew checked a line. What does the system do with what they found?",
  "/ask": "How can anyone ask a question and trust the answer?",
  "/rag-quality": "How do we know those answers are right?",
  "/agents": "Which paperwork can AI do, and where does a person decide?",
  "/planner": "Can AI choose its own steps to reach a goal?",
  "/agent-evals": "How are the AI agents built and tested?",
  "/failures": "What happens when something breaks?",
  "/drift": "How do we notice that the model is getting out of date?",
  "/audit": "Who did what, and when?",
  "/architecture": "How do all the parts fit together?",
};

export const STORY = NAV_GROUPS.flatMap((g) => g.items).filter((n) => n.href in QUESTIONS).map((n) => ({ ...n, question: QUESTIONS[n.href] }));

/** Where a page stands in the story, or undefined for the pages to explore freely. */
export function storyAt(path: string) {
  const i = STORY.findIndex((s) => isActive(s.href, path));
  return i < 0 ? undefined : { step: i + 1, total: STORY.length, here: STORY[i], prev: STORY[i - 1], next: STORY[i + 1] };
}
