"use client";

/**
 * Animated SVG scenes for /walkthrough. Each scene is a pure function of progress p (0..1),
 * so the player can pause, scrub and change speed without any animation state of its own.
 * Numbers marked "example" are illustrative; everything else mirrors the real app and BUILD_SPEC.md.
 */

import type { SceneId } from "@/lib/walkthrough";
import type { ArchLive } from "@/lib/types";
import { conceptById, STATUS_META } from "@/lib/databricksConcepts";
import { STATUS_STYLE } from "@/lib/conceptColours";

export const W = 960;
export const H = 440;

const C = {
  bg: "var(--background)", panel: "var(--card)", line: "var(--border)", text: "var(--foreground)", dim: "var(--muted-foreground)", faint: "var(--input)",
  sky: "var(--info)", emerald: "var(--success)", amber: "var(--warning)", orange: "var(--orange)", rose: "var(--destructive)", violet: "var(--violet)", indigo: "var(--primary)", teal: "var(--success)",
};

const cl = (x: number) => Math.max(0, Math.min(1, x));
/** Progress of p through the window [a, b], clamped 0..1. */
const seg = (p: number, a: number, b: number) => cl((p - a) / (b - a));
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const frac = (x: number) => x - Math.floor(x);
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- shared primitives ----------

function T({ x, y, children, size = 13, fill = C.text, weight = 500, anchor = "start", o = 1, mono = false }: {
  x: number; y: number; children: React.ReactNode; size?: number; fill?: string; weight?: number;
  anchor?: "start" | "middle" | "end"; o?: number; mono?: boolean;
}) {
  return (
    <text x={x} y={y} fontSize={size} fill={fill} fontWeight={weight} textAnchor={anchor} opacity={o}
      fontFamily={mono ? "ui-monospace, SFMono-Regular, Menlo, monospace" : "inherit"}>{children}</text>
  );
}

function Box({ x, y, w, h, title, sub, c = C.sky, o = 1, hi = 0, size = 12 }: {
  x: number; y: number; w: number; h: number; title: string; sub?: string; c?: string; o?: number; hi?: number; size?: number;
}) {
  return (
    <g opacity={o}>
      {hi > 0 && <rect x={x - 4} y={y - 4} width={w + 8} height={h + 8} rx={12} fill="none" stroke={c} strokeWidth={2} opacity={hi * 0.7} />}
      <rect x={x} y={y} width={w} height={h} rx={9} fill={C.panel} stroke={c} strokeWidth={1.5} />
      <rect x={x} y={y} width={w} height={h} rx={9} fill={c} opacity={0.08 + hi * 0.14} />
      <T x={x + w / 2} y={y + (sub ? h / 2 - 3 : h / 2 + 4)} size={size} weight={650} anchor="middle">{title}</T>
      {sub && <T x={x + w / 2} y={y + h / 2 + 12} size={10} fill={C.dim} anchor="middle">{sub}</T>}
    </g>
  );
}

function Arrow({ x1, y1, x2, y2, c = C.faint, o = 1, t = 1, dash = false }: {
  x1: number; y1: number; x2: number; y2: number; c?: string; o?: number; t?: number; dash?: boolean;
}) {
  const ex = lerp(x1, x2, t), ey = lerp(y1, y2, t);
  const a = Math.atan2(y2 - y1, x2 - x1);
  return (
    <g opacity={o}>
      <line x1={x1} y1={y1} x2={ex} y2={ey} stroke={c} strokeWidth={1.8} strokeDasharray={dash ? "4 4" : undefined} />
      {t > 0.98 && (
        <path d={`M${x2},${y2} l${-8 * Math.cos(a - 0.45)},${-8 * Math.sin(a - 0.45)} M${x2},${y2} l${-8 * Math.cos(a + 0.45)},${-8 * Math.sin(a + 0.45)}`} stroke={c} strokeWidth={1.8} fill="none" />
      )}
    </g>
  );
}

function Dot({ x, y, r = 4, c = C.sky, o = 1 }: { x: number; y: number; r?: number; c?: string; o?: number }) {
  return (
    <g opacity={o}>
      <circle cx={x} cy={y} r={r * 2.2} fill={c} opacity={0.18} />
      <circle cx={x} cy={y} r={r} fill={c} />
    </g>
  );
}

function Counter({ x, y, label, value, c = C.text, o = 1, size = 26 }: { x: number; y: number; label: string; value: string; c?: string; o?: number; size?: number }) {
  return (
    <g opacity={o}>
      <T x={x} y={y} size={size} weight={700} fill={c}>{value}</T>
      <T x={x} y={y + 16} size={11} fill={C.dim}>{label}</T>
    </g>
  );
}

function Tag({ x, y, text, c = C.sky, o = 1, mono = true }: { x: number; y: number; text: string; c?: string; o?: number; mono?: boolean }) {
  const w = text.length * (mono ? 6.6 : 6.2) + 14;
  return (
    <g opacity={o}>
      <rect x={x} y={y - 13} width={w} height={19} rx={5} fill={c} opacity={0.16} />
      <rect x={x} y={y - 13} width={w} height={19} rx={5} fill="none" stroke={c} strokeWidth={1} opacity={0.6} />
      <T x={x + 7} y={y + 1} size={11} fill={c} mono={mono} weight={600}>{text}</T>
    </g>
  );
}

// ---------- network geometry (seeded, shared by grid + storm scenes) ----------

interface Seg { x1: number; y1: number; x2: number; y2: number; feeder: number; risk: number }
const NET = (() => {
  const r = rng(42);
  const subs = Array.from({ length: 8 }, (_, i) => {
    const col = i % 4, row = Math.floor(i / 4);
    return { x: 110 + col * 135 + (r() - 0.5) * 40, y: 120 + row * 190 + (r() - 0.5) * 40 };
  });
  const segs: Seg[] = [];
  const feeders: { pts: [number, number][]; sub: number }[] = [];
  subs.forEach((s, si) => {
    for (let f = 0; f < 5; f++) {
      const ang = (f / 5) * Math.PI * 2 + r() * 0.6;
      const pts: [number, number][] = [[s.x, s.y]];
      let x = s.x, y = s.y;
      for (let k = 0; k < 4; k++) {
        x += Math.cos(ang + (r() - 0.5) * 0.7) * (16 + r() * 10);
        y += Math.sin(ang + (r() - 0.5) * 0.7) * (14 + r() * 9);
        x = Math.max(30, Math.min(610, x)); y = Math.max(30, Math.min(410, y));
        pts.push([x, y]);
      }
      const fi = feeders.length;
      feeders.push({ pts, sub: si });
      for (let k = 0; k < pts.length - 1; k++)
        segs.push({ x1: pts[k][0], y1: pts[k][1], x2: pts[k + 1][0], y2: pts[k + 1][1], feeder: fi, risk: r() });
    }
  });
  return { subs, feeders, segs };
})();

function riskColor(v: number) {
  return v >= 0.45 ? C.rose : v >= 0.25 ? C.orange : v >= 0.12 ? C.amber : C.emerald;
}

// ---------- scenes ----------

function SceneGrid({ p }: { p: number }) {
  const draw = ease(seg(p, 0.05, 0.55));
  const ask = seg(p, 0.6, 0.75);
  return (
    <g>
      {NET.feeders.map((f, i) => {
        const t = cl(draw * 1.4 - (i / NET.feeders.length) * 0.4);
        const d = "M" + f.pts.map((q) => q.join(",")).join(" L");
        return <path key={i} d={d} pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - t} stroke={C.sky} strokeOpacity={0.55} strokeWidth={2} fill="none" strokeLinecap="round" />;
      })}
      {NET.subs.map((s, i) => (
        <g key={i} opacity={seg(p, 0.02 + i * 0.02, 0.1 + i * 0.02)}>
          <rect x={s.x - 7} y={s.y - 7} width={14} height={14} rx={3} fill={C.amber} />
        </g>
      ))}
      {ask > 0 && NET.segs.filter((_, i) => i % 9 === 0).map((sg, i) => {
        const pulse = 0.5 + 0.5 * Math.sin(p * 40 + i);
        return <circle key={i} cx={(sg.x1 + sg.x2) / 2} cy={(sg.y1 + sg.y2) / 2} r={3 + pulse * 3} fill={C.rose} opacity={ask * (0.25 + pulse * 0.5)} />;
      })}
      <g>
        <Counter x={670} y={80} label="substations" value={fmt(8 * seg(p, 0.02, 0.2))} c={C.amber} />
        <Counter x={670} y={140} label="feeders" value={fmt(40 * seg(p, 0.1, 0.4))} c={C.sky} />
        <Counter x={670} y={200} label="line segments · 30–280 customers each" value={fmt(1200 * seg(p, 0.2, 0.55))} />
        <g opacity={ask}>
          <rect x={660} y={250} width={270} height={120} rx={12} fill={C.panel} stroke={C.rose} strokeOpacity={0.6} />
          <T x={676} y={278} size={15} weight={700} fill={C.rose}>Which segments lose power</T>
          <T x={676} y={298} size={15} weight={700} fill={C.rose}>in the next 72 hours?</T>
          <T x={676} y={326} size={12} fill={C.dim}>Crews can patrol only</T>
          <T x={676} y={350} size={20} weight={700}>12 crews × 8 = 96 / day</T>
        </g>
      </g>
    </g>
  );
}

