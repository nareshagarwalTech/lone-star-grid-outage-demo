"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "@/components/AppState";
import { BANNER } from "@/lib/banner";
import { LearnNote } from "@/components/ui";
import { CHAPTERS, SCENES, TOTAL_SECONDS } from "@/lib/walkthrough";
import type { ArchLive } from "@/lib/types";
import { H, SceneVisual, STAGE_BG, W } from "./Scenes";

const SPEEDS = [0.75, 1, 1.5, 2];
const fmtT = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Video-style player: scene-by-scene animated story with play/pause, prev/next, scrubbing and speed.
 *  Keyboard: Space play/pause · ←/→ previous/next scene · F fullscreen. */
export default function Player({ live }: { live: ArchLive | null }) {
  const { plain } = useApp();
  const [idx, setIdx] = useState(0);
  const [ms, setMs] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [ended, setEnded] = useState(false);
  const [filled, setFilled] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const scene = SCENES[idx];
  const durMs = scene.dur * 1000;

  // Deep link: ?scene=<id> starts at that scene.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const i = SCENES.findIndex((x) => x.id === q.get("scene"));
    // ?scene=<id>&at=0.8&paused=1 opens a scene at a point, e.g. to present a still frame.
    const at = Math.max(0, Math.min(0.999, Number(q.get("at") ?? 0) || 0));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (i >= 0) { setIdx(i); setMs(at * SCENES[i].dur * 1000); }
    if (q.get("paused") === "1") setPlaying(false);
  }, []);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(100, now - last) * speed;
      last = now;
      setMs((m) => m + dt);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed]);

  // Advance to the next scene when this one ends.
  useEffect(() => {
    if (ms < durMs) return;
    if (idx < SCENES.length - 1) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIdx(idx + 1); setMs(0);
    } else {
      setMs(durMs); setPlaying(false); setEnded(true);
    }
  }, [ms, durMs, idx]);

  const go = useCallback((i: number, at = 0) => {
    setIdx(Math.max(0, Math.min(SCENES.length - 1, i)));
    setMs(at);
    setEnded(false);
  }, []);
  const toggle = useCallback(() => {
    if (ended) { go(0); setPlaying(true); return; }
    setPlaying((v) => !v);
  }, [ended, go]);
  const fullscreen = useCallback(() => {
    const el = boxRef.current;
    if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen();
    else if (el.requestFullscreen) el.requestFullscreen().catch(() => setFilled((f) => !f));
    else setFilled((f) => !f); // iPhones have no fullscreen for page content, so fill the window instead
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || e.metaKey || e.ctrlKey) return;
      if (e.key === " ") { e.preventDefault(); toggle(); }
      else if (e.key === "ArrowRight") go(idx + 1);
      else if (e.key === "ArrowLeft") go(ms > 1500 ? idx : idx - 1);
      else if (e.key === "f" || e.key === "F") fullscreen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, go, idx, ms, fullscreen]);

  const p = Math.min(1, ms / durMs);
  const before = SCENES.slice(0, idx).reduce((a, s) => a + s.dur, 0);
  const elapsed = before + ms / 1000;
  const capO = Math.min(1, ms / 500);

  return (
    <div className="space-y-3">
      <div ref={boxRef} className={`dark overflow-hidden bg-background shadow-lg ring-1 ring-border ${filled ? "fixed inset-0 z-[70] m-0! flex flex-col overflow-y-auto" : "rounded-xl"} [&:fullscreen]:flex [&:fullscreen]:flex-col [&:fullscreen]:justify-center [&:fullscreen]:rounded-none`}>
        {filled && <div className="shrink-0 px-4 pt-2 text-[11px] leading-snug text-warning">{BANNER}</div>}
        {/* title bar */}
        <div className="flex items-center justify-between gap-4 px-5 pt-4 @max-xl:px-4 @max-xl:pt-3">
          <div style={{ opacity: capO }}>
            <div className="text-[11px] font-bold uppercase tracking-widest text-info">
              {String(idx + 1).padStart(2, "0")} / {SCENES.length} · {scene.chapter}
            </div>
            <h2 className="text-xl font-semibold text-foreground">{scene.title}</h2>
          </div>
          <div className="hidden text-right text-[11px] leading-tight text-muted-foreground md:block">
            Lone Star Grid — Demo Utility<br />Synthetic demo data · fictional utility
          </div>
        </div>
        {/* stage */}
        <div className={`relative overflow-x-auto overscroll-x-contain ${filled ? "min-h-40 flex-1" : ""}`}>
          <svg viewBox={`0 0 ${W} ${H}`} className={`block w-full @max-xl:min-w-[40rem] ${filled ? "h-full" : "h-auto"}`} style={{ background: STAGE_BG }} role="img" aria-label={scene.title}>
            <SceneVisual id={scene.id} p={p} plain={plain} live={live} />
          </svg>
          {ended && (
            <button onClick={toggle} className="absolute inset-0 grid place-items-center bg-background/60 text-foreground">
              <span className="rounded-full bg-foreground/10 px-6 py-3 text-lg font-semibold ring-1 ring-foreground/30 hover:bg-foreground/20">↺ Replay the walkthrough</span>
            </button>
          )}
        </div>
        {/* caption */}
        <div className="min-h-[64px] px-5 pb-2 pt-1" style={{ opacity: capO }}>
          <p className="max-w-5xl text-sm leading-relaxed text-foreground">{plain ? scene.plain : scene.tech}</p>
        </div>
        {/* progress */}
        <div className="px-5">
          <div className="flex h-2 gap-0.5 pointer-coarse:h-4">
            {SCENES.map((s, i) => (
              <button key={s.id} data-inline title={`${i + 1}. ${s.title}`} style={{ flexGrow: s.dur }}
                onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); go(i, ((e.clientX - r.left) / r.width) * s.dur * 1000); }}
                className="relative h-full min-w-0 overflow-hidden rounded-sm bg-secondary-hover/70 hover:bg-secondary-hover">
                <span className="absolute inset-y-0 left-0 bg-info" style={{ width: `${i < idx ? 100 : i === idx ? p * 100 : 0}%` }} />
              </button>
            ))}
          </div>
        </div>
        {/* controls */}
        <div className="flex flex-wrap items-center gap-2 px-5 py-3 text-sm text-foreground/80">
          <button onClick={() => go(ms > 1500 ? idx : idx - 1)} className="rounded-md px-2 py-1 hover:bg-muted" title="Previous scene (←)">⏮</button>
          <button onClick={toggle} className="w-24 rounded-md bg-foreground px-3 py-1 font-semibold text-background hover:bg-foreground/90" title="Play / pause (Space)">
            {ended ? "↺ Replay" : playing ? "❚❚ Pause" : "▶ Play"}
          </button>
          <button onClick={() => go(idx + 1)} className="rounded-md px-2 py-1 hover:bg-muted" title="Next scene (→)">⏭</button>
          <span className="ml-1 tabular-nums text-muted-foreground">{fmtT(elapsed)} / {fmtT(TOTAL_SECONDS)}</span>
          <div className="ml-auto flex flex-wrap items-center gap-1">
            {SPEEDS.map((s) => (
              <button key={s} onClick={() => setSpeed(s)}
                className={`rounded px-1.5 py-0.5 text-xs font-semibold ${speed === s ? "bg-secondary-hover text-foreground" : "text-muted-foreground hover:text-foreground"}`}>{s}×</button>
            ))}
            {scene.href && <Link href={scene.href} className="ml-2 rounded-md px-2 py-1 pointer-coarse:py-3 text-xs font-semibold text-info hover:bg-muted @max-md:ml-0">Open <span className="@max-md:hidden">this </span>screen →</Link>}
            <button onClick={fullscreen} className="ml-1 rounded-md px-2 py-1 hover:bg-muted" title="Fullscreen (F)">⛶</button>
          </div>
        </div>
      </div>

      {/* chapter list */}
      <div className="grid grid-cols-1 gap-2 @md:grid-cols-2 @3xl:grid-cols-4">
        {CHAPTERS.map((ch) => {
          const list = SCENES.map((s, i) => ({ s, i })).filter(({ s }) => s.chapter === ch);
          const active = scene.chapter === ch;
          return (
            <div key={ch} className={`rounded-xl border bg-foreground p-2 ${active ? "border-info ring-2 ring-info" : "border-foreground"}`}>
              <div className={`mb-1 text-[10px] font-bold uppercase tracking-wide ${active ? "text-info" : "text-muted-foreground"}`}>{ch}</div>
              {list.map(({ s, i }) => (
                <button key={s.id} onClick={() => { go(i); setPlaying(true); }}
                  className={`block w-full rounded px-1.5 py-1 text-left text-[11px] leading-snug ${i === idx ? "bg-info font-semibold text-info-foreground" : i < idx ? "text-background/70 hover:bg-foreground" : "text-background hover:bg-foreground"}`}>
                  <span className="mr-1 tabular-nums text-muted-foreground">{i + 1}</span>{s.title}
                </button>
              ))}
            </div>
          );
        })}
      </div>

      <LearnNote title={`Say it · scene ${idx + 1}`}>{scene.say}</LearnNote>
    </div>
  );
}
