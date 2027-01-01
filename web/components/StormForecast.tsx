"use client";

import { useEffect, useState } from "react";
import { Term } from "@/components/ui";
import { api } from "@/lib/api";

type Zone = { scenario_id: string; zone: string; forecast_max_wind_gust: number; forecast_rainfall_mm: number; forecast_lightning_density: number };
export type Forecasts = Zone[] | null | "failed";

const WEATHER = [
  { key: "forecast_max_wind_gust", label: "Strongest gust", term: "Max gust", unit: "mph", digits: 0 },
  { key: "forecast_rainfall_mm", label: "Total rain", term: "Rain", unit: "mm", digits: 0 },
  { key: "forecast_lightning_density", label: "Peak lightning", term: "Lightning", unit: "per km²", digits: 1 },
] as const;

/** The forecast table the model reads: one row per scenario and zone. Loaded once, because it is small and rarely changes. */
export function useStormForecasts(version: number): Forecasts {
  const [rows, setRows] = useState<Forecasts>(null);
  useEffect(() => {
    api.hubSample("gold", "gold_forecast_scenarios", 100)
      .then((t) => setRows(t.rows.length ? (t.rows as Zone[]) : "failed"))
      .catch(() => setRows((old) => (Array.isArray(old) ? old : "failed")));
  }, [version]);
  return rows;
}

function range(rows: Zone[], id: string, key: (typeof WEATHER)[number]["key"]): [number, number] | null {
  const v = rows.filter((r) => r.scenario_id === id).map((r) => r[key]);
  return v.length ? [Math.min(...v), Math.max(...v)] : null;
}

function words([lo, hi]: [number, number], digits: number) {
  const a = lo.toFixed(digits), b = hi.toFixed(digits);
  return a === b ? a : `${a} to ${b}`;
}

/** Wind, rain and lightning of one storm, each on a scale shared by all storms, with a normal day marked. */
export function StormNumbers({ forecasts, id }: { forecasts: Forecasts; id: string }) {
  if (forecasts === "failed") return null; // the words on the card still say what kind of storm it is
  return (
    <span className="mt-auto block w-full space-y-2.5">
      {WEATHER.map((w) => {
        const r = forecasts && range(forecasts, id, w.key), normal = forecasts && range(forecasts, "normal", w.key);
        const top = forecasts ? Math.max(...forecasts.map((f) => f[w.key])) : 1;
        return (
          <span key={w.key} className="block text-xs">
            <span className="flex justify-between gap-2">
              <span className="text-muted-foreground">{w.label}</span>
              {r ? <span className="text-right font-semibold tabular-nums text-foreground">{words(r, w.digits)} {w.unit}</span>
                : <span className="h-4 w-20 animate-pulse rounded bg-secondary-hover" />}
            </span>
            <span className="relative mt-1 block h-1.5 rounded-full bg-secondary-hover" aria-hidden>
              {r && <span className="absolute inset-y-0 left-0 rounded-full bg-info" style={{ width: `${(r[1] / top) * 100}%` }} />}
              {normal && <span className="absolute -inset-y-1 w-0.5 bg-foreground" style={{ left: `${(normal[1] / top) * 100}%` }} />}
            </span>
          </span>
        );
      })}
    </span>
  );
}

/** What the numbers on the cards mean, and the eight zones behind them for the chosen storm. */
export function StormZones({ forecasts, id, name }: { forecasts: Forecasts; id: string; name: string }) {
  if (!Array.isArray(forecasts)) return null;
  const zones = forecasts.filter((r) => r.scenario_id === id);
  const normal = WEATHER.map((w) => { const r = range(forecasts, "normal", w.key); return r && `${words(r, w.digits)} ${w.unit}`; });
  return (
    <div className="mt-3 text-sm text-muted-foreground">
      <p>Each range runs from the calmest to the worst of the 8 zones, over 72 hours. The dark mark is a normal day: gusts of {normal[0]}, {normal[1]} of rain, lightning of {normal[2]}.
        {" "}These are forecasts designed for this demo, not real storms. Only the weather changes between them. The model stays the same.</p>
      <details className="mt-1">
        <summary className="w-fit cursor-pointer py-1 font-medium text-info pointer-coarse:py-2.5">See {name} zone by zone</summary>
        <div className="scroll-x mt-1 rounded-lg border border-border bg-card p-3">
          <table className="w-full max-w-2xl text-xs tabular-nums">
            <thead className="text-left uppercase text-muted-foreground"><tr><th className="py-1"><Term>Zone</Term></th>{WEATHER.map((w) => <th key={w.key} className="pl-3 text-right"><Term k={w.term} align="right">{w.label}</Term></th>)}</tr></thead>
            <tbody>
              {zones.map((z) => (
                <tr key={z.zone} className="border-t border-border">
                  <td className="py-1.5">{z.zone}</td>
                  {WEATHER.map((w) => <td key={w.key} className="pl-3 text-right">{z[w.key].toFixed(w.digits)} {w.unit}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
