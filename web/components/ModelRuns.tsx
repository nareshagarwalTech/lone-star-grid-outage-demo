"use client";

import { useEffect, useState } from "react";
import { useApp } from "./AppState";
import { Button, Card, ErrorBox, Skeleton } from "./ui";
import { api } from "@/lib/api";
import type { Gate, RunSummary } from "@/lib/types";

const fmt = (c: Gate["checks"][number], v: number) => v.toFixed(c.name === "PR-AUC" ? 3 : 4);
export const gateText = (g: Gate) => g.checks.map((c) => `${c.name} ${fmt(c, c.new)} against ${fmt(c, c.active)}${c.passed ? "" : " (worse)"}`).join(", ");

const same = (g: Gate) => g.checks.every((c) => c.new === c.active);

/** Every stored model. A new one waits here until a person makes it active, and an earlier one can be brought back. */
export function ModelRuns({ busy, onActivate }: { busy: boolean; onActivate: (id: string) => Promise<void> }) {
  const { version } = useApp();
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const [going, setGoing] = useState<string | null>(null);
  useEffect(() => { api.runs().then((r) => { setRuns(r); setErr(null); }).catch((e) => setErr(e instanceof Error ? e.message : String(e))); }, [version, again]);
  const simpler = runs?.find((r) => r.is_active)?.champion_metrics.simpler_model_gate;
  return (
    <Card className="mt-4" title="Trained models" tip="A retrained model is measured on the same rows as the active one. If it is worse, it is refused. If it passes, a person decides when to switch."
      subtitle="A new model waits here. Nothing changes on the other pages until you make it active.">
      {err && <ErrorBox error={err} onRetry={() => setAgain((n) => n + 1)} />}
      {!runs ? !err && <Skeleton className="h-20" label="Loading models…" /> : (
        <ul className="-my-2 divide-y divide-border">{runs.slice(0, 6).map((r) => {
          const g = r.champion_metrics.gate;
          return (
            <li key={r.run_id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 text-sm">
              <div className="min-w-0 flex-1 basis-72">
                <span className="font-mono text-xs font-semibold text-foreground">{r.run_id}</span>
                <span className="block text-xs text-muted-foreground">{g ? <><b className={g.passed ? "text-success" : "text-destructive"}>{g.passed ? "Passed the check" : "Refused"}</b>: {gateText(g)}{same(g) && ". Same data and seed, so it is the same model"}</>
                  : <>First model. PR-AUC {r.champion_metrics.pr_auc.toFixed(3)}, Brier score {r.champion_metrics.brier_score.toFixed(4)}</>}</span>
              </div>
              {r.is_active ? <span className="rounded-full bg-info px-2.5 py-1 text-xs font-semibold text-info-foreground">Active</span>
                : r.blocked ? <span className="max-w-xs text-xs text-muted-foreground">{r.blocked}</span>
                  : <Button variant="secondary" disabled={busy || !!going} loading={going === r.run_id} hint="Uses this model everywhere and scores all 1,200 segments again. You can switch back the same way."
                      onClick={async () => { setGoing(r.run_id); await onActivate(r.run_id); setGoing(null); }}>Make active</Button>}
            </li>);
        })}</ul>
      )}
      {simpler && !simpler.passed && <p className="mt-4 text-xs text-muted-foreground">For comparison, the logistic regression would be <b className="text-destructive">refused</b> by the same check: {gateText(simpler)}.</p>}
    </Card>
  );
}
