"use client";

// The layer "Evaluation": how the AI parts are tested, as a path from the questions to what is still missing.

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorBox, Skeleton } from "@/components/ui";
import { evaluation, type Overview } from "@/lib/insideEvaluation";
import { AnswerScores, Blame } from "./evaluation/Answers";
import { JudgeStep, JudgeTest, People } from "./evaluation/Judge";
import { notes } from "./evaluation/notes";
import { Agents, Gate, Limits, NewAnswers, Sql } from "./evaluation/Running";
import { AnswerKey, Change, HowSure, Questions, SearchScores, Short } from "./evaluation/Search";
import { useLoad } from "./parts";
import { Walk, type WalkStep } from "./Walk";

export function Evaluation() {
  const { data, err, retry } = useLoad(evaluation.overview, "evaluation");
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!data) return <Skeleton className="h-96" label="Opening the test results…" />;
  return <Path o={data} />;
}

function Path({ o }: { o: Overview }) {
  const router = useRouter();
  const [picked, onId] = useState<string | null>(null);
  const found = { o, id: picked ?? "D20", onId }; // the question that Search and Prompt start with
  const written = { o, id: picked ?? "D26", onId }; // the one recorded answer with a claim that is not backed
  const steps: WalkStep[] = [
    { id: "short", label: "The short version", title: "How do we know the AI answers are any good?", body: null,
      lead: "We ask questions whose answers are already known, and score what comes back. Each part is scored on its own, so a bad result shows which part to fix." },
    { id: "questions", label: "Test questions", title: "Where do the test questions come from?", body: <Questions o={o} />,
      lead: `Claude wrote ${o.questions.length} questions from the app’s own documents, and later ${o.held_out.questions} more that were kept aside. Some have an answer there, some do not, and some must be refused.` },
    { id: "key", label: "The answer key", title: "How is a right answer written down?", body: <AnswerKey {...found} />,
      lead: "As a short list of facts that a full answer must give. Each fact has a text pattern that proves a passage holds it, so code can check the search without any AI." },
    { id: "search", label: "Search scores", title: "How is the search scored?", body: <SearchScores {...found} />,
      lead: "By two things: did the needed facts come back, and how near the top were they? Here are the sums for one question." },
    { id: "sure", label: "How sure we are", title: "How much can these numbers be trusted?", body: <HowSure o={o} />,
      lead: "Less than they seem. The test is small, so a few other questions could have moved every score." },
    { id: "change", label: "Testing a change", title: "How do we know a change helped?", body: <Change />,
      lead: "Ask the same questions before and after, and look at each one. An average can rise while some questions get worse." },
    { id: "claims", label: "Answer scores", title: "How is a written answer scored?", body: <AnswerScores {...written} />,
      lead: "It is cut into single claims, and each claim is looked up in the passages Claude was given. Then the answer is compared with the list of needed facts." },
    { id: "blame", label: "Finding the cause", title: "When a fact is missing, whose fault is it?", body: <Blame o={o} onOpen={(q) => { onId(q); router.push("/inside?layer=evaluation&step=claims", { scroll: false }); }} />,
      lead: "Either search never found it, or Claude had it and left it out. The two need different repairs." },
    { id: "judge", label: "The judge", title: "Who decides whether a claim is backed?", body: <JudgeStep o={o} />,
      lead: "Another Claude model, called the judge. It reads the passages and the answer, and gives a verdict on each claim. It can be wrong." },
    { id: "people", label: "Check the judge", title: "Would a person agree with the judge?", body: <People o={o} />,
      lead: "Nobody knows yet, because no person has checked it. These 20 statements make it possible in about half an hour." },
    { id: "exam", label: "Test the judge", title: "Does the judge notice a wrong statement?", body: <JudgeTest />,
      lead: "Give it statements where one detail was changed on purpose. Count the ones it catches, and the right ones it flags by mistake." },
    { id: "sql", label: "Data questions", title: "How is a database query scored?", body: <Sql o={o} />,
      lead: "By its result. A query written beforehand gives the right rows, and Claude’s query has to return the same ones." },
    { id: "agents", label: "Agents", title: "How is an agent scored?", body: <Agents o={o} />,
      lead: "By what it achieved. An agent chooses its own steps, so there is no single right path to compare with." },
    { id: "live", label: "New answers", title: "What about questions nobody prepared?", body: <NewAnswers />,
      lead: "They have no answer key, so only part of the scores is possible. The judge can still check that each claim is backed." },
    { id: "gate", label: "Stopping a release", title: "What happens when quality drops?", body: <Gate o={o} />,
      lead: "Some checks stop the build. The scores themselves do not." },
    { id: "limits", label: "What is missing", title: "What would a stronger evaluation need?", body: <Limits o={o} />,
      lead: "People, more questions, and repeated runs. These are the known gaps, the most important first." },
  ];
  const extra = notes(o);
  return <Walk layer="evaluation" steps={steps.map((s) => ({ ...s, ...extra[s.id], body: s.body ?? <Short o={o} steps={steps} /> }))} />;
}
