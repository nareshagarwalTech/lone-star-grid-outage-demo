"use client";

// Steps 8 to 12: changing what is searched for, limiting where, and what this app should do with all of it.

import Link from "next/link";
import { useState } from "react";
import { KIND, duel, rankingApi, total, type About, type Row, type Task, type Tried } from "@/lib/insideRanking";
import { Code, Origin, Pick } from "../parts";
import { dollars } from "./Order";
import { B, Head, Holds, Live, Loaded, Name, Note, P, Saved, Stack, Table, To, Yes } from "./shared";

type Ways = { id: string; label: string; what: string }[];
const FOLLOW: Ways = [
  { id: "alone", label: "The follow-up alone", what: "Nothing is changed." },
  { id: "glued", label: "Both questions joined", what: "Used in Ask when Claude is not available. No cost." },
  { id: "claude", label: "Rewritten by Claude", what: "Used in Ask now. The call that chooses the route also writes the full question." },
  { id: "full", label: "A full question by hand", what: "What a careful person would have asked. The best to hope for." },
];
const SPLIT: Ways = [
  { id: "whole", label: "One search, 6 passages", what: "What Ask does now." },
  { id: "claude", label: "Split by Claude, 3 passages each", what: "The same amount of text as now." },
  { id: "whole_12", label: "One search, 12 passages", what: "Twice the text, no split." },
  { id: "claude_12", label: "Split by Claude, 6 passages each", what: "Twice the text." },
];
const EXPAND: Ways = [
  { id: "plain", label: "The question as typed", what: "What Ask does now." },
  { id: "own_words", label: "With words from the first results", what: "Eight words that the first five passages share are added. No model." },
  { id: "phrasings", label: "With three other phrasings", what: "Claude asks the same thing in other words. All four are searched and merged." },
  { id: "passage", label: "With an invented answer", what: "Claude makes up a passage that could answer it. The question and that text are both searched. Known as HyDE." },
];
const FILTER: Ways = [
  { id: "all", label: "Everything", what: "What Ask does unless told otherwise." },
  { id: "guides", label: "Written text", what: "Guides and the texts of the web app. A choice in the Ask chat." },
  { id: "markdown", label: "Guides only", what: "The Markdown files, a small part of the index." },
  { id: "code", label: "Code only", what: "Python, notebooks, SQL and settings. A choice in the Ask chat." },
];

/** The totals of every way over the test questions. */
function Totals({ rows, ways, first }: { rows: Row[]; ways: Ways; first: string }) {
  const shown = ways.filter((w) => rows[0].ways[w.id]);
  return <Table numbers={2} head={[first, "Facts sent", "MRR"]} rows={shown.map((w, i) => { const t = total(rows, w.id); return { id: w.id, strong: i === 0, cells: [<span key="w"><B>{w.label}</B><span className="block text-slate-700">{w.what}</span></span>, <B key="f">{t.found} of {t.facts}</B>, t.mrr.toFixed(2)] }; })} />;
}

/** The way whose passages are open at first. */
const START: Record<Task, string> = { follow: "claude", split: "claude", expand: "passage", filter: "guides" };

/** One question, searched in one of the ways, down to the passages. */
function One({ task, d, ways }: { task: Task; d: Tried; ways: Ways }) {
  const shown = ways.filter((w) => d.ways.some((x) => x.way === w.id));
  const [way, setWay] = useState((shown.find((x) => x.id === START[task]) ?? shown[0]).id);
  const w = d.ways.find((x) => x.way === way)!;
  return (
    <Stack>
      <Table head={["Fact it needs", ...shown.map((x) => x.label)]} rows={d.facts.map((f, i) => ({ id: `${i}`, cells: [`${i + 1}. ${f}`, ...shown.map((x) => <Yes key={x.id} ok={d.ways.find((y) => y.way === x.id)!.found[i]} yes="Sent" no="Missed" />)] }))} />
      <div>
        <Pick label="Look inside" value={way} onChange={setWay} options={shown} />
        {task !== "filter" && <div className="mt-3"><Head>What is searched for</Head><Code>{w.texts.join("\n\n")}</Code></div>}
        <div className="mt-4"><Head right={<Live />}>What comes back</Head>
          <Table head={["Place", "Passage", "Kind", "Facts it holds"]} rows={w.passages.map((p, i) => ({ id: p.id, cells: [<B key="n">{i + 1}</B>, <Name key="p" p={p} />, KIND[p.kind] ?? p.kind, <Holds key="h" facts={p.facts} />] }))} /></div>
      </div>
    </Stack>
  );
}

