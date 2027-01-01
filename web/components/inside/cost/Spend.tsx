"use client";

// Steps 1 to 7: the short version, one question, the first word, a briefing and a plan, the models, the caches, and the first question after a start.

import { useState } from "react";
import { fmtNum } from "@/lib/api";
import { modelName } from "@/lib/insideAgentTools";
import { middle, perQuestion, priceOf, secs, usd, warm, type Overview, type Question } from "@/lib/insideCost";
import { Bars, Facts, Mono } from "../parts";
import type { WalkStep } from "../Walk";
import { B, Head, Measured, Menu, Out, P, Recorded, Stack, Table, Timeline, To } from "./shared";

export function Short({ o, steps }: { o: Overview; steps: WalkStep[] }) {
  const q = perQuestion(o);
  return (
    <Stack>
      <div>
        <Head right={<Recorded o={o} />}>The numbers to remember</Head>
        <Facts items={[["One question", `${q.seconds.toFixed(0)} s, ${usd(middle(warm(o).map((x) => x.usd)), 3)}`], ["One storm briefing", `${o.recorded.briefing.done_s.toFixed(0)} s, ${usd(o.recorded.briefing.usd, 3)}`],
          ["One planner run", `${o.planner.seconds_average} s, ${usd(o.planner.usd_average, 3)}`], ["Budget for a day", usd(o.limits.daily_usd, 2)]]} />
      </div>
      <P>The question is the middle one of {warm(o).length}. The planner figure is an average of {o.planner.paid_runs} runs, recorded on {o.planner.date}. The briefing is a single run, and more than half of its time was spent scoring the storm’s lines.</P>
      <ol className="grid list-decimal gap-x-10 gap-y-2 pl-5 text-sm text-foreground @mid:grid-cols-2">
        {steps.slice(1).map((s) => <li key={s.id}><To href={`/inside?layer=cost&step=${s.id}`}>{s.title}</To></li>)}
      </ol>
    </Stack>
  );
}

const choices = (qs: Question[]) => qs.map((q) => ({ id: q.id, label: `${q.question}${q.first_after_start ? " (first after a start)" : ""}` }));

export function OneQuestion({ o }: { o: Overview }) {
  const qs = o.recorded.questions;
  const [id, setId] = useState(qs[3].id);
  const q = qs.find((x) => x.id === id)!;
  const claude = q.steps.filter((s) => ["route-question", "sql-generate", "generate"].includes(s.id)).reduce((s, x) => s + x.ms, 0);
  const out = q.calls.reduce((s, c) => s + (c.output * o.prices.models.find((m) => m.model === c.model)!.output) / 1e6, 0);
  return (
    <Stack>
      <Menu label="Question" value={id} onChange={setId} options={choices(qs)} />
      <div><Head right={<Recorded o={o} />}>The seconds: {secs(q.server_ms)} on the server</Head><Timeline steps={q.steps} /></div>
      {q.first_after_start
        ? <P>This was the first question after a start, and the step that chooses where to look took {secs(q.steps[1].ms)}. The step <To href="/inside?layer=cost&step=start">First question</To> shows why.</P>
        : <P>Claude’s steps take {Math.round((claude / q.server_ms) * 100)}% of the time. {q.kind === "docs" ? "The document search includes both searches, joining them and sorting again. Comparing the vectors alone is a small part of it, and is measured in the" : "Checking and running the query takes almost nothing. How the query is made safe is in the"} <To href={q.kind === "docs" ? "/inside?layer=vectors&step=scale" : "/inside?layer=sql"}>{q.kind === "docs" ? "Embeddings layer" : "Data questions layer"}</To>.</P>}
      <div>
        <Head right={<Recorded o={o} />}>The cents: {usd(q.usd)}</Head>
        <Table numbers head={["Call to Claude", "Tokens in", "Tokens out", "Cost"]} rows={[
          ...q.calls.map((c, i) => ({ id: String(i), cells: [`${{ route: "Choose where to look", sql: "Write the query", answer: "Write the answer" }[c.for]}, ${modelName(c.model)}`, fmtNum(c.input), fmtNum(c.output), usd(c.usd, 6)] })),
          { id: "all", strong: true, cells: ["Together", fmtNum(q.calls.reduce((s, c) => s + c.input, 0)), fmtNum(q.calls.reduce((s, c) => s + c.output, 0)), usd(q.usd, 6)] }]} />
      </div>
      <P>{Math.round((out / q.usd) * 100)}% of the money goes to the text that Claude writes, because a written token costs five times as much as one it reads. {q.judge ? <>After the answer, a small model checks it in the background. That added {usd(q.judge.usd, 6)}, and nobody waits for it.</> : null}</P>
      <P>The {o.test_set.answers} questions of the test set cost {usd(o.test_set.usd, 3)} each on average, against a target of {usd(o.test_set.target_usd, 2)}. The calculations on the next steps use that higher figure.</P>
    </Stack>
  );
}

