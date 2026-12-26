"use client";

// Steps 1 to 6: the short version, what runs where, the three layers, loading again, batch and stream, waiting for late events.

import { useState } from "react";
import { platform, PAIRS, type Delivery, type Overview, type Reload, type Way } from "@/lib/insidePlatform";
import { Code, Facts, Mono, Pick } from "../parts";
import type { WalkStep } from "../Walk";
import { B, Beside, FromCode, Go, Head, Live, Loaded, One, P, Stack, Status, Table, clock, delay, num, step } from "./shared";

export function Short({ o, steps }: { o: Overview; steps: WalkStep[] }) {
  return (
    <Stack>
      <Facts items={[["Raw rows", num(o.rows.bronze)], ["Clean rows", num(o.rows.silver)], ["Rows set aside", num(o.held)], ["Rows ready for the model", num(o.rows.gold)]]} />
      <ol className="space-y-2 text-sm text-slate-800">
        {steps.slice(1).map((s, i) => <li key={s.id} className="grid grid-cols-[2rem_1fr]"><span className="tabular-nums text-slate-600">{i + 2}.</span><span className="min-w-0"><Go to={step(s.id)}>{s.title}</Go></span></li>)}
      </ol>
      <P>To follow one outage through every table, open <Go to="/inside?layer=data">Outage data</Go>.</P>
    </Stack>
  );
}

export function Map() {
  const n = (s: string) => PAIRS.filter((p) => p.state === s).length;
  return (
    <Stack>
      <Facts items={[["This site", "DuckDB, one file"], ["Databricks", "Not connected"], ["Ideas that ran there", `${n("ran")} of ${PAIRS.length}`], ["Runs took place", "Dec 12 to 14, 2026"]]} />
      <div><Head right={<FromCode />}>Idea by idea</Head>
        <ul className="rounded-lg px-4 ring-1 ring-slate-200 @mid:hidden">{PAIRS.map((p) => <One key={p.idea} p={p} link={p.step !== "map"} />)}</ul>
        <div className="hidden @mid:block"><Table head={["Idea", "On this site", "In the Databricks code", "Has it run?"]} text={[1, 2, 3]}
        rows={PAIRS.map((p) => ({ id: p.idea, cells: [p.step === "map" ? p.idea : <Go key="g" to={step(p.step)}>{p.idea}</Go>, p.here, p.there, <Status key="s" state={p.state} />] }))} /></div></div>
      <P>The search side is compared in <Go to="/inside?layer=ingestion">Document ingestion</Go>, part 5, and in <Go to="/inside?layer=vectors&step=here">Embeddings</Go>.</P>
    </Stack>
  );
}

export function Tiers({ o }: { o: Overview }) {
  const r = o.raw_or_clean;
  return (
    <Stack>
      <Table head={["Layer", "What it holds", "Why it exists", "Rows"]} text={[1, 2]} rows={[
        { id: "b", cells: ["Bronze", "Records as they arrived", "To load again, or to prove what was sent", num(o.rows.bronze)] },
        { id: "s", cells: ["Silver", "Checked records, one spelling each", "So that every user starts from the same facts", num(o.rows.silver)] },
        { id: "g", cells: ["Gold", "Facts per line and day", "So that the model and screens need no further work", num(o.rows.gold)] }]} />
      <div>
        <Head right={<Live />}>The same question, asked of Bronze and Silver</Head>
        <Table head={["Outages in the last 12 months", "Bronze", "Silver"]} rows={[
          { id: "all", cells: ["All lines", num(r.rows_raw), num(r.rows_clean)] },
          ...r.examples.map((x) => ({ id: x.segment_id, cells: [x.segment_id, x.raw, x.clean] })),
          { id: "c", cells: ["Different words for the cause", r.causes_raw, r.causes_clean] }]} />
        <div className="mt-2"><P>Bronze gives a wrong count for <B>{r.lines_wrong}</B> lines, and {r.lines_unknown} of those do not exist. One cause is spelled {r.spellings.length} ways: {r.spellings.map((s) => `“${s}”`).join(", ")}.</P></div>
      </div>
      <P>One outage, OMS-002262, is followed through all three layers in <Go to="/inside?layer=data">Outage data</Go>.</P>
      <Beside id="tiers" />
    </Stack>
  );
}

const WAY: Record<Way, string> = {
  append: "Add every row", exact: "Add, then remove exact copies (outages on this site)", replace: "Replace the whole table (tables on this site)",
  files: "Skip files already read (Databricks Bronze)", first: "Keep the first row per outage (Databricks Silver)", merge: "Update or add by outage number (Databricks Gold)",
};
const SENT: Record<Delivery, string> = { same: "The same file again", renamed: "The same file with a new name", corrected: "A corrected file", next: "The next file, one outage repeated" };
const word = (x: { extra: number; lost: number; old: number }) => [x.extra && `${x.extra} too many`, x.lost && `${x.lost} lost`, x.old && `${x.old} out of date`].filter(Boolean).join(", ");

