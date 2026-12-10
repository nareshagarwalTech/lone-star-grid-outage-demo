"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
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
  refresh: () => Promise<void>;
  bump: () => void;
  toast: (text: string, kind?: Toast["kind"]) => void;
  toasts: Toast[];
  busy: string | null;
  setBusy: (b: string | null) => void;
  /** Plain-English view for non-technical audiences (default) vs Technical view. Persisted in localStorage. */
  plain: boolean;
  setPlain: (v: boolean) => void;
}

const Ctx = createContext<AppCtx | null>(null);

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [health, setHealth] = useState<Health | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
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

  const refresh = useCallback(async () => {
    try {
      setHealth(await api.health());
      setHealthError(null);
    } catch (e) {
      setHealthError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    const t = setInterval(refresh, 8000);
    return () => clearInterval(t);
  }, [refresh]);

  const toast = useCallback((text: string, kind: Toast["kind"] = "success") => {
    const id = Date.now() + Math.random();
    setToasts((ts) => [...ts, { id, kind, text }]);
    setTimeout(() => setToasts((ts) => ts.filter((t) => t.id !== id)), 4200);
  }, []);

  const bump = useCallback(() => {
    setVersion((v) => v + 1);
    void refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({ health, healthError, version, refresh, bump, toast, toasts, busy, setBusy, plain, setPlain }),
    [health, healthError, version, refresh, bump, toast, toasts, busy, plain, setPlain],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useApp outside provider");
  return c;
}
