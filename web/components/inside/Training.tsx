"use client";

// The layer "Model training": the whole way from past outages to the active risk model, as a path of steps.

import { useState } from "react";
import { ErrorBox, Skeleton } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import { dataApi, type ModelFiles } from "@/lib/insideData";
import { training, type Overview } from "@/lib/insideTraining";
import { useLoad } from "./parts";
import { Baseline, CalibrationStep, Results, Threshold } from "./training/Measure";
import { notes } from "./training/notes";
import { Leakage, Question, Rare, RowStep, Short, Split, type Choice } from "./training/Rows";
import { Drift, Limits, ReasonsStep, Release } from "./training/Running";
import { Boosting, Settings, TreeStep } from "./training/Trees";
import { Walk, type WalkStep } from "./Walk";

export function Training() {
  const { data, err, retry } = useLoad(() => Promise.all([training.overview(), dataApi.model()]), "training");
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!data) return <Skeleton className="h-96" label="Opening the training record…" />;
  return <Path o={data[0]} files={data[1]} />;
}

function Path({ o, files }: { o: Overview; files: ModelFiles }) {
  const [choice, setChoice] = useState<Choice>({ segment: o.example, yes: true });
  const segments = [...new Set([o.example, choice.segment, ...files.segments])];
  const c = o.counts, rowProps = { o, segments, choice, onChoice: setChoice };
  const steps: WalkStep[] = [
    { id: "short", label: "The short version", title: "How does the model learn from past outages?", body: null,
      lead: <>It studies {fmtNum(c.learned)} examples from the past. Each one has the facts about a power line on one day, and whether an outage followed. It is then tested on newer days it has not seen, and a person decides whether it is used.</> },
    { id: "question", label: "The question", title: "What is the model asked to predict?", body: <Question {...rowProps} />,
      lead: "Will this power line have an outage in the next 72 hours? For a past day the answer is known. It is called the label: 1 for yes, 0 for no." },
    { id: "row", label: "A training row", title: "Where does one training row come from?", body: <RowStep {...rowProps} />,
      lead: `A row is one line on one day: ${o.facts.length} facts that were known before that day, and the answer. Here are five of the facts, worked out again from the records behind them.` },
    { id: "rare", label: "Rare outages", title: "What if almost every answer is “no”?", body: <Rare o={o} />,
      lead: "Outages are rare, so a model could look right by always saying no. Every “yes” is kept, most quiet “no” rows are left out, and weights keep the balance honest." },
    { id: "split", label: "Learn and test days", title: "How is the model tested fairly?", body: <Split o={o} />,
      lead: <>It learns from the older days and is tested on the newer ones. No row is moved from one side to the other. The line between them is {o.cut_day}.</> },
    { id: "leakage", label: "Leakage", title: "Could the model have seen the answer?", body: <Leakage o={o} />,
      lead: "Leakage means a fact contains something that was not known on the day. The score then looks excellent and the model fails in real use." },
    { id: "tree", label: "One tree", title: "How does one tree learn?", body: <TreeStep />,
      lead: "It looks for the yes or no question that best separates the rows guessed too low from the rows guessed too high. Then it corrects each side a little." },
    { id: "boosting", label: "Many trees", title: "Why are the trees grown one after another?", body: <Boosting />,
      lead: `Each new tree works on the errors that the trees before it left. The model in use adds up ${o.settings.n_estimators} such corrections. This is called gradient boosting.` },
    { id: "settings", label: "Settings", title: "Who chose the settings, and are they the best?", body: <Settings o={o} />,
      lead: "They were chosen by hand and not searched. To see what that costs, the model was trained again with other settings, one change at a time." },
    { id: "calibration", label: "Calibration", title: "Is 30% really 30%?", body: <CalibrationStep />,
      lead: "Not straight from the trees. Their raw scores run too high. Calibration replaces each score with how often an outage really followed for scores like it." },
    { id: "results", label: "Results", title: "How good is the model?", body: <Results o={o} />,
      lead: "On storm days most of the lines it puts first really have an outage. On quiet days it beats random picks, but most of its picks would still be wrong." },
    { id: "baseline", label: "A simpler model", title: "Is the complicated model worth it?", body: <Baseline o={o} />,
      lead: "Partly. It is clearly better at telling dangerous days from calm ones. For ordering the lines within one day, a simpler model is about as good." },
    { id: "threshold", label: "When to act", title: "At what chance should a crew go out?", body: <Threshold />,
      lead: "A lower bar finds more outages and causes more false alarms. The model gives the chance, and people choose the bar." },
    { id: "reasons", label: "Reasons", title: "Why did this line get this score?", body: <ReasonsStep files={files} segment={choice.segment} onSegment={(segment) => setChoice({ ...choice, segment })} />,
      lead: "Every score splits exactly into a starting value and one push per fact. The method is called SHAP." },
    { id: "release", label: "Save and approve", title: "How does a new model get into use?", body: <Release o={o} files={files} />,
      lead: "It is saved under its own number, compared with the model in use, and waits until a person makes it active." },
    { id: "drift", label: "Drift and retraining", title: "When does the model need replacing?", body: <Drift o={o} files={files} />,
      lead: "When today no longer looks like the days it learned from. This is called drift, and it is measured for every fact and for the scores." },
    { id: "limits", label: "What is missing", title: "What does this training not do?", body: <Limits o={o} />,
      lead: "These are the known gaps, why each one matters, and how it would be closed." },
  ];
  const extra = notes(o);
  return <Walk layer="training" steps={steps.map((s) => ({ ...s, ...extra[s.id], body: s.body ?? <Short o={o} steps={steps} /> }))} />;
}
