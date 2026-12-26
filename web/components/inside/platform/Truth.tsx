"use client";

// Steps 7 to 11: late records, the point-in-time join, changed columns, quality rules, history.

import { useState } from "react";
import type { Day } from "@/lib/insideData";
import { COLUMN_CASES, REASON, platform, type Overview } from "@/lib/insidePlatform";
import { Mono, Pick } from "../parts";
import { B, Beside, Go, Head, Kept, Live, Loaded, P, Stack, Table, chance, day, num, step } from "./shared";

const DAYS: { id: Day; label: string }[] = [{ id: "normal", label: "Normal day" }, { id: "alpha", label: "Storm Alpha" }, { id: "bravo", label: "Storm Bravo" }, { id: "charlie", label: "Storm Charlie" }];

export function LateStep({ o }: { o: Overview }) {
  const [on, setOn] = useState<Day>("alpha");
  return (
    <Stack>
      <Pick label="Weather to score with" value={on} onChange={setOn} options={DAYS} />
      <Loaded id={on} load={() => platform.late(on)}>{(d) => {
        const poles = d.records.filter((r) => r.kind === "pole"), outages = d.records.filter((r) => r.kind === "outage");
        const most = [...poles].sort((a, b) => Math.abs(b.chance_used - b.chance_known) - Math.abs(a.chance_used - a.chance_known))[0];
        return (
          <Stack>
            {most && <P>Example: <B>{most.segment_id}</B> had its poles inspected on {day(most.happened)}. The result arrived on {day(most.arrived)}. The app scores {day(o.today)} with the new value, {most.used}%, although only {most.known}% was known that day. That moves its outage chance from {chance(most.chance_known)} to <B>{chance(most.chance_used)}</B>.</P>}
            <div><Head right={<Live />}>{`${poles.length} pole inspections`}</Head>
              <Table strong={most?.segment_id} head={["Line", "Inspected", "Arrived", "Strength known then", "Strength used", "Chance as known then", "Chance shown"]}
                rows={poles.map((r) => ({ id: r.segment_id, cells: [r.segment_id, day(r.happened), day(r.arrived), `${r.known}%`, `${r.used}%`, chance(r.chance_known), chance(r.chance_used)] }))} />
              <div className="mt-2"><P>A line with no earlier inspection counts as 100% strong.</P></div></div>
            <div><Head right={<Live />}>{`${outages.length} outages arrived late as well`}</Head>
              <Table head={["Line", "Started", "Arrived", "Outages in 12 months, known then", "Used", "Chance as known then", "Chance shown"]}
                rows={outages.map((r) => ({ id: r.segment_id, cells: [r.segment_id, day(r.happened), day(r.arrived), r.known, r.used, chance(r.chance_known), chance(r.chance_used)] }))} /></div>
            <P>The same gap is listed in <Go to="/inside?layer=training&step=leakage">Model training</Go>. With only what was known, <B>{d.lines_changed}</B> of {num(o.lines)} lines get another chance, because an outage also counts for its neighbours. On the list of {d.capacity} lines for the crews, <B>{d.list_changed}</B> change.</P>
          </Stack>);
      }}</Loaded>
      <Beside id="late" />
    </Stack>
  );
}

const RULE = { happened: "By the day it happened (the app)", by_midnight: "By arrival, up to midnight", before_midnight: "By arrival, before midnight" };
export function Join({ o }: { o: Overview }) {
  const r = o.saved.arrival.rules, fair = r.find((x) => x.id === "by_midnight")!, feeds = o.arrivals.filter((f) => f.at_midnight);
  return (
    <Stack>
      <div><Head>Two dates on every record</Head>
        <Table head={["", "Question it answers", "Column"]} text={[1, 2]} rows={[
          { id: "h", cells: ["Happened", "When was it true?", <Mono key="a">inspection_date</Mono>] }, { id: "a", cells: ["Arrived", "When could we know it?", <Mono key="b">ingested_at</Mono>] }]} />
        <div className="mt-2"><P>A point-in-time join takes, for each row, the newest record from before that row’s day. To be fair, both dates have to be earlier. The app checks only the first.</P></div></div>
      <div><Head right={<Kept o={o} />}>The model trained again with each rule</Head>
        <Table strong="happened" head={["Which records count", "Training rows that change", "Score on held-back days", "Score on storms left out"]}
          rows={r.map((x) => ({ id: x.id, cells: [RULE[x.id], `${num(x.rows_changed)} of ${num(x.rows)}`, x.held_back.toFixed(3), x.storm_mean.toFixed(3)] }))} />
        <div className="mt-2"><P>The score is PR-AUC, where higher is better. The differences are about as small as those between two random seeds. The reason to fix this is correctness, not a better score.</P></div></div>
      <div><Head>Why midnight matters</Head>
        <P>The {feeds.filter((f) => f.at_midnight > 1).map((f) => f.feed.toLowerCase()).join(" and ")} for a day arrive exactly at the next midnight. “Before midnight” leaves them out, and every training row changes. “Up to midnight” keeps them, and {num(fair.rows_changed)} rows change.</P></div>
      <Beside id="join" />
    </Stack>
  );
}

