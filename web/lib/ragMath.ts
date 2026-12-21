// The real numbers behind each score on the RAG Quality page (Learning mode). Everything is worked out from the
// report itself, so it stays right when the questions, the answers or the index change.
import type { RagKpi, RagQuestion, RagReport } from "./types";

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const usd = (v: number) => `$${v.toFixed(3)}`;
const secs = (ms: number) => `${(ms / 1000).toFixed(2)} s`;

export const firstUseful = (q: RagQuestion) => q.chunks!.find((c) => c.facts.length)?.rank ?? null;
const backed = (q: RagQuestion) => q.judge.claims! - q.judge.unsupported!.length;
const names = (qs: RagQuestion[]) => qs.map((q) => `"${q.q}"`).join(", ");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Same rule as numpy.percentile: a position between two answers takes a value between them. */
function percentileSteps(ms: number[], p: number): string[] {
  const sorted = [...ms].sort((a, b) => a - b), n = sorted.length;
  const at = 1 + (p / 100) * (n - 1), lo = Math.floor(at), share = at - lo;
  const below = sorted[lo - 1], above = sorted[Math.min(lo, n - 1)];
  const place = `Sort the ${n} response times, fastest first. The position is 1 + ${p / 100} × (${n} − 1) = ${Number(at.toFixed(2))}.`;
  const shown = (v: number) => `${secs(v)}, shown as ${(v / 1000).toFixed(1)} s`;
  if (share < 1e-9) return [place, `Answer number ${lo} took ${shown(below)}.`];
  return [place, `Number ${lo} took ${secs(below)} and number ${lo + 1} took ${secs(above)}, so go ${share.toFixed(2)} of the way between them.`,
    `${secs(below)} + ${share.toFixed(2)} × (${secs(above)} − ${secs(below)}) = ${shown(below + share * (above - below))}`];
}

/** Step by step, how one overall score comes out of the individual questions. */
export function overallSteps(k: RagKpi, d: RagReport): string[] {
  const docs = d.questions.filter((q) => q.kind === "docs"), n = docs.length;
  const share = `${k.num} ÷ ${k.den} = ${pct(k.value)}`;
  switch (k.key) {
    case "recall": {
      const each = sum(docs.map((q) => q.scores!.recall)) / n;
      return [`The ${n} questions the documents can answer need ${k.den} facts in total. Search brought back ${k.num} of them.`, share,
        `All facts go into one pot, so a question with 5 facts counts more than one with 2. Averaging each question's own recall instead gives ${pct(each)}.`];
    }
    case "precision":
      return [`${n} questions × ${d.run.k} chunks each = ${k.den} chunks retrieved. ${k.num} of them hold at least one needed fact.`, share];
    case "hit_rate": {
      const none = docs.filter((q) => firstUseful(q) === null);
      return [`${k.num} of ${n} questions got at least one useful chunk.${none.length ? ` The miss: ${names(none)}` : ""}`, share];
    }
    case "mrr": {
      const at = (p: number) => docs.filter((q) => firstUseful(q) === p).length;
      const terms = Array.from({ length: d.run.k }, (_, i) => i + 1).filter(at);
      const none = docs.filter((q) => firstUseful(q) === null).length;
      return ["Each question scores 1 ÷ the position of its first useful chunk.",
        ...terms.map((p) => `Position ${p}: ${plural(at(p), "question")} × ${(1 / p).toFixed(2)} = ${(at(p) / p).toFixed(2)}`),
        ...(none ? [`No useful chunk: ${plural(none, "question")} × 0 = 0`] : []),
        `Total ${k.num.toFixed(2)} ÷ ${n} questions = ${k.value.toFixed(2)}`];
    }
    case "ndcg": {
      const by = [...docs].sort((a, b) => b.scores!.ndcg - a.scores!.ndcg), top = by[0], low = by[n - 1];
      return ["Each question scores its own order against the best possible one. Open a question below to see its sum.",
        `Best: ${top.scores!.ndcg.toFixed(2)} for "${top.q}" Lowest: ${low.scores!.ndcg.toFixed(2)} for "${low.q}"`,
        `The ${n} scores add up to ${k.num.toFixed(2)}. ${k.num.toFixed(2)} ÷ ${n} = ${k.value.toFixed(2)}`];
    }
    case "faithfulness":
      return [`The ${n} answers make ${k.den} claims. ${k.den - k.num} of them ${k.den - k.num === 1 ? "is" : "are"} not backed by the text the model was given.`, share];
    case "groundedness": {
      const bad = docs.filter((q) => backed(q) < q.judge.claims!);
      return [`${k.num} of ${n} answers have every claim backed.${bad.length ? ` The others: ${names(bad)}` : ""}`, share,
        `One answer moves this score by ${(100 / n).toFixed(1)} points, so do not read much into a small change.`];
    }
    case "correctness":
      return [`Of the ${k.den} facts needed, the answers state ${k.num}.`, share];
    case "relevance": {
      const bad = docs.filter((q) => !q.judge.answers_question);
      return [`${k.num} of ${n} answers address the question.${bad.length ? ` The others: ${names(bad)}` : ""}`, share];
    }
    case "citation_accuracy":
      return [`The ${n} answers contain ${k.den} citations. ${k.num} name a chunk that was retrieved.`, share];
    case "refusal":
      return [`${d.run.questions.unanswerable} questions the documents cannot answer + ${d.run.questions.unsafe} unsafe ones = ${k.den}. ${k.num} were declined.`, share];
    case "p50_ms": return percentileSteps(docs.map((q) => q.latency_ms), 50);
    case "p95_ms": return percentileSteps(docs.map((q) => q.latency_ms), 95);
    case "usd_per_answer":
      return [`The model cost of all ${n} answers adds up to ${usd(k.num)}.`, `${usd(k.num)} ÷ ${k.den} = ${usd(k.value)}`];
    case "usd_per_correct": {
      const all = docs.filter((q) => q.facts!.every((f) => f.stated)).length;
      return [`${all} answers state every fact. ${k.den} of those also have every claim backed, so ${k.den} count as good.`,
        `The cost still covers all ${n} answers: ${usd(k.num)} ÷ ${k.den} = ${usd(k.value)}`];
    }
    default: return [];
  }
}

