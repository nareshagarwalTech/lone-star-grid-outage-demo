"use client";

import Link from "next/link";
import { useState } from "react";
import { ErrorBox, Refreshing, Skeleton, Spinner } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import { DOWNLOAD_MB, embed } from "@/lib/embed";
import { fmtBytes } from "@/lib/inside";
import { CHOICES, WIDTHS, vectorsApi, type About, type Asked, type Place, type QueryResult, type Stage, type When } from "@/lib/insideVectors";
import { VectorMap } from "./VectorMap";
import { VECTOR_NOTES } from "./vectorNotes";
import { PairMath } from "./Search";
import { AskForm, Bars, Code, Facts, Mono, Origin, Pick, Sub, VectorBars, useLoad } from "./parts";
import { Walk, type WalkStep } from "./Walk";

const LIVE = <Origin>Live from the server</Origin>;
const th = "py-1 pr-4 font-medium", td = "py-2 pr-4 align-top", head = "text-xs text-muted-foreground", line = "border-t border-border";
const right = "text-right tabular-nums";
const pct = (x: number) => `${(x * 100).toFixed(x === 1 ? 0 : 1)}%`;
const P = ({ children }: { children: React.ReactNode }) => <p className="max-w-[70ch] text-sm leading-relaxed text-foreground">{children}</p>;
const Table = ({ children, wide }: { children: React.ReactNode; wide?: boolean }) => <div className="scroll-x"><table className={`w-full text-left text-sm text-foreground ${wide ? "min-w-[40rem]" : ""}`}>{children}</table></div>;
const Marks = ({ children }: { children: React.ReactNode }) => <div className="mb-4 flex flex-wrap gap-2">{children}</div>;

/** Loads a value for one step and shows it, or says why it can't. */
function Loaded<T>({ load, k, label, children }: { load: () => Promise<T>; k: string; label: string; children: (d: T) => React.ReactNode }) {
  const { data, loading, err, retry } = useLoad(load, k);
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!data) return <Skeleton className="h-64" label={label} />;
  return <Refreshing active={loading} label={label}>{children(data)}</Refreshing>;
}

const keyOf = (q: Asked) => `${q.text}|${q.vector ? "own" : "saved"}`;

/** The question that is followed, on every step that uses it. */
const Followed = ({ q }: { q: Asked }) => (
  <p className="mb-4 text-sm text-foreground">Question: <b className="text-foreground">{q.text}</b> <Link href="/inside?layer=vectors&step=miss" scroll={false} className="whitespace-nowrap text-info underline">Change it</Link></p>
);

// ------------------------------------------------------------------ 1. the missed question

function Hits({ title, places, by }: { title: string; places: Place[]; by: "counts" | "neural" }) {
  const other = by === "counts" ? "neural" : "counts";
  return (
    <div className="min-w-0">
      <Sub>{title}</Sub>
      {!places.length ? <p className="text-sm text-foreground">None of these words are in the index, so there is nothing to compare.</p> : (
        <ol>{places.map((p, i) => (
          <li key={p.id} className={`grid grid-cols-[1.5rem_1fr] py-2 text-sm ${i ? line : ""}`}>
            <span className="font-semibold tabular-nums text-foreground">{i + 1}</span>
            <details className="min-w-0">
              <summary className="cursor-pointer text-foreground [overflow-wrap:anywhere]">{p.id}<span className="block text-xs text-muted-foreground">Place {fmtNum(p[other])} by {other === "neural" ? "the neural model" : "word counts"}</span></summary>
              <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-foreground [overflow-wrap:anywhere]">{p.text}{p.cut && "…"}</p>
            </details>
          </li>))}</ol>)}
    </div>
  );
}

