"use client";

import { useState } from "react";
import { Card, ErrorBox, LearnNote, Refreshing, Skeleton } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import { fmtBytes } from "@/lib/inside";
import { EXAMPLE_LABEL, REASON, TIER, dataApi, type DataTables, type Fact, type OutageRecord } from "@/lib/insideData";
import { Checks, Code, Facts, Mono, Origin, Pick, Records, Sub, cell, useLoad } from "./parts";

const LIVE = <Origin>Live from the server</Origin>;

function Stored({ d }: { d: OutageRecord }) {
  const s = d.stored;
  if (!s) {
    const h = d.held[0];
    return (
      <>
        <p className="mb-3 text-sm text-foreground">It stops here. The whole raw row is kept in the quarantine table with the reason, so nothing is lost and someone can fix it at the source.</p>
        <Records rows={[{ reason_code: h.reason_code, raw_payload: h.raw_payload }]} />
      </>
    );
  }
  const raw = d.raw[0];
  const changes: [string, unknown, unknown][] = [["Cause", raw.cause_raw, s.cause_code], ["Length in minutes", "not in the feed", s.duration_min], ["Reported late", "not in the feed", s.is_late ? "yes" : "no"]];
  return (
    <>
      {d.held.length > 0 && <p className="mb-3 text-sm text-foreground">The first copy goes on. The other {d.held.length === 1 ? "copy is" : `${d.held.length} copies are`} kept in the quarantine table.</p>}
      <div className="scroll-x"><table className="w-full text-left text-sm text-foreground">
        <thead className="text-xs text-muted-foreground"><tr><th className="py-1 pr-4 font-medium">What the cleaning adds</th><th className="py-1 pr-4 font-medium">Raw</th><th className="py-1 font-medium">Cleaned</th></tr></thead>
        <tbody>{changes.map(([k, a, b]) => <tr key={k} className="border-t border-border"><th className="py-2 pr-4 font-semibold text-foreground">{k}</th><td className="py-2 pr-4">{cell(a)}</td><td className="py-2 font-semibold text-foreground">{cell(b)}</td></tr>)}</tbody>
      </table></div>
      <div className="mt-4"><Records rows={[s]} /></div>
    </>
  );
}

function Used({ d }: { d: OutageRecord }) {
  const u = d.used;
  if (!u) return <p className="text-sm text-foreground">Nowhere. A row that fails a check never reaches the facts, the training table or a score.</p>;
  return (
    <div className="space-y-4">
      <p className="text-sm text-foreground">{u.in_last_year
        ? <>It is one of the <b className="text-foreground">{u.outages_12m} outages in the last 12 months</b> that <Mono>{u.segment_id}</Mono> is scored with today.</>
        : <>It is {fmtNum(u.days_ago)} days old, so it no longer counts in today’s 12-month total for <Mono>{u.segment_id}</Mono>.</>}</p>
      <div>
        <Sub>Training rows it is the answer to</Sub>
        <p className="mb-3 text-sm text-foreground">Each training row asks: is there an outage on this day or the next two? This outage makes the answer yes (label 1).</p>
        <Records rows={u.training_rows} none="None. The training table does not have a row for this line on those days." />
      </div>
    </div>
  );
}

function Follow({ examples }: { examples: DataTables["examples"] }) {
  const [id, setId] = useState(examples[0].id);
  const { data: d, loading, err, retry } = useLoad(() => dataApi.record(id), id);
  return (
    <>
      <div className="flex flex-wrap gap-2">{examples.map((x) => (
        <button key={x.kind} onClick={() => setId(x.id)} aria-pressed={x.id === id} className={`rounded-lg px-3 py-2 text-sm ring-1 ${x.id === id ? "bg-foreground text-background ring-foreground" : "bg-card text-foreground ring-border hover:bg-muted"}`}>{EXAMPLE_LABEL[x.kind]}</button>))}</div>
      <div className="mt-5">
        {err ? <ErrorBox error={err} onRetry={retry} /> : !d ? <Skeleton className="h-72" label="Following the record…" /> : (
          <Refreshing active={loading} label="Following the record…">
            <ol className="space-y-6">
              <li><Sub>Bronze: as it arrived</Sub><Records rows={d.raw} /></li>
              <li><Sub>The checks, in order</Sub><Checks items={d.checks} /></li>
              <li><Sub>{d.stored ? "Silver: cleaned" : "Quarantine: set aside"}</Sub><Stored d={d} /></li>
              <li><Sub>Gold: where it is used</Sub><Used d={d} /></li>
            </ol>
          </Refreshing>)}
      </div>
    </>
  );
}

const worked = (f: Fact) =>
  f.how === "count" ? `${f.rows} ${f.rows === 1 ? "row" : "rows"} counted, last ${f.days} days`
    : f.how === "blink_count / 30" ? `blinks over ${f.days} days added up, then divided by ${f.days}`
    : f.days ? `${f.how} added up over ${f.days} days`
    : f.rows === 0 ? "no record, so a set value is used"
    : f.how === "days" ? "today minus the date of the newest row" : f.how === "years" ? "today minus the date of the newest row, in years" : "read from the newest row";

