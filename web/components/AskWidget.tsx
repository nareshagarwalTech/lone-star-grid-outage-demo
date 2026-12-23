"use client";

// Floating "Ask Lone Star Grid" chat: a bubble bottom-right on every page that opens a chat panel.
// Shown in both Demo and Learning mode: the assistant is a product feature, not interview notes.
// Hidden on /ask, which shows the full chat. Below 1024px the bubble would cover the page, so Ask is opened from the
// top bar instead and the panel fills a phone screen.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { AskChat } from "./AskChat";

export function AskWidget({ open, setOpen, draft }: { open: boolean; draft: string; setOpen: React.Dispatch<React.SetStateAction<boolean>> }) {
  const path = usePathname();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  // The on-screen keyboard covers the page without resizing it, so keep the panel inside the part still visible.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!open || !vv) return;
    const fit = () => {
      panel.current?.style.setProperty("--vv-top", `${vv.offsetTop}px`);
      panel.current?.style.setProperty("--vv-h", `${vv.height}px`);
    };
    fit();
    vv.addEventListener("resize", fit);
    vv.addEventListener("scroll", fit);
    return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); };
  }, [open]);

  if (path.startsWith("/ask")) return null;
  return (
    <>
      {open && (
        <div ref={panel} role="dialog" aria-label="Ask Lone Star Grid"
          className="fixed bottom-20 right-5 z-50 flex h-[min(620px,calc(100vh-7rem))] w-[min(420px,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-2xl max-lg:bottom-auto max-lg:right-2 max-lg:top-[calc(var(--vv-top,0px)+0.5rem)] max-lg:h-[calc(var(--vv-h,100dvh)-1rem)] max-lg:w-[min(26rem,calc(100vw-1rem))] max-sm:w-[calc(100vw-1rem)]">
          <header className="flex items-center justify-between gap-2 bg-slate-900 px-4 py-2.5 text-white">
            <div>
              <div className="text-sm font-semibold">Ask Lone Star Grid</div>
              <div className="text-[11px] text-slate-300">Architecture, rules, guardrails, data, Databricks · cited answers</div>
            </div>
            <div className="flex items-center gap-1">
              <Link href="/ask" onClick={() => setOpen(false)} title="Open full page"
                className="rounded-md px-2 py-1 text-xs text-slate-300 max-lg:px-3 max-lg:py-2 hover:bg-slate-800 hover:text-white">⤢</Link>
              <button onClick={() => setOpen(false)} aria-label="Close"
                className="rounded-md px-2 py-1 text-sm text-slate-300 max-lg:px-3 max-lg:py-2 hover:bg-slate-800 hover:text-white">✕</button>
            </div>
          </header>
          <AskChat key={draft} compact draft={draft} />
        </div>
      )}
      <button onClick={() => setOpen((o) => !o)} aria-label={open ? "Close Ask Lone Star Grid" : "Open Ask Lone Star Grid"}
        className="fixed bottom-5 right-5 z-50 flex h-12 items-center gap-2 rounded-full bg-slate-900 px-4 text-sm font-semibold text-white shadow-lg ring-1 ring-slate-700 transition hover:bg-slate-800 max-lg:hidden">
        <span className="text-base">{open ? "✕" : "✦"}</span>
        {!open && <span>Ask</span>}
      </button>
    </>
  );
}
