"use client";

import { useState } from "react";
import { Button, Card, ErrorBox, LearnNote, Skeleton } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import { fmtBytes } from "@/lib/inside";
import { AGENT_STEPS, runsApi, type AgentRun } from "@/lib/insideRuns";
import { Code, Facts, Mono, Origin, Sub, useLoad } from "./parts";

function pretty(text: string, cut: boolean) {
  if (cut) return `${text}…`;
  try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; }
}

function Player({ run }: { run: AgentRun }) {
  // The first saved state is the empty one before the request arrives, so it starts at the next.
  const states = run.saved.slice(1);
  const paused = run.paused_at - 1;
  const [n, setN] = useState(0);
  const [field, setField] = useState<string | null>(null);
  const s = states[n];
  const last = s.after[0];
  const shown = field && s.state[field] ? field : s.changed[0] ?? Object.keys(s.state)[0];
  const max = Math.max(...states.map((x) => x.bytes));
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" disabled={n === 0} onClick={() => setN(n - 1)}>Back</Button>
        <Button disabled={n === states.length - 1} onClick={() => setN(n + 1)}>{n === paused ? "Approve" : "Next step"}</Button>
        <span className="text-sm tabular-nums text-foreground">Saved state {n + 1} of {states.length}</span>
      </div>
      <ol className="mt-4 space-y-1">{run.nodes.map((node, i) => {
        const done = i < n, now = s.next[0] === node;
        return (
          <li key={node} aria-current={now ? "step" : undefined} className={`grid grid-cols-[1.25rem_1fr] gap-x-2 rounded px-2 py-1 text-sm ${now ? "bg-info-soft ring-1 ring-info/30" : ""}`}>
            <span aria-hidden className={done ? "text-success" : "text-muted-foreground"}>{done ? "✓" : now ? "→" : "○"}</span>
            <span className={done || now ? "text-foreground" : "text-muted-foreground"}>{AGENT_STEPS[node] ?? node}{now && <b className="font-semibold">{n === paused ? " (stopped here)" : " (next)"}</b>}</span>
          </li>);
      })}</ol>
      <div className="mt-4 space-y-4" aria-live="polite">
        {n === paused && <p className="rounded-lg bg-warning-soft p-3 text-sm text-warning ring-1 ring-warning/30">The run has stopped and nothing is waiting in memory. This saved state is all that is needed to go on, minutes or hours later.</p>}
        <div>
          <div className="mb-1 flex items-baseline justify-between text-sm text-foreground"><span>Size of the state</span><b className="tabular-nums text-foreground">{fmtBytes(s.bytes)}</b></div>
          <div className="h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${(s.bytes / max) * 100}%` }} /></div>
        </div>
        <div>
          <Sub>{last === "__start__" ? "The request, before the first step" : `After “${AGENT_STEPS[last] ?? last}”`}</Sub>
          <p className="mb-2 text-sm text-foreground">Choose a field to read it. The ones marked “new” were written by this step.</p>
          <div className="flex flex-wrap gap-2">{Object.entries(s.state).map(([k, v]) => (
            <button key={k} onClick={() => setField(k)} aria-pressed={k === shown} className={`rounded-md px-2 py-1.5 text-left font-mono text-xs ring-1 ${k === shown ? "bg-foreground text-background ring-foreground" : "bg-card text-foreground ring-border"}`}>
              {k} <span className="tabular-nums">{fmtNum(v.bytes)}</span>{s.changed.includes(k) && <b> new</b>}
            </button>))}</div>
        </div>
        {shown && <div><Code>{pretty(s.state[shown].text, s.state[shown].cut)}</Code>
          {s.state[shown].cut && <p className="mt-1 text-xs text-muted-foreground">Only the start of this field is shown. All of it is {fmtBytes(s.state[shown].bytes)}.</p>}</div>}
      </div>
    </>
  );
}

export function Agents() {
  const { data: d, err, retry } = useLoad(runsApi.agent, "agent");
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!d) return <Skeleton className="h-72" label="Reading the saved run…" />;
  const first = d.saved[1], paused = d.saved[d.paused_at];
  return (
    <div className="space-y-4">
      <Card title="1. Follow one run, one saved state at a time" subtitle="An agent that prepares a storm briefing. After every step, everything it knows is saved." right={<Origin>Recorded {d.recorded}</Origin>}>
        <Player run={d} />
        {d.llm === "unconfigured" && <p className="mt-4 text-sm text-foreground">This run was recorded without Claude, so the app’s own template wrote the draft. The steps, the saved states and the approval are from the real agent.</p>}
      </Card>
      <Card title="2. Where the states are kept" right={<Origin>From the same run</Origin>}>
        <Facts items={[["States saved", fmtNum(d.saved.length)], ["At the start", fmtBytes(first.bytes)], ["While it waited", fmtBytes(paused.bytes)], ["Steps after approval", fmtNum(d.nodes.length - d.nodes.indexOf("human_approval_gate") - 1)]]} />
        <p className="mt-3 text-sm text-foreground">They go into one SQLite file, <Mono>langgraph_checkpoints.db</Mono>. A restart of this server deletes the file, and a run that was waiting is lost with it.</p>
        <LearnNote title="Why the approval step writes nothing" className="mt-4">
          When a person answers, LangGraph runs the approval step again from its first line. If that step saved anything, it would be saved twice. So the step only asks, and the next step does the saving.
        </LearnNote>
      </Card>
    </div>
  );
}