export function FirstWord({ o }: { o: Overview }) {
  const qs = [...warm(o)].sort((a, b) => a.done_s - b.done_s), t = o.test_set;
  const most = Math.max(...qs.map((q) => q.done_s));
  const long = qs[qs.length - 1], short = qs[0];
  const written = (q: Question) => q.calls[q.calls.length - 1].output, wrote = (q: Question) => q.steps.find((s) => s.id === "generate")!.ms;
  return (
    <Stack>
      <div>
        <Head right={<Recorded o={o} />}>{qs.length} questions, in seconds from the click</Head>
        <ul className="space-y-2">{qs.map((q) => (
          <li key={q.id} className="text-sm">
            <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 text-foreground">{q.question}</span><span className="shrink-0 tabular-nums text-foreground">{q.first_word_s.toFixed(1)} / {q.done_s.toFixed(1)}</span></div>
            <div aria-hidden className="mt-1 flex h-2 overflow-hidden rounded-full bg-muted"><span className="bg-muted-foreground" style={{ width: `${(q.first_word_s / most) * 100}%` }} /><span className="bg-primary" style={{ width: `${((q.done_s - q.first_word_s) / most) * 100}%` }} /></div>
          </li>))}</ul>
        <p className="mt-2 flex flex-wrap gap-x-5 text-xs text-foreground"><span><span aria-hidden className="mr-1 inline-block h-2 w-4 rounded bg-muted-foreground" />Nothing to read yet</span><span><span aria-hidden className="mr-1 inline-block h-2 w-4 rounded bg-primary" />The answer appears</span></p>
      </div>
      <P>Half of them showed the first word within <B>{middle(qs.map((q) => q.first_word_s)).toFixed(1)} s</B> and were complete within <B>{middle(qs.map((q) => q.done_s)).toFixed(1)} s</B>. The total depends mostly on how much Claude writes. The quickest answer took {fmtNum(written(short))} tokens and {secs(wrote(short))} to write, the slowest {fmtNum(written(long))} tokens and {secs(wrote(long))}.</P>
      <div>
        <Head>The larger test set, {t.answers} questions</Head>
        <Table numbers head={["Whole answer", "Measured", "Target"]} rows={[
          { id: "half", cells: ["Half were done within", secs(t.half_ms), secs(t.target_half_ms)] }, { id: "most", cells: ["95 of 100 were done within", secs(t.most_ms), secs(t.target_most_ms)] }]} />
      </div>
      <P>Both miss the target. The test set was asked three questions at a time, starting on {t.date}, and one of its answers includes the wait after a restart. Shorter answers would help most. A faster search would not, because it takes about a tenth of a second.</P>
    </Stack>
  );
}

export function Runs({ o }: { o: Overview }) {
  const b = o.recorded.briefing, p = o.planner, q = perQuestion(o);
  return (
    <Stack>
      <div><Head right={<Recorded o={o} />}>One briefing, {b.done_s.toFixed(0)} seconds until a person can approve it</Head><Timeline steps={b.steps} /></div>
      <P>The longest step has nothing to do with Claude. Nobody had opened this storm since the start, so the server first scored {fmtNum(b.lines_scored)} lines. That needs about {o.measured.pieces.storm.cpu_s.toFixed(1)} seconds of a full processor, and this server has a tenth of one. The next briefing for the same storm skips it.</P>
      <Table numbers head={["", "Time", "Calls to Claude", "Cost"]} rows={[
        { id: "ask", cells: ["One question (middle of the recorded ones)", `${q.seconds.toFixed(1)} s`, "2 or 3", usd(middle(warm(o).map((x) => x.usd)), 3)] },
        { id: "briefing", cells: ["One storm briefing", `${b.done_s.toFixed(0)} s`, String(b.calls.length), usd(b.usd, 3)] },
        { id: "planner", cells: [`One planner run (average of ${p.paid_runs}, ${p.date})`, `${p.seconds_average} s`, "Not fixed, Claude decides", usd(p.usd_average, 3)] },
        { id: "most", cells: ["The most expensive of those planner runs", `up to ${p.seconds_highest} s`, "", usd(p.usd_highest, 3)] }]} />
      <P>The briefing costs about three questions, because its draft is long: {fmtNum(b.calls[1].output)} tokens. The planner has several decisions, and each one sends the conversation again. How that adds up, decision by decision, is in <To href="/inside?layer=tools&step=cost">Agent tools and memory</To>.</P>
    </Stack>
  );
}

