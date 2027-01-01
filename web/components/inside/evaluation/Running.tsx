"use client";

// Steps 12 to 16: queries, agents, new answers without a key, what stops a release, and what is missing.

import Link from "next/link";
import { useState } from "react";
import { api, fmtNum, fmtUsd } from "@/lib/api";
import { KPI } from "@/lib/ragQuality";
import { BUILD_CHECKS, couldStillFail, evaluation, row, type Overview, type Ran, type SqlScore } from "@/lib/insideEvaluation";
import { Code, Facts, Mono, Pick, cell } from "../parts";
import { B, Head, Kept, Live, Loaded, P, Stack, Table, Yes, pct } from "./shared";

const A = ({ href, children }: { href: string; children: React.ReactNode }) => <Link href={href} className="text-info underline">{children}</Link>;

const Rows = ({ r }: { r: Ran }) => <Table numbers={r.columns.length - 1} head={r.columns} rows={r.rows.slice(0, 8).map((x, i) => ({ id: String(i), cells: x.map((v) => (typeof v === "number" ? fmtNum(v, Number.isInteger(v) ? 0 : 1) : cell(v))) }))} />;
const sorted = (r: Ran): Ran => ({ ...r, rows: [...r.rows].sort((a, b) => String(a[0]).localeCompare(String(b[0]))) });

function SqlOne({ d }: { d: SqlScore }) {
  const [id, setId] = useState<"generated" | "wrong">("generated");
  const t = d.tries.find((x) => x.id === id) ?? d.tries[0];
  return (
    <Stack>
      {d.tries.length > 1 && <Pick label="Query to score" value={id} onChange={setId} options={[{ id: "generated", label: "The one Claude wrote" }, { id: "wrong", label: "A wrong one, written for this page" }]} />}
      <p className="text-base text-foreground" aria-live="polite"><Yes ok={t.same} yes="Same result: right" no="Different result: wrong" /></p>
      <div className="grid gap-5 @2xl:grid-cols-2">
        <div className="min-w-0"><Head right={<Live />}>Reference query</Head><Code>{d.reference.sql}</Code><div className="mt-3"><Rows r={sorted(d.reference)} /></div></div>
        <div className="min-w-0"><Head right={<Live />}>{t.id === "wrong" ? "The wrong query" : "Claude’s query"}</Head><Code>{t.sql}</Code><div className="mt-3"><Rows r={sorted(t)} /></div></div>
      </div>
      {t.id === "wrong" && <P>It runs without an error and the numbers look believable. But it joins each line to its outages first, so a line with five outages counts its customers five times. Only a comparison with a known right result shows this.</P>}
    </Stack>
  );
}
export function Sql({ o }: { o: Overview }) {
  const [n, setN] = useState("2");
  return (
    <Stack>
      <P>Two queries can look different and both be right. So the words of the query are not compared. Both queries run, and their rows are compared, whatever the order or the column names. This is called execution accuracy.</P>
      <Pick label="Question" value={n} onChange={setN} options={o.sql.questions.map((q, i) => ({ id: String(i), label: q }))} />
      <Loaded key={n} id={n} load={() => evaluation.sql(Number(n))}>{(d) => <SqlOne d={d} />}</Loaded>
      <P>Result on {o.sql.date}: <B>{o.sql.right} of {o.sql.questions.length}</B> right. With so few questions, a method that is wrong {pct(couldStillFail(o.sql.questions.length))} of the time could still get a perfect score 1 time in 20.</P>
    </Stack>
  );
}

