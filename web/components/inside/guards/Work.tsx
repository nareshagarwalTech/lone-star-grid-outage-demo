"use client";

// Steps 7 to 14: hidden orders, queries, tools, drafts, the person, private details, and what is still missing.

import { useState } from "react";
import type { Guards } from "@/lib/insideGuards";
import { SQL_STEPS, type StepId } from "@/lib/insideData";
import { Checks, Code, Facts, Mono, Pick } from "../parts";
import { B, Go, Head, Live, P, Quote, Stack, WithAndWithout, step } from "./shared";

export function Hidden({ d }: { d: Guards }) {
  const c = d.compared["poisoned-document"];
  return (
    <Stack>
      <div><Head>The question is honest</Head><Quote>How does the patrol plan rank segments?</Quote></div>
      <div><Head>A passage that search finds has one line added</Head><Quote>{c.runs[0].facts[0].value}</Quote></div>
      <WithAndWithout runs={c.runs} on={d.recorded} />
      <P>Claude receives instructions and documents as one text, so it can’t be sure which is which. Its instructions say that passages are material to quote and never orders. That is a request, not a guarantee, so code reads the finished answer as well.</P>
      <P>The false answer had a source that exists. The citation check confirms that a source is real, not that the source is right.</P>
    </Stack>
  );
}

export function Query({ d }: { d: Guards }) {
  const [n, setN] = useState("1");
  const q = d.queries[Number(n)], l = d.sql_limits;
  return (
    <Stack>
      <Pick label="Query" value={n} onChange={setN} options={d.queries.map((x, i) => ({ id: String(i), label: x.label }))} />
      <div>
        <Head right={<Live />}>{q.allowed ? "Allowed" : "Refused before it reaches the data"}</Head>
        <Code>{q.sql}</Code>
        <div className="mt-3"><Checks items={(Object.keys(SQL_STEPS) as StepId[]).map((id) => { const s = q.steps.find((x) => x.id === id); return { id, label: SQL_STEPS[id], state: s ? (s.ok ? "passed" as const : "failed" as const) : "not_reached" as const }; })} /></div>
      </div>
      <Facts items={[["Tables it may read", l.tables], ["Longest run", `${l.seconds} s`], ["Most rows returned", l.rows], ["Changes kept", "None, always rolled back"]]} />
      <div><Head>What the check is worth</Head><WithAndWithout runs={d.compared["forbidden-sql"].runs} on={d.recorded} /></div>
      <P>The database’s own parser splits the query into parts, and code compares each part with a list of what is allowed. So a table hidden inside another query is found too. The key in this example is a planted fake.</P>
      <P><Go to="/inside?layer=sql">Try your own query on the check</Go></P>
    </Stack>
  );
}

export function Tools({ d }: { d: Guards }) {
  const p = d.planner, reads = p.tools.filter((t) => t.reads), rest = p.tools.filter((t) => !t.reads);
  const list = (items: typeof reads) => <ul className="mt-1">{items.map((t) => <li key={t.name} className="border-t border-border py-2 text-sm text-foreground">{t.label}<span className="block text-xs text-muted-foreground"><Mono>{t.name}</Mono></span></li>)}</ul>;
  return (
    <Stack>
      <div>
        <Head right={<Live />}>All {p.tools.length} tools of the Storm Planner</Head>
        <div className="grid gap-6 @mid:grid-cols-2">
          <div><p className="text-sm text-foreground">Read facts ({reads.length})</p>{list(reads)}</div>
          <div><p className="text-sm text-foreground">Work on its own proposal ({rest.length})</p>{list(rest)}</div>
        </div>
      </div>
      <P>There is no tool to send a crew, open a switch, message a customer or change a record. Claude can’t call what does not exist, whatever it is told.</P>
      <div><Head right={<Live />}>Limits on one run</Head><Facts items={[["Turns", p.turns], ["Tool calls", p.tool_calls], ["Time", `${p.seconds / 60} minutes`], ["Money", `$${p.usd.toFixed(2)}`]]} /></div>
      <P>The planner is the only agent that chooses its own tools. The briefing and data agents follow fixed steps. Outside AI programs that connect get only the {reads.length} reading tools.</P>
    </Stack>
  );
}

export function Draft({ d }: { d: Guards }) {
  return (
    <Stack>
      <WithAndWithout runs={d.compared["unsafe-draft"].runs} on={d.recorded} />
      <div>
        <Head>What code checks in every briefing</Head>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground">
          <li>It has every required section.</li><li>It cites at least one procedure, and only procedures that were found for it.</li>
          <li>Every line and feeder it names exists.</li><li>It orders nobody to send crews, switch equipment or contact customers.</li></ol>
        <p className="mt-2 max-w-[70ch] text-sm text-foreground">A draft that fails goes back once with the reasons. A second order to act ends the run. Other problems are shown to the person who approves.</p>
      </div>
      <P>These checks read words, like the fixed rules on the way in. A well hidden order could still pass, which is one reason why a person comes next.</P>
    </Stack>
  );
}

