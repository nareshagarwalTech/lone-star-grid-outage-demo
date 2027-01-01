"use client";

// Steps 1 to 6: what an agent is, how a tool is described, one raw call, the loop, wrong calls, and what stops a run.

import Link from "next/link";
import { useState } from "react";
import { Button, ErrorBox } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import { agentTools, usd, type Block, type Overview, type Run } from "@/lib/insideAgentTools";
import type { WalkStep } from "../Walk";
import { Code, Facts, Mono, Pick } from "../parts";
import { B, Head, Live, Measured, P, Recorded, Stack, calls, example, link, outcome } from "./shared";

const json = (v: unknown) => JSON.stringify(v, null, 2);

function Decisions({ run, upTo = Infinity }: { run: Run; upTo?: number }) {
  return (
    <ol>{run.turns.filter((t) => t.n <= upTo).flatMap((t) => t.calls.map((c) => {
      const [mark, word, tone] = outcome(c);
      return (
        <li key={c.id} className="grid grid-cols-[1.5rem_1fr] gap-x-2 border-t border-border py-3 text-sm">
          <span className="font-semibold tabular-nums text-foreground">{t.n}.</span>
          <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
            <p className="text-foreground"><b>{c.label}</b> <Mono>{c.tool}</Mono></p>
            <p className="text-foreground">Claude’s reason: “{c.why}”</p>
            <p className="text-foreground"><span className={`font-semibold ${tone}`}>{mark} {word}.</span> {c.said}</p>
          </div>
        </li>);
    }))}</ol>
  );
}

export function Short({ o, steps }: { o: Overview; steps: WalkStep[] }) {
  const run = example(o);
  return (
    <Stack>
      <div>
        <Head right={<Recorded o={o} />}>One real run. The goal was “{run.goal}”.</Head>
        <Decisions run={run} />
        <p className="border-t border-border pt-3 text-sm text-foreground">{run.turns.length} decisions, <B>{usd(run.usd, 3)}</B> and <B>{fmtNum(run.seconds, 0)} seconds</B>. Then the run stopped and waited for a person. No tool can send a crew.</p>
      </div>
      <div>
        <Head>The rest of this path</Head>
        <ol className="grid gap-x-6 text-sm @mid:grid-cols-2">{steps.slice(1).map((s, i) => (
          <li key={s.id}><Link href={`/inside?layer=tools&step=${s.id}`} scroll={false} className={`block py-1 ${link}`}>{i + 2}. {s.title}</Link></li>))}</ol>
      </div>
    </Stack>
  );
}

export function ToolStep({ o }: { o: Overview }) {
  const [name, setName] = useState("list_critical_sites");
  const t = o.tools.find((x) => x.name === name)!;
  const all = o.sizes.instructions + o.sizes.tools + o.sizes.goal;
  return (
    <Stack>
      <div>
        <Head right={<Live />}>Exactly what Claude gets for one tool</Head>
        <div className="mb-3"><Pick label="Tool" value={name} onChange={setName} options={o.tools.map((x) => ({ id: x.name, label: `${x.label} (${x.name})` }))} /></div>
        <Code>{json(t.definition)}</Code>
      </div>
      <dl className="space-y-2 text-sm text-foreground">
        <div><dt className="inline font-semibold text-foreground">description </dt><dd className="inline">is how Claude knows when to use the tool. Changing these words changes what the agent does.</dd></div>
        <div><dt className="inline font-semibold text-foreground">input_schema </dt><dd className="inline">says which fields exist, their types and the allowed values. It is made from the same Python class that later checks the call, so the two cannot differ.</dd></div>
        <div><dt className="inline font-semibold text-foreground">why </dt><dd className="inline">is not used by any tool. The app adds it so that Claude writes a reason a person can read.</dd></div>
      </dl>
      <P>Claude never sees the code behind a tool. It gets all {o.tools.length} descriptions again on every decision. They are <B>{Math.round((o.sizes.tools / all) * 100)}%</B> of the first message by length ({fmtNum(o.sizes.tools)} of {fmtNum(all)} characters).</P>
    </Stack>
  );
}