const FEEDS: { name: string; src: string; kind: "stream" | "batch" | "CDC" | "files" | "app" }[] = [
  { name: "OMS outages", src: "bronze_oms_outages", kind: "CDC" },
  { name: "SCADA events", src: "bronze_scada_events", kind: "stream" },
  { name: "AMI meters", src: "bronze_ami_daily", kind: "stream" },
  { name: "Line sensors", src: "bronze_line_sensors", kind: "batch" },
  { name: "Sensor events", src: "bronze_line_sensor_events", kind: "stream" },
  { name: "Weather observed", src: "bronze_weather", kind: "batch" },
  { name: "72h forecasts", src: "bronze_forecast_scenarios", kind: "batch" },
  { name: "Storm catalog", src: "bronze_storm_catalog", kind: "batch" },
  { name: "LiDAR flights", src: "bronze_lidar_survey", kind: "files" },
  { name: "Pole inspections", src: "bronze_pole_inspections", kind: "files" },
  { name: "Vegetation / trim", src: "bronze_vegetation", kind: "CDC" },
  { name: "Asset registry", src: "bronze_assets", kind: "CDC" },
  { name: "Patrol history", src: "bronze_patrol_history", kind: "app" },
];
const KIND_C: Record<string, string> = { stream: C.sky, batch: C.indigo, CDC: C.violet, files: C.teal, app: C.amber };

function SceneFeeds({ p, live }: { p: number; live: ArchLive | null }) {
  const bx = 690, by = 120;
  const rows = live?.bronze_rows ?? 0;
  return (
    <g>
      {FEEDS.map((f, i) => {
        const col = i < 7 ? 0 : 1;
        const x = 30 + col * 215, y = 40 + (i % 7) * 52 + col * 26;
        const o = seg(p, 0.02 + i * 0.03, 0.1 + i * 0.03);
        const c = KIND_C[f.kind];
        const sx = x + 190, sy = y + 18;
        return (
          <g key={f.name} opacity={o}>
            <rect x={x} y={y} width={190} height={36} rx={8} fill={C.panel} stroke={c} strokeOpacity={0.7} />
            <T x={x + 10} y={y + 15} size={12} weight={650}>{f.name}</T>
            <T x={x + 10} y={y + 29} size={9.5} fill={C.dim} mono>{f.src}</T>
            <T x={x + 182} y={y + 15} size={9} fill={c} anchor="end" weight={700}>{f.kind.toUpperCase()}</T>
            {o > 0.9 && [0, 1, 2].map((k) => {
              const t = frac(p * 4 + i * 0.13 + k / 3);
              return <Dot key={k} x={lerp(sx, bx, t)} y={lerp(sy, by + 90 + (i - 6) * 6, t)} r={2.6} c={c} o={0.9 * (1 - t * 0.3)} />;
            })}
          </g>
        );
      })}
      <g opacity={seg(p, 0.1, 0.25)}>
        <ellipse cx={bx + 110} cy={by} rx={110} ry={22} fill="var(--warning-soft)" stroke={C.amber} />
        <rect x={bx} y={by} width={220} height={190} fill="var(--warning-soft)" />
        <line x1={bx} y1={by} x2={bx} y2={by + 190} stroke={C.amber} />
        <line x1={bx + 220} y1={by} x2={bx + 220} y2={by + 190} stroke={C.amber} />
        <ellipse cx={bx + 110} cy={by + 190} rx={110} ry={22} fill="var(--warning-soft)" stroke={C.amber} />
        <T x={bx + 110} y={by + 6} size={16} weight={750} anchor="middle" fill={C.amber}>BRONZE</T>
        <T x={bx + 110} y={by + 60} size={11} anchor="middle" fill={C.dim}>raw · append-only</T>
        <T x={bx + 110} y={by + 76} size={11} anchor="middle" fill={C.dim}>+ ingested_at, source_system</T>
        <T x={bx + 110} y={by + 120} size={24} weight={700} anchor="middle">{rows ? fmt(rows * seg(p, 0.2, 0.9)) : "13 tables"}</T>
        <T x={bx + 110} y={by + 138} size={11} anchor="middle" fill={C.dim}>{rows ? "rows landed (live)" : "one per feed"}</T>
      </g>
      <g opacity={seg(p, 0.7, 0.85)}>
        {Object.entries(KIND_C).map(([k, c], i) => <Tag key={k} x={480 + i * 92} y={420} text={k} c={c} mono={false} />)}
      </g>
    </g>
  );
}

const DEFECTS = ["DUPLICATE_NATURAL_KEY", "UNKNOWN_SEGMENT", "NEGATIVE_DURATION", "FUTURE_TIMESTAMP", "OUT_OF_RANGE_METRIC"];

function SceneSilver({ p, live }: { p: number; live: ArchLive | null }) {
  const gateX = 470;
  const N = 26;
  const caught = Math.floor(seg(p, 0.15, 0.95) * 5.999);
  return (
    <g>
      <Box x={20} y={150} w={130} h={80} title="Bronze" sub="as received" c={C.amber} />
      <Box x={800} y={150} w={140} h={80} title="Silver" sub="clean · conformed" c={C.text} />
      <Box x={gateX - 80} y={330} w={160} h={70} title="silver_quarantine" sub="raw_key + reason_code" c={C.rose} />
      <line x1={150} y1={190} x2={800} y2={190} stroke={C.line} strokeWidth={22} strokeLinecap="round" />
      <g>
        <rect x={gateX - 14} y={160} width={28} height={60} rx={6} fill={C.panel} stroke={C.violet} />
        <T x={gateX} y={150} size={11} anchor="middle" fill={C.violet} weight={700}>quality rules</T>
      </g>
      {Array.from({ length: N }, (_, i) => {
        const bad = i % 5 === 2;
        const t = frac(p * 2.2 + i / N);
        let x = lerp(160, 790, t), y = 190;
        if (bad && x > gateX) {
          const k = cl((x - gateX) / 120);
          x = gateX + Math.sin(k * 1.4) * 30; y = lerp(190, 340, ease(k));
        }
        const c = bad && t > (gateX - 160) / 630 ? C.rose : bad ? C.amber : C.emerald;
        return <rect key={i} x={x - 9} y={y - 6} width={18} height={12} rx={3} fill={c} opacity={y > 330 ? 0 : 0.95} />;
      })}
      <g>
        <T x={600} y={290} size={12} weight={700} fill={C.dim}>REASON CODES</T>
        {DEFECTS.map((d, i) => <Tag key={d} x={600} y={312 + i * 24} text={d} c={C.rose} o={i < caught ? 1 : 0.15} />)}
      </g>
      <g opacity={seg(p, 0.3, 0.45)}>
        <T x={30} y={300} size={12} weight={700} fill={C.dim}>ALSO</T>
        <T x={30} y={320} size={12}>• dedupe on natural keys</T>
        <T x={30} y={340} size={12}>• conform cause codes & units</T>
        <T x={30} y={360} size={12}>• every event → exactly one segment</T>
        <T x={30} y={380} size={12}>• late arrivals flagged <tspan fill={C.amber} fontFamily="ui-monospace, monospace">is_late</tspan></T>
      </g>
      <g opacity={seg(p, 0.55, 0.7)}>
        <T x={480} y={60} size={22} weight={700} anchor="middle" fill={C.rose}>{live ? `${fmt(live.quarantined)} rows quarantined` : "Never silently dropped"}</T>
        <T x={480} y={84} size={12} anchor="middle" fill={C.dim}>{live ? "live count from this demo's Data Hub" : "every bad row keeps its reason"}</T>
      </g>
    </g>
  );
}

const FGROUPS = [
  { name: "Reliability history", n: 6, c: C.sky, ex: "momentaries_30d · outages_12m" },
  { name: "Asset & telemetry", n: 10, c: C.indigo, ex: "condition_score · pole strength · sensor anomalies" },
  { name: "Vegetation & patrol", n: 5, c: C.emerald, ex: "trim_overdue_years · LiDAR clearance" },
  { name: "Forecast weather", n: 5, c: C.amber, ex: "forecast_max_wind_gust · soil_saturation" },
];

function SceneFeatures({ p }: { p: number }) {
  const cursor = lerp(140, 640, ease(seg(p, 0.05, 0.45)));
  const r = rng(7);
  const events = Array.from({ length: 60 }, () => ({ x: 60 + r() * 820, y: 60 + r() * 70, c: [C.sky, C.indigo, C.emerald, C.amber][Math.floor(r() * 4)] }));
  return (
    <g>
      <T x={60} y={40} size={12} weight={700} fill={C.dim}>EVENT HISTORY FOR ONE SEGMENT</T>
      <line x1={60} y1={140} x2={900} y2={140} stroke={C.faint} />
      {events.map((e, i) => (
        <circle key={i} cx={e.x} cy={e.y} r={4} fill={e.x < cursor ? e.c : C.faint} opacity={e.x < cursor ? 0.95 : 0.35} />
      ))}
      <rect x={cursor} y={48} width={900 - cursor} height={96} fill={C.bg} opacity={0.55} />
      <line x1={cursor} y1={44} x2={cursor} y2={150} stroke={C.rose} strokeWidth={2} />
      <T x={cursor} y={168} size={13} weight={700} anchor="middle" fill={C.rose}>day t</T>
      <T x={cursor - 8} y={186} size={11} anchor="end" fill={C.emerald}>known before t ✓</T>
      <T x={cursor + 8} y={186} size={11} fill={C.dim}>future, never used ✕</T>
      {FGROUPS.map((g, i) => {
        const o = seg(p, 0.45 + i * 0.08, 0.55 + i * 0.08);
        const x = 40 + i * 225;
        return (
          <g key={g.name} opacity={o}>
            <rect x={x} y={220} width={210} height={150} rx={10} fill={C.panel} stroke={g.c} strokeOpacity={0.7} />
            <T x={x + 14} y={246} size={13} weight={700} fill={g.c}>{g.name}</T>
            <T x={x + 14} y={300} size={44} weight={750}>{g.n}</T>
            <T x={x + 14} y={322} size={11} fill={C.dim}>features</T>
            <T x={x + 14} y={352} size={9.5} fill={C.dim} mono>{g.ex.slice(0, 33)}</T>
            {Array.from({ length: g.n }, (_, k) => <rect key={k} x={x + 80 + (k % 5) * 22} y={272 + Math.floor(k / 5) * 22} width={16} height={16} rx={3} fill={g.c} opacity={0.75} />)}
          </g>
        );
      })}
      <g opacity={seg(p, 0.85, 0.95)}>
        <T x={480} y={410} size={15} weight={700} anchor="middle">= 26 features per segment-day · one registry for training and scoring</T>
      </g>
    </g>
  );
}

