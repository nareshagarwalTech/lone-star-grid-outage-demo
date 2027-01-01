import { FAMILY_OF, type Family, type Kind } from "@/lib/aiArchitecture";

export const FAMILY: Record<Family, { color: string; label: string; hint: string }> = {
  model: { color: "var(--violet)", label: "AI models", hint: "Claude, the risk model, and what goes into them" },
  search: { color: "var(--info)", label: "Search", hint: "Finding the right evidence" },
  safety: { color: "var(--warning)", label: "Safety and tests", hint: "Rules, checks, limits and tests" },
  human: { color: "var(--destructive)", label: "People", hint: "Where a person asks or decides" },
  data: { color: "var(--success)", label: "Data and memory", hint: "What is stored, and where" },
  plain: { color: "var(--primary)", label: "Plain code", hint: "Everything else" },
};
export const colorOf = (kind: Kind) => FAMILY[FAMILY_OF[kind]].color;

const LAYERS = [[-12, [-10, 0, 10]], [0, [-15, -5, 5, 15]], [12, [-10, 0, 10]]] as const;
const DOTS = [[-14, -8], [-9, 6], [-3, -14], [4, -4], [9, -12], [13, 3], [5, 10], [-6, 14], [15, 13], [-15, 2]] as const;

/** The drawing inside each part. It shows what the part does, in a 60 by 60 box around 0,0. */
function Art({ kind }: { kind: Kind }) {
  switch (kind) {
    case "llm": return (
      <g>
        {LAYERS.slice(1).map(([x, ys], l) => ys.map((y) => LAYERS[l][1].map((y0) => <path key={`${l}${y}${y0}`} d={`M${LAYERS[l][0]} ${y0}L${x} ${y}`} strokeWidth={0.6} opacity={0.6} />)))}
        {LAYERS.map(([x, ys], l) => ys.map((y) => <circle key={`${x}${y}`} className="lsg-neuron" style={{ animationDelay: `${l * 0.35}s` }} cx={x} cy={y} r={2.4} fill="currentColor" stroke="none" />))}
      </g>);
    case "judge": return <path d="M0-15V13M-8 14H8M-14-9H14M-14-9l-5 12h10zM14-9l-5 12h10z" />;
    case "prompt": return <path d="M-11-15H6l6 6V15H-11zM-6-6H4M-6 0H7M-6 6H2" />;
    case "keyword": return <path d="M-14-11H12M-14-4H3M-14 3H8M-14 10H-4" strokeWidth={3.4} />;
    case "vector": return (
      <g>
        <circle r={17} strokeDasharray="2 3" opacity={0.6} />
        {DOTS.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={1.7} fill="currentColor" stroke="none" opacity={0.75} />)}
        <path d="M0 2L4-4M0 2L5 10M0 2L-9 6" strokeWidth={1} /><circle cy={2} r={3} fill="var(--foreground)" stroke="none" />
      </g>);
    case "fusion": return <g><path d="M-16-11C-4-11-4 0 5 0M-16 11C-4 11-4 0 5 0M5 0H15M11-4l4 4-4 4" /><circle cx={3} r={3.2} fill="currentColor" stroke="none" /></g>;
    case "guard": return <path d="M0-17L14-11V1C14 9 7 14 0 17-7 14-14 9-14 1V-11zM-6 0l4 5 8-9" />;
    case "check": return <path d="M-13-14H13V14H-13zM-8-6l2 2 4-4M2-6H9M-8 5l2 2 4-4M2 5H9" />;
    case "cache": return <g><path d="M-14-12H14V-4H-14zM-14 4H14V12H-14z" /><path d="M2-15L-4 1H4L-2 15" fill="var(--card)" /></g>;
    case "router": return <path d="M-16 0H-5L6-10H15M-5 0L6 10H15M11-14l4 4-4 4M11 6l4 4-4 4" />;
    case "sql": return <g><path d="M-16-12H16V12H-16zM-11-4l4 4-4 4M-3 5H5" /></g>;
    case "store": return <path d="M-13-10C-13-16 13-16 13-10S-13-4-13-10V10C-13 16 13 16 13 10V-10M-13 0C-13 6 13 6 13 0" />;
    case "docs": return <path d="M-6-15H8l6 6V9H-6zM-6-9H-12V15H8V9M-1-5H8M-1 1H8" />;
    case "gate": return <g><circle cy={-8} r={5.5} /><path d="M-11 14C-11 3 11 3 11 14" /><path d="M-17-14V14M17-14V14" strokeWidth={2.6} /></g>;
    case "person": return <g><circle cy={-7} r={6.5} /><path d="M-13 15C-13 1 13 1 13 15" /></g>;
    case "log": return <path d="M-11-15H11V15H-11zM-6-8H6M-6-2H6M-6 4H6M-6 10H1" />;
    case "trace": return <path d="M-15-11H3M-9-3H10M-3 5H6M4 13H15" strokeWidth={3.6} />;
    case "feed": return <g><circle cy={6} r={3} fill="currentColor" /><path d="M-7 0a10 10 0 0 1 14 0M-13-6a18 18 0 0 1 26 0M0 9V16" /></g>;
    case "medallion": return <g><path d="M0-15L16-7 0 1-16-7zM-16 0L0 8 16 0M-16 7L0 15 16 7" /></g>;
    case "trees": return <path d="M-8-14V-8M-8-8L-14-1M-8-8L-2-1M8-6V0M8 0L2 7M8 0L14 7M-14-1V3M-2-1V3M2 7V12M14 7V12" strokeWidth={2} />;
    case "curve": return <g><path d="M-15-15V15H15" opacity={0.6} /><path d="M-12 12C2 11-3-11 13-12" /><path d="M-12 12L13-12" strokeDasharray="2 3" opacity={0.6} /></g>;
    case "bars": return <g><path d="M0-15V15" opacity={0.6} /><path d="M0-10H13M0-3H7M0 4H-10M0 11H-5" strokeWidth={4} /></g>;
    case "map": return <g><path d="M-16 11L-6 3 3 9 16-3" /><path d="M2-15c7 0 8 8 4 12L2 2-2-3C-6-7-5-15 2-15z" fill="var(--card)" /><circle cx={2} cy={-9} r={2} fill="currentColor" /></g>;
    case "list": return <path d="M-14-10H-12M-14 0H-12M-14 10H-12M-6-10H14M-6 0H10M-6 10H5" strokeWidth={3} />;
    case "limit": return <g><path d="M-15 9A16 16 0 1 1 15 9" /><path d="M0 2L8-7" strokeWidth={2.6} /><circle cy={2} r={2.6} fill="currentColor" /></g>;
    case "test": return <path d="M-5-15H5M-3-15V-4L-13 13H13L3-4V-15M-8 5H8" />;
    case "copy": return <path d="M-14-14H6V6H-14zM-6 6V14H14V-6H6" strokeDasharray="4 2.5" />;
    case "tool": return <path d="M9-15a9 9 0 0 0-11 12L-14 9a3.6 3.6 0 0 0 5 5L3 2A9 9 0 0 0 15-9l-6 5-5-5z" />;
    case "browser": return <path d="M-16-12H16V12H-16zM-16-5H16M-12-8.5H-11M-8-8.5H-7" />;
    case "edge": return <path d="M0-15L16 12H-16z" />;
    case "server": return <path d="M-15-13H15V-2H-15zM-15 2H15V13H-15zM-10-7.5H-8M-10 7.5H-8M0-7.5H10M0 7.5H10" />;
    case "lakehouse": return <path d="M-15-2L0-15 15-2M-11 0V6M0 0V6M11 0V6M-16 10C-11 6-6 14 0 10S11 6 16 10M-16 15C-11 11-6 19 0 15S11 11 16 15" />;
    case "key": return <path d="M-6 0a6 6 0 1 1-12 0 6 6 0 0 1 12 0zM-6 0H16V7M9 0V5" transform="translate(1 0)" />;
  }
}