export function CallStep({ o }: { o: Overview }) {
  const run = example(o);
  const [n, setN] = useState("1");
  const m = o.saved.example.messages;
  const i = Number(n);
  // message 0 is the goal, then a request from Claude and an answer from the app for every decision
  const asks = m[i * 2 - 1], answer = m[i * 2];
  const result = (answer.content as Block[]).find((b) => b.type === "tool_result")!;
  return (
    <Stack>
      <Pick label="Decision" value={n} onChange={setN} options={run.turns.map((t) => ({ id: String(t.n), label: `${t.n}. ${t.calls[0].label}` }))} />
      <div className="grid gap-6 @wide:grid-cols-2">
        <div className="min-w-0"><Head>Claude writes this</Head><Code>{json(asks)}</Code><p className="mt-2 text-sm text-foreground">Then it stops. The reply is marked <Mono>stop_reason: tool_use</Mono>, and nothing has happened yet.</p></div>
        <div className="min-w-0"><Head>The app sends this back</Head><Code>{json({ ...answer, content: [{ ...result, content: "(see below)" }] })}</Code><p className="mt-2 text-sm text-foreground">The same id joins the answer to the request. It goes in with the role “user”, because Claude knows only two speakers.</p></div>
      </div>
      <div><Head right={<Measured o={o} />}>The answer of the tool</Head><Code>{json(JSON.parse(result.content!))}</Code></div>
      <P>The requests are the ones Claude made in the recorded run. The answers come from running the real tools again: <B>{o.saved.replay.same} of {o.saved.replay.calls}</B> were identical to the recorded ones. Claude’s private thinking was not recorded, so it is missing here.</P>
    </Stack>
  );
}

export function Loop({ o }: { o: Overview }) {
  const runs = o.recorded.runs.filter((r) => r.turns.length);
  const [id, setId] = useState("water-one-zone");
  const [n, setN] = useState(1);
  const run = runs.find((r) => r.id === id)!;
  const done = n === run.turns.length;
  const s = o.recorded.summary;
  return (
    <Stack>
      <div>
        <Head right={<Recorded o={o} />}>Follow a run, one decision at a time</Head>
        <div className="mb-3"><Pick label="Goal" value={id} onChange={(v) => { setId(v); setN(1); }} options={runs.map((r) => ({ id: r.id, label: r.goal }))} /></div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" disabled={n === 1} onClick={() => setN(n - 1)}>Back</Button>
          <Button disabled={done} onClick={() => setN(n + 1)}>Next decision</Button>
          <span className="text-sm tabular-nums text-foreground">Decision {n} of {run.turns.length}. Claude has read {fmtNum(run.turns[n - 1].tokens.sent)} tokens to make it.</span>
        </div>
        <div className="mt-3" aria-live="polite"><Decisions run={run} upTo={n} /></div>
        {done && <p className="border-t border-border pt-3 text-sm text-foreground">{run.ended === "plan" ? "The loop ends here, because the plan was accepted. A person decides next." : "The loop ends here, because Claude showed that the goal cannot be met."}</p>}
      </div>
      <div>
        <Head>The loop in the code</Head>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-foreground">
          <li>Check the limits. Stop if one is reached.</li>
          <li>Send Claude the instructions, the tools and the whole conversation.</li>
          <li>Run the tools it asks for, and add the results to the conversation.</li>
          <li>Go back to 1, unless Claude handed over a plan or said that none is possible.</li>
        </ol>
      </div>
      <P>The order of the tools is written nowhere. In {s.paid_runs} recorded runs Claude took <B>{s.different_paths} different paths</B>. A goal about wind made it read the forecast first. A goal about customers did not.</P>
    </Stack>
  );
}

const TRY: Record<string, string> = {
  find_segments: '{\n  "zones": ["Dallas"],\n  "limit": 5\n}',
  set_requirements: '{\n  "crews": "twelve",\n  "hospitals": true\n}',
  build_plan: '{\n  "teams": [{ "purpose": "All lines", "crews": -3 }]\n}',
};

function TryCall() {
  const [tool, setTool] = useState("find_segments");
  const [text, setText] = useState(TRY.find_segments);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ accepted: boolean; answer: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const check = async () => {
    setBusy(true); setErr(null);
    try { setSaid(await agentTools.check(tool, text)); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return (
    <div>
      <Head right={<Live />}>Write a call yourself</Head>
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim() && !busy) void check(); }} className="space-y-3">
        <Pick label="Tool" value={tool} onChange={(v) => { setTool(v); setText(TRY[v]); setSaid(null); }} options={Object.keys(TRY).map((x) => ({ id: x, label: x }))} />
        <textarea value={text} onChange={(e) => { setText(e.target.value); setSaid(null); }} maxLength={1500} rows={5} spellCheck={false} aria-label="Input of the call" className="block w-full rounded-lg border border-border px-3 py-2 font-mono text-sm text-foreground" />
        <Button type="submit" loading={busy} disabled={!text.trim()}>Check the call</Button>
      </form>
      <div aria-live="polite" className="mt-3">
        {err ? <ErrorBox error={err} /> : said && <p className="text-sm text-foreground [overflow-wrap:anywhere]"><b className={said.accepted ? "text-success" : "text-destructive"}>{said.accepted ? "✓ Accepted." : "✗ Refused."}</b> {said.accepted ? "With the missing fields filled in: " : "Claude would read: "}{said.answer}</p>}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Only the form of the call is checked. The tool does not run, and nothing you type is saved.</p>
    </div>
  );
}

