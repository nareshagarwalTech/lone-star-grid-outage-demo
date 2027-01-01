"use client";

// Steps 8 to 13: the spending limits, a crowd, 10 to 1,000 people, a production design, a month's bill, and what is not known.

import { useState } from "react";
import { fmtNum } from "@/lib/api";
import { HOURS, WORKDAYS, month, perQuestion, pressure, usd, type Crowd, type Overview, type Tier } from "@/lib/insideCost";
import { Bars } from "../parts";
import { B, Head, Live, Measured, Menu, Out, P, Slider, Stack, Table, To, WorkedOut } from "./shared";

export function Money({ o }: { o: Overview }) {
  const l = o.limits, tier = o.others.claude[0];
  return (
    <Stack>
      <div>
        <Head right={<Live />}>Every limit in the app, from small to large</Head>
        <Table head={["Limit", "Counts", "When it is reached"]} rows={[
          { id: "run", cells: [<b key="b">{usd(l.planner_run_usd, 2)} for one planner run</b>, `One run, with at most ${l.planner_turns} decisions and ${l.planner_seconds / 60} minutes`, "The run ends"] },
          { id: "planner", cells: [<b key="b">{usd(l.planner_daily_usd, 2)} a day for the planner</b>, "All planner runs. They count towards the next limit too", "No new planner run until midnight UTC"] },
          { id: "day", cells: [<b key="b">{usd(l.daily_usd, 2)} a day for everything</b>, "Every call to Claude, planner included", "No new question or run until midnight UTC"] },
          { id: "visitor", cells: [<b key="b">{l.asks} questions in {l.minutes} minutes</b>, "One internet address", "Wait a few minutes"] },
        ]} />
      </div>
      <P>Spent today: <B>{usd(o.now.spent_usd, 4)}</B> of {usd(l.daily_usd, 2)}. That is enough for about <B>{fmtNum(Math.floor(l.daily_usd / o.test_set.usd))}</B> questions a day.</P>
      <P>These limits have two weak points. The amounts are counted in the server’s memory, so a restart sets them back to zero. They are also checked before a call and not during it, so the last call can go a little over.</P>
      <P>The limit that cannot be bypassed is the one at Anthropic. In the {tier.name} tier an account can spend up to ${fmtNum(tier.month_usd)} a month, and a lower limit can be set. Which tier this account has is not shown here. <Out href={o.others.claude_source}>Anthropic’s limits</Out>, read on {o.others.checked}.</P>
    </Stack>
  );
}

const SIZES: { id: Crowd["size"]; label: string }[] = [{ id: "free", label: "A tenth of a processor (today)" }, { id: "half", label: "Half a processor" }, { id: "one", label: "One processor" }];

export function CrowdStep({ o }: { o: Overview }) {
  const [size, setSize] = useState<Crowd["size"]>("free");
  const c = o.measured.crowds.find((x) => x.size === size)!, last = c.runs[c.runs.length - 1], first = c.runs[0];
  const s = o.measured.claude_s;
  return (
    <Stack>
      <Menu label="Server" value={size} onChange={setSize} options={SIZES} />
      <div>
        <Head right={<Measured o={o} />}>Seconds until the first word, for the middle person</Head>
        <Bars digits={1} rows={c.runs.map((r) => ({ id: String(r.people), label: r.people === 1 ? "1 person" : `${r.people} people at once`, value: r.first_word_s }))} />
      </div>
      <Table numbers head={["People", "Answered", "Answer done", "Slowest", "Another page, longest wait", "Memory"]} rows={c.runs.map((r) => ({ id: String(r.people), cells: [r.people, r.answered, `${r.done_s.toFixed(1)} s`, `${r.slowest_s.toFixed(1)} s`, `${r.other_page_s.toFixed(1)} s`, `${r.memory_mb} MB`] }))} />
      <P>Everyone got an answer. With {last.people} people the first word came after {last.first_word_s.toFixed(1)} seconds instead of {first.first_word_s.toFixed(1)}. {size === "free" ? "The processor is the cause: each question needs about a tenth of a second of a full processor, which is a whole second here." : size === "one" ? `Memory went over the 512 MB of the small plans, so this size also needs a plan with more memory. At most ${o.limits.threads} questions are worked on at the same moment, and the others wait.` : "Memory comes close to the 512 MB of this plan, so it would be the next limit."}</P>
      <P>This was not run on the live site. The real app ran on a test machine that limited its processor time, and a small program answered in Claude’s place after {s.router} seconds for the choice, {s.first_word} for the first word and {s.answer.toFixed(0)} for the whole text. The machine’s processor is not Render’s, so read this as the shape of the problem and not as exact times.</P>
    </Stack>
  );
}

const PEOPLE = [10, 100, 1000];

