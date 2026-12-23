"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { Health } from "@/lib/types";

interface Toast {
  id: number;
  kind: "success" | "error" | "info";
  text: string;
}

interface AppCtx {
  health: Health | null;
  healthError: string | null;
  version: number; // bump to make pages refetch after global changes (reset, rescore)
  resets: number; // goes up on Reset Demo: pages drop what they were showing
  markReset: () => void;
  refresh: () => Promise<void>;
  bump: () => void;
  toast: (text: string, kind?: Toast["kind"]) => void;
  toasts: Toast[];
  dismissToast: (id: number) => void;
  busy: string | null;
  setBusy: (b: string | null) => void;
  /** Plain-English view for non-technical audiences (default) vs Technical view. Persisted in localStorage. */
  plain: boolean;
  setPlain: (v: boolean) => void;
  /** Learning mode shows interview-prep notes, Q&A and detailed tooltips. Demo mode (default) hides them for screen sharing. */
  learning: boolean;
  setLearning: (v: boolean) => void;
}

const Ctx = createContext<AppCtx | null>(null);

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [health, setHealth] = useState<Health | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [resets, setResets] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [plain, setPlainState] = useState(true);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (localStorage.getItem("viewMode") === "technical") setPlainState(false);
  }, []);
  const setPlain = useCallback((v: boolean) => {
    setPlainState(v);
    try { localStorage.setItem("viewMode", v ? "plain" : "technical"); } catch { /* ignore */ }
  }, []);

  const [learning, setLearningState] = useState(false);
  const setLearning = useCallback((v: boolean) => {
    setLearningState(v);
    try { localStorage.setItem("appMode", v ? "learning" : "demo"); } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    // ?mode=learning|demo in the URL wins and is remembered; otherwise use the saved choice.
    const q = new URLSearchParams(window.location.search).get("mode");
    let saved: string | null = null;
    try {
      if (q === "learning" || q === "demo") localStorage.setItem("appMode", q);
      saved = localStorage.getItem("appMode");
    } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLearningState((q ?? saved) === "learning");
    // Ctrl/Cmd + Shift + L flips the mode without reaching for the header.
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        setLearningState((cur) => {
          try { localStorage.setItem("appMode", cur ? "demo" : "learning"); } catch { /* ignore */ }
          return !cur;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const wasDown = useRef(false);
  const refresh = useCallback(async () => {
    try {
      setHealth(await api.health());
      setHealthError(null);
      // API just came back (cold start / restart): make every page refetch its data.
      if (wasDown.current) setVersion((v) => v + 1);
      wasDown.current = false;
    } catch (e) {
      wasDown.current = true;
      setHealthError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, [refresh]);

  const dismissToast = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);
  const toast = useCallback((text: string, kind: Toast["kind"] = "success") => {
    const id = Date.now() + Math.random();
    setToasts((ts) => [...ts, { id, kind, text }]);
    setTimeout(() => dismissToast(id), kind === "error" ? 9000 : 4200); // an error needs time to be read
  }, [dismissToast]);

  const bump = useCallback(() => {
    setVersion((v) => v + 1);
    void refresh();
  }, [refresh]);

  const markReset = useCallback(() => setResets((n) => n + 1), []);

  const value = useMemo(
    () => ({ health, healthError, version, resets, markReset, refresh, bump, toast, toasts, dismissToast, busy, setBusy, plain, setPlain, learning, setLearning }),
    [health, healthError, version, resets, markReset, refresh, bump, toast, toasts, dismissToast, busy, plain, setPlain, learning, setLearning],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useApp outside provider");
  return c;
}
