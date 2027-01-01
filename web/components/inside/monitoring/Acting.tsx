"use client";

// Steps 9 to 12: whether a retrain helps, the way from an alarm to a new model and back, the AI side, and the gaps.

import Link from "next/link";
import { useState } from "react";
import { api, fmtNum, fmtUsd } from "@/lib/api";
import { answersNeeded, byDay, type Overview, type RepairId } from "@/lib/insideMonitoring";
import { B, Head, Live, Loaded, P, Stack, Table, Yes, pct } from "../evaluation/shared";
import { Mono, Pick } from "../parts";
import { Replayed, longDay, n1 } from "./shared";

const REPAIR: Record<RepairId, [string, string]> = {
  keep: ["Keep the model", "Nothing changes"], recalibrate: ["New calibration only", "Same trees, new table from score to chance"],
  app_way: ["Retrain as the app does", "Trees learn the older 80% of days, the newest 20% test them"], all_days: ["Retrain on all days", "Trees also learn the newest days"],
  recent: ["Retrain on the days since the fault", "Everything older is forgotten"],
};
export function Repair({ o }: { o: Overview }) {
  const r = o.saved.repair, m = (id: RepairId) => r.models.find((x) => x.id === id)!;
  return (
    <Stack>
      <P>The bad cable from the earlier step started on {longDay(r.fault_from)}. Five weeks later, on {longDay(r.from)}, five answers were tried and tested on the {r.days} days after that. In those days {n1(r.real_under)} underground lines a day had an outage, and {n1(r.real)} lines in total.</P>
      <div>
        <Head right={<Replayed o={o} />}>Which one learns the new cause?</Head>
        <Table numbers={3} head={["What was done", "Underground lines expected", "Outages among the 96 riskiest lines, per day", "The same in the last storm"]} rows={r.models.map((x) => ({ id: x.id, cells: [<span key="n"><b>{REPAIR[x.id][0]}</b><span className="block text-foreground">{REPAIR[x.id][1]}</span></span>, n1(x.expected_under), n1(x.hits), x.storm_hits === null ? "No fair test" : n1(x.storm_hits)] }))} />
        <p className="mt-2 max-w-[70ch] text-sm text-foreground">Wanted in the first column: {n1(r.real_under)}. The middle three learned from days around the last storm, so testing them on it would not be fair.</p>
      </div>
      <ul className="max-w-[70ch] list-disc space-y-2 pl-5 text-sm leading-relaxed text-foreground">
        <li><b>The app’s own retrain comes too early to help.</b> It keeps the newest fifth of the days for the test, so its trees stop learning on {longDay(r.trees_learned_until)}, before the fault began.</li>
        <li><b>All days are not enough either.</b> Five weeks of the new world drown in the older days: {n1(m("all_days").expected_under)} lines expected.</li>
        <li><b>Only recent days teach it the cable, and it forgets storms.</b> It expects {n1(m("recent").expected_under)} lines. In the last storm, only {n1(m("recent").storm_hits!)} of its 96 picks had an outage, against {n1(m("keep").storm_hits!)} for the model in use.</li>
      </ul>
      <P>A better answer here is not a retrain. Find the bad batch, inspect those lines, and send crews by a temporary rule. Then give the model a fact it can use, such as the cable’s batch, and train it with old and new days. This was not tested here.</P>
    </Stack>
  );
}

