"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import { Button, Card, ErrorBox, LearnNote, Refreshing, Skeleton } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import {
  CUT_REASON, DATABRICKS_STEPS, KIND_RULE, fmtBytes, inside, type ChunkDetail, type FileCuts, type FileList, type Tried,
} from "@/lib/inside";
import { Bars, Facts, Mono, Origin, Sub, VectorBars, useLoad } from "./parts";

const LIVE = <Origin>Live from the server</Origin>;

function Cuts({ list, file, picked, onFile, onChunk }: {
  list: FileList; file: FileCuts; picked: string; onFile: (path: string) => void; onChunk: (id: string) => void;
}) {
  const r = file.recut;
  const kinds = [...new Set(list.files.map((f) => f.kind))];
  return (
    <>
      <label className="block text-sm text-foreground">File
        <select value={file.path} onChange={(e) => onFile(e.target.value)} className="mt-1 block w-full rounded-md border border-border bg-card px-2 py-2 text-sm text-foreground @xl:w-auto">
          {kinds.map((k) => (
            <optgroup key={k} label={k}>{list.files.filter((f) => f.kind === k).map((f) => <option key={f.path} value={f.path}>{f.path} ({f.chunks})</option>)}</optgroup>))}
        </select>
      </label>
      <div className="mt-4">
        <Facts items={[
          ["Rule for this kind of file", KIND_RULE[file.kind] ?? file.kind],
          ["Chunks", fmtNum(file.chunks.length)],
          ...(r ? [
            ["Characters in the file", fmtNum(r.raw_chars)],
            ["Left out as private notes", r.raw_chars - r.public_chars < 2 ? "None" /* one is the line break at the end of the file */ : `${fmtNum(r.raw_chars - r.public_chars)} characters`],
          ] as [string, string][] : []),
        ]} />
      </div>
      {r && <p className="mt-3 text-sm text-foreground">{r.same
        ? `The server cut this file again just now in ${r.ms} ms and got the same ${r.chunks === 1 ? "chunk" : `${fmtNum(r.chunks)} chunks`}.`
        : "This file has changed since the index was built, so the stored chunks below are older than the file."}</p>}
      <ol className="mt-4 max-h-[36rem] overflow-y-auto rounded-lg border border-border bg-muted p-3">
        {file.chunks.map((c, i) => (
          <Fragment key={c.chunk_id}>
            <li>
              <button onClick={() => onChunk(c.chunk_id)} aria-pressed={picked === c.chunk_id}
                className={`block w-full rounded-lg bg-card p-3 text-left ring-1 ${picked === c.chunk_id ? "ring-2 ring-info" : "ring-border hover:ring-input"}`}>
                <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-muted-foreground">
                  <b className="min-w-0 text-sm text-foreground [overflow-wrap:anywhere]">Chunk {i + 1}: {c.section}</b><span className="tabular-nums">{fmtNum(c.chars)} characters</span>
                </span>
                <span className={`mt-2 block overflow-hidden whitespace-pre-wrap font-mono text-xs leading-relaxed text-foreground [overflow-wrap:anywhere] ${picked === c.chunk_id ? "" : "max-h-24"}`}>{c.text}</span>
              </button>
            </li>
            <li className="flex items-center gap-3 py-2 text-xs text-muted-foreground" aria-label={CUT_REASON[c.cut_after]}>
              <span className="h-px w-6 bg-input" />{CUT_REASON[c.cut_after]}<span className="h-px flex-1 bg-border" />
            </li>
          </Fragment>))}
      </ol>
    </>
  );
}

function ClosestChunks({ items, onChunk }: { items: ChunkDetail["closest"]; onChunk: (id: string) => void }) {
  return <Bars rows={items.map((c) => ({ id: c.chunk_id, value: c.cosine, onPick: () => onChunk(c.chunk_id), label: <>{c.chunk_id}<span className="text-muted-foreground"> {c.section}</span></> }))} />;
}

const WordBars = ({ d }: { d: ChunkDetail["words"] }) => <Bars rows={d.strongest.slice(0, 8).map((w) => ({ id: w.term, label: w.term, value: w.weight }))} />;

function Positions({ d }: { d: ChunkDetail["positions"] }) {
  return (
    <LearnNote title="What one of the numbers means" className="mt-4">
      <p>No single number has a name. Each one is a mix of words that tend to appear together. The largest here:</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">{d.map((p) => <li key={p.position}>Number {p.position} is {p.value.toFixed(4)}. Words with the most weight in it: {p.words.join(", ")}.</li>)}</ul>
    </LearnNote>
  );
}

