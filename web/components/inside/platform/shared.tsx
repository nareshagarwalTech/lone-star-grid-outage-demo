"use client";

import Link from "next/link";
import { ErrorBox, Skeleton } from "@/components/ui";
import { PAIRS, STATE, type Overview, type Pair, type State } from "@/lib/insidePlatform";
import { Origin, useLoad } from "../parts";

export const Stack = ({ children }: { children: React.ReactNode }) => <div className="space-y-6">{children}</div>;
export const P = ({ children }: { children: React.ReactNode }) => <p className="max-w-[70ch] text-sm leading-relaxed text-foreground">{children}</p>;
export const B = ({ children }: { children: React.ReactNode }) => <b className="tabular-nums text-foreground">{children}</b>;
export const Head = ({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) => (
  <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-foreground">{children}</h3>{right}</div>
);
export const Live = () => <Origin>Live from the server</Origin>;
export const Kept = ({ o }: { o: Overview }) => <Origin>{`Saved results, ${o.saved.recorded_at.slice(0, 10)}${o.saved_fits ? "" : ". The app’s data has changed since"}`}</Origin>;
export const Go = ({ to, children }: { to: string; children: React.ReactNode }) => <Link href={to} className="text-info underline">{children}</Link>;
export const step = (id: string) => `/inside?layer=platform&step=${id}`;

export function Loaded<T>({ load, id, label = "Loading…", children }: { load: () => Promise<T>; id: string; label?: string; children: (d: T, loading: boolean) => React.ReactNode }) {
  const { data, loading, err, retry } = useLoad(load, id);
  return err ? <ErrorBox error={err} onRetry={retry} /> : !data ? <Skeleton className="h-64" label={label} /> : <>{children(data, loading)}</>;
}

/** Short values, such as a number or a date, stay on one line. The first column is text. `text` lists the other columns that hold text, the rest are numbers. */
export function Table({ head, rows, text = [], strong }: { head: string[]; rows: { id: string; cells: React.ReactNode[] }[]; text?: number[]; strong?: string }) {
  const side = (i: number) => (i && !text.includes(i) ? "text-right" : "text-left");
  return (
    <div className="scroll-x rounded-lg ring-1 ring-border"><table className="w-full text-sm tabular-nums text-foreground">
      <thead className="bg-muted text-xs text-foreground"><tr>{head.map((h, i) => <th key={h} scope="col" className={`px-3 py-2 font-semibold ${side(i)}`}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id} className={`border-t border-border ${r.id === strong ? "bg-info-soft font-semibold text-foreground" : ""}`}>{r.cells.map((c, i) => <td key={i} className={`px-3 py-2 align-top ${side(i)} ${typeof c === "string" && c.length <= 14 ? "whitespace-nowrap" : ""}`}>{c}</td>)}</tr>)}</tbody>
    </table></div>
  );
}

export const Status = ({ state }: { state: State }) => <b className={STATE[state].tone}>{STATE[state].mark} {STATE[state].word}</b>;

export function One({ p, link }: { p: Pair; link?: boolean }) {
  return (
    <li className="border-t border-border py-3 text-sm first:border-t-0">
      <h4 className="font-semibold text-foreground">{link ? <Go to={step(p.step)}>{p.idea}</Go> : p.idea}</h4>
      <dl className="mt-1 grid gap-x-6 gap-y-2 @2xl:grid-cols-[1fr_1fr_12rem]">
        <div><dt className="text-xs text-muted-foreground">On this site</dt><dd className="text-foreground">{p.here}</dd></div>
        <div className="min-w-0"><dt className="text-xs text-muted-foreground">In the Databricks code</dt><dd className="text-foreground">{p.there}<code className="mt-0.5 block font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">{p.file.replace("databricks/", "")}</code></dd></div>
        <div><dt className="text-xs text-muted-foreground">Has it run?</dt><dd><Status state={p.state} /></dd></div>
      </dl>
    </li>
  );
}

/** The words every layer uses for the Databricks side. */
export const FromCode = () => <Origin>From the code, not running here</Origin>;

/** The step's idea on this site and in Databricks, and whether the Databricks side was ever run. */
export function Beside({ id }: { id: string }) {
  const rows = PAIRS.filter((p) => p.step === id);
  return <section><Head right={<FromCode />}>Here and in Databricks</Head><ul className="rounded-lg px-4 ring-1 ring-border">{rows.map((p) => <One key={p.idea} p={p} />)}</ul></section>;
}

const DAY = 86400;
/** A delay in the largest unit that keeps it readable. */
export const delay = (s: number) => {
  const [n, unit] = s >= 2 * DAY ? [s / DAY, "day"] : s >= DAY ? [1, "day"] : s >= 3600 ? [s / 3600, "hour"] : [s / 60, "minute"];
  const v = Math.round(n);
  return `${v} ${unit}${v === 1 ? "" : "s"}`;
};
export const num = (v: number) => v.toLocaleString("en-US");
export const chance = (p: number) => `${(p * 100).toFixed(1)}%`;
export const day = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export const clock = (iso: string) => iso.slice(11, 16);
