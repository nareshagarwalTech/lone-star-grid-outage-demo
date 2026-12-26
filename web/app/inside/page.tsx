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
import { OutageData } from "@/components/inside/OutageData";
import { Platform } from "@/components/inside/Platform";
import { Prompt } from "@/components/inside/Prompt";
import { Ranking } from "@/components/inside/Ranking";
import { Search } from "@/components/inside/Search";
import { Training } from "@/components/inside/Training";
import { Vectors } from "@/components/inside/Vectors";
import { PageHeader, Skeleton } from "@/components/ui";
import { LAYERS, type LayerId } from "@/lib/inside";

const VIEWS: Record<LayerId, React.ComponentType> = {
  ingestion: Ingestion, search: Search, vectors: Vectors, prompt: Prompt, llm: LanguageModel, caches: Caches,
  sql: DataQuestions, data: OutageData, training: Training, model: Model, agents: Agents, tools: AgentTools, guardrails: Guardrails, evaluation: Evaluation, checks: ChecksAndTraces, hosting: Hosting,
  cost: Cost,
};

function Inside() {
  const asked = useSearchParams().get("layer");
  const layer = LAYERS.find((l) => l.id === asked) ?? LAYERS[0];
  const View = VIEWS[layer.id];
  return (
    <div>
      <PageHeader title="Inside the System" about={layer.label} subtitle={layer.what} />
      <nav aria-label="Layers" className="mb-4 flex flex-wrap gap-2">
        {LAYERS.map((l) => (
          <Link key={l.id} href={`/inside?layer=${l.id}`} scroll={false} aria-current={l.id === layer.id ? "page" : undefined}
            className={`rounded-lg px-3 py-2 text-sm font-medium ring-1 ${l.id === layer.id ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-800 ring-slate-300 hover:bg-slate-50"}`}>{l.label}</Link>))}
      </nav>
      <View key={layer.id} />
    </div>
  );
}

export default function InsidePage() {
  return <Suspense fallback={<Skeleton className="h-64" label="Loading…" />}><Inside /></Suspense>;
}
