"use client";

import { useState } from "react";
import { Button, Card, ErrorBox, LearnNote, Refreshing, Skeleton } from "@/components/ui";
import { fmtNum, fmtUsd } from "@/lib/api";
import { SQL_EXAMPLES, SQL_STEPS, dataApi, type SqlAbout, type SqlCheck, type StepId } from "@/lib/insideData";
import { Checks, Code, Facts, Mono, Origin, Pick, Records, Sub, useLoad } from "./parts";

const LIVE = <Origin>Live from the server</Origin>;

function Recorded({ about }: { about: SqlAbout }) {
  const [n, setN] = useState(0);
  const q = about.questions[n];
  const r = useLoad(() => dataApi.recorded(n), String(n));
  return (
    <>
      <Pick label="Question" value={String(n)} onChange={(v) => setN(Number(v))} options={about.questions.map((x, i) => ({ id: String(i), label: x.q }))} />
      <div className="mt-4 space-y-4">
        <Facts items={[["Written by", about.model], ["Cost", fmtUsd(q.usd)], ["Time to write and run", `${(q.latency_ms / 1000).toFixed(1)} s`], ["Same result as our own query", q.correct ? "Yes" : "No"]]} />
        <div><Sub>The query Claude wrote</Sub><Code>{q.sql}</Code></div>
        <div>
          <Sub>What it returns now</Sub>
          {r.err ? <ErrorBox error={r.err} onRetry={r.retry} /> : !r.data ? <Skeleton className="h-24" label="Running the query…" /> : (
            <Refreshing active={r.loading} label="Running the query…">
              <Records rows={r.data.rows.map((row) => Object.fromEntries(r.data!.columns.map((c, i) => [c, row[i]])))} />
              <p className="mt-2 text-sm text-foreground">{fmtNum(r.data.row_count)} {r.data.row_count === 1 ? "row" : "rows"}, run just now in {r.data.ms} ms.</p>
            </Refreshing>)}
        </div>
      </div>
    </>
  );
}

function Tester({ about }: { about: SqlAbout }) {
  const [sql, setSql] = useState(SQL_EXAMPLES[0].sql);
  const [d, setD] = useState<SqlCheck | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async (text: string) => {
    setSql(text); setBusy(true);
    try { setD(await dataApi.checkSql(text)); setErr(null); } catch (e) { setD(null); setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  const note = (id: StepId) => {
    const list = id === "tables" ? d?.tables : id === "functions" ? d?.functions : null;
    if (!list?.length) return null;
    return list.map((x) => `${x.name}${x.ok ? "" : " (not allowed)"}`).join(", ");
  };
  const steps = (Object.keys(SQL_STEPS) as StepId[]).map((id) => {
    const s = d?.steps.find((x) => x.id === id);
    return { id, label: SQL_STEPS[id], state: s ? (s.ok ? "passed" as const : "failed" as const) : "not_reached" as const, note: note(id) };
  });
  return (
    <>
      <form onSubmit={(e) => { e.preventDefault(); if (sql.trim() && !busy) go(sql); }}>
        <textarea value={sql} onChange={(e) => { setSql(e.target.value); setD(null); }} rows={5} maxLength={2000} spellCheck={false} aria-label="Your query" className="block w-full rounded-lg border border-border p-3 font-mono text-sm text-foreground" />
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <Button type="submit" loading={busy} disabled={!sql.trim()}>Check it</Button>
          {SQL_EXAMPLES.map((x) => <button key={x.label} type="button" disabled={busy} onClick={() => go(x.sql)} className="py-1 text-info underline disabled:opacity-60">{x.label}</button>)}
        </div>
      </form>
      <p className="mt-2 text-xs text-muted-foreground">The query is read and never run. It is not saved.</p>
      {err && <div className="mt-4"><ErrorBox error={err} /></div>}
      {d && (
        <div className="mt-4 space-y-4" aria-live="polite">
          <p className={`rounded-lg p-3 text-sm font-semibold ring-1 ${d.allowed ? "bg-success-soft text-success ring-success/30" : "bg-destructive-soft text-destructive ring-destructive/30"}`}>{d.allowed ? "✓ Allowed. Ask would run this." : "✗ Refused. This would never reach the data."}</p>
          <Checks items={steps} />
          {d.reason && <p className="text-sm text-foreground">The server’s own words: <Mono>{d.reason}</Mono></p>}
        </div>)}
      <LearnNote title="What happens to an allowed query" className="mt-4">
        It runs inside a transaction that is always rolled back, is stopped after {about.limits.seconds} seconds, and returns at most {about.limits.rows} rows. The query is read by the database’s own parser, not by searching for bad words, so a table hidden inside a sub-query is found too.
      </LearnNote>
    </>
  );
}

export function DataQuestions() {
  const { data: d, err, retry } = useLoad(dataApi.sql, "sql");
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!d) return <Skeleton className="h-72" label="Reading the queries…" />;
  return (
    <div className="space-y-4">
      <Card title="1. A question becomes a query" right={<Origin>Recorded {d.date}, run again live</Origin>}><Recorded about={d} /></Card>
      <Card title="2. Try to get past the checks" subtitle="Type any query, or choose an example." right={LIVE}><Tester about={d} /></Card>
      <Card title="3. What Claude is told about the data" subtitle={`It sees the names of ${d.allowed_tables.length} tables and their columns, with notes. It sees no rows until the query has run.`} right={LIVE}>
        <Code>{d.schema}</Code>
        <p className="mt-2 text-sm text-foreground">{fmtNum(d.schema.length)} characters, about {fmtNum(d.schema_tokens_estimated)} tokens.</p>
      </Card>
    </div>
  );
}
