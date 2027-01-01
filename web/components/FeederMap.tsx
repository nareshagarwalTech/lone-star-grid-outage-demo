"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useMemo } from "react";
import { CircleMarker, MapContainer, Polyline, TileLayer, Tooltip, useMap } from "react-leaflet";
import type { LatLngBoundsExpression } from "leaflet";
import type { Band, GeoResponse } from "@/lib/types";
import { BAND_COLORS } from "./ui";

export interface SegScore {
  band: Band;
  prob: number | null;
}

function FitTo({ bounds }: { bounds: LatLngBoundsExpression | null }) {
  const map = useMap();
  useEffect(() => {
    if (bounds) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 14 });
  }, [bounds, map]);
  return null;
}

/** Leaflet only watches the window. The map also changes size when the layout around it does (menu, columns, folding). */
function FollowSize() {
  const map = useMap();
  useEffect(() => {
    const watch = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    watch.observe(map.getContainer());
    return () => {
      watch.disconnect();
      // Leaflet's zoom animation ends on a timer that it never cancels, so leaving the page mid-zoom would throw.
      (map as unknown as { _animatingZoom: boolean })._animatingZoom = false;
    };
  }, [map]);
  return null;
}

export default function FeederMap({
  geo, scores, selected, onSelect, filter, hoveredFeeder, onHoverFeeder, height = 560,
}: {
  geo: GeoResponse;
  scores: Record<string, SegScore>;
  selected: string | null;
  onSelect: (id: string) => void;
  filter: string;
  hoveredFeeder: string | null;
  onHoverFeeder: (f: string | null) => void;
  height?: number;
}) {
  const f = filter.trim().toUpperCase();
  const matches = (s: { segment_id: string; feeder_id: string; zone: string }) =>
    !f || s.feeder_id.toUpperCase().includes(f) || s.segment_id.toUpperCase().includes(f) || s.zone.toUpperCase().includes(f);

  const bounds = useMemo<LatLngBoundsExpression | null>(() => {
    const pts = geo.segments.filter(matches).flatMap((s) => s.line);
    if (!pts.length) return null;
    const lats = pts.map((p) => p[0]);
    const lons = pts.map((p) => p[1]);
    return [[Math.min(...lats), Math.min(...lons)], [Math.max(...lats), Math.max(...lons)]];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, f]);

  // draw low-risk first so high-risk segments sit on top
  const order: Band[] = ["UNSCORED", "Low", "Medium", "High", "Critical"];
  const segs = [...geo.segments].sort(
    (a, b) => order.indexOf(scores[a.segment_id]?.band ?? "Low") - order.indexOf(scores[b.segment_id]?.band ?? "Low"));

  return (
    <MapContainer center={[29.8, -95.42]} zoom={10} preferCanvas style={{ "--map-h": `${height}px`, width: "100%" } as React.CSSProperties}
      className="h-[var(--map-h)] max-lg:h-[max(240px,min(var(--map-h),62dvh))]" /* below a laptop, leave some page around the map so a finger can still scroll past it */ scrollWheelZoom>
      <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" opacity={0.55} />
      <FollowSize />
      <FitTo bounds={bounds} />
      {segs.map((s) => {
        const sc = scores[s.segment_id];
        const band = sc?.band ?? "Low";
        const dim = !matches(s);
        const hot = hoveredFeeder === s.feeder_id;
        const isSel = selected === s.segment_id;
        return (
          <Polyline key={s.segment_id} positions={s.line}
            pathOptions={{
              color: isSel ? "#0f172a" : BAND_COLORS[band].hex, // The map is drawn on a canvas, which cannot read CSS variables. standard-ui-ignore
              weight: isSel ? 8 : hot ? 6 : band === "Critical" || band === "High" ? 4.5 : 3,
              opacity: dim ? 0.15 : 0.95,
              dashArray: band === "UNSCORED" ? "4 4" : undefined,
            }}
            eventHandlers={{
              click: () => onSelect(s.segment_id),
              mouseover: () => onHoverFeeder(s.feeder_id),
              mouseout: () => onHoverFeeder(null),
            }}>
            <Tooltip sticky>
              <div className="text-xs">
                <b>{s.segment_id}</b> · {s.feeder_id}<br />
                {band}{sc?.prob != null ? ` · ${(sc.prob * 100).toFixed(1)}%` : ""} · {s.customers} customers
              </div>
            </Tooltip>
          </Polyline>
        );
      })}
      {geo.substations.map((s) => (
        <CircleMarker key={s.substation_id} center={[s.lat, s.lon]} radius={7}
          pathOptions={{ color: "#0f172a", fillColor: "#fbbf24", fillOpacity: 1, weight: 2 /* drawn on the map canvas: standard-ui-ignore */ }}>
          <Tooltip>{s.substation_id} · {s.zone}</Tooltip>
        </CircleMarker>
      ))}
    </MapContainer>
  );
}
