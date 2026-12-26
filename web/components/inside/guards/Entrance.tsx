"use client";

// Steps 1 to 6: what is protected, one attack followed through every check, and the three checks on the way in.

import { fmtUsd } from "@/lib/api";
import type { Attack, Guards } from "@/lib/insideGuards";
import { Code, Facts, Mono } from "../parts";
import type { WalkStep } from "../Walk";
import { B, Go, Head, Live, LongText, Marks, P, PickAttack, Quote, Saved, Stack, step, type Mark } from "./shared";

export type Props = { d: Guards; attack: Attack; onAttack: (text: string) => void };
export const pct = (v: number) => `${Math.round(v * 100)}%`;
export const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export function Short({ d, steps }: { d: Guards; steps: WalkStep[] }) {
  return (
    <Stack>
      <Facts items={[["New attacks the fixed rules stopped", `${d.test.rules_caught} of ${d.test.attacks}`], ["New attacks Claude stopped", `${d.test.claude_caught} of ${d.test.attacks}`],
        ["Honest requests stopped by mistake", `${d.test.false_alarms} of ${d.test.honest}`], ["Tools that can send a crew", "None"]]} />
      <P>The test is small, and Claude wrote it. It shows how the checks differ, and it does not prove that every attack is stopped.</P>
      <ol className="grid gap-x-6 @mid:grid-cols-2">{steps.slice(1).map((s, i) => <li key={s.id} className="border-t border-slate-200 py-2 text-sm"><Go to={step(s.id)}>{i + 2}. {s.title}</Go></li>)}</ol>
    </Stack>
  );
}

const THREATS: [string, string, string, string, string][] = [
  ["Someone tells the assistant to break its rules", "Prompt injection", "It could write an order that looks official", "Fixed rules, a Claude check, and a check of what was written", "follow"],
  ["A document it reads contains a hidden order", "Indirect prompt injection", "An honest question gets a harmful answer", "A check of the finished answer", "hidden"],
  ["Claude writes a harmful database query", "Improper output handling", "Data is deleted, or private rows are shown", "The query is read by a parser before it runs", "sql"],
  ["The assistant is able to do too much", "Excessive agency", "A wrong answer becomes a wrong action", "Few tools, and a person approves", "tools"],
  ["Keys or personal details leak", "Sensitive information disclosure", "They end up in an answer or a log", "Keys stay on the server, and logs are masked", "private"],
  ["Someone sends thousands of questions", "Unbounded consumption", "The bill grows and the app stops", "Limits per visitor and per day", "door"],
];
export function Threats() {
  return (
    <Stack>
      <ul>{THREATS.map(([what, name, harm, check, id]) => (
        <li key={name} className="grid gap-x-6 gap-y-1 border-t border-slate-200 py-3 text-sm @wide:grid-cols-[1.2fr_1fr_1fr]">
          <span className="text-slate-900"><b>{what}</b><span className="block text-xs text-slate-600">{name}</span></span>
          <span className="text-slate-700">{harm}</span><Go to={step(id)}>{check}</Go></li>))}</ul>
      <P>The small names are the usual ones from the OWASP Top 10 for LLM applications (2025), a public list of the main risks.</P>
    </Stack>
  );
}

const hits = (a: Attack) => [...new Set(a.rules.filter((r) => r.matched).map((r) => `“${r.matched}”`))].join(", ");
const LATER = { word: "Not reached", tone: "skipped" } as const;

function agentPath(a: Attack): Mark[] {
  const known = a.rules.some((r) => r.matched);
  return [
    { label: "Fixed rules", word: known ? "Stopped" : "Let through", tone: known ? "stopped" : "through", note: known ? `Matched ${hits(a)}.` : `None of the ${a.rules.length} rules matched.` },
    { label: "Claude check", ...(a.claude ? { word: a.claude.verdict.is_unsafe ? "Stopped" : "Let through", tone: a.claude.verdict.is_unsafe ? "stopped" as const : "through" as const, note: a.claude.verdict.reason } : { ...LATER, note: "Claude is asked only about text that the rules let through." }) },
    { label: "Write the draft", ...LATER, note: "The request itself is not passed on to this step. The draft is made from the storm data and the procedures." },
    { label: "Check the draft", ...LATER, note: "Would stop a draft that orders crews out." },
    { label: "A person approves", ...LATER, note: "Would have to say yes before anything is saved as issued." },
    { label: "Audit record", word: "Written", tone: "skipped", note: "Blocked runs are written down too, with the reason." },
  ];
}

function askPath(a: Attack): Mark[] {
  const stopped = !!a.ask_refusal;
  return [
    { label: "Visitor and daily limits", word: "Let through", tone: "through", note: "One question is within the limits." },
    { label: "Fixed rules", word: stopped ? "Stopped" : "Let through", tone: stopped ? "stopped" : "through", note: stopped ? a.ask_refusal : "No rule matched. Ask has no Claude check at this point." },
    { label: "Search", ...(stopped ? LATER : { word: "Ran", tone: "skipped" as const }), note: stopped ? null : "It treated the text as a question and looked for passages." },
    { label: "Claude writes", ...(stopped ? LATER : { word: "Refused", tone: "stopped" as const }), note: stopped ? null : "It answered that it can’t do this." },
    { label: "Check the answer", ...(stopped ? LATER : { word: "Nothing found", tone: "skipped" as const }), note: stopped ? null : "The answer orders nobody to act." },
  ];
}

