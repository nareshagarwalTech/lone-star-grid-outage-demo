"use client";

import Link from "next/link";
import type { Overview } from "@/lib/insideMonitoring";
import { Origin } from "../parts";

export const Replayed = ({ o }: { o: Overview }) => (
  <Origin>{`Saved replay, ${o.saved.recorded_at.slice(0, 10)}${o.saved_fits ? "" : ". The app’s data or seed has changed since"}`}</Origin>
);
export const A = ({ step, children }: { step: string; children: React.ReactNode }) => <Link href={`/inside?layer=monitoring&step=${step}`} scroll={false} className="text-sky-800 underline">{children}</Link>;
export const n1 = (v: number) => v.toFixed(1);
/** A drift score. */
export const sc = (v: number) => v.toFixed(2);
export const longDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
export const shortDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

export type Line = { key: string; name: string; color: string; dashed?: boolean };
export const Legend = ({ lines }: { lines: Line[] }) => (
  <ul className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-800">{lines.map((s) => <li key={s.key} className="flex items-center gap-2"><span aria-hidden className={`w-5 border-t-2 ${s.dashed ? "border-dashed" : ""}`} style={{ borderColor: s.color }} />{s.name}</li>)}</ul>
);
