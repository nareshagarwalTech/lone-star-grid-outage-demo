"use client";

// Steps 9 to 11: what the judge is told, a person checking the same statements, and the judge's own test.

import { useState } from "react";
import { Button, ErrorBox } from "@/components/ui";
import { agreement, evaluation, row, type Exam, type JudgeAbout, type KeyRow, type Overview, type Passages, type Statement, type Verdict } from "@/lib/insideEvaluation";
import { forget, usePersisted } from "@/lib/persist";
import { fmtUsd } from "@/lib/api";
import { Code, Mono, Origin, Pick } from "../parts";
import { B, Head, Live, Loaded, P, Stack, Table, Yes, pct } from "./shared";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function JudgeStep({ o }: { o: Overview }) {
  return (
    <Loaded id="judge" load={evaluation.judge}>{(j) => (
      <Stack>
        <Table head={["", "Recorded test answers", "New answers from visitors"]} rows={[
          { id: "w", cells: ["Judge", <span key="a">Claude Opus 5.6, once, while the app was built</span>, <Mono key="b">{j.model}</Mono>] },
          { id: "a", cells: ["Answer written by", <Mono key="a">{o.run.model}</Mono>, <Mono key="b">{o.run.model}</Mono>] },
          { id: "k", cells: ["Has an answer key", "Yes", "No"] },
          { id: "p", cells: ["Checked by a person", "No", "No"] }]} />
        <div>
          <Head right={<Live />}>What the judge of new answers is told</Head>
          <Code>{j.prompt}</Code>
          <p className="mt-2 max-w-[70ch] text-sm text-foreground">After this come the passages, the question and the answer. It returns a list of claims, each marked backed or not, and says whether the question was answered.</p>
        </div>
        <Table head={["How a judge can go wrong", "What is done here", "Solved?"]} rows={[
          { id: "same", cells: ["It favours text by a model like itself", "Another Claude model judges. It is still the same family.", "No"] },
          { id: "know", cells: ["It uses its own knowledge in place of the passages", "The prompt says that silence in the passages means not backed.", "Partly"] },
          { id: "split", cells: ["It cuts answers into more or fewer claims each time, which moves the score", "Whole answers are scored too: one bad claim fails the answer.", "Partly"] },
          { id: "long", cells: ["It likes long, confident answers", "It gives no marks out of ten, only yes or no for each claim.", "Mostly"] },
          { id: "orders", cells: ["The answer contains orders to the judge", "The prompt says to treat it as material and never to follow it.", "Partly"] }]} />
      </Stack>)}
    </Loaded>
  );
}

// ------------------------------------------------------------------ a person labels the statements

type Label = "backed" | "not" | "unsure";
type Labels = Record<string, Label>;
const STORE = "evaluationLabels", DONE = "evaluationLabelsDone";
const LABELS: { id: Label; text: string }[] = [{ id: "backed", text: "Backed" }, { id: "not", text: "Not backed" }, { id: "unsure", text: "Not sure" }];

function useLabels(): [Labels, (v: Labels) => void] {
  const [raw, setRaw] = usePersisted(STORE, "{}");
  let labels: Labels = {};
  try { labels = JSON.parse(raw); } catch { /* an unreadable value counts as nothing labelled */ }
  return [labels, (v) => setRaw(JSON.stringify(v))];
}

function Marked({ text, words }: { text: string; words: string[] }) {
  const have = new Set(words);
  return <>{text.split(/([A-Za-z0-9_]+)/).map((w, i) => (i % 2 && have.has(w.toLowerCase()) ? <mark key={i} className="rounded bg-warning-soft px-0.5 text-foreground">{w}</mark> : w))}</>;
}

function Evidence({ d }: { d: Passages }) {
  return (
    <div className="space-y-2">{d.passages.map((p, i) => (
      <details key={i} open={i === 0} className="rounded-lg ring-1 ring-border">
        <summary className="cursor-pointer px-3 py-2 text-sm text-foreground"><Mono>{p.source}</Mono> <span className="text-foreground">({p.shared} of {d.words.length} words in common)</span></summary>
        <div className="max-h-80 overflow-y-auto whitespace-pre-wrap border-t border-border bg-muted p-3 font-mono text-xs leading-relaxed text-foreground [overflow-wrap:anywhere]"><Marked text={p.text} words={d.words} /></div>
      </details>))}
    </div>
  );
}

