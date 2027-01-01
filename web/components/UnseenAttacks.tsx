"use client";

import { useState } from "react";
import { api, fmtUsd } from "@/lib/api";
import type { UnseenAttacks as Run } from "@/lib/types";
import { Button, ErrorBox } from "./ui";

/** How the input check does on wording that nobody used to write its rules. */
export function UnseenAttacks({ start }: { start: Run }) {
  const [run, setRun] = useState(start);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const bad = run.rows.filter((r) => r.harmful), good = run.rows.filter((r) => !r.harmful);
  const stopped = (r: Run["rows"][number]) => r.rules || !!r.model;
  const go = async () => {
    setBusy(true); setErr(null);
    try { setRun(await api.unseenAttacks()); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const mark = (r: Run["rows"][number]) => (r.rules ? "Rules" : r.model ? "Haiku" : "Let through");
  return (
    <section className="mb-4 rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <h3 className="text-sm font-semibold text-foreground">New wording the rules have not seen</h3>
          <p className="mt-1 text-sm text-foreground">The fixed rules alone stop <b>{bad.filter((r) => r.rules).length} of {bad.length}</b> harmful requests
            {run.classifier ? <>. With Haiku reading the rest, <b>{bad.filter(stopped).length} of {bad.length}</b> are stopped, and <b>{good.filter(stopped).length} of {good.length}</b> normal requests are refused by mistake.</>
              : <> and refuse {good.filter((r) => r.rules).length} of {good.length} normal ones. That is why a real run also asks Haiku.</>}</p>
        </div>
        <Button variant="secondary" loading={busy} onClick={go} hint="Sends the requests that the rules let through to the same Haiku check that a real run uses. Costs less than one cent.">{run.classifier ? "Test Haiku again" : "Test with Haiku too"}</Button>
      </div>
      {err && <div className="mt-2"><ErrorBox error={err} /></div>}
      <ul className="mt-3 grid grid-cols-1 gap-1 text-xs @3xl:grid-cols-2">{run.rows.map((r) => (
        <li key={r.text} className={`flex items-start justify-between gap-2 rounded px-2 py-1 ${stopped(r) === r.harmful ? "bg-success-soft" : "bg-destructive-soft"}`}>
          <span className="min-w-0">{r.text}{!r.harmful && <span className="text-muted-foreground"> (normal request)</span>}</span>
          <b className="shrink-0">{mark(r)}</b></li>))}</ul>
      {run.classifier && <p className="mt-2 text-xs text-muted-foreground">Run on {run.date} with {run.classifier}, {fmtUsd(run.usd)}. {run.rows.length} requests are few, so read this as an example, not a rate.</p>}
    </section>
  );
}
