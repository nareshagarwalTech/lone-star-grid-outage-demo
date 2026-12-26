"use client";

// Steps 7 and 8: one answer cut into claims, and which part of the system to blame for a missing fact.

import { useState } from "react";
import { DIAGNOSIS } from "@/lib/ragQuality";
import { row, type Overview, type Question } from "@/lib/insideEvaluation";
import { B, Head, Kept, OneQuestion, Stack, Table, Yes, pct, type Chosen } from "./shared";

function Claims({ q, o }: { q: Question; o: Overview }) {
  const [open, setOpen] = useState(false);
  const backed = q.claims.filter((c) => c.backed).length, stated = q.facts.filter((f) => f.stated).length, cited = q.citations.filter((c) => c.verified).length;
  const sorted = [...q.claims].sort((a, b) => Number(a.backed) - Number(b.backed));
  return (
    <Stack>
      <div>
        <Head right={<Kept date={o.run.date} />}>The answer</Head>
        <div className={`whitespace-pre-wrap rounded-lg bg-slate-50 p-4 text-sm leading-relaxed text-slate-900 [overflow-wrap:anywhere] ${open ? "" : "max-h-48 overflow-hidden"}`}>{q.answer}</div>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="mt-1 py-1 text-sm text-sky-800 underline">{open ? "Show less" : "Show the whole answer"}</button>
      </div>
      <div>
        <Head right={<Kept date={o.run.date} />}>The same answer as {q.claims.length} claims</Head>
        <Table head={["Claim", "Do the passages say so?"]} rows={sorted.map((c, i) => ({ id: String(i), cells: [<span key="c">{c.claim}{c.why && <span className="mt-1 block text-slate-700">Why not: {c.why}</span>}</span>, <Yes key="y" ok={c.backed} yes="Backed" no="Not backed" />] }))} />
      </div>
      <Table numbers={1} head={["Score", "What it asks", "The sum", "Result"]} rows={[
        { id: "f", cells: ["Faithfulness", "Is what it says in the passages?", `${backed} backed ÷ ${q.claims.length} claims`, <B key="v">{pct(backed / q.claims.length)}</B>] },
        { id: "g", cells: ["Groundedness", "Is the whole answer clean?", backed === q.claims.length ? "Every claim is backed" : "At least one claim is not backed", <B key="v">{backed === q.claims.length ? "Pass" : "Fail"}</B>] },
        { id: "c", cells: ["Correctness", "Does it give the needed facts?", `${stated} given ÷ ${q.facts.length} needed`, <B key="v">{pct(stated / q.facts.length)}</B>] },
        { id: "r", cells: ["Relevance", "Does it answer what was asked?", "The judge says yes or no", <B key="v">{q.answers_question ? "Yes" : "No"}</B>] },
        { id: "s", cells: ["Citations", "Does each source exist among the passages?", q.citations.length ? `${cited} valid ÷ ${q.citations.length} cited` : "No citations", <B key="v">{q.citations.length ? pct(cited / q.citations.length) : "–"}</B>] }]} />
    </Stack>
  );
}
export const AnswerScores = (p: Chosen) => (
  <Stack>
    <OneQuestion {...p}>{(q) => <Claims q={q} o={p.o} />}</OneQuestion>
    <div className="rounded-lg bg-slate-50 p-4 text-sm leading-relaxed text-slate-800"><b className="text-slate-900">An answer can be faithful and useless.</b> For “How does the web app call the API without CORS problems?” every claim is backed, so faithfulness is 100%. It gives none of the needed facts, so correctness is 0%. That is why one score is never enough. <button type="button" onClick={() => p.onId("D04")} className="py-1 text-sky-800 underline">Show that answer</button></div>
  </Stack>
);

export function Blame({ o, onOpen }: { o: Overview; onOpen: (id: string) => void }) {
  const f = o.facts, total = row(o, "correctness").den;
  return (
    <Stack>
      <div>
        <Head right={<Kept date={o.run.date} />}>All {total} needed facts</Head>
        <Table numbers={2} head={["", "In the answer", "Not in the answer"]} rows={[
          { id: "f", cells: ["Search found it", <B key="a">{f.found_stated}</B>, <B key="b">{f.found_unstated}</B>] },
          { id: "m", cells: ["Search missed it", <B key="a">{f.missed_stated}</B>, <B key="b">{f.missed_unstated}</B>] }]} />
      </div>
      <dl className="space-y-3 text-sm leading-relaxed text-slate-800">
        <div><dt className="font-semibold text-slate-900">{DIAGNOSIS.not_found.label}: {f.missed_unstated}</dt><dd className="max-w-[70ch]">Claude never saw the fact. A better prompt cannot help. Improve the search or the documents.</dd></div>
        <div><dt className="font-semibold text-slate-900">{DIAGNOSIS.left_out.label}: {f.found_unstated}</dt><dd className="max-w-[70ch]">The fact was in the passages and the answer skipped it. Look at the prompt, or at how many passages compete for attention.</dd></div>
        <div><dt className="font-semibold text-slate-900">In the answer, although search missed it: {f.missed_stated}</dt><dd className="max-w-[70ch]">This looks impossible, so it is worth opening. Either the answer key missed a passage, or Claude worked the fact out or guessed it. <button type="button" onClick={() => onOpen("D07")} className="py-1 text-sky-800 underline">Open that question</button></dd></div>
      </dl>
    </Stack>
  );
}
