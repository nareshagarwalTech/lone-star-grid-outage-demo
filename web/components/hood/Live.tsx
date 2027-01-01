"use client";

// The parts of the drawer that read the running system.

import { useEffect, useState } from "react";
import { Button, ErrorBox, Skeleton } from "@/components/ui";
import { api, fmtNum, fmtPct } from "@/lib/api";
import { useRunOnScreen } from "@/lib/hood";
import type { Checkpoints, McpView, ModelRun } from "@/lib/types";
import { gateText } from "../ModelRuns";
import { HoodTable } from "./Table";

function useLoad<T>(load: () => Promise<T>, key: string) {
  const [d, setD] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let on = true;
    load().then((x) => { if (on) { setD(x); setErr(null); } }).catch((e) => { if (on) setErr(e instanceof Error ? e.message : String(e)); });
    return () => { on = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` says when to load again
  }, [key, again]);
  return { d, err, retry: () => setAgain((n) => n + 1) };
}
const H = ({ children }: { children: React.ReactNode }) => <h4 className="mb-1.5 text-sm font-semibold text-foreground">{children}</h4>;
const Note = ({ children }: { children: React.ReactNode }) => <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{children}</p>;

function Days() {
  const { d, err, retry } = useLoad<ModelRun>(() => api.run("active"), "run");
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!d) return <Skeleton className="h-32" label="Reading the active model…" />;
  const m = d.champion_metrics, days = m.by_day_type;
  if (!days) return <p className="text-sm text-muted-foreground">The active model was trained before these numbers were kept. Retrain, then make the new model active.</p>;
  return (
    <div>
      <H>PR-AUC on storm days and quiet days</H>
      <HoodTable head={["", "Dates", "Outages", "Outage rate", "LightGBM", "Logistic regression"]}
        rows={days.map((x) => [x.name, fmtNum(x.dates), `${fmtNum(x.outages)} of ${fmtNum(x.rows)}`, fmtPct(x.base_rate, 1), <b key="a">{x.pr_auc.champion.toFixed(3)}</b>, x.pr_auc.challenger.toFixed(3)])} />
      <Note>Always guessing scores the outage rate, so a quiet day is much harder to rank. The overall {m.pr_auc.toFixed(3)} is mostly about storms, which is when crews need a ranking. Precision@96 needs a day with every line in the data, and only {m.capacity_dates} of the {m.val_dates} test dates have that. All of them belong to one storm.</Note>
    </div>
  );
}

function Calibration() {
  const { d, err, retry } = useLoad<ModelRun>(() => api.run("active"), "run");
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!d) return <Skeleton className="h-32" label="Reading the active model…" />;
  const m = d.champion_metrics;
  if (m.brier_same_rows === undefined) return <p className="text-sm text-muted-foreground">The active model was trained before these numbers were kept. Retrain, then make the new model active.</p>;
  return (
    <div>
      <H>Brier score, lower is better</H>
      <HoodTable head={["Measured on", "Brier score"]} rows={[
        ["Dates the calibrator had not seen (used on the page)", <b key="b">{m.brier_score.toFixed(4)}</b>],
        ["The same rows it was fitted on (too kind)", m.brier_same_rows.toFixed(4)],
        ["Always answering the average outage rate", m.brier_always_base_rate?.toFixed(4)]]} />
      <Note>The {m.val_dates} test dates are cut into 5 consecutive blocks. Each block is calibrated by the other 4. The model in use is then calibrated on all of them. One storm spans two blocks, so a completely new storm could be less well calibrated than this.</Note>
    </div>
  );
}

function GateNow() {
  const { d, err, retry } = useLoad<ModelRun>(() => api.run("active"), "run");
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!d) return <Skeleton className="h-24" label="Reading the active model…" />;
  const g = d.champion_metrics.simpler_model_gate;
  return g ? <div><H>The check, tried on a weaker model</H><p className="text-sm text-foreground">The logistic regression is <b className={g.passed ? "text-success" : "text-destructive"}>{g.passed ? "allowed" : "refused"}</b>: {gateText(g)}.</p></div> : null;
}

function Tools() {
  const { d, err, retry } = useLoad<McpView>(() => api.mcp(), "mcp");
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!d) return <Skeleton className="h-40" label="Connecting an MCP client…" />;
  return (
    <div className="space-y-4">
      <div>
        <H>What an MCP client just listed</H>
        <p className="mb-2 text-xs text-muted-foreground">Server <span className="font-mono">{d.server?.name}</span>, protocol {d.protocol}, at <span className="font-mono">{d.path}</span></p>
        <ul className="divide-y divide-border rounded-lg ring-1 ring-border">{d.tools.map((t) => (
          <li key={t.name} className="px-3 py-2 text-sm"><span className="font-mono text-xs font-semibold text-foreground">{t.name}</span> <span className="block text-xs text-muted-foreground">{t.description}</span>
            <span className="mt-0.5 block text-[11px] text-muted-foreground">Input: {Object.keys(t.inputSchema.properties ?? {}).join(", ")}</span></li>))}</ul>
        <Note>Not offered: {d.kept_out.join(", ")}. They write a plan, so they stay inside the planner with its checks and approval.</Note>
      </div>
      <div>
        <H>One real call, {d.example.ms} ms</H>
        <pre className="max-h-64 overflow-auto rounded-lg bg-foreground p-3 text-[11px] leading-relaxed text-background">{`tools/call ${d.example.tool} ${JSON.stringify(d.example.arguments)}\n\n${JSON.stringify(d.example.result, null, 2)}`}</pre>
        <Button variant="secondary" className="mt-2" onClick={retry}>Call it again</Button>
      </div>
    </div>
  );
}

function Saved() {
  const id = useRunOnScreen("/agents");
  const { d, err, retry } = useLoad<Checkpoints | null>(() => (id ? api.checkpoints(id) : Promise.resolve(null)), id ?? "");
  if (!id) return <p className="text-sm text-muted-foreground">Run a briefing or the data steward first. Its saved state then shows here.</p>;
  if (err) return <ErrorBox error={/no longer saved/.test(err) ? "This run did not reach a person, so there is nothing to resume." : err} onRetry={retry} />;
  if (!d) return <Skeleton className="h-40" label="Reading the checkpoints…" />;
  return (
    <div className="space-y-4">
      <p className={`rounded-lg px-3 py-2 text-sm ${d.interrupted ? "bg-violet-soft text-violet" : "bg-muted text-foreground"}`}>
        {d.interrupted ? <>Paused by <span className="font-mono text-xs">interrupt()</span>. It will carry on at <span className="font-mono text-xs">{d.waiting_at.join(", ")}</span>. The state is in a file, so restarting the process does not lose it. The free host clears its disk when it sleeps, so production would use Postgres.</> : "This run has finished. Nothing is waiting."}</p>
      <div>
        <H>{d.saved.length} checkpoints in {d.store}</H>
        <HoodTable head={["Step", "Next node", "State fields written"]} rows={d.saved.map((s) => [s.step, <span key="n" className="font-mono text-xs">{s.next.join(", ") || "end"}</span>, <span key="w" className="text-xs">{s.wrote.join(", ") || "none"}</span>])} />
      </div>
      <div>
        <H>The shared state now</H>
        <dl className="space-y-1 text-xs">{Object.entries(d.state).map(([k, v]) => (
          <div key={k} className="rounded-md bg-muted px-2 py-1.5"><dt className="font-mono font-semibold text-foreground">{k} <span className="font-sans font-normal text-muted-foreground">{v.type}, {fmtNum(v.bytes)} characters</span></dt><dd className="truncate font-mono text-muted-foreground">{v.preview}</dd></div>))}</dl>
      </div>
    </div>
  );
}

export const LIVE = { days: Days, calibration: Calibration, gate: GateNow, tools: Tools, saved: Saved };
export type LiveId = keyof typeof LIVE;
