"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

const EVENT = "lsg-persist";
const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb); // the same site open in another tab
  return () => { window.removeEventListener(EVENT, cb); window.removeEventListener("storage", cb); };
};
const memory = new Map<string, string>(); // a private window may refuse storage: the choice then lasts until reload

/** A small text setting remembered between visits. The server and the first paint use `fallback`. */
export function usePersisted(key: string, fallback: string): [string, (v: string) => void] {
  const read = () => { try { return localStorage.getItem(key) ?? memory.get(key) ?? fallback; } catch { return memory.get(key) ?? fallback; } };
  const value = useSyncExternalStore(subscribe, read, () => fallback);
  const set = useCallback((v: string) => {
    memory.set(key, v);
    try { localStorage.setItem(key, v); } catch { /* kept in memory */ }
    window.dispatchEvent(new Event(EVENT));
  }, [key]);
  return [value, set];
}

export function forget(key: string) {
  memory.delete(key);
  try { localStorage.removeItem(key); } catch { /* nothing was stored */ }
  window.dispatchEvent(new Event(EVENT));
}

/** Closes a small popup on Escape or on a press outside `ref`. */
export function useDismiss(ref: React.RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation(); // only this popup closes, not the menu or panel around it
      close();
      ref.current?.querySelector<HTMLElement>("[aria-expanded]")?.focus();
    };
    const onPress = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPress, true);
    return () => { window.removeEventListener("keydown", onKey, true); window.removeEventListener("pointerdown", onPress, true); };
  }, [ref, open, close]);
}
