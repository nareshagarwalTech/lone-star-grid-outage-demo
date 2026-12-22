"use client";

import { Fragment, useEffect, useState } from "react";
import { useApp } from "@/components/AppState";
import { Card, ErrorBox, PageHeader, Skeleton, Term } from "@/components/ui";
import { api } from "@/lib/api";
import type { AuditEntry } from "@/lib/types";

const KIND_STYLE: Record<string, string> = {
  PATROL_FINDING: "bg-sky-50 text-sky-700", STORM_SCORING: "bg-rose-50 text-rose-700", MODEL_TRAIN: "bg-violet-50 text-violet-700",
  SEED_RESET: "bg-amber-50 text-amber-700", AGENT_DECISION: "bg-emerald-50 text-emerald-700", GUARDRAIL: "bg-rose-100 text-rose-800",
};

export default function Audit() {
  const { version } = useApp();
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [kind, setKind] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    api.audit(kind || undefined, 300).then(setRows).catch((e) => setErr(String(e)));
  }, [kind, version]);
  const kinds = ["", "SEED_RESET", "BOOTSTRAP", "HUB_REBUILD", "MODEL_TRAIN", "SCORING_RUN", "STORM_SCORING", "PATROL_FINDING",
    "PATROL_PLAN_EXPORT", "AGENT_RUN", "AGENT_DECISION", "GUARDRAIL", "FAILURE_TOGGLE"];
  return (
    <div>
      <PageHeader step="Audit & Traces" title="Append-only audit log"
        subtitle="Every reset, rebuild, training run, scoring run, patrol finding and agent decision is recorded in DuckDB. Rows are never updated or deleted." />
      {err && <ErrorBox error={err} />}
      <Card title="Audit log" right={
        <select aria-label="Filter by kind" value={kind} onChange={(e) => setKind(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1 text-xs">
          {kinds.map((k) => <option key={k} value={k}>{k || "All kinds"}</option>)}
        </select>}>
        {!rows ? <Skeleton className="h-64" label="Loading audit log…" /> : (
          <div className="scroll-x"><table className="@max-wide:min-w-[44rem] w-full text-sm">
            <thead className="text-left text-xs uppercase text-slate-500">
              <tr><th className="py-1">#</th><th>Time (UTC)</th><th><Term>Kind</Term></th><th><Term>Actor</Term></th><th>Summary</th><th><Term>Payload</Term></th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Fragment key={r.audit_id}>
                  <tr key={r.audit_id} className="border-t border-slate-100">
                    <td className="py-1.5 tabular-nums text-slate-400">{r.audit_id}</td>
                    <td className="whitespace-nowrap tabular-nums text-xs text-slate-500">{r.ts.replace("T", " ").slice(0, 19)}</td>
                    <td><span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${KIND_STYLE[r.kind] ?? "bg-slate-100 text-slate-700"}`}>{r.kind}</span></td>
                    <td className="text-xs">{r.actor}</td>
                    <td className="text-sm">{r.summary}</td>
                    <td><button className="text-xs text-sky-700 hover:underline" onClick={() => setOpen(open === r.audit_id ? null : r.audit_id)}>{open === r.audit_id ? "Hide" : "Show"}</button></td>
                  </tr>
                  {open === r.audit_id && (
                    <tr key={`${r.audit_id}-p`}><td colSpan={6}><pre className="max-h-72 overflow-auto rounded bg-slate-950 p-3 text-[11px] text-slate-200">{JSON.stringify(r.payload, null, 2)}</pre></td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
}
