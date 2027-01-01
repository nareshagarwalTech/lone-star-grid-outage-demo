"use client";

// Steps 1 to 6: from the question to a table that is safe to learn from.

import Link from "next/link";
import { useState } from "react";
import { ErrorBox, Refreshing, Skeleton } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import { training, type Overview, type TrainingRow } from "@/lib/insideTraining";
import { Code, Facts, Mono, Pick, Records, useLoad } from "../parts";
import { B, COLOR, Head, Kept, Live, P, Stack, Table, pct } from "./shared";

export type Choice = { segment: string; yes: boolean };
type RowProps = { o: Overview; segments: string[]; choice: Choice; onChoice: (c: Choice) => void };

export function Short({ o, steps }: { o: Overview; steps: { id: string; label: string }[] }) {
  const c = o.counts, t = o.results.trees;
  const says: Record<string, string> = {
    question: "Will this line have an outage in the next 72 hours?",
    row: `${o.facts.length} facts about one line on one day, and the answer.`,
    rare: `${fmtNum(c.yes)} of ${fmtNum(c.rows)} rows say yes.`,
    split: `Learn from days before ${o.cut_day}, check on the days after.`,
    leakage: "Nothing that was unknown on the day may be used.",
    tree: "Try every question on every fact, and keep the best one.",
    boosting: `${o.settings.n_estimators} small trees, each correcting the ones before.`,
    settings: `Chosen by hand. ${o.saved.settings.length - 1} other versions were measured.`,
    calibration: "Turn a raw score into a real chance.",
    results: `In the held-back storm, ${pct(t.precision_at_capacity, 0)} of the 96 lines picked for crews had an outage. With each of the three storms left out in turn, it was ${pct(Math.min(...o.storms.map((s) => s.precision_at_capacity)), 0)} to ${pct(Math.max(...o.storms.map((s) => s.precision_at_capacity)), 0)}.`,
    baseline: "A simpler model does nearly as well at ordering the lines of one day.",
    threshold: "From 25%, a line is flagged for a patrol.",
    reasons: "Every score splits into the push of each fact.",
    release: `Saved with a number. A person puts it into use.`,
    drift: "Watch whether today still looks like the past.",
    limits: "What this training does not do.",
  };
  return (
    <ol className="grid gap-x-8 @wide:grid-cols-2">{steps.filter((s) => says[s.id]).map((s) => (
      <li key={s.id} className="border-t border-border py-2.5 text-sm">
        <Link href={`/inside?layer=training&step=${s.id}`} scroll={false} className="font-semibold text-info underline">{s.label}</Link>
        <span className="block text-foreground">{says[s.id]}</span>
      </li>))}
    </ol>
  );
}

function OneRow({ segments, choice, onChoice, children }: Omit<RowProps, "o"> & { children: (r: TrainingRow) => React.ReactNode }) {
  const { data, loading, err, retry } = useLoad(() => training.row(choice.segment, choice.yes), `${choice.segment}|${choice.yes}`);
  return (
    <Stack>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap gap-4">
          <Pick label="Power line" value={choice.segment} onChange={(segment) => onChoice({ ...choice, segment })} options={segments.map((s) => ({ id: s, label: s }))} />
          <Pick label="A day when the answer was" value={choice.yes ? "yes" : "no"} onChange={(v) => onChoice({ ...choice, yes: v === "yes" })} options={[{ id: "yes", label: "Yes" }, { id: "no", label: "No" }]} />
        </div>
        <Live />
      </div>
      {err ? <ErrorBox error={err} onRetry={retry} /> : !data ? <Skeleton className="h-64" label="Reading the training table…" /> : <Refreshing active={loading}><Stack>{children(data)}</Stack></Refreshing>}
    </Stack>
  );
}

