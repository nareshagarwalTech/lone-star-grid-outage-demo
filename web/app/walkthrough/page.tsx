"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/components/AppState";
import { PageHeader } from "@/components/ui";
import { api } from "@/lib/api";
import type { ArchLive } from "@/lib/types";
import Player from "@/components/walkthrough/Player";
import SystemMap from "@/components/walkthrough/SystemMap";
import ConceptAtlas from "@/components/walkthrough/ConceptAtlas";

type Tab = "play" | "arch" | "concepts";

export default function WalkthroughPage() {
  const { version } = useApp();
  const [tab, setTab] = useState<Tab>("play");
  const [live, setLive] = useState<ArchLive | null>(null);
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (t === "architecture") setTab("arch"); else if (t === "databricks") setTab("concepts");
  }, []);
  useEffect(() => { api.archLive().then(setLive).catch(() => setLive(null)); }, [version]);
  return (
    <div>
      <PageHeader step="Explain · End to end" title="End-to-End Walkthrough"
        subtitle="A narrated, animated tour from raw grid feeds to a human-approved storm plan, plus the detailed architecture behind it." />
      <div className="mb-4 flex max-w-full flex-wrap gap-1 rounded-lg bg-slate-200/60 p-1 text-sm font-semibold" style={{ width: "fit-content" }}>
        {([["play", "▶ Animated walkthrough"], ["arch", "Detailed architecture"], ["concepts", "Databricks concepts"]] as const).map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className={`rounded-md px-3 py-1.5 @xl:px-4 transition ${tab === id ? "bg-white shadow" : "text-slate-600"}`}>{label}</button>
        ))}
      </div>
      {tab === "play" ? <Player live={live} /> : tab === "arch" ? <SystemMap /> : <ConceptAtlas />}
    </div>
  );
}
