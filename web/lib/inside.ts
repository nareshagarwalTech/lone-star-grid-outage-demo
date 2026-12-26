// The Inside the System page: its layers, what the server returns for them, and the few words that are not live values.
// This file is not part of the Ask index (databricks/rag/app_docs.py), so its wording can change without a rebuild.
import { ApiError } from "./api";
import { PASSCODE_HEADER, askPasscode, getPasscode, savePasscode } from "./passcode";

export type LayerId = "ingestion" | "search" | "vectors" | "prompt" | "llm" | "caches" | "sql" | "data" | "training" | "model" | "agents" | "tools" | "guardrails" | "evaluation" | "checks" | "hosting";
/** The layers: first the question side, from files to answers, then the data side, from outages to a score, then what runs and guards both. */
export const LAYERS: { id: LayerId; label: string; what: string }[] = [
  { id: "ingestion", label: "Document ingestion", what: "How a file is cut into chunks, how a chunk becomes numbers, and where both are kept." },
  { id: "search", label: "Search", what: "How a question is compared with every chunk, twice, and which six chunks win." },
  { id: "vectors", label: "Embeddings", what: "How a neural model turns text into numbers, how a vector database keeps them, and how it searches millions of them." },
  { id: "ranking", label: "Reranking and rewriting", what: "Why the best passage isn’t always first, and what a better order or a better question changes." },
  { id: "prompt", label: "Prompt and answer", what: "Exactly what is sent to Claude, and how each source in the answer is checked." },
  { id: "llm", label: "Inside the language model", what: "How a language model turns text into the next word, why it can be wrong, and what that means for this app." },
  { id: "caches", label: "Caches", what: "What is kept so that work is not done twice, what each cache saves, and when it goes wrong." },
  { id: "sql", label: "Data questions", what: "How a question about numbers becomes a database query, and what stops a harmful one." },
  { id: "data", label: "Outage data", what: "One outage followed from the raw feed to the facts the model uses." },
  { id: "platform", label: "Data platform", what: "How data is loaded, checked, kept, traced and protected, on this site and in Databricks." },
  { id: "training", label: "Model training", what: "How past outages become a risk model, from the first question to the day it needs replacing." },
  { id: "model", label: "Risk model", what: "What the model learned from, and how one line's facts become a probability." },
  { id: "agents", label: "Agents", what: "What an agent remembers after every step, and how it waits for a person." },
  { id: "tools", label: "Agent tools and memory", what: "How Claude asks for a tool, how it picks the next step, and what is remembered or lost." },
  { id: "guardrails", label: "Guardrails and security", what: "What stops a harmful request, one check at a time, and what gets through when a check is missing." },
  { id: "evaluation", label: "Evaluation", what: "How the AI parts are tested, how each score is worked out, and how far to trust it." },
  { id: "checks", label: "Checks and traces", what: "What is recorded about each run, and which rules a text has to pass." },
  { id: "monitoring", label: "Drift and monitoring", what: "How to notice that the model or the AI got worse, what an alarm misses, and when a retrain helps." },
  { id: "hosting", label: "Hosting", what: "What the server holds right now, and what it loses when it restarts." },
  { id: "cost", label: "Cost, speed and scaling", what: "Where each second and cent goes, and what breaks first when more people come." },
];

/** Topics of the "Under the hood" drawer (lib/underHood.ts) with raw data to show here. A test checks both sides. */
export const HOOD_LAYER: Record<string, LayerId> = {
  chunking: "ingestion", search: "search", rerank: "search", steps: "prompt", cache: "caches", "prompt-cache": "caches", sql: "sql",
  rules: "data", score: "model", leakage: "training", graph: "agents", saved: "agents", loop: "tools", tools: "tools", attacks: "guardrails", trail: "checks", production: "hosting",
  psi: "monitoring",
};

