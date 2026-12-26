"use client";

// Steps 7 to 13: graph or agent, saved state, waiting for a person, memory, the cost of a long conversation, MCP, and the gaps.

import Link from "next/link";
import { useState } from "react";
import { Button, ErrorBox } from "@/components/ui";
import { api, fmtNum } from "@/lib/api";
import { fmtBytes } from "@/lib/inside";
import { KEPT, PLANNER_STEPS, modelName, usd, type Overview } from "@/lib/insideAgentTools";
import type { McpView } from "@/lib/types";
import { Code, Facts, Mono, Pick } from "../parts";
import { B, Head, Live, Measured, P, Recorded, Stack, Table, calls, example, link } from "./shared";

const json = (v: unknown) => JSON.stringify(v, null, 2);

export function GraphOrAgent({ o }: { o: Overview }) {
  const s = o.recorded.summary;
  const paths = new Map<string, string[]>();
  o.recorded.runs.filter((r) => r.turns.length).forEach((r) => { const p = calls(r).map((c) => c.label).join(" → "); paths.set(p, [...(paths.get(p) ?? []), r.goal]); });
  const turns = o.recorded.runs.filter((r) => r.turns.length).map((r) => r.turns.length);
  const planned = o.recorded.runs.filter((r) => r.against_list);
  const level = planned.filter((r) => r.against_list!.planner_checks_passed === r.against_list!.checks_passed).map((r) => r.against_list!.customers_difference);
  const more = planned.filter((r) => r.against_list!.planner_checks_passed > r.against_list!.checks_passed).length;
  return (
    <Stack>
      <Table head={["", "Storm briefing: a fixed graph", "Storm Planner: an agent"]} rows={[
        { id: "who", cells: [<b key="b">Who picks the next step</b>, "The code", "Claude, from the last result"] },
        { id: "order", cells: [<b key="b">Order of steps</b>, "The same nine every time", `${s.different_paths} different orders in ${s.paid_runs} runs`] },
        { id: "calls", cells: [<b key="b">Calls to Claude</b>, "Known before: a check and a draft, one more if the draft fails", `Not known before: ${Math.min(...turns)} to ${Math.max(...turns)} decisions here, ${o.limits.turns} at most`] },
        { id: "test", cells: [<b key="b">How it is tested</b>, "Step by step", "By how whole runs end"] },
        { id: "fits", cells: [<b key="b">Fits when</b>, "The steps are known", "The steps depend on the question"] },
      ]} />
      <div>
        <Head right={<Recorded o={o} />}>The orders Claude chose</Head>
        <ul>{[...paths].sort((a, b) => b[1].length - a[1].length).map(([p, goals]) => (
          <li key={p} className="border-t border-slate-200 py-2 text-sm"><p className="text-slate-900">{p}</p><p className="text-slate-700">{goals.length === 1 ? `“${goals[0]}”` : `${goals.length} goals, such as “${goals[0]}”`}</p></li>))}</ul>
      </div>
      <P>Both are built with LangGraph. The planner is a graph too, but one of its arrows leads back: Claude decides, the tools run, Claude decides again. Checks, limits and approval are fixed steps in both.</P>
      <P>An agent is not always worth it. The app also has a simple ranked list without AI. In {more} of {planned.length} plans the agent kept a limit that the list broke. In the other {planned.length - more} both kept every limit, and the agent covered {fmtNum(Math.min(...level))} to {fmtNum(Math.max(...level))} more customers.</P>
    </Stack>
  );
}

