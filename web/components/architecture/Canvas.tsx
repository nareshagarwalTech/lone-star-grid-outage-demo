"use client";

import { useEffect, useRef } from "react";
import { FAMILY_OF, type ArchNode, type ArchView, type Family, type FlowStep } from "@/lib/aiArchitecture";
import { FAMILY, Glyph, colorOf } from "./Glyph";

export const WIDTH = 1100;
export const HEIGHT = 560;
export const radius = (n: ArchNode) => n.size ?? (n.small ? 20 : 26);
type Pt = { x: number; y: number; r: number };

/** A curved line between two parts, stopping at their edges. `bend` pushes the middle sideways. */
function curve(a: Pt, b: Pt, bend = 0): string {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
  const cut = (p: Pt, tx: number, ty: number, gap: number) => {
    const l = Math.hypot(tx - p.x, ty - p.y) || 1;
    return [p.x + ((tx - p.x) / l) * (p.r + gap), p.y + ((ty - p.y) / l) * (p.r + gap)];
  };
  const f = (v: number[]) => v.map((n) => n.toFixed(1)).join(" ");
  if (bend || Math.abs(dx) < 60 || Math.abs(dy) < 30) {
    const c = [(a.x + b.x) / 2 - (dy / len) * bend * 2, (a.y + b.y) / 2 + (dx / len) * bend * 2];
    return `M${f(cut(a, c[0], c[1], 4))}Q${f(c)} ${f(cut(b, c[0], c[1], 7))}`;
  }
  const mx = dx * 0.42;
  return `M${f(cut(a, a.x + mx, a.y + dy * 0.12, 4))}C${f([a.x + mx, a.y + dy * 0.12])} ${f([b.x - mx, b.y - dy * 0.12])} ${f(cut(b, b.x - mx, b.y - dy * 0.12, 7))}`;
}

/** The way data travels for one step, whichever way round the connection was drawn. */
function route(view: ArchView, at: (id: string) => Pt, from: string, to: string): string {
  const same = view.edges.find((e) => e.from === from && e.to === to);
  const back = same ? undefined : view.edges.find((e) => e.from === to && e.to === from);
  return curve(at(from), at(to), same?.bend ?? -(back?.bend ?? 0));
}

export const stepFrom = (steps: FlowStep[], i: number) => steps[i]?.from ?? steps[i - 1]?.at;

function Comet({ d, color, still }: { d: string; color: string; still: boolean }) {
  const refs = useRef<(SVGAnimationElement | null)[]>([]);
  useEffect(() => { refs.current.forEach((el, i) => el?.beginElementAt(i * 0.05)); }, []);
  if (still) return null;
  return (
    <g pointerEvents="none">
      {[7, 5, 3.6, 2.6].map((r, i) => (
        <circle key={r} r={r} fill={i ? color : "var(--foreground)"} opacity={i ? 0.8 - i * 0.15 : 1}>
          <animateMotion ref={(el) => { refs.current[i] = el as SVGAnimationElement | null; }} path={d} dur="0.85s" begin="indefinite" fill="freeze" calcMode="spline" keyTimes="0;1" keyPoints="0;1" keySplines="0.4 0 0.3 1" />
        </circle>
      ))}
    </g>
  );
}

/** Splits a name at the space nearest its middle, so it can be larger on a narrow screen. */
function twoLines(name: string): string[] {
  const spaces = [...name].flatMap((c, i) => (c === " " ? [i] : []));
  if (name.length < 11 || !spaces.length) return [name];
  const cut = spaces.reduce((a, b) => (Math.abs(b - name.length / 2) < Math.abs(a - name.length / 2) ? b : a));
  return [name.slice(0, cut), name.slice(cut + 1)];
}

