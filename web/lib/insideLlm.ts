// The layer "Inside the language model": the values saved from GPT-2 small by api/inside/record_llm.py, and its tokenizer.
import calls from "./insideLlmCalls.json";
import { tokenizer, type Scored, type Setting, type Tokenizer } from "./llmMath";

export type Chance = { word: string; p: number };
export type Written = { word: string; p: number; top: Chance[] };
export type Case = { label: "none" | "right" | "wrong"; passage: string | null; top: Chance[]; chances: Record<string, number> };
export type Saved = {
  model: { name: string; by: string; year: number; layers: number; heads: number; width: number; window: number; words: number; weights: number; bytes: number };
  recorded: string; temperatures: number[]; top_ps: number[];
  vectors: { words: { word: string; id: number; numbers: number[]; near: { word: string; closeness: number }[] }[]; places: { place: number; numbers: number[] }[] };
  /** looks[layer][head][word]: percent given to each word up to and including itself. */
  attention: { words: string[]; looks: number[][][][] };
  layers: { lens: { text: string; after: Chance[][] }[]; meanings: { texts: string[]; pairs: { a: number; b: number; closeness: number[] }[] } };
  scores: { text: string; words: Scored[]; lowest: number; settings: Setting[] }[];
  writing: { prompt: string; runs: { temperature: number; seed: number; steps: Written[] }[] };
  loop: { prompt: string; text: string };
  founded: { prompt: string; top: Chance[]; runs: { seed: number; text: string }[] };
  sources: Record<"clearance" | "gust", { question: string; cases: Case[] }>;
  window: { window: number; source_tokens: number; runs: { between: number; tokens: number; cut: number; p: number; top: Chance[] }[] };
  base: { prompt: string; text: string };
  prompt_size: { characters: number; gpt2: number; claude: number; model: string };
};

async function get(file: string): Promise<Response> {
  const res = await fetch(`/models/gpt2/${file}`);
  if (!res.ok) throw new Error(`The saved values could not be downloaded (${res.status}).`);
  return res;
}
export const loadSaved = () => get("saved.json").then((r) => r.json() as Promise<Saved>);

let ready: Promise<Tokenizer> | null = null;
export const loadTokenizer = () => (ready ??= get("merges.txt").then((r) => r.text()).then(tokenizer).catch((e) => { ready = null; throw e; }));

/** Every kind of request the app sends to Claude. api/tests/test_inside_llm.py compares this list with real requests. */
export type ClaudeCall = { id: string; job: string; page: string; tier: "main" | "fast"; max_tokens: number; effort: string | null; reply: string };
/** Claude, the middle of our own recorded calls. A test compares it with api/domain/pricing.py. */
export const CHARS_PER_TOKEN = 2.35;
export const CALLS = calls as ClaudeCall[];
/** From Anthropic's documentation, read on 26 December 2026. */
export const CLAUDE = {
  read: "26 December 2026", window: 1_000_000,
  main: { name: "Claude Sonnet 5.5", effort: "high" }, fast: { name: "Claude Haiku 5.5", effort: "medium" },
  docs: {
    sampling: "https://platform.claude.com/docs/en/api/migration-2026-10-21", sonnet: "https://platform.claude.com/docs/en/models/sonnet-5-5/overview",
    haiku: "https://platform.claude.com/docs/en/models/haiku-5-5/migration-guide", window: "https://platform.claude.com/docs/en/build-with-claude/context-windows",
    false: "https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/reduce-hallucinations", glossary: "https://platform.claude.com/docs/en/about-claude/glossary",
  },
};