function Lab({ d }: { d: Reload }) {
  const [way, setWay] = useState<Way>("append");
  const [sent, setSent] = useState<Delivery>("same");
  const got = d.grid[`${way}|${sent}`], bad = word(got);
  const row = (r: { outage_id: string; start_ts: string; end_ts: string; customers_affected: number }) => [r.outage_id, clock(r.start_ts), clock(r.end_ts), r.customers_affected];
  return (
    <Stack>
      <div className="flex flex-wrap gap-4">
        <Pick label="What arrives second" value={sent} onChange={setSent} options={(Object.keys(SENT) as Delivery[]).map((id) => ({ id, label: SENT[id] }))} />
        <Pick label="How it is loaded" value={way} onChange={setWay} options={(Object.keys(WAY) as Way[]).map((id) => ({ id, label: WAY[id] }))} />
      </div>
      <div className="grid grid-cols-1 gap-6 @2xl:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <div><Head>First file</Head><Table head={["Outage", "Start", "End", "Customers"]} rows={d.first.map((r, i) => ({ id: String(i), cells: row(r) }))} /></div>
          <div><Head>Second file</Head><Table head={["Outage", "Start", "End", "Customers"]} rows={d.second[sent].map((r, i) => ({ id: String(i), cells: row(r) }))} /></div>
        </div>
        <div className="min-w-0"><Head right={<Live />}>The table after both</Head>
          <p aria-live="polite" className={`mb-2 text-sm font-semibold ${bad ? "text-rose-800" : "text-emerald-800"}`}>{bad ? `✗ ${bad}` : "✓ Correct"}</p>
          <Table head={["Outage", "Start", "End", "Customers", "Problem"]} text={[4]} rows={got.rows.map((r, i) => ({ id: String(i), cells: [...row(r), r.problem === "twice" ? "Twice" : r.problem === "old" ? "Old version" : ""] }))} />
        </div>
      </div>
      <div><Head right={<Live />}>All combinations</Head>
        <Table strong={way} head={["How it is loaded", ...(Object.keys(SENT) as Delivery[]).map((s) => SENT[s])]} text={[1, 2, 3, 4]}
          rows={(Object.keys(WAY) as Way[]).map((w) => ({ id: w, cells: [WAY[w], ...(Object.keys(SENT) as Delivery[]).map((s) => { const b = word(d.grid[`${w}|${s}`]); return <span key={s} className={b ? "text-rose-800" : "text-emerald-800"}>{b ? `✗ ${b}` : "✓ Correct"}</span>; })] }))} /></div>
      <details className="text-sm"><summary className="cursor-pointer py-1 text-sky-800 underline">The SQL of the chosen way</summary><Code>{d.sql[way]}</Code></details>
    </Stack>
  );
}
export const Again = () => <Stack><Loaded id="reload" load={platform.reload} label="Loading the files in every way…">{(d) => <Lab d={d} />}</Loaded><Beside id="again" /></Stack>;

export function Batch({ o }: { o: Overview }) {
  return (
    <Stack>
      <div><Head right={<Live />}>How long each feed takes to arrive</Head>
        <Table head={["Feed", "Usual delay", "Longest delay", "Rows"]} rows={o.arrivals.map((f) => ({ id: f.table, cells: [f.feed, delay(f.usual_s), delay(f.longest_s), num(f.rows)] }))} /></div>
      <P>Only the first two feeds arrive within minutes, so only they would gain from a stream. The risk list looks 72 hours ahead and crews are planned once a day, so a daily load is enough for it.</P>
      <Table head={["", "Batch", "Stream"]} text={[1, 2]} rows={[
        { id: "f", cells: ["How fresh", "As old as the last run", "Seconds to minutes"] }, { id: "c", cells: ["Cost", "Paid while it runs", "Paid all the time"] },
        { id: "l", cells: ["Late records", "Picked up by the next run", "Need a limit on the wait"] }, { id: "r", cells: ["After a failure", "Run it again", "Continue from the saved position"] }]} />
      <Beside id="batch" />
    </Stack>
  );
}

const WAITS = ["0", "30", "60", "90", "120"] as const;
export function Wait() {
  const [wait, setWait] = useState<(typeof WAITS)[number]>("30");
  return (
    <Stack>
      <Pick label="How long to wait for late events" value={wait} onChange={setWait} options={WAITS.map((id) => ({ id, label: id === "0" ? "No wait" : `${id} minutes` }))} />
      <Loaded id={wait} load={() => platform.stream(Number(wait))}>{(d) => (
        <Stack>
          <div aria-live="polite"><Facts items={[["Events", d.events], ["Counted", d.counted], ["Still waiting", d.waiting], ["Dropped as too late", d.dropped]]} /></div>
          <div><Head right={<Live />}>File by file</Head>
            <Table head={["File", "Events", "Newest event so far", "Final before", "Dropped"]} rows={d.files.map((f) => ({ id: String(f.file), cells: [`File ${f.file}`, f.events.length, f.newest, f.limit, f.dropped] }))} />
            <div className="mt-2"><P>“Final before” is the newest event minus the wait. Counts for earlier quarter hours are finished, and events for them are dropped.</P></div></div>
          <div><Head right={<Live />}>File 3 brings two late events</Head>
            <Table head={["Happened at", "Late by", "Counted in", "Result"]} text={[2, 3]} rows={d.files[2].events.map((e) => ({ id: e.at, cells: [e.at, `${e.late_by} minutes`, e.window, e.dropped ? <b key="d" className="text-rose-800">✗ Dropped</b> : <b key="c" className="text-emerald-800">✓ Accepted</b>] }))} /></div>
          <P>The last quarter hours stay open until newer events arrive. After file 4, {d.waiting} events are still in them.</P>
        </Stack>)}</Loaded>
      <P>The four files are the ones in <Mono>28_streaming_watermarks.py</Mono>. This page replays them in Python with the same rule. Spark itself does not run here.</P>
      <Beside id="wait" />
    </Stack>
  );
}