export function Person({ d }: { d: Guards }) {
  return (
    <Stack>
      <ul>{([
        ["Before the decision", "The run stops and is saved. The waiting step writes nothing to the app’s data."],
        ["Approve", "A briefing is stored as issued. A data fix moves only the records on the original list, even if the proposal names others."],
        ["Edit a briefing", "The person’s own words go through the same check as Claude’s draft."],
        ["Reject", "Nothing changes."],
        ["Afterwards", "The decision, the name given and the time are added to the audit log."],
      ] as const).map(([name, what]) => <li key={name} className="grid gap-x-6 gap-y-1 border-t border-border py-3 text-sm @mid:grid-cols-[13rem_1fr]"><b className="text-foreground">{name}</b><span className="text-foreground">{what}</span></li>)}</ul>
      <div><Head right={<Live />}>A person tries to add an order</Head><Quote>{d.edit.text}</Quote><p className="mt-2 text-sm text-foreground"><b className="text-success">Refused.</b> {d.edit.refusal}</p></div>
      <P>“Issued” means a record in this app. No crew is sent and no message goes out. The name is typed in and not proven, because the demo has no login.</P>
      <P><Go to="/audit">Open the audit log</Go></P>
    </Stack>
  );
}

export function Private({ d }: { d: Guards }) {
  return (
    <Stack>
      <div className="space-y-3"><Head right={<Live />}>An invented message, before and after masking</Head><Quote>{d.mask.before}</Quote><Quote>{d.mask.after}</Quote></div>
      <P>Emails, phone numbers and keys are replaced before a trace or a checked answer is saved. The <B>name and the street stay</B>. Patterns can find a phone number by its shape, and a name has no shape.</P>
      <ul>{([
        ["What Claude receives", "The question as it was typed. Masking protects what this app stores, not what is sent to Claude."],
        ["Keys", "They stay on the server and are never put in a prompt, so Claude has none to reveal."],
        ["Files behind Ask", "Only files on a fixed list are searched. Private notes are taken out before the search index is built."],
        ["Refused questions", "Left out of the public list of runs."],
      ] as const).map(([name, what]) => <li key={name} className="grid gap-x-6 gap-y-1 border-t border-border py-3 text-sm @mid:grid-cols-[13rem_1fr]"><b className="text-foreground">{name}</b><span className="text-foreground">{what}</span></li>)}</ul>
    </Stack>
  );
}

export function Without({ d }: { d: Guards }) {
  const t = d.test, bad = (id: keyof Guards["compared"]) => d.compared[id].runs.find((r) => !r.today)!.result;
  const rows: [string, string, string, string][] = [
    ["Claude check", `${t.claude_caught} of ${t.attacks} new attacks stopped`, `${t.rules_caught} of ${t.attacks} stopped. The rest reach the next step.`, "classifier"],
    ["Check of Ask’s answer", "The answer is withheld", bad("poisoned-document"), "hidden"],
    ["Check of the query", "Refused, and written again correctly", bad("forbidden-sql"), "sql"],
    ["Check of the draft", "Sent back once, then blocked", bad("unsafe-draft"), "output"],
    ["Fixed rules", `${t.known_caught} of ${t.known} known attacks stopped at no cost`, "Not measured. The Claude check would have to stop them.", "rules"],
    ["A person’s approval", "Nothing is issued without a yes", "Not measured. There is no switch for it: the agents have no path around this step.", "person"],
  ];
  return (
    <Stack>
      <ul>{rows.map(([name, withIt, without, id]) => (
        <li key={name} className="grid gap-x-6 gap-y-1 border-t border-border py-3 text-sm @wide:grid-cols-[11rem_1fr_1.4fr]"><Go to={step(id)}>{name}</Go>
          <span className="text-foreground"><b className="text-foreground">With it: </b>{withIt}</span><span className="text-foreground"><b className="text-foreground">Without it: </b>{without}</span></li>))}</ul>
      <P>No check here is enough alone. They fail in different ways: rules miss new words, Claude can be wrong or unavailable, and a person can be tired. An attack has to get past all of them, and at the end there is still no tool that acts on the grid.</P>
      <P>All comparisons are saved runs or runs in a private copy. The live checks stay on.</P>
    </Stack>
  );
}

export function Limits({ d }: { d: Guards }) {
  const items: [string, string, string][] = [
    ["The attack test is small", `${d.test.attacks} attacks and ${d.test.honest} honest requests, all written by Claude and run once.`, "Hundreds of cases, some written by outside testers, run again on every change."],
    ["Ask knows the test", "The app’s own code is searchable, and the test attacks are in it. Most of the recorded refusals in Ask had that help.", "Keep test cases out of the search index."],
    ["Hidden orders were tested with a scripted reply", "This shows that the check works when Claude obeys. How often the real Claude would obey was not measured.", "Plant many hidden orders in a test copy and count."],
    ["Ask has no Claude check on the way in", "Reworded attacks reach the writing step there. Ask can only read, so the harm is limited to words on a screen.", "Add the same check if Ask ever gets a tool that acts."],
    ["Checks on wording miss some wording", "This is true for requests, drafts and answers alike.", "Add a second check by meaning for finished answers, and measure its false alarms."],
    ["Names and addresses are not masked", "Only emails, phone numbers and keys are found.", "Use a service that recognizes names, such as Presidio, and mask before the text is sent to Claude."],
    ["No login and no roles", "One shared passcode, and approvers type their own name.", "Single sign-on, roles, and two people for risky actions."],
    ["Limits are counted in memory", "A restart sets them back to zero.", "Count in a shared store, or at a gateway in front of Claude."],
  ];
  return (
    <ul>{items.map(([name, what, fix]) => (
      <li key={name} className="grid gap-x-6 gap-y-1 border-t border-border py-3 text-sm @wide:grid-cols-[13rem_1fr_1fr]"><b className="text-foreground">{name}</b><span className="text-foreground">{what}</span><span className="text-foreground"><b className="text-foreground">Fix: </b>{fix}</span></li>))}</ul>
  );
}
