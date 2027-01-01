"use client";

import { useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, ErrorBox, LearnNote, Refreshing, RiskPill, Skeleton } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import { fmtBytes } from "@/lib/inside";
import { dataApi, type Day, type Lesson, type ModelFiles, type Score } from "@/lib/insideData";
import type { Band } from "@/lib/types";
import { Facts, Mono, Origin, Pick, Records, Sub, useLoad } from "./parts";

const LIVE = <Origin>Live from the server</Origin>;
const pct = (p: number) => `${(p * 100).toFixed(1)}%`;

function LessonView({ d }: { d: Lesson }) {
  const [all, setAll] = useState(false);
  return (
    <div className="space-y-5">
      <p className="text-sm text-foreground">On <b className="text-foreground">{d.day}</b>, these were the facts about <Mono>{d.segment_id}</Mono>. The question was whether it would have an outage from that day through {d.until}.</p>
      <Facts items={[["Answer (label)", d.label ? "1, yes" : "0, no"], ["Counts as", `${d.weight} ${d.weight === 1 ? "row" : "rows"}`], ["Storm", d.storm_id ?? "None"], ["Facts", fmtNum(d.facts.length)]]} />
      {d.outages.length > 0 && <div><Sub>The outage behind the “yes”</Sub><Records rows={d.outages} /></div>}
      <div>
        <Sub>The facts the trees see</Sub>
        <dl className="grid gap-x-6 @mid:grid-cols-2">{(all ? d.facts : d.facts.slice(0, 8)).map((f) => <div key={f.id} className="flex justify-between gap-3 border-t border-border py-1.5 text-sm"><dt className="text-foreground">{f.label}</dt><dd className="tabular-nums text-foreground">{f.value}</dd></div>)}</dl>
        <button onClick={() => setAll((v) => !v)} aria-expanded={all} className="mt-2 py-1 text-sm text-info underline">{all ? "Show fewer" : `Show all ${d.facts.length}`}</button>
      </div>
      <p className="text-sm text-foreground">The table has {fmtNum(d.table.rows)} rows from {fmtNum(d.table.days)} days, and {fmtNum(d.table.yes)} of them say yes. The trees learned from the {fmtNum(d.table.learned)} oldest rows. The newer rows were held back to calibrate and check the model.</p>
      <LearnNote title="Why some rows count more than once">Only 15% of quiet days without an outage are kept, to keep training small. Each one kept counts as 1 / 0.15 = 6.67 rows when the model is calibrated and measured, so the real balance of quiet days is restored. The trees themselves balance yes and no rows with one fixed weight.</LearnNote>
    </div>
  );
}

function Learned({ segment }: { segment: string }) {
  const [yes, setYes] = useState("yes");
  const { data: d, loading, err, retry } = useLoad(() => dataApi.lesson(segment, yes === "yes"), `${segment}|${yes}`);
  return (
    <>
      <Pick label="Show a row where the answer was" value={yes} onChange={setYes} options={[{ id: "yes", label: "Yes, an outage followed" }, { id: "no", label: "No outage followed" }]} />
      <div className="mt-4">{err ? <ErrorBox error={err} onRetry={retry} /> : !d ? <Skeleton className="h-64" label="Reading the training table…" /> : <Refreshing active={loading}><LessonView d={d} /></Refreshing>}</div>
    </>
  );
}

function Tree({ d }: { d: Score }) {
  return (
    <>
      <ol className="space-y-2">{d.path.map((s, i) => (
        <li key={i} className="grid grid-cols-[1.75rem_1fr] gap-x-2 rounded-lg bg-muted p-3 text-sm ring-1 ring-border">
          <span className="font-semibold tabular-nums text-muted-foreground">{i + 1}.</span>
          <span className="min-w-0"><b className="text-foreground">{s.fact}: {s.threshold} or less?</b><span className="block text-foreground">It is {s.value}, so <b>{s.yes ? "yes" : "no"}</b>. {fmtNum(s.rows)} training rows were asked this.</span></span>
        </li>))}
        <li className="rounded-lg bg-foreground p-3 text-sm text-background">The end of the path is worth <b className="tabular-nums">{d.points.toFixed(4)}</b> points.</li>
      </ol>
      <p className="mt-3 text-sm text-foreground">This tree has {d.leaves} possible ends.{d.tree === 1 ? " The first tree also carries the model’s starting value, which is why its points are so low." : ""}</p>
    </>
  );
}