function Chunk({ d, onChunk }: { d: ChunkDetail; onChunk: (id: string) => void }) {
  return (
    <div className="space-y-6">
      <div>
        <Sub>The row as it is stored</Sub>
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-foreground p-3 font-mono text-xs leading-relaxed text-background [overflow-wrap:anywhere]">{JSON.stringify(d.stored, null, 2)}</pre>
      </div>
      <div className="grid gap-6 @mid:grid-cols-2">
        <div>
          <Sub>First, the words get weights</Sub>
          <p className="mb-3 text-sm text-foreground">{fmtNum(d.words.nonzero)} of the {fmtNum(d.words.vocabulary)} known words and word pairs appear in this chunk. A word that is rare in other chunks weighs more.</p>
          <WordBars d={d.words} />
        </div>
        <div>
          <Sub>Closest chunks in the index</Sub>
          <p className="mb-3 text-sm text-foreground">1 would mean the same direction, 0 nothing in common. Choose one to open it.</p>
          <ClosestChunks items={d.closest} onChunk={onChunk} />
        </div>
      </div>
      <div>
        <Sub>Then the weights are reduced to {d.vector.length} numbers</Sub>
        <VectorBars vector={d.vector} label={`Vector of ${d.stored.chunk_id}`} />
        <div className="mt-4">
          <Facts items={[["Row in the table", fmtNum(d.row)], ["Size", `${d.vector_bytes} bytes`], ["Starts at byte", fmtNum(d.starts_at_byte)], ["Length of the vector", d.length.toFixed(2)]]} />
        </div>
        <LearnNote title="The arithmetic" className="mt-4">
          {d.vector.length} numbers × {d.vector_bytes / d.vector.length} bytes each ({d.number_type}) = {d.vector_bytes} bytes. Rows are counted from 0, so row {fmtNum(d.row)} starts at {fmtNum(d.row)} × {d.vector_bytes} = byte {fmtNum(d.starts_at_byte)}.
          Every vector is scaled to length 1, so multiplying two vectors position by position and adding up gives their cosine directly.
        </LearnNote>
        <Positions d={d.positions} />
      </div>
    </div>
  );
}

function TryIt({ onChunk }: { onChunk: (id: string) => void }) {
  const [text, setText] = useState("Which lines should crews check before a storm?");
  const [d, setD] = useState<Tried | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try { setD(await inside.tryText(text)); setErr(null); } catch (x) { setD(null); setErr(x instanceof Error ? x.message : String(x)); }
    setBusy(false);
  };
  return (
    <>
      <form onSubmit={go} className="flex flex-wrap gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} aria-label="Your sentence" className="min-w-0 flex-1 basis-60 rounded-lg border border-border px-3 py-2 text-sm" />
        <Button type="submit" loading={busy} disabled={!text.trim()}>Turn into numbers</Button>
      </form>
      <p className="mt-2 text-xs text-muted-foreground">Your sentence is not saved.</p>
      {err && <div className="mt-4"><ErrorBox error={err} /></div>}
      {d && !d.vector && <p className="mt-4 text-sm text-foreground">None of these words are in the index, so there is no vector and nothing to compare.</p>}
      {d?.vector && (
        <div className="mt-4 space-y-6">
          <VectorBars vector={d.vector} label="Vector of your sentence" />
          <div className="grid gap-6 @mid:grid-cols-2">
            <div><Sub>Words it recognised</Sub><WordBars d={d.words} /></div>
            <div><Sub>Closest chunks</Sub><ClosestChunks items={d.closest} onChunk={onChunk} /></div>
          </div>
          <p className="text-sm text-foreground">Worked out in {d.ms} ms. This compares the numbers only. They come from word counts, so texts that use the same words are close. Ask also searches for the exact words, and then reranks the best results.</p>
          <Positions d={d.positions} />
        </div>
      )}
    </>
  );
}

