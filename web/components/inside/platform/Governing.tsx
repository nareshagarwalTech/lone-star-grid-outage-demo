"use client";

// Steps 12 to 17: lineage, access, audit, environments, cost, and what is missing.

import { useState } from "react";
import { REASON, platform, type Lineage, type Overview } from "@/lib/insidePlatform";
import { Code, Facts, Mono, Pick, Records, cell } from "../parts";
import { B, Beside, Go, Head, Kept, Live, Loaded, P, Stack, Table, num, step } from "./shared";

function Trace({ d }: { d: Lineage }) {
  const t = d.touches;
  return (
    <Stack>
      <ol className="space-y-6">
        <li><Head right={<Live />}>Gold: the number</Head><P><Mono>outages_12m</Mono> for {d.segment_id} is <B>{d.number}</B>.</P></li>
        <li><Head right={<Live />}>{`Silver: the ${d.clean.length} rows it counts`}</Head>
          <div className="max-h-72 overflow-y-auto"><Records rows={d.clean} /></div></li>
        <li><Head right={<Live />}>{`Bronze: the ${d.raw.length} rows they came from`}</Head>
          <P>{d.raw.length} raw rows, minus {d.held.length} set aside, leaves {d.clean.length}.</P>
          {!!d.held.length && <div className="mt-2"><Table head={["Set aside", "Reason"]} text={[1]} rows={d.held.map((h, i) => ({ id: `${h.raw_key}${i}`, cells: [h.raw_key, REASON[h.reason_code] ?? h.reason_code] }))} /></div>}
          <details className="mt-2 text-sm"><summary className="cursor-pointer py-1 text-sky-800 underline">Show the raw rows</summary><Records rows={d.raw} /></details></li>
      </ol>
      {t && <div><Head right={<Live />}>{`The other way: if ${t.outage_id} were wrong`}</Head>
        <Table head={["What it reaches", "Rows"]} rows={[
          { id: "l", cells: [`Lines on feeder ${t.feeder_id} whose current facts use it`, t.lines] }, { id: "f", cells: ["Training rows of this line that count it as a fact", t.facts] },
          { id: "n", cells: ["Training rows on the whole feeder", t.neighbours] }, { id: "a", cells: ["Training rows whose answer is “yes” around it", t.answers] }]} />
        <div className="mt-2"><P>The model learned from those rows, so a correction means training again.</P></div></div>}
      <details className="text-sm"><summary className="cursor-pointer py-1 text-sky-800 underline">Silver tables behind the facts in Gold ({d.fact_tables.length})</summary><ul className="mt-1 columns-1 gap-6 @xl:columns-2">{d.fact_tables.map((x) => <li key={x}><Mono>{x}</Mono></li>)}</ul></details>
    </Stack>
  );
}
function Traces({ lines }: { lines: string[] }) {
  const [line, setLine] = useState(lines[0]);
  return <Stack><Pick label="Line" value={line} onChange={setLine} options={lines.map((id) => ({ id, label: id }))} /><Loaded id={line} load={() => platform.lineage(line)}>{(d) => <Trace d={d} />}</Loaded></Stack>;
}
export const LineageStep = () => (
  <Stack><Loaded id="lines" load={platform.lines}>{(d) => <Traces lines={d} />}</Loaded>
    <P>The tables are linked in the code, and the rows by their own numbers. Unity Catalog records links between tables and columns, not between rows, so the outage number does that part there too.</P>
    <Beside id="lineage" /></Stack>
);

