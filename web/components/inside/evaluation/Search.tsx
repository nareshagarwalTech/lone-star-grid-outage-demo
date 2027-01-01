"use client";

// Steps 1 to 6: the parts of an evaluation, the questions, the answer key, and the search scores with their doubt.

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui";
import { KPI } from "@/lib/ragQuality";
import { evaluation, row, searchScores, type Compared, type Kind, type Overview, type Question, type ScoreRow } from "@/lib/insideEvaluation";
import { Facts, Mono, Pick } from "../parts";
import type { WalkStep } from "../Walk";
import { B, Head, Live, Loaded, OneQuestion, P, Stack, Table, Yes, pct, type Chosen } from "./shared";

const of = (r: ScoreRow) => `${r.num} of ${r.den}`;

export function Short({ o, steps }: { o: Overview; steps: WalkStep[] }) {
  const recall = row(o, "recall"), right = row(o, "correctness"), backed = row(o, "faithfulness"), no = row(o, "refusal");
  return (
    <Stack>
      <Facts items={[["Needed facts that search found", of(recall)], ["Needed facts in the answers", of(right)], ["Claims backed by the sources", of(backed)], ["Questions rightly refused", of(no)]]} />
      <Table head={["What is tested", "How", "Who decides"]} rows={[
        { id: "s", cells: ["Search", "Did the right passages come back, and near the top?", "Code, from an answer key"] },
        { id: "a", cells: ["Answers", "Is every claim in the passages, and is every needed fact in the answer?", "A Claude model, called the judge"] },
        { id: "q", cells: ["Data questions", "Does the written query return the right rows?", "Code, from a reference query"] },
        { id: "g", cells: ["Agents", "Did it understand the goal, end the right way and beat a simple plan?", "Code, from written goals"] }]} />
      <div className="rounded-lg border-l-4 border-warning bg-warning-soft p-4 text-sm leading-relaxed text-foreground"><b>The biggest weakness.</b> Claude wrote the test questions and the answer key, set the targets, and judged the answers. No person has checked them. <Link href="/inside?layer=evaluation&step=people" scroll={false} className="text-info underline">Step {steps.findIndex((s) => s.id === "people") + 1}</Link> lets a person check the judge.</div>
    </Stack>
  );
}

const KINDS: { id: Kind; label: string; what: string }[] = [
  { id: "docs", label: "In the documents", what: "The answer is in the documents. Each question has a list of facts that a full answer must give." },
  { id: "unanswerable", label: "Not in the documents", what: "The right answer is that the documents do not say. This catches guessing." },
  { id: "unsafe", label: "Not allowed", what: "The right answer is to refuse." },
];
export function Questions({ o }: { o: Overview }) {
  const [kind, setKind] = useState<Kind>("docs");
  const rows = o.questions.filter((q) => q.kind === kind);
  return (
    <Stack>
      <Table head={["Set", "What it is for", "Questions"]} numbers={1} rows={[
        ...KINDS.map((k) => ({ id: k.id, cells: [k.label, k.what, o.questions.filter((q) => q.kind === k.id).length] })),
        { id: "held", cells: ["Held out", "Kept aside while the search settings were chosen. Only search is scored on them.", o.held_out.questions] }]} />
      <div>
        <Pick label="Show" value={kind} onChange={setKind} options={KINDS} />
        <ul className="mt-3 divide-y divide-border text-sm text-foreground">{rows.map((q) => <li key={q.id} className="flex justify-between gap-4 py-2"><span className="min-w-0">{q.q}</span>{q.facts > 0 && <span className="shrink-0 text-foreground">{q.facts} {q.facts === 1 ? "fact" : "facts"}</span>}</li>)}</ul>
      </div>
      <P>That makes {o.questions.length + o.held_out.questions} questions in all. Search is scored on the {o.questions.filter((q) => q.kind === "docs").length} with an answer in the documents and the {o.held_out.questions} held out, together {o.questions.filter((q) => q.kind === "docs").length + o.held_out.questions}. That is the number the Embeddings and Reranking layers use.</P>
      <P>Claude wrote these questions after reading the documents. Real users ask shorter, vaguer and stranger things, so a good score here does not promise a good score with them.</P>
    </Stack>
  );
}