function Behind() {
  const [segment, setSegment] = useState("SEG-0702");
  const [fact, setFact] = useState("outages_12m");
  const { data: d, loading, err, retry } = useLoad(() => dataApi.facts(segment), segment);
  const rows = useLoad(() => dataApi.factRows(segment, fact), `${segment}|${fact}`);
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!d) return <Skeleton className="h-72" label="Working out the facts…" />;
  const picked = d.facts.find((f) => f.id === fact)!;
  return (
    <>
      <Pick label="Power line" value={segment} onChange={setSegment} options={[...new Set(["SEG-0702", ...d.segments])].map((s) => ({ id: s, label: s }))} />
      <Refreshing active={loading} label="Working out the facts…" className="mt-4">
        <div className="scroll-x"><table className="w-full text-left text-sm tabular-nums text-foreground">
          <thead className="text-xs text-muted-foreground"><tr><th className="py-1 pr-4 font-medium">Fact</th><th className="py-1 pr-4 text-right font-medium">Stored</th><th className="py-1 pr-4 text-right font-medium">Worked out now</th><th className="py-1 font-medium">How</th></tr></thead>
          <tbody>{d.facts.map((f) => (
            <tr key={f.id} className={`border-t border-border ${f.id === fact ? "bg-info-soft" : ""}`}>
              <th className="py-2 pr-4 font-normal"><button onClick={() => setFact(f.id)} aria-pressed={f.id === fact} className="py-0.5 text-left text-info underline">{f.label}</button></th>
              <td className="py-2 pr-4 text-right font-semibold text-foreground">{f.stored}</td><td className="py-2 pr-4 text-right">{f.again ?? "none"}</td><td className="min-w-48 py-2">{worked(f)}</td>
            </tr>))}</tbody>
        </table></div>
      </Refreshing>
      <div className="mt-6">
        <Sub>The rows behind “{picked.label}”</Sub>
        {rows.err ? <ErrorBox error={rows.err} onRetry={rows.retry} /> : !rows.data ? <Skeleton className="h-24" /> : (
          <Refreshing active={rows.loading}>
            <Records rows={rows.data.rows} none="No rows in this window." />
            {picked.rows > rows.data.rows.length && <p className="mt-2 text-sm text-foreground">The newest {rows.data.rows.length} of {picked.rows} rows.</p>}
            <div className="mt-3"><Code>{`${rows.data.sql}\n\n? = ${rows.data.values.join("\n? = ")}`}</Code></div>
          </Refreshing>)}
      </div>
      <LearnNote title="Why the windows stop yesterday" className="mt-4">Every window ends before {d.today}, the demo’s today. Training rows follow the same rule for their own day, so the model never learns from something it could not have known. The windows use the day an event happened, not the day it was reported.</LearnNote>
    </>
  );
}

function Tables({ d }: { d: DataTables }) {
  return (
    <>
      <Facts items={[...Object.entries(TIER).map(([t, x]): [string, string] => [`${x.label} rows`, fmtNum(d.tables.filter((r) => r.tier === t).reduce((n, r) => n + r.rows, 0))]), ["Database file", d.file_bytes ? fmtBytes(d.file_bytes) : "In memory"]]} />
      <div className="mt-5 grid gap-6 @wide:grid-cols-3">{Object.entries(TIER).map(([t, x]) => (
        <div key={t} className="min-w-0"><Sub>{x.label}</Sub><p className="mb-2 text-sm text-foreground">{x.what}</p>
          <ul>{d.tables.filter((r) => r.tier === t).map((r) => <li key={r.table} className="flex justify-between gap-3 border-t border-border py-1.5 text-sm"><Mono>{r.table}</Mono><span className="tabular-nums text-foreground">{fmtNum(r.rows)}</span></li>)}</ul>
        </div>))}</div>
      <div className="mt-6"><Sub>Rows set aside by the checks</Sub>
        <ul>{d.held.map((h) => <li key={h.source_table + h.reason_code} className="flex justify-between gap-3 border-t border-border py-1.5 text-sm text-foreground"><span>{REASON[h.reason_code] ?? h.reason_code} <span className="text-muted-foreground">in <Mono>{h.source_table}</Mono></span></span><span className="tabular-nums text-foreground">{fmtNum(h.rows)}</span></li>)}</ul>
      </div>
    </>
  );
}

export function OutageData() {
  const { data: d, err, retry } = useLoad(dataApi.tables, "tables");
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!d) return <Skeleton className="h-72" label="Reading the tables…" />;
  return (
    <div className="space-y-4">
      <Card title="1. Follow one outage" subtitle="Choose a kind of record and see how far it gets." right={LIVE}><Follow examples={d.examples} /></Card>
      <Card title="2. The rows behind a fact" subtitle="Each fact is worked out again from the cleaned rows and compared with the stored one." right={LIVE}><Behind /></Card>
      <Card title="3. What is stored" subtitle="All of it is synthetic and sits in one DuckDB file on the server." right={LIVE}><Tables d={d} /></Card>
    </div>
  );
}