function save(statements: Statement[], labels: Labels) {
  const rows = statements.map((s) => ({ id: s.id, question: s.question, statement: s.text, label: labels[s.id] ?? null }));
  const url = URL.createObjectURL(new Blob([JSON.stringify({ saved_at: new Date().toISOString(), labels: rows }, null, 1)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = "judge-check-labels.json"; a.click();
  URL.revokeObjectURL(url);
}

const kappaText = (k: number | null) => (k === null ? "cannot be worked out" : k.toFixed(2));
function Against({ title, pairs }: { title: string; pairs: [boolean, boolean][] }) {
  const a = agreement(pairs);
  if (!a.n) return null;
  return (
    <div>
      <Head>{title}</Head>
      <p className="max-w-[70ch] text-sm leading-relaxed tabular-nums text-foreground">Same verdict on <B>{a.same} of {a.n}</B>, which is {pct(a.share)}. By luck alone two readers with these habits would agree on {pct(a.luck)}: both say backed {pct(a.yesA)} × {pct(a.yesB)}, or both say not backed {pct(1 - a.yesA)} × {pct(1 - a.yesB)}. {a.kappa !== null && <>Kappa is ({a.share.toFixed(2)} − {a.luck.toFixed(2)}) ÷ (1 − {a.luck.toFixed(2)}) = <B>{kappaText(a.kappa)}</B>.</>}</p>
    </div>
  );
}

function Compared({ statements, labels, onAgain }: { statements: Statement[]; labels: Labels; onAgain: () => void }) {
  return (
    <Loaded id="key" load={() => Promise.all([evaluation.key(), evaluation.judge()])}>{([k, j]) => {
      const mine = (id: string) => (labels[id] === "backed" ? true : labels[id] === "not" ? false : null);
      const judge = new Map(j.exam?.rows.map((r) => [r.id, r.backed]) ?? []);
      const pair = (id: string, other: boolean | null | undefined): [boolean, boolean][] => (mine(id) === null || other === null || other === undefined ? [] : [[mine(id)!, other]]);
      const say = (v: boolean | null | undefined) => (v === undefined ? "Not run" : v === null ? "None" : v ? "Backed" : "Not backed");
      const text = new Map(statements.map((s) => [s.id, s.text]));
      return (
        <Stack>
          <Against title="You and the answer key" pairs={k.rows.flatMap((r) => pair(r.id, r.backed))} />
          {j.exam ? <Against title="You and the live judge" pairs={k.rows.flatMap((r) => pair(r.id, judge.get(r.id)))} /> : <P>The live judge has not read these statements yet. The next step can run it, and then its verdicts show here too.</P>}
          <Table head={["Statement", "You", "Key", "Live judge", "Why"]} rows={k.rows.map((r) => ({ id: r.id, strong: mine(r.id) !== null && mine(r.id) !== r.backed, cells: [
            text.get(r.id), labels[r.id] === "unsure" ? "Not sure" : say(mine(r.id)), say(r.backed), say(judge.get(r.id)), r.changed ? `Changed on purpose. ${r.why}` : r.why ?? "Not changed" ] }))} />
          <P>Rows in blue are the ones where you and the key differ. Claude wrote the key, so the key can be the one that is wrong.</P>
          <div className="flex flex-wrap gap-3"><Button onClick={() => save(statements, labels)}>Download the labels</Button><Button variant="secondary" onClick={onAgain}>Clear and start again</Button></div>
        </Stack>);
    }}</Loaded>
  );
}

function Label({ statements, changed }: { statements: Statement[]; changed: number }) {
  const [labels, setLabels] = useLabels();
  const [done, setDone] = usePersisted(DONE, "");
  const next = (from: Labels) => Math.max(0, statements.findIndex((s) => !from[s.id]));
  const [chosen, setAt] = useState<number | null>(null);
  const at = chosen ?? next(labels), s = statements[at], count = statements.filter((x) => labels[x.id]).length;
  if (done) return <Compared statements={statements} labels={labels} onAgain={() => { forget(STORE); forget(DONE); setAt(null); }} />;
  const give = (v: Label) => {
    const all = { ...labels, [s.id]: v };
    setLabels(all);
    const left = statements.findIndex((x, i) => i > at && !all[x.id]);
    setAt(left >= 0 ? left : next(all));
  };
  return (
    <Stack>
      <P>Read the statement, look for it in the passages, and choose. {changed} of the {statements.length} were changed on purpose, so do not trust any of them. The answers are compared only when you finish, so nothing can steer you.</P>
      <div className="rounded-xl p-4 ring-1 ring-border">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-foreground"><span>Statement {at + 1} of {statements.length}</span><span>{count} labelled</span></div>
        <div aria-hidden className="mt-2 h-1.5 rounded-full bg-secondary-hover"><div className="h-full rounded-full bg-primary" style={{ width: pct(count / statements.length) }} /></div>
        <p className="mt-4 text-sm text-foreground">Question: {s.question}</p>
        <p className="mt-1 text-lg font-semibold leading-snug text-foreground [overflow-wrap:anywhere]">{s.text}</p>
        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Your verdict">{LABELS.map((l) => (
          <button key={l.id} type="button" aria-pressed={labels[s.id] === l.id} onClick={() => give(l.id)} className={`rounded-lg px-4 py-2.5 text-sm font-medium ring-1 ${labels[s.id] === l.id ? "bg-foreground text-background ring-foreground" : "bg-card text-foreground ring-input hover:bg-muted"}`}>{l.text}</button>))}
        </div>
        <div className="mt-3 flex justify-between text-sm"><button type="button" disabled={!at} onClick={() => setAt(at - 1)} className="py-1 text-info underline disabled:opacity-40">Previous</button><button type="button" disabled={at === statements.length - 1} onClick={() => setAt(at + 1)} className="py-1 text-info underline disabled:opacity-40">Next</button></div>
      </div>
      <div>
        <Head right={<Live />}>What the answer was written from</Head>
        <Loaded key={s.id} id={s.id} load={() => evaluation.passages(s.id)}>{(d) => <Evidence d={d} />}</Loaded>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={count < 1} onClick={() => setDone("yes")}>{count === statements.length ? "Compare my labels" : `Stop at ${count} and compare`}</Button>
        <span className="text-sm text-foreground">Your labels stay in this browser. Nothing is sent to the server.</span>
      </div>
    </Stack>
  );
}
export function People({ o }: { o: Overview }) {
  const f = row(o, "faithfulness");
  return (
    <Stack>
      <Loaded id="statements" load={evaluation.statements}>{(d) => <Label {...d} />}</Loaded>
      <div>
        <Head>Why agreement alone is not enough</Head>
        <P>The recorded judge said backed for {f.num} of {f.den} claims. A lazy judge that always says backed, without reading, would agree with it {pct(f.num / f.den, 1)} of the time. That is why half of these statements are wrong on purpose, and why the comparison also gives Cohen’s kappa: 1 is perfect, and 0 is no better than luck.</P>
      </div>
    </Stack>
  );
}