export type IndexedFile = { path: string; kind: string; chunks: number; chars: number };
export type FileList = { source: string; chunks: number; example: { path: string; chunk_id: string }; files: IndexedFile[] };
export type Cut = "section" | "size" | "end";
export type FileChunk = { chunk_id: string; row: number; section: string; text: string; chars: number; cut_after: Cut };
export type FileCuts = {
  path: string; kind: string; chunks: FileChunk[];
  /** The same file cut again on request. Null when the server does not have the file itself. */
  recut: { ms: number; chunks: number; raw_chars: number; public_chars: number; same: boolean } | null;
};
export type Words = { nonzero: number; vocabulary: number; strongest: { term: string; weight: number }[] };
export type Closest = { chunk_id: string; section: string; cosine: number };
export type Position = { position: number; value: number; words: string[] };
export type ChunkDetail = {
  row: number; stored: Record<string, string>; embedded_text: string; words: Words; vector: number[]; vector_bytes: number;
  number_type: string; length: number; starts_at_byte: number; positions: Position[]; closest: Closest[];
};
export type Tried = { words: Words; vector: number[] | null; closest: Closest[]; positions: Position[]; ms: number };
export type Storage = {
  version: string | null; disk: { name: string; holds: string; bytes: number; written: string }[];
  memory: { name: string; shape: number[]; bytes: number }[]; keyword_lists: number; vocabulary: number; kept_variance: number;
};

const WAKING = new Set([502, 503, 504]);
const WAITS_MS = [1000, 3000, 5000, 10000, 15000, 15000];

/** Reads wait for a sleeping server. A server without these routes says so in plain words. */
export async function call<T>(path: string, body?: unknown): Promise<T> {
  for (let i = 0; ; i++) {
    const code = getPasscode();
    const res = await fetch(`/api/inside/${path}`, {
      cache: "no-store", method: body === undefined ? "GET" : "POST", body: body === undefined ? undefined : JSON.stringify(body),
      headers: { "Content-Type": "application/json", ...(code ? { [PASSCODE_HEADER]: code } : {}) },
    }).catch(() => null);
    if (res?.ok) return res.json();
    if ((!res || WAKING.has(res.status)) && i < WAITS_MS.length) { await new Promise((r) => setTimeout(r, WAITS_MS[i])); continue; }
    if (!res) throw new ApiError(503, "The demo server did not answer. It may be waking up, which can take a minute.");
    const said = await res.json().catch(() => null);
    if (res.status === 401 && said?.passcode_needed) {
      const given = await askPasscode(said.detail);
      if (!given) throw new ApiError(401, "Cancelled.");
      savePasscode(given);
      continue;
    }
    if (res.status === 404 && said?.detail === "Not Found") throw new ApiError(404, "The API does not have this page's data yet. It needs a deploy.");
    throw new ApiError(res.status, typeof said?.detail === "string" ? said.detail : `The server reported a problem (${res.status}).`);
  }
}

export const inside = {
  files: () => call<FileList>("ingestion/files"),
  file: (path: string) => call<FileCuts>(`ingestion/file?path=${encodeURIComponent(path)}`),
  chunk: (id: string) => call<ChunkDetail>(`ingestion/chunk?id=${encodeURIComponent(id)}`),
  storage: () => call<Storage>("ingestion/storage"),
  tryText: (text: string) => call<Tried>("ingestion/try", { text }),
};

export const fmtBytes = (n: number) => (n < 1000 ? `${n} bytes` : n < 1e6 ? `${(n / 1000).toFixed(1)} KB` : `${(n / 1e6).toFixed(1)} MB`);

export const CUT_REASON: Record<Cut, string> = {
  section: "Cut here: the next part belongs to another section.",
  size: "Cut here: same section, but the next piece would pass the size limit.",
  end: "End of the file.",
};

export const KIND_RULE: Record<string, string> = {
  markdown: "Cut at headings", python: "Cut at functions and classes", notebook: "Cut at notebook cells",
  yaml: "Cut at settings", sql: "Cut at statements", ts: "Cut at entries", text: "Cut by size",
};

/** The same steps in the Databricks version. A test checks that every `code` is still in notebook 25. */
export const DATABRICKS_STEPS: { step: string; here: string; there: string; code: string }[] = [
  { step: "Files", here: "Read when the app is prepared for release", there: "Copied to a Unity Catalog Volume", code: "/lonestar_docs/app_docs" },
  { step: "Cutting", here: "app_docs.py", there: "The same app_docs.py", code: "app_docs.chunk_file" },
  { step: "Chunk text", here: "One JSON file", there: "A Delta table", code: "app_doc_chunks" },
  { step: "Embedding", here: "Word weights reduced to 128 numbers (TF-IDF and SVD)", there: "A neural embedding model", code: "databricks-gte-large-en" },
  { step: "Vectors", here: "One table in memory, saved as index.pkl", there: "A Vector Search index that follows the table", code: "create_delta_sync_index" },
  { step: "Search", here: "Every chunk is compared", there: "Approximate nearest neighbours, or hybrid", code: "HYBRID" },
];