function Tree({ x, y, s, o, c }: { x: number; y: number; s: number; o: number; c: string }) {
  const n = (dx: number, dy: number) => [x + dx * s, y + dy * s];
  const pts = [n(0, 0), n(-14, 16), n(14, 16), n(-21, 32), n(-7, 32), n(7, 32), n(21, 32)];
  const edges = [[0, 1], [0, 2], [1, 3], [1, 4], [2, 5], [2, 6]];
  return (
    <g opacity={o}>
      {edges.map(([a, b], i) => <line key={i} x1={pts[a][0]} y1={pts[a][1]} x2={pts[b][0]} y2={pts[b][1]} stroke={c} strokeWidth={1.2} />)}
      {pts.map((q, i) => <circle key={i} cx={q[0]} cy={q[1]} r={2.6} fill={c} />)}
    </g>
  );
}

function SceneTrain({ p, live }: { p: number; live: ArchLive | null }) {
  const trees = Math.floor(seg(p, 0.05, 0.5) * 24);
  const cal = ease(seg(p, 0.55, 0.85));
  const raw = (x: number) => Math.pow(x, 0.55) * 0.95;
  const iso = (x: number) => Math.round(x * 8) / 8;
  return (
    <g>
      <Box x={20} y={60} w={170} h={70} title="gold_training_set" sub={live ? `${fmt(live.training_rows)} rows` : "~45–75k segment-days"} c={C.amber} size={12} />
      <T x={20} y={160} size={11} fill={C.dim}>all storm/outage days +</T>
      <T x={20} y={176} size={11} fill={C.dim}>15% stratified quiet days</T>
      <Arrow x1={195} y1={95} x2={230} y2={95} c={C.faint} />
      <T x={240} y={50} size={12} weight={700} fill={C.emerald}>LightGBM champion · boosting round {trees * 10}</T>
      {Array.from({ length: 24 }, (_, i) => (
        <Tree key={i} x={260 + (i % 8) * 46} y={68 + Math.floor(i / 8) * 44} s={0.85} o={i < trees ? 1 : 0.08} c={C.emerald} />
      ))}
      <g opacity={seg(p, 0.15, 0.3)}>
        <T x={240} y={222} size={12} weight={700} fill={C.dim}>vs LogisticRegression challenger (same split, same features)</T>
      </g>
      <g opacity={seg(p, 0.25, 0.4)}>
        <T x={640} y={50} size={12} weight={700} fill={C.sky}>Leave-One-Storm-Out backtest</T>
        {[0, 1, 2].map((f) => (
          <g key={f}>
            <T x={640} y={78 + f * 30} size={11} fill={C.dim}>fold {f + 1}</T>
            {[0, 1, 2].map((s) => {
              const held = s === f;
              const on = seg(p, 0.28 + f * 0.06, 0.34 + f * 0.06);
              return <rect key={s} x={690 + s * 80} y={66 + f * 30} width={72} height={18} rx={4} fill={held ? C.rose : C.sky} opacity={(held ? 0.9 : 0.35) * on} />;
            })}
          </g>
        ))}
        <T x={690} y={170} size={10} fill={C.rose}>held-out storm</T>
        <T x={790} y={170} size={10} fill={C.sky}>trained on</T>
      </g>
      <g opacity={seg(p, 0.5, 0.6)}>
        <rect x={60} y={245} width={210} height={170} rx={10} fill={C.panel} stroke={C.line} />
        <T x={72} y={266} size={12} weight={700} fill={C.violet}>Isotonic calibration</T>
        <line x1={80} y1={400} x2={250} y2={280} stroke={C.faint} strokeDasharray="4 4" />
        <path d={Array.from({ length: 41 }, (_, i) => { const x = i / 40; const y = lerp(raw(x), iso(x), cal); return `${i ? "L" : "M"}${80 + x * 170},${400 - y * 120}`; }).join(" ")} stroke={C.violet} strokeWidth={2.4} fill="none" />
        <T x={80} y={412} size={9.5} fill={C.dim}>predicted → observed: &quot;30% means 30%&quot;</T>
      </g>
      <g opacity={seg(p, 0.65, 0.8)}>
        <T x={320} y={266} size={12} weight={700} fill={C.dim}>HEADLINE METRICS</T>
        <Counter x={320} y={306} label={live?.pr_auc ? "PR-AUC (live champion)" : "PR-AUC (base rate ≈ 0.04)"} value={live?.pr_auc ? live.pr_auc.toFixed(3) : "PR-AUC"} c={C.emerald} />
        <Counter x={320} y={366} label="top-96 hit rate = what crews feel" value="Precision@96" c={C.sky} size={20} />
        <Counter x={540} y={306} label="calibration quality" value="Brier" c={C.violet} size={20} />
        <Counter x={540} y={366} label="champion vs challenger" value="+ ROC-AUC" c={C.dim} size={20} />
      </g>
      <g opacity={seg(p, 0.85, 0.95)}>
        <rect x={720} y={260} width={220} height={130} rx={10} fill={C.panel} stroke={C.emerald} strokeOpacity={0.6} />
        <T x={734} y={286} size={12} weight={700} fill={C.emerald}>Registered run</T>
        <T x={734} y={308} size={11} fill={C.dim} mono>{live?.model_version ?? "meta.model_runs"}</T>
        <T x={734} y={330} size={11} fill={C.dim}>seed · window · hyperparams</T>
        <T x={734} y={348} size={11} fill={C.dim}>LOSO · calibration bins · ROI</T>
        <T x={734} y={372} size={11} fill={C.text}>trains in &lt; 25 s, &lt; 512 MB</T>
      </g>
    </g>
  );
}

const SHAP = [
  { t: "Forecast wind gust 59 mph", v: 1.2 },
  { t: "Vegetation trim 2.4 yrs overdue", v: 0.9 },
  { t: "8 momentaries in 30 days", v: 0.55 },
  { t: "Weakest pole at 61% strength", v: 0.3 },
  { t: "Clean patrol 12 days ago", v: -0.35 },
];

function SceneExplain({ p, plain }: { p: number; plain: boolean }) {
  const base = 0.04;
  const start = Math.log(base / (1 - base));
  const sx = 220, scale = 135;
  const x0 = (l: number) => sx + (l + 3.3) * scale;
  const shown = seg(p, 0.15, 0.75) * SHAP.length;
  const ends = SHAP.reduce<number[]>((acc, s, i) => [...acc, (acc[i - 1] ?? start) + s.v * cl(shown - i)], []);
  const rows = SHAP.map((s, i) => ({ ...s, a: i ? ends[i - 1] : start, b: ends[i], o: cl(shown - i) }));
  const cum = ends[ends.length - 1];
  const prob = 1 / (1 + Math.exp(-cum));
  return (
    <g>
      <T x={40} y={46} size={13} weight={700} fill={C.dim}>EXAMPLE SEGMENT · S-12-04 · illustrative values</T>
      <T x={40} y={92} size={12} fill={C.dim}>{plain ? "Average line" : "Base value (fleet log-odds)"}</T>
      <T x={40} y={110} size={18} weight={700}>{(base * 100).toFixed(0)}%</T>
      <line x1={x0(Math.log(base / (1 - base)))} y1={70} x2={x0(Math.log(base / (1 - base)))} y2={370} stroke={C.faint} strokeDasharray="3 4" />
      {rows.map((r, i) => {
        const y = 130 + i * 44;
        const up = r.v >= 0;
        return (
          <g key={i} opacity={r.o}>
            <T x={210} y={y + 15} size={12.5} anchor="end">{r.t}</T>
            <rect x={Math.min(x0(r.a), x0(r.b))} y={y} width={Math.abs(x0(r.b) - x0(r.a))} height={22} rx={3} fill={up ? C.rose : C.sky} />
            <T x={Math.max(x0(r.a), x0(r.b)) + 6} y={y + 15} size={11} fill={up ? C.rose : C.sky} weight={700}>{up ? "+" : "−"}{Math.abs(r.v).toFixed(2)}</T>
          </g>
        );
      })}
      <g opacity={seg(p, 0.75, 0.85)}>
        <rect x={700} y={120} width={230} height={170} rx={12} fill={C.panel} stroke={C.orange} />
        <T x={716} y={148} size={12} fill={C.dim}>72h outage probability (calibrated)</T>
        <T x={716} y={200} size={48} weight={800} fill={riskColor(prob)}>{Math.round(prob * 100)}%</T>
        <rect x={716} y={220} width={70} height={22} rx={11} fill={riskColor(prob)} opacity={0.2} />
        <T x={751} y={235} size={12} anchor="middle" weight={700} fill={riskColor(prob)}>{prob >= 0.45 ? "Critical" : prob >= 0.25 ? "High" : prob >= 0.12 ? "Medium" : "Low"}</T>
        <T x={716} y={270} size={11} fill={C.dim}>Low &lt;12 · Med &lt;25 · High &lt;45 · Critical</T>
      </g>
      <g opacity={seg(p, 0.85, 0.95)}>
        <T x={480} y={410} size={14} weight={600} anchor="middle">{plain ? "Red pushes risk up, blue pulls it down. The bars add up to the score." : "TreeSHAP on the raw booster: contributions sum exactly to the log-odds score"}</T>
      </g>
    </g>
  );
}