function Sum({ d }: { d: Score }) {
  const rows = d.running.map((v, i) => ({ tree: i + 1, points: v }));
  return (
    <>
      <div className="h-56 w-full"><ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 8, right: 16, bottom: 20, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="tree" type="number" domain={[1, d.trees]} ticks={[1, Math.round(d.trees / 2), d.trees]} tick={{ fontSize: 12, fill: "var(--foreground)" }} label={{ value: "Trees added so far", position: "insideBottom", offset: -12, fontSize: 12, fill: "var(--foreground)" }} />
          <YAxis width={44} tick={{ fontSize: 12, fill: "var(--foreground)" }} />
          <Tooltip formatter={(v) => [Number(v).toFixed(4), "Points so far"]} labelFormatter={(n) => `After tree ${n}`} />
          <Line dataKey="points" stroke="var(--primary)" strokeWidth={2} dot={false} isAnimationActive={false} />
          <ReferenceDot x={d.tree} y={d.running[d.tree - 1]} r={5} fill="var(--foreground)" stroke="var(--background)" strokeWidth={2} />
        </LineChart>
      </ResponsiveContainer></div>
      <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-foreground">
        <li>The points of all {d.trees} trees add up to <b className="tabular-nums text-foreground">{d.total.toFixed(4)}</b>.</li>
        <li>1 / (1 + e<sup>−{d.total.toFixed(4)}</sup>) turns that into a raw score from 0 to 1: <b className="tabular-nums text-foreground">{d.raw_by_hand.toFixed(4)}</b>. LightGBM gives {d.raw.toFixed(4)}.</li>
        <li>The raw score runs too high, because the trees were taught to pay extra attention to outages. The calibrator looks up how often lines with this score really failed: <b className="tabular-nums text-foreground">{pct(d.probability)}</b> <RiskPill band={d.band as Band} /></li>
        <li>{pct(d.probability)} of {fmtNum(d.customers)} customers is <b className="tabular-nums text-foreground">{d.expected}</b> expected customers without power. The patrol plan ranks lines by this number.</li>
      </ol>
      {d.no_weather_in_use && <p className="mt-3 text-sm text-foreground">The weather feed is switched off right now, so the rest of the app is using the spare trees. This page always shows the main ones.</p>}
    </>
  );
}

export function Model() {
  const files = useLoad(dataApi.model, "model");
  if (files.err) return <ErrorBox error={files.err} onRetry={files.retry} />;
  if (!files.data) return <Skeleton className="h-72" label="Opening the model…" />;
  return <Opened f={files.data} />;
}

function Opened({ f }: { f: ModelFiles }) {
  const [segment, setSegment] = useState(f.example);
  const [day, setDay] = useState<Day>("normal");
  const [n, setN] = useState(1);
  const [dragged, setDragged] = useState(1);
  const release = () => setN(dragged); // one request per move, not one per step
  const { data: d, loading, err, retry } = useLoad(() => dataApi.score(segment, day, n), `${segment}|${day}|${n}`);
  const show = (body: (d: Score) => React.ReactNode) => (err ? <ErrorBox error={err} onRetry={retry} /> : !d ? <Skeleton className="h-56" label="Running the trees…" /> : <Refreshing active={loading} blockInput={false} label="Running the trees…">{body(d)}</Refreshing>);
  return (
    <div className="space-y-4">
      <Card title="Choose a power line and a day">
        <div className="flex flex-wrap gap-4">
          <Pick label="Power line" value={segment} onChange={setSegment} options={[...new Set([f.example, ...f.segments])].map((s) => ({ id: s, label: s }))} />
          <Pick label="Day" value={day} onChange={setDay} options={f.days.map((x) => ({ id: x.id, label: x.name }))} />
        </div>
      </Card>
      <Card title="1. A row it learned from" right={LIVE}><Learned segment={segment} /></Card>
      <Card title="2. One line through one tree" subtitle="A tree is a list of yes or no questions. The answers lead to one end, which gives points." right={LIVE}>
        <label className="mb-4 block text-sm text-foreground">Tree <b className="tabular-nums">{dragged}</b> of {f.trees}
          <input type="range" min={1} max={f.trees} value={dragged} onChange={(e) => setDragged(Number(e.target.value))} onPointerUp={release} onKeyUp={release} onBlur={release} className="mt-2 block w-full" />
        </label>
        {show((x) => <Tree d={x} />)}
      </Card>
      <Card title="3. All the trees, then a probability" right={LIVE}>{show((x) => <Sum d={x} />)}</Card>
      <Card title="4. The model’s files" subtitle={`Trained as ${f.run_id}`} right={LIVE}>
        <ul>{f.files.map((x) => <li key={x.name} className="grid gap-x-4 border-t border-border py-2 text-sm @mid:grid-cols-[14rem_1fr_auto]"><Mono>{x.name}</Mono><span className="text-foreground">{x.holds}</span><span className="tabular-nums text-foreground">{fmtBytes(x.bytes)}</span></li>)}</ul>
      </Card>
    </div>
  );
}