const model = (a: About, task: "follow" | "split" | "passage") => a.claude[task] && <Saved date={a.claude[task].made} by={a.claude[task].model} />;

export function FollowUps({ a }: { a: About }) {
  const [id, setId] = useState("F09");
  const cost = a.claude.follow;
  return (
    <Stack>
      <Pick label="Follow-up question" value={id} onChange={setId} options={a.follow_ups.map((f) => ({ id: f.id, label: f.q }))} />
      <Loaded key={id} load={() => rankingApi.ways("follow", id)} id={id}>{(d) => (
        <Stack>
          <div className="space-y-2 text-sm text-slate-900"><p className="w-fit max-w-full rounded-lg bg-slate-100 px-3 py-2">{d.before}</p><p className="w-fit max-w-full rounded-lg bg-sky-100 px-3 py-2">{d.question}</p></div>
          <One key={d.id} task="follow" d={d} ways={FOLLOW} />
        </Stack>)}</Loaded>
      <div><Head right={model(a, "follow")}>All {a.follow_ups.length} follow-ups</Head><Totals rows={a.ways.follow} ways={FOLLOW} first="What is searched for" /></div>
      <P>The first question was given to Claude, but not the answer in between, which a real chat has.{cost && ` The whole call, which also decides whether the question needs documents or data, costs about ${dollars(cost.usd / cost.n)}.`} Claude can also get it wrong: for “What is the storm one called and how does it work?” it wrote “What is the storm model called”, and search went after the wrong thing.</P>
    </Stack>
  );
}

export function TwoParts({ a }: { a: About }) {
  const [id, setId] = useState("T02");
  return (
    <Stack>
      <Pick label="Question with two parts" value={id} onChange={setId} options={a.two_part.map((f) => ({ id: f.id, label: f.q }))} />
      <Loaded key={id} load={() => rankingApi.ways("split", id)} id={id}>{(d) => <One key={d.id} task="split" d={d} ways={SPLIT} />}</Loaded>
      <div><Head right={model(a, "split")}>All {a.two_part.length} questions</Head><Totals rows={a.ways.split} ways={SPLIT} first="How it is searched" /></div>
      <P>With six places in all, each part gets only three, and some questions lose. The gain comes from a split and more room together. A rule that cuts at “, and” gives the same parts here, but only because these questions are written that way.</P>
    </Stack>
  );
}

export function Expand({ a }: { a: About }) {
  const [id, setId] = useState("D04");
  const rows = a.ways.expand, tuned = rows.filter((r) => !r.held), held = rows.filter((r) => r.held), d2 = rows[0].ways.passage && duel(rows, "plain", "passage");
  const shown = EXPAND.filter((w) => rows[0].ways[w.id]);
  return (
    <Stack>
      <Pick label="Test question" value={id} onChange={setId} options={rows.map((r) => ({ id: r.id, label: r.q }))} />
      <Loaded key={id} load={() => rankingApi.ways("expand", id)} id={id}>{(d) => <One key={d.id} task="expand" d={d} ways={EXPAND} />}</Loaded>
      <div>
        <Head right={model(a, "passage")}>All {rows.length} questions</Head>
        <Table numbers={3} head={["What is searched for", `Facts, ${tuned.length} tuned on`, `Facts, ${held.length} held back`, "MRR, all"]} rows={shown.map((w, i) => ({ id: w.id, strong: i === 0, cells: [<span key="w"><B>{w.label}</B><span className="block text-slate-700">{w.what}</span></span>, `${total(tuned, w.id).found} of ${total(tuned, w.id).facts}`, `${total(held, w.id).found} of ${total(held, w.id).facts}`, total(rows, w.id).mrr.toFixed(2)] }))} />
      </div>
      <P>Other phrasings made this search worse. Each one votes, so three vague versions outvote the exact words of the person.{d2 && ` The invented answer puts the first useful passage higher on ${d2.better.length} questions and lower on ${d2.worse.length}.`}</P>
      <Note><b className="text-slate-900">The invented answer is often wrong, and that is allowed.</b> For the risk bands Claude made up thresholds that this app does not use. The text is only searched with, because it has the kind of words a real answer has. It must never reach the person or the prompt that writes the answer.</Note>
    </Stack>
  );
}

