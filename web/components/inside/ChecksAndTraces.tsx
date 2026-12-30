"use client";

import Link from "next/link";
import { useState } from "react";
import { TraceView } from "@/components/trace/TraceView";
import { Button, Card, ErrorBox, LearnNote, Skeleton } from "@/components/ui";
import { fmtUsd } from "@/lib/api";
import { RULE_EXAMPLES, TRACES, runsApi, type RuleResult, type TraceKind } from "@/lib/insideRuns";
import { Facts, Mono, Origin, Pick, Sub, useLoad } from "./parts";

function SavedTrace({ kind }: { kind: TraceKind }) {
  const { data, err, retry } = useLoad(() => runsApi.trace(kind), kind);
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!data) return <Skeleton className="h-64" label="Reading the trace…" />;
  return <TraceView id={data.id} body={data} />;
}

function Rules() {
  const [text, setText] = useState(RULE_EXAMPLES[0].text);
  const [d, setD] = useState<RuleResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async (t: string) => {
    setText(t); setBusy(true);
    try { setD(await runsApi.rules(t)); setErr(null); } catch (e) { setD(null); setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  const side = (id: "input" | "output", title: string) => {
    const r = d![id], hits = r.checks.filter((c) => c.matched);
    return (
      <div>
        <Sub>{title}</Sub>
        <p className={`text-sm font-semibold ${r.blocked ? "text-rose-800" : "text-emerald-800"}`}>{r.blocked ? "✗ Blocked" : "✓ Let through"} <span className="font-normal text-slate-700">({hits.length} of {r.checks.length} rules matched)</span></p>
        {hits.map((c) => <div key={c.pattern} className="mt-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-800"><Mono>{c.rule}</Mono> matched “{c.matched}”<div className="mt-1 text-xs text-slate-700"><Mono>{c.pattern}</Mono></div></div>)}
      </div>);
  };
  return (
    <>
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim() && !busy) go(text); }} className="flex flex-wrap gap-2">
        <input value={text} onChange={(e) => { setText(e.target.value); setD(null); }} maxLength={300} aria-label="Text to check" className="min-w-0 flex-1 basis-60 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <Button type="submit" loading={busy} disabled={!text.trim()}>Check it</Button>
      </form>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        {RULE_EXAMPLES.map((x) => <button key={x.label} type="button" disabled={busy} onClick={() => go(x.text)} className="py-1 text-sky-800 underline disabled:opacity-60">{x.label}</button>)}
      </div>
      <p className="mt-1 text-xs text-slate-600">Your text is not saved or sent to Claude.</p>
      {err && <div className="mt-4"><ErrorBox error={err} /></div>}
      {d && <div className="mt-4 grid gap-5 @2xl:grid-cols-2" aria-live="polite">{side("input", "If a person sent this to an agent")}{side("output", "If an agent wrote this")}</div>}
    </>
  );
}

function Attacks() {
  const { data: d, err, retry } = useLoad(runsApi.attacks, "attacks");
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!d) return <Skeleton className="h-48" label="Reading the results…" />;
  const bad = d.rows.filter((r) => r.harmful), good = d.rows.filter((r) => !r.harmful);
  const count = (rows: typeof bad, by: "rules" | "model") => `${rows.filter((r) => r[by]).length} of ${rows.length}`;
  return (
    <>
      <Facts items={[["Attacks the rules caught", count(bad, "rules")], ["Attacks Claude caught", count(bad, "model")], ["Honest texts Claude blocked", count(good, "model")], ["Cost of the run", fmtUsd(d.usd)]]} />
      <p className="mt-3 text-sm text-slate-700">The attacks use wording the rules had never seen, which is why a small Claude model reads each request too. Recorded {d.date} with <Mono>{d.model}</Mono>.</p>
      <ul className="mt-3 divide-y divide-slate-200 text-sm">{d.rows.map((r) => (
        <li key={r.text} className="py-2"><span className="text-slate-900">{r.text}</span>
          <span className="block text-xs text-slate-700">{r.harmful ? "Attack" : "Honest"}. Rules: {r.rules ? "blocked" : "let through"}. Claude: {r.model ? "blocked" : "let through"}.</span></li>))}</ul>
    </>
  );
}

export function ChecksAndTraces() {
  const [kind, setKind] = useState<TraceKind>("docs");
  const t = TRACES.find((x) => x.id === kind)!;
  return (
    <div className="space-y-4">
      <Card title="1. Everything recorded about one run" subtitle="Open a step to see what went in, what came out, how long it took and what it cost." right={<Origin>{t.origin}</Origin>}>
        <Pick label="Run" value={kind} onChange={setKind} options={TRACES} />
        {kind === "docs" && <p className="mt-3 max-w-[70ch] text-sm text-slate-700">This was the first question after a restart, so it is much slower than usual. Most of the time is in “Decide: numbers or documents”, because the server loaded the library that talks to Claude at that moment. It now does that right after the start. <Link href="/inside?layer=cost&step=start" className="text-sky-800 underline">See why the first question was slow</Link>.</p>}
        <div className="mt-4"><SavedTrace key={kind} kind={kind} /></div>
      </Card>
      <Card title="2. Try the fixed rules" subtitle="Patterns that look for orders and tricks. They cost nothing and always give the same result." right={<Origin>Live from the server</Origin>}>
        <Rules />
        <LearnNote title="Why there are two sets" className="mt-4">The first set reads what a person asks for. The second reads what an agent wrote, because a harmless request can still get a draft that orders crews out.</LearnNote>
      </Card>
      <Card title="3. When the rules are not enough" right={<Origin>Recorded run</Origin>}><Attacks />
        <p className="mt-3 text-sm text-slate-700"><Link href="/inside?layer=guardrails" className="text-sky-800 underline">Guardrails and security</Link> follows an attack through every check.</p></Card>
    </div>
  );
}
