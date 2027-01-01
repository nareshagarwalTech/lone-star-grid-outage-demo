"use client";

import { LearnOnly, Spinner } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import type { PlanChange, ToolCall, ToolResult, Turn } from "@/lib/planner";

/** The tools in the order the planner chose them. Different goals give different rows. */
export function Path({ calls, results }: { calls: ToolCall[]; results: Map<string, ToolResult> }) {
  if (!calls.length) return null;
  return (
    <ol aria-label="Tools used, in order" className="flex flex-wrap gap-1.5">
      {calls.map((c, i) => {
        const r = results.get(c.id);
        const failed = r && (!r.ok || r.result.passes_every_check === false);
        return (
          <li key={c.id} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${!r ? "bg-info-soft text-info ring-info/30" : failed ? "bg-warning-soft text-warning ring-warning/30" : "bg-success-soft text-success ring-success/30"}`}>
            <span className="tabular-nums opacity-70">{i + 1}</span>{c.label}
          </li>
        );
      })}
    </ol>
  );
}

function Change({ c }: { c: PlanChange }) {
  const customers = c.expected_customers;
  return (
    <div className="mt-1.5 rounded-lg bg-muted px-2.5 py-1.5 text-xs text-foreground">
      <b>What changed:</b> {c.lines_added} lines in, {c.lines_removed} out, {customers === 0 ? "same customers covered" : `${Math.abs(customers).toLocaleString("en-US")} ${customers > 0 ? "more" : "fewer"} customers covered`}.
      {c.now_passes.length > 0 && <span className="block text-success">Now passes: {c.now_passes.join("; ")}</span>}
      {c.now_fails.length > 0 && <span className="block text-warning">Now fails: {c.now_fails.join("; ")}</span>}
    </div>
  );
}

function Call({ c, r }: { c: ToolCall; r?: ToolResult }) {
  const failed = r && (!r.ok || r.result.passes_every_check === false);
  const change = r && Object.entries(r.result).find(([k]) => k.startsWith("change_from_"))?.[1] as PlanChange | undefined;
  return (
    <div className="min-w-0">
      <div className="flex items-start gap-2">
        <span aria-hidden className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${!r ? "bg-info-soft text-info" : failed ? "bg-warning-soft text-warning" : "bg-success-soft text-success"}`}>
          {!r ? <Spinner className="h-3 w-3" /> : failed ? "!" : "✓"}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-foreground">{c.label}</div>
          {c.why && <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]"><span className="font-medium text-muted-foreground">Why: </span>{c.why}</p>}
          {r && <p className={`mt-0.5 text-sm [overflow-wrap:anywhere] ${failed ? "text-warning" : "text-foreground"}`}><span className="font-medium text-muted-foreground">{r.ok ? "Result: " : "Refused: "}</span>{r.said}</p>}
          {change && <Change c={change} />}
          {r && (
            <details className="mt-1 text-xs">
              <summary className="cursor-pointer py-1 font-medium text-info hover:underline">Exact input and output</summary>
              <div className="mt-1 grid grid-cols-1 gap-2">
                {([[`Input to ${c.tool}`, c.input], ["Output", r.result]] as const).map(([title, body]) => (
                  <div key={title} className="min-w-0">
                    <div className="font-semibold text-muted-foreground">{title}</div>
                    <pre tabIndex={0} className="max-h-56 overflow-auto rounded-lg bg-foreground p-2 text-[11px] leading-relaxed text-background">{JSON.stringify(body, null, 2)}</pre>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      </div>
    </div>
  );
}

export function Timeline({ turns, results, waiting }: { turns: Turn[]; results: Map<string, ToolResult>; waiting: string | null }) {
  return (
    <ol className="space-y-3">
      {turns.map((t) => (
        <li key={t.turn} className="rounded-lg border border-border p-3">
          <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            <span>Decision {t.turn}</span><span className="tabular-nums normal-case">{t.tokens && `${fmtNum(t.tokens.reused)} of ${fmtNum(t.tokens.new + t.tokens.saved + t.tokens.reused)} tokens reused · `}{Math.round(t.seconds)} s</span>
          </div>
          {t.calls.length === 0
            ? <p className="text-sm text-muted-foreground">Claude asked for no tool in this turn.</p>
            : <div className="space-y-3">{t.calls.map((c) => <Call key={c.id} c={c} r={results.get(c.id)} />)}</div>}
          {t.calls.length > 1 && <LearnOnly><p className="mt-2 text-[11px] text-violet">Claude asked for {t.calls.length} tools at once because none of them needed another&apos;s result.</p></LearnOnly>}
        </li>
      ))}
      {waiting && <li className="flex items-center gap-2 rounded-lg border border-dashed border-info/30 bg-info-soft px-3 py-2.5 text-sm text-info"><Spinner className="h-3.5 w-3.5" /> {waiting}</li>}
    </ol>
  );
}
