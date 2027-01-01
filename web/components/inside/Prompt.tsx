"use client";

import { useState } from "react";
import { Card, ErrorBox, LearnNote, Refreshing, Skeleton } from "@/components/ui";
import { fmtNum, fmtUsd } from "@/lib/api";
import { PROMPT_EXAMPLES, searchApi, type PromptBlock, type PromptResult } from "@/lib/insideSearch";
import { AskForm, Facts, Origin, useLoad } from "./parts";

const LIVE = <Origin>Live from the server</Origin>;
const KIND: Record<PromptBlock["kind"], { name: string; bar: string; box: string }> = {
  rules: { name: "Rules", bar: "bg-violet", box: "border-violet bg-violet-soft" },
  label: { name: "Label", bar: "bg-muted-foreground", box: "border-input bg-muted" },
  chunk: { name: "Chunk", bar: "bg-info", box: "border-info bg-info-soft" },
  question: { name: "Question", bar: "bg-warning", box: "border-warning bg-warning-soft" },
};

function Block({ b, n }: { b: PromptBlock; n: number | null }) {
  const [open, setOpen] = useState(false);
  const long = b.text.length > 400;
  return (
    <li className={`rounded-r-lg border-l-4 p-3 ${KIND[b.kind].box}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-foreground">
        <b className="min-w-0 text-sm text-foreground [overflow-wrap:anywhere]">{n ? `Chunk ${n}: ${b.title}` : b.title}</b><span className="tabular-nums">{fmtNum(b.chars)} characters</span>
      </div>
      <pre className="mt-2 whitespace-pre-wrap font-mono text-xs leading-relaxed text-foreground [overflow-wrap:anywhere]">{long && !open ? `${b.text.slice(0, 400)}…` : b.text}</pre>
      {long && <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="mt-1 py-1 text-sm text-info underline">{open ? "Show less" : "Show all of it"}</button>}
      {!!b.left_out && <p className="mt-1 text-xs text-foreground">The last {fmtNum(b.left_out)} characters of this chunk are not sent.</p>}
    </li>
  );
}

function Sent({ d }: { d: PromptResult }) {
  if (d.refused) return <p className="text-sm text-foreground"><b className="block text-foreground">Stopped before any search.</b>Fixed rules caught this question, so no prompt was built and Claude was not called. The reply is: “{d.refused}”</p>;
  const chunks = d.blocks.filter((b) => b.kind === "chunk");
  const sum = (kind: PromptBlock["kind"]) => d.blocks.filter((b) => b.kind === kind).reduce((n, b) => n + b.chars, 0);
  const shown = (["rules", "chunk", "question"] as const).map((k) => ({ k, name: k === "chunk" ? `${chunks.length} chunks` : KIND[k].name, share: sum(k) / d.characters }));
  return (
    <>
      <Facts items={[["Characters", fmtNum(d.characters)], ["Tokens, estimated", `about ${fmtNum(d.blocks.reduce((n, b) => n + b.tokens_estimated, 0))}`], ["Chunks", fmtNum(chunks.length)], ["Earlier messages", "None"]]} />
      <div className="mt-4 flex h-4 gap-0.5" aria-hidden>{d.blocks.filter((b) => b.kind !== "label").map((b, i) => <span key={i} className={`rounded-sm ${KIND[b.kind].bar}`} style={{ flexGrow: b.chars, flexBasis: 2 }} />)}</div>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-foreground">{shown.map((x) => <li key={x.k} className="inline-flex items-center gap-2"><span className={`h-3 w-3 rounded-sm ${KIND[x.k].bar}`} aria-hidden />{x.name}: {(x.share * 100).toFixed(x.share < 0.1 ? 1 : 0)}%</li>)}</ul>
      <ol className="mt-4 space-y-3">{d.blocks.map((b, i) => <Block key={d.question + i} b={b} n={b.kind === "chunk" ? chunks.indexOf(b) + 1 : null} />)}</ol>
      <LearnNote title="How it is sent" className="mt-4">The rules go in the system field, and everything after them goes in the user message. In a chat, the last six messages are added before the question. This page asks each question on its own.</LearnNote>
    </>
  );
}

function Answer({ d }: { d: PromptResult }) {
  if (d.refused) return <p className="text-sm text-foreground">There is no answer to check.</p>;
  const r = d.recorded;
  if (!r) return <p className="text-sm text-foreground">There is no recorded answer to this question, and this page does not call Claude. Choose an example or a recorded question, or ask it on the Ask page.</p>;
  const cites = new Map(r.pieces.filter((p) => p.verified !== undefined).map((p) => [p.text, p]));
  const good = [...cites.values()].filter((p) => p.verified).length;
  return (
    <>
      <Facts items={[["Model", r.model], ["Cost", fmtUsd(r.usd)], ["Time", `${(r.latency_ms / 1000).toFixed(1)} s`], ["Sources that exist", cites.size ? `${good} of ${cites.size}` : "None cited"]]} />
      {!r.same_chunks && <p className="mt-3 text-sm text-foreground">The index has changed since this answer was recorded, so the chunks above are not all the ones Claude read.</p>}
      <div className="mt-4 whitespace-pre-wrap rounded-lg border border-border p-4 text-sm leading-relaxed text-foreground [overflow-wrap:anywhere]">
        {r.pieces.map((p, i) => p.verified === undefined ? <span key={i}>{p.text}</span> : (
          <span key={i} className={`rounded px-1 text-[0.92em] ring-1 ${p.verified ? "bg-success-soft text-success ring-success/30" : "bg-destructive-soft text-destructive ring-destructive/30"}`}>{p.verified ? "✓" : "✗ Not found:"} {p.text}</span>))}
      </div>
      <p className="mt-3 text-sm text-foreground">{!cites.size ? "The answer names no source, so Ask marks it as unverified."
        : good === cites.size ? "Every source it names is a real section of the index. This check was run just now."
        : "Some names it gives match nothing in the index, often because Claude shortened them. Ask marks those sources as not verified and does not store the answer for reuse."}</p>
      <p className="mt-1 text-sm text-foreground">The check proves that a source exists, not that it supports the sentence. A second check by Claude covers that on the Ask page.</p>
    </>
  );
}

export function Prompt() {
  const [text, setText] = useState(PROMPT_EXAMPLES[0].question);
  const [asked, setAsked] = useState(text);
  const saved = useLoad(searchApi.saved, "saved");
  const { data: d, loading, err, retry } = useLoad(() => searchApi.prompt(asked), asked);
  const ask = (q: string) => { setText(q); setAsked(q.trim()); };
  const show = (body: (d: PromptResult) => React.ReactNode) => (!d ? <Skeleton className="h-48" label="Building the prompt…" /> : <Refreshing active={loading} label="Building the prompt…">{body(d)}</Refreshing>);
  return (
    <div className="space-y-4">
      <Card title="1. Choose a question" subtitle="The prompt is built on the server and shown here instead of being sent." right={LIVE}>
        <AskForm value={text} onChange={setText} onAsk={ask} busy={loading} action="Build the prompt" examples={PROMPT_EXAMPLES} />
        {saved.data && (
          <label className="mt-3 block text-sm text-foreground">All {saved.data.questions.length} questions with a recorded answer
            <select value={saved.data.questions.some((q) => q.q === asked) ? asked : ""} onChange={(e) => e.target.value && ask(e.target.value)} className="mt-1 block w-full rounded-md border border-border bg-card px-2 py-2 text-sm text-foreground">
              <option value="">Choose one</option>
              {saved.data.questions.map((q) => <option key={q.id} value={q.q}>{q.q}</option>)}
            </select>
          </label>)}
      </Card>
      {err ? <ErrorBox error={err} onRetry={retry} /> : <>
        <Card title="2. What Claude is sent" right={LIVE}>{show((x) => <Sent d={x} />)}</Card>
        <Card title="3. What came back, and the check on its sources" right={d?.recorded ? <Origin>Recorded {d.recorded.date}, checked live</Origin> : undefined}>{show((x) => <Answer d={x} />)}</Card>
      </>}
    </div>
  );
}
