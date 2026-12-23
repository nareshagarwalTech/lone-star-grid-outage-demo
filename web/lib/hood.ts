"use client";

import { useSyncExternalStore } from "react";

/** What the "Under the hood" drawer shows. Kept outside the pages, so a page, a menu search and a link can all open it. */
export type HoodState = { open: boolean; tab: string | null; trace: { id: string; step?: string } | null };
const CLOSED: HoodState = { open: false, tab: null, trace: null };
export const RUN_TAB = "run";

let state = CLOSED;
let runs: Record<string, string> = {}; // the run on screen, per page
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** Changing topic in an open drawer keeps the trace, so "This run" stays one click away. */
export function openHood(tab: string | null = null) { state = { open: true, tab, trace: state.open ? state.trace : null }; tell(); }
export function openTrace(id: string, step?: string) { state = { open: true, tab: RUN_TAB, trace: { id, step } }; tell(); }
export function closeHood() {
  if (!state.open) return;
  state = CLOSED;
  const url = new URL(window.location.href);
  if (url.searchParams.has("hood")) { url.searchParams.delete("hood"); window.history.replaceState(window.history.state, "", url); } // so a reload does not open it again
  tell();
}

/** A page names the run it is showing, so the drawer can open its trace. */
export function setRunOnScreen(path: string, id: string | null) {
  if ((runs[path] ?? null) === id) return;
  const next = { ...runs };
  if (id) next[path] = id; else delete next[path];
  runs = next;
  tell();
}

export const useHood = () => useSyncExternalStore(subscribe, () => state, () => CLOSED);
const NONE = {};
export const useRunOnScreen = (path: string): string | null => useSyncExternalStore(subscribe, () => runs, () => NONE as typeof runs)[path] ?? null;