export function Breaks({ o }: { o: Overview }) {
  const [people, setPeople] = useState(100), [perHour, setPerHour] = useState(6), [plan, setPlan] = useState("free"), [office, setOffice] = useState(false);
  const p = o.others.plans.find((x) => x.id === plan)!, rows = pressure(o, p, people, perHour, office), over = rows.filter((r) => r.used > 1), q = perQuestion(o);
  return (
    <Stack>
      <div className="grid grid-cols-1 gap-4 @mid:grid-cols-2">
        <fieldset><legend className="text-sm text-foreground">People who use it all day</legend>
          <div className="mt-1 flex flex-wrap gap-2">{PEOPLE.map((n) => <button key={n} type="button" aria-pressed={n === people} onClick={() => setPeople(n)} className={`rounded-lg px-4 py-2 text-sm font-medium tabular-nums ring-1 ${n === people ? "bg-foreground text-background ring-foreground" : "bg-card text-foreground ring-border hover:bg-muted"}`}>{fmtNum(n)}</button>)}</div>
        </fieldset>
        <Menu label="Server" value={plan} onChange={setPlan} options={o.others.plans.map((x) => ({ id: x.id, label: `${x.name}: ${x.cpu} processors, ${fmtNum(x.memory_mb)} MB, $${x.usd} a month` }))} />
        <Slider label="Questions per person and hour" value={perHour} min={1} max={30} onChange={setPerHour} />
        <label className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" checked={office} onChange={(e) => setOffice(e.target.checked)} />They share one office connection</label>
      </div>
      <div aria-live="polite">
        <Head right={<WorkedOut />}>{over.length ? `${over[0].name} breaks first` : "Everything fits"}</Head>
        <ol className="space-y-3">{rows.map((r) => (
          <li key={r.id} className="text-sm">
            <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 font-medium text-foreground">{r.name}</span><span className={`shrink-0 font-semibold tabular-nums ${r.used > 1 ? "text-destructive" : "text-foreground"}`}>{r.used > 1 ? "✗ " : ""}{r.used >= 10 ? `${fmtNum(r.used)} times too much` : r.used < 0.01 ? "under 1%" : `${fmtNum(r.used * 100)}%`}</span></div>
            <div aria-hidden className="mt-0.5 h-1.5 rounded-full bg-muted"><div className={`h-full rounded-full ${r.used > 1 ? "bg-destructive" : "bg-primary"}`} style={{ width: `${Math.min(100, r.used * 100)}%` }} /></div>
            <p className="mt-0.5 text-foreground">Needs {r.need}. There is {r.has}.</p>
          </li>))}</ol>
      </div>
      <P>The sum assumes {HOURS} hours, questions spread evenly, and no kept answers. One question needs {q.seconds.toFixed(1)} seconds, {q.cpu_s.toFixed(2)} seconds of a processor, {fmtNum(q.input)} tokens read and {fmtNum(q.output)} written by the larger model. Real use comes in waves, so above about 70% people already wait. Claude’s limit is the {o.others.claude[0].name} tier.</P>
      <P>A new storm adds more than many questions do: scoring its lines uses as much processor time as about {Math.round(o.measured.pieces.storm.cpu_s / q.cpu_s)} questions.</P>
    </Stack>
  );
}

const CHANGES: { what: string; now: string; then: string; solves: string }[] = [
  { what: "Server", now: "One small server that sleeps", then: "One processor and 2 GB, always on, so it never has to wake up first", solves: "The wait after a quiet time, and most other waiting" },
  { what: "Budget and limits", now: "Counted in memory, for each internet address", then: "Counted in a shared store for each signed-in person and team, with a hard limit at the provider", solves: "Restarts, and offices with one address" },
  { what: "State", now: "Files and memory of one server", then: "Postgres for approvals and saved runs, Redis for kept answers and counters", solves: "A second server can take over any request" },
  { what: "Copies", now: "One", then: "Two or more behind a load balancer, added when the processor is busy", solves: "More people, and releases without a pause" },
  { what: "Long work", now: "Runs while the person waits", then: "A queue with its own workers for briefings, plans and scoring", solves: "One storm no longer slows down every question" },
  { what: "Waiting for Claude", now: "One worker thread for each question", then: "Asynchronous calls, which wait without a thread", solves: "The cap on questions at the same moment" },
  { what: "Claude is busy or down", now: "One retry, then found passages without a written answer", then: "Wait as long as Claude asks, retry with growing pauses, then a second model, then found passages", solves: "Short faults that people should not notice" },
];

