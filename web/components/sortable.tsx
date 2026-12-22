"use client";

import { useMemo, useState } from "react";
import { Term } from "./ui";

type Sort = { key: string; desc: boolean } | null;

/** Click a column to sort by it, again to flip the direction, a third time for the original order. */
export function useSort<T>(rows: T[], by: Record<string, (r: T) => number | string>, firstDesc: string[] = []) {
  const [sort, setSort] = useState<Sort>(null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const get = by[sort.key], dir = sort.desc ? -1 : 1;
    return [...rows].sort((a, b) => { const x = get(a), y = get(b); return x < y ? -dir : x > y ? dir : 0; });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `by` only holds column getters, which never change
  }, [rows, sort]);
  const toggle = (key: string) => setSort((s) => {
    const first = firstDesc.includes(key);
    return s?.key !== key ? { key, desc: first } : s.desc === first ? { key, desc: !first } : null;
  });
  return { sorted, sort, toggle };
}

/** Column header that sorts. The ⓘ next to it still explains the column. */
export function SortTh({ id, label, term, sort, toggle, className = "", right }: {
  id: string; label: string; term?: string; sort: Sort; toggle: (key: string) => void; className?: string; right?: boolean;
}) {
  const on = sort?.key === id;
  return (
    <th aria-sort={on ? (sort.desc ? "descending" : "ascending") : "none"} className={`${right ? "text-right" : ""} ${className}`}>
      <button onClick={() => toggle(id)} title={`Sort by ${label === "#" ? "rank" : label}`} className="uppercase tracking-wide hover:text-slate-900">
        {label}{on && <span aria-hidden className="ml-0.5 text-sky-700">{sort.desc ? "↓" : "↑"}</span>}
      </button>
      <Term k={term ?? label}>{null}</Term>
    </th>
  );
}
