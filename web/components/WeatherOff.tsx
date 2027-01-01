"use client";

import Link from "next/link";
import { useApp } from "./AppState";

/** On pages where a missing forecast changes what people see, so few flagged lines don't look like a fault. */
export function WeatherOff() {
  const { health } = useApp();
  if (!health?.weather_degraded) return null;
  return (
    <p role="status" className="mb-4 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">
      <b>The weather feed is switched off.</b> Scores here come from the model that needs no forecast, so a storm barely changes them and few lines are flagged.{" "}
      <Link href="/drift" className="font-semibold underline">Switch it back on</Link></p>
  );
}