function SceneStorm({ p, live }: { p: number; live: ArchLive | null }) {
  const front = lerp(-60, 640, ease(seg(p, 0.15, 0.75)));
  const alpha = live?.mode === "storm:alpha" ? live.flagged : 0;
  const flagged = Math.round((alpha || 370) * seg(p, 0.2, 0.8));
  return (
    <g>
      {NET.segs.map((s, i) => {
        const mx = (s.x1 + s.x2) / 2;
        const hit = mx < front;
        const v = hit ? Math.min(0.9, s.risk ** 3 * 0.9 + 0.03) : s.risk * 0.12;
        return <line key={i} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={riskColor(v)} strokeWidth={hit && v >= 0.25 ? 3 : 2} strokeOpacity={0.9} strokeLinecap="round" />;
      })}
      <g opacity={seg(p, 0.1, 0.2) * (1 - seg(p, 0.7, 0.8))}>
        <rect x={front - 60} y={20} width={60} height={400} fill={C.indigo} opacity={0.12} />
        {Array.from({ length: 14 }, (_, i) => <line key={i} x1={front - 50 + (i % 3) * 14} y1={30 + i * 28} x2={front - 58 + (i % 3) * 14} y2={46 + i * 28} stroke={C.indigo} strokeWidth={1.5} opacity={0.6} />)}
      </g>
      <g>
        <rect x={650} y={30} width={290} height={120} rx={10} fill={C.panel} stroke={C.indigo} />
        <T x={666} y={56} size={13} weight={700} fill={C.indigo}>Storm Alpha · 72h forecast</T>
        <Tag x={666} y={84} text="forecast_max_wind_gust" c={C.emerald} />
        <Tag x={666} y={110} text="forecast_rainfall_mm" c={C.emerald} />
        <Tag x={666} y={136} text="forecast_lightning" c={C.emerald} />
        <T x={920} y={84} size={14} anchor="end" fill={C.emerald}>✓</T>
      </g>
      <g opacity={seg(p, 0.25, 0.4)}>
        <rect x={650} y={164} width={290} height={62} rx={10} fill={C.panel} stroke={C.rose} strokeDasharray="5 4" />
        <T x={666} y={188} size={12} weight={700} fill={C.rose}>✕ observed weather blocked</T>
        <T x={666} y={208} size={11} fill={C.dim}>leakage guard, enforced by test_leakage.py</T>
      </g>
      <g opacity={seg(p, 0.35, 0.5)}>
        <Counter x={666} y={280} label="segments ≥ 25% (High / Critical), Storm Alpha" value={alpha ? fmt(flagged) : `≈ ${flagged}`} c={C.orange} size={34} />
        <T x={666} y={330} size={11} fill={C.dim}>{live ? `live now: ${fmt(live.scored)} scored · ${fmt(live.flagged)} flagged (${live.mode})` : "designed to land 350–450 without hard-coding"}</T>
      </g>
      <g opacity={seg(p, 0.6, 0.75)}>
        {(["Low", "Medium", "High", "Critical"] as const).map((b, i) => (
          <g key={b}>
            <rect x={666 + i * 68} y={360} width={12} height={12} rx={2} fill={[C.emerald, C.amber, C.orange, C.rose][i]} />
            <T x={682 + i * 68} y={371} size={11} fill={C.dim}>{b}</T>
          </g>
        ))}
      </g>
    </g>
  );
}

function ScenePlan({ p, plain }: { p: number; plain: boolean }) {
  const fill = seg(p, 0.1, 0.6) * 96;
  const jump = ease(seg(p, 0.62, 0.8));
  const cell = (k: number) => ({ x: 40 + (k % 12) * 46, y: 100 + Math.floor(k / 12) * 34 });
  const target = cell(35);
  return (
    <g>
      <T x={40} y={46} size={13} weight={700} fill={C.dim}>PATROL PLAN · 12 CREWS × 8 SEGMENTS</T>
      {Array.from({ length: 12 }, (_, c) => <T key={c} x={40 + c * 46 + 20} y={88} size={9.5} anchor="middle" fill={C.dim}>Crew-{String(c + 1).padStart(2, "0")}</T>)}
      {Array.from({ length: 96 }, (_, k) => {
        const { x, y } = cell(k);
        const on = k < fill;
        const shifted = k >= 35 && jump > 0;
        const v = 0.9 - (k / 96) * 0.6;
        const out = k === 95 ? jump : 0;
        return (
          <g key={k} opacity={1 - out * 0.75} transform={shifted ? `translate(${(cell(k + 1).x - x) * jump},${(cell(k + 1).y - y) * jump})` : undefined}>
            <rect x={x} y={y} width={40} height={26} rx={4} fill={on ? riskColor(v) : C.panel} opacity={on ? 0.75 : 1} stroke={C.line} />
            {on && <T x={x + 20} y={y + 17} size={9.5} anchor="middle" fill={C.bg} weight={700}>{k === 95 && jump > 0.5 ? "out" : `#${k < 35 || !jump ? k + 1 : k + 2}`}</T>}
          </g>
        );
      })}
      <g opacity={seg(p, 0.6, 0.65)} transform={`translate(${lerp(640, target.x, jump)},${lerp(390, target.y, jump)})`}>
        <rect x={-3} y={-3} width={46} height={32} rx={6} fill="none" stroke={C.violet} strokeWidth={2.5} />
        <rect x={0} y={0} width={40} height={26} rx={4} fill={C.violet} />
        <T x={20} y={17} size={12} anchor="middle" fill="var(--foreground)" weight={800}>H</T>
      </g>
      <g opacity={seg(p, 0.6, 0.66) * (1 - jump * 0.0)}>
        <T x={40} y={420} size={11} fill={C.violet} weight={700}>Hospital line, 11% risk (Storm Charlie) → ranks #36 · the old #96 drops to unpatrolled</T>
      </g>
      <g>
        <rect x={610} y={96} width={330} height={150} rx={10} fill={C.panel} stroke={C.line} />
        <T x={626} y={122} size={12} weight={700} fill={C.dim}>RANK BY</T>
        <T x={626} y={150} size={14} weight={700}>{plain ? "risk × customers × importance" : "calibrated_prob × customers × weight"}</T>
        <T x={626} y={178} size={11} fill={C.dim}>hospital ×10 · life support ×10 · 911 ×8</T>
        <T x={626} y={196} size={11} fill={C.dim}>water ×5 · shelter ×3 · others ×1</T>
        <T x={626} y={222} size={11} fill={C.violet}>critical loads join at 10% (others 25%), 1 crew reserved</T>
      </g>
      <g opacity={seg(p, 0.8, 0.9)}>
        <rect x={610} y={262} width={330} height={100} rx={10} fill={C.panel} stroke={C.amber} strokeOpacity={0.6} />
        <T x={626} y={288} size={12} weight={700} fill={C.amber}>NOT PATROLLED (beyond capacity)</T>
        <T x={626} y={314} size={13}>flagged − 96 = residual segments</T>
        <T x={626} y={336} size={13}>→ expected customers still at risk</T>
        <T x={626} y={354} size={10.5} fill={C.dim}>leadership asks for mutual aid early</T>
      </g>
    </g>
  );
}

interface GNode { id: string; label: string; sub?: string; x: number; y: number; c?: string }
function Graph({ nodes, edges, p, stops, w = 112, h = 46 }: {
  nodes: GNode[]; edges: [string, string, string?][]; p: number; stops: number[]; w?: number; h?: number;
}) {
  // stops[i] = progress at which the token reaches node i (path follows node order).
  let cur = 0;
  for (let i = 0; i < stops.length; i++) if (p >= stops[i]) cur = i;
  const nxt = Math.min(cur + 1, nodes.length - 1);
  const tt = cur === nxt ? 1 : seg(p, stops[cur] + 0.025, stops[nxt]);
  const a = nodes[cur], b = nodes[nxt];
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  return (
    <g>
      {edges.map(([f, t, kind], i) => {
        const A = byId[f], B = byId[t];
        if (kind === "loop") {
          const d = `M${B.x + w / 2},${B.y + h} C${B.x + w / 2},${B.y + h + 50} ${A.x + w / 2},${A.y + h + 50} ${A.x + w / 2},${A.y + h}`;
          return <path key={i} d={d} stroke={C.amber} strokeDasharray="4 4" fill="none" strokeWidth={1.6} />;
        }
        const x1 = A.x + w, y1 = A.y + h / 2, x2 = B.x, y2 = B.y + h / 2;
        if (Math.abs(A.y - B.y) > 5) {
          const d = `M${A.x + w / 2},${A.y + h} C${A.x + w / 2},${(A.y + B.y + h) / 2 + 20} ${B.x + w / 2},${(A.y + B.y + h) / 2 - 20} ${B.x + w / 2},${B.y}`;
          return <path key={i} d={d} stroke={C.faint} fill="none" strokeWidth={1.6} />;
        }
        return <Arrow key={i} x1={x1} y1={y1} x2={x2 - 2} y2={y2} />;
      })}
      {nodes.map((n, i) => (
        <Box key={n.id} x={n.x} y={n.y} w={w} h={h} title={n.label} sub={n.sub} c={n.c ?? C.sky} hi={i === cur ? 1 : 0} o={i <= cur ? 1 : 0.45} size={11} />
      ))}
      {(() => {
        const same = Math.abs(a.y - b.y) < 5;
        const x = same ? lerp(a.x + w, b.x, tt) : lerp(a.x + w / 2, b.x + w / 2, tt);
        const y = same ? a.y + h / 2 : lerp(a.y + h, b.y, tt);
        return tt < 1 && cur !== nxt ? <Dot x={x} y={y} r={5} c={C.amber} /> : null;
      })()}
    </g>
  );
}

