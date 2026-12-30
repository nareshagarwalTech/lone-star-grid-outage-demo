"use client";

// The layer "Reranking and rewriting": why the best passage isn't first, what a better order is worth, and what only a better question can fix.

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorBox, Skeleton } from "@/components/ui";
import { rankingApi, total, type About } from "@/lib/insideRanking";
import { useLoad } from "./parts";
import { notes } from "./ranking/notes";
import { ByClaude, Cross, Limit, Proof, Score, Signals, Why } from "./ranking/Order";
import { Choice, Expand, Filters, FollowUps, TwoParts } from "./ranking/Rewrite";
import { Walk, type WalkStep } from "./Walk";

export function Ranking() {
  const { data, err, retry } = useLoad(rankingApi.about, "ranking");
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!data) return <Skeleton className="h-96" label="Opening the measurements…" />;
  return <Path a={data} />;
}

function Path({ a }: { a: About }) {
  const router = useRouter();
  const [id, onId] = useState("D08"); // the merged order sends nothing useful, and reranking puts the answer first
  const one = { a, id, onId };
  const open = (step: string) => (q: string) => { onId(q); router.push(`/inside?layer=ranking&step=${step}`, { scroll: false }); };
  const now = total(a.orders, "second"), cross = total(a.orders, "cross"), merged = total(a.orders, "merged");
  const small = a.claude.rank_fast && total(a.orders, "rank_fast"), missing = a.orders.reduce((n, r) => n + r.facts - r.in_pool, 0);
  const alone = total(a.ways.follow, "alone"), rewritten = a.claude.follow && total(a.ways.follow, "claude");
  const steps: WalkStep[] = [
    { id: "why", label: "Not always first", title: "Why isn’t the best passage always first?", body: <Why {...one} />,
      lead: `Search compares ${a.chunks.toLocaleString("en-US")} passages quickly, and quick means rough. The answer is often among the first ${a.pool}, but only ${a.sent} are sent to Claude. Reranking is a second look at those ${a.pool}.` },
    { id: "signals", label: "Reranking now", title: "What does this app’s reranking do?", body: <Signals {...one} />,
      lead: `It gives each of the ${a.pool} passages points for five things, such as how many of the question’s words it has. Over ${a.orders.length} test questions, that sends ${now.found} needed facts instead of ${merged.found}.` },
    { id: "score", label: "Scoring an order", title: "How do you tell a good order from a bad one?", body: <Score {...one} />,
      lead: "By where the useful passages stand. MRR looks at the first one, and nDCG looks at all of them. Here are the sums for one question." },
    { id: "cross", label: "A cross-encoder", title: "What if a model read the question and the passage together?", body: <Cross {...one} />,
      lead: "That is a cross-encoder. It is the usual reranker in production. It can judge better than counting words, but it has to read every passage again for every question." },
    { id: "claude", label: "Claude as reranker", title: "Could Claude put the passages in order?", body: <ByClaude {...one} />,
      lead: `Yes. It gets all ${a.pool} passages at once and returns the numbers of the best ten. It can compare them with each other, which a cross-encoder can’t.` },
    { id: "proof", label: "Which is better?", title: "Is a stronger reranker worth it?", body: <Proof a={a} onOpen={open("claude")} />,
      lead: small ? `The cross-encoder is not, on these documents: MRR ${cross.mrr.toFixed(2)} against ${now.mrr.toFixed(2)}. A small Claude model reaches ${small.mrr.toFixed(2)} and adds about a second, but on so few questions part of that could be luck.` : `The cross-encoder is not, on these documents: MRR ${cross.mrr.toFixed(2)} against ${now.mrr.toFixed(2)}.` },
    { id: "limit", label: "What it can’t fix", title: "What can’t reranking fix?", body: <Limit a={a} onOpen={open("why")} />,
      lead: `A passage that search never found. ${missing} of the ${now.facts} needed facts are not among the ${a.pool}, so no order can bring them back.` },
    { id: "follow", label: "Follow-up questions", title: "What happens when someone asks “and how does it do that?”", body: <FollowUps a={a} />,
      lead: `Search sees only those words, and “it” matches nothing. So the follow-up is first rewritten as a full question.${rewritten ? ` That sends ${rewritten.found} of ${alone.facts} needed facts instead of ${alone.found}.` : ""}` },
    { id: "split", label: "Two questions in one", title: "What if one question asks two things?", body: <TwoParts a={a} />,
      lead: "One search has to serve both parts, and the stronger part can take all six places. Searching each part by itself helps, if there is also more room." },
    { id: "expand", label: "Adding words", title: "Does it help to add words to the question?", body: <Expand a={a} />,
      lead: "Sometimes, and it can hurt. Three ways were tested. Only the strangest one, searching with an invented answer, found a little more." },
    { id: "filter", label: "Limiting the sources", title: "Should search look everywhere?", body: <Filters a={a} />,
      lead: "Usually yes. Leaving out code or guides removes noise, but it also removes answers." },
    { id: "choice", label: "What to use", title: "What should this app use?", body: <Choice a={a} />,
      lead: small ? "What was there, plus the small Claude model as reranker, behind a switch in Ask that is off. It is the only change that clearly improved the order." : "Keep what is there. None of the tested changes clearly improved the order." },
  ];
  const extra = notes(a);
  return <Walk layer="ranking" steps={steps.map((s) => ({ ...s, ...extra[s.id] }))} />;
}
