"use client";

import { useMemo, useRef, useState } from "react";
import { Card, LearnNote } from "@/components/ui";
import { revealIfStacked } from "@/lib/layout";
import { CATEGORIES, CONCEPTS, STATUS_META, coverage, type ConceptStatus } from "@/lib/databricksConcepts";
import { CATEGORY_TONE, STATUS_STYLE } from "@/lib/conceptColours";

/** Every Databricks concept the demo covers: what it is, how Lone Star Grid uses it, where it lives, and its status. */
export default function ConceptAtlas() {
  const [status, setStatus] = useState<ConceptStatus | "all">("all");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState("sdp");
  const detail = useRef<HTMLDivElement>(null);
  const cov = coverage();
  const match = useMemo(() => {
    const s = q.trim().toLowerCase();
    return new Set(CONCEPTS.filter((c) => (status === "all" || c.status === status) &&
      (!s || `${c.name} ${c.what} ${c.use} ${c.where ?? ""}`.toLowerCase().includes(s))).map((c) => c.id));
  }, [status, q]);
  const c = CONCEPTS.find((x) => x.id === sel) ?? CONCEPTS[0];
  const cat = CATEGORIES.find((x) => x.id === c.cat)!;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
        <button onClick={() => setStatus("all")}
          className={`rounded-xl border bg-card px-4 py-3 text-left shadow-sm ${status === "all" ? "border-foreground ring-2 ring-border" : "border-border"}`}>
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Databricks concepts</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums">{cov.total}</div>
          <div className="text-xs text-muted-foreground">across {CATEGORIES.length} areas</div>
        </button>
        {(Object.keys(STATUS_META) as ConceptStatus[]).filter((s) => cov[s] > 0).map((s) => (
          <button key={s} onClick={() => setStatus(status === s ? "all" : s)}
            className={`rounded-xl border bg-card px-4 py-3 text-left shadow-sm ${status === s ? "border-foreground ring-2 ring-border" : "border-border"}`}>
            <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              <span className="h-2 w-2 rounded-full" style={{ background: STATUS_STYLE[s].dot }} />{STATUS_META[s].label}
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{cov[s]}</div>
            <div className="text-xs text-muted-foreground">{s === "built" ? "ran green on the workspace" : s === "ondemand" ? "built, off between demos" : s === "planned" ? "being added to the workspace" : "covered by explanation"}</div>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 items-start gap-4 @wide:grid-cols-[minmax(0,1fr)_340px]">
        <Card title="Concept map" subtitle="Click a concept for what it is, how Lone Star Grid uses it and where the code lives."
          right={<input type="search" aria-label="Search concepts" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search concepts…"
            className="w-52 rounded-lg border border-border px-2.5 py-1 text-sm outline-none focus:border-info" />}>
          <div className="grid grid-cols-1 gap-3 @xl:grid-cols-2 @mid:grid-cols-3">
            {CATEGORIES.map((g) => {
              const items = CONCEPTS.filter((x) => x.cat === g.id);
              return (
                <div key={g.id} className="rounded-xl border border-border p-2.5" style={{ boxShadow: `inset 3px 0 0 ${CATEGORY_TONE[g.id]}` }}>
                  <div className="mb-1.5 flex items-center justify-between">
                    <div className="text-[11px] font-bold uppercase tracking-wide" style={{ color: CATEGORY_TONE[g.id] }}>{g.title}</div>
                    <div className="text-[10px] tabular-nums text-muted-foreground">{items.filter((x) => x.status === "built" || x.status === "ondemand").length}/{items.length}</div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {items.map((x) => {
                      const on = match.has(x.id);
                      return (
                        <button key={x.id} onClick={() => { setSel(x.id); revealIfStacked(detail.current); }}
                          className={`flex items-center gap-1 rounded-md px-1.5 py-0.5 text-left text-[11px] pointer-coarse:py-1.5 ring-1 transition ${sel === x.id ? "bg-foreground text-background ring-foreground" : "bg-card text-foreground ring-border hover:ring-input"} ${on ? "" : "opacity-25"}`}>
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: STATUS_STYLE[x.status].dot }} />{x.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
        <div ref={detail} className="min-w-0 scroll-mt-24 space-y-3">
          <Card title={c.name} subtitle={cat.title}>
            <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${STATUS_STYLE[c.status].pill}`}>{STATUS_META[c.status].label}</span>
            <p className="mt-2 text-sm text-foreground">{c.what}</p>
            <div className="mt-3 rounded-lg bg-primary-soft p-2 text-xs ring-1 ring-ring">
              <div className="font-semibold text-primary">In Lone Star Grid</div>
              <div className="text-foreground">{c.use}</div>
            </div>
            {c.where && <div className="mt-2 rounded bg-muted px-2 py-1 font-mono text-[11px] text-muted-foreground [overflow-wrap:anywhere]">{c.where}</div>}
          </Card>
          {c.say && <LearnNote title="Say it">{c.say}</LearnNote>}
          <div className="rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground">
            <b>How to read the status:</b> built items ran green on the demo workspace from the bundle in <span className="font-mono">databricks/</span>. On-demand items are built but switched off between demos to save credit. Explained items have no sensible place in a demo workspace (real-time streams, external databases, partners), so the tab says how production would use them. Everything runs on synthetic data for a fictional utility.
          </div>
        </div>
      </div>
    </div>
  );
}