const BRIEF_NODES: GNode[] = [
  { id: "gin", label: "guardrail_in", sub: "Haiku + rules", x: 20, y: 60, c: C.rose },
  { id: "ctx", label: "load_storm_context", sub: "plan · forecast", x: 152, y: 60 },
  { id: "rag", label: "retrieve_sops", sub: "hybrid RAG", x: 284, y: 60, c: C.teal },
  { id: "draft", label: "draft_briefing", sub: "Claude Sonnet", x: 416, y: 60, c: C.violet },
  { id: "val", label: "validate_out", sub: "guardrail · ≤1 retry", x: 548, y: 60, c: C.rose },
  { id: "eval", label: "evaluate_draft", sub: "3 evals", x: 680, y: 60, c: C.emerald },
  { id: "gate", label: "human_approval", sub: "interrupt()", x: 680, y: 170, c: C.amber },
  { id: "issue", label: "issue_briefing", sub: "ISSUED + edits", x: 812, y: 170 },
  { id: "audit", label: "audit_log", sub: "every action", x: 812, y: 270, c: C.dim },
];

function SceneBriefing({ p }: { p: number }) {
  const stops = [0.02, 0.09, 0.16, 0.36, 0.48, 0.56, 0.64, 0.86, 0.93];
  const ragO = seg(p, 0.17, 0.22) * (1 - seg(p, 0.6, 0.66) * 0.6);
  const draftO = seg(p, 0.37, 0.42);
  const evalO = seg(p, 0.57, 0.6);
  const paused = p >= 0.64 && p < 0.84;
  const approved = p >= 0.8;
  return (
    <g>
      <Graph nodes={BRIEF_NODES} edges={[["gin", "ctx"], ["ctx", "rag"], ["rag", "draft"], ["draft", "val"], ["val", "eval"], ["eval", "gate"], ["gate", "issue"], ["issue", "audit"]]} p={p} stops={stops} />
      <T x={20} y={36} size={12} weight={700} fill={C.dim}>LANGGRAPH briefing_graph · checkpoints in SqliteSaver</T>
      <g opacity={ragO}>
        <rect x={20} y={150} width={300} height={170} rx={10} fill={C.panel} stroke={C.teal} strokeOpacity={0.6} />
        <T x={34} y={172} size={11} weight={700} fill={C.teal}>BM25 (exact words)</T>
        <T x={180} y={172} size={11} weight={700} fill={C.teal}>LSA (TF-IDF + SVD)</T>
        {["SOP-007", "SOP-003", "SOP-012"].map((s, i) => <Tag key={s} x={34} y={196 + i * 24} text={`${i + 1}. ${s}`} c={C.teal} />)}
        {["SOP-003", "SOP-011", "SOP-007"].map((s, i) => <Tag key={s} x={180} y={196 + i * 24} text={`${i + 1}. ${s}`} c={C.teal} />)}
        <T x={34} y={288} size={11.5} weight={700}>RRF (k = 60) → SOP-003 · SOP-007 · SOP-012</T>
        <T x={34} y={306} size={10} fill={C.dim}>18 SOPs · no PyTorch, no embeddings service</T>
      </g>
      <g opacity={draftO * (1 - seg(p, 0.86, 0.95) * 0.3)}>
        <rect x={340} y={150} width={320} height={120} rx={10} fill={C.panel} stroke={C.violet} strokeOpacity={0.6} />
        <T x={354} y={172} size={11} weight={700} fill={C.violet}>StormBriefingDraft (structured output)</T>
        <T x={354} y={196} size={11.5}>Prioritise F-12 and F-27 segments before</T>
        <T x={354} y={214} size={11.5}>landfall; hospital feeds first <tspan fill={C.teal}>[SOP-003]</tspan>.</T>
        <T x={354} y={232} size={11.5}>Clear vegetation within 10 ft <tspan fill={C.teal}>[SOP-007]</tspan>.</T>
        <T x={354} y={256} size={10} fill={C.dim}>prompt cache by (storm, model_version, prompt_hash)</T>
      </g>
      <g opacity={evalO}>
        {[["citation_groundedness", "100%"], ["entity_faithfulness", "100%"], ["policy_compliance", "PASS"]].map(([k, v], i) => (
          <g key={k}>
            <T x={440} y={300 + i * 22} size={11} mono fill={C.dim}>{k}</T>
            <T x={650} y={300 + i * 22} size={11.5} weight={700} fill={C.emerald} anchor="end">{v}</T>
          </g>
        ))}
      </g>
      {(paused || approved) && (
        <g>
          <rect x={560} y={372} width={380} height={52} rx={10} fill={approved ? "var(--success)" : "var(--warning)"} stroke={approved ? C.emerald : C.amber} />
          <T x={576} y={394} size={12.5} weight={700} fill={approved ? C.emerald : C.amber}>
            {approved ? "✓ Approved · resumed with Command(resume=…)" : "⏸ Paused at interrupt(): waiting for a human"}
          </T>
          <T x={576} y={412} size={10.5} fill={C.dim}>{approved ? "write happens downstream, in issue_briefing" : "gate node has no side effects (re-runs on resume)"}</T>
        </g>
      )}
      <g opacity={seg(p, 0.02, 0.06) * (1 - seg(p, 0.14, 0.18))}>
        <T x={20} y={180} size={12} fill={C.rose} weight={700}>Blocks prompt injection and requests to</T>
        <T x={20} y={198} size={12} fill={C.rose} weight={700}>dispatch crews, switch breakers or message customers</T>
      </g>
    </g>
  );
}

const STEW_NODES: GNode[] = [
  { id: "gin", label: "guardrail_in", x: 20, y: 90, c: C.rose },
  { id: "scan", label: "scan_anomalies", sub: "DuckDB", x: 152, y: 90, c: C.amber },
  { id: "rag", label: "retrieve_sops", sub: "hybrid RAG", x: 284, y: 90, c: C.teal },
  { id: "prop", label: "propose_quarantine", sub: "Sonnet", x: 416, y: 90, c: C.violet },
  { id: "val", label: "validate_proposal", sub: "Pydantic + rules", x: 548, y: 90, c: C.rose },
  { id: "eval", label: "evaluate_draft", x: 680, y: 90, c: C.emerald },
  { id: "gate", label: "human_approval", sub: "interrupt()", x: 812, y: 90, c: C.amber },
  { id: "exec", label: "execute_quarantine", sub: "only on approve", x: 812, y: 220 },
  { id: "audit", label: "audit_log", x: 680, y: 220, c: C.dim },
];

function SceneSteward({ p }: { p: number }) {
  const stops = [0.02, 0.1, 0.2, 0.28, 0.46, 0.56, 0.64, 0.82, 0.92];
  const retry = seg(p, 0.33, 0.43);
  return (
    <g>
      <T x={20} y={50} size={12} weight={700} fill={C.dim}>LANGGRAPH steward_graph</T>
      <Graph nodes={STEW_NODES} edges={[["gin", "scan"], ["scan", "rag"], ["rag", "prop"], ["prop", "val"], ["val", "prop", "loop"], ["val", "eval"], ["eval", "gate"], ["gate", "exec"]]} p={p} stops={stops} />
      <path d={`M812,243 L794,243`} stroke={C.faint} />
      {retry > 0 && retry < 1 && (() => {
        const t = retry;
        const x = lerp(548 + 56, 416 + 56, t), y = 136 + Math.sin(t * Math.PI) * 38;
        return <Dot x={x} y={y} r={5} c={C.amber} />;
      })()}
      <g opacity={seg(p, 0.32, 0.36)}>
        <T x={482} y={196} size={11} weight={700} fill={C.amber} anchor="middle">retry with validator feedback (max 2)</T>
        <T x={482} y={214} size={10.5} fill={C.dim} anchor="middle">e.g. &quot;raw_key not found&quot;, &quot;reason empty&quot;, &quot;no table drops&quot;</T>
      </g>
      <g opacity={seg(p, 0.12, 0.18)}>
        <rect x={20} y={290} width={400} height={120} rx={10} fill={C.panel} stroke={C.amber} strokeOpacity={0.5} />
        <T x={34} y={312} size={11} weight={700} fill={C.amber}>QuarantineProposal</T>
        {[["bronze_oms_outages", "NEGATIVE_DURATION"], ["bronze_oms_outages", "FUTURE_TIMESTAMP"], ["bronze_scada_events", "UNKNOWN_SEGMENT"]].map(([t, r], i) => (
          <g key={i} opacity={seg(p, 0.28 + i * 0.04, 0.32 + i * 0.04)}>
            <T x={34} y={338 + i * 22} size={10.5} mono fill={C.dim}>{t}</T>
            <T x={406} y={338 + i * 22} size={10.5} mono fill={C.rose} anchor="end">{r}</T>
          </g>
        ))}
      </g>
      <g opacity={seg(p, 0.82, 0.88)}>
        <rect x={470} y={300} width={470} height={60} rx={10} fill="var(--success-soft)" stroke={C.emerald} />
        <T x={486} y={324} size={12.5} weight={700} fill={C.emerald}>✓ Approved → rows written to silver_quarantine</T>
        <T x={486} y={344} size={10.5} fill={C.dim}>Rejected or edited? Nothing is written. Either way, it&apos;s audited.</T>
      </g>
    </g>
  );
}