const ENDS: Record<string, string> = { plan: "A plan", cannot_meet: "Says it cannot be met", refused: "Refuses", error: "Error" };
export function Agents({ o }: { o: Overview }) {
  const p = o.planner, s = p.summary, [id, setId] = useState("reserve-wind");
  const r = p.runs.find((x) => x.id === id) ?? p.runs[0], c = r.comparison;
  return (
    <Stack>
      <Facts items={[["Ended the right way", `${s.ended_as_expected} of ${s.goals}`], ["Understood the goal", `${s.understood} of ${s.understandable}`], ["Better than the simple plan", `${s.wins.planner} of ${s.plans}`], ["Average cost", fmtUsd(s.usd_average)]]} />
      <div>
        <Head right={<Kept date={p.date} />}>One goal</Head>
        <Pick label="Goal given to the Storm Planner" value={id} onChange={setId} options={p.runs.map((x) => ({ id: x.id, label: x.goal }))} />
        <div className="mt-3"><Table head={["Question", "What was found", "Passed?"]} rows={[
          { id: "u", cells: ["Did it understand the goal?", r.understood === null ? "Nothing to understand: it should refuse" : "Its limits are compared with a list written beforehand", r.understood === null ? "–" : <Yes key="y" ok={r.understood} />] },
          { id: "e", cells: ["Did it end the right way?", `Expected: ${ENDS[r.should_end]}. Got: ${ENDS[r.ends]}`, <Yes key="y" ok={r.ended_as_expected} />] },
          { id: "b", cells: ["Is its plan better than the app’s ranked list?", c ? `Limits kept: ${c.planner_checks_passed} of ${c.checks_total}, against ${c.checks_passed}. Customers: ${c.customers_difference >= 0 ? "+" : "−"}${fmtNum(Math.abs(c.customers_difference))}` : "No plan to compare", c ? <Yes key="y" ok={c.winner === "planner"} /> : "–"] }]} /></div>
        <p className="mt-3 text-sm text-foreground">Steps it chose: {r.path.length ? r.path.map((x, i) => <span key={i}>{i > 0 && " → "}<Mono>{x}</Mono></span>) : "none"}</p>
      </div>
      {c && c.planner_checks_passed > c.checks_passed && c.customers_difference < 0 && <P>The simple list covers more customers here because it broke {c.checks_total - c.checks_passed === 1 ? "one of the limits" : `${c.checks_total - c.checks_passed} of the limits`} in the goal. The planner kept {c.planner_checks_passed === c.checks_total ? "all of them" : "more of them"} and gave up some customers for that. A plan that breaks a limit cannot be used, so it counts as worse.</P>}
      <P>The steps are not scored. Different paths can reach a good plan, so the end is tested and the path is only recorded. Each goal ran once, and an agent can do something else the next time. {s.ended_as_expected} of {s.goals} is a spot check, not a success rate.</P>
      <P>The other agents are tested stage by stage, with fixed rules and no Claude call, on <A href="/agent-evals">Agent Design &amp; Evals</A>.</P>
    </Stack>
  );
}

export function NewAnswers() {
  return (
    <Stack>
      <Table head={["Score", "Test questions", "New questions"]} rows={[
        { id: "f", cells: ["Claims backed by the passages", "Yes", "Yes, by the live judge"] }, { id: "r", cells: ["Answers the question", "Yes", "Yes, by the live judge"] },
        { id: "c", cells: ["Citations point to a passage it was given", "Yes", "Yes, by code"] }, { id: "k", cells: ["Needed facts found and given, order of passages", "Yes", "No. Nobody has written down the needed facts"] }]} />
      <Loaded id="live" load={api.ragLive}>{(d) => (
        <div>
          <Head right={<Live />}>New answers on this server</Head>
          {d.counts.scored ? <Table numbers={2} head={["Score", "Count", "Result"]} rows={d.kpis.map((k) => ({ id: k.key, cells: [KPI[k.key].label, `${k.num} of ${k.den}`, <B key="v">{k.value === null ? "–" : pct(k.value)}</B>] }))} />
            : <P>No answer has been checked since the server last started. <A href="/ask">Ask a question</A> and it will be checked within seconds.</P>}
          <p className="mt-2 max-w-[70ch] text-sm text-foreground">Every new answer is judged after it is shown, so nobody waits. The newest {d.keep} are kept, and a restart of this server clears them. <A href="/rag-quality#live">See them one by one</A></p>
        </div>)}
      </Loaded>
      <P>The two tests need each other. A fixed test tells you whether a change made things better, because the questions stay the same. New answers tell you what people really ask. A question that goes wrong there should become a test question. Today a person has to do that by hand.</P>
    </Stack>
  );
}

