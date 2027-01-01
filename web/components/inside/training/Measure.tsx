"use client";

// Steps 10 to 13: from a raw score to a chance, how good the model is, against a simpler one, and where to act.

import { useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ErrorBox, Skeleton } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import { training, type Calibration, type Overview, type Ranking, type Thresholds } from "@/lib/insideTraining";
import { Facts, Pick, useLoad } from "../parts";
import { AXIS, B, COLOR, Head, Kept, Live, P, Stack, Table, pct } from "./shared";

function Loaded<T>({ load, id, children }: { load: () => Promise<T>; id: string; children: (d: T) => React.ReactNode }) {
  const { data, err, retry } = useLoad(load, id);
  return err ? <ErrorBox error={err} onRetry={retry} /> : !data ? <Skeleton className="h-64" label="Scoring the held-back rows…" /> : <>{children(data)}</>;
}

function Calibrated({ d }: { d: Calibration }) {
  const [at, setAt] = useState(90);
  const here = d.curve[at], g = d.groups.find((x) => here.raw >= x.from && here.raw < x.to) ?? d.groups[d.groups.length - 1];
  return (
    <Stack>
      <div>
        <Head right={<Live />}>Look up a raw score</Head>
        <label className="block text-sm text-foreground">Raw score from the trees: <B>{here.raw.toFixed(2)}</B><input type="range" min={0} max={100} value={at} onChange={(e) => setAt(Number(e.target.value))} className="mt-2 block w-full" /></label>
        <p className="mt-2 text-base text-foreground">The calibrated chance is <B>{pct(here.p)}</B> in strong wind and <B>{pct(Math.min(here.p, here.ordinary))}</B> on an ordinary day.</p>
        <div className="mt-3 h-64 w-full"><ResponsiveContainer width="100%" height="100%">
          <LineChart data={d.curve} margin={{ top: 8, right: 16, bottom: 20, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="raw" type="number" domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tick={AXIS} label={{ value: "Raw score", position: "insideBottom", offset: -12, ...AXIS }} />
            <YAxis width={48} domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tickFormatter={(v) => pct(v, 0)} tick={AXIS} />
            <Tooltip formatter={(v, name) => [pct(Number(v)), name]} labelFormatter={(v) => `Raw score ${Number(v).toFixed(2)}`} />
            <Line dataKey="p" name="In strong wind" stroke={COLOR.learned} strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line dataKey="ordinary" name="On an ordinary day" stroke={COLOR.held} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
            <ReferenceDot x={here.raw} y={here.p} r={5} fill="var(--foreground)" stroke="var(--background)" strokeWidth={2} />
          </LineChart>
        </ResponsiveContainer></div>
        <p className="mt-2 max-w-[70ch] text-sm text-foreground">The solid line is made from all held-back days. The dashed line is made only from days with a forecast below {d.ordinary_below} mph. Under {d.blend[0]} mph the dashed one counts, above {d.blend[1]} mph the solid one, and between them a mix. Where the dashed line is higher, the solid one is used, so that more wind never lowers a chance.</p>
      </div>
      <div>
        <Head right={<Live />}>Why two lines?</Head>
        <Table head={["Days", "Really happened", "Chance given with one line", "With two lines"]} rows={d.day_types.map((x) => ({ id: x.name, cells: [x.name, pct(x.base_rate), pct(x.mean_chance.one_table), <B key="b">{pct(x.mean_chance.in_use)}</B>] }))} />
        <p className="mt-2 max-w-[70ch] text-sm text-foreground">Most outages in these rows happen in storms, so one line read ordinary days as about twice too risky. The second line repairs that. Storm days were not changed, and there the chances given are still too low. Measured on days the lines had not seen.</p>
      </div>
      <div>
        <Head right={<Live />}>What the lookup is based on</Head>
        <P>Take the held-back rows with a raw score from {g.from.toFixed(1)} to {g.to.toFixed(1)}. The trees said {pct(g.said)} on average. An outage followed for {fmtNum(g.yes)} of {fmtNum(g.rows)} rows, which count as {fmtNum(g.counts_as)}, so the real rate is <B>{pct(g.happened)}</B>.</P>
        <div className="mt-3"><Table strong={String(g.from)} head={["Raw score", "Rows", "Count as", "Yes", "Trees said", "Really happened", "After calibration"]} rows={d.groups.map((x) => ({ id: String(x.from), cells: [`${x.from.toFixed(1)} to ${x.to.toFixed(1)}`, fmtNum(x.rows), fmtNum(x.counts_as), fmtNum(x.yes), pct(x.said), pct(x.happened), pct(x.calibrated)] }))} /></div>
        <p className="mt-2 max-w-[70ch] text-sm text-foreground">The real lookup is finer than these ten groups: isotonic regression finds {d.steps} levels that may only go up. In the same wind it changes the numbers and never the order of the lines. The app draws a straight line between levels. The last column is measured on days its lookup had not seen, so it does not match exactly.</p>
      </div>
      <div>
        <Head right={<Live />}>Did it help?</Head>
        <P>The Brier score is the average squared distance between the chance given and the answer. Lower is better.</P>
        <div className="mt-3"><Table strong="cal" head={["Chance used", "Brier score"]} rows={[
          { id: "raw", cells: ["The raw score", d.brier_raw.toFixed(4)] }, { id: "base", cells: ["The average rate for every row", d.brier_base.toFixed(4)] }, { id: "cal", cells: ["The calibrated chance", d.brier.toFixed(4)] }]} /></div>
        <p className="mt-2 max-w-[70ch] text-sm text-foreground">For this test the held-back days are cut into 5 blocks, and each block is calibrated by the other 4. Measured on the same rows that made the lookup, it would look better than it is: {d.brier_same_rows.toFixed(4)}.</p>
      </div>
    </Stack>
  );
}
export const CalibrationStep = () => <Loaded id="calibration" load={training.calibration}>{(d) => <Calibrated d={d} />}</Loaded>;

const Squares = ({ hits, label }: { hits: number[]; label: string }) => (
  <div role="img" aria-label={label} className="grid max-w-md grid-cols-[repeat(16,minmax(0,1fr))] gap-1">{hits.map((h, i) => <span key={i} className={`aspect-square rounded-sm ${h ? "bg-primary" : "bg-card ring-1 ring-inset ring-input"}`} />)}</div>
);
const count = (hits: number[]) => hits.reduce((a, b) => a + b, 0);

function Ranked({ d }: { d: Ranking }) {
  const [day, setDay] = useState(d.days[0].day);
  const x = d.days.find((v) => v.day === day)!, hits = count(x.raw);
  return (
    <div>
      <Head right={<Live />}>On a storm day: who gets a crew?</Head>
      <Pick label="Held-back storm day" value={day} onChange={setDay} options={d.days.map((v) => ({ id: v.day, label: v.day }))} />
      <p className="my-3 max-w-[70ch] text-sm text-foreground">Crews can visit {d.capacity} lines a day. The model picks the {d.capacity} highest scores out of {fmtNum(x.lines)}. <B>{hits}</B> of them had an outage within 72 hours, which is <B>{pct(hits / d.capacity)}</B>. Picking at random would give about {pct(x.outages / x.lines, 0)}.</p>
      <Squares hits={x.raw} label={`${hits} of ${d.capacity} picked lines had an outage`} />
      <p className="mt-2 text-sm text-foreground">One square per picked line, highest score first. Filled means an outage followed. {fmtNum(x.outages)} lines had one that day, so even a perfect list of {d.capacity} would miss {fmtNum(Math.max(0, x.outages - d.capacity))}.</p>
    </div>
  );
}

export function Results({ o }: { o: Overview }) {
  const t = o.results.trees, quiet = t.by_day_type?.find((d) => d.name === "Quiet days");
  return (
    <Stack>
      <Loaded id="ranking" load={training.ranking}>{(d) => <Ranked d={d} />}</Loaded>
      <div>
        <Head right={<Live />}>Storm days and quiet days are two different jobs</Head>
        <Table head={["Held-back days", "Days", "Rows", "Really had an outage", "PR-AUC"]} rows={(t.by_day_type ?? []).map((d) => ({ id: d.name, cells: [d.name, d.dates, fmtNum(d.rows), pct(d.base_rate), d.pr_auc.champion.toFixed(3)] }))} />
        <p className="mt-2 max-w-[70ch] text-sm text-foreground">PR-AUC asks: going down the list from the highest score, how many of the picks are real outages? Picking at random scores the real outage rate, so compare it with that column. On storm days the model is strong. {quiet && <>On quiet days it is {(quiet.pr_auc.champion / quiet.base_rate).toFixed(0)} times better than random picks, but outages are so rare then that most picks would still be wrong.</>}</p>
      </div>
      <div>
        <Head right={<Live />}>All held-back days together</Head>
        <Facts items={[[`PR-AUC (random is ${t.base_rate.toFixed(2)})`, t.pr_auc.toFixed(3)], ["ROC-AUC (random is 0.5)", t.roc_auc.toFixed(3)], ["Picked 96, had an outage", pct(t.precision_at_capacity)], ["Brier score", t.brier_score.toFixed(4)]]} />
        <p className="mt-3 max-w-[70ch] text-sm text-foreground">The third number is the average of the 5 storm days here, which belong to one storm. When each storm was left out in turn, it was {pct(Math.min(...o.storms.map((s) => s.precision_at_capacity)))} to {pct(Math.max(...o.storms.map((s) => s.precision_at_capacity)))}. ROC-AUC looks high partly because telling storm days from quiet days is easy.</p>
      </div>
    </Stack>
  );
}

const RIVAL = { trees: "LightGBM, 350 trees", logistic: "Logistic regression", gust: "Wind forecast alone" };
export function Baseline({ o }: { o: Overview }) {
  const [a, b] = [o.saved.rivals.find((r) => r.id === "trees")!, o.saved.rivals.find((r) => r.id === "logistic")!];
  return (
    <Stack>
      <div>
        <Head right={<Kept o={o} />}>Three ways to rank the same held-back rows</Head>
        <Table strong="trees" head={["Model", "All days, PR-AUC", "Storm days, PR-AUC", "Quiet days, PR-AUC", "Order within one day, ROC-AUC"]} rows={o.saved.rivals.map((r) => ({ id: r.id, cells: [RIVAL[r.id], r.held_back.toFixed(3), r.storm_days.toFixed(3), r.quiet_days.toFixed(3), r.within_day.toFixed(3)] }))} />
        <p className="mt-2 max-w-[70ch] text-sm text-foreground">Logistic regression gives each fact one fixed weight and adds them up. It cannot learn that a fact matters more in high wind unless someone adds that by hand.</p>
      </div>
      <Loaded id="ranking" load={training.ranking}>{(d) => (
        <div>
          <Head right={<Live />}>Of the {d.capacity} lines picked, how many had an outage</Head>
          <Table head={["Storm day", "LightGBM", "Logistic regression"]} rows={d.days.map((x) => ({ id: x.day, cells: [x.day, count(x.raw), count(x.logistic)] }))} />
        </div>)}
      </Loaded>
      <div>
        <Head>What this means</Head>
        <P>Over all days LightGBM is clearly ahead ({a.held_back.toFixed(3)} against {b.held_back.toFixed(3)}). It judges better how dangerous a day is as a whole. For the order of lines within one day the two are close ({a.within_day.toFixed(3)} against {b.within_day.toFixed(3)}). If crews only needed that order, the simpler model would do.</P>
      </div>
    </Stack>
  );
}

function Bar({ d }: { d: Thresholds }) {
  const [at, setAt] = useState(d.points.findIndex((p) => p.at === d.used));
  const p = d.points[at];
  return (
    <Stack>
      <div>
        <Head right={<Live />}>Move the bar</Head>
        <label className="block text-sm text-foreground">Flag a line from <B>{pct(p.at, 0)}</B>{p.at === d.used ? " (used in the app)" : ""}<input type="range" min={0} max={d.points.length - 1} value={at} onChange={(e) => setAt(Number(e.target.value))} className="mt-2 block w-full" /></label>
        <div className="mt-4"><Table head={[`Over ${d.days} held-back days`, "Outage followed", "No outage"]} rows={[
          { id: "f", cells: ["Flagged", <span key="h">{fmtNum(p.hit)} found</span>, <span key="f">{fmtNum(p.false)} false alarms</span>] }, { id: "n", cells: ["Not flagged", <span key="m">{fmtNum(p.missed)} missed</span>, "All the rest"] }]} /></div>
        <p className="mt-3 max-w-[70ch] text-sm tabular-nums text-foreground">Precision: {fmtNum(p.hit)} ÷ ({fmtNum(p.hit)} + {fmtNum(p.false)}) = <B>{pct(p.precision)}</B> of flagged lines had an outage.<br />Recall: {fmtNum(p.hit)} ÷ ({fmtNum(p.hit)} + {fmtNum(p.missed)}) = <B>{pct(p.recall)}</B> of outages were flagged.</p>
      </div>
      <Table strong={String(d.used)} head={["Flag from", "Precision", "Recall", "Lines flagged on a storm day", "On a quiet day"]} rows={d.points.map((x) => ({ id: String(x.at), cells: [pct(x.at, 0), pct(x.precision), pct(x.recall), fmtNum(x.storm_day), fmtNum(x.quiet_day, 1)] }))} />
      <P>The {pct(d.used, 0)} bar was set by hand. The model did not choose it. On a storm day it flags more lines than the {d.capacity} crews can visit, so the ranking decides who gets a crew. On quiet days the bar itself keeps the list short.</P>
      <P>A better way to set it would compare the cost of a wasted visit with the cost of a missed outage. The app has no such costs.</P>
    </Stack>
  );
}
export const Threshold = () => <Loaded id="thresholds" load={training.thresholds}>{(d) => <Bar d={d} />}</Loaded>;