function Miss({ about, q, onAsk, busy, failed }: { about: About; q: Asked; onAsk: (text: string) => void; busy: boolean; failed: string | null }) {
  const [text, setText] = useState(q.text);
  return (
    <div className="space-y-6">
      <div>
        <AskForm value={text} onChange={setText} onAsk={onAsk} busy={busy} action="Compare" examples={[{ label: "One that word counts miss", question: about.missed }, { label: "One that both find", question: about.example }]} />
        <label className="mt-2 block text-sm text-foreground">Or a test question
          <select value={about.questions.includes(q.text) ? q.text : ""} disabled={busy} onChange={(e) => { setText(e.target.value); onAsk(e.target.value); }} className="mt-1 block w-full rounded-md border border-border bg-card px-2 py-2 text-sm text-foreground">
            {!about.questions.includes(q.text) && <option value="">Your own question</option>}
            {about.questions.map((x) => <option key={x}>{x}</option>)}
          </select>
        </label>
        {busy ? <p role="status" className="mt-2 flex items-center gap-2 text-sm text-foreground"><Spinner className="h-3.5 w-3.5" />Running the neural model in this browser. The first question downloads it (about {DOWNLOAD_MB} MB).</p>
          : <p className="mt-1 text-xs text-muted-foreground">The examples use saved vectors. For your own question the neural model runs in this browser, after one download of about {DOWNLOAD_MB} MB.</p>}
        {failed && <div className="mt-2"><ErrorBox error={failed} /></div>}
      </div>
      <Loaded load={() => vectorsApi.search(q)} k={keyOf(q)} label="Searching both ways…">{(d) => (
        <div className="space-y-6">
          <Marks>{LIVE}<Origin>{d.from_browser ? `Question vector made in this browser${q.ms ? ` in ${Math.round(q.ms)} ms` : ""}` : `Question vector saved ${about.made}`}</Origin></Marks>
          {!!d.answers.length && (
            <div>
              <Sub>Two chunks answer this question. Where each search puts them, out of {fmtNum(d.chunks)}:</Sub>
              <ul className="grid gap-4 @wide:grid-cols-2">{d.answers.map((a) => (
                <li key={a.id} className="rounded-lg p-4 ring-1 ring-border">
                  <p className="text-sm text-foreground">“{a.text.replace(/^[\s\S]*?(?=One connection|Serialize all)/, "").replace(/`/g, "").slice(0, 78).replace(/\s\S*$/, "")}…”</p>
                  <p className="mt-1 text-xs text-muted-foreground"><Mono>{a.id}</Mono></p>
                  <dl className="mt-3 grid grid-cols-3 gap-3">{([["Exact words", a.words], ["Word counts", a.counts], ["Neural model", a.neural]] as const).map(([k, n]) => (
                    <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className={`text-xl font-semibold tabular-nums ${n <= 6 ? "text-success" : "text-foreground"}`}>{fmtNum(n)}</dd></div>))}</dl>
                </li>))}</ul>
              <div className="mt-3"><P>The neural model puts one answer first, although it says “take turns” and not “at the same time”. It puts the other answer lower than word counts do. <Link href="/inside?layer=vectors&step=limits" scroll={false} className="text-info underline">Step 5 shows why</Link>.</P></div>
            </div>)}
          <div className="grid gap-6 @wide:grid-cols-2">
            <Hits title="Closest by word counts" places={d.by_counts} by="counts" />
            <Hits title="Closest by the neural model" places={d.by_neural} by="neural" />
          </div>
        </div>)}</Loaded>
    </div>
  );
}

// ------------------------------------------------------------------ 2. text to numbers

function Make({ about, q }: { about: About; q: Asked }) {
  const { word, sentences, cosine } = about.same_word;
  return (
    <Loaded load={() => vectorsApi.search(q)} k={keyOf(q)} label="Reading the vector…">{(d) => {
      const tokens = q.tokens ?? d.tokens ?? [];
      return (
        <div className="space-y-7">
          <Followed q={q} />
          <div>
            <Sub>1. Cut into {tokens.length} tokens</Sub>
            <div className="mb-2 flex flex-wrap gap-1.5">{tokens.map((t, i) => <span key={i} className={`rounded px-2 py-1 font-mono text-xs ring-1 ${t.startsWith("[") ? "bg-muted text-muted-foreground ring-border" : "bg-card text-foreground ring-border"}`}>{t}</span>)}</div>
            <P>[CLS] and [SEP] mark the start and the end. A word the model does not know is cut into known pieces, and ## marks a piece that continues a word.</P>
          </div>
          <div>
            <Sub>2. Each token gets {about.size} numbers, read in its sentence</Sub>
            <P>The same word gets different numbers in different sentences. This is how close the word “{word}” is to itself:</P>
            <div className="mt-2"><Table>
              <thead className={head}><tr><th className={th}>Compared with “{sentences[0]}”</th><th className="py-1 text-right font-medium">Closeness</th></tr></thead>
              <tbody>{sentences.slice(1).map((s, i) => <tr key={s} className={line}><td className={td}>{s}</td><td className={`py-2 align-top ${right} text-foreground`}>{cosine[0][i + 1].toFixed(2)}</td></tr>)}</tbody>
            </Table></div>
            <div className="mt-2"><P>A word count can’t do this. There, “{word}” is always the same word.</P></div>
          </div>
          <div>
            <Sub>3. The average of all tokens is the vector</Sub>
            <VectorBars vector={d.vector} label="Neural vector of the question" />
            <div className="mt-2"><P>It is then scaled to length 1, so that a long text does not count for more than a short one.</P></div>
          </div>
          <Facts items={[["Model", "all-MiniLM-L6-v2"], ["Numbers per text", fmtNum(about.size)], ["Tokens it reads", `First ${about.limit}`], ["Typical chunk", `${about.typical_tokens} tokens`]]} />
        </div>);
    }}</Loaded>
  );
}

// ------------------------------------------------------------------ 3. two vectors

function Two({ q }: { q: Asked }) {
  const [kind, setKind] = useState<"neural" | "counts">("neural");
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <>
      <Followed q={q} />
      <Loaded load={() => vectorsApi.search(q)} k={keyOf(q)} label="Searching…">{(s) => {
        const ids = [...new Set([...s.by_neural, ...s.answers, ...s.by_counts].map((p) => p.id))], id = picked && ids.includes(picked) ? picked : ids[0];
        return (
          <>
            <div className="mb-5 flex flex-wrap gap-4">
              <Pick label="Numbers from" value={kind} onChange={setKind} options={[{ id: "neural", label: "The neural model" }, { id: "counts", label: "Word counts" }]} />
              <Pick label="Chunk" value={id} onChange={setPicked} options={ids.map((x) => ({ id: x, label: x }))} />
            </div>
            <Loaded load={() => vectorsApi.compare(q, id)} k={`${keyOf(q)}|${id}`} label="Comparing…">{(c) => <PairMath d={c[kind]} />}</Loaded>
          </>);
      }}</Loaded>
    </>
  );
}

// ------------------------------------------------------------------ 4. does it help

const STAGES: { id: Stage; label: string }[] = [
  { id: "alone", label: "Vector search alone" }, { id: "with_words", label: "Joined with exact words" }, { id: "full", label: "The full search, with reranking" },
];

const total = (about: About, stage: Stage, vectors: "counts" | "neural", which = "all") => {
  const rows = about.scores.filter((s) => s.stage === stage && s.vectors === vectors && (which === "all" || s.held_back === (which === "held")));
  return { found: rows.reduce((n, r) => n + r.found, 0), facts: rows.reduce((n, r) => n + r.facts, 0), questions: rows.reduce((n, r) => n + r.questions, 0) };
};

function Proof({ about }: { about: About }) {
  const [which, setWhich] = useState<"all" | "tuned" | "held">("all");
  const { facts, questions } = total(about, "alone", "counts", which);
  return (
    <div className="space-y-5">
      <Marks><Origin>Measured {about.made}</Origin></Marks>
      <Pick label="Questions" value={which} onChange={setWhich} options={[{ id: "all", label: "All 43" }, { id: "tuned", label: "The 27 that search was tuned on" }, { id: "held", label: "The 16 held back" }]} />
      <div>
        <Sub>Facts found, out of the {facts} that full answers to {questions} questions need</Sub>
        <Table>
          <thead className={head}><tr><th className={th}>Search</th><th className={`${th} text-right`}>Word counts</th><th className={`${th} text-right`}>Neural</th><th className="py-1 text-right font-medium">Difference</th></tr></thead>
          <tbody>{STAGES.map((s) => {
            const a = total(about, s.id, "counts", which).found, b = total(about, s.id, "neural", which).found;
            return <tr key={s.id} className={line}><th className={`${td} font-medium text-foreground`}>{s.label}</th><td className={`${td} ${right}`}>{a}</td><td className={`${td} ${right}`}>{b}</td><td className={`py-2 align-top ${right} font-semibold text-foreground`}>{b > a ? `+${b - a}` : b - a}</td></tr>;
          })}</tbody>
        </Table>
      </div>
      <P>A fact is found when one of the six chunks sent to Claude holds it. The exact-word search and reranking already make up for most of what word-count vectors miss, so a better vector adds little here.</P>
      <P>Reranking was tuned with word-count vectors. The questions and their facts were written by Claude, not by a person.</P>
    </div>
  );
}

// ------------------------------------------------------------------ 5. where it goes wrong

function Limits({ about }: { about: About }) {
  const { averaged, look_alikes } = about;
  const same = look_alikes.pairs.filter((p) => p.same).sort((a, b) => a.cosine - b.cosine), not = look_alikes.pairs.filter((p) => !p.same).sort((a, b) => b.cosine - a.cosine);
  const pair = (p: (typeof same)[number]) => <tr key={p.a + p.b} className={line}><td className={td}>{p.a}<span className="block">{p.b}</span></td><td className={td}>{p.same ? "Same" : "Different"}</td><td className={`py-2 align-top ${right} font-semibold text-foreground`}>{p.cosine.toFixed(3)}</td></tr>;
  return (
    <div className="space-y-8">
      <div>
        <Sub>One vector for several topics</Sub>
        <P><Mono>{averaged.id}</Mono> holds the lock rule and three other rules. Its vector mixes all four, so it is close to none of them. Here is each rule with a vector of its own, compared with “{about.missed}”</P>
        <div className="mt-3"><Table>
          <thead className={head}><tr><th className={th}>Text</th><th className={`${th} text-right`}>Closeness</th><th className="py-1 text-right font-medium">Place</th></tr></thead>
          <tbody>
            <tr className={line}><th className={`${td} font-semibold text-foreground`}>The whole chunk</th><td className={`${td} ${right}`}>{averaged.cosine.toFixed(3)}</td><td className={`py-2 align-top ${right} font-semibold text-foreground`}>{fmtNum(averaged.place)}</td></tr>
            {averaged.pieces.map((p) => <tr key={p.text} className={line}><td className={`${td} [overflow-wrap:anywhere]`}>{p.text.replace(/[*`]/g, "").slice(0, 95)}…</td><td className={`${td} ${right}`}>{p.cosine.toFixed(3)}</td><td className={`py-2 align-top ${right} text-foreground`}>{fmtNum(p.place)}</td></tr>)}
          </tbody>
        </Table></div>
        <div className="mt-3"><P>On its own the lock rule moves from place {fmtNum(averaged.place)} to {fmtNum(averaged.pieces[0].place)}. That is better and still not in the first six, so smaller chunks help but do not solve it.</P></div>
      </div>
      <div>
        <Sub>Text the model never reads</Sub>
        <P>This model stops after {about.limit} tokens. {fmtNum(about.too_long)} of the {fmtNum(about.chunks)} chunks are longer, so the end of {pct(about.too_long / about.chunks)} of them is not in their vector.</P>
      </div>
      <div>
        <Sub>Opposite questions look alike</Sub>
        <P>In {look_alikes.pairs.length} pairs of questions, pairs that need different answers reach {not[0].cosine.toFixed(3)}, while pairs that mean the same go down to {same[0].cosine.toFixed(3)}. No cut-off separates them.</P>
        <div className="mt-3"><Table>
          <thead className={head}><tr><th className={th}>Two questions</th><th className={th}>Answer</th><th className="py-1 text-right font-medium">Closeness</th></tr></thead>
          <tbody>{[...not.slice(0, 3), ...same.slice(0, 2)].map(pair)}</tbody>
        </Table></div>
        <div className="mt-3"><P>This is why the <Link href="/inside?layer=caches" className="text-info underline">answer cache</Link> checks the details of a question and does not trust closeness alone.</P></div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 6. a table of vectors

const KIND: Record<string, string> = { python: "Python code", ts: "Text of the web app", notebook: "Notebooks", markdown: "Written guides", yaml: "Settings", sql: "SQL", text: "Scripts" };

function Store({ about, q }: { about: About; q: Asked }) {
  const [kind, setKind] = useState("");
  const [when, setWhen] = useState<When>("inside");
  return (
    <>
      <Followed q={q} />
      <Loaded load={() => vectorsApi.query(q, kind || null, when)} k={`${keyOf(q)}|${kind}|${when}`} label="Running the query…">{(d: QueryResult) => (
        <div className="space-y-7">
          <Marks>{LIVE}<Origin>SQLite, a table of its own</Origin></Marks>
          <div>
            <Sub>One row</Sub>
            <Table>
              <tbody>
                <tr className={line}><th className={`${td} font-mono text-xs`}>chunk_id</th><td className="py-2 [overflow-wrap:anywhere]">{d.row.chunk_id}</td></tr>
                <tr className={line}><th className={`${td} font-mono text-xs`}>kind</th><td className="py-2">{d.row.kind}</td></tr>
                <tr className={line}><th className={`${td} font-mono text-xs`}>embedding</th><td className="py-2 font-mono text-xs leading-relaxed [overflow-wrap:anywhere]">[{d.row.embedding.slice(0, 8).join(", ")}, … {d.row.embedding.length - 8} more]</td></tr>
              </tbody>
            </Table>
            <div className="mt-3"><P>{fmtNum(about.chunks)} rows × {about.size} numbers × 4 bytes = {fmtBytes(about.bytes)}. The file on disk is {fmtBytes(d.file_bytes)}.</P></div>
          </div>
          <div>
            <Sub>A search is a query</Sub>
            <div className="mb-3 flex flex-wrap gap-4">
              <Pick label="Search in" value={kind} onChange={setKind} options={[{ id: "", label: "All chunks" }, ...d.kinds.map((k) => ({ id: k.kind, label: `${KIND[k.kind] ?? k.kind} (${fmtNum(k.chunks)})` }))]} />
              {kind && <Pick label="Apply the filter" value={when} onChange={setWhen} options={[{ id: "inside", label: "During the search" }, { id: "after", label: "After the search" }]} />}
            </div>
            <Code>{d.sql}</Code>
            <div className="mt-2"><P><Mono>closeness</Mono> is the multiply-and-add of step 3. This server adds it to SQLite. In Postgres the pgvector extension does.</P></div>
            <div className="mt-3">{d.rows.length ? <Bars rows={d.rows.map((r) => ({ id: r.chunk_id, label: r.chunk_id, value: r.closeness }))} /> : <p className="text-sm font-semibold text-destructive">No rows. The six closest chunks are all of another kind.</p>}</div>
            <p className="mt-3 text-sm text-foreground">{d.rows.length} of 6 results in {d.ms} ms.{kind && when === "after" ? " The filter ran on six chunks that were already chosen, so results are lost." : kind ? " The filter ran first, so all six places are filled." : ""}</p>
          </div>
          <details>
            <summary className="cursor-pointer text-sm text-info underline">How the database runs it</summary>
            <div className="mt-2"><P>“SCAN” means that every row is read, and the second line is the sorting. There is no vector index on this table, so the search is exact.</P></div>
            <div className="mt-2"><Code>{d.plan.join("\n")}</Code></div>
          </details>
        </div>)}</Loaded>
    </>
  );
}

// ------------------------------------------------------------------ 7. approximate search

function Index({ about, q, onAsk }: { about: About; q: Asked; onAsk: (text: string) => void }) {
  const [exact, setExact] = useState(false);
  const [width, setWidth] = useState(10);
  const hard = about.questions.find((x) => x.startsWith("What are the non-negotiable")) ?? about.example;
  return (
    <>
      <Followed q={q} />
      <div className="mb-5 flex flex-wrap items-end gap-4">
        <Pick label="Search" value={exact ? "exact" : "graph"} onChange={(v) => setExact(v === "exact")} options={[{ id: "graph", label: "Approximate, through the graph" }, { id: "exact", label: "Exact, every chunk" }]} />
        {!exact && <Pick label="Candidates kept while searching" value={String(width)} onChange={(v) => setWidth(Number(v))} options={WIDTHS.map((w) => ({ id: String(w), label: String(w) }))} />}
        {q.text !== hard && !exact && <button onClick={() => { onAsk(hard); setWidth(6); }} className="py-2 text-sm text-info underline">Show a question where it misses some</button>}
      </div>
      <Loaded load={async () => { const [w, m] = await Promise.all([vectorsApi.walk(q, width), vectorsApi.map()]); return { w, m }; }} k={`${keyOf(q)}|${width}`} label="Searching the graph…">{({ w, m }) => {
        const got = w.exact.filter((e) => e.found).length;
        return (
          <div className="space-y-6">
            <Marks>{LIVE}</Marks>
            <Facts items={[["Vectors compared", `${fmtNum(exact ? w.total : w.compared.length)} of ${fmtNum(w.total)}`], ["Share of the work", pct(exact ? 1 : w.compared.length / w.total)], ["True closest six found", `${exact ? 6 : got} of 6`], ["Chunks opened", exact ? "None" : fmtNum(w.moves.length)]]} />
            <VectorMap map={m} walk={w} exact={exact} />
            <div>
              <Sub>The true closest six</Sub>
              <ol>{w.exact.map((e, i) => <li key={e.id} className={`flex items-baseline justify-between gap-3 py-1.5 text-sm ${i ? line : ""}`}><span className="min-w-0 text-foreground [overflow-wrap:anywhere]">{i + 1}. {e.id}</span><span className={`shrink-0 font-semibold ${exact || e.found ? "text-success" : "text-destructive"}`}>{exact || e.found ? "✓ Found" : "✗ Missed"}</span></li>)}</ol>
            </div>
            {!exact && (
              <details>
                <summary className="cursor-pointer text-sm text-info underline">Every chunk opened, in order</summary>
                <div className="mt-2"><P>The graph has {m.levels.length} levels, with {[...m.levels].reverse().map((n) => fmtNum(n)).join(", ")} chunks from top to bottom. The search starts at the top, moves to a closer neighbour until there is none, and goes down a level.</P></div>
                <div className="mt-2 max-h-80 overflow-y-auto"><Table>
                  <thead className={head}><tr><th className={th}>Level</th><th className={th}>Chunk</th><th className="py-1 text-right font-medium">Closeness</th></tr></thead>
                  <tbody>{w.moves.map((x, i) => <tr key={i} className={line}><td className="py-1.5 pr-4 tabular-nums">{x.level || "Ground"}</td><td className="py-1.5 pr-4 [overflow-wrap:anywhere]">{x.id}</td><td className={`py-1.5 ${right}`}>{x.cosine.toFixed(3)}</td></tr>)}</tbody>
                </Table></div>
              </details>)}
          </div>);
      }}</Loaded>
    </>
  );
}

// ------------------------------------------------------------------ 8. scale

const WAY = { float32: "4 bytes per number", int8: "1 byte per number", bit: "1 bit per number", bit_rescored: "1 bit, then the best 60 checked with full numbers" };
const SIZES = [1_751, 100_000, 1_000_000, 10_000_000, 100_000_000];

function Scale({ about }: { about: About }) {
  const { scale, compressed } = about;
  const [width, setWidth] = useState(50);
  const [count, setCount] = useState(10_000_000);
  const [size, setSize] = useState(1024);
  const ms = (x: number) => (x < 1 ? x.toFixed(2) : x.toFixed(1));
  const million = scale.rows[scale.rows.length - 1];
  const bytes = (perNumber: number) => { const b = count * size * perNumber; return b >= 1e9 ? `${(b / 1e9).toFixed(b < 1e10 ? 1 : 0)} GB` : fmtBytes(b); };
  return (
    <div className="space-y-8">
      <div>
        <Marks><Origin>Measured {scale.measured}, not on this server</Origin></Marks>
        <Pick label="Candidates kept while searching" value={String(width)} onChange={(v) => setWidth(Number(v))} options={million.widths.map((w) => ({ id: String(w.width), label: String(w.width) }))} />
        <div className="mt-3"><Table wide>
          <thead className={head}><tr><th className={`${th} text-right`}>Vectors</th><th className={`${th} text-right`}>Exact</th><th className={`${th} text-right`}>Approximate</th><th className={`${th} text-right`}>Times faster</th><th className={`${th} text-right`}>True closest found</th><th className="py-1 text-right font-medium">Time to build</th></tr></thead>
          <tbody>{scale.rows.map((r) => {
            const w = r.widths.find((x) => x.width === width) ?? r.widths[0];
            return <tr key={r.n} className={`${line} tabular-nums`}><th className={`${td} text-right font-semibold text-foreground`}>{fmtNum(r.n)}</th><td className={`${td} text-right`}>{ms(r.exact_ms)} ms</td><td className={`${td} text-right`}>{ms(w.ms)} ms</td><td className={`${td} text-right font-semibold text-foreground`}>{r.exact_ms / w.ms < 10 ? (r.exact_ms / w.ms).toFixed(1) : fmtNum(Math.round(r.exact_ms / w.ms))}</td><td className={`${td} text-right`}>{pct(w.found)}</td><td className="py-2 text-right">{r.build_s < 1 ? "Under 1 s" : `${Math.round(r.build_s)} s`}</td></tr>;
          })}</tbody>
        </Table></div>
        <div className="mt-3"><P>Exact search takes about ten times longer for ten times the vectors. The graph barely slows down. The vectors are {scale.source}, made with the same model. Each time is the middle one of {scale.asked} questions on one processor core, for the closest {scale.closest}.</P></div>
        <div className="mt-3"><P>These times are for comparing the numbers only. A whole search in Ask takes longer, several milliseconds even with {fmtNum(about.chunks)} chunks, because it also counts words, merges the lists and reranks. At 100,000 chunks an exact comparison is still fine for one person. With many people searching at once the times add up, so that is about where an index starts to pay.</P></div>
      </div>
      <div>
        <Sub>Smaller numbers</Sub>
        <Table>
          <thead className={head}><tr><th className={th}>Kept in memory</th><th className={`${th} text-right`}>Per vector</th><th className="py-1 text-right font-medium">True closest six kept</th></tr></thead>
          <tbody>{compressed.map((c) => <tr key={c.way} className={line}><td className={td}>{WAY[c.way]}</td><td className={`${td} ${right} whitespace-nowrap`}>{fmtNum(c.bytes_per_vector)} bytes</td><td className={`py-2 align-top ${right} font-semibold text-foreground`}>{pct(c.kept)}</td></tr>)}</tbody>
        </Table>
        <div className="mt-3"><P>Measured on this app’s {fmtNum(about.chunks)} chunks and {about.questions.length} questions. The last way needs the full numbers too, but only on disk.</P></div>
      </div>
      <div>
        <Marks><Origin>Worked out, not measured</Origin></Marks>
        <Sub>Memory for a larger collection</Sub>
        <div className="flex flex-wrap gap-4">
          <Pick label="Vectors" value={String(count)} onChange={(v) => setCount(Number(v))} options={SIZES.map((n) => ({ id: String(n), label: fmtNum(n) }))} />
          <Pick label="Numbers per vector" value={String(size)} onChange={(v) => setSize(Number(v))} options={[{ id: "384", label: "384 (this model)" }, { id: "1024", label: "1,024 (the Databricks version)" }]} />
        </div>
        <p className="mt-3 text-sm tabular-nums text-foreground">{fmtNum(count)} × {fmtNum(size)} × 4 bytes = <b className="text-foreground">{bytes(4)}</b>. With 1 byte per number: <b className="text-foreground">{bytes(1)}</b>. The links of the graph come on top.</p>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 9. the choice

function Here({ about }: { about: About }) {
  const full = [total(about, "full", "counts"), total(about, "full", "neural")];
  return (
    <div className="space-y-7">
      <div>
        <Marks><Origin>From the code. This site is not connected to Databricks</Origin></Marks>
        <Table wide>
          <thead className={head}><tr><th className={th}>Choice</th><th className={th}>This site</th><th className={th}>Databricks version</th><th className="py-1 font-medium">Name in its code</th></tr></thead>
          <tbody>{CHOICES.map((c) => <tr key={c.what} className={line}><th className={`${td} font-semibold text-foreground`}>{c.what}</th><td className={td}>{c.here}</td><td className={td}>{c.there}</td><td className="py-2 align-top"><Mono>{c.code}</Mono></td></tr>)}</tbody>
        </Table>
      </div>
      <div>
        <Sub>What would change this site’s choice</Sub>
        <ul className="max-w-[70ch] list-disc space-y-2 pl-5 text-sm leading-relaxed text-foreground">
          <li><b className="text-foreground">A neural model</b>, when it finds clearly more. In the full search it finds {full[1].found} of {full[1].facts} facts, against {full[0].found} now, and the server has almost no memory left for the model.</li>
          <li><b className="text-foreground">An approximate index</b>, when comparing everything takes too long. At {fmtNum(about.chunks)} chunks it takes about {about.scale.rows[0].exact_ms.toFixed(1)} ms.</li>
          <li><b className="text-foreground">A vector database</b>, when files change during the day, when several servers search the same chunks, or when each user may see only some of them.</li>
        </ul>
      </div>
      <P>Changing the model means making every vector again, because numbers from two models can’t be compared.</P>
    </div>
  );
}

// ------------------------------------------------------------------ the path

export function Vectors() {
  const loaded = useLoad(vectorsApi.about, "about");
  const [picked, setPicked] = useState<Asked | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  if (loaded.err) return <ErrorBox error={loaded.err} onRetry={loaded.retry} />;
  const about = loaded.data;
  if (!about) return <Skeleton className="h-96" label="Reading the vectors…" />;
  const q = picked ?? { text: about.missed };
  const ask = async (typed: string) => {
    const text = typed.trim();
    setFailed(null);
    if (about.questions.includes(text)) return setPicked({ text });
    setBusy(true);
    try { setPicked({ text, ...(await embed(text)) }); }
    catch (e) { setFailed(`The neural model did not run in this browser. ${e instanceof Error ? e.message : String(e)} The examples and test questions still work.`); }
    finally { setBusy(false); }
  };
  const alone = [total(about, "alone", "counts"), total(about, "alone", "neural")], full = [total(about, "full", "counts"), total(about, "full", "neural")];
  const million = about.scale.rows[about.scale.rows.length - 1], fast = million.widths.find((w) => w.width === 50) ?? million.widths[0];
  const steps: Omit<WalkStep, "say" | "asked">[] = [
    { id: "miss", label: "The missed question", title: "Why does search miss an answer that is in the files?", lead: "The search in this app compares words. An answer in other words can be missed. A neural model compares meaning, so it can find that answer.", body: <Miss about={about} q={q} onAsk={ask} busy={busy} failed={failed} /> },
    { id: "make", label: "Text to numbers", title: "How does a neural model turn text into numbers?", lead: `It cuts the text into tokens, gives each token ${about.size} numbers that depend on the words around it, and averages them. The result is called an embedding.`, body: <Make about={about} q={q} /> },
    { id: "compare", label: "Two vectors", title: "How are two texts compared?", lead: "Number by number. The products are added up, and a higher total means closer in meaning.", body: <Two q={q} /> },
    { id: "proof", label: "Does it help?", title: "Does the neural model find more?", lead: `By itself, yes: ${alone[1].found} of ${alone[1].facts} facts against ${alone[0].found}. Inside the full search it makes almost no difference: ${full[1].found} against ${full[0].found}.`, body: <Proof about={about} /> },
    { id: "limits", label: "Where it goes wrong", title: "When does an embedding fail?", lead: "When one chunk holds several topics, when a chunk is too long, and when two texts differ in one small word that matters.", body: <Limits about={about} /> },
    { id: "store", label: "The database", title: "What does a vector database keep?", lead: "One row per chunk: a name, the vector, and fields to filter on. A search sorts the rows by closeness and returns the first few.", body: <Store about={about} q={q} /> },
    { id: "index", label: "A faster search", title: "How can a search skip most of the vectors?", lead: "Each chunk is linked to its nearest neighbours. The search follows the links towards the question, so it compares only a small part. It can miss some of the closest chunks.", body: <Index about={about} q={q} onAsk={ask} /> },
    { id: "scale", label: "Hundreds to millions", title: "When is a faster search worth it?", lead: `Not at this app’s size. With a million vectors, exact search takes ${Math.round(million.exact_ms)} ms and approximate search ${fast.ms.toFixed(2)} ms, and it still finds ${pct(fast.found)} of the true closest.`, body: <Scale about={about} /> },
    { id: "here", label: "The choice here", title: "What does this app use, and what would change that?", lead: "Word-count vectors in memory, compared in full. The Databricks version of the project uses a neural model and a managed vector index.", body: <Here about={about} /> },
  ];
  return <Walk layer="vectors" steps={steps.map((s) => ({ ...s, ...VECTOR_NOTES[s.id] }))} />;
}