function SceneLoop({ p, plain }: { p: number; plain: boolean }) {
  const cx = 300, cy = 225, R = 150;
  const steps = [
    { t: "Crew finding", s: "incl. 'no issue found'", c: C.amber },
    { t: "gold_patrol_labels", s: "negative findings count", c: C.emerald },
    { t: "Features updated", s: "days_since_clean_patrol = 0", c: C.indigo },
    { t: "Live rescore", s: "LightGBM + SHAP diff", c: C.sky },
    { t: "Plan adjusts", s: "next segment moves up", c: C.violet },
    { t: "Outcomes → retrain", s: "labels for the next model", c: C.teal },
  ];
  const ang = (i: number) => -Math.PI / 2 + (i / steps.length) * Math.PI * 2;
  const tok = p * 1.6 * steps.length;
  const ta = -Math.PI / 2 + (frac(tok / steps.length)) * Math.PI * 2;
  const k = ease(seg(p, 0.45, 0.65));
  return (
    <g>
      <circle cx={cx} cy={cy} r={R} fill="none" stroke={C.line} strokeWidth={10} />
      <circle cx={cx} cy={cy} r={R} fill="none" stroke={C.amber} strokeWidth={2} strokeDasharray="4 8" opacity={0.6} />
      {steps.map((s, i) => {
        const x = cx + Math.cos(ang(i)) * R, y = cy + Math.sin(ang(i)) * R;
        const on = Math.floor(tok) % steps.length === i;
        return <Box key={i} x={x - 78} y={y - 22} w={156} h={44} title={s.t} sub={s.s} c={s.c} hi={on ? 1 : 0} size={11.5} />;
      })}
      <Dot x={cx + Math.cos(ta) * R} y={cy + Math.sin(ta) * R} r={6} c={C.amber} />
      <T x={cx} y={cy + 5} size={14} weight={700} anchor="middle" fill={C.dim}>{plain ? "updates every patrol" : "closed loop"}</T>
      <g opacity={seg(p, 0.35, 0.45)}>
        <rect x={590} y={70} width={350} height={230} rx={12} fill={C.panel} stroke={C.sky} strokeOpacity={0.5} />
        <T x={606} y={96} size={12} weight={700} fill={C.dim}>EXAMPLE · Quick Finding on the #1 segment</T>
        <T x={606} y={126} size={12}>Before</T>
        <T x={606} y={160} size={34} weight={800} fill={C.rose}>41%</T>
        <T x={760} y={126} size={12}>After</T>
        <T x={760} y={160} size={34} weight={800} fill={riskColor(lerp(0.41, 0.17, k))}>{Math.round(lerp(41, 17, k))}%</T>
        <T x={700} y={150} size={20} fill={C.dim}>→</T>
        <T x={606} y={196} size={11} fill={C.dim}>Reason that changed:</T>
        <T x={606} y={216} size={11.5} fill={C.sky} o={k}>− &quot;Clean patrol 0 days ago&quot; now pulls risk down</T>
        <T x={606} y={246} size={11} fill={C.dim}>POST /api/patrol/findings → before/after</T>
        <T x={606} y={264} size={11} fill={C.dim}>score, band and reasons in one call</T>
      </g>
    </g>
  );
}

function SceneMonitor({ p, live }: { p: number; live: ArchLive | null }) {
  const feats = ["wind gust", "rainfall", "soil sat.", "momentaries", "AMI blinks", "canopy"];
  const target = [0.08, 0.14, 0.27, 0.06, 0.11, 0.04];
  const g = ease(seg(p, 0.05, 0.4));
  const y0 = 330, sc = 600;
  const failO = seg(p, 0.55, 0.65);
  return (
    <g>
      <T x={40} y={46} size={12} weight={700} fill={C.dim}>FEATURE DRIFT · PSI vs training baseline</T>
      <line x1={40} y1={y0 - 0.2 * sc} x2={420} y2={y0 - 0.2 * sc} stroke={C.rose} strokeDasharray="5 4" />
      <T x={420} y={y0 - 0.2 * sc - 6} size={10} anchor="end" fill={C.rose}>0.2 = retrain</T>
      <line x1={40} y1={y0 - 0.1 * sc} x2={420} y2={y0 - 0.1 * sc} stroke={C.amber} strokeDasharray="3 5" opacity={0.6} />
      {feats.map((f, i) => {
        const v = target[i] * g;
        return (
          <g key={f}>
            <rect x={52 + i * 62} y={y0 - v * sc} width={40} height={v * sc} rx={4} fill={v > 0.2 ? C.rose : v > 0.1 ? C.amber : C.emerald} />
            <T x={72 + i * 62} y={y0 + 18} size={10} anchor="middle" fill={C.dim}>{f}</T>
          </g>
        );
      })}
      <g opacity={seg(p, 0.38, 0.45)}>
        <rect x={40} y={372} width={280} height={36} rx={8} fill="var(--destructive-soft)" stroke={C.rose} />
        <T x={56} y={395} size={12.5} weight={700} fill={C.rose}>Look into retraining (score PSI &gt; 0.2)</T>
      </g>
      <g opacity={seg(p, 0.42, 0.52)}>
        <rect x={470} y={40} width={470} height={130} rx={10} fill={C.panel} stroke={C.line} />
        <T x={486} y={64} size={12} weight={700} fill={C.dim}>BEFORE A NEW MODEL IS USED</T>
        <Box x={486} y={78} w={140} h={50} title="Champion" sub={live?.model_version ?? "LightGBM"} c={C.emerald} size={11} />
        <Box x={646} y={78} w={140} h={50} title="Challenger" sub="LogReg / new run" c={C.sky} size={11} />
        <T x={806} y={98} size={11}>compared on the</T>
        <T x={806} y={114} size={11}>same held-out data</T>
        <T x={806} y={134} size={11} fill={C.amber}>+ a person decides</T>
        <T x={486} y={156} size={10.5} fill={C.dim}>every run kept in meta.model_runs with metrics and artifacts</T>
      </g>
      <g opacity={failO}>
        <T x={470} y={204} size={12} weight={700} fill={C.dim}>FAILURE DRILLS</T>
        <rect x={470} y={214} width={470} height={60} rx={10} fill="var(--warning-soft)" stroke={C.amber} />
        <T x={486} y={238} size={12} weight={700} fill={C.amber}>DEGRADED MODE · weather feed unavailable</T>
        <T x={486} y={258} size={10.5} fill={C.dim}>scores switch to segment_risk_no_weather, tagged degraded_no_weather=true</T>
        <rect x={470} y={284} width={470} height={60} rx={10} fill={C.panel} stroke={C.dim} />
        <T x={486} y={308} size={12} weight={700}>UNSCORED · connectivity unknown</T>
        <T x={486} y={328} size={10.5} fill={C.dim}>corrupt GIS detaches 40 segments; they leave the plan, never guessed</T>
      </g>
      <g opacity={seg(p, 0.75, 0.85)}>
        <rect x={470} y={356} width={470} height={52} rx={10} fill={C.panel} stroke={C.violet} strokeOpacity={0.6} />
        <T x={486} y={378} size={12} weight={700} fill={C.violet}>Audit log + agent traces</T>
        <T x={486} y={396} size={10.5} fill={C.dim}>{live ? `${fmt(live.audit_entries)} audit entries · ${fmt(live.agent_traces)} agent traces (live)` : "tokens, latency, cache hits, guardrail status, eval scores"}</T>
      </g>
    </g>
  );
}

const DB_STEPS = [
  { t: "UC Volume", s: "raw_landing files", c: C.dim },
  { t: "Auto Loader", s: "Bronze Delta", c: C.amber },
  { t: "Lakeflow Declarative", s: "Silver · expectations", c: C.text },
  { t: "Gold", s: "26 PIT features", c: C.amber },
  { t: "MLflow + UC", s: "@champion", c: C.emerald },
  { t: "Consumers", s: "BI · Genie · agent", c: C.sky },
];

