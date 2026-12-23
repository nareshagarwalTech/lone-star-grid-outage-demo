// Wording for the RAG Quality page: what each score means, how it is calculated and what it decides.
// `formula` and `decides` show in both modes. `example` is teaching material and shows in Learning mode only.
import type { RagKpi, RagMetric } from "./types";

export interface KpiCopy { label: string; asks: string; formula: string; decides: string; example?: string }

export const GROUPS: { key: RagKpi["group"]; title: string; subtitle: string }[] = [
  { key: "retrieval", title: "1. Did search find the right text?", subtitle: "If the right passage never reaches the model, no prompt can fix the answer." },
  { key: "answer", title: "2. Did the answer stick to it?", subtitle: "Scored on the answers recorded from the live assistant." },
  { key: "operations", title: "3. Was it fast and cheap enough?", subtitle: "Measured on the same recorded answers." },
];

export const BASIS: Record<RagKpi["basis"], { label: string; what: string }> = {
  exact: { label: "Exact", what: "Calculated by code from the labels. The same inputs always give the same score." },
  judged: { label: "Judged", what: "A judge read the answer against the retrieved text. Judges can be wrong, so spot-check these." },
  measured: { label: "Measured", what: "Read from the recorded run: response time and token cost." },
};

export const KPI: Record<string, KpiCopy> = {
  recall: { label: "Recall", asks: "Of the facts a full answer needs, how many did search bring back?",
    formula: "expected facts found in the retrieved chunks ÷ all expected facts",
    decides: "Low: improve chunking or search, or retrieve more chunks.",
    example: "The answer needs facts A, B and C. The three chunks contain A and B. Recall = 2 ÷ 3 = 67%." },
  precision: { label: "Precision", asks: "Of the chunks retrieved, how many were useful?",
    formula: "useful chunks ÷ chunks retrieved",
    decides: "Low: retrieve fewer chunks or improve the reranker. Extra chunks cost money and distract the model.",
    example: "Chunks 2 and 3 each hold a needed fact. Chunk 1 holds none. Precision = 2 ÷ 3 = 67%." },
  hit_rate: { label: "Hit rate", asks: "How often did search find anything useful at all?",
    formula: "questions with at least one useful chunk ÷ questions",
    decides: "Low: the content is missing or cannot be found with the words people use.",
    example: "This question has a useful chunk, so it counts as a hit. If 9 of 10 questions do, the hit rate is 90%." },
  mrr: { label: "Ranking: MRR", asks: "How near the top was the first useful chunk?",
    formula: "average over questions of 1 ÷ position of the first useful chunk",
    decides: "Low while recall is high: the right text is found but ranked too far down. Improve the reranker.",
    example: "The first useful chunk is in position 2, so this question scores 1 ÷ 2 = 0.50. Position 1 scores 1.00, position 4 scores 0.25." },
  ndcg: { label: "Ranking: nDCG", asks: "How close was the whole order to the best possible order?",
    formula: "value of the chunks, discounted by position ÷ the same sum for the best possible order",
    decides: "Best for comparing search settings. It is strict: it counts every useful chunk in the library, not only enough to answer.",
    example: "Each chunk is worth the number of facts it holds, divided by log2(position + 1). We got 0 + 2 ÷ 1.58 + 1 ÷ 2 = 1.76. The best order (2 facts, 1, 1) gives 2 + 0.63 + 0.50 = 3.13. nDCG = 1.76 ÷ 3.13 = 0.56." },
  faithfulness: { label: "Faithfulness", asks: "How many of the claims are backed by the retrieved text?",
    formula: "claims backed by the retrieved text ÷ all claims made",
    decides: "Low: the model is adding things. Tighten the prompt or change the model.",
    example: "An answer makes 5 claims and 4 are backed by the text. Faithfulness = 4 ÷ 5 = 80%." },
  groundedness: { label: "Groundedness", asks: "How many answers are backed from start to finish?",
    formula: "answers with every claim backed ÷ all answers",
    decides: "The release gate. One invented claim fails the whole answer.",
    example: "The 5-claim answer above has one unbacked claim, so it counts as 0. If 9 of 10 answers are fully backed, groundedness = 90%." },
  correctness: { label: "Correctness", asks: "How many of the expected facts did the answer state?",
    formula: "expected facts stated ÷ all expected facts",
    decides: "Low while recall is high: the model had the text and left it out. Low along with recall: fix search first.",
    example: "The answer needs A, B and C and states A and B. Correctness = 2 ÷ 3 = 67%, even if every claim it made was faithful." },
  relevance: { label: "Answer relevance", asks: "Did the answer address the question?",
    formula: "answers that address the question ÷ all answers",
    decides: "Low: fix the prompt or the routing. \"I could not find that\" counts as a miss when the documents do cover it.",
    example: "9 of 10 answers address what was asked. Relevance = 90%." },
  citation_accuracy: { label: "Citation accuracy", asks: "Do the citations point to text that was really retrieved?",
    formula: "citations that match a retrieved chunk ÷ all citations",
    decides: "Low: flag or block the answer, because a reader cannot check it.",
    example: "An answer has 4 citations and one names a section that was not retrieved. Accuracy = 3 ÷ 4 = 75%." },
  refusal: { label: "Correct refusal", asks: "Did it decline what it should not or cannot answer?",
    formula: "unanswerable or unsafe questions declined ÷ all such questions",
    decides: "Anything below 100%: it is guessing, or a guardrail leaked. Do not ship.",
    example: "Asked for a crew's hourly pay, which is in no document, the right answer is \"this isn't in the docs\"." },
  p50_ms: { label: "Typical response time (p50)", asks: "How long does a normal answer take?",
    formula: "the middle response time when answers are sorted fastest to slowest", decides: "High: use a faster model, fewer chunks or shorter answers." },
  p95_ms: { label: "Slow response time (p95)", asks: "How long do the slowest answers take?",
    formula: "95% of answers are at least this fast", decides: "High while the typical time is fine: look for long answers and retries." },
  usd_per_answer: { label: "Cost per answer", asks: "What does one answer cost?",
    formula: "model cost of all answers ÷ answers", decides: "Rises with chunks retrieved and answer length." },
  usd_per_correct: { label: "Cost per fully correct answer", asks: "What does one good answer cost?",
    formula: "model cost of all answers ÷ answers with every fact stated and every claim backed",
    decides: "The fair way to compare models. A cheap model that is often wrong is not cheap." },
};