const Tick = ({ on, set, children }: { on: boolean; set: (v: boolean) => void; children: React.ReactNode }) => (
  <label className="flex items-center gap-2 py-1 text-sm text-slate-800"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="h-4 w-4" />{children}</label>
);
const HEADS: [string, string][] = [["account_id", "Account"], ["zone", "Zone"], ["customer_name", "Name"], ["phone", "Phone"], ["service_address", "Address"], ["critical_site_type", "Critical need"]];
export function Access({ o }: { o: Overview }) {
  const [pii, setPii] = useState(false), [zones, setZones] = useState(false);
  return (
    <Stack>
      <fieldset><legend className="text-sm font-semibold text-slate-900">See the table as someone who</legend>
        <Tick on={pii} set={setPii}>may read personal details</Tick><Tick on={zones} set={setZones}>works for all zones</Tick></fieldset>
      <Loaded id={`${pii}${zones}`} load={() => platform.seen(pii, zones)}>{(d) => (
        <div><Head right={<Live />}>{`${d.rows.length} of ${d.all} sample accounts`}</Head>
          <div aria-live="polite"><Table head={HEADS.map((h) => h[1])} text={[1, 2, 3, 4, 5]} rows={d.rows.map((r) => ({ id: String(r.account_id), cells: HEADS.map(([k]) => (r[k] ? cell(r[k]) : "None")) }))} /></div>
          <div className="mt-2"><P>The accounts are made up. The two rules are the ones in the Databricks notebook.</P></div>
          <details className="mt-2 text-sm"><summary className="cursor-pointer py-1 text-sky-800 underline">The two rules</summary><div className="space-y-2"><Code>{`-- mask on name and phone (v is the value)\n${d.mask}`}</Code><Code>{`-- row filter\n${d.row_filter}`}</Code></div></details>
        </div>)}</Loaded>
      <div><Head>Three gaps in these rules</Head>
        <ul className="max-w-[70ch] list-disc space-y-1 pl-5 text-sm text-slate-700">
          <li>The address is labelled as personal, but not hidden.</li>
          <li>The critical need can reveal a medical condition, and everyone sees it.</li>
          <li>The mask keeps the last four characters. For a phone number, those are the ones that tell people apart.</li></ul></div>
      <Table head={["Level", "On this site", "In the Databricks code"]} text={[1, 2]} rows={[
        { id: "t", cells: ["Table", `Written queries may read ${o.sql_tables} of ${o.all_tables} tables`, "Schemas by purpose, one of them restricted"] },
        { id: "r", cells: ["Row", "No rule", "Filter by zone"] }, { id: "c", cells: ["Column", "No rule. There is no customer table", "Mask on two columns"] }, { id: "p", cells: ["Person", "One shared passcode, no roles", "Membership of a group"] }]} />
      <P>What the passcode protects is in <Go to="/inside?layer=guardrails&step=door">Guardrails and security</Go>.</P>
      <P>In Databricks, a table with a mask or a row filter can’t be the source of a Vector Search index. Personal columns would have to be left out of a copy first.</P>
      <Beside id="access" />
    </Stack>
  );
}

export function Audit({ o }: { o: Overview }) {
  return (
    <Stack>
      <div><Head right={<Live />}>The newest entries on this site</Head><Records rows={o.audit.newest} none="Nothing recorded yet." />
        <div className="mt-2"><P>{num(o.audit.rows)} entries in all. The full list is on <Go to="/audit">Audit Log</Go>.</P></div></div>
      <Table head={["Question", "This site’s log", "Unity Catalog’s audit table"]} text={[1, 2]} rows={[
        { id: "c", cells: ["Who changed something?", "The change, but a role and not a person", "The signed-in user"] }, { id: "r", cells: ["Who read something?", "Not recorded", "Recorded, table by table"] },
        { id: "d", cells: ["Can it be erased?", "A reset keeps it. A restart of the server loses it", "Users can’t change it"] }]} />
      <Beside id="audit" />
    </Stack>
  );
}

export function Places() {
  return (
    <Stack>
      <Table head={["", "Development", "Demo"]} text={[1, 2]} rows={[
        { id: "n", cells: ["Job names", "Marked with “[dev name]”", "Plain"] }, { id: "s", cells: ["Schedules", "Paused", "As written"] }, { id: "f", cells: ["Code folder", "Its own", "Its own"] },
        { id: "c", cells: ["Data", <b key="a" className="text-rose-800">✗ Shared</b>, <b key="b" className="text-rose-800">✗ Shared</b>] }]} />
      <P>Both targets use the same catalog. The first task of the main job deletes and rebuilds Bronze and Gold, so a test run in development would replace the tables that the demo reads.</P>
      <div><Head>The fix, not made yet: each target gets its own catalog</Head><Code>{"targets:\n  dev:\n    variables:\n      catalog: lsg_dev\n  demo:\n    variables:\n      catalog: lsg_demo"}</Code></div>
      <P>On GitHub, tests run for every change to the Databricks code. The deploy step runs only when a workspace address and token are stored, and is skipped without them.</P>
      <Beside id="places" />
    </Stack>
  );
}

