"use client";

// The layer "Drift and monitoring": noticing that a model or an AI answer got worse, and what to do then.

import { ErrorBox, Skeleton } from "@/components/ui";
import { monitoring, type Overview } from "@/lib/insideMonitoring";
import { AiSide, Limits, Path, Repair } from "./monitoring/Acting";
import { Kinds, Season, Short, Today } from "./monitoring/Changes";
import { notes } from "./monitoring/notes";
import { Alarms, Missed, Waiting, Worse } from "./monitoring/Outcomes";
import { useLoad } from "./parts";
import { Walk, type WalkStep } from "./Walk";

export function Monitoring() {
  const { data, err, retry } = useLoad(monitoring.overview, "monitoring");
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!data) return <Skeleton className="h-96" label="Opening the replay…" />;
  return <Steps o={data} />;
}

function Steps({ o }: { o: Overview }) {
  const steps: WalkStep[] = [
    { id: "short", label: "The short version", title: "How do we notice that a model got worse?", body: null,
      lead: "Watch three things: the facts going in, the scores coming out, and what really happened. The first two are known at once, but only the third is proof." },
    { id: "kinds", label: "What can change", title: "What can go wrong after a model is in use?", body: <Kinds o={o} />,
      lead: "The data can break, the world can look different, or the causes of outages can change. Each needs another reaction, so the first job is to tell them apart." },
    { id: "today", label: "Today’s check", title: "Some facts are red today. Is that a problem?", body: <Today o={o} />,
      lead: "Not by itself. A red fact is a question. First check whether the grid changed, or whether the days it is compared with are a poor yardstick." },
    { id: "season", label: "Season or change", title: "Is it only the season?", body: <Season o={o} />,
      lead: "Compare with the same weeks of last year. A season looks normal then, and a real change does not." },
    { id: "worse", label: "Proof", title: "The facts moved. Did the predictions get worse?", body: <Worse o={o} />,
      lead: "Only real outages can tell. So past days were replayed, and each day’s predictions were compared with what happened next." },
    { id: "waiting", label: "The wait", title: "What do we know before the answers are in?", body: <Waiting o={o} />,
      lead: "Less than it seems. A prediction for 72 hours can only be judged after 72 hours, and some reports come later still." },
    { id: "missed", label: "What it misses", title: "Can something go wrong without an alarm?", body: <Missed o={o} />,
      lead: "Yes. Two faults were planted in a copy of the data. The app’s check found one of them after weeks, and the other never." },
    { id: "alarms", label: "Alarm rules", title: "When should an alarm ring?", body: <Alarms o={o} />,
      lead: "Early enough to help, and rarely enough to be believed. A low limit finds more and also rings for nothing." },
    { id: "repair", label: "Would a retrain help?", title: "The world changed. Does a retrain fix it?", body: <Repair o={o} />,
      lead: "Not by itself. New days are few at first, and a model that learns only from them forgets the rare storms." },
    { id: "path", label: "Alarm to new model", title: "What happens between an alarm and a new model?", body: <Path o={o} />,
      lead: "First repair the data, then find the cause. Training comes fourth, and a person decides whether the new model is used." },
    { id: "ai", label: "The AI side", title: "How is the language model watched?", body: <AiSide o={o} />,
      lead: "By its answers, because it has no score to compare. Quality, refusals, cost, speed and the model’s version can all change." },
    { id: "limits", label: "What is not watched", title: "What would nobody notice today?", body: <Limits o={o} />,
      lead: "A feed that is wrong but not blank, and predictions that miss. These are the gaps." },
  ];
  const extra = notes(o);
  return <Walk layer="monitoring" steps={steps.map((s) => ({ ...s, ...extra[s.id], body: s.body ?? <Short o={o} steps={steps} /> }))} />;
}