const JOBS: { job: string; model: "haiku" | "sonnet"; why: string }[] = [
  { job: "Choose where to look for an answer", model: "haiku", why: "One of a few labels, and somebody is waiting" },
  { job: "Check a request for a briefing or plan", model: "haiku", why: "Safe or not safe. Rules in code check as well" },
  { job: "Check answers in the background", model: "haiku", why: "Runs after every answer, so it has to be cheap" },
  { job: "Write the answer", model: "sonnet", why: "Must stay with its sources and be easy to read" },
  { job: "Write a database query", model: "sonnet", why: "A wrong query gives a wrong number that looks right" },
  { job: "Write the briefing, propose a data fix", model: "sonnet", why: "Long text that a person has to approve" },
  { job: "Decide the planner’s next step", model: "sonnet", why: "Several decisions build on each other" },
];

export function Models({ o }: { o: Overview }) {
  const q = o.recorded.questions[3];
  const route = q.calls[0], rest = q.calls.slice(1), price = (part: string) => o.prices.models.find((m) => m.model.includes(part))!;
  const all = (part: string) => q.calls.reduce((s, c) => s + priceOf(c, price(part)), 0);
  const mixed = priceOf(route, price("haiku")) + rest.reduce((s, c) => s + priceOf(c, price("sonnet")), 0);
  const row = (id: string, label: string, v: number, strong = false) => ({ id, strong, cells: [label, usd(v, 5), v === mixed ? "" : `${(v / mixed).toFixed(v < mixed ? 2 : 1)} times`] });
  return (
    <Stack>
      <Table head={["Job", "Model", "Why"]} rows={JOBS.map((j) => ({ id: j.job, cells: [<b key="b">{j.job}</b>, modelName(price(j.model).model), j.why] }))} />
      <div>
        <Head>The same question at other prices</Head>
        <Table numbers head={["Who does the work", "Cost", "Against today"]} rows={[
          row("mixed", "Haiku chooses, Sonnet writes (today)", mixed, true), row("sonnet", "Sonnet does both", all("sonnet")), row("haiku", "Haiku does both", all("haiku")), row("opus", "Opus does both", all("opus"))]} />
        <p className="mt-2 text-sm text-foreground">For “{q.question}”, with the recorded number of tokens. Another model would write a different number of them, so this compares prices and not results.</p>
      </div>
      <P>Using Haiku for the first step saves {usd(all("sonnet") - mixed)}, which is little. Its main gain is time. The large saving would be to let Haiku write the answers as well. That has not been tried here: it should first pass the same test set as Sonnet.</P>
      <Table numbers head={["Price for a million tokens", "Read", "Read from the prompt cache", "Written"]} rows={o.prices.models.map((m) => ({ id: m.model, cells: [modelName(m.model), usd(m.input, 2), m.cache_read === null ? "Not used here" : usd(m.cache_read, 2), usd(m.output, 2)] }))} />
      <P>The prices are the ones the app uses to work out costs, last checked on {o.prices.as_of}. Opus is listed for comparison only.</P>
    </Stack>
  );
}