function Recovery({ run, from, to, children }: { run: Run; from: number; to: number; children: React.ReactNode }) {
  return <div><Decisions run={{ ...run, turns: run.turns.filter((t) => t.n >= from && t.n <= to) }} /><P>{children}</P></div>;
}

export function Wrong({ o }: { o: Overview }) {
  const [id, setId] = useState(o.saved.refusals[0].id);
  const r = o.saved.refusals.find((x) => x.id === id)!;
  const failedPlan = o.recorded.runs.find((x) => x.id === "water-one-zone")!, badText = o.recorded.runs.find((x) => x.id === "too-few")!;
  const refused = o.recorded.runs.flatMap(calls).filter((c) => !c.ok).length;
  return (
    <Stack>
      <div><Head right={<Recorded o={o} />}>A plan that failed, and how Claude repaired it</Head>
        <Recovery run={failedPlan} from={2} to={4}>The tool worked, but the plan broke a limit. The answer named the missing line. Claude looked it up, saw four zones, and gave each one a crew.</Recovery></div>
      <div><Head right={<Recorded o={o} />}>A call that was refused</Head>
        <Recovery run={badText} from={3} to={4}>Claude had written “about 5%” for each crew, which it worked out itself. That is close to right, but no tool returned it, so the check refused it. The check is strict on purpose, and here it cost one more decision.</Recovery></div>
      <div>
        <Head right={<Measured o={o} />}>Eight other wrong calls, tried on the real tools</Head>
        <Pick label="Mistake" value={id} onChange={setId} options={o.saved.refusals.map((x) => ({ id: x.id, label: x.label }))} />
        <div className="mt-3 grid gap-4 @wide:grid-cols-2">
          <div className="min-w-0"><Code>{`${r.tool}\n${json(r.input)}`}</Code></div>
          <p className="text-sm leading-relaxed text-foreground"><b className="text-destructive">✗ Refused.</b> {r.answer}</p>
        </div>
        <p className="mt-3 max-w-[70ch] text-sm text-foreground">These calls were written by hand. In the {o.recorded.summary.paid_runs} recorded runs with tools, Claude’s calls were refused {refused === 1 ? "once" : `${refused} times`} in {o.saved.replay.calls}.</p>
      </div>
      <TryCall />
    </Stack>
  );
}

export function Limits({ o }: { o: Overview }) {
  const l = o.limits, s = o.saved.stuck;
  return (
    <Stack>
      <div>
        <Head right={<Live />}>The limits of one run</Head>
        <Facts items={[["Decisions", l.turns], ["Tool calls", l.tool_calls], ["Time", `${l.seconds / 60} minutes`], ["Cost", usd(l.usd, 2)], ["Cost of all runs in a day", usd(l.daily_usd, 2)], ["Runs at the same time", 1]]} />
        <p className="mt-3 max-w-[70ch] text-sm text-foreground">Code checks them before every decision. Claude is told about the {l.turns} decisions, but it cannot change any limit. The {usd(l.daily_usd, 2)} a day is only for this agent. It is part of the $5 a day that all calls to Claude share, and both limits apply.</p>
      </div>
      <div>
        <Head right={<Measured o={o} />}>A test: a model that never finishes</Head>
        <P>Claude was replaced by a stand-in that asks for the forecast every time. The app’s own loop did this:</P>
        <ol className="mt-3 text-sm text-foreground">
          <li className="grid gap-x-3 border-t border-border py-2 [overflow-wrap:anywhere] @md:grid-cols-[8.5rem_minmax(0,1fr)]"><b className="tabular-nums">After {s.warned_after} decisions</b><span>The app adds a note to the tool results: “{s.warning}”</span></li>
          <li className="grid gap-x-3 border-t border-border py-2 [overflow-wrap:anywhere] @md:grid-cols-[8.5rem_minmax(0,1fr)]"><b className="tabular-nums">After {s.turns} decisions</b><span>The run ends: “{s.ended}”</span></li>
        </ol>
      </div>
      <P>If a plan had already passed every check, that plan goes to the person instead, marked as stopped early. A limit ends the work, but it does not throw away a good result.</P>
      <P>The cost limit is checked before a decision, not during one. So a run can pass {usd(l.usd, 2)} by the price of its last decision. The highest recorded cost is {usd(o.recorded.summary.usd_highest, 3)}.</P>
    </Stack>
  );
}