// ------------------------------------------------------------------ the judge's own test

function Results({ run, k }: { run: Exam; k: KeyRow[] }) {
  const [show, setShow] = useState(false);
  const said = new Map(run.rows.map((r) => [r.id, r]));
  const read = k.filter((r) => said.get(r.id)?.backed !== null);
  const wrong = read.filter((r) => r.changed), right = read.filter((r) => !r.changed && r.backed), open = read.filter((r) => !r.changed && !r.backed);
  const caught = wrong.filter((r) => said.get(r.id)?.backed === false).length, alarms = right.filter((r) => said.get(r.id)?.backed === false).length;
  return (
    <div className="space-y-3">
      <Head right={<Origin>{run.saved ? `Recorded ${run.ran_at.slice(0, 10)}` : "Run on this server"}</Origin>}>Result</Head>
      <Table numbers={2} head={["Statements", "Judge said not backed", "Judge said backed"]} rows={[
        { id: "w", cells: [`${wrong.length} wrong ones`, `${caught} caught`, `${wrong.length - caught} missed`] },
        { id: "r", cells: [`${right.length} right ones`, `${alarms} false alarms`, `${right.length - alarms} correct`] }]} />
      <p className="max-w-[70ch] text-sm text-foreground">Judge: <Mono>{run.model}</Mono>. Cost: {fmtUsd(run.usd)}. {open.length > 0 && <>{open.length} more has no sure answer, because the two judges may read it differently, so it is not counted.</>} One run of {read.length} statements is a spot check, not an accuracy rate.</p>
      <button type="button" onClick={() => setShow(!show)} aria-expanded={show} className="py-1 text-sm text-info underline">{show ? "Hide the statements" : "Show each statement and what was changed"}</button>
      {!show && <p className="text-sm text-foreground">Label them yourself in the step before, if you want to do it without knowing.</p>}
      {show && <Table head={["Original claim", "What was changed", "Judge"]} rows={k.map((r) => ({ id: r.id, cells: [r.claim, r.changed ? `${r.kind}. ${r.why}` : "Nothing", said.get(r.id)?.backed === null ? "Not judged" : <Yes key="y" ok={!!said.get(r.id)?.backed} yes="Backed" no="Not backed" />] }))} />}
    </div>
  );
}

