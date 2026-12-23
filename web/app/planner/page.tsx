"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/components/AppState";
import { Path, Timeline } from "@/components/planner/Timeline";
import { PlanResult, type Decision } from "@/components/planner/PlanResult";
import { RecordedRuns } from "@/components/planner/RecordedRuns";
import { Button, Card, ErrorBox, PageHeader, ProgressBar, fmtElapsed } from "@/components/ui";
import { WeatherOff } from "@/components/WeatherOff";
import { api, ApiError, fmtUsd } from "@/lib/api";
import { openTrace, setRunOnScreen } from "@/lib/hood";
import { usePersisted } from "@/lib/persist";
import { readRun, type PlannerEvent, type PlannerStatus, type Recorded, type RecordedRun } from "@/lib/planner";
import { EXAMPLES, type StormId } from "@/lib/plannerExamples";

type Shown = { id: string; goal: string; storm: StormId; events: PlannerEvent[]; live: boolean; recorded?: boolean; decision?: Decision };

const NOT_THERE = "The server does not have the Storm Planner yet. It arrives with the next server update.";
const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function PlannerPage() {
  const { toast } = useApp();
  const [status, setStatus] = useState<PlannerStatus | null>(null);
  const [recorded, setRecorded] = useState<Recorded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [goal, setGoal] = useState("");
  const [storm, setStorm] = useState<StormId>("alpha");
  const [saved, setSaved] = usePersisted("plannerRun", ""); // the last run, so a reload or a locked phone does not lose it
  const [shown, setShown] = useState<Shown | null>(null);
  const [recording, setRecording] = usePersisted("plannerRecording", ""); // the recorded run they had open, until they run their own goal
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const [offline, setOffline] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);
  const opened = useRef(false);

  const load = useCallback(() => {
    setError(null);
    api.plannerStatus().then(setStatus).catch((e) => setError(e instanceof ApiError && e.status === 404 ? NOT_THERE : text(e)));
    api.plannerRecorded().then(setRecorded).catch(() => undefined);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(load, [load]);

  // Bring back the last run once, then ask the server how it stands.
  useEffect(() => {
    if (opened.current || !saved) return;
    opened.current = true;
    try {
      const run = JSON.parse(saved) as Shown;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setShown(run);
      setGoal(run.goal);
      setStorm(run.storm);
      if (!run.live && run.decision === "waiting") {
        api.approvals().then((rows) => {
          const row = rows.find((r) => r.thread_id === run.id);
          const decision: Decision = !row ? "lost" : row.status === "PENDING" ? "waiting" : row.status === "APPROVED" ? "approved" : "rejected";
          setShown((s) => (s?.id === run.id ? { ...s, decision } : s));
        }).catch(() => undefined);
      }
    } catch { /* an old or cut-off copy: start empty */ }
  }, [saved]);

  useEffect(() => {
    if (shown && !shown.recorded) setSaved(JSON.stringify(shown));
  }, [shown, setSaved]);

  // Follow a running plan. The server does the work, so a missed request only delays the screen.
  const liveId = shown?.live ? shown.id : null;
  const seen = useRef(0);
  useEffect(() => { seen.current = shown?.events.length ?? 0; }, [shown]);
  useEffect(() => {
    if (!liveId) return;
    let stop = false, timer: ReturnType<typeof setTimeout>;
    const ask = async () => {
      try {
        const r = await api.plannerRun(liveId, seen.current);
        if (stop) return;
        setOffline(false);
        setNow(r.seconds);
        const fresh = r.events;
        const over = r.state === "finished";
        if (fresh.length || over) {
          setShown((s) => {
            if (s?.id !== liveId) return s;
            const events = [...s.events, ...fresh.filter((e) => e.n > s.events.length)];
            return { ...s, events, live: !over, decision: over && readRun(events).done?.paused ? "waiting" : s.decision };
          });
        }
        if (over) { api.plannerStatus().then(setStatus).catch(() => undefined); return; }
      } catch (e) {
        if (stop) return;
        if (e instanceof ApiError && e.status === 404) {
          setShown((s) => (s?.id === liveId ? { ...s, live: false, events: [...s.events, { n: s.events.length + 1, t: 0, event: "error", message: "The server restarted during this run, so it was lost. Nothing was saved. Run the goal again." }] } : s));
          return;
        }
        setOffline(true);
      }
      timer = setTimeout(ask, 1200);
    };
    ask();
    const onShow = () => { if (document.visibilityState === "visible") { clearTimeout(timer); ask(); } }; // phones pause timers while locked
    document.addEventListener("visibilitychange", onShow);
    return () => { stop = true; clearTimeout(timer); document.removeEventListener("visibilitychange", onShow); };
  }, [liveId]);

  const run = useMemo(() => readRun(shown?.events ?? []), [shown]);
  const kind = run.outcome?.kind;
  const reveal = useCallback(() => requestAnimationFrame(() => {
    const el = resultRef.current;
    if (el && el.getBoundingClientRect().top > window.innerHeight * 0.6) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }), []);

  const start = async () => {
    setStarting(true);
    setStartError(null);
    try {
      const r = await api.plannerStart(goal.trim(), storm);
      opened.current = true;
      setNow(0);
      setRecording("");
      setShown({ id: r.id, goal: r.goal, storm: r.storm_id, events: r.events, live: r.state === "running" });
      reveal();
    } catch (e) { setStartError(text(e)); } finally { setStarting(false); }
  };
  const open = (r: RecordedRun) => {
    setShown({ id: r.id, goal: r.goal, storm: r.storm_id, events: r.events, live: false, recorded: true, decision: "recorded" });
    setRecording(r.id);
    requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  useEffect(() => {
    const r = recording ? recorded?.runs.find((x) => x.id === recording) : undefined;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the choice is only known in the browser
    if (r) setShown((s) => (s?.live || s?.id === r.id ? s : { id: r.id, goal: r.goal, storm: r.storm_id, events: r.events, live: false, recorded: true, decision: "recorded" }));
  }, [recording, recorded]);
  const decide = async (d: "approve" | "reject") => {
    if (!shown) return;
    const done = (decision: Decision) => setShown((s) => (s?.id === shown.id ? { ...s, decision } : s));
    try {
      const r = await api.decide(shown.id, d);
      done(r.status === "APPROVED" ? "approved" : "rejected");
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return done("lost");
      const row = await api.approvals().then((rows) => rows.find((x) => x.thread_id === shown.id)).catch(() => undefined); // the reply may be lost, not the decision
      if (row && row.status !== "PENDING") done(row.status === "APPROVED" ? "approved" : "rejected");
      else toast(`Decision not saved: ${text(e)}`, "error");
    }
  };

  const live = !!shown?.live;
  const traceable = shown && !shown.live && !shown.recorded ? shown.id : null;
  useEffect(() => { setRunOnScreen("/planner", traceable); }, [traceable]);
  const limits = status?.limits;
  const waiting = !live ? null : offline ? "Connection lost. The run goes on at the server. Trying again…" : !run.started ? "Scoring every power line for this storm…"
    : run.thinking ? "Deciding what to do next…" : "Working…";
  const lastUsd = run.done?.usd ?? run.turns.at(-1)?.usd;

  return (
    <div className="space-y-4">
      <PageHeader about="An agent that plans" title="Storm Planner"
        subtitle="Say what the patrol plan should achieve. The agent decides which tools to use, builds a plan, checks it, and changes it until it meets your limits. A person approves the result." />
      <WeatherOff />
      {error && <ErrorBox error={error} onRetry={load} />}
      <Card title="What should the plan achieve?" tip="Write a goal in your own words. Say how many crews there are, and anything that must or must not happen.">
        <form onSubmit={(e) => { e.preventDefault(); start(); }} className="space-y-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Example goals">
            {EXAMPLES.map((x) => (
              <button key={x.label} type="button" disabled={live} onClick={() => { setGoal(x.goal); setStorm(x.storm); }}
                className={`rounded-full px-3 py-1.5 text-xs font-medium ring-1 disabled:opacity-50 pointer-coarse:py-2.5 ${goal === x.goal ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"}`}>{x.label}</button>
            ))}
          </div>
          <textarea aria-label="Goal" value={goal} onChange={(e) => setGoal(e.target.value)} rows={3} maxLength={limits?.goal_characters ?? 400} disabled={live}
            placeholder="For example: 12 crews, hospitals first" className="w-full rounded-lg border border-slate-300 p-3 text-sm leading-relaxed disabled:bg-slate-50 disabled:text-slate-600" />
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Storm" value={storm} disabled={live} onChange={(e) => setStorm(e.target.value as StormId)} className="min-h-10 min-w-0 flex-1 basis-52 rounded-lg border border-slate-300 px-2 text-sm @3xl:max-w-xs">
              {(status?.storms ?? [{ id: "alpha", name: "Storm Alpha" }, { id: "bravo", name: "Storm Bravo" }, { id: "charlie", name: "Storm Charlie" }]).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <Button type="submit" className="min-h-10 px-5" loading={starting || live} disabled={!goal.trim() || !status?.ready}>{live ? `Planning… ${fmtElapsed(Math.round(now))}` : "Make a plan"}</Button>
            {live && <Button variant="secondary" className="min-h-10" onClick={() => { api.plannerStop(shown!.id).catch((e) => toast(text(e), "error")); }}>Stop</Button>}
          </div>
          {startError && <ErrorBox error={startError} onRetry={start} />}
          {status && !status.ready && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{status.message}</p>}
          {limits && <p className="text-xs text-slate-500">It can only propose. A run stops by itself after {limits.turns} decisions, {limits.seconds / 60} minutes or ${limits.usd.toFixed(2)}, whichever comes first.</p>}
        </form>
      </Card>

      {shown && (
        <div ref={resultRef} className="scroll-mt-20">
          {shown.recorded && <p className="mb-3 rounded-lg bg-slate-200 px-3 py-2 text-sm text-slate-800"><b>Recorded run.</b> Real Claude calls, made earlier. Goal: “{shown.goal}”</p>}
          {run.error && !run.outcome && <ErrorBox error={run.error} onRetry={shown.recorded || starting ? undefined : start} />}
          <div className="grid grid-cols-1 items-start gap-4 @wide:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
            {run.outcome && (
              <div className="min-w-0 @wide:order-2"><PlanResult key={shown.id} o={run.outcome} decision={shown.decision ?? (live ? "saving" : "lost")} onDecide={decide} /></div>
            )}
            {(live || run.turns.length > 0) && (
              <Card className="min-w-0" title="What it did, and why" tip="Claude picks each step after reading the results so far. The reason is Claude's own. The result line is written by code from what the tool returned."
                subtitle={run.done ? `${run.turns.length} decisions · ${run.calls.length} tool calls · ${Math.round(run.done.seconds)} s · ${fmtUsd(run.done.usd)}` : `${run.turns.length} decisions so far${lastUsd ? ` · ${fmtUsd(lastUsd)}` : ""}`}>
                {live && <ProgressBar className="mb-3" />}
                <div className="mb-3"><Path calls={run.calls} results={run.results} /></div>
                <p className="sr-only" role="status">{waiting ?? (kind ? "The run has ended." : "")}</p>
                <Timeline turns={run.turns} results={run.results} waiting={waiting} />
                {traceable && <button onClick={() => openTrace(traceable)} className="mt-3 text-xs font-semibold text-sky-800 hover:underline">Full trace: every prompt, reply and cost</button>}
              </Card>
            )}
          </div>
        </div>
      )}
      {recorded && <RecordedRuns data={recorded} openId={shown?.recorded ? shown.id : null} onOpen={open} />}
    </div>
  );
}
