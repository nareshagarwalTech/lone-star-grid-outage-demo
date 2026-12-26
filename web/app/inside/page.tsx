"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Agents } from "@/components/inside/Agents";
import { AgentTools } from "@/components/inside/AgentTools";
import { Caches } from "@/components/inside/Caches";
import { ChecksAndTraces } from "@/components/inside/ChecksAndTraces";
import { Cost } from "@/components/inside/Cost";
import { DataQuestions } from "@/components/inside/DataQuestions";
import { Evaluation } from "@/components/inside/Evaluation";
import { Guardrails } from "@/components/inside/Guardrails";
import { Hosting } from "@/components/inside/Hosting";
import { Ingestion } from "@/components/inside/Ingestion";
import { LanguageModel } from "@/components/inside/LanguageModel";
import { Model } from "@/components/inside/Model";
import { Monitoring } from "@/components/inside/Monitoring";
import { NextLayer } from "@/components/inside/Walk";
import { OutageData } from "@/components/inside/OutageData";
import { Overview } from "@/components/inside/Overview";
import { PANEL_NOTES } from "@/components/inside/panelNotes";
import { Platform } from "@/components/inside/Platform";
import { Prompt } from "@/components/inside/Prompt";
import { Ranking } from "@/components/inside/Ranking";
import { Search } from "@/components/inside/Search";
import { Spoken } from "@/components/inside/Spoken";
import { Training } from "@/components/inside/Training";
import { Vectors } from "@/components/inside/Vectors";
import { LearningPanel } from "@/components/LearningPanel";
import { PageHeader, Skeleton } from "@/components/ui";
import { GROUPS, LAYERS, type LayerId } from "@/lib/inside";

const VIEWS: Record<LayerId, React.ComponentType> = {
  data: OutageData, platform: Platform, training: Training, model: Model, ingestion: Ingestion, search: Search, vectors: Vectors, ranking: Ranking,
  prompt: Prompt, llm: LanguageModel, sql: DataQuestions, tools: AgentTools, agents: Agents, guardrails: Guardrails, evaluation: Evaluation,
  checks: ChecksAndTraces, monitoring: Monitoring, caches: Caches, hosting: Hosting, cost: Cost,
};

function Inside() {
  const asked = useSearchParams().get("layer");
  const layer = LAYERS.find((l) => l.id === asked);
  if (!layer) return <div><PageHeader title="Inside the System" subtitle="The real data behind every part, from a raw outage record to a finished answer." /><LearningPanel path="/inside" /><Overview /></div>; // each layer brings its own notes
  const View = VIEWS[layer.id], at = GROUPS.findIndex((g) => g.layers.includes(layer.id)), notes = PANEL_NOTES[layer.id];
  return (
    <div>
      <PageHeader title={layer.label} about="Inside the System" subtitle={layer.what} />
      <nav aria-label="Layers" className="mb-4">
        <p className="mb-2 text-sm text-slate-700"><Link href="/inside" className="py-1 text-sky-800 underline">All layers</Link><span aria-hidden> / </span>Part {at + 1} of {GROUPS.length}: {GROUPS[at].label}</p>
        <div className="flex flex-wrap gap-2">{GROUPS[at].layers.map((id) => LAYERS.find((l) => l.id === id)!).map((l) => (
          <Link key={l.id} href={`/inside?layer=${l.id}`} scroll={false} aria-current={l.id === layer.id ? "page" : undefined}
            className={`rounded-lg px-3 py-2 text-sm font-medium ring-1 ${l.id === layer.id ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-800 ring-slate-300 hover:bg-slate-50"}`}>{l.label}</Link>))}</div>
      </nav>
      {/* The other layers are paths. They bring their own notes and their own way on. */}
      {notes ? <div className="space-y-4"><Spoken step={notes} /><View key={layer.id} /><div className="flex justify-end"><NextLayer layer={layer.id} /></div></div> : <View key={layer.id} />}
    </div>
  );
}

export default function InsidePage() {
  return <Suspense fallback={<Skeleton className="h-64" label="Loading…" />}><Inside /></Suspense>;
}