export function Path({ o }: { o: Overview }) {
  const r = o.saved.repair, ages = o.saved.ages, newest = ages[ages.length - 1], old = ages[1];
  const steps: [string, string, React.ReactNode][] = [
    ["An alarm rings", "Is the data right? Compare with a second source, look at missing values, units and yesterday.", "The drift page gives advice. Nobody is notified."],
    ["Repair the feed first", "If the data is wrong, stop here. Use the no-weather model until it is right again.", "The switch happens by itself when the weather feed is blank, but not when it is wrong."],
    ["Find what changed", "Look at results by zone, kind of line and kind of day.", "Not built. The replay on this page did it once."],
    ["Train a new model", "Include enough of the new days, and still keep storms.", <Link key="l" href="/model-lab" className="text-info underline">Started by a person in Model Lab</Link>],
    ["Compare it with the model in use", "The same days, and both kinds of day.", "Built. A model that is clearly worse is refused."],
    ["A person decides", "Someone who can say what a wrong answer costs.", "Built. A new model waits until a person makes it active."],
    ["Watch it", "For the first days, run old and new side by side.", "Not built. The new model scores all lines at once."],
    ["Go back if needed", "One click, and a note that says why.", "Built in Model Lab. The audit log keeps the change, but asks for no reason."],
  ];
  return (
    <Stack>
      <ol>{steps.map(([name, what, here], i) => (
        <li key={name} className="grid gap-x-6 gap-y-1 border-t border-border py-3 text-sm @wide:grid-cols-[14rem_1fr_1fr]"><b className="text-foreground">{i + 1}. {name}</b><span className="text-foreground">{what}</span><span className="text-foreground"><b className="text-foreground">In the app: </b>{here}</span></li>))}
      </ol>
      <div>
        <Head right={<Replayed o={o} />}>The gate, tried on the retrain after the bad cable</Head>
        <Table numbers={3} head={["Check", "New model", "Model in use", "Limit"]} rows={r.gate.checks.map((c) => ({ id: c.name, cells: [<span key="n">{c.name} <Yes ok={c.passed} yes="passed" no="failed" /></span>, c.new.toFixed(4), c.active.toFixed(4), c.limit.toFixed(4)] }))} />
        <p className="mt-2 max-w-[70ch] text-sm leading-relaxed text-foreground">{r.gate.passed ? "It would be allowed." : "It is refused, and that is right: it had not learned the fault and is a little worse otherwise."} The model in use has an advantage here, because it already learned from some of these test days. {r.gate.passed ? "" : "A refusal also means that the old model keeps running, with the fault still there."}</p>
      </div>
      <div>
        <Head right={<Replayed o={o} />}>Would a retrain every few months help?</Head>
        <Table numbers={3} head={["Stopped learning on", "Rows", "Score on ordinary days (PR-AUC)", "Score on storm days (PR-AUC)"]} rows={ages.map((a) => ({ id: a.learned_until, strong: a === newest, cells: [longDay(a.learned_until), fmtNum(a.rows), a.quiet.toFixed(3), a.storm.toFixed(3)] }))} />
        <p className="mt-2 max-w-[70ch] text-sm leading-relaxed text-foreground">All four were tested on the same later days. A model almost seven months older does as well: {old.storm.toFixed(3)} against {newest.storm.toFixed(3)}. In this invented world the causes never change by themselves, so age does no harm. On a real grid they do change, and this test would show how fast.</p>
      </div>
      <P>Going back to the old model repairs a bad release. It does not help when the world has changed, because the old model is just as wrong about that.</P>
    </Stack>
  );
}

