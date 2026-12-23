"use client";

import { useSyncExternalStore } from "react";
import type { AgentEvent } from "./types";

export type NodeState = "idle" | "running" | "passed" | "retried" | "paused" | "blocked" | "skipped";
export type Graph = "briefing" | "steward";

/** The agent run on screen. Kept outside the page, so opening another page while it works does not lose it. */
export interface AgentRunState {
  graph: Graph;
  storm: string;
  running: boolean;
  id: string | null;
  states: Record<string, NodeState>;
  latencies: Record<string, number>;
  log: AgentEvent[];
  error: string | null;
}

const EMPTY: AgentRunState = { graph: "briefing", storm: "alpha", running: false, id: null, states: {}, latencies: {}, log: [], error: null };
let state = EMPTY;
const listeners = new Set<() => void>();

export const agentRun = {
  get: () => state,
  set: (change: Partial<AgentRunState> | ((s: AgentRunState) => Partial<AgentRunState>)) => {
    state = { ...state, ...(typeof change === "function" ? change(state) : change) };
    listeners.forEach((f) => f());
  },
  /** Forget the run on screen, for a new run or after Reset Demo. */
  clear: () => agentRun.set({ running: false, id: null, states: {}, latencies: {}, log: [], error: null }),
};

const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useAgentRun = () => useSyncExternalStore(subscribe, agentRun.get, () => EMPTY);
