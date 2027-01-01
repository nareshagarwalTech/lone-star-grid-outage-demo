"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useApp } from "@/components/AppState";
import { LearnNote } from "@/components/ui";
import {
  FAMILY_OF, SHORT_NAME, VIEWS, VIEW_ORDER, WHERE_LABEL, isView, type ArchNode, type ArchView, type Family, type Flow, type ViewId,
} from "@/lib/aiArchitecture";
import { BANNER } from "@/lib/banner";
import { ARCH_TALK } from "@/lib/learning";
import type { ArchLive } from "@/lib/types";
import Canvas, { HEIGHT, WIDTH } from "./Canvas";
import { FAMILY, GlyphIcon, colorOf } from "./Glyph";

const REDUCED = "(prefers-reduced-motion: reduce)";
const useStill = () => useSyncExternalStore(
  (cb) => { const m = window.matchMedia(REDUCED); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); },
  () => window.matchMedia(REDUCED).matches, () => true);

/** On a smaller or shorter screen the wide drawing is too small to read, so flows become a vertical path instead. */
const roomy = (el: HTMLElement | null) => (el?.clientWidth ?? 0) >= 860 && window.innerHeight >= 620;
const focusOnOpen = (el: HTMLElement | null) => el?.focus({ preventScroll: true });
/** The high-level map again, arranged for a tall screen. */
const TALL = { width: 350, height: 590, at: {
  people: [45, 42], web: [130, 42], api: [215, 42], dbx: [305, 42], ask: [45, 155], briefing: [130, 155], planner: [215, 155], steward: [305, 155],
  guard: [60, 275], search: [175, 275], approve: [292, 275], sonnet: [105, 400], haiku: [235, 400], feeds: [45, 522], hub: [130, 522], ml: [215, 522], watch: [305, 522],
} as Record<string, [number, number]> };

const chip = "min-h-9 rounded-full px-3.5 py-1.5 text-left text-[13px] font-medium transition";
const quietChip = `${chip} bg-muted text-foreground ring-1 ring-input hover:bg-secondary-hover`;
const roundButton = "inline-flex h-10 min-w-10 items-center justify-center rounded-full bg-muted px-3 text-sm font-semibold text-foreground ring-1 ring-input hover:bg-secondary-hover disabled:opacity-40";

function InOut({ step }: { step: Flow["steps"][number] }) {
  if (!step.in && !step.out) return null;
  return (
    <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
      {step.in && <div className="min-w-0"><dt className="inline text-muted-foreground">In: </dt><dd className="inline text-foreground [overflow-wrap:anywhere]">{step.in}</dd></div>}
      {step.out && <div className="min-w-0"><dt className="inline text-muted-foreground">Out: </dt><dd className="inline text-success [overflow-wrap:anywhere]">{step.out}</dd></div>}
    </dl>
  );
}

function Controls({ step, count, playing, onStep, onPlay, onClose }: {
  step: number; count: number; playing: boolean; onStep: (i: number) => void; onPlay: () => void; onClose: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <button className={roundButton} onClick={() => onStep(step - 1)} disabled={step === 0} aria-label="Previous step">←</button>
      <button className={`${roundButton} min-w-20 bg-foreground! text-background! hover:bg-foreground/90!`} onClick={onPlay}>{playing ? "Pause" : step >= count - 1 ? "Replay" : "Play"}</button>
      <button className={roundButton} onClick={() => onStep(step + 1)} disabled={step >= count - 1} aria-label="Next step">→</button>
      <button className={roundButton} onClick={onClose}>All flows</button>
    </div>
  );
}