export function StateStep({ o }: { o: Overview }) {
  const states = o.saved.example.states.filter((s) => s.after >= 0);
  const max = Math.max(...states.map((s) => s.bytes));
  const fields = Object.entries(o.saved.example.fields).sort((a, b) => b[1] - a[1]).slice(0, 4);
  return (
    <Stack>
      <div>
        <Head right={<Measured o={o} />}>The hospital run: {states.length} saved states up to the approval</Head>
        <ol>{states.map((s) => (
          <li key={s.after} className="grid grid-cols-[1fr_auto] gap-x-4 border-t border-slate-200 py-2 text-sm">
            <span className="text-slate-900">Next: {PLANNER_STEPS[s.next[0]] ?? s.next[0]}</span>
            <span className="tabular-nums text-slate-700">{s.messages} {s.messages === 1 ? "message" : "messages"}, {fmtBytes(s.bytes)}</span>
            <span aria-hidden className="col-span-2 mt-1 h-1.5 rounded-full bg-slate-100"><span className="block h-full rounded-full bg-blue-600" style={{ width: `${(s.bytes / max) * 100}%` }} /></span>
          </li>))}</ol>
      </div>
      <P>Each state is a full copy of what the run knows: the goal, every message, the counters and, at the end, the plan. The largest parts at the end are {fields.map(([k, v], i) => <span key={k}>{i > 0 && (i === fields.length - 1 ? " and " : ", ")}<Mono>{k}</Mono> ({fmtBytes(v)})</span>)}. LangGraph writes them to one SQLite file, under the id of the run.</P>
      <P>One thing is not in the saved state: the plans that the tools have built so far. They are in the server’s memory until the run pauses. The next step shows what that means.</P>
      <P>The <Link href="/inside?layer=agents" className={link}>Agents layer</Link> opens every field of such a state, for the storm briefing.</P>
    </Stack>
  );
}

export function Pause({ o }: { o: Overview }) {
  const r = o.saved.restart;
  const row = (id: string, when: string, what: React.ReactNode, ok: boolean) => ({ id, cells: [when, <span key="w"><b className={ok ? "text-emerald-800" : "text-rose-800"}>{ok ? "✓ Goes on. " : "✗ Lost. "}</b>{what}</span>] });
  return (
    <Stack>
      <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-700">
        <li>The step “Wait for a person” calls <Mono>interrupt()</Mono>. LangGraph saves the state, and the run ends. No program waits.</li>
        <li>The plan appears in the list of approvals.</li>
        <li>A person decides. The app calls <Mono>Command(resume=…)</Mono> with the id of the run.</li>
        <li>LangGraph loads the state and runs the waiting step again, now with an answer. Only the step after it saves the plan.</li>
      </ol>
      <div>
        <Head right={<Measured o={o} />}>A test: end the server’s program at different moments</Head>
        <Table head={["What happened", "Then a new program tries to go on"]} rows={[
          row("kept", "It ended while a plan waited for approval. The files stayed.", `The approval worked, and ${r.kept.first.plans_saved} plan was saved. A second approval was refused.`, r.kept.first.status === "APPROVED"),
          row("lost", "It ended while a plan waited, and the files were deleted too.", "Nobody knows this run any more. The goal has to be planned again.", !r.lost.error),
          row("middle", "It ended while Claude was thinking about its third decision.", `The ${r.middle.messages} messages so far were in the file, but the plans they talk about were only in memory. The run cannot go on.`, !r.middle.error),
        ]} />
      </div>
      <P>This demo runs on a free server that deletes its files at every restart, so the second row is what happens here. A database outside the server would turn it into the first row.</P>
      <P>The third row is a gap in the design. A lost run costs a few cents and seconds, and nothing had been approved. The repair would be to run the saved tool calls again: they gave the same answers {o.saved.replay.same} of {o.saved.replay.calls} times.</P>
    </Stack>
  );
}

export function MemoryStep({ o }: { o: Overview }) {
  const t = o.saved.twice;
  return (
    <Stack>
      <div>
        <Head>Everything that is kept, and who reads it again</Head>
        <Table head={["What", "Where, and until when", "Is it read again?"]} rows={KEPT.map((k) => ({ id: k.what, cells: [<b key="b">{k.what}</b>, <span key="w">{k.where}.<br />Until {k.until[0].toLowerCase() + k.until.slice(1)}.</span>, k.read] }))} />
        <p className="mt-2 text-sm text-slate-700">“Until the server restarts” is true for this free host, which also deletes files. Reset Demo clears the app’s database as well.</p>
      </div>
      <div>
        <Head right={<Measured o={o} />}>A test: the same goal twice</Head>
        <P>The first plan was approved. Then the same goal was given again. {t.same_first_request ? "The first message to Claude was the same, character for character." : "The first message to Claude was different."} Nothing in it said that such a plan already existed.</P>
      </div>
      <P>So this app has short-term memory, which lasts for one run or one conversation. It has records of the past, such as approved plans, but no agent reads them. That is the difference between a record and a memory.</P>
    </Stack>
  );
}