const DROPS = [[0.95, 0.9], [0.95, 0.8], [0.9, 0.8]] as const;
export function AiSide({ o }: { o: Overview }) {
  const c = o.claude, [drop, setDrop] = useState("1"), [perDay, setPerDay] = useState("20");
  const [from, to] = DROPS[Number(drop)], need = answersNeeded(from, to), days = Math.ceil(need / Number(perDay)), same = c.now === c.tested;
  return (
    <Stack>
      <Table head={["What can get worse", "How it shows", "In the app"]} rows={[
        { id: "q", cells: [<b key="b">Answer quality</b>, "Fewer claims backed by the sources", "Every new Ask answer is judged. Totals only, no trend"] },
        { id: "r", cells: [<b key="b">Refusals</b>, "Refuses too much, or too little", "“I cannot answer” is counted. Questions stopped by a rule are not stored here"] },
        { id: "c", cells: [<b key="b">Cost</b>, "More tokens per answer", "Recorded for each answer, with one daily limit for all"] },
        { id: "s", cells: [<b key="b">Speed</b>, "Longer waits", "Recorded for each answer. No alarm"] },
        { id: "m", cells: [<b key="b">The Claude model</b>, "A new version answers differently", "The name is recorded with each answer. No test starts by itself"] },
        { id: "d", cells: [<b key="b">The questions</b>, "People ask about something new", "Not watched"] }]} />
      <div>
        <Head right={<Live />}>New answers, by day</Head>
        <Loaded id="ai" load={api.ragLive}>{(d) => (<>
          {d.answers.length ? <Table numbers={5} head={["Day (UTC)", "Answers", "Could not answer", "Claims backed", "Average cost", "Middle time"]} rows={byDay(d.answers).map((x) => ({ id: x.day, cells: [<span key="d">{longDay(x.day)}<span className="block"><Mono>{x.models.join(", ")}</Mono></span></span>, fmtNum(x.answers), `${x.declined} of ${x.scored}`, x.claims ? `${x.backed} of ${x.claims}` : "–", fmtUsd(x.usd), `${(x.ms / 1000).toFixed(1)} s`] }))} />
            : <P>No answers since the server last started. <Link href="/ask" className="text-info underline">Ask a question</Link>, and it appears here with its judgement.</P>}
          <p className="mt-2 max-w-[70ch] text-sm text-foreground">The newest {d.answers.length === 50 ? "50 answers are" : `${d.keep} answers are kept, and up to 50 are`} grouped here. A restart of this free server deletes them, so a long trend cannot form. A real system keeps them in a database. <Link href="/inside?layer=evaluation&step=live" scroll={false} className="text-info underline">How a new answer is judged</Link></p>
        </>)}</Loaded>
      </div>
      <div>
        <Head right={<Live />}>Is the model that answers the model that was tested?</Head>
        <Table head={["", "Model"]} rows={[{ id: "n", cells: ["Set to answer now", <Mono key="m">{c.now}</Mono>] }, { id: "t", cells: [`Tested on ${longDay(c.tested_on)}`, <Mono key="m">{c.tested}</Mono>] }, { id: "j", cells: ["Judge of the answers", <Mono key="m">{c.judge}</Mono>] }]} />
        <p className="mt-2 max-w-[70ch] text-sm leading-relaxed text-foreground">{same ? "The names match, so the recorded test scores belong to this model." : "The names differ, so the recorded test scores belong to another model. The test questions should be asked again."} After a change of the model, a prompt or the documents, ask the same test questions again and compare them one by one. If the judge changes, its scores cannot be compared with the old ones.</p>
      </div>
      <div>
        <Head>How soon would a drop be noticed?</Head>
        <div className="flex flex-wrap gap-4">
          <Pick label="Share of good answers falls" value={drop} onChange={setDrop} options={DROPS.map(([a, b], i) => ({ id: String(i), label: `from ${pct(a)} to ${pct(b)}` }))} />
          <Pick label="Answers per day" value={perDay} onChange={setPerDay} options={["5", "20", "100", "1000"].map((n) => ({ id: n, label: fmtNum(Number(n)) }))} />
        </div>
        <p className="mt-3 max-w-[70ch] text-sm leading-relaxed text-foreground" aria-live="polite">About <B>{fmtNum(need)}</B> answers before and as many after are needed, so <B>{fmtNum(days)} {days === 1 ? "day" : "days"}</B> after the change.</p>
        <p className="mt-2 max-w-[70ch] text-sm tabular-nums leading-relaxed text-foreground">Rule of thumb: 16 × middle × (1 − middle) ÷ drop². Here 16 × {((from + to) / 2).toFixed(3)} × {(1 - (from + to) / 2).toFixed(3)} ÷ {(from - to).toFixed(2)}² = {fmtNum(need)}. It finds a real drop 4 times in 5, with a false alarm 1 time in 20. With few answers, a fixed set of test questions finds a drop sooner.</p>
      </div>
    </Stack>
  );
}

export function Limits({ o }: { o: Overview }) {
  return (
    <Stack>
      <Table head={["What", "Watched?", "What is missing"]} rows={[
        { id: "blank", cells: ["A weather feed that is blank", <Yes key="y" ok />, "Nobody is told. The app switches models and shows it"] },
        { id: "rows", cells: ["Records that break a rule", <Yes key="y" ok />, "Counted at each rebuild. No limit that raises an alarm"] },
        { id: "facts", cells: ["Shifts in the facts and the scores", <Yes key="y" ok />, "Worked out when someone opens the page. No history, no season"] },
        { id: "wrong", cells: ["A feed that is wrong but not blank", <Yes key="y" ok={false} />, "A comparison with a second source and with yesterday"] },
        { id: "real", cells: ["Predictions against real outages", <Yes key="y" ok={false} />, "A daily job, three days late, that keeps its results"] },
        { id: "group", cells: ["Results by zone, line and kind of day", <Yes key="y" ok={false} />, "The same job, split into groups with enough lines"] },
        { id: "crew", cells: ["The effect of the crews", <Yes key="y" ok={false} />, "A line repaired in time has no outage and looks like a false alarm. Record what crews found"] },
        { id: "ai", cells: ["AI answers, one by one", <Yes key="y" ok />, "A trend, a limit and a place that survives a restart"] },
        { id: "alert", cells: ["Telling a person", <Yes key="y" ok={false} />, "One owner for each alarm, and a message to them"] }]} />
      <P>First to build: the daily comparison with real outages, split by kind of day. It would have shown the wrong number of expected outages in the first week. The Databricks version already goes part of the way. Its notebook 14 keeps each prediction next to its real outcome and measures both by week and by zone.</P>
      <P>All results on this page come from invented data and one replayed storm. They show how the checks behave, not how a real grid would.{o.saved_fits ? "" : " The app’s data has changed since the replay was saved."}</P>
    </Stack>
  );
}