export function Production({ o }: { o: Overview }) {
  const plan = o.others.plans.find((p) => p.id === "standard")!;
  const tier = (t: Tier) => ({ id: t.name, cells: [t.name, fmtNum(t.requests), fmtNum(t.input), fmtNum(t.output), `$${fmtNum(t.month_usd)}`] });
  return (
    <Stack>
      <ol className="space-y-4">{CHANGES.map((c, i) => (
        <li key={c.what} className="grid grid-cols-[1.5rem_minmax(0,1fr)] text-sm"><span className="font-semibold tabular-nums text-foreground">{i + 1}.</span>
          <div><p className="font-semibold text-foreground">{c.what}</p><p className="text-foreground">Today: {c.now}.</p><p className="text-foreground">Then: {c.then}.</p><p className="text-foreground">Solves: {c.solves}.</p></div></li>))}</ol>
      <P>The order matters. The first step costs ${plan.usd} a month and changes no design. Copies come fourth, because two servers with separate memory would give different answers about budgets, limits and approvals.</P>
      <div>
        <Head>What Claude allows, for each model and minute</Head>
        <Table numbers head={["Tier", "Requests", "Tokens read", "Tokens written", "Most in a month"]} rows={o.others.claude.map(tier)} />
        <p className="mt-2 text-sm text-foreground">For Sonnet 5.5 and Haiku 5.5, read on {o.others.checked}. Tokens read from the prompt cache do not count. A sudden jump in use can be refused even below these limits. <Out href={o.others.claude_source}>Source</Out></p>
      </div>
      <P>The other changes for a real utility, such as sign-in and roles, are in the <To href="/architecture">architecture diagram</To> under “What changes in production”.</P>
    </Stack>
  );
}

export function MonthStep({ o }: { o: Overview }) {
  const [people, setPeople] = useState(100), [questions, setQuestions] = useState(10), [kept, setKept] = useState(0), [briefings, setBriefings] = useState(20), [plans, setPlans] = useState(20), [plan, setPlan] = useState("standard");
  const m = month(o, { people, questions, kept, briefings, plans, plan: o.others.plans.find((p) => p.id === plan)! });
  const money = (v: number) => `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return (
    <Stack>
      <div>
        <Head>By hand, in four lines</Head>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground">
          <li>People × questions a day × {WORKDAYS} working days. 100 people with 10 questions ask 22,000.</li>
          <li>One question costs a bit less than 2 cents. 22,000 × 2 cents is $440.</li>
          <li>Add the runs. 40 briefings and plans at 3 to 4 cents are under $2.</li>
          <li>Add the server. $25 for one processor. The month costs about $465, and Claude is almost all of it.</li>
        </ol>
      </div>
      <div className="grid grid-cols-1 gap-4 @mid:grid-cols-2">
        <Slider label="People" value={people} min={10} max={1000} step={10} onChange={setPeople} />
        <Slider label="Questions per person and day" value={questions} min={1} max={50} onChange={setQuestions} />
        <Slider label="Answered from the cache" value={kept} shown={`${kept}%`} min={0} max={90} step={5} onChange={setKept} />
        <Slider label="Briefings a month" value={briefings} min={0} max={500} step={10} onChange={setBriefings} />
        <Slider label="Planner runs a month" value={plans} min={0} max={500} step={10} onChange={setPlans} />
        <Menu label="Server" value={plan} onChange={setPlan} options={o.others.plans.map((p) => ({ id: p.id, label: `${p.name}, $${p.usd} a month` }))} />
      </div>
      <div>
        <Head right={<WorkedOut />}>One month: {money(m.total)}</Head>
        <Table numbers head={["", "Sum", "Cost"]} rows={[...m.rows.map((r) => ({ id: r.id, cells: [r.label, r.sum, money(r.usd)] })), { id: "all", strong: true, cells: ["Together", "", money(m.total)] }]} />
      </div>
      <P>Not included: a database, a cache server, logs, traffic and people’s work. Server prices are from <Out href={o.others.plans_source}>Render</Out>, read on {o.others.checked}. Today’s budget of {usd(o.limits.daily_usd, 2)} a day would have to be raised for most of these settings.</P>
    </Stack>
  );
}

export function Unknown({ o }: { o: Overview }) {
  const mb = o.now.memory_bytes, free = o.others.plans[0];
  return (
    <Stack>
      <Table head={["Not known, or not built", "Why it matters", "How to find out"]} rows={[
        { id: "render", cells: [<b key="b">The live server was never tested with a crowd</b>, "It is one small server, and a test could stop it for visitors", "The same test on a second server of the same size"] },
        { id: "haiku", cells: [<b key="b">Haiku has not been tried for writing answers</b>, "It would be the largest saving", "Run the test set with it and compare the scores"] },
        { id: "hits", cells: [<b key="b">Nobody knows how often real questions repeat</b>, "The saving from kept answers depends on it", "Count hits over a week of real use"] },
        { id: "model", cells: [<b key="b">There is no second model to fall back on</b>, "When Claude cannot be reached, people get passages and no written answer", "Build it, and test its answers like the first one’s"] },
        { id: "small", cells: [<b key="b">The timings are few</b>, `${o.recorded.questions.length} questions and one briefing, on one day`, "Record every run’s time and look at a week"] },
      ]} />
      {mb !== null && <div><Head right={<Live />}>Memory in use now</Head><P><B>{fmtNum(mb / 1e6)} MB</B> of {free.memory_mb} MB. This is the program’s own count. The host’s count is usually lower, because it leaves out files that are shared.</P></div>}
      <P>The saved tests can be repeated with <code className="font-mono text-[0.92em] text-foreground [overflow-wrap:anywhere]">python -m inside.cost_experiments</code>. They need no Claude key and cost nothing.</P>
    </Stack>
  );
}
