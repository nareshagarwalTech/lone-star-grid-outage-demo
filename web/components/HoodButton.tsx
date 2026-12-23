"use client";

import { usePathname } from "next/navigation";
import { openHood, useHood } from "@/lib/hood";
import { hoodTabs } from "@/lib/underHood";

/** The button in a page's header. Nothing on pages without details. */
export function HoodButton() {
  const path = usePathname();
  const { open } = useHood();
  if (!hoodTabs(path).length) return null;
  return (
    <button onClick={() => openHood()} aria-expanded={open} aria-haspopup="dialog"
      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-white px-3 py-1.5 text-sm font-medium text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50 pointer-coarse:py-2">
      <span aria-hidden>⚙</span> Under the hood
    </button>
  );
}
