"use client";

// Floating "Ask Lone Star Grid" chat: a bubble bottom-right on every page that opens a chat panel.
// Learning mode only for now (Demo mode is screen-shared and stays clean). Hidden on /ask, which shows the full chat.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { AskChat } from "./AskChat";
import { useApp } from "./AppState";

export function AskWidget() {
  const { learning } = useApp();
  const path = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!learning || path.startsWith("/ask")) return null;
  return (
    <>
      {open && (
        <div role="dialog" aria-label="Ask Lone Star Grid"
          className="fixed bottom-20 right-5 z-50 flex h-[min(620px,calc(100vh-7rem))] w-[min(420px,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-2xl">
          <header className="flex items-center justify-between gap-2 bg-slate-900 px-4 py-2.5 text-white">
            <div>
              <div className="text-sm font-semibold">Ask Lone Star Grid</div>
              <div className="text-[11px] text-slate-300">Architecture, rules, guardrails, data, Databricks · cited answers</div>
            </div>
            <div className="flex items-center gap-1">
              <Link href="/ask" onClick={() => setOpen(false)} title="Open full page"
                className="rounded-md px-2 py-1 text-xs text-slate-300 hover:bg-slate-800 hover:text-white">⤢</Link>
              <button onClick={() => setOpen(false)} aria-label="Close"
                className="rounded-md px-2 py-1 text-sm text-slate-300 hover:bg-slate-800 hover:text-white">✕</button>
            </div>
          </header>
          <AskChat compact />
        </div>
      )}
      <button onClick={() => setOpen((o) => !o)} aria-label={open ? "Close Ask Lone Star Grid" : "Open Ask Lone Star Grid"}
        className="fixed bottom-5 right-5 z-50 flex h-12 items-center gap-2 rounded-full bg-slate-900 px-4 text-sm font-semibold text-white shadow-lg ring-1 ring-slate-700 transition hover:bg-slate-800">
        <span className="text-base">{open ? "✕" : "✦"}</span>
        {!open && <span>Ask</span>}
      </button>
    </>
  );
}
