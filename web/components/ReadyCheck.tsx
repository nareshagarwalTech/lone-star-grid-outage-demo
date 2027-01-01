"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, modeLabel } from "@/lib/api";
import { useApp } from "./AppState";
import { Spinner } from "./ui";

type Line = { name: string; state: "run" | "ok" | "look" | "bad"; note: string };
const PAGES: [string, () => Promise<unknown>][] = [
  ["Map scores", () => api.scores("normal")], ["Power line shapes", () => api.geo()], ["Data hub", () => api.hubTables()], ["Model results", () => api.run()], ["Training steps", () => api.trainingOverview()],
  ["Search index", () => api.ragQuality()], ["Agents", () => api.agentStatus()], ["Agent evals", () => api.agentDesign()], ["Storm Planner recordings", () => api.plannerRecorded()], ["Tools over MCP", () => api.mcp()],
  ["Failure scenarios", () => api.failures()], ["Drift report", () => api.drift()], ["Architecture numbers", () => api.archLive()],
];
const MARK = { run: "", ok: "✓", look: "!", bad: "✕" } as const;
const TONE = { run: "", ok: "bg-success-soft text-success", look: "bg-warning-soft text-warning", bad: "bg-destructive-soft text-destructive" } as const;

/** Loads what each page needs, so the first click of a demo is not a slow one, and says what is not in its starting state. */
export function ReadyCheck({ onClose }: { onClose: () => void }) {
  const { refresh } = useApp();
  const dialog = useRef<HTMLDialogElement>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(true);
  const check = useCallback(async () => {
    setBusy(true); setLines([]);
    const put = (l: Line) => setLines((all) => (all.some((x) => x.name === l.name) ? all.map((x) => (x.name === l.name ? l : x)) : [...all, l]));
    try {
      put({ name: "Server", state: "run", note: "Waking up can take a minute" });
      const t = performance.now(), h = await api.health();
      put({ name: "Server", state: "ok", note: `Answered in ${((performance.now() - t) / 1000).toFixed(1)} s` });
      put(h.llm_configured ? { name: "Claude", state: "ok", note: "Key is set" } : { name: "Claude", state: "look", note: "No key: Ask shows passages, agents use templates" });
      put(h.mode === "normal" ? { name: "Starting state", state: "ok", note: "Normal day" } : { name: "Starting state", state: "look", note: `${modeLabel(h.mode)} is on. Reset Demo goes back to a normal day` });
      put(h.weather_degraded || h.gis_corrupted ? { name: "Data feeds", state: "look", note: "A feed is switched off on Drift & Resilience" } : { name: "Data feeds", state: "ok", note: "All on" });
      const [run, lock] = await Promise.all([api.run("active"), api.presenter()]);
      put(run.champion_metrics.brier_same_rows === undefined ? { name: "Model", state: "look", note: "Trained by an older version. Retrain, then make it active" } : { name: "Model", state: "ok", note: `${run.run_id} has all its test results` });
      put(lock.passcode_required ? { name: "Presenter passcode", state: "ok", note: "On" } : { name: "Presenter passcode", state: "look", note: "Off: anyone with the link can press the buttons" });
      if (h.pending_approvals) put({ name: "Approvals", state: "look", note: `${h.pending_approvals} waiting from earlier runs` });
      for (const [name, load] of PAGES) { // one at a time: the free server has one small CPU
        put({ name, state: "run", note: "" });
        const t0 = performance.now();
        try { await load(); put({ name, state: "ok", note: `${((performance.now() - t0) / 1000).toFixed(1)} s` }); }
        catch (e) { put({ name, state: "bad", note: e instanceof Error ? e.message : String(e) }); }
      }
      void refresh();
    } catch (e) { put({ name: "Server", state: "bad", note: e instanceof Error ? e.message : String(e) }); } finally { setBusy(false); }
  }, [refresh]);
  useEffect(() => { dialog.current?.showModal(); }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the check starts when the dialog opens
  useEffect(() => { void check(); }, [check]);
  const look = lines.filter((l) => l.state === "look" || l.state === "bad").length;
  return (
    <dialog ref={dialog} onClose={onClose} onClick={(e) => { if (e.target === dialog.current) onClose(); }} aria-label="Get ready"
      className="m-auto w-[min(30rem,calc(100vw-1.5rem))] rounded-xl bg-card p-0 text-foreground shadow-lg backdrop:bg-foreground/50">
      <div className="p-5">
        <h2 className="text-lg font-semibold">{busy ? "Getting ready" : look ? `Ready, with ${look} thing${look > 1 ? "s" : ""} to look at` : "Everything is ready"}</h2>
        <p className="mt-1 text-sm text-muted-foreground">Loads every page&apos;s data once. An open tab then keeps the server awake.</p>
        <ul className="mt-3 max-h-[55dvh] space-y-1.5 overflow-y-auto text-sm">{lines.map((l) => (
          <li key={l.name} className="flex items-start gap-2.5">
            {l.state === "run" ? <Spinner className="mt-0.5 h-5 w-5 text-info" /> : <span aria-hidden className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs font-bold ${TONE[l.state]}`}>{MARK[l.state]}</span>}
            <span className="flex-1 font-medium">{l.name}</span><span className="max-w-[60%] text-right tabular-nums text-muted-foreground">{l.note}</span></li>))}</ul>
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={() => void check()} disabled={busy} className="rounded-lg bg-card px-3 py-2 text-sm font-medium ring-1 ring-border hover:bg-muted disabled:text-muted-foreground">Check again</button>
          <button onClick={onClose} className="rounded-lg bg-foreground px-3 py-2 text-sm font-medium text-background hover:bg-foreground/90">Close</button>
        </div>
      </div>
    </dialog>
  );
}
