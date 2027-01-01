"use client";

import { Card, Kpi } from "@/components/ui";
import { fmtUsd } from "@/lib/api";
import type { Recorded, RecordedRun } from "@/lib/planner";

const ENDS: Record<string, string> = { plan: "Made a plan", cannot_meet: "Said it can't be done", refused: "Refused", stopped: "Stopped early", error: "Failed" };
const WINNER = { planner: "Better than the ranked list", ranked: "Ranked list was better", tie: "No better than the ranked list" };

function badge(r: RecordedRun) {
  const s = r.score;
  if (!s.ended_as_expected) return { text: "Ended the wrong way", tone: "bg-destructive-soft text-destructive ring-destructive/30" };
  if (s.understood === false) return { text: "Misread the goal", tone: "bg-warning-soft text-warning ring-warning/30" };
  if (s.comparison) return { text: WINNER[s.comparison.winner], tone: s.comparison.winner === "planner" ? "bg-success-soft text-success ring-success/30" : "bg-muted text-foreground ring-border" };
  return { text: "Right call", tone: "bg-success-soft text-success ring-success/30" };
}

/** The test goals, scored. Each row opens the real run behind it, at no cost. */
export function RecordedRuns({ data, openId, onOpen }: { data: Recorded; openId: string | null; onOpen: (r: RecordedRun) => void }) {
  const s = data.summary;
  if (!data.runs.length || !s) return null;
  return (
    <Card title="How good is it? Test goals and their recorded runs" tip="Each goal has a correct reading written by hand. The runs used real Claude calls and were recorded once, so opening one is free."
      subtitle={`${s.goals} goals, run once on ${new Date(data.recorded_at ?? "").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} with ${data.model}. Tap one to replay it.`}>
      <div className="grid grid-cols-2 gap-2 @3xl:grid-cols-4">
        <Kpi label="Ended correctly" value={`${s.ended_as_expected} of ${s.goals}`} tip="A plan when one is possible, a clear no when it is not, a refusal when the goal is unsafe." />
        <Kpi label="Goal understood" value={`${s.understood} of ${s.understandable}`} tip="Every limit in the goal was recorded correctly, and none was added." />
        <Kpi label="Beat the ranked list" value={`${s.wins.planner} of ${s.plans}`} hint={`${s.wins_on_limits} because it kept a limit the list broke`} tip="Counted as better when it meets more of the goal's limits, or the same limits with more customers covered." />
        <Kpi label="Average cost" value={fmtUsd(s.usd_average)} hint={`${s.seconds_average} s on average`} tip={`Estimated from list prices. The most expensive run cost ${fmtUsd(s.usd_highest)}.`} />
      </div>
      <ul className="mt-3 divide-y divide-border rounded-lg border border-border">
        {data.runs.map((r) => {
          const b = badge(r);
          return (
            <li key={r.id}>
              <button onClick={() => onOpen(r)} aria-pressed={openId === r.id} className={`flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left text-sm hover:bg-muted ${openId === r.id ? "bg-info-soft" : ""}`}>
                <span className="min-w-0 flex-1 basis-64"><span className="text-foreground">{r.goal}</span><span className="block text-xs text-muted-foreground">{ENDS[r.score.ends] ?? r.score.ends} · {r.score.turns} decisions · {Math.round(r.score.seconds ?? 0)} s · {fmtUsd(r.score.usd)}</span></span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${b.tone}`}>{b.text}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">{s.goals} goals, one run each, after the instructions were improved once using these same goals. That is enough to find faults, but too few to quote as a success rate.</p>
    </Card>
  );
}
