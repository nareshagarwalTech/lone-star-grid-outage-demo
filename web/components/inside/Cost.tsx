"use client";

// The layer "Cost, speed and scaling": from one question's seconds and cents to a thousand people, as a path of steps.

import { ErrorBox, Skeleton } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import { costApi, middle, perQuestion, usd, warm, type Overview } from "@/lib/insideCost";
import { notes } from "./cost/notes";
import { Breaks, CrowdStep, Money, MonthStep, Production, Unknown } from "./cost/Scale";
import { FirstQuestion, FirstWord, Models, OneQuestion, Runs, Saving, Short } from "./cost/Spend";
import { useLoad } from "./parts";
import { Walk, type WalkStep } from "./Walk";

export function Cost() {
  const { data, err, retry } = useLoad(costApi.overview, "cost");
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!data) return <Skeleton className="h-96" label="Opening the recorded times and costs…" />;
  return <Path o={data} />;
}

function Path({ o }: { o: Overview }) {
  const q = perQuestion(o), b = o.recorded.briefing, first = o.recorded.questions[0], free = o.measured.crowds[0].runs;
  const steps: WalkStep[] = [
    { id: "short", label: "The short version", title: "What does it cost, and how fast is it?", body: null,
      lead: `One question takes about ${q.seconds.toFixed(0)} seconds and costs one to two cents. Almost all of both goes to Claude writing the answer. With more people, the money for the day runs out first, and then the small server gets slow.` },
    { id: "question", label: "One question", title: "Where do the seconds and cents of one question go?", body: <OneQuestion o={o} />,
      lead: "To the text that Claude writes. The app’s own search and checks take a fraction of a second and cost nothing extra." },
    { id: "first-word", label: "First word", title: "Why does it feel faster than it is?", body: <FirstWord o={o} />,
      lead: `The answer appears while Claude is still writing it. Reading can start after about ${middle(warm(o).map((x) => x.first_word_s)).toFixed(0)} seconds, not after ${middle(warm(o).map((x) => x.done_s)).toFixed(0)}.` },
    { id: "runs", label: "Briefing and plan", title: "What do a briefing and a plan cost?", body: <Runs o={o} />,
      lead: `Three to four cents each. The recorded briefing took ${b.done_s.toFixed(0)} seconds, and a planner run takes ${o.planner.seconds_average} on average.` },
    { id: "models", label: "Which model", title: "Which Claude model does which job?", body: <Models o={o} />,
      lead: "A small, fast model sorts and checks. A larger one writes and decides. The rule is what a mistake would cost." },
    { id: "saving", label: "What caches save", title: "What does it save to keep results?", body: <Saving o={o} />,
      lead: "A kept answer is free and almost instant. The prompt cache only makes repeated text cheaper, and Claude still writes." },
    { id: "start", label: "First question", title: "Why was the first question after a start so slow?", body: <FirstQuestion o={o} />,
      lead: `Because the server loaded the library that talks to Claude only when it was first needed. On a tenth of a processor, that step took ${(first.steps[1].ms / 1000).toFixed(0)} seconds. Now it is loaded right after the start.` },
    { id: "limits", label: "Spending limits", title: "What stops the spending?", body: <Money o={o} />,
      lead: `Four limits in the app, one inside the other. The outer one allows ${usd(o.limits.daily_usd, 2)} a day for every call to Claude.` },
    { id: "crowd", label: "Many at once", title: "What happens when many people ask at the same moment?", body: <CrowdStep o={o} />,
      lead: `They wait for the processor, not for Claude. On today’s size, ${free[free.length - 1].people} people at once see the first word after ${free[free.length - 1].first_word_s.toFixed(0)} seconds instead of ${free[0].first_word_s.toFixed(0)}.` },
    { id: "scale", label: "More people", title: "What breaks first with 10, 100 or 1,000 people?", body: <Breaks o={o} />,
      lead: "The budget, long before the technology. Memory is nearly full before anyone asks, and at 1,000 people the processor is too small as well. Claude’s own limits are far away." },
    { id: "production", label: "Production", title: "What would change for real use?", body: <Production o={o} />,
      lead: "First a server that is always on. Then everything that is counted or kept moves out of its memory. Only after that do more servers help." },
    { id: "month", label: "A month’s bill", title: "How do you work out a month’s cost?", body: <MonthStep o={o} />,
      lead: "Count the questions, multiply by the price of one, then add the runs and the server." },
    { id: "unknown", label: "What is not known", title: "What is not measured, and what is missing?", body: <Unknown o={o} />,
      lead: `The times come from ${fmtNum(o.recorded.questions.length)} real questions, and the crowds from a test machine. This is what those numbers cannot say.` },
  ];
  const extra = notes(o);
  return <Walk layer="cost" steps={steps.map((x) => ({ ...x, ...extra[x.id], body: x.body ?? <Short o={o} steps={steps} /> }))} />;
}