/** Everything about one part: what it does, where it runs, the code behind it, and the page where it can be seen working. */
function Detail({ node, live, onClose, onOpen }: { node: ArchNode; live: ArchLive | null; onClose: () => void; onOpen: (n: ArchNode) => void }) {
  const { learning } = useApp();
  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-start gap-3">
        <GlyphIcon kind={node.kind} />
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-foreground">{node.label}</h3>
          <div className="text-xs text-foreground/80">{WHERE_LABEL[node.where]}</div>
        </div>
        <button onClick={onClose} aria-label="Close details" className="-mr-1 -mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg text-foreground/80 hover:bg-secondary-hover">×</button>
      </div>
      <p className="text-foreground">{node.what}</p>
      {node.how && <p className="text-foreground/80">{node.how}</p>}
      {live && node.live && <p className="font-medium text-success">Right now: {node.live(live)}</p>}
      {node.facts && (
        <dl className="space-y-1 text-[13px]">
          {node.facts.map(([k, v]) => <div key={k} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2"><dt className="text-muted-foreground">{k}</dt><dd className="text-foreground">{v}</dd></div>)}
        </dl>
      )}
      {node.code && (
        <div className="text-xs text-muted-foreground">In the code
          <ul className="mt-0.5 font-mono text-[11.5px] text-foreground/80">{node.code.map((c) => <li key={c} className="[overflow-wrap:anywhere]">{c.replace(":", " · ")}</li>)}</ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {node.opens && <button onClick={() => onOpen(node)} className={`${chip} bg-foreground text-background hover:bg-foreground/90`}>{node.opens === "lakehouse" ? "Open the Databricks design" : `Zoom into ${SHORT_NAME[node.opens]}`}</button>}
        {node.href && <Link href={node.href} className={quietChip}>{node.hrefLabel ?? "Open this in the app"}</Link>}
        {learning && node.learnHref && <Link href={node.learnHref} className={`${chip} bg-violet-soft text-violet ring-1 ring-violet hover:bg-violet-soft/90`}>{node.learnLabel}</Link>}
      </div>
    </div>
  );
}

function FlowPicker({ view, onFlow, hint }: { view: ArchView; onFlow: (f: Flow) => void; hint?: string }) {
  const normal = view.flows.filter((f) => !f.breaks), broken = view.flows.filter((f) => f.breaks);
  const row = (flows: Flow[], ring: string, mark: string) => (
    <div className="flex flex-wrap gap-2">
      {flows.map((f) => <button key={f.id} onClick={() => onFlow(f)} className={`${quietChip} ${ring}`}><span aria-hidden="true" className={`mr-1.5 ${mark}`}>▶</span>{f.name}</button>)}
    </div>
  );
  return (
    <div className="flex flex-wrap gap-x-8 gap-y-3">
      <div>
        <div className="mb-1.5 text-xs text-foreground/80">Play a flow{hint && `, ${hint}`}</div>
        {row(normal, "", "text-success")}
      </div>
      {broken.length > 0 && (
        <div>
          <div className="mb-1.5 text-xs text-foreground/80">When something goes wrong</div>
          {row(broken, "ring-destructive/60!", "text-destructive")}
        </div>
      )}
    </div>
  );
}

/** One flow as a vertical path, for narrow screens. */
function Path({ view, flow, step, still, onStep, onNode }: { view: ArchView; flow: Flow; step: number; still: boolean; onStep: (i: number) => void; onNode: (n: ArchNode) => void }) {
  const list = useRef<HTMLOListElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    list.current?.children[step]?.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
  }, [step, still]);
  return (
    <ol ref={list} className="mx-auto max-w-xl">
      {flow.steps.map((s, i) => {
        const node = view.nodes.find((n) => n.id === s.at)!;
        const on = i === step, color = s.tone === "fail" ? "var(--destructive)" : colorOf(node.kind);
        return (
          <li key={i} className="relative flex gap-3 pb-4">
            {i < flow.steps.length - 1 && (
              <span aria-hidden="true" className="absolute bottom-0 left-7 top-14 w-0.5 overflow-hidden" style={{ background: i < step ? colorOf(node.kind) : "var(--muted-foreground)" }}>
                {on && !still && <span className="lsg-drop absolute -left-px h-3 w-1 rounded-full bg-foreground" />}
              </span>
            )}
            <button onClick={() => onNode(node)} aria-label={`Details of ${node.label}`} className="h-14 w-14 shrink-0 rounded-full"><GlyphIcon kind={node.kind} on={on} className="h-14 w-14" /></button>
            <button onClick={() => onStep(i)} aria-current={on ? "step" : undefined}
              className={`min-w-0 flex-1 rounded-xl px-3 py-2 text-left transition ${on ? "bg-muted" : i > step ? "opacity-70" : ""}`} style={on ? { boxShadow: `inset 0 0 0 1.5px ${color}` } : undefined}>
              <span className="block text-xs" style={{ color }}>{node.label}{s.tone === "wait" ? ", waiting for a person" : ""}</span>
              <span className="block text-sm font-semibold text-foreground">{s.title}</span>
              <span className="block text-[13px] text-foreground/80">{s.text}</span>
              {on && <InOut step={s} />}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function PartsList({ view, lens, onNode }: { view: ArchView; lens: Family | null; onNode: (n: ArchNode) => void }) {
  return (
    <div className="grid grid-cols-2 gap-1.5 @xl:grid-cols-3">
      {view.nodes.map((n) => (
        <button key={n.id} onClick={() => onNode(n)} className={`flex min-h-14 items-center gap-2 rounded-xl px-1.5 py-1 text-left hover:bg-muted ${lens && FAMILY_OF[n.kind] !== lens ? "opacity-30" : ""}`}>
          <GlyphIcon kind={n.kind} className="h-11 w-11" />
          <span className="min-w-0 text-[13px] font-medium leading-tight text-foreground">{n.label}{n.sub && <span className="block text-xs font-normal text-muted-foreground">{n.sub}</span>}</span>
        </button>
      ))}
    </div>
  );
}

export default function AiArchitecture({ live, onDatabricks }: { live: ArchLive | null; onDatabricks: () => void }) {
  const still = useStill();
  const stage = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState<boolean | null>(null);
  const [viewId, setViewId] = useState<ViewId>("overview");
  const [flowId, setFlowId] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [lens, setLens] = useState<Family | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const [full, setFull] = useState(false);
  const [canFull, setCanFull] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const view = VIEWS[viewId];
  const flow = view.flows.find((f) => f.id === flowId) ?? null;
  const now = flow?.steps[step];
  const node = view.nodes.find((n) => n.id === selected);

  const remember = (v: ViewId, f: string | null) => {
    const q = new URLSearchParams(window.location.search);
    q.delete("tab"); q.delete("flow");
    if (v === "overview") q.delete("view"); else q.set("view", v);
    if (f) q.set("flow", f);
    window.history.replaceState(null, "", `${window.location.pathname}${q.size ? `?${q}` : ""}`);
  };
  const show = useCallback((v: ViewId, f: string | null = null, play = false) => {
    setViewId(v); setFlowId(f); setStep(0); setPlaying(play); setSelected(null); setLens(null); setZoom(null);
    remember(v, f);
  }, []);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search), v = q.get("view"), f = q.get("flow");
    /* eslint-disable react-hooks/set-state-in-effect -- the address and the screen are only known in the browser */
    setCanFull(!!document.fullscreenEnabled);
    const start = isView(v) ? v : "overview";
    setViewId(start);
    if (VIEWS[start].flows.some((x) => x.id === f)) setFlowId(f);
    setWide(roomy(stage.current));
    /* eslint-enable react-hooks/set-state-in-effect */
    const measure = () => setWide(roomy(stage.current));
    const watch = new ResizeObserver(measure);
    if (stage.current) watch.observe(stage.current);
    window.addEventListener("resize", measure);
    const onFull = () => setFull(document.fullscreenElement === stage.current);
    document.addEventListener("fullscreenchange", onFull);
    return () => { watch.disconnect(); window.removeEventListener("resize", measure); document.removeEventListener("fullscreenchange", onFull); if (timer.current) clearTimeout(timer.current); };
  }, []);

  useEffect(() => {
    if (!playing || !flow) return;
    const s = flow.steps[step];
    const t = setTimeout(() => { if (step >= flow.steps.length - 1) setPlaying(false); else setStep(step + 1); },
      2400 + 26 * (s.title.length + s.text.length + (s.in?.length ?? 0) + (s.out?.length ?? 0)));
    return () => clearTimeout(t);
  }, [playing, flow, step]);

  const open = (n: ArchNode) => {
    if (!n.opens) return;
    if (n.opens === "lakehouse") { if (document.fullscreenElement) void document.exitFullscreen(); onDatabricks(); return; }
    const to = n.opens;
    if (still || !wide) { show(to); if (!wide) stage.current?.scrollIntoView({ block: "start" }); return; }
    setSelected(null);
    setZoom({ x: (n.x / WIDTH) * 100, y: (n.y / HEIGHT) * 100 });
    timer.current = setTimeout(() => show(to), 430);
  };
  const pick = (n: ArchNode) => {
    if (viewId === "overview" && !flow) { open(n); if (n.opens) return; }
    setPlaying(false);
    setSelected((cur) => (cur === n.id ? null : n.id));
  };
  /** Brings the whole diagram into the window, so the step text and the moving part are seen together. */
  const bringIntoView = () => { if (wide && !full) stage.current?.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" }); };
  const goTo = (i: number) => { bringIntoView(); setPlaying(false); setSelected(null); setStep(i); };
  const start = (f: Flow) => { bringIntoView(); setFlowId(f.id); setStep(0); setPlaying(true); setSelected(null); setLens(null); remember(viewId, f.id); };
  const closeFlow = () => { setFlowId(null); setPlaying(false); setStep(0); remember(viewId, null); };
  const playPause = () => {
    if (!flow) return;
    if (!playing) bringIntoView();
    setSelected(null);
    if (!playing && step >= flow.steps.length - 1) setStep(0);
    setPlaying(!playing);
  };
  const onKey = (ev: React.KeyboardEvent) => {
    if (ev.key === "Escape" && !document.fullscreenElement) {
      if (selected) setSelected(null); else if (flow) closeFlow(); else if (viewId !== "overview") show("overview");
    } else if (flow && ev.key === "ArrowRight" && step < flow.steps.length - 1) goTo(step + 1);
    else if (flow && ev.key === "ArrowLeft" && step > 0) goTo(step - 1);
  };

  const legend = (
    <div>
      <div className="mb-1.5 text-xs text-foreground/80">Show me only</div>
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(FAMILY) as Family[]).map((f) => (
          <button key={f} aria-pressed={lens === f} title={FAMILY[f].hint} onClick={() => { setSelected(null); setLens(lens === f ? null : f); }}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[13px] ${lens === f ? "bg-foreground font-semibold text-background" : "text-foreground hover:bg-muted"}`}>
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: FAMILY[f].color }} />{FAMILY[f].label}
          </button>
        ))}
      </div>
    </div>
  );
  const flowLinks = flow && (flow.href || viewId === "overview") && (
    <div className="flex flex-wrap gap-2">
      {flow.href && <Link href={flow.href} className="text-[13px] font-medium text-info underline-offset-2 hover:underline">{flow.hrefLabel}</Link>}
      {viewId === "overview" && OVERVIEW_OPENS[flow.id] && <button onClick={() => show(OVERVIEW_OPENS[flow.id])} className="text-[13px] font-medium text-info underline-offset-2 hover:underline">Zoom in to see every step</button>}
    </div>
  );

  return (
    <div>
      <div ref={stage} onKeyDown={onKey} className={`dark scroll-mt-16 bg-background text-foreground ${full ? "flex h-full flex-col overflow-auto" : "rounded-xl"}`}>
        {full && <p className="bg-warning px-4 py-1 text-center text-xs font-medium text-warning-foreground">{BANNER}</p>}
        <nav aria-label="Parts of the architecture" className="flex items-center gap-1 border-b border-border px-3 py-2">
          <div className="flex min-w-0 flex-1 flex-wrap gap-1">
            {VIEW_ORDER.map((v) => (
              <button key={v} onClick={() => show(v)} aria-current={v === viewId ? "page" : undefined}
                className={`min-h-9 shrink-0 rounded-full px-3 text-[13px] font-medium ${v === viewId ? "bg-foreground text-background" : "text-foreground/80 hover:bg-muted hover:text-foreground"}`}>{SHORT_NAME[v]}</button>
            ))}
          </div>
          {canFull && wide && <button onClick={() => { if (full) void document.exitFullscreen(); else void stage.current?.requestFullscreen(); }} className="min-h-9 shrink-0 rounded-full px-3 text-[13px] font-medium text-foreground/80 ring-1 ring-border hover:bg-muted">{full ? "Exit full screen" : "Full screen"}</button>}
        </nav>

        {wide === null ? <div className="aspect-[1100/560]" /> : wide ? (
          <>
            <div className="flex flex-col justify-center border-b border-border px-5 py-3">
              {flow && now ? (
                <div className="flex min-h-24 items-start gap-6">
                  <div className="min-w-0 flex-1" aria-live={playing ? "off" : "polite"}>
                    <div className="text-xs text-muted-foreground">{flow.name}, step {step + 1} of {flow.steps.length}</div>
                    <div className="mt-0.5 text-lg font-semibold text-foreground">{now.title}</div>
                    <p className="text-sm text-foreground">{now.text}</p>
                    <InOut step={now} />
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-3">
                    <Controls step={step} count={flow.steps.length} playing={playing} onStep={goTo} onPlay={playPause} onClose={closeFlow} />
                    {flowLinks}
                  </div>
                </div>
              ) : <FlowPicker view={view} onFlow={start} hint={viewId === "overview" ? "or click any part to zoom in" : "or click any part for details"} />}
            </div>
            <div className={`relative overflow-hidden ${full ? "min-h-0 flex-1" : ""}`}>
              <div key={viewId} className={full ? "h-full" : ""} style={{
                transform: zoom ? "scale(5)" : undefined, opacity: zoom ? 0 : 1, transformOrigin: zoom ? `${zoom.x}% ${zoom.y}%` : undefined,
                transition: zoom ? "transform 0.43s cubic-bezier(0.6,0,0.9,0.5), opacity 0.4s ease-in 0.08s" : undefined,
              }}>
                <div className={`lsg-arrive ${full ? "h-full" : ""}`}>
                  <Canvas view={view} steps={flow?.steps ?? null} step={step} lens={lens} selected={selected} still={still} onPick={pick} className={full ? "h-full w-full" : "block h-auto max-h-[max(26rem,calc(100dvh-15.5rem))] w-full"} />
                </div>
              </div>
              {node && (
                <aside aria-label={`Details of ${node.label}`} className={`lsg-pop absolute inset-y-3 w-80 overflow-y-auto rounded-xl bg-card/95 p-4 shadow-lg ring-1 ring-input ${node.x > WIDTH / 2 ? "left-3" : "right-3"}`}>
                  <Detail node={node} live={live} onClose={() => setSelected(null)} onOpen={open} />
                </aside>
              )}
            </div>
            <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 border-t border-border px-5 py-4">
              <p className="max-w-md text-sm text-foreground">{view.summary}</p>
              {legend}
            </div>
          </>
        ) : (
          <div className="space-y-5 px-3 py-4 @xl:px-5">
            <div>
              <h2 className="text-lg font-semibold text-foreground">{view.title}</h2>
              <p className="mt-1 text-sm text-foreground/80">{view.summary}</p>
            </div>
            {flow ? (
              <>
                <div className="text-sm font-medium text-foreground">{flow.name}{flow.example && <span className="block text-[13px] font-normal text-muted-foreground">Example: {flow.example}</span>}</div>
                <Path key={`${viewId}-${flow.id}`} view={view} flow={flow} step={step} still={still} onStep={goTo} onNode={(n) => { setPlaying(false); setSelected(n.id); }} />
                {flowLinks}
                <div className="sticky bottom-3 z-10 mx-auto flex w-fit max-w-full items-center gap-2 rounded-full bg-background/95 p-1.5 shadow-lg ring-1 ring-border">
                  <Controls step={step} count={flow.steps.length} playing={playing} onStep={goTo} onPlay={playPause} onClose={closeFlow} />
                </div>
              </>
            ) : (
              <>
                {viewId === "overview" && (
                  <div className="lsg-arrive">
                    <p className="mb-1 text-center text-[13px] text-foreground/80">Tap any part to zoom in</p>
                    <Canvas view={view} steps={null} step={0} lens={lens} selected={null} still={still} onPick={pick} tall={TALL} className="mx-auto block h-auto w-full max-w-md" />
                  </div>
                )}
                <FlowPicker view={view} onFlow={start} />
                {legend}
                {viewId !== "overview" && <PartsList view={view} lens={lens} onNode={(n) => setSelected(n.id)} />}
              </>
            )}
            {/* Portalled: in some browsers "fixed" inside the page container follows the container, not the screen. */}
            {node && createPortal(
              <div className="fixed inset-0 z-[1050] flex items-end bg-overlay" onClick={() => setSelected(null)}>
                <div ref={focusOnOpen} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Details of ${node.label}`} onClick={(ev) => ev.stopPropagation()} className="lsg-pop mx-auto max-h-[80dvh] outline-none w-full max-w-xl overflow-y-auto rounded-t-xl bg-card p-4 pb-8 text-foreground ring-1 ring-input">
                  <Detail node={node} live={live} onClose={() => setSelected(null)} onOpen={open} />
                </div>
              </div>, document.body)}
          </div>
        )}
      </div>
      <LearnNote title="How to talk through this view" className="mt-4">{ARCH_TALK[viewId]}</LearnNote>
    </div>
  );
}

/** Which low-level view shows a high-level flow in full. */
const OVERVIEW_OPENS: Record<string, ViewId> = { ask: "ask", briefing: "briefing", planner: "planner", steward: "steward", judge: "quality", risk: "model" };
