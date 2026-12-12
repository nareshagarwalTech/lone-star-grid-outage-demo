"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/components/AppState";
import { PageHeader } from "@/components/ui";
import { api } from "@/lib/api";
import type { ArchLive } from "@/lib/types";
import Player from "@/components/walkthrough/Player";
import SystemMap from "@/components/walkthrough/SystemMap";

type Tab = "play" | "arch";

export default function WalkthroughPage() {
  const { version } = useApp();
  const [tab, setTab] = useState<Tab>("play");
  const [live, setLive] = useState<ArchLive | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (new URLSearchParams(window.location.search).get("tab") === "architecture") setTab("arch");
  }, []);
  useEffect(() => { api.archLive().then(setLive).catch(() => setLive(null)); }, [version]);
  return (
    <div>
      <PageHeader step="Explain · End to end" title="End-to-End Walkthrough"
        subtitle="A narrated, animated tour from raw grid feeds to a human-approved storm plan, plus the detailed architecture behind it." />
      <div className="mb-4 flex gap-1 rounded-lg bg-slate-200/60 p-1 text-sm font-semibold" style={{ width: "fit-content" }}>
        {([["play", "▶ Animated walkthrough"], ["arch", "Detailed architecture"]] as const).map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className={`rounded-md px-4 py-1.5 transition ${tab === id ? "bg-white shadow" : "text-slate-600"}`}>{label}</button>
        ))}
      </div>
      {tab === "play" ? <Player live={live} /> : <SystemMap />}
    </div>
  );
}