function SceneDatabricks({ p }: { p: number }) {
  const lit = seg(p, 0.03, 0.55) * DB_STEPS.length;
  const bw = 138, gap = 20, y = 70;
  return (
    <g>
      <T x={20} y={40} size={12} weight={700} fill={C.dim}>ONE LAKEFLOW JOB · serverless · ~8 min · deployed as an Asset Bundle</T>
      {DB_STEPS.map((s, i) => {
        const x = 20 + i * (bw + gap);
        return (
          <g key={s.t}>
            <Box x={x} y={y} w={bw} h={56} title={s.t} sub={s.s} c={s.c} hi={Math.floor(lit) === i ? 1 : 0} o={i < lit ? 1 : 0.3} size={12} />
            {i < DB_STEPS.length - 1 && <Arrow x1={x + bw + 2} y1={y + 28} x2={x + bw + gap - 2} y2={y + 28} o={i + 1 < lit ? 1 : 0.3} c={C.sky} />}
          </g>
        );
      })}
      {[
        { x: 178, items: ["_ingest_ts, _source_file", "_rescued_data", "each file loaded once"], o: 0.12 },
        { x: 336, items: ["expect_all_or_drop", "quarantine + reasons", "SCD2 via AUTO CDC"], o: 0.2 },
        { x: 494, items: ["star: dims + facts", "dim_segment is SCD2", "mv_reliability metric"], o: 0.28 },
        { x: 652, items: ["LightGBM + isotonic", "@champion alias", "top-3 TreeSHAP"], o: 0.36 },
        { x: 810, items: ["AI/BI dashboard", "Genie space", "Model Serving"], o: 0.44 },
      ].map((col) => (
        <g key={col.x} opacity={seg(p, col.o, col.o + 0.08)}>
          {col.items.map((it, j) => <T key={j} x={col.x} y={150 + j * 18} size={10.5} fill={C.dim}>• {it}</T>)}
        </g>
      ))}
      <g opacity={seg(p, 0.55, 0.65)}>
        <rect x={20} y={216} width={600} height={88} rx={10} fill={C.panel} stroke={C.violet} strokeOpacity={0.6} />
        <T x={36} y={240} size={12} weight={700} fill={C.violet}>GenAI layer (on demand: bundle run ai_agent)</T>
        <T x={36} y={262} size={11}>Vector Search (databricks-gte-large-en) over 18 SOP chunks · Mosaic AI agent</T>
        <T x={36} y={280} size={11}>(ResponsesAgent, 3 tools) · mlflow.genai.evaluate (20 Qs) · AI Gateway limits</T>
        <T x={36} y={296} size={10.5} fill={C.dim}>Refuses dispatch / switching / customer messages before any LLM call · ADVISORY + human approval</T>
      </g>
      {[
        { t: "Unity Catalog", s: "column masks · row filter · PII tags · lineage", c: C.violet, o: 0.66 },
        { t: "Asset Bundles + GitHub Actions", s: "test → bundle validate → deploy (dev / demo targets)", c: C.sky, o: 0.74 },
        { t: "Ops & FinOps", s: "file-arrival trigger · DQ gate/hold · backfill · system.billing cost views", c: C.amber, o: 0.82 },
      ].map((b, i) => (
        <g key={b.t} opacity={seg(p, b.o, b.o + 0.06)}>
          <rect x={20} y={318 + i * 36} width={920} height={30} rx={8} fill={b.c} opacity={0.12} />
          <rect x={20} y={318 + i * 36} width={4} height={30} fill={b.c} />
          <T x={34} y={338 + i * 36} size={12} weight={700} fill={b.c}>{b.t}</T>
          <T x={290} y={338 + i * 36} size={11.5} fill={C.text}>{b.s}</T>
        </g>
      ))}
      <g opacity={seg(p, 0.6, 0.7)}>
        <rect x={640} y={216} width={300} height={88} rx={10} fill={C.panel} stroke={C.emerald} strokeOpacity={0.6} />
        <T x={656} y={240} size={12} weight={700} fill={C.emerald}>Databricks run: its own model</T>
        <T x={656} y={262} size={11}>97 / 97 planted defects quarantined</T>
        <T x={656} y={280} size={11}>ROC-AUC 0.93 · PR-AUC 0.56 · Brier 0.018</T>
        <T x={656} y={296} size={10.5} fill={C.dim}>top 10% of segment-days hold 54% of outages</T>
      </g>
    </g>
  );
}


// ---------- Databricks deep-dive scenes (data-driven from lib/databricksConcepts.ts) ----------

function wrap(text: string, max: number, lines: number) {
  const words = text.split(" ");
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > max && cur.trim()) { out.push(cur.trim()); cur = w; } else cur += " " + w;
    if (out.length === lines) break;
  }
  if (out.length < lines && cur.trim()) out.push(cur.trim());
  const used = out.join(" ").length;
  if (used < text.length - 1 && out.length) out[out.length - 1] = out[out.length - 1].replace(/[ ,.;:]*\S{0,3}$/, "") + "…";
  return out.slice(0, lines);
}

const DEEP: Record<string, { flow: { t: string; s: string; c: string }[]; chips: string[] }> = {
  "dbx-ingest": {
    flow: [{ t: "Source systems", s: "OT · AMI · OMS · files", c: C.dim }, { t: "UC Volume", s: "raw_landing", c: C.teal }, { t: "Auto Loader", s: "cloudFiles", c: C.sky }, { t: "Streaming", s: "Kafka → stream", c: C.indigo }, { t: "Bronze Delta", s: "append-only", c: C.amber }],
    chips: ["volumes", "autoloader", "filetrigger", "streaming", "watermark", "checkpoint", "sttables", "connect", "federation", "delta", "cdf"],
  },
  "dbx-pipeline": {
    flow: [{ t: "Bronze", s: "schema enforced", c: C.amber }, { t: "Declarative", s: "expectations", c: C.text }, { t: "Silver + SCD2", s: "AUTO CDC", c: C.dim }, { t: "Gold star", s: "dims · facts", c: C.amber }, { t: "Metric view", s: "SAIFI · SAIDI", c: C.violet }],
    chips: ["acid", "schema", "managedext", "sdp", "expect", "autocdc", "merge", "mv", "pitfeatures", "liquid", "star", "scd2dim", "constraints", "metricview"],
  },
  "dbx-ml": {
    flow: [{ t: "Feature tables", s: "FeatureLookup", c: C.indigo }, { t: "MLflow", s: "runs · tuning", c: C.emerald }, { t: "UC registry", s: "@champion", c: C.emerald }, { t: "Serving", s: "batch + real-time", c: C.sky }, { t: "Monitoring", s: "drift · quality", c: C.rose }],
    chips: ["fe", "online", "mlflow", "tuning", "automl", "registry", "batchinf", "pandasudf", "serving", "inftables", "monitoring"],
  },
  "dbx-genai": {
    flow: [{ t: "sop_chunks", s: "Change Data Feed", c: C.amber }, { t: "Vector Search", s: "gte-large-en", c: C.teal }, { t: "Agent", s: "ResponsesAgent", c: C.violet }, { t: "Evals + traces", s: "mlflow.genai", c: C.emerald }, { t: "AI Gateway", s: "limits · usage", c: C.rose }],
    chips: ["vs", "fmapi", "agentfw", "ucfunc", "tracing", "evals", "review", "gateway", "aifunc"],
  },
  "dbx-consume": {
    flow: [{ t: "Gold + metric view", s: "certified", c: C.amber }, { t: "SQL warehouse", s: "serverless", c: C.sky }, { t: "AI/BI + Genie", s: "dashboards · NL", c: C.indigo }, { t: "Databricks App", s: "storm desk", c: C.violet }, { t: "Lakebase", s: "findings · approvals", c: C.rose }],
    chips: ["lakehousevsdw", "warehouse", "aibi", "genie", "alerts", "sqleditor", "powerbi", "apps", "lakebase", "uniform", "dv"],
  },
  "dbx-govern": {
    flow: [{ t: "Catalog", s: "per environment", c: C.violet }, { t: "Schemas", s: "per layer", c: C.violet }, { t: "Masks · filters", s: "on the table", c: C.rose }, { t: "Lineage · tags", s: "automatic", c: C.teal }, { t: "System tables", s: "billing · audit", c: C.amber }],
    chips: ["uc", "grants", "masks", "rowfilter", "tags", "lineage", "systables", "audit", "secrets", "privatelink", "sharing", "marketplace", "cleanroom"],
  },
  "dbx-operate": {
    flow: [{ t: "Git + CI", s: "pytest · validate", c: C.emerald }, { t: "Bundle deploy", s: "dev · demo", c: C.sky }, { t: "Lakeflow Job", s: "if/else · for-each", c: C.teal }, { t: "Recover", s: "RESTORE · CLONE", c: C.amber }, { t: "Cost", s: "serverless · views", c: C.rose }],
    chips: ["cicd", "dab", "gitfolders", "cli", "jobs", "ifelse", "foreach", "params", "tabletrigger", "timetravel", "clone", "optimize", "skipping", "predictive", "classic", "finops", "budgets"],
  },
};

export const DEEP_SCENES = Object.keys(DEEP);

function SceneDeep({ id, p }: { id: string; p: number }) {
  const d = DEEP[id];
  const lit = seg(p, 0.02, 0.3) * d.flow.length;
  const bw = 160, gap = 30, x0 = (W - (d.flow.length * bw + (d.flow.length - 1) * gap)) / 2;
  const n = d.chips.length;
  const cols = n > 12 ? 4 : 3;
  const rows = Math.ceil(n / cols);
  const cw = (W - 40 - (cols - 1) * 12) / cols;
  const ch = Math.min(74, (300 / rows) - 8);
  const lines = ch > 60 ? 2 : 1;
  const chars = Math.floor(cw / 5.7);
  return (
    <g>
      {d.flow.map((f, i) => {
        const x = x0 + i * (bw + gap);
        return (
          <g key={f.t}>
            <Box x={x} y={22} w={bw} h={50} title={f.t} sub={f.s} c={f.c} hi={Math.floor(lit) === i ? 1 : 0} o={i < lit ? 1 : 0.3} size={12} />
            {i < d.flow.length - 1 && <Arrow x1={x + bw + 3} y1={47} x2={x + bw + gap - 3} y2={47} c={C.sky} o={i + 1 < lit ? 1 : 0.3} />}
            {i < d.flow.length - 1 && i + 1 < lit && (() => { const t = frac(p * 3 + i * 0.3); return <Dot x={lerp(x + bw + 3, x + bw + gap - 3, t)} y={47} r={2.5} c={C.amber} />; })()}
          </g>
        );
      })}
      {d.chips.map((cid, i) => {
        const c = conceptById[cid];
        if (!c) return null;
        const col = i % cols, row = Math.floor(i / cols);
        const x = 20 + col * (cw + 12), y = 96 + row * (ch + 8);
        const o = seg(p, 0.25 + i * (0.55 / n), 0.32 + i * (0.55 / n));
        const sm = { ...STATUS_META[c.status], dot: STATUS_STYLE[c.status].dot };
        const short = { built: "BUILT", ondemand: "ON DEMAND", planned: "ADDING", explained: "EXPLAINED" }[c.status];
        const maxName = Math.floor((cw - 30 - short.length * 6.2) / 6.9);
        return (
          <g key={cid} opacity={o} transform={`translate(0,${(1 - o) * 8})`}>
            <rect x={x} y={y} width={cw} height={ch} rx={8} fill={C.panel} stroke={sm.dot} strokeOpacity={0.55} />
            <rect x={x} y={y} width={4} height={ch} rx={2} fill={sm.dot} />
            <T x={x + 12} y={y + 18} size={12} weight={700}>{c.name.length > maxName ? c.name.slice(0, maxName - 1).trimEnd() + "…" : c.name}</T>
            <T x={x + cw - 8} y={y + 17} size={9} anchor="end" fill={sm.dot} weight={700}>{short}</T>
            {wrap(c.use, chars, lines).map((l, k) => <T key={k} x={x + 12} y={y + 34 + k * 14} size={10.5} fill={C.dim}>{l}</T>)}
          </g>
        );
      })}
    </g>
  );
}


