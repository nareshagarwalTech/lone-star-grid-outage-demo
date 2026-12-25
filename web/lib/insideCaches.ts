// Layer "Caches" of Inside the System: what the server returns, and the fixed facts about each cache.
import { call } from "./inside";

export type SwitchId = "exact" | "similar" | "search" | "prompt";
export type Switches = Record<SwitchId, boolean>;
export type StepState = "hit" | "miss" | "off" | "skipped" | "unavailable";
export type LabStep = { id: "exact" | "similar" | "search" | "claude"; state: StepState; note: string; ms: number | null };
export type LabRun = {
  answer: string; answered_by: "exact" | "similar" | "claude" | "guardrail" | "nobody"; steps: LabStep[]; usd: number; ms: number; switches: Switches; kept?: boolean;
  usage: { model: string; input_tokens: number; cache_write_tokens: number; cache_read_tokens: number; output_tokens: number; usd: number | null; usd_uncached: number | null; first_word_ms: number } | null;
};
export type TryId = "embedding" | "search" | "sql" | "index";
export type Tried = { on: boolean; ms: number; did: string; input?: string; available?: boolean; recorded?: { seconds: number; chunks: number; date: string; where: string } };
export type KvRun = {
  on: boolean; ms: number; tokens_read: number; steps: { ms: number; read: number }[]; written: number[]; cache_bytes: number; prompt: number; new: number;
  model: { layers: number; heads: number; width: number };
};
export type Pair = { stored: string; asked: string; same: boolean; details_agree: boolean; similarity: number };
export type Stale = { check: boolean; stored: number; truth: number; served: number; wrong: boolean; fingerprint_before: string; fingerprint_after: string };
export type CacheStatus = {
  answers: { entries: number; max: number; hits: number; similar_hits: number; misses: number; ttl_hours: number }; briefings: number;
  index_in_memory: boolean; word_lists: { entries: number; max: number; hits: number; misses: number };
};

/** `own_only`: the wording may lean on earlier messages, so only the identical question can match. */
export type CacheKey = { question: string; normalised: string; backend: string; version: string; version_covers: string[]; input: string; key: string; own_only: boolean };

export const cacheApi = {
  key: (text: string) => call<CacheKey>("caches/key", { text }),
  ask: (session: string, question: string, switches: Switches) => call<LabRun>("caches/ask", { session, question, switches }),
  forget: (session: string) => call<{ forgotten: boolean }>("caches/forget", { session }),
  tryOne: (id: TryId, on: boolean) => call<Tried>(`caches/try/${id}?on=${on}`),
  kv: (on: boolean) => call<KvRun>(`caches/try/kv?on=${on}`),
  pairs: () => call<{ pairs: Pair[]; used_similarity: number }>("caches/look-alikes"),
  stale: (check: boolean) => call<Stale>(`caches/stale?check=${check}`),
  status: () => call<CacheStatus>("caches/status"),
};

const LIMITS = {
  answersKept: 200, // checked
  answerHours: 24, // checked
  visitMinutes: 30, // checked
};
export const VISIT_MINUTES = LIMITS.visitMinutes;

export const SWITCHES: { id: SwitchId; label: string; what: string }[] = [
  { id: "exact", label: "Same question", what: "Response cache. Reuses the answer to the identical question." },
  { id: "similar", label: "Same meaning", what: "Semantic cache. Reuses the answer when only the wording differs." },
  { id: "search", label: "Search results", what: "Reuses the passages found for this question." },
  { id: "prompt", label: "Prompt cache", what: "Claude reuses the part of the prompt it has read before." },
];

export const EXAMPLES: { label: string; question: string }[] = [
  { label: "A question", question: "How does Storm Mode avoid data leakage?" },
  { label: "The same, reworded", question: "How do you prevent data leakage in Storm Mode?" },
  { label: "A look-alike", question: "How does Storm Mode cause data leakage?" },
];

export const TRIES: { id: TryId; label: string; use: string }[] = [
  { id: "embedding", label: "Question vector", use: "Not used by the app. The work it saves is already very small." },
  { id: "search", label: "Search results", use: "Not used by Ask. A repeated question is caught earlier, by the answer cache." },
  { id: "sql", label: "Data query", use: "Not used alone. Checking that the tables are unchanged can take as long as this query, so it pays only when a Claude answer is saved too." },
  { id: "index", label: "Search index", use: "In use. It is built once, saved on disk, and kept in memory while the server runs." },
];

export const CACHES: { name: string; use: "In use" | "Only on this page" | "Inside Claude"; lives: string; ends: string; risk: string }[] = [
  { name: "Same question", use: "In use", lives: "The server's memory", ends: `After ${LIMITS.answerHours} hours, when ${LIMITS.answersKept} newer answers push it out, or when the data, documents, prompts or model change`, risk: "An old answer, if a change is not noticed" },
  { name: "Same meaning", use: "In use", lives: "The same store, compared by vector", ends: "The same as above", risk: "The answer to a different question" },
  { name: "Prompt cache", use: "In use", lives: "Anthropic's servers. The Storm Planner uses it, Ask does not", ends: "5 minutes after its last use, or when anything before the marked point changes", risk: "None for the answer. A prompt that is never reused costs more" },
  { name: "KV cache", use: "Inside Claude", lives: "Memory beside the model", ends: "Usually when the answer is finished", risk: "None for the answer. It takes memory for every word" },
  { name: "Search index", use: "In use", lives: "Disk, then the server's memory", ends: "When the documents, search code or library versions change", risk: "Missing new documents until it is rebuilt" },
  { name: "Word lists for ranking", use: "In use", lives: "The server's memory", ends: "On restart, or when the least used are pushed out", risk: "None. The same text always gives the same list" },
  { name: "Storm briefing", use: "In use", lives: "A table in the database", ends: "When the scores, storm, prompt or model change", risk: "An old draft, but a person still approves it" },
  { name: "Question vector", use: "Only on this page", lives: "This page's test", ends: "With the test", risk: "None while the index stays the same" },
  { name: "Search results", use: "Only on this page", lives: "Your visit", ends: `${LIMITS.visitMinutes} minutes after your last run`, risk: "Missing new documents" },
  { name: "Browser files", use: "In use", lives: "Your device", ends: "When a new version of the site has new file names", risk: "None, because a changed file gets a new name" },
];