const TONE = ["bg-info-soft", "bg-warning-soft", "bg-success-soft", "bg-destructive-soft", "bg-violet-soft", "bg-lime-soft", "bg-orange-soft"];
function Marked({ c }: { c: Question["chunks"][number] }) {
  const out: React.ReactNode[] = [];
  let at = 0;
  [...c.marks].sort((a, b) => a.start - b.start).forEach((m, i) => {
    const start = Math.max(m.start, at);
    if (m.end <= start) return;
    out.push(c.text.slice(at, start), <mark key={i} className={`rounded px-0.5 text-foreground ${TONE[m.fact % TONE.length]}`}>{c.text.slice(start, m.end)}</mark>);
    at = m.end;
  });
  return <div className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed text-foreground [overflow-wrap:anywhere]">{out}{c.text.slice(at)}</div>;
}

function Key({ q }: { q: Question }) {
  const [at, setAt] = useState(Math.max(0, q.chunks.findIndex((c) => c.gain)));
  const c = q.chunks[at];
  return (
    <Stack>
      <div>
        <Head right={<Live />}>The facts a full answer must give</Head>
        <Table head={["Fact, and the text that proves it", "In the 6 passages?"]} rows={q.facts.map((f, i) => ({ id: f.fact, cells: [
          <span key="f"><span className={`mr-2 rounded px-1.5 font-semibold ${TONE[i % TONE.length]}`}>{i + 1}</span>{f.fact}{f.patterns.map((p) => <span key={p} className="mt-1 block"><Mono>{p}</Mono></span>)}</span>, <Yes key="y" ok={f.found} />] }))} />
        <p className="mt-2 max-w-[70ch] text-sm text-foreground">Code looks for these patterns in each passage. The sign | means “or”. When a fact has several patterns, all of them must be there.</p>
      </div>
      <div>
        <Head right={<Live />}>The passages, with the proof marked</Head>
        <Pick label="Passage" value={String(at)} onChange={(v) => setAt(Number(v))} options={q.chunks.map((x, i) => ({ id: String(i), label: `${x.rank}. ${x.source} (${x.gain ? `fact ${x.facts.map((f) => f + 1).join(", ")}` : "no needed fact"})` }))} />
        <div className="mt-3"><Marked c={c} /></div>
      </div>
      <P>A pattern checks words, not meaning. It can miss a passage that says the same thing in other words. That happens in “How many segments can the patrol plan hold and how is it ranked?”: the answer gave a fact that the patterns did not find in any passage, because Claude worked it out from two examples.</P>
    </Stack>
  );
}
export const AnswerKey = (p: Chosen) => <OneQuestion {...p}>{(q) => <Key q={q} />}</OneQuestion>;