export function Question(p: RowProps) {
  return (
    <OneRow {...p}>{(r) => (
      <>
        <div>
          <Head>One example: {r.segment_id} on {r.day}</Head>
          <div className="grid grid-cols-[3fr_2fr] gap-0.5 text-sm">
            <div className="rounded-l-lg bg-muted p-3 text-foreground"><b className="block text-foreground">Before {r.day}</b>What was known. The facts come from here.</div>
            <div className="rounded-r-lg bg-foreground p-3 text-background"><b className="block text-background">{r.day} to {r.last_day}</b>What happened next. The answer comes from here.</div>
          </div>
        </div>
        <Facts items={[["Answer (label)", r.label ? "1, yes" : "0, no"], ["Outages in those 3 days", fmtNum(r.outages_after.length)], ["Storm", r.storm ?? "None"]]} />
        <div><Head>Outage records from {r.day} to {r.last_day}</Head><Records rows={r.outages_after} none="None, so the answer is no." /></div>
      </>)}
    </OneRow>
  );
}

export function RowStep(p: RowProps) {
  const [all, setAll] = useState(false);
  return (
    <OneRow {...p}>{(r) => (
      <>
        <ul>{r.facts.map((f) => (
          <li key={f.id} className="border-t border-border py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm"><b className="text-foreground">{f.label}</b><span className="text-foreground">In the table <B>{f.stored}</B>, worked out again <B>{f.again}</B></span></div>
            <p className="mb-2 mt-0.5 text-sm text-foreground">{f.how}.{f.count > f.records.length ? ` The newest ${f.records.length} of ${f.count}:` : ""}</p>
            <Records rows={f.records} none="No records, so the value is 0 or the default." />
          </li>))}
        </ul>
        <P>The strongest gust measured on those three days was <B>{r.measured_gust} mph</B>. The model never sees it. It gets the forecast, because a forecast is all there is when a real decision is made.</P>
        <div>
          <button onClick={() => setAll((v) => !v)} aria-expanded={all} className="py-1 text-sm text-info underline">{all ? "Hide the rules" : `Show the rule for each of the ${p.o.facts.length} facts`}</button>
          {all && <dl className="mt-2 text-sm">{p.o.facts.map((f) => <div key={f.id} className="grid gap-x-4 border-t border-border py-1.5 @mid:grid-cols-2"><dt className="text-foreground">{f.label}</dt><dd className="text-foreground">{f.rule}</dd></div>)}</dl>}
        </div>
      </>)}
    </OneRow>
  );
}

export function Rare({ o }: { o: Overview }) {
  const c = o.counts, no = c.rows - c.yes;
  const quietDays = c.days - c.storm_days;
  return (
    <Stack>
      <div>
        <Head right={<Live />}>From every line and day to the training table</Head>
        <Table head={["Rows", "Kept", "Say yes"]} rows={[
          { id: "all", cells: [`Every line on the ${c.days} days used (${fmtNum(c.lines)} × ${c.days})`, fmtNum(o.possible), ""] },
          { id: "storm", cells: [`${c.storm_days} storm days: keep every row`, fmtNum(c.storm_rows), fmtNum(c.storm_yes)] },
          { id: "yes", cells: [`${quietDays} quiet days: keep every “yes”`, fmtNum(c.quiet_rows - c.quiet_no), fmtNum(c.yes - c.storm_yes)] },
          { id: "no", cells: [`${quietDays} quiet days: keep ${pct(o.sample_rate, 0)} of the “no” rows, at random`, fmtNum(c.quiet_no), "0"] },
          { id: "total", cells: ["Training table", fmtNum(c.rows), fmtNum(c.yes)] },
        ]} strong="total" />
        <p className="mt-2 text-sm text-foreground">Quiet days are taken every {o.cadence} days, starting after the first {o.history_days} days so that every fact has some history.</p>
      </div>
      <div>
        <Head>Why accuracy would mislead</Head>
        <P>In the real mix, only <B>{pct(o.counts.real_rate)}</B> of rows say yes. A model that always says “no outage” would be right <B>{pct(1 - o.counts.real_rate)}</B> of the time and find nothing.</P>
      </div>
      <div>
        <Head>Two weights, for two different problems</Head>
        <Table head={["Weight", "How it is worked out", "Value", "Used when"]} rows={[
          { id: "a", cells: ["Each “yes” row", `${fmtNum(c.learned - c.learned_yes)} no ÷ ${fmtNum(c.learned_yes)} yes, among the learning rows`, o.settings.scale_pos_weight.toFixed(2), "Growing trees"] },
          { id: "b", cells: ["Each quiet “no” row", `1 ÷ ${o.sample_rate}, to stand for the rows left out`, (1 / o.sample_rate).toFixed(2), "Calibrating and measuring"] },
        ]} />
        <p className="mt-2 max-w-[70ch] text-sm text-foreground">The trees do not get the second weight, so their raw scores run too high. The calibration step corrects that.</p>
      </div>
      <P>The table has {fmtNum(c.yes)} yes and {fmtNum(no)} no rows. Neighbouring days of a storm can share the same outage, so it holds fewer separate outages than yes rows.</P>
    </Stack>
  );
}