// ---------- dbx-engine: how Spark runs a query, and on what compute ----------

const PLAN = [
  { t: "SQL / DataFrame", s: "same query", c: C.dim },
  { t: "Parsed", s: "unresolved", c: C.indigo },
  { t: "Analyzed", s: "names from UC", c: C.indigo },
  { t: "Optimized", s: "pushdown · pruning", c: C.indigo },
  { t: "Physical", s: "join strategy", c: C.indigo },
  { t: "AQE", s: "re-plan at shuffle", c: C.teal },
  { t: "Photon / Tungsten", s: "vectorized · codegen", c: C.amber },
];

function SceneEngine({ p }: { p: number }) {
  const lit = seg(p, 0.02, 0.34) * PLAN.length;
  const bw = 118, gap = 15, x0 = (W - (PLAN.length * bw + (PLAN.length - 1) * gap)) / 2;
  const final = seg(p, 0.3, 0.36) > 0.5;
  const workers = 1 + Math.round(2 * ease(seg(p, 0.48, 0.66)));   // autoscale 1 -> 3
  const tasksOn = seg(p, 0.4, 0.46);
  const r = rng(7);
  return (
    <g>
      {/* Catalyst bracket */}
      <g opacity={seg(p, 0.05, 0.12)}>
        <path d={`M${x0 + bw + gap - 4},28 v-6 h${4 * bw + 3 * gap + 8} v6`} fill="none" stroke={C.indigo} strokeOpacity={0.7} />
        <T x={x0 + bw + gap + 2 * bw + 1.5 * gap} y={17} size={10.5} weight={700} anchor="middle" fill={C.indigo}>CATALYST OPTIMIZER</T>
      </g>
      {PLAN.map((b, i) => {
        const x = x0 + i * (bw + gap);
        return (
          <g key={b.t}>
            <Box x={x} y={34} w={bw} h={50} title={b.t} sub={i === 5 ? (final ? "isFinalPlan=true" : "isFinalPlan=false") : b.s} c={b.c}
              hi={Math.floor(lit) === i ? 1 : 0} o={i < lit ? 1 : 0.3} size={11.5} />
            {i < PLAN.length - 1 && <Arrow x1={x + bw + 2} y1={59} x2={x + bw + gap - 2} y2={59} c={C.sky} o={i + 1 < lit ? 1 : 0.3} />}
          </g>
        );
      })}
      {/* Driver -> workers */}
      <g opacity={seg(p, 0.36, 0.42)}>
        <Box x={40} y={150} w={170} h={70} title="Driver" sub="plans · schedules tasks" c={C.sky} hi={tasksOn > 0.5 ? 0.6 : 0} />
        <T x={125} y={238} size={10} anchor="middle" fill={C.dim}>on-demand node</T>
        <T x={560} y={122} size={11} weight={700} anchor="middle" fill={C.dim}>
          WORKERS · autoscale 1–3 · {workers} running
        </T>
        {[0, 1, 2].map((k) => {
          const on = k < workers;
          const x = 300 + k * 205, y = 136;
          return (
            <g key={k} opacity={on ? 1 : 0.15}>
              <rect x={x} y={y} width={185} height={104} rx={10} fill={C.panel} stroke={C.emerald} strokeOpacity={0.6} />
              <T x={x + 12} y={y + 20} size={11.5} weight={700}>Worker {k + 1}</T>
              <rect x={x + 125} y={y + 8} width={50} height={17} rx={8} fill={C.orange} opacity={0.2} />
              <T x={x + 150} y={y + 20} size={9.5} weight={700} anchor="middle" fill={C.orange}>SPOT</T>
              {[0, 1, 2, 3].map((c) => {
                const t = frac(p * 6 + r() + c * 0.25);
                return (
                  <g key={c}>
                    <rect x={x + 12 + c * 42} y={y + 36} width={34} height={52} rx={6} fill={C.line} />
                    <T x={x + 29 + c * 42} y={y + 100} size={8.5} anchor="middle" fill={C.faint}>core</T>
                    {on && tasksOn > 0.5 && <rect x={x + 15 + c * 42} y={y + 84 - 46 * t} width={28} height={8} rx={3} fill={C.emerald} opacity={0.9 - 0.5 * t} />}
                  </g>
                );
              })}
            </g>
          );
        })}
        {[0, 1, 2].map((k) => k < workers && (
          <Arrow key={k} x1={212} y1={185} x2={298 + k * 205} y2={188} c={C.sky} o={0.5} dash />
        ))}
      </g>
      <g opacity={seg(p, 0.62, 0.7)}>
        <T x={300} y={262} size={10.5} fill={C.dim}>One task per core per partition · cache() keeps a reused join in executor memory (classic only)</T>
      </g>
      {/* Compute choices */}
      {[
        { t: "Serverless", s: "every job by default · starts in seconds · nothing idles", c: C.sky, o: 0.72 },
        { t: "Job cluster", s: "created for one run, then terminated · autoscale + spot · Jobs Compute price", c: C.emerald, o: 0.78 },
        { t: "Interactive cluster", s: "for people exploring · single node · auto-stops after 15 idle min", c: C.violet, o: 0.84 },
      ].map((b, i) => (
        <g key={b.t} opacity={seg(p, b.o, b.o + 0.06)}>
          <rect x={40 + i * 300} y={290} width={285} height={80} rx={10} fill={C.panel} stroke={b.c} strokeOpacity={0.6} />
          <rect x={40 + i * 300} y={290} width={4} height={80} fill={b.c} />
          <T x={56 + i * 300} y={314} size={13} weight={700} fill={b.c}>{b.t}</T>
          {wrap(b.s, 44, 2).map((l, k) => <T key={k} x={56 + i * 300} y={336 + k * 16} size={10.5} fill={C.dim}>{l}</T>)}
        </g>
      ))}
      <g opacity={seg(p, 0.9, 0.97)}>
        <T x={W / 2} y={410} size={15} weight={700} anchor="middle">Catalyst plans from estimates. AQE corrects with real sizes. Photon executes.</T>
      </g>
    </g>
  );
}

const SWAPS = [
  ["DuckDB bronze / silver / gold", "Delta tables in Unity Catalog"],
  ["Batch load on reset", "Auto Loader + Structured Streaming (watermarks) + CDC"],
  ["1,200 segments", "100k+ segments, liquid clustering"],
  ["Pickled model + meta.model_runs", "MLflow, UC registry @champion"],
  ["SqliteSaver checkpoints", "Postgres / Lakebase checkpointer"],
  ["FastAPI on Render", "Model Serving + Databricks Apps / portal"],
  ["BM25 + LSA hybrid RAG", "Vector Search hybrid + reranker"],
  ["Built-in trace recorder", "MLflow tracing + inference tables"],
];

function SceneScale({ p }: { p: number }) {
  return (
    <g>
      <T x={60} y={46} size={12} weight={700} fill={C.dim}>THIS DEMO</T>
      <T x={520} y={46} size={12} weight={700} fill={C.dim}>UTILITY PRODUCTION</T>
      {SWAPS.map(([a, b], i) => {
        const o = seg(p, 0.04 + i * 0.07, 0.1 + i * 0.07);
        const y = 64 + i * 38;
        return (
          <g key={i} opacity={o}>
            <rect x={60} y={y} width={360} height={30} rx={7} fill={C.panel} stroke={C.line} />
            <T x={74} y={y + 20} size={12.5}>{a}</T>
            <Arrow x1={428} y1={y + 15} x2={lerp(428, 510, ease(o))} y2={y + 15} c={C.sky} />
            <rect x={520} y={y} width={400} height={30} rx={7} fill={C.panel} stroke={C.sky} strokeOpacity={0.5} />
            <T x={534} y={y + 20} size={12.5} fill={C.sky}>{b}</T>
          </g>
        );
      })}
      <g opacity={seg(p, 0.72, 0.85)}>
        <T x={480} y={398} size={22} weight={800} anchor="middle">Same logic, managed services.</T>
        <T x={480} y={424} size={15} anchor="middle" fill={C.amber}>The system recommends. People decide.</T>
      </g>
    </g>
  );
}

export function SceneVisual({ id, p, plain, live }: { id: SceneId; p: number; plain: boolean; live: ArchLive | null }) {
  switch (id) {
    case "grid": return <SceneGrid p={p} />;
    case "feeds": return <SceneFeeds p={p} live={live} />;
    case "silver": return <SceneSilver p={p} live={live} />;
    case "features": return <SceneFeatures p={p} />;
    case "train": return <SceneTrain p={p} live={live} />;
    case "explain": return <SceneExplain p={p} plain={plain} />;
    case "storm": return <SceneStorm p={p} live={live} />;
    case "plan": return <ScenePlan p={p} plain={plain} />;
    case "briefing": return <SceneBriefing p={p} />;
    case "steward": return <SceneSteward p={p} />;
    case "loop": return <SceneLoop p={p} plain={plain} />;
    case "monitor": return <SceneMonitor p={p} live={live} />;
    case "databricks": return <SceneDatabricks p={p} />;
    case "dbx-engine": return <SceneEngine p={p} />;
    case "scale": return <SceneScale p={p} />;
    default: return <SceneDeep id={id} p={p} />;
  }
}

export const STAGE_BG = C.bg;