export function Filters({ a }: { a: About }) {
  const [id, setId] = useState("D16");
  const rows = a.ways.filter, tuned = rows.filter((r) => !r.held), held = rows.filter((r) => r.held);
  return (
    <Stack>
      <Pick label="Test question" value={id} onChange={setId} options={rows.map((r) => ({ id: r.id, label: r.q }))} />
      <Loaded key={id} load={() => rankingApi.ways("filter", id)} id={id}>{(d) => <One key={d.id} task="filter" d={d} ways={FILTER} />}</Loaded>
      <div>
        <Head right={<Saved date={a.made} />}>All {rows.length} questions</Head>
        <Table numbers={3} head={["Where it looks", `Facts, ${tuned.length} tuned on`, `Facts, ${held.length} held back`, "MRR, all"]} rows={FILTER.map((w, i) => ({ id: w.id, strong: i === 0, cells: [<span key="w"><B>{w.label}</B><span className="block text-slate-700">{w.what}</span></span>, `${total(tuned, w.id).found} of ${total(tuned, w.id).facts}`, `${total(held, w.id).found} of ${total(held, w.id).facts}`, total(rows, w.id).mrr.toFixed(2)] }))} />
      </div>
      <P>Guides only looks as good as everything on the questions that were written first, and worse on the later ones, whose answers are more often in the code. The filter is right when the person chooses it, and risky when the app guesses.</P>
      <P>A filter runs before the places are given out, so all six are filled. <To href="vectors&step=store">Embeddings</To> shows what happens when it runs after.</P>
    </Stack>
  );
}

export function Choice({ a }: { a: About }) {
  const o = a.orders, now = total(o, "second"), cross = total(o, "cross"), small = a.claude.rank_fast && total(o, "rank_fast"), large = a.claude.rank_main && total(o, "rank_main");
  const f = (task: Task, way: string) => { const t = a.ways[task][0].ways[way] && total(a.ways[task], way); return t ? `${t.found} of ${t.facts}` : "–"; };
  const mrr = (t: { mrr: number; found: number }) => `MRR ${t.mrr.toFixed(2)}, ${t.found} facts`;
  const each = (task: "rank_fast" | "rank_main") => `${dollars(a.claude[task]!.usd / a.claude[task]!.n)} and ${(a.claude[task]!.ms / 1000).toFixed(1)} s`;
  return (
    <Stack>
      <Table head={["Step", "What the test showed", "What it adds", "In Ask"]} rows={[
        { id: "now", strong: true, cells: [<B key="n">Reranking with five signals</B>, mrr(now), "A few milliseconds", "Used now"] },
        { id: "f", cells: [<B key="n">Rewriting follow-ups</B>, `${f("follow", "claude")} facts, against ${f("follow", "alone")} without`, "Nothing extra, part of a call it already makes", "Used now"] },
        ...(small ? [{ id: "s", cells: [<B key="n">Claude, small model, as reranker</B>, mrr(small), `${each("rank_fast")} per question`, <Link key="ask" href="/ask" className="text-sky-800 underline">Behind a switch, off at first</Link>] }] : []),
        ...(large ? [{ id: "l", cells: [<B key="n">Claude, large model, as reranker</B>, mrr(large), `${each("rank_main")} per question`, "No. Many times the price for about the same order"] }] : []),
        { id: "c", cells: [<B key="n">Cross-encoder</B>, mrr(cross), "A model server", "Not yet. Little gain on these documents"] },
        { id: "t", cells: [<B key="n">Splitting questions</B>, `${f("split", "claude_12")} facts, against ${f("split", "whole")}`, "A call, and twice the text for the answer", "Only for questions with several parts"] },
        { id: "p", cells: [<B key="n">Inventing an answer first</B>, `${f("expand", "passage")} facts, against ${f("expand", "plain")}`, "A call before every search", "Try it only when search finds little"] },
        { id: "o", cells: [<B key="n">Other phrasings</B>, `${f("expand", "phrasings")} facts, against ${f("expand", "plain")}`, "A call before every search", "No. It finds less"] }]} />
      <P>To try the small Claude model, open Ask and switch on “Let Claude reorder the passages”. If Claude is slow or fails, Ask keeps the order it had. The last column rests on {o.length} questions, {a.follow_ups.length} follow-ups and {a.two_part.length} two-part questions, all written by Claude. Real questions should confirm it first.</P>
      <div>
        <Head right={<Origin>From the documentation, not run here</Origin>}>On Databricks</Head>
        <P>AI Search, the new name of Vector Search, has a built-in reranker. It is switched on for each query and typically adds less than a second. The notebook of this project searches in its hybrid mode and does not use the reranker, so it is not part of any score above. <Link href="/architecture?tab=lakehouse" className="text-sky-800 underline">See the Databricks version</Link>.</P>
      </div>
    </Stack>
  );
}
