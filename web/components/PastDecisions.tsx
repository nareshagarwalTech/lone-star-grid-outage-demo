"use client";

import { useState } from "react";
import type { Approval } from "@/lib/types";
import { Card } from "./ui";

const LOOK: Record<string, [string, string]> = {
  approve: ["Approved", "bg-success-soft text-success"], edit: ["Approved with edits", "bg-info-soft text-info"], reject: ["Rejected", "bg-secondary-hover text-foreground"],
};
const when = (t?: string | null) => (t ? new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");

/** What people decided on earlier drafts, with the draft next to the text that was issued. */
export function PastDecisions({ rows }: { rows: Approval[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!rows.length) return null;
  return (
    <Card title="Past decisions" subtitle="Who decided, and what was issued. Open one to read it.">
      <ul className="-my-2">{rows.slice(0, 8).map((a) => {
        const [text, tone] = LOOK[a.decision ?? ""] ?? [a.status, "bg-secondary-hover text-foreground"];
        const on = open === a.thread_id, edited = a.decision === "edit" && a.edited_text;
        return (
          <li key={a.thread_id} className="border-t border-border first:border-t-0">
            <button aria-expanded={on} onClick={() => setOpen(on ? null : a.thread_id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-left hover:bg-muted">
              <span className="min-w-0 flex-1 text-sm">
                <span className="font-medium text-foreground">{a.graph_name === "steward" ? "Records to set aside" : `Storm briefing, ${a.payload.context?.scenario_name ?? "storm"}`}</span>
                <span className="block text-xs text-muted-foreground">{a.approver ?? "No name given"} · {when(a.decided_at)}</span>
              </span>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{text}</span>
              <span aria-hidden className="w-3 text-muted-foreground">{on ? "▾" : "▸"}</span>
            </button>
            {on && (
              <div className={`mb-3 grid grid-cols-1 gap-3 ${edited ? "@wide:grid-cols-2" : ""}`}>
                <Text title={edited ? "The draft" : a.decision === "reject" ? "The draft, not issued" : a.graph_name === "steward" ? "The approved proposal" : "Issued as drafted"} text={a.payload.draft_text} />
                {edited && <Text title="Issued, with edits" text={a.edited_text!} />}
              </div>)}
          </li>);
      })}</ul>
    </Card>
  );
}

const Text = ({ title, text }: { title: string; text: string }) => (
  <div className="min-w-0"><div className="mb-1 text-xs font-semibold text-foreground">{title}</div>
    <div className="max-h-72 overflow-y-auto [overflow-wrap:anywhere] whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-xs leading-relaxed text-foreground ring-1 ring-border">{text}</div></div>
);
