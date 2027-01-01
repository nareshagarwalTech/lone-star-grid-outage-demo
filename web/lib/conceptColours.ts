// Colours for the Databricks concept atlas, as Standard UI tokens.
//
// They live here and not in databricksConcepts.ts because that file is part of the Ask knowledge base
// (databricks/rag/app_docs.py). Changing it changes the stored corpus, and the RAG Quality run then has to be
// recorded again. The `tone`, `pill` and `dot` values still in that file are no longer read by the interface:
// move these over them the next time the corpus is rebuilt.
import type { CategoryId, ConceptStatus } from "./databricksConcepts";

export const CATEGORY_TONE: Record<CategoryId, string> = {
  engine: "var(--destructive)",
  delta: "var(--warning)",
  ingest: "var(--info)",
  transform: "var(--muted-foreground)",
  orchestrate: "var(--info)",
  model: "var(--warning)",
  govern: "var(--violet)",
  ml: "var(--success)",
  genai: "var(--highlight)",
  bi: "var(--primary)",
  apps: "var(--highlight)",
  devops: "var(--success)",
};

export const STATUS_STYLE: Record<ConceptStatus, { pill: string; dot: string }> = {
  built: { pill: "bg-success-soft text-success ring-success/30", dot: "var(--success)" },
  ondemand: { pill: "bg-info-soft text-info ring-info/30", dot: "var(--info)" },
  planned: { pill: "bg-warning-soft text-warning ring-warning/30", dot: "var(--warning)" },
  explained: { pill: "bg-muted text-muted-foreground ring-border", dot: "var(--muted-foreground)" },
};