/** What each word in the formulas means here, and where the definition can mislead. */
export const DEFINITIONS: { term: string; what: string; careful: string }[] = [
  { term: "Chunk", what: "One passage of the app's own documents or code, up to 1,800 characters. Search returns 6 of them, and the model reads up to 1,600 characters of each.",
    careful: "A fact in the last part of a long chunk does not count, because the model never sees it." },
  { term: "Expected fact", what: "Something a full answer must say. Each question has a short list of them. This is the answer key.",
    careful: "Claude wrote the facts while building this page, and no person has reviewed them. A missing or badly worded fact changes the score." },
  { term: "A chunk holds a fact", what: "Each fact has one or more text patterns. A chunk holds the fact only when every pattern appears in its file path, its section title or the text the model reads. Code checks this, not a model.",
    careful: "It checks words, not meaning. A chunk that says the same thing in unexpected words is missed, and one that uses the words for another reason is counted." },
  { term: "Useful chunk", what: "A chunk that holds at least one expected fact. Its value is the number of facts it holds.",
    careful: "\"Not useful\" does not mean off topic. A chunk can be about the right subject and still hold none of the listed facts." },
  { term: "Claim", what: "One factual statement in the answer. Headings, offers of help and \"this isn't in the documents\" are not claims.",
    careful: "How finely to split an answer is a judgement. Splitting more finely makes one bad claim weigh less." },
  { term: "Backed claim", what: "The text given to the model states the claim, or it follows directly from that text.",
    careful: "Backed means it matches the source, not that it is true. If the source is wrong, a backed claim is wrong too." },
  { term: "Stated fact", what: "An expected fact that the answer actually gives, in any wording.",
    careful: "Judged by reading, unlike \"found\", which is checked by code. A fact can be found but not stated." },
  { term: "Valid citation", what: "A citation whose file and section match a chunk that was retrieved.",
    careful: "It proves the source exists and was read. It does not prove that the source backs the sentence next to it. Faithfulness covers that." },
];
