"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useApp } from "@/components/AppState";
import { PageHeader } from "@/components/ui";
import { api } from "@/lib/api";
import type { ArchLive } from "@/lib/types";
import Player from "@/components/walkthrough/Player";
import ConceptAtlas from "@/components/walkthrough/ConceptAtlas";

type Tab = "play" | "concepts";

export default function WalkthroughPage() {
  const { version } = useApp();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("play");
  const [live, setLive] = useState<ArchLive | null>(null);
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    // The diagram that used to be here is now the AI architecture page. Old links still land on it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (t === "architecture") router.replace("/architecture"); else if (t === "databricks") setTab("concepts");
  }, [router]);
  useEffect(() => { api.archLive().then(setLive).catch(() => setLive(null)); }, [version]);
  return (
    <div>
      <PageHeader about="The whole story" title="End-to-End Walkthrough"
        subtitle="A narrated, animated tour from raw grid feeds to a human-approved storm plan." />
      <div className="mb-4 flex max-w-full flex-wrap items-center gap-1 rounded-lg bg-secondary-hover/60 p-1 text-sm font-semibold" style={{ width: "fit-content" }}>
        {([["play", "▶ Animated walkthrough"], ["concepts", "Databricks concepts"]] as const).map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className={`rounded-md px-3 py-1.5 @xl:px-4 transition ${tab === id ? "bg-card shadow-sm" : "text-muted-foreground"}`}>{label}</button>
        ))}
        <Link href="/architecture" className="rounded-md px-3 py-1.5 text-muted-foreground transition hover:text-foreground @xl:px-4">AI architecture →</Link>
      </div>
      {tab === "play" ? <Player live={live} /> : <ConceptAtlas />}
    </div>
  );
}
