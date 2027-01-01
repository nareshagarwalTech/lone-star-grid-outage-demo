"use client";

import Link from "next/link";
import { WAY_NAME, inOrder, rankingApi, type About, type Labelled, type Passage, type Way } from "@/lib/insideRanking";
import { Loaded } from "../evaluation/shared";
import { Mono, Origin, Pick } from "../parts";

export { B, Head, Live, Loaded, P, Stack, Table, Yes, pct } from "../evaluation/shared";
export const Saved = ({ date, by }: { date: string; by?: string }) => <Origin>{by ? `Saved ${date}, ${by}` : `Measured ${date}`}</Origin>;
export const To = ({ href, children }: { href: string; children: React.ReactNode }) => <Link href={`/inside?layer=${href}`} scroll={false} className="text-info underline">{children}</Link>;
export const pickButton = "py-1 text-sm text-info underline disabled:opacity-60";
export const Note = ({ children }: { children: React.ReactNode }) => <div className="max-w-[75ch] rounded-lg bg-muted p-4 text-sm leading-relaxed text-foreground">{children}</div>;

export type Chosen = { a: About; id: string; onId: (id: string) => void };
/** Steps 1 to 5 follow the same test question. */
export function OneQuestion({ a, id, onId, children }: Chosen & { children: (d: Labelled) => React.ReactNode }) {
  return (
    <div className="space-y-6">
      <Pick label="Test question" value={id} onChange={onId} options={a.orders.map((r) => ({ id: r.id, label: r.q }))} />
      <Loaded key={id} load={() => rankingApi.question(id)} id={id}>{children}</Loaded>
    </div>
  );
}

/** 30 places from best to worst. A filled square holds a needed fact, and the line marks where sending stops. */
export function Strip({ list, sent, label, needed }: { list: Passage[]; sent: number; label: string; needed: number }) {
  const first = list.findIndex((p) => p.facts?.length) + 1, facts = new Set(list.slice(0, sent).flatMap((p) => p.facts ?? [])).size;
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm"><span className="font-semibold text-foreground">{label}</span><span className="tabular-nums text-foreground">{facts} of {needed} facts sent</span></div>
      <div role="img" aria-label={`${label}: ${first ? `first useful passage at place ${first}` : "no useful passage among the 30"}, ${facts} of ${needed} facts sent`} className="mt-1 grid grid-cols-[repeat(30,minmax(0,1fr))] gap-px @mid:gap-0.5">
        {list.map((p, i) => <span key={p.id} title={`Place ${i + 1}: ${p.id}`} className={`h-6 rounded-sm ${p.facts?.length ? "bg-success" : "bg-secondary-hover"} ${i === sent - 1 ? "mr-px border-r-2 border-foreground @mid:mr-0" : ""}`} />)}
      </div>
    </div>
  );
}
export const StripKey = ({ sent }: { sent: number }) => (
  <p className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
    <span><span className="mr-1.5 inline-block h-3 w-3 rounded-sm bg-success align-[-2px]" />Holds a needed fact</span>
    <span><span className="mr-1.5 inline-block h-3 w-3 rounded-sm bg-secondary-hover align-[-2px]" />Does not</span>
    <span><span className="mr-1.5 inline-block h-3 border-r-2 border-foreground align-[-2px]" />Only the first {sent} are sent to Claude</span>
  </p>
);

export function Strips({ d, ways }: { d: Labelled; ways: Way[] }) {
  return <div className="space-y-4">{ways.map((w) => { const list = inOrder(d.passages, w); return list && <Strip key={w} list={list} sent={d.sent} label={WAY_NAME[w]} needed={d.facts.length} />; })}<StripKey sent={d.sent} /></div>;
}

/** A passage by name, with the text that is read behind it. */
export function Name({ p }: { p: { id: string; section: string; read?: string; text?: string } }) {
  return (
    <details className="min-w-0">
      <summary className="cursor-pointer text-foreground [overflow-wrap:anywhere]"><Mono>{p.id}</Mono><span className="block text-xs text-muted-foreground">{p.section}</span></summary>
      <p className="mt-1 max-h-60 overflow-y-auto whitespace-pre-line text-xs leading-relaxed text-foreground [overflow-wrap:anywhere]">{p.read ?? p.text}</p>
    </details>
  );
}
export const Holds = ({ facts }: { facts: number[] | null }) => (facts === null ? <span className="text-muted-foreground">Not labelled</span> : facts.length ? <b className="whitespace-nowrap text-success">✓ Fact {facts.map((f) => f + 1).join(", ")}</b> : <span className="text-muted-foreground">None</span>);
export const Needed = ({ facts }: { facts: string[] }) => <ol className="list-decimal space-y-1 pl-5 text-sm text-foreground">{facts.map((f) => <li key={f}>{f}</li>)}</ol>;