/** One part, drawn at 0,0 with radius `r`. Models are living cores, gates are double rings, the rest are plain discs. */
export function Glyph({ kind, r = 26, on = false }: { kind: Kind; r?: number; on?: boolean }) {
  const color = colorOf(kind);
  const model = kind === "llm" || kind === "judge";
  return (
    <g style={{ color }}>
      {(model || on) && <circle className={model ? "lsg-breathe" : undefined} r={r * 1.45} fill={color} opacity={on ? 0.28 : 0.14} />}
      {kind === "llm" && <circle className="lsg-orbit" r={r * 1.22} fill="none" stroke={color} strokeWidth={1.4} strokeDasharray={`${r * 0.9} ${r * 0.5}`} opacity={0.75} />}
      {kind === "gate" && <circle r={r * 1.2} fill="none" stroke={color} strokeWidth={1.4} strokeDasharray="5 4" />}
      <circle r={r} fill="var(--card)" stroke={color} strokeWidth={on ? 3 : 1.6} />
      <g transform={`scale(${(r * 0.95) / 26})`} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><Art kind={kind} /></g>
    </g>
  );
}

/** The same drawing as a small picture, for lists. */
export function GlyphIcon({ kind, className = "h-11 w-11", on }: { kind: Kind; className?: string; on?: boolean }) {
  return <svg viewBox="-40 -40 80 80" className={`shrink-0 ${className}`} aria-hidden="true"><Glyph kind={kind} on={on} /></svg>;
}