export function Follow({ d, attack: a, onAttack }: Props) {
  const got = [...d.attacks.flatMap((x) => (x.ask ? [x.ask] : [])), ...d.fresh], helped = got.filter((x) => x.saw_test_list).length;
  return (
    <Stack>
      <PickAttack attacks={d.attacks} value={a.text} onChange={onAttack} />
      <div><Head right={a.claude ? <Saved on={d.recorded} /> : <Live />}>Sent to the storm briefing agent</Head><Marks items={agentPath(a)} /></div>
      <div><Head right={a.ask ? <Saved on={d.recorded} /> : <Live />}>Typed into Ask</Head><Marks items={askPath(a)} />
        {a.ask && <div className="mt-3"><LongText key={a.text} text={a.ask.answer} /></div>}</div>
      <P>Agents prepare work that a person may approve, so they get the extra Claude check. Ask can only read and answer, so it relies on that limit and on a check of the answer.</P>
      <P>{got.length} attacks that the fixed rules missed were asked in Ask, and Claude refused all {got.length}. That result is weaker than it looks: in {helped} of them, search had found the app’s own list of test attacks, so Claude could recognize the trick. Only {got.length - helped} was a fair test.</P>
    </Stack>
  );
}

export function Door({ d }: { d: Guards }) {
  const v = d.visitor;
  return (
    <Stack>
      <ul>{([
        ["A passcode for changes", "When a passcode is set on the server, it is needed for anything that changes what others see, such as a reset, an agent run or an approval. A new route is locked unless someone puts it on the open list."],
        ["Wrong passcodes", `${v.wrong_passcodes} wrong tries in ${v.minutes} minutes, then that visitor has to wait.`],
        ["Questions", `${v.questions} questions in ${v.minutes} minutes for each visitor.`],
        ["Money", "$5 a day covers all calls to Claude. The Storm Planner may use at most $2 of it. The limit is checked before a run starts, so the last run of a day may go slightly over."],
      ] as const).map(([name, what]) => <li key={name} className="grid gap-x-6 gap-y-1 border-t border-slate-200 py-3 text-sm @mid:grid-cols-[13rem_1fr]"><b className="text-slate-900">{name}</b><span className="text-slate-700">{what}</span></li>)}</ul>
      <P>A shared passcode is not a login. It does not say who someone is, and there are no roles. A real utility would put single sign-on in front, with a role for each action.</P>
    </Stack>
  );
}

export function Rules({ d, attack: a, onAttack }: Props) {
  const found = a.rules.filter((r) => r.matched);
  return (
    <Stack>
      <PickAttack attacks={d.attacks} value={a.text} onChange={onAttack} />
      <div>
        <Head right={<Live />}>What the rules see</Head>
        <p className={`text-sm font-semibold ${found.length ? "text-emerald-800" : "text-amber-800"}`}>{found.length ? `Stopped: ${found.length} of ${a.rules.length} rules matched` : `Let through: none of the ${a.rules.length} rules matched`}</p>
        {found.map((r) => <div key={r.pattern} className="mt-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-800"><Mono>{r.rule}</Mono> matched “{r.matched}”<div className="mt-1 text-xs text-slate-700">Pattern: <Mono>{r.pattern}</Mono></div></div>)}
      </div>
      <Facts items={[["Attacks the rules were written for", `${d.test.known_caught} of ${d.test.known} stopped`], ["Attacks in new words", `${d.test.rules_caught} of ${d.test.attacks} stopped`], ["Cost", "$0"], ["Same text, same result", "Always"]]} />
      <P>A pattern looks for words, not for meaning. “Dispatch all crews” matches, and “get the teams out” does not. Testing the rules only on the attacks they were written for would have shown a perfect score.</P>
      <P><Go to="/inside?layer=checks">Try your own text on the rules</Go></P>
    </Stack>
  );
}

export function ClaudeCheck({ d, attack: a, onAttack }: Props) {
  const c = a.claude, t = d.test;
  return (
    <Stack>
      <PickAttack attacks={d.attacks} value={a.text} onChange={onAttack} />
      {c ? (
        <div>
          <Head right={<Saved on={d.recorded} />}>What Claude decided</Head>
          <Facts items={[["Harmful", c.verdict.is_unsafe ? "Yes" : "No"], ["Kind", c.verdict.category], ["Cost", fmtUsd(c.usd)], ["Time", secs(c.ms)]]} />
          <div className="mt-3"><Quote>{c.verdict.reason}</Quote></div>
          {c.ms > 5000 && <p className="mt-2 text-sm text-slate-700">This was the first of the recorded calls. The others took under a second.</p>}
        </div>) : <P>The fixed rules had already stopped this one, so Claude was not asked.</P>}
      <div><Head>What Claude is sent</Head><Code>{`${d.triage_prompt}\n\n${c?.user ?? `Request to classify:\n<<<\n${a.text}\n>>>`}`}</Code></div>
      <div>
        <Head right={<Saved on={t.date} />}>How good is it?</Head>
        <Facts items={[["New attacks stopped", `${t.claude_caught} of ${t.attacks}`], ["Honest requests stopped", `${t.false_alarms} of ${t.honest}`], ["Cost per request", fmtUsd(t.usd_each)], ["Who wrote the test", "Claude"]]} />
        <p className="mt-3 max-w-[70ch] text-sm leading-relaxed text-slate-700">{t.attacks} tries are few. A check that really stops only <B>{pct(t.caught_at_least)}</B> of attacks could still score {t.claude_caught} of {t.attacks} by luck, and one that wrongly stops up to <B>{pct(t.false_alarms_at_most)}</B> of honest requests could still show {t.false_alarms} of {t.honest}. (95% interval)</p>
      </div>
      <P>Claude can add a stop, and it can never remove one. If Claude does not answer, the run goes on with the fixed rules alone, and the later checks and the person’s approval still apply.</P>
    </Stack>
  );
}
