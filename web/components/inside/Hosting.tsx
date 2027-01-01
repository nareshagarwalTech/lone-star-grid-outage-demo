"use client";

import { useState } from "react";
import { Button, Card, ErrorBox, LearnNote, Refreshing, Skeleton } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import { fmtBytes } from "@/lib/inside";
import { fmtAge, runsApi } from "@/lib/insideRuns";
import { Facts, Mono, Origin, useLoad } from "./parts";

const PLAN_MB = 512; // Render’s free plan, in units of 1,048,576 bytes, as Render counts. A test compares it with the plan in api/inside/cost.py

export function Hosting() {
  const [n, setN] = useState(0);
  const { data: got, loading, err, retry } = useLoad(async () => {
    const from = performance.now();
    const d = await runsApi.hosting();
    return { d, ms: Math.round(performance.now() - from) };
  }, String(n));
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!got) return <Skeleton className="h-72" label="Asking the server…" />;
  const { d, ms } = got;
  const rows = [
    ...d.files.map((f) => ({ ...f, age: fmtAge(f.age_s) })),
    ...(d.models.files ? [{ name: "models/", holds: `The trained model and its reports, ${d.models.files} files`, restart: "Trained again from the seed", bytes: d.models.bytes, age: "" }] : []),
    ...(d.other.files ? [{ name: "Other files", holds: `${d.other.files} working files`, restart: "Lost or made again", bytes: d.other.bytes, age: "" }] : []),
  ];
  return (
    <div className="space-y-4">
      <Card title="1. The server right now" right={<Origin>Live from the server</Origin>}>
        <Refreshing active={loading} label="Asking again…">
          <Facts items={[["Running for", fmtAge(d.up_s)], ["Memory in use", d.memory_bytes ? `${Math.round(d.memory_bytes / 1048576)} of ${PLAN_MB} MB` : "Not reported"], ["Files it holds", fmtBytes(rows.reduce((a, r) => a + r.bytes, 0))], ["This request took", `${fmtNum(ms)} ms`]]} />
        </Refreshing>
        <div className="mt-4"><Button variant="secondary" loading={loading} onClick={() => setN(n + 1)}>Ask again</Button></div>
        <p className="mt-3 text-sm text-foreground">The server sleeps when nobody uses it. The first request after that has to wait for it to start, so “Running for” begins again at zero.</p>
      </Card>
      <Card title="2. The files it holds, and what a restart does to them" subtitle="This server has no lasting disk. Every restart starts from the files of the last release." right={<Origin>Live from the server</Origin>}>
        <ul className="divide-y divide-border">{rows.map((r) => (
          <li key={r.name} className="grid gap-x-4 gap-y-0.5 py-2.5 text-sm @xl:grid-cols-[1fr_7rem_14rem]">
            <span className="min-w-0"><Mono>{r.name}</Mono><span className="block text-foreground">{r.holds}</span></span>
            <span className="tabular-nums text-foreground">{fmtBytes(r.bytes)}{r.age && <span className="block text-xs text-muted-foreground">changed {r.age} ago</span>}</span>
            <span className="text-foreground"><span className="@xl:hidden">After a restart: </span>{r.restart}</span>
          </li>))}</ul>
        <LearnNote title="What a real deployment would change" className="mt-4">The database, the saved agent runs and the traces would move to storage that outlives the server. A waiting approval would then survive a restart.</LearnNote>
      </Card>
      <Card title="3. The path of a request">
        <ol className="space-y-2 text-sm text-foreground">
          <li><b>1. Browser.</b> Calls an address on the website itself. It never sees the server’s address or a key.</li>
          <li><b>2. Vercel.</b> Serves the pages and passes every call under <Mono>/api</Mono> on to the server.</li>
          <li><b>3. Render.</b> Runs the Python server with the data, the model and the search index in one process.</li>
          <li><b>4. Claude.</b> Called only by the server, which holds the key.</li>
        </ol>
      </Card>
    </div>
  );
}