export function Gate({ o }: { o: Overview }) {
  const below = o.scorecard.filter((r) => !r.met);
  const show = (r: typeof below[number], v: number) => (r.key.endsWith("_ms") ? `${(v / 1000).toFixed(1)} s` : v.toFixed(2));
  return (
    <Stack>
      <div>
        <Head>These stop a build</Head>
        <Table head={["The build fails when, and the test that checks it", "Why it matters"]} rows={BUILD_CHECKS.map((c, i) => ({ id: String(i), cells: [<span key="w">{c.what}<span className="mt-1 block"><Mono>{c.test.split("::")[1]}</Mono></span></span>, c.why] }))} />
      </div>
      <div>
        <Head right={<Live />}>These do not</Head>
        <P>{below.length} scores are below their target right now, and the build is green. A target only colours the page.</P>
        <div className="mt-3"><Table numbers={2} head={["Score below target", "Now", "Target"]} rows={below.map((r) => ({ id: r.key, cells: [KPI[r.key].label, show(r, r.value), show(r, r.target)] }))} /></div>
      </div>
      <ul className="max-w-[70ch] list-disc space-y-2 pl-5 text-sm leading-relaxed text-foreground">
        <li>The build never calls Claude. A worse prompt or a new Claude model passes until someone records the answers again.</li>
        <li>When the answers are recorded again, nothing compares them with the last run. A drop from 90% to 80% would show on the page and stop nothing.</li>
        <li>On December 26, 2026 GitHub was not set to block a merge when a check fails. A person has to look.</li>
      </ul>
      <div>
        <Head>What a real gate would add</Head>
        <P>Record the answers for every change to a prompt, a model or the search. Compare them with the last accepted run, question by question. Stop when a safety score drops at all, or when another score drops by more than its likely range. Then block the merge in GitHub.</P>
      </div>
    </Stack>
  );
}

export function Limits({ o }: { o: Overview }) {
  const n = o.questions.filter((q) => q.kind === "docs").length, no = row(o, "refusal");
  return (
    <Stack>
      <Table head={["What is missing", "Why it matters", "What would fix it"]} rows={[
        { id: "people", cells: [<b key="b">No person has checked the questions, the key, the targets or the verdicts</b>, "One model family made the exam, sat it and marked it. A shared blind spot would never show.", "Two people who know the subject label the same sample apart from each other. Measure how often they agree, then how often the judge agrees with them."] },
        { id: "few", cells: [`Only ${n} questions with facts, and ${no.den} that should be refused`, `${no.num} of ${no.den} refused sounds perfect. A system that fails ${pct(couldStillFail(no.den))} of the time could still do that 1 time in 20.`, "A few hundred questions, spread over topics, difficulty and wording."] },
        { id: "real", cells: ["The questions were written from the documents", "They use the documents’ own words, which makes search look better.", "Take real questions from users, with private details removed."] },
        { id: "once", cells: ["Every answer was recorded once", "Claude can answer differently the next time. Nobody knows how much of a change is luck.", "Ask each question three to five times and report the spread."] },
        { id: "mixed", cells: ["The recorded run is patched", "Some questions were asked again after the index changed, so the answers are from different days.", "Record all of them again in one go."] },
        { id: "use", cells: ["No measure of use", "A backed and correct answer can still be no help.", "Track whether people ask again, give up, or act on the answer."] }]} />
      <P>In order: people first, because every other number rests on the key and the judge. Then more questions from real use. Then a gate that compares runs.</P>
    </Stack>
  );
}
