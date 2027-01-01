"use client";

// Answer cache on Ask Lone Star Grid: hit / miss on each answer, and the cache's own card on /ask.

import { useEffect, useState } from "react";
import { useAskedQuestions } from "@/components/AskChat";
import { Button, Card, ErrorBox, Kpi, LearnNote, Hint, Term } from "@/components/ui";
import { api, fmtUsd } from "@/lib/api";
import type { AnswerCacheInfo, AnswerCacheStats, CacheMissReason } from "@/lib/types";

const secs = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
const ago = (s: number) => s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${(s / 3600).toFixed(1)} h`;

const REASON: Record<CacheMissReason, string> = {
  not_stored: "not stored yet", data_changed: "data changed", expired: "too old", refresh: "fresh answer requested",
};

export function CacheBadge({ c }: { c: AnswerCacheInfo }) {
  if (c.status === "off") return null;
  const hit = c.status === "hit";
  return (
    <Hint focusable text={!hit ? "No stored answer could be reused, so this one was written fresh."
      : c.match === "exact" ? "The same question was answered before, so its stored answer was reused. No AI model was called."
        : "A question with the same meaning was answered before, so its stored answer was reused. No AI model was called."}>
      <span className={`rounded-full px-2 py-0.5 font-semibold ring-1 ${hit
        ? "bg-success-soft text-success ring-success/30" : "bg-muted text-muted-foreground ring-border"}`}>
        {!hit ? "Cache miss" : c.match === "exact" ? "Cache hit: same question" : "Cache hit: same meaning"}
      </span>
    </Hint>
  );
}

/** Why this answer was a hit or a miss, and what a hit saved. */
export function CacheLine({ c, onFresh }: { c: AnswerCacheInfo; onFresh?: () => void }) {
  const asked = useAskedQuestions();
  if (c.status === "off") return null;
  if (c.status === "hit") {
    return (
      <div className="mb-2 rounded-lg bg-success-soft px-2.5 py-1.5 text-xs text-success ring-1 ring-success/30">
        {c.match === "similar" && (
          <div className="mb-0.5">Matched to: <b>{c.matched_question}</b> ({Math.round((c.similarity ?? 0) * 100)}% similar)</div>
        )}
        Reused the answer from {ago(c.age_s)} ago, saving {secs(c.saved_ms)} and {fmtUsd(c.saved_usd)}. {c.detail}
        {onFresh && (
          <button type="button" onClick={onFresh} className="ml-1.5 font-semibold underline hover:text-success">
            Get a fresh answer
          </button>
        )}
      </div>
    );
  }
  const next = !c.stored ? `Not saved: ${c.not_stored_because}.`
    : c.scope === "everyone" ? "Saved, so asking it again will be a hit."
      : "Saved for this point of this conversation only, because it leans on earlier messages.";
  const near = c.near_miss && asked.get(c.near_miss.key); // only this tab's own questions can be named
  return (
    <div className="mb-2 text-xs text-muted-foreground">
      {c.detail} {next}
      {near && (
        <div className="mt-0.5">
          Closest stored question: &ldquo;{near}&rdquo; ({Math.round(c.near_miss!.similarity * 100)}% similar). Not reused, because the wording differs in a way that could change the answer.
        </div>
      )}
    </div>
  );
}

/** Hit rate, savings and the stored entries. Reloads whenever this tab gets a new answer. */
export function AnswerCacheCard() {
  const asked = useAskedQuestions();
  const [s, setS] = useState<AnswerCacheStats | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = (p: Promise<AnswerCacheStats>) =>
    p.then((v) => { setS(v); setErr(null); }).catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  useEffect(() => { load(api.answerCache()); }, [asked]);

  const reasons = Object.entries(s?.miss_reasons ?? {}) as [CacheMissReason, number][];
  return (
    <Card className="mt-4" title="Answer cache"
      subtitle="Asking a question again, in the same or other words, returns the stored answer without calling the AI model, as long as the documents and data behind it have not changed."
      right={s && <Button variant="secondary" className="shrink-0 whitespace-nowrap" hint="Deletes every stored answer. The next time any question is asked, it goes to the model." onClick={() => load(api.clearAnswerCache())}>Clear cache</Button>}>
      {err && <ErrorBox error={err} />}
      {s && (
        <>
          <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
            <Kpi label="Hit rate" tip="Share of questions answered from the cache, out of all that looked in it." value={s.hit_rate === null ? "—" : `${Math.round(s.hit_rate * 100)}%`} hint={`${s.hits - s.similar_hits} same question, ${s.similar_hits} same meaning, of ${s.hits + s.misses}`} />
            <Kpi label="Misses" tip="Questions that found no reusable answer and went to the model, with the reasons." value={s.misses} hint={reasons.map(([r, n]) => `${n} ${REASON[r]}`).join(", ") || "none yet"} />
            <Kpi label="Time saved" tip="For each hit: how long the answer first took to write, minus how long the reuse took, added up." value={secs(s.saved_ms)} hint="against the first answer" />
            <Kpi label="Cost saved" tip="What the reused answers cost in AI model calls when they were first written. Estimated from list prices." value={fmtUsd(s.saved_usd)} hint="estimated, list prices" />
          </div>
          {s.entries.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">Nothing is stored. Ask a question twice to see a miss, then a hit.</p>
          ) : (
            <div className="scroll-x mt-4 max-h-80 overflow-y-auto">
              <table className="@max-wide:min-w-[40rem] w-full text-xs tabular-nums">
                <thead className="sticky top-0 bg-card">
                  <tr className="border-b border-border text-left text-muted-foreground">
                    {[["Key", "Cache key"], ["Question"], ["Dropped when"], ["Age"], ["Hits", "Cache hits"], ["Saved"]].map(([h, k]) => <th key={h} className="px-2 py-1.5 font-medium">{h === "Question" ? h : <Term k={k}>{h}</Term>}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {s.entries.map((e) => (
                    <tr key={e.key} className="border-b border-border align-top">
                      <td className="px-2 py-1.5"><code className="rounded bg-muted px-1 text-[11px]">{e.key.slice(0, 8)}</code></td>
                      <td className="px-2 py-1.5 text-foreground">
                        {asked.get(e.key) ?? <span className="text-muted-foreground">Asked outside this tab</span>}
                        {e.scope === "conversation" && <span className="ml-1 text-muted-foreground">(this conversation only)</span>}
                      </td>
                      <td className="px-2 py-1.5 text-muted-foreground">
                        {e.tables.length ? <>{e.tables.map((t, i) => <span key={t}>{i > 0 && " or "}<code className="text-[11px]">{t}</code></span>)} changes</> : "documents, prompt or model change"}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-muted-foreground">{ago(e.age_s)}</td>
                      <td className="px-2 py-1.5 text-muted-foreground">{e.hits}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-muted-foreground">{e.hits ? `${secs(e.saved_ms)}, ${fmtUsd(e.saved_usd)}` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            Counting for {ago(s.since_s)}. Every answer also expires after {s.ttl_hours} hours, and the oldest unused ones go
            once {s.max_entries} are stored. The cache lives in the API&apos;s memory, so it empties when the server restarts or sleeps.
          </p>
        </>
      )}
      <LearnNote title="How the cache works" className="mt-4">
        <ul className="list-disc space-y-1 pl-4">
          <li><b>Key:</b> a hash of the question (ignoring capitals, spacing and end punctuation) plus the version of the documents, prompts and models. <b>Value:</b> the finished answer with its sources, original cost and original time.</li>
          <li><b>Same meaning, other words (semantic cache):</b> if the exact key is not there, the assistant&apos;s semantic index (TF-IDF + SVD) finds the closest stored questions. A second check then compares the details: after dropping filler words and folding synonyms, both questions must hold the same words. No AI model is called.</li>
          <li><b>Why similarity alone is not enough:</b> &quot;worst SAIDI in the last 12 months&quot; and &quot;in the last 6 months&quot; look almost identical to a similarity search and need different answers. On 35 look-alike test pairs, an 80% similarity cut-off alone would have given 28 wrong answers. With the detail check it was 0. The price: 12 of 25 genuine rewordings were missed and went to the model.</li>
          <li><b>Stale data:</b> a data answer keeps a fingerprint (row count and content hash) of each table its SQL read. Every lookup recomputes it, so Reset Demo or a patrol update that changes one of those tables turns the next ask into a miss.</li>
          <li><b>Follow-ups:</b> &quot;and by zone?&quot; means different things in different chats, so its key includes the conversation.</li>
          <li><b>Never cached:</b> refusals, answers with a source that could not be verified, answers cut short, and fallback answers. The guardrail runs before the lookup, and evals skip the cache so their scores, speed and cost stay real.</li>
        </ul>
        <p className="mt-2">
          <b>If an interviewer says &quot;KV cache&quot;,</b> they often mean something else: the attention keys and values a model keeps in
          GPU memory so it does not re-read earlier tokens for each new one. That lives inside the model server, so with a hosted model we
          can&apos;t build it. The closest control is the provider&apos;s prompt caching, which makes a repeated prompt opening cheaper but still
          runs the model. This answer cache skips the model altogether.
        </p>
      </LearnNote>
    </Card>
  );
}