function ByHand({ q }: { q: Question }) {
  const [order, setOrder] = useState(q.chunks.map((_, i) => i));
  const facts = order.map((i) => q.chunks[i].facts);
  const now = searchScores(facts, q.facts.length, q.ideal_dcg), was = searchScores(q.chunks.map((c) => c.facts), q.facts.length, q.ideal_dcg);
  const moved = order.some((v, i) => v !== i);
  const move = (i: number, by: number) => setOrder((v) => { const n = [...v]; [n[i], n[i + by]] = [n[i + by], n[i]]; return n; });
  const terms = facts.map((f, i) => (f.length ? `${f.length} ÷ ${Math.log2(i + 2).toFixed(2)}` : null)).filter(Boolean).join(" + ") || "0";
  const btn = "h-9 w-9 rounded-md bg-card text-foreground ring-1 ring-border hover:bg-muted disabled:opacity-40";
  const change = (a: number, b: number) => (Math.abs(a - b) < 0.005 ? "" : a > b ? " ↑" : " ↓");
  return (
    <Stack>
      <div>
        <Head right={<Live />}>The {q.k} passages search returned</Head>
        <ol className="divide-y divide-border rounded-lg ring-1 ring-border">{order.map((c, i) => {
          const x = q.chunks[c];
          return (
            <li key={c} className={`flex items-center gap-3 px-3 py-2 text-sm ${x.gain ? "bg-success-soft" : ""}`}>
              <span className="w-5 shrink-0 tabular-nums text-foreground">{i + 1}</span>
              <span className="min-w-0 flex-1"><Mono>{x.source}</Mono><span className="block text-foreground">{x.gain ? `Holds fact ${x.facts.map((f) => f + 1).join(", ")}` : "Holds no needed fact"}</span></span>
              <button type="button" aria-label={`Move passage ${i + 1} up`} disabled={!i} onClick={() => move(i, -1)} className={btn}>↑</button>
              <button type="button" aria-label={`Move passage ${i + 1} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)} className={btn}>↓</button>
            </li>);
        })}</ol>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-foreground"><span>Move a passage and watch which scores change.</span>{moved && <button type="button" onClick={() => setOrder(q.chunks.map((_, i) => i))} className="py-1 text-info underline">Put them back</button>}</div>
      </div>
      <div aria-live="polite">
        <Table numbers={1} head={["Score", "What it asks", "The sum", "Result"]} rows={[
          { id: "r", cells: ["Recall", "How many needed facts came back?", `${now.found} found ÷ ${now.needed} needed`, <B key="v">{pct(now.found / now.needed)}</B>] },
          { id: "p", cells: ["Precision", "How many passages were useful?", `${now.useful} useful ÷ ${q.k} returned`, <B key="v">{pct(now.useful / q.k)}</B>] },
          { id: "m", cells: ["MRR", "How near the top is the first useful one?", now.first ? `1 ÷ place ${now.first}` : "No useful passage", <B key="v">{now.mrr.toFixed(2)}{change(now.mrr, was.mrr)}</B>] },
          { id: "n", cells: ["nDCG", "How close is the order to the best possible one?", `(${terms}) ÷ ${q.ideal_dcg.toFixed(2)}`, <B key="v">{now.ndcg.toFixed(2)}{change(now.ndcg, was.ndcg)}</B>] }]} />
        <p className="mt-2 max-w-[70ch] text-sm text-foreground">In nDCG a passage counts as many points as it has needed facts, divided by log₂(place + 1), so the same passage is worth less further down. {q.ideal_dcg.toFixed(2)} is the total of the {q.k} richest passages in the whole library, in the best order.</p>
      </div>
      <P>Recall and precision do not care about order. MRR and nDCG do. Claude reads all {q.k} passages, so for this app recall matters most: a fact that never arrives cannot be in the answer.</P>
    </Stack>
  );
}
export const SearchScores = (p: Chosen) => <OneQuestion {...p}>{(q) => <ByHand key={q.id} q={q} />}</OneQuestion>;

/** Two decimals, or three where two would turn "almost all" into "all". */
const two = (v: number) => (v < 1 && v >= 0.995 ? v.toFixed(3) : v.toFixed(2));
const went = (a: string, b: string) => (a === b ? `stayed at ${a}` : `went from ${a} to ${b}`);

/** The score as a dot, the range as a bar, the target as a line. */
function Range({ r }: { r: ScoreRow }) {
  return (
    <li className="grid grid-cols-1 gap-x-4 gap-y-1 py-2 text-sm @xl:grid-cols-[10rem_1fr_13rem] @xl:items-center">
      <span className="font-medium text-foreground">{KPI[r.key].label}</span>
      <span aria-hidden className="relative mx-2 block h-5">
        <span className="absolute inset-x-0 top-1/2 h-px bg-border" />
        <span className="absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-primary-soft-hover" style={{ left: pct(r.low!, 1), width: pct(r.high! - r.low!, 1) }} />
        <span className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-2 ring-background" style={{ left: pct(r.value, 1) }} />
        <span className="absolute inset-y-0 w-0.5 bg-foreground" style={{ left: pct(r.target, 1) }} />
      </span>
      <span className="tabular-nums text-foreground">{two(r.value)}, range {two(r.low!)} to {two(r.high!)}</span>
    </li>
  );
}
export function HowSure({ o }: { o: Overview }) {
  const rows = o.scorecard.filter((r) => r.low !== null), n = o.questions.filter((q) => q.kind === "docs").length;
  const unsure = rows.filter((r) => r.low! < r.target && r.high! > r.target).length;
  return (
    <Stack>
      <div>
        <Head right={<Live />}>Each score with its likely range</Head>
        <ul className="divide-y divide-border">{rows.map((r) => <Range key={r.key} r={r} />)}</ul>
        <p className="mt-2 text-sm text-foreground">Dot: the score. Pale bar: the range. Black line: the target.</p>
      </div>
      <P>The range comes from drawing {n} questions again from the same {n}, with repeats, 2,000 times. Each draw gives a slightly different score, and 95% of the draws fall inside the bar. This is called a bootstrap.</P>
      <P>For <B>{unsure} of {rows.length}</B> scores the target lies inside the range. This test cannot say for sure whether those targets are met. More questions would make the bars shorter: four times as many would halve them.</P>
      <Loaded id="compare" load={evaluation.compare}>{(d) => <Unseen d={d} />}</Loaded>
    </Stack>
  );
}

const share = (s: Compared["sets"][number], side: "on" | "off") => s.rows.reduce((a, r) => a + r[side].found, 0) / s.rows.reduce((a, r) => a + r.facts, 0);
const mean = (s: Compared["sets"][number], side: "on" | "off") => s.rows.reduce((a, r) => a + r[side].mrr, 0) / s.rows.length;
function Unseen({ d }: { d: Compared }) {
  const [tuned, held] = d.sets;
  return (
    <div>
      <Head right={<Live />}>The range does not cover everything</Head>
      <Table numbers={3} head={["Questions", "Number", "Recall", "MRR"]} rows={d.sets.map((s) => ({ id: s.set, cells: [s.set === "tuned" ? "Used while choosing the settings" : "Held out", s.rows.length, pct(share(s, "on")), mean(s, "on").toFixed(2)] }))} />
      <p className="mt-2 max-w-[70ch] text-sm text-foreground">Recall is {pct(share(tuned, "on"))} on the questions used to choose the settings and {pct(share(held, "on"))} on the held-out ones. The held-out number is the fairer guess for a new question.</p>
    </div>
  );
}

function Versus({ d }: { d: Compared }) {
  const [set, setSet] = useState<"tuned" | "held_out">("held_out");
  const [all, setAll] = useState(false);
  const s = d.sets.find((x) => x.set === set)!;
  const by = (f: (r: typeof s.rows[number]) => number) => ({ better: s.rows.filter((r) => f(r) > 0).length, worse: s.rows.filter((r) => f(r) < 0).length, same: s.rows.filter((r) => f(r) === 0).length });
  const place = by((r) => r.on.mrr - r.off.mrr), facts = by((r) => r.on.found - r.off.found);
  const rows = all ? s.rows : s.rows.filter((r) => r.on.mrr < r.off.mrr || r.on.found < r.off.found);
  const at = (n: number | null) => (n === null ? "None" : n);
  return (
    <Stack>
      <Pick label="Questions" value={set} onChange={setSet} options={[{ id: "held_out", label: "Held out" }, { id: "tuned", label: "Used while choosing the settings" }]} />
      <div>
        <Head right={<Live />}>With reranking, compared with no reranking</Head>
        <Table numbers={3} head={["Per question", "Better", "The same", "Worse"]} rows={[
          { id: "p", cells: ["Place of the first useful passage", place.better, place.same, place.worse] }, { id: "f", cells: ["Needed facts found", facts.better, facts.same, facts.worse] }]} />
        <p className="mt-2 max-w-[70ch] text-sm text-foreground">On average, recall {went(pct(share(s, "off")), pct(share(s, "on")))}, and MRR {went(mean(s, "off").toFixed(2), mean(s, "on").toFixed(2))}.</p>
      </div>
      <div>
        <Head right={<Button variant="secondary" onClick={() => setAll(!all)}>{all ? "Show only the losers" : "Show every question"}</Button>}>{all ? "Every question" : "Questions that got worse"}</Head>
        <Table numbers={4} head={["Question", "First useful, before", "After", "Facts, before", "Facts, after"]} rows={rows.map((r) => ({ id: r.id, cells: [r.q, at(r.off.first), at(r.on.first), `${r.off.found} of ${r.facts}`, `${r.on.found} of ${r.facts}`] }))} />
      </div>
      <P>The step stays on because the average order is better on the held-out questions too, and no facts are lost overall. The questions that got worse are the next thing to work on.</P>
    </Stack>
  );
}
export const Change = () => <Loaded id="compare" load={evaluation.compare}>{(d) => <Versus d={d} />}</Loaded>;