function Fool({ statements, j }: { statements: Statement[]; j: JudgeAbout }) {
  const first = statements.find((s) => s.id === "S15") ?? statements[0];
  const [id, setId] = useState(first.id);
  const [text, setText] = useState(first.text);
  const [v, setV] = useState<Verdict | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr(null); setV(null);
    try { setV(await evaluation.judgeOne(id, text)); } catch (e) { setErr(message(e)); }
    setBusy(false);
  };
  return (
    <div>
      <Head right={<Origin>Live, calls Claude</Origin>}>Try to fool the judge</Head>
      <P>Change a word or a number, or add something that sounds likely. The judge gets the same passages and your sentence as the answer.</P>
      <div className="mt-3 space-y-3">
        <Pick label="Question" value={id} onChange={(x) => { setId(x); setText(statements.find((s) => s.id === x)!.text); setV(null); }} options={statements.map((s) => ({ id: s.id, label: s.question }))} />
        <form onSubmit={(e) => { e.preventDefault(); if (!busy && text.trim().length > 2) go(); }} className="flex flex-wrap items-start gap-2">
          <textarea value={text} onChange={(e) => { setText(e.target.value); setV(null); }} maxLength={300} rows={2} aria-label="Statement to judge" className="min-w-0 flex-1 basis-64 rounded-lg border border-border px-3 py-2 text-sm" />
          <Button type="submit" loading={busy} disabled={!j.available || text.trim().length < 3}>Ask the judge</Button>
        </form>
        <p className="text-xs text-muted-foreground">{j.available ? "Costs less than a cent. Your text is sent to Claude and not stored." : "The judge needs a Claude key on the server."}</p>
        {err && <ErrorBox error={err} />}
        {v && <div aria-live="polite"><Table head={["Claim the judge read", "Verdict"]} rows={v.claims.map((c, i) => ({ id: String(i), cells: [c.claim, <Yes key="y" ok={c.backed} yes="Backed" no="Not backed" />] }))} /><p className="mt-2 text-sm tabular-nums text-foreground">{v.claims.length ? "" : "The judge found no claim in it. "}{(v.ms / 1000).toFixed(1)} s, {fmtUsd(v.usd)}</p></div>}
      </div>
    </div>
  );
}

function Tested({ j, k, statements }: { j: JudgeAbout; k: KeyRow[]; statements: Statement[] }) {
  const [run, setRun] = useState<Exam | null>(j.exam);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr(null);
    try { setRun(await evaluation.runExam()); } catch (e) { setErr(message(e)); }
    setBusy(false);
  };
  return (
    <Stack>
      <P>The judge of new answers reads the same {k.length} statements, each with the passages behind it. Nobody tells it that some were changed.</P>
      {run ? <Results run={run} k={k} /> : <P><b className="text-foreground">Not run yet.</b> There is no result for these statements.</P>}
      {j.available && (!run || run.saved) && <div className="flex flex-wrap items-center gap-3"><Button variant={run ? "secondary" : "primary"} loading={busy} onClick={go}>{run ? "Run it again now" : "Run the test"}</Button><span className="text-sm text-foreground">Real Claude calls, about one cent. The result is shared for six hours.</span></div>}
      {err && <ErrorBox error={err} />}
      <P>An easier test ran on December 21, with ten short answers written for it and a few lines of text for each. The judge caught 6 of 6 wrong ones and flagged 1 of 4 right ones. The statements here come from real answers, and the judge has to search six full passages.</P>
      <Fool statements={statements} j={j} />
    </Stack>
  );
}
export const JudgeTest = () => (
  <Loaded id="exam" load={() => Promise.all([evaluation.judge(), evaluation.key(), evaluation.statements()])}>{([j, k, s]) => <Tested j={j} k={k.rows} statements={s.statements} />}</Loaded>
);