export function Saving({ o }: { o: Overview }) {
  const again = o.recorded.same_question_again, first = again.find((a) => !a.kept)!, kept = again.filter((a) => a.kept), c = o.recorded.prompt_cache;
  const [share, setShare] = useState(30);
  return (
    <Stack>
      <Table numbers head={["The same question again", "Time", "Cost"]} rows={[
        { id: "first", cells: ["First time, Claude writes it", `${first.seconds.toFixed(1)} s`, usd(first.usd)] },
        { id: "kept", cells: ["Kept answer", `${middle(kept.map((k) => k.seconds)).toFixed(1)} s`, usd(0)] },
        { id: "plain", cells: ["Claude writes again, without the prompt cache", "", usd(c.without_usd)] },
        { id: "store", cells: ["Claude writes, and the text is stored for next time", "", usd(c.storing_usd)] },
        { id: "reuse", cells: [`Claude writes, and ${fmtNum(c.reused_tokens)} stored tokens are read cheaply`, "", usd(c.reusing_usd)] }]} />
      <p className="text-sm text-foreground">The first two rows were recorded on the live server on {o.recorded.recorded}, the last three on {c.recorded}.</p>
      <div>
        <Head>What kept answers would save</Head>
        <label className="block text-sm text-foreground">Questions answered from the cache: <B>{share}%</B><input type="range" min={0} max={90} step={5} value={share} onChange={(e) => setShare(Number(e.target.value))} className="mt-2 block w-full" /></label>
        <p className="mt-2 text-sm text-foreground">1,000 questions cost <B>${(1000 * o.test_set.usd * (1 - share / 100)).toFixed(2)}</B> instead of ${(1000 * o.test_set.usd).toFixed(2)}.</p>
      </div>
      <P>The prompt cache is switched on for the planner, where every decision repeats the conversation so far. It is off for ordinary questions. There, only the instructions are the same each time, about {fmtNum(o.limits.ask_fixed_tokens)} tokens, and Claude does not store a beginning that short.</P>
      <P>The answer cache holds {o.limits.kept_answers} answers in the server’s memory and is empty after a restart. How each cache works, and when it goes wrong, is in the <To href="/inside?layer=caches">Caches layer</To>.</P>
    </Stack>
  );
}

export function FirstQuestion({ o }: { o: Overview }) {
  const m = o.measured, f = m.first_question, first = o.recorded.questions[0], route = first.steps[1].ms / 1000, usual = middle(warm(o).map((q) => q.steps[1].ms / 1000));
  return (
    <Stack>
      <div>
        <Head right={<Recorded o={o} />}>Seconds to choose where to look</Head>
        <Bars digits={1} rows={[{ id: "first", label: "First question after a start", value: route }, { id: "usual", label: "Later questions, the middle one", value: usual }]} />
      </div>
      <P>This was before the repair. The server had been running for {Math.round(o.recorded.before.up_s / 60)} minutes, so it was not still starting. The difference is one line of code: <Mono>from langchain_anthropic import ChatAnthropic</Mono>. It stands inside the function that calls Claude, so Python loaded that library when the first question arrived. Memory rose from {o.recorded.before.memory_mb} to {first.memory_mb} MB at the same moment.</P>
      <P><B>The repair:</B> the server now loads the library right after it starts, in the background. It already answers other requests meanwhile.</P>
      <div>
        <Head right={<Measured o={o} on={m.first_question_recorded} />}>A test: the same app with a tenth of a processor</Head>
        <Table numbers head={["", "Start", "First question: choose", "Second: choose", "Memory before", "Memory after both"]} rows={([["as_it_was", "Before the repair"], ["not_compiled", "Before, and Python must also compile the files"], ["loaded_early", "Now: loaded in the background"]] as const)
          .map(([k, label]) => ({ id: k, strong: k === "loaded_early", cells: [label, `${f[k].start_s.toFixed(0)} s`, `${f[k].first.route_s.toFixed(1)} s`, `${f[k].second.route_s.toFixed(1)} s`, `${f[k].memory_before_mb} MB`, `${f[k].memory_after_mb} MB`] }))} />
      </div>
      <P>The recorded {route.toFixed(1)} seconds lie between the first two rows. Now the wait is gone, and the server opens as early as before. The price is memory: about {f.loaded_early.memory_before_mb - f.as_it_was.memory_before_mb} MB are taken from the start, also when nobody asks anything. Someone who asks in the first minute, while the library still loads, waits for the rest of it.</P>
      <P>There is a second wait before all this. The free server sleeps when nobody uses it, and has to start first. A paid server does not sleep. <Out href={o.others.plans_source}>Render’s plans</Out></P>
    </Stack>
  );
}