const SEEN = { nothing: ["✓ Fine", "text-emerald-800"], stopped: ["✓ Stopped", "text-emerald-800"], missed: ["✗ Missed", "text-rose-800"] } as const;
export function Columns({ o }: { o: Overview }) {
  const c = o.saved.columns, before = c.find((x) => x.id === "as_agreed")!, long = c.find((x) => x.id === "in_seconds")!;
  return (
    <Stack>
      <div><Head right={<Kept o={o} />}>One change at a time in the outage feed</Head>
        <Table head={["What changed", "", "On this site", "Expected in Databricks"]} text={[1, 2, 3]} rows={c.filter((x) => COLUMN_CASES[x.id]).map((x) => {
          const k = COLUMN_CASES[x.id], [w, tone] = SEEN[k.seen];
          return { id: x.id, cells: [k.change, <b key="w" className={`whitespace-nowrap ${tone}`}>{w}</b>, k.result, k.there] };
        })} />
        <div className="mt-2"><P>This site’s column was measured with the app’s own cleaning code. The Databricks column comes from reading the code and was not run.</P></div></div>
      <P>The dangerous change is the one that still looks right. With durations 60 times too long, the usual outage goes from <B>{num(before.usual_minutes!)}</B> to <B>{num(long.usual_minutes!)}</B> minutes, and every rule passes.</P>
      <Beside id="columns" />
    </Stack>
  );
}

const NAMES: Record<string, string> = { bronze_ami_daily: "Smart meter totals", bronze_scada_events: "Breaker events", bronze_line_sensor_events: "Line sensor events", bronze_oms_outages: "Outages", bronze_lidar_survey: "Laser surveys", bronze_pole_inspections: "Pole inspections" };
export function Quality({ o }: { o: Overview }) {
  const lost = o.reconciled.reduce((a, r) => a + Math.abs(r.unexplained), 0);
  return (
    <Stack>
      <div><Head right={<Live />}>Every raw row is accounted for</Head>
        <Table head={["Feed", "Raw", "Clean", "Set aside", "Missing"]} rows={o.reconciled.map((r) => ({ id: r.raw_table, cells: [NAMES[r.raw_table], num(r.raw), num(r.clean), r.held, r.unexplained] }))} />
        <div className="mt-2"><P>{lost ? `${lost} rows are not accounted for.` : "Raw rows minus clean rows equals the rows set aside, in every feed."} In all, <B>{o.held}</B> of {num(o.rows.bronze)} raw rows are set aside.</P></div></div>
      <div><Head right={<Live />}>Why rows were set aside</Head>
        <Table head={["Feed", "Reason", "Rows"]} text={[1]} rows={o.rules.map((r) => ({ id: r.source_table + r.reason_code, cells: [NAMES[r.source_table], REASON[r.reason_code] ?? r.reason_code, r.rows] }))} />
        <div className="mt-2"><P>The bad rows were planted in the synthetic data, so the right answer is known. The rows themselves are on <Go to="/data-hub">Reliability Data Hub</Go>.</P></div></div>
      <Beside id="quality" />
    </Stack>
  );
}

const LOOK = ["2026-10-26", "2026-10-27", "2026-11-25", "2026-11-27", "2026-11-30"] as const;
export function History({ o }: { o: Overview }) {
  const h = o.saved.history, line = h.example[0].segment_id;
  const [at, setAt] = useState<(typeof LOOK)[number]>("2026-11-25");
  const end = `${at}T23:59:59`;
  const isTrue = h.example.filter((x) => x.change_ts <= end).at(-1)!, known = h.example.filter((x) => x.exported_at <= end).at(-1)!;
  return (
    <Stack>
      <div><Head right={<Kept o={o} />}>{`Every version of ${line}`}</Head>
        <Table head={["What happened", "Condition", "Loading", "True from", "Known from"]} rows={h.example.map((x) => ({ id: x.change_ts, cells: [{ INITIAL_LOAD: "First record", CONDITION_DOWNGRADE: "Condition got worse", LOAD_UPDATE: "Loading changed" }[x.change_type] ?? x.change_type, x.condition_score, `${x.loading_pct}%`, `${day(x.change_ts)}, ${x.change_ts.slice(0, 4)}`, `${day(x.exported_at)}, ${x.exported_at.slice(0, 4)}`] }))} />
        <div className="mt-2"><P>Condition goes from 1, good, to 5, poor.</P></div></div>
      <div><Pick label="Look back at the evening of" value={at} onChange={setAt} options={LOOK.map((id) => ({ id, label: day(id) }))} />
        <div className="mt-3" aria-live="polite"><Table head={["", "Condition", "Loading"]} rows={[
          { id: "t", cells: ["What was true", isTrue.condition_score, `${isTrue.loading_pct}%`] }, { id: "k", cells: ["What was known", known.condition_score, `${known.loading_pct}%`] }, { id: "n", cells: ["What a table without history says", h.example.at(-1)!.condition_score, `${h.example.at(-1)!.loading_pct}%`] }]} /></div></div>
      <P>This site’s model uses today’s condition for every past day. By this history, <B>{num(h.rows_wrong_condition)}</B> of {num(h.training_rows)} training rows carry a condition that was not true yet. The Databricks model features do the same. Only its reporting tables use the history.</P>
      <P>The history is made up of {num(h.changes)} changes, made by the code that lands the raw files in Databricks. This site doesn’t load it.</P>
      <Beside id="history" />
      <P>The effect of late records is in <Go to={step("join")}>the point-in-time join</Go>.</P>
    </Stack>
  );
}