export function CostStep({ o }: { o: Overview }) {
  const run = example(o), p = o.price;
  const [n, setN] = useState(run.turns.length);
  const plain = run.turns.reduce((s, t) => s + t.usd_no_cache, 0), paid = run.turns.reduce((s, t) => s + t.usd, 0);
  const first = run.turns[0].tokens.sent, later = run.turns.slice(1);
  const grows = Math.round(later.reduce((s, t) => s + t.tokens.saved, 0) / later.length);
  const written = Math.round(run.turns.reduce((s, t) => s + t.tokens.written, 0) / run.turns.length);
  let withCache = 0, without = 0, read = 0;
  for (let i = 0; i < n; i++) {
    const sent = first + i * grows, old = i ? sent - grows : 0;
    read += sent;
    without += (sent * p.input + written * p.output) / 1e6;
    withCache += ((sent - old) * p.cache_write + old * p.cache_read + written * p.output) / 1e6;
  }
  const last = run.turns[run.turns.length - 1].tokens;
  return (
    <Stack>
      <div>
        <Head right={<Recorded o={o} />}>The hospital run, decision by decision</Head>
        <Table numbers head={["Decision", "Tokens sent", "Of these, new", "Tokens written", "Cost", "Cost without the cache"]} rows={[
          ...run.turns.map((t) => ({ id: String(t.n), cells: [t.n, fmtNum(t.tokens.sent), fmtNum(t.tokens.sent - t.tokens.reused), fmtNum(t.tokens.written), usd(t.usd), usd(t.usd_no_cache)] })),
          { id: "sum", strong: true, cells: ["Together", fmtNum(run.turns.reduce((s, t) => s + t.tokens.sent, 0)), "", fmtNum(run.turns.reduce((s, t) => s + t.tokens.written, 0)), usd(paid), usd(plain)] }]} />
        <p className="mt-2 max-w-[70ch] text-sm text-slate-700">A token is about three quarters of a word. The tokens were counted by Claude’s API. The last column is calculated, not measured. The check of the goal by a smaller model is not included.</p>
      </div>
      <P>Claude keeps nothing between two decisions, so the app sends everything again. With the prompt cache, the part Claude has read before costs {usd(p.cache_read, 2)} per million tokens instead of {usd(p.input, 2)}. In the last decision: ({fmtNum(last.new)} × {usd(p.input, 2)} + {fmtNum(last.saved)} × {usd(p.cache_write, 2)} + {fmtNum(last.reused)} × {usd(p.cache_read, 2)} + {fmtNum(last.written)} × {usd(p.output, 2)}) ÷ 1,000,000 = {usd(run.turns[run.turns.length - 1].usd)}.</P>
      <div>
        <Head>What if a run needed more decisions?</Head>
        <label className="block text-sm text-slate-700">Decisions: <B>{n}</B>
          <input type="range" min={1} max={40} value={n} onChange={(e) => setN(Number(e.target.value))} className="mt-2 block w-full max-w-md accent-blue-600" />
        </label>
        <div className="mt-3"><Facts items={[["Tokens sent in total", fmtNum(read)], ["In the last decision", fmtNum(first + (n - 1) * grows)], ["Cost with the cache", usd(withCache, 3)], ["Cost without it", usd(without, 3)]]} /></div>
        <p className="mt-3 max-w-[70ch] text-sm text-slate-700">Calculated from this run: {fmtNum(first)} tokens at the start, {fmtNum(grows)} more and {fmtNum(written)} written each time. The app stops at {o.limits.turns}. Twice as many decisions cost more than twice as much without the cache, because each one reads all the earlier ones again.</p>
      </div>
      <P>Length costs more than money. In a very long conversation, details in the middle are easier for a model to miss. This app keeps runs short and tool answers small, for example with at most 15 areas in a summary. It never shortens or summarises a conversation.</P>
    </Stack>
  );
}

