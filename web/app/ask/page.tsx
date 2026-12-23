"use client";

import { AnswerCacheCard } from "@/components/AnswerCache";
import { AskChat, useAssistantStatus } from "@/components/AskChat";
import { Card, LearnNote, PageHeader } from "@/components/ui";

export default function AskPage() {
  const status = useAssistantStatus();
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader about="Answers with sources" title="Ask Lone Star Grid"
        subtitle="Ask anything about this application: architecture, rules, guardrails, data model, pages, agents and the Databricks build. Claude is told to cite the file and section it used, and the app checks that each cited source is one it was given. The same chat is in the ✦ Ask button on every page."
        right={status && (
          <div className="text-right text-xs text-slate-500">
            <div>{status.files} files · {status.chunks.toLocaleString()} chunks indexed</div>
            <div>{status.databricks_configured ? "Databricks agent, API fallback" : "API hybrid RAG"}</div>
          </div>
        )} />

      <LearnNote title="How this assistant is built" className="mb-4">
        <p>
          The repo itself is the knowledge base. On Databricks, notebook 25 copies the docs and code into the UC Volume
          <code> lonestar_docs.app_docs</code>, chunks them by structure (headings, notebook cells, functions, bundle
          resources) and syncs a Vector Search index; notebook 26 adds UC SQL function tools for live numbers, scores the
          agent with <code>mlflow.genai.evaluate</code>, registers <code>lonestar_ml.app_assistant_agent@champion</code> and
          deploys it scale-to-zero. When that endpoint is torn down, this page answers from the same chunks with the API&apos;s
          BM25 + TF-IDF/SVD hybrid RAG. Guardrails refuse secrets, prompt injection and operational commands first.
        </p>
      </LearnNote>

      <Card className="min-h-[24rem]">
        <AskChat />
      </Card>

      <AnswerCacheCard />
    </div>
  );
}
