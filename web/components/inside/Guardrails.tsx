"use client";

// The layer "Guardrails and security": attacks followed through every check, as a path of steps.

import { useState } from "react";
import { ErrorBox, Skeleton } from "@/components/ui";
import { loadGuards, type Guards } from "@/lib/insideGuards";
import { ClaudeCheck, Door, Follow, Rules, Short, Threats } from "./guards/Entrance";
import { notes } from "./guards/notes";
import { Draft, Hidden, Limits, Person, Private, Query, Tools, Without } from "./guards/Work";
import { useLoad } from "./parts";
import { Walk, type WalkStep } from "./Walk";

export function Guardrails() {
  const { data, err, retry } = useLoad(loadGuards, "guards");
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!data) return <Skeleton className="h-96" label="Running the checks…" />;
  return <Path d={data} />;
}

function Path({ d }: { d: Guards }) {
  const [text, setText] = useState(d.attacks[0].text);
  const chosen = { d, attack: d.attacks.find((a) => a.text === text) ?? d.attacks[0], onAttack: setText };
  const steps: WalkStep[] = [
    { id: "short", label: "The short version", title: "What stops a harmful request?", body: null,
      lead: "Several checks in a row, each of a different kind. Most important of all, the AI has no way to act on the grid. It can read, write a proposal, and wait for a person." },
    { id: "threats", label: "What could go wrong", title: "What are we protecting against?", body: <Threats />,
      lead: "Six things. Each one is met by a different check, because no single check covers them all." },
    { id: "follow", label: "Follow one attack", title: "What happens to a real attack?", body: <Follow {...chosen} />,
      lead: "Choose an attack and see what each check did with it. The same words take a different path in an agent and in Ask." },
    { id: "door", label: "Who may ask", title: "Who may ask, and how often?", body: <Door d={d} />,
      lead: "Anyone may read and ask, within limits. A passcode can protect everything that changes the demo for others." },
    { id: "rules", label: "Fixed rules", title: "What can fixed rules catch?", body: <Rules {...chosen} />,
      lead: "They catch the wordings they were written for, at once and for free. They miss the same attack in other words." },
    { id: "classifier", label: "The Claude check", title: "How does Claude judge a request?", body: <ClaudeCheck {...chosen} />,
      lead: "A small, fast Claude model reads each agent request that the rules let through. It judges the meaning, and answers in a fixed form: harmful or not, which kind, and why." },
    { id: "hidden", label: "Hidden orders", title: "What if the attack is inside a document?", body: <Hidden d={d} />,
      lead: "Then checking the question does not help, because the question is honest. The finished answer has to be checked too." },
    { id: "sql", label: "Database queries", title: "Can Claude damage or leak the data?", body: <Query d={d} />,
      lead: "Claude writes a query, and code decides whether it runs. It may only read, and only from tables on a list." },
    { id: "tools", label: "Tools and limits", title: "What is the AI able to do at all?", body: <Tools d={d} />,
      lead: "Very little, on purpose. This is the strongest protection, because it does not depend on spotting the attack." },
    { id: "output", label: "Checking the draft", title: "What if Claude writes something it should not?", body: <Draft d={d} />,
      lead: "Code reads every draft before a person does. A draft that orders crews out is sent back once, and then the run is stopped." },
    { id: "person", label: "A person decides", title: "What does the approval protect?", body: <Person d={d} />,
      lead: "Nothing is issued until a person says yes. Even then, the approval covers only what was proposed." },
    { id: "private", label: "Private details", title: "Where could personal details leak?", body: <Private d={d} />,
      lead: "Mostly in the records an app keeps about itself. Emails, phone numbers and keys are covered before a record is saved." },
    { id: "without", label: "With a check off", title: "What gets through without each check?", body: <Without d={d} />,
      lead: "This is what each check is worth. Where it could be measured, the same case was run with the check and without it." },
    { id: "limits", label: "What is missing", title: "What can still go wrong?", body: <Limits d={d} />,
      lead: "These are the known gaps, why each one matters, and how it would be closed." },
  ];
  const extra = notes(d);
  return <Walk layer="guardrails" steps={steps.map((s) => ({ ...s, ...extra[s.id], body: s.body ?? <Short d={d} steps={steps} /> }))} />;
}
