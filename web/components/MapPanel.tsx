"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import type { GeoResponse, ScoreRow } from "@/lib/types";
import { BAND_COLORS, Skeleton, Term } from "./ui";
import type { SegScore } from "./FeederMap";

// Leaflet touches `window` on import, so it is loaded client-only.
const FeederMap = dynamic(() => import("./FeederMap"), {
  ssr: false,
  loading: () => <Skeleton className="h-[560px] max-lg:h-[max(240px,min(560px,62dvh))]" label="Loading map…" />,
});

let geoCache: GeoResponse | null = null;

export function MapPanel({ scores, selected, onSelect, height = 560 }: {
  scores: ScoreRow[]; selected: string | null; onSelect: (id: string) => void; height?: number;
}) {
  const [geo, setGeo] = useState<GeoResponse | null>(geoCache);
  const [filter, setFilter] = useState("");
  const [hovered, setHovered] = useState<string | null>(null);
  useEffect(() => {
    if (!geoCache) api.geo().then((g) => { geoCache = g; setGeo(g); }).catch(() => undefined);
  }, []);
  const byId = useMemo(() => {
    const m: Record<string, SegScore> = {};
    scores.forEach((s) => (m[s.segment_id] = { band: s.band, prob: s.calibrated_prob }));
    return m;
  }, [scores]);
  return (
    <div className="relative isolate self-start overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <div className="absolute left-14 top-3 z-[500] flex items-center gap-2 @max-xl:right-3">
        <input type="search" aria-label="Search the map" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Feeder, segment or zone…"
          className="w-64 min-w-0 rounded-lg border border-border bg-background/95 px-3 py-1.5 text-sm shadow-sm outline-none focus:ring-2 focus:ring-info/30" />
        {hovered && <span className="rounded-md bg-foreground/85 px-2 py-1 text-xs text-background">Feeder {hovered}</span>}
      </div>
      <div className="absolute bottom-3 left-3 z-[500] rounded-lg bg-background/95 px-3 py-2 text-xs shadow-sm @max-xl:px-2 @max-xl:py-1 @max-xl:text-[11px] short:hidden">
        <div className="mb-1 font-semibold text-foreground"><Term k="Risk colours">72h outage risk</Term></div>
        {(["Critical", "High", "Medium", "Low"] as const).map((b) => (
          <div key={b} className="flex items-center gap-2">
            <span className="inline-block h-1.5 w-5 rounded" style={{ background: BAND_COLORS[b].hex }} />
            <span>{b}</span>
            <span className="text-muted-foreground">{{ Critical: "≥45%", High: "25–45%", Medium: "12–25%", Low: "<12%" }[b]}</span>
          </div>
        ))}
        <div className="mt-1 flex items-center gap-2"><span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-foreground bg-warning" /> Substation</div>
      </div>
      {geo ? (
        <FeederMap geo={geo} scores={byId} selected={selected} onSelect={onSelect} filter={filter}
          hoveredFeeder={hovered} onHoverFeeder={setHovered} height={height} />
      ) : (
        <Skeleton className="h-[560px] max-lg:h-[max(240px,min(560px,62dvh))]" label="Loading feeder map and risk scores…" />
      )}
    </div>
  );
}