/** What this step hands on, shown beside the part it came from. */
function Payload({ text, x, y, width }: { text: string; x: number; y: number; width: number }) {
  const short = text.length > 46 ? `${text.slice(0, 45)}…` : text;
  const w = short.length * 6.3 + 20;
  const left = Math.min(Math.max(6, x - w / 2), width - w - 6);
  return (
    <g pointerEvents="none" className="lsg-pop">
      <rect x={left} y={y - 12} width={w} height={24} rx={12} fill="var(--foreground)" />
      <text x={left + w / 2} y={y + 4} textAnchor="middle" fontSize={11.5} fontWeight={600} fill="var(--card)">{short}</text>
    </g>
  );
}

export interface CanvasProps {
  view: ArchView; steps: FlowStep[] | null; step: number; lens: Family | null; selected: string | null; still: boolean;
  onPick: (n: ArchNode) => void; className?: string;
  /** Another arrangement of the same parts, for a tall screen. */
  tall?: { width: number; height: number; at: Record<string, [number, number]> };
}

export default function Canvas({ view, steps, step, lens, selected, still, onPick, className = "", tall }: CanvasProps) {
  const W = tall?.width ?? WIDTH, H = tall?.height ?? HEIGHT;
  const pos = new Map(view.nodes.map((n) => [n.id, { x: tall?.at[n.id]?.[0] ?? n.x, y: tall?.at[n.id]?.[1] ?? n.y, r: tall ? Math.min(radius(n), 34) * 0.86 : radius(n) }]));
  const at = (id: string) => pos.get(id)!;
  const near = selected ? new Set(view.edges.flatMap((e) => (e.from === selected || e.to === selected ? [e.from, e.to] : []))) : null;
  const inFlow = steps ? new Set(steps.flatMap((s, i) => [s.at, stepFrom(steps, i) ?? s.at])) : null;
  const now = steps?.[step];
  const from = steps ? stepFrom(steps, step) : undefined;
  const legs = steps ? steps.map((s, i) => ({ i, from: stepFrom(steps, i), to: s.at })).filter((l) => l.from && l.from !== l.to) : [];
  const legOn = (a: string, b: string) => legs.some((l) => (l.from === a && l.to === b) || (l.from === b && l.to === a));
  const lit = (n: ArchNode) => (inFlow ? inFlow.has(n.id) : lens ? FAMILY_OF[n.kind] === lens : near ? near.has(n.id) || n.id === selected : true);
  const nowNode = now && view.nodes.find((n) => n.id === now.at);
  const tone = now?.tone === "fail" ? "var(--destructive)" : nowNode ? colorOf(nowNode.kind) : "var(--foreground)";

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={className} role="group" aria-label={`Diagram: ${view.title}`}>
      <defs>
        <pattern id="arch-dots" width={22} height={22} patternUnits="userSpaceOnUse"><circle cx={2} cy={2} r={0.9} fill="var(--secondary-hover)" opacity={0.55} /></pattern>
        <marker id="arch-arrow" viewBox="0 0 8 8" refX={6} refY={4} markerWidth={5} markerHeight={5} orient="auto"><path d="M0 0L8 4 0 8z" fill="var(--muted-foreground)" /></marker>
      </defs>
      <rect width={W} height={H} fill="url(#arch-dots)" />
      {!tall && view.regions.map((r) => (
        <g key={r.label}>
          <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={38} fill={FAMILY[r.tone].color} fillOpacity={0.055} stroke={FAMILY[r.tone].color} strokeOpacity={0.3} strokeDasharray="2 6" strokeLinecap="round" />
          <text x={r.x + 22} y={r.y + 19} fontSize={11} fontWeight={600} fill={FAMILY[r.tone].color}>{r.label}</text>
        </g>
      ))}

      {view.edges.map((e, i) => {
        const d = curve(at(e.from), at(e.to), tall ? 0 : e.bend);
        const quiet = inFlow ? !legOn(e.from, e.to) : lens ? true : near ? e.from !== selected && e.to !== selected : false;
        return (
          <g key={`${e.from}-${e.to}`} opacity={quiet ? 0.22 : tall && !inFlow ? 0.6 : 1} className="transition-opacity duration-300">
            <path d={d} fill="none" stroke={near && !quiet ? "var(--foreground)" : "var(--muted-foreground)"} strokeWidth={near && !quiet ? 2 : 1.3} strokeDasharray={e.optional ? "4 5" : undefined} markerEnd="url(#arch-arrow)" />
            {!still && !inFlow && !lens && !quiet && !e.optional && (
              <circle r={2.3} fill={colorOf(view.nodes.find((n) => n.id === e.from)!.kind)} pointerEvents="none">
                <animateMotion path={d} dur={`${3 + (i % 5) * 0.6}s`} begin={`-${(i * 0.73).toFixed(2)}s`} repeatCount="indefinite" />
              </circle>
            )}
          </g>
        );
      })}
      {legs.filter((l) => l.i <= step).map((l) => {
        const to = view.nodes.find((n) => n.id === l.to)!;
        const current = l.i === step;
        return <path key={l.i} d={route(tall ? { ...view, edges: [] } : view, at, l.from!, l.to)} fill="none" stroke={current ? tone : colorOf(to.kind)} strokeWidth={current ? 3.2 : 2}
          strokeDasharray={current ? "7 5" : undefined} className={current ? "lsg-flow" : undefined} opacity={current ? 1 : 0.6} strokeLinecap="round" pointerEvents="none" />;
      })}

      {view.nodes.map((n) => {
        const p = at(n.id), on = now?.at === n.id, dim = !lit(n);
        const label = tall && n.label.length > 17 ? n.label.replace("Claude ", "").replace(", judge, ", " and ") : n.label;
        return (
          <g key={n.id} data-node={n.id} transform={`translate(${p.x} ${p.y})`} opacity={dim ? 0.24 : 1} role="button" tabIndex={0} aria-pressed={selected === n.id}
            aria-label={`${n.label}${n.sub ? `, ${n.sub}` : ""}. ${n.opens && view.id === "overview" ? "Zoom in" : "Show details"}`}
            className="arch-node cursor-pointer outline-none transition-opacity duration-300"
            onClick={() => onPick(n)} onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); onPick(n); } }}>
            <rect x={-Math.max(38, p.r + 8)} y={-p.r - 6} width={Math.max(76, p.r * 2 + 16)} height={p.r * 2 + 42} fill="transparent" />
            <circle className="arch-focus" r={p.r + 9} fill="none" stroke="var(--foreground)" strokeWidth={2} />
            <g className="arch-pop"><Glyph kind={n.kind} r={p.r} on={on || selected === n.id} /></g>
            {n.opens && view.id === "overview" && (
              <g transform={`translate(${p.r * 0.78} ${-p.r * 0.78})`} aria-hidden="true"><circle r={7.5} fill="var(--foreground)" /><path d="M-3.5 0H3.5M0-3.5V3.5" stroke="var(--border)" strokeWidth={1.7} strokeLinecap="round" /></g>
            )}
            <g textAnchor="middle" stroke="var(--border)" strokeWidth={4} paintOrder="stroke" strokeLinejoin="round">
              {tall ? <text y={p.r + 17} fontSize={13} fontWeight={600} fill="var(--foreground)">{twoLines(label).map((line, i) => <tspan key={line} x={0} dy={i ? 14 : 0}>{line}</tspan>)}</text>
                : <text y={p.r + 17} fontSize={n.small ? 11.5 : 12.5} fontWeight={600} fill="var(--foreground)">{label}</text>}
              {n.sub && !tall && <text y={p.r + 31} fontSize={10.5} fill="var(--foreground)">{n.sub}</text>}
            </g>
          </g>
        );
      })}

      {now && from && from !== now.at && <Comet key={`${view.id}-${step}`} d={route(tall ? { ...view, edges: [] } : view, at, from, now.at)} color={tone} still={still} />}
      {now?.out && nowNode && <Payload key={`p${step}`} text={now.out} x={at(now.at).x} y={at(now.at).y - at(now.at).r - 22 < 14 ? at(now.at).y + at(now.at).r + 48 : at(now.at).y - at(now.at).r - 22} width={W} />}
    </svg>
  );
}