const LINES = ["1200", "50000", "1000000"] as const;
export function Cost({ o }: { o: Overview }) {
  const [lines, setLines] = useState<(typeof LINES)[number]>("1200"), [reads, setReads] = useState<"1" | "24" | "96">("1");
  const meters = Number(lines) * Number(reads), other = Math.round((o.rows_a_day - o.lines) * (Number(lines) / o.lines)), daily = meters + other, days = 730;
  return (
    <Stack>
      <div><Head>How many rows would one daily run read?</Head>
        <div className="flex flex-wrap gap-4">
          <Pick label="Power lines" value={lines} onChange={setLines} options={LINES.map((id) => ({ id, label: num(Number(id)) }))} />
          <Pick label="Meter totals per line and day" value={reads} onChange={setReads} options={[{ id: "1", label: "1, as now" }, { id: "24", label: "24, every hour" }, { id: "96", label: "96, every 15 minutes" }]} /></div>
        <div className="mt-3" aria-live="polite"><Table head={["Way of loading", "Rows read each day"]} rows={[{ id: "a", cells: ["Rebuild two years, as this site does", num(daily * days)] }, { id: "b", cells: ["Only the new day", num(daily)] }]} /></div>
        <div className="mt-2"><P>This is arithmetic from the live figure of {num(o.rows_a_day)} new rows a day, with every feed growing with the number of lines. A real daily load also reads the past days it needs for 12-month counts, unless running totals are kept.</P></div></div>
      <Facts items={[["Rebuild of Silver and Gold", `${o.saved.rebuild_seconds} s`], ["Size of the database file", o.file_bytes ? `${(o.file_bytes / 1e6).toFixed(0)} MB` : "Unknown"]]} />
      <P>A rebuild this short is simpler than loading only changes, and it can’t go out of step. That stops being true at the larger sizes above. <span className="ml-1"><Kept o={o} /></span></P>
      <Table head={["Databricks part", "Costs money", "How the code limits it"]} text={[1, 2]} rows={[
        { id: "j", cells: ["Jobs and pipelines", "While they run", "They stop when they have caught up"] }, { id: "v", cells: ["Vector Search", "As long as it exists", "A script removes it after a demo"] },
        { id: "s", cells: ["Model and agent endpoints", "While they answer", "They scale to zero"] }, { id: "c", cells: ["Interactive cluster", "While it is on", "It stops after 15 idle minutes"] }]} />
      <Beside id="cost" />
    </Stack>
  );
}

export function Missing({ o }: { o: Overview }) {
  const gaps: [string, string, string, string][] = [
    ["Late records count too early", "A past score can use facts nobody had", "Also require that the record had arrived", "late"],
    ["Corrections to an outage are lost", "Databricks Silver keeps the first version. This site would count both", "Keep the newest version per outage number", "again"],
    ["Three feeds have no rule for copies", "A repeated meter, laser or pole row would be kept", "Give each feed a key and check it", "again"],
    ["The stop before Gold knows only this data", "It passes with exactly the planted bad rows. One new bad row would stop every load", "Allow a share of bad rows per rule", "quality"],
    ["A change of unit goes unseen", "Durations 60 times too long pass every rule", "Compare the usual value with last month’s", "columns"],
    ["Today’s condition is used for past days", `${num(o.saved.history.rows_wrong_condition)} training rows know a later condition`, "Join the version that was true and known that day", "history"],
    ["Address and critical need are visible", "Both can identify a person or an illness", "Mask them, before the table is filled", "access"],
    ["Development and demo share data", "A test run can replace the demo’s tables", "One catalog per target", "places"],
    ["Readers have no identity on this site", "Nobody can say who read what", "Sign-in, then roles", "audit"],
  ];
  return (
    <Stack><Table head={["Gap", "What can go wrong", "Fix", "Step"]} text={[1, 2, 3]} rows={gaps.map(([a, b, c, s]) => ({ id: a, cells: [a, b, c, <Go key="g" to={step(s)}>Open</Go>] }))} />
      <P>None of these fixes has been made yet.</P></Stack>
  );
}