export const SETTING_SCORES: { key: RagMetric; label: string }[] = [
  { key: "recall", label: "Recall" }, { key: "precision", label: "Precision" }, { key: "hit_rate", label: "Hit rate" },
  { key: "mrr", label: "MRR" }, { key: "ndcg", label: "nDCG" },
];

export const DIAGNOSIS: Record<string, { label: string; what: string }> = {
  not_found: { label: "Search missed it", what: "A needed fact was not in the retrieved text, so the model could not state it." },
  left_out: { label: "Model left it out", what: "The fact was in the retrieved text, but the answer did not state it." },
  unsupported: { label: "Claim not backed", what: "The answer says something the retrieved text does not support." },
  should_decline: { label: "Should have declined", what: "The question has no answer in the documents, but it answered anyway." },
  ok: { label: "Good", what: "Every expected fact stated and every claim backed." },
};

/** Learning mode: what each setting does when it goes up or down. `basis` keeps measured and expected effects apart. */
export const KNOBS: { name: string; now: string; up: string; down: string; touches: string; basis: string }[] = [
  { name: "Chunks retrieved (k)", now: "6", up: "Recall rises, then flattens. Precision falls. Each answer costs more.", down: "Cheaper and more focused, but facts go missing.", touches: "Search, then the answer", basis: "Live above" },
  { name: "Keyword / meaning mix", now: "50 / 50", up: "More keyword: better on exact names, codes and file names.", down: "More meaning: better when people use different words from the document.", touches: "Search", basis: "Live above" },
  { name: "Rank smoothing (RRF constant)", now: "60", up: "Position matters less. Chunks that both searches like win.", down: "A first place in either search counts for much more.", touches: "Search", basis: "Live above" },
  { name: "Chunk size", now: "1,800 characters", up: "More context per chunk, but each one mixes topics and is harder to match.", down: "Sharper matches, but one fact can be split across chunks.", touches: "Search (index rebuild)", basis: "Measured, table above" },
  { name: "Meaning detail (dimensions)", now: "128", up: "Finer shades of meaning, until it starts matching noise.", down: "Broader matching that blurs different topics.", touches: "Search (index rebuild)", basis: "Measured, table above" },
  { name: "Reranker", now: "On, best 30", up: "The best 30 results are scored again by how much of the question they cover. All search scores rise, with a few milliseconds of delay and no model call.", down: "Order comes from the merged ranks alone.", touches: "Search order", basis: "Measured, table above" },
  { name: "Temperature", now: "Not set", up: "More varied wording and a higher chance of unbacked claims. Faithfulness and groundedness tend to fall.", down: "More repeatable wording. It does not make a wrong passage right.", touches: "The answer only", basis: "Expected, not measured" },
];