function Stored() {
  const { data: d, err, retry } = useLoad(inside.storage, "storage");
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!d) return <Skeleton className="h-48" label="Reading the storage…" />;
  const when = (iso: string) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const cell = "py-2 pr-4 align-top";
  return (
    <div className="space-y-6">
      <div>
        <Sub>Files on the server</Sub>
        <div className="scroll-x"><table className="w-full min-w-[32rem] text-left text-sm text-foreground">
          <thead className="text-xs text-muted-foreground"><tr><th className="py-1 pr-4 font-medium">File</th><th className="py-1 pr-4 font-medium">Holds</th><th className="py-1 pr-4 text-right font-medium">Size</th><th className="py-1 font-medium">Written</th></tr></thead>
          <tbody>{d.disk.map((f) => <tr key={f.name} className="border-t border-border"><td className={cell}><Mono>{f.name}</Mono></td><td className={cell}>{f.holds}</td><td className={`${cell} whitespace-nowrap text-right tabular-nums`}>{fmtBytes(f.bytes)}</td><td className="whitespace-nowrap py-2 align-top">{when(f.written)}</td></tr>)}</tbody>
        </table></div>
        {d.disk.length === 1 && <p className="mt-2 text-sm text-foreground">No saved index was found, so the vectors were worked out when the server started.</p>}
      </div>
      <div>
        <Sub>Kept in memory while the server runs</Sub>
        <div className="scroll-x"><table className="w-full min-w-[26rem] text-left text-sm text-foreground">
          <thead className="text-xs text-muted-foreground"><tr><th className="py-1 pr-4 font-medium">Table</th><th className="py-1 pr-4 text-right font-medium">Rows × columns</th><th className="py-1 text-right font-medium">Size</th></tr></thead>
          <tbody>{d.memory.map((m) => <tr key={m.name} className="border-t border-border"><td className={cell}>{m.name}</td><td className={`${cell} whitespace-nowrap text-right tabular-nums`}>{m.shape.map((n) => fmtNum(n)).join(" × ")}</td><td className="whitespace-nowrap py-2 text-right align-top tabular-nums">{fmtBytes(m.bytes)}</td></tr>)}</tbody>
        </table></div>
      </div>
      <p className="max-w-3xl text-sm text-foreground">Ask does not use a vector database. A search compares the question with all {fmtNum(d.memory[0].shape[0])} rows, which is quick at this size. <Link href="/inside?layer=vectors&step=store" className="text-info underline">The Embeddings layer</Link> shows a real one with the same chunks, for comparison. Index version <Mono>{d.version ?? "unknown"}</Mono>.</p>
      <LearnNote title="What the reduction loses">
        Going from {fmtNum(d.vocabulary)} words to {d.memory[0].shape[1]} numbers keeps {Math.round(d.kept_variance * 100)}% of the variation between chunks. That is why search also counts exact words (BM25 over {fmtNum(d.keyword_lists)} word lists) and joins both rankings.
      </LearnNote>
    </div>
  );
}

function Databricks() {
  const cell = "py-2 pr-4 align-top";
  return (
    <div className="scroll-x"><table className="w-full min-w-[44rem] text-left text-sm text-foreground">
      <thead className="text-xs text-muted-foreground"><tr><th className="py-1 pr-4 font-medium">Step</th><th className="py-1 pr-4 font-medium">This site</th><th className="py-1 pr-4 font-medium">Databricks version</th><th className="py-1 font-medium">Name in its code</th></tr></thead>
      <tbody>{DATABRICKS_STEPS.map((s) => <tr key={s.step} className="border-t border-border"><th className={`${cell} font-semibold text-foreground`}>{s.step}</th><td className={cell}>{s.here}</td><td className={cell}>{s.there}</td><td className="py-2 align-top"><Mono>{s.code}</Mono></td></tr>)}</tbody>
    </table></div>
  );
}

export function Ingestion() {
  const list = useLoad(inside.files, "files");
  const [picked, setPicked] = useState<{ path: string; chunk: string | null } | null>(null);
  const path = picked?.path ?? list.data?.example.path;
  const file = useLoad(async () => (path ? inside.file(path) : null), path ?? "");
  const id = picked ? picked.chunk ?? (file.data?.path === picked.path ? file.data.chunks[0].chunk_id : null) : list.data?.example.chunk_id ?? null;
  const chunk = useLoad(async () => (id ? inside.chunk(id) : null), id ?? "");
  const openChunk = (chunkId: string) => setPicked({ path: chunkId.slice(0, chunkId.lastIndexOf("#")), chunk: chunkId });

  if (list.err) return <ErrorBox error={list.err} onRetry={list.retry} />;
  return (
    <div className="space-y-4">
      <Card title="1. A file is cut into chunks" right={LIVE}
        subtitle={list.data ? `${fmtNum(list.data.files.length)} files of this project give ${fmtNum(list.data.chunks)} chunks. Choose a chunk to follow it below.` : undefined}>
        {file.err ? <ErrorBox error={file.err} onRetry={file.retry} /> : !list.data || !file.data ? <Skeleton className="h-72" label="Reading the chunks…" /> : (
          <Refreshing active={file.loading} label="Reading the chunks…">
            <Cuts list={list.data} file={file.data} picked={id ?? ""} onFile={(p) => setPicked({ path: p, chunk: null })} onChunk={openChunk} />
          </Refreshing>
        )}
      </Card>
      <Card title="2. A chunk becomes numbers" subtitle={id ?? undefined} right={LIVE}>
        {chunk.err ? <ErrorBox error={chunk.err} onRetry={chunk.retry} /> : !chunk.data ? <Skeleton className="h-72" label="Reading the vector…" />
          : <Refreshing active={chunk.loading} label="Reading the vector…"><Chunk d={chunk.data} onChunk={openChunk} /></Refreshing>}
      </Card>
      <Card title="3. Try your own sentence" subtitle="It goes through the same steps as a chunk, and is then compared with all of them." right={LIVE}><TryIt onChunk={openChunk} /></Card>
      <Card title="4. Where it is stored" right={LIVE}><Stored /></Card>
      <Card title="5. The same steps on Databricks" subtitle="This version is in the project's code. This site is not connected to it." right={<Origin>From the code, not running here</Origin>}><Databricks /></Card>
    </div>
  );
}