export function Split({ o }: { o: Overview }) {
  const c = o.counts, max = Math.max(...o.days.map((d) => d.rows));
  const [at, setAt] = useState<number | null>(null);
  const shown = o.days.find((d) => d.day_idx === at);
  const cutAt = o.days.findIndex((d) => d.day_idx === o.cut);
  const span = c.lines;
  return (
    <Stack>
      <div>
        <Head right={<Live />}>Every day in the table, oldest first</Head>
        <ul className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-foreground">
          <li className="flex items-center gap-2"><span aria-hidden className="h-3 w-3 rounded-sm" style={{ background: COLOR.learned }} />Used to learn</li>
          <li className="flex items-center gap-2"><span aria-hidden className="h-3 w-3 rounded-sm" style={{ background: COLOR.held }} />Held back</li>
          <li className="text-foreground">Tall bars are storm days, when every line is kept</li>
        </ul>
        <div role="img" aria-label={`${cutAt} days used to learn, then ${o.days.length - cutAt} days held back from ${o.cut_day}`} className="flex h-32 items-end gap-px rounded bg-muted" onPointerLeave={() => setAt(null)}>
          {o.days.map((d, i) => <div key={d.day_idx} onPointerEnter={() => setAt(d.day_idx)} onPointerDown={() => setAt(d.day_idx)} className={`flex h-full min-w-0 flex-1 items-end ${d.day_idx === at ? "bg-border" : ""}`}><div className="w-full" style={{ height: `${(d.rows / max) * 100}%`, background: i < cutAt ? COLOR.learned : COLOR.held }} /></div>)}
        </div>
        <div className="mt-1 flex justify-between text-xs text-muted-foreground"><span>{o.days[0].day}</span><span>{o.days[o.days.length - 1].day}</span></div>
        <p className="mt-1 min-h-10 text-sm tabular-nums text-foreground">{shown ? <>{shown.day}{shown.storm ? `, storm ${shown.storm}` : ""}: <B>{fmtNum(shown.rows)}</B> rows, <B>{fmtNum(shown.yes)}</B> yes</> : "Point at a day to read it."}</p>
      </div>
      <Table head={["Part", "Days", "Rows", "Say yes", "Storms"]} rows={[
        { id: "l", cells: [`Learn: before ${o.cut_day}`, cutAt, fmtNum(c.learned), fmtNum(c.learned_yes), [...new Set(o.days.slice(0, cutAt).map((d) => d.storm).filter(Boolean))].join(", ")] },
        { id: "h", cells: [`Hold back: from ${o.cut_day}`, o.days.length - cutAt, fmtNum(c.held), fmtNum(c.held_yes), [...new Set(o.days.slice(cutAt).map((d) => d.storm).filter(Boolean))].join(", ")] },
      ]} />
      {c.last_learned + 3 <= o.cut && <P>The last learning day looks 3 days ahead, and those 3 days end before the first held-back day begins. So no answer is on both sides.</P>}
      <div>
        <Head right={<Live />}>A second test: leave out a whole storm</Head>
        <P>The model is trained again without one storm and without the 3 days on each side of it, then tested on that storm. This is done for each of the {o.storms.length} storms.</P>
        <div className="mt-3"><Table head={["Storm left out", "Rows", "Say yes", "Picked 96, had an outage", "PR-AUC"]} rows={o.storms.map((s) => ({ id: s.storm_id, cells: [s.storm_id, fmtNum(s.n), pct(s.positives / s.n), pct(s.precision_at_capacity), s.pr_auc.toFixed(3)] }))} /></div>
        <p className="mt-2 text-sm text-foreground">Each storm day has {fmtNum(span)} rows. PR-AUC is one score for the whole order of the list: 1 means every line with an outage came first, and picking at random scores the “say yes” column. The Results step explains it.</p>
      </div>
    </Stack>
  );
}

