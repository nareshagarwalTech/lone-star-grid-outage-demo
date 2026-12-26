"use client";

// The layer "Agent tools and memory": from one tool description to what an agent remembers, as a path of steps.

import { ErrorBox, Skeleton } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import { agentTools, usd, type Overview } from "@/lib/insideAgentTools";
import { CallStep, Limits, Loop, Short, ToolStep, Wrong } from "./agent-tools/Calls";
import { CostStep, GraphOrAgent, McpStep, MemoryStep, Missing, Pause, StateStep } from "./agent-tools/Memory";
import { notes } from "./agent-tools/notes";
import { useLoad } from "./parts";
import { Walk, type WalkStep } from "./Walk";

export function AgentTools() {
  const { data, err, retry } = useLoad(agentTools.overview, "agent-tools");
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!data) return <Skeleton className="h-96" label="Opening the recorded runs…" />;
  return <Path o={data} />;
}

function Path({ o }: { o: Overview }) {
  const s = o.recorded.summary;
  const steps: WalkStep[] = [
    { id: "short", label: "The short version", title: "What is an agent?", body: null,
      lead: "Claude can only write text. An agent is a loop around it: Claude asks for a tool, the app runs it and sends the result back, and Claude decides what to do next, until the work is done." },
    { id: "tool", label: "A tool", title: "What does Claude know about a tool?", body: <ToolStep o={o} />,
      lead: `A name, a sentence that says when to use it, and a form for the input. The Storm Planner gives Claude ${o.tools.length} such tools.` },
    { id: "call", label: "One call", title: "What is sent when Claude uses a tool?", body: <CallStep o={o} />,
      lead: "Two messages. Claude writes a request and stops. The app does the work and sends the answer back." },
    { id: "loop", label: "The next step", title: "Who decides what happens next?", body: <Loop o={o} />,
      lead: "Claude does, after reading the last result. The app decides whether the request is carried out." },
    { id: "wrong", label: "Wrong calls", title: "What happens when a call is wrong?", body: <Wrong o={o} />,
      lead: "The tool does not run, or the plan is not accepted. Claude gets a message that says what to change, and can try again." },
    { id: "limits", label: "Limits", title: "What stops it from running for ever?", body: <Limits o={o} />,
      lead: `Code does. A run ends after ${o.limits.turns} decisions, ${o.limits.seconds / 60} minutes or ${usd(o.limits.usd, 2)}, whichever comes first.` },
    { id: "graph", label: "Graph or agent", title: "Should the code or Claude choose the steps?", body: <GraphOrAgent o={o} />,
      lead: "If the steps are known, the code should. It is cheaper and easier to test. An agent pays off when the steps depend on the goal." },
    { id: "state", label: "Saved state", title: "What is saved while an agent works?", body: <StateStep o={o} />,
      lead: "After every step, a copy of everything the run knows, and which step comes next. Such a copy is called a checkpoint." },
    { id: "pause", label: "Waiting", title: "How can a run wait hours for a person?", body: <Pause o={o} />,
      lead: "It does not wait. It saves its state and ends. When the person decides, the state is loaded and the run goes on." },
    { id: "memory", label: "Memory", title: "What does an agent remember afterwards?", body: <MemoryStep o={o} />,
      lead: "Within a run, everything. After the run, nothing. The approved plans are kept as records, but the next run does not read them." },
    { id: "cost", label: "Long conversations", title: "What does each extra decision cost?", body: <CostStep o={o} />,
      lead: `Every decision sends the whole conversation again, so later ones carry more. A recorded run cost ${usd(s.usd_average, 3)} on average and took ${fmtNum(s.seconds_average)} seconds.` },
    { id: "mcp", label: "MCP", title: "How can another AI program use these tools?", body: <McpStep o={o} />,
      lead: "Through MCP, the Model Context Protocol. It is a standard way for programs to list tools and call them. This app offers six tools that only read." },
    { id: "missing", label: "What is missing", title: "What is not built, and why?", body: <Missing o={o} />,
      lead: "Some parts were left out on purpose, others are gaps. For each one, this is the reason and the point at which it would be worth building." },
  ];
  const extra = notes(o);
  return <Walk layer="tools" steps={steps.map((x) => ({ ...x, ...extra[x.id], body: x.body ?? <Short o={o} steps={steps} /> }))} />;
}