export function McpStep({ o }: { o: Overview }) {
  const m = o.saved.mcp;
  const [i, setI] = useState("0");
  const [live, setLive] = useState<McpView | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const x = m.exchanges[Number(i)];
  const ask = async () => {
    setBusy(true); setErr(null);
    try { setLive(await api.mcp()); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const open = o.tools.filter((t) => t.over_mcp), kept = o.tools.filter((t) => !t.over_mcp);
  return (
    <Stack>
      <div>
        <Head right={<Measured o={o} />}>The raw messages, over the app’s own address <Mono>{m.path}</Mono></Head>
        <Pick label="Request" value={i} onChange={setI} options={m.exchanges.map((e, k) => ({ id: String(k), label: `${k + 1}. ${e.label}` }))} />
        <div className="mt-3 grid gap-4 @wide:grid-cols-2">
          <div className="min-w-0"><Head>The other program sends</Head><Code>{json(x.request)}</Code></div>
          <div className="min-w-0"><Head>This server answers</Head><Code>{json(x.answer)}</Code></div>
        </div>
        <p className="mt-3 max-w-[70ch] text-sm text-slate-700">Every request says which version of MCP it speaks ({m.protocol}). The server keeps nothing between two requests.</p>
      </div>
      <div>
        <Head right={<Live />}>Ask the running server</Head>
        <Button variant="secondary" loading={busy} onClick={ask}>List the tools and call one</Button>
        <div aria-live="polite" className="mt-3">{err ? <ErrorBox error={err} onRetry={ask} /> : live && <P>{live.tools.length} tools listed. <Mono>{live.example.tool}</Mono> answered in {fmtNum(live.example.ms)} ms, over MCP {live.protocol}.</P>}</div>
      </div>
      <div className="grid gap-6 @mid:grid-cols-2">
        <div><Head>Offered to other programs</Head><ul className="space-y-1 text-sm text-slate-800">{open.map((t) => <li key={t.name}>{t.label} <Mono>{t.name}</Mono></li>)}</ul></div>
        <div><Head>Kept inside the planner</Head><ul className="space-y-1 text-sm text-slate-800">{kept.map((t) => <li key={t.name}>{t.label} <Mono>{t.name}</Mono></li>)}</ul></div>
      </div>
      <P>The Storm Planner does not use MCP itself. It calls the same functions directly, because they are in the same program. MCP helps when the tool and the AI belong to different programs. It says how to list and call tools. It does not decide which tool to use, and it does not make a tool safe.</P>
    </Stack>
  );
}

const MISSING: [string, React.ReactNode, string][] = [
  ["Several agents that talk to each other", "One agent with ten tools reaches every test goal. Each handover would add a call, a delay and a chance to lose a fact.", "When one agent has too many tools to choose well, or parts of the work can run side by side."],
  ["Long-term memory", "A plan depends on today’s forecast. An old plan in the conversation could be mistaken for a current fact.", "When officers repeat the same preferences. Save only what a person confirmed, with a name, a source and an end date, and show it before it is used."],
  ["Going on after a crash in the middle", "The plans so far are only in memory. A run is short and cheap to start again.", "When runs take many minutes. Run the saved tool calls again to rebuild the plans."],
  ["Storage that survives a restart", "The free server has no lasting disk.", "Before any real use. LangGraph can save to PostgreSQL in the same way."],
  ["Several tools at the same moment", "Claude may ask for several tools at once, and the app would run them one after the other. In the recorded runs it never did.", "When tools are slow. These answer in about a second or less."],
  ["Shortening a long conversation", "Runs end after 14 decisions at most, far below the limit of the model.", "When runs get long. Drop old tool results first, and keep the goal and the decisions."],
  ["A sign-in for each MCP user", "One shared passcode can protect the address, when it is set.", "Before another team uses it. Each user signs in, has a rate limit, and every call is logged."],
];

export function Missing({ o }: { o: Overview }) {
  const s = o.recorded.summary;
  return (
    <Stack>
      <ul>{MISSING.map(([name, why, when]) => (
        <li key={name} className="grid gap-x-6 gap-y-1 border-t border-slate-200 py-3 text-sm @wide:grid-cols-[13rem_1fr_1fr]"><b className="text-slate-900">{name}</b><span className="text-slate-700">{why}</span><span className="text-slate-700"><b className="text-slate-900">Worth building: </b>{when}</span></li>))}</ul>
      <P>What the evidence covers: {s.goals} test goals, one run each with {modelName(o.recorded.model)}. All {s.ended_as_expected} ended the right way. The instructions were improved once on these same goals, so this shows that it works. It is not a success rate.</P>
    </Stack>
  );
}