const CHEAT = {
  past_only: ["Learn only from earlier days", "The honest way"],
  same_days: ["Also learn from other lines on the tested days", "A random split does this. The model learns how bad each day was"],
  honest: ["The 26 facts", "The honest way"],
  flickers_after: ["Add the flickers of the 3 days after", "Unknown on the day"],
  gasps_after: ["Add the meters’ “power lost” signals of the 3 days after", "This is the answer in another form"],
} as const;

export function Leakage({ o }: { o: Overview }) {
  const of = (id: keyof typeof CHEAT) => ({ id, cells: [<span key="n">{CHEAT[id][0]}<span className="block text-xs font-normal text-muted-foreground">{CHEAT[id][1]}</span></span>, o.saved.cheating.find((c) => c.id === id)!.held_back.toFixed(3)] });
  return (
    <Stack>
      <div>
        <Head right={<Kept o={o} />}>What breaking the rule does to the score</Head>
        <P>Each version was trained for real. A higher number looks better (PR-AUC, a score for how well the lines are ordered, 1 is perfect), but only the honest ones would hold up on a new day.</P>
        <div className="mt-3 grid gap-4 @wide:grid-cols-2">
          <Table head={["Which days", "Score"]} rows={[of("past_only"), of("same_days")]} strong="past_only" />
          <Table head={["Which facts", "Score"]} rows={[of("honest"), of("flickers_after"), of("gasps_after")]} strong="honest" />
        </div>
        <p className="mt-2 text-sm text-foreground">The left table uses a random half of the held-back rows for the test, so its honest score differs from the right one.</p>
      </div>
      <div>
        <Head right={<Live />}>What prevents it here</Head>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-foreground">
          <li>Every count ends the day before the row’s day.</li>
          <li>Weather comes only from the forecast issued that day. Scoring stops if a measured value gets in. This is what it says when one is added now:</li>
        </ul>
        <div className="mt-2"><Code>{o.guard ?? "The check did not stop it."}</Code></div>
        <p className="mt-2 text-sm text-foreground">An automatic test also changes every flicker and outage from a chosen day on, and confirms that no fact for that day moves.</p>
      </div>
      <div>
        <Head right={<Live />}>What it does not prevent</Head>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-foreground">
          <li><b className="text-foreground">Facts without history.</b> Condition score, loading and canopy density have one stored value per line, so old rows carry today’s value. In the invented data these never change. Real ones would.</li>
          <li><b className="text-foreground">Late records.</b> Facts go by the day something happened, not the day the record arrived. On the app’s current day, {o.late_inspections} pole inspections are counted that had not arrived yet.</li>
        </ul>
      </div>
      <P>The first can be fixed by keeping each value’s dates, the second by using the arrival date. The <Link href="/inside?layer=data" className="text-info underline">Outage data</Link> layer shows both dates for a record, in columns such as <Mono>start_ts</Mono> and <Mono>ingested_at</Mono>.</P>
    </Stack>
  );
}
