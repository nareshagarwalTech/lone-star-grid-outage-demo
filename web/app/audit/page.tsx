"use client";

import { Fragment, useEffect, useState } from "react";
import { useApp } from "@/components/AppState";
import { Card, ErrorBox, PageHeader, Skeleton, Term } from "@/components/ui";
import { api } from "@/lib/api";
import type { AuditEntry } from "@/lib/types";

const KIND_STYLE: Record<string, string> = {
  PATROL_FINDING: "bg-sky-50 text-sky-700", STORM_SCORING: "bg-rose-50 text-rose-700", MODEL_TRAIN: "bg-violet-50 text-violet-700", MODEL_ACTIVATED: "bg-violet-100 text-violet-900",
  SEED_RESET: "bg-amber-50 text-amber-700", AGENT_DECISION: "bg-emerald-50 text-emerald-700", GUARDRAIL: "bg-rose-100 text-rose-800",
};

export default function Audit() {
  const { version, bump } = useApp();
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    api.audit(kind || undefined, 300).then((x) => { setRows(x); setErr(null); }).catch((e) => setErr(String(e)));
  }, [kind, version]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = rows?.filter((r) => { const all = `${r.audit_id} ${r.kind} ${r.actor} ${r.summary}`.toLowerCase(); return words.every((w) => all.includes(w)); });
  const kinds = ["", "SEED_RESET", "BOOTSTRAP", "HUB_REBUILD", "MODEL_TRAIN", "MODEL_ACTIVATED", "SCORING_RUN", "STORM_SCORING", "PATROL_FINDING",
    "PATROL_PLAN_EXPORT", "AGENT_RUN", "AGENT_DECISION", "GUARDRAIL", "FAILURE_TOGGLE"];
  return (
    <div>
      <PageHeader about="Who did what" title="Audit Log"
        subtitle="Every reset, rebuild, training run, scoring run, patrol finding and agent decision is recorded in DuckDB. The app only adds rows, and Reset Demo keeps them. The free server starts the log again when it restarts." />
      {err && <ErrorBox error={err} onRetry={bump} />}
      <Card title="Entries" subtitle={shown && `${shown.length === rows?.length ? "" : `${shown.length} of `}${rows?.length} newest entries`} right={
        <div className="flex flex-wrap gap-2">
        <input type="search" aria-label="Search the log" placeholder="Search the log…" value={q} onChange={(e) => setQ(e.target.value)} className="w-44 rounded-md border border-slate-300 px-2 py-1 text-xs" />
        <select aria-label="Filter by kind" value={kind} onChange={(e) => setKind(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1 text-xs">
          {kinds.map((k) => <option key={k} value={k}>{k || "All kinds"}</option>)}
        </select>
        </div>}>
        {!shown ? (!err && <Skeleton className="h-64" label="Loading audit log…" />) : !shown.length ? <p className="py-8 text-center text-sm text-slate-600">No entry matches. Clear the search or pick another kind.</p> : (
          <div className="scroll-x"><table className="@max-wide:min-w-[44rem] w-full text-sm">
            <thead className="text-left text-xs uppercase text-slate-500">
              <tr><th className="py-1">#</th><th>Time (UTC)</th><th><Term>Kind</Term></th><th><Term>Actor</Term></th><th>Summary</th><th><Term>Payload</Term></th></tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <Fragment key={r.audit_id}>
                  <tr key={r.audit_id} className="border-t border-slate-100">
                    <td className="py-1.5 tabular-nums text-slate-500">{r.audit_id}</td>
                    <td className="whitespace-nowrap tabular-nums text-xs text-slate-500">{r.ts.replace("T", " ").slice(0, 19)}</td>
                    <td><span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${KIND_STYLE[r.kind] ?? "bg-slate-100 text-slate-700"}`}>{r.kind}</span></td>
                    <td className="text-xs">{r.actor}</td>
                    <td className="text-sm">{r.summary}</td>
                    <td><button className="text-xs text-sky-700 hover:underline" aria-expanded={open === r.audit_id} aria-label={`${open === r.audit_id ? "Hide" : "Show"} payload of entry ${r.audit_id}`} onClick={() => setOpen(open === r.audit_id ? null : r.audit_id)}>{open === r.audit_id ? "Hide" : "Show"}</button></td>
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
