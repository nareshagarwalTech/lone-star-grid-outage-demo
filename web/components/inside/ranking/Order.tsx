"use client";

// Steps 1 to 7: the order of the passages that search found, and what a better reranker is worth.

import { useState } from "react";
import { Button, ErrorBox, Spinner } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import { DOWNLOAD_MB, scoreAll, type Scored } from "@/lib/crossEncoder";
import { WAY_NAME, duel, inOrder, rankingApi, sums, total, type About, type Labelled, type OrderRow, type Passage, type Pool, type Usage, type Way } from "@/lib/insideRanking";
import { AskForm, Code, Facts, Mono, Origin, Pick } from "../parts";
import { B, Head, Holds, Live, Loaded, Name, Needed, Note, OneQuestion, P, Saved, Stack, Strips, Table, To, pct, pickButton, type Chosen } from "./shared";

export const dollars = (usd: number) => (usd === 0 ? "$0" : usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(3)}`);
const seconds = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

// ------------------------------------------------------------------ 1. why the best is not first

export const Why = (c: Chosen) => (
  <OneQuestion {...c}>{(d) => {
    const top = d.passages.slice(0, d.sent), useful = d.passages.find((p) => p.facts?.length && p.merged > d.sent) ?? d.passages.find((p) => p.facts?.length);
    return (
      <Stack>
        <div><Head>A full answer needs</Head><Needed facts={d.facts.map((f) => f.fact)} /></div>
        <div><Head right={<Live />}>The 30 best passages, best on the left</Head><Strips d={d} ways={["merged", "second"]} /></div>
        <div>
          <Head>The first {d.sent} before reranking</Head>
          <Table numbers={2} head={["Place", "Passage", "Facts it holds", "By exact words", "By word-count vectors"]} rows={[...top, ...(useful && useful.merged > d.sent ? [useful] : [])].map((p) => ({
            id: p.id, strong: p === useful, cells: [<B key="n">{p.merged}</B>, <Name key="p" p={p} />, <Holds key="h" facts={p.facts} />, fmtNum(p.words), fmtNum(p.meaning)] }))} />
        </div>
        {useful && <Note><b className="text-foreground">Where the merged place comes from.</b> The two searches use different scales, so only places are added: 1 / ({d.rrf_k} + place) from each list. For <Mono>{useful.id}</Mono> that is 1/{d.rrf_k + useful.words} + 1/{d.rrf_k + useful.meaning} = {(1 / (d.rrf_k + useful.words) + 1 / (d.rrf_k + useful.meaning)).toFixed(4)}. A passage that is fairly good in both lists can pass one that is excellent in one. Nothing has yet read the question and the passage together.</Note>}
      </Stack>);
  }}</OneQuestion>
);

// ------------------------------------------------------------------ 2. the five signals

const SIGNAL: Record<string, string> = { fused: "Merged score", coverage: "Share of the question’s words it has, rare words count more", heading: "The same, in its file name and heading", guide: "It is written text, not code", short: "It is very short" };

export const Signals = (c: Chosen) => (
  <OneQuestion {...c}>{(d) => {
    const before = d.passages[0], after = inOrder(d.passages, "second")!, now = after[0] === before ? after[1] : after[0];
    const cell = (p: Passage, k: string) => `${p.signals[k].toFixed(2)} × ${d.weights[k]} = ${(p.signals[k] * d.weights[k]).toFixed(2)}`;
    return (
      <Stack>
        <Strips d={d} ways={["merged", "second"]} />
        <div>
          <Head right={<Live />}>Two passages, scored side by side</Head>
          <Table head={["Signal", `First before: ${before.id}`, `${now.second === 1 ? "First" : "Second"} after: ${now.id}`]} rows={[
            ...Object.keys(d.weights).map((k) => ({ id: k, cells: [SIGNAL[k] ?? k, cell(before, k), cell(now, k)] })),
            { id: "sum", strong: true, cells: [<B key="t">Total</B>, <B key="a">{before.points.toFixed(2)}, place {before.second}</B>, <B key="b">{now.points.toFixed(2)}, place {now.second}</B>] },
            { id: "facts", cells: ["Facts it holds", <Holds key="a" facts={before.facts} />, <Holds key="b" facts={now.facts} />] }]} />
        </div>
        <P>It took {d.second_ms.toFixed(1)} ms for 30 passages and calls no model. It counts words, so it can’t know that two different words mean the same. The <To href="search">Search</To> layer shows every passage and signal.</P>
      </Stack>);
  }}</OneQuestion>
);

// ------------------------------------------------------------------ 3. scoring an order

export function Score(c: Chosen) {
  const [way, setWay] = useState<Way>("second");
  return (
    <OneQuestion {...c}>{(d) => {
      const list = inOrder(d.passages, way) ?? d.passages, s = sums(list.slice(0, d.sent).map((p) => p.facts!.length), d.ideal);
      return (
        <Stack>
          <Pick label="Order" value={way} onChange={setWay} options={(Object.keys(WAY_NAME) as Way[]).filter((w) => inOrder(d.passages, w)).map((w) => ({ id: w, label: WAY_NAME[w] }))} />
          <Table numbers={3} head={["Place", "Passage", "Facts it holds", "Divided by", "Worth"]} rows={s.rows.map((r, i) => ({ id: list[i].id, cells: [<B key="n">{i + 1}</B>, <Name key="p" p={list[i]} />, r.gain, r.divisor.toFixed(2), r.value.toFixed(2)] }))} />
          <Table numbers={1} head={["Score", "What it asks", "The sum", "Result"]} rows={[
            { id: "mrr", cells: [<B key="m">Reciprocal rank</B>, "How far down is the first useful passage?", s.first ? `1 ÷ ${s.first}` : "None of the six is useful", <B key="v">{s.mrr.toFixed(2)}</B>] },
            { id: "ndcg", cells: [<B key="m">nDCG</B>, "How close is the whole order to the best possible one?", `${s.dcg.toFixed(2)} ÷ ${s.ideal.toFixed(2)}`, <B key="v">{s.ndcg.toFixed(2)}</B>] }]} />
          <P>MRR is the average reciprocal rank over all questions. The divisor grows with the place (it is log₂ of the place plus one), so a passage is worth less further down. The best possible order here would hold {d.ideal.join(", ")} facts, and that adds up to {s.ideal.toFixed(2)}.</P>
          <Note><b className="text-foreground">A low nDCG does not always mean a bad answer.</b> It asks for every passage that repeats a fact. An answer needs each fact only once, which is why facts found is shown next to it.</Note>
        </Stack>);
    }}</OneQuestion>
  );
}

// ------------------------------------------------------------------ 4. a cross-encoder

function RunHere({ d }: { d: Pool }) {
  const [state, setState] = useState<{ done: number | null; result: Scored | null; err: string | null }>({ done: null, result: null, err: null });
  const run = async () => {
    setState({ done: 0, result: null, err: null });
    try { const result = await scoreAll(d.question, d.passages.map((p) => p.read), (done) => setState((s) => ({ ...s, done }))); setState({ done: null, result, err: null }); }
    catch (e) { setState({ done: null, result: null, err: `The model did not run in this browser. ${e instanceof Error ? e.message : String(e)}` }); }
  };
  const { result } = state, busy = state.done !== null;
  const rows = result ? d.passages.map((p, i) => ({ p, score: result.scores[i] })).sort((a, b) => b.score - a.score) : [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={run} loading={busy}>{result ? "Run it again" : "Run the model in this browser"}</Button>
        <span role="status" className="text-sm text-foreground">{busy ? <span className="flex items-center gap-2"><Spinner className="h-3.5 w-3.5" />{state.done ? `Read ${state.done} of ${d.passages.length} passages` : "Getting the model ready"}</span> : result ? `${d.passages.length} passages and ${fmtNum(result.tokens)} tokens in ${seconds(result.ms)}, on this device.` : `The first run downloads about ${DOWNLOAD_MB} MB.`}</span>
      </div>
      {state.err && <ErrorBox error={state.err} />}
      {result && <Table numbers={3} head={["Place", "Passage", ...(d.id ? ["Facts it holds"] : []), "Score", "Place now", "Before reranking"]} rows={rows.slice(0, 10).map(({ p, score }, i) => ({ id: p.id, strong: i < d.sent, cells: [<B key="n">{i + 1}</B>, <Name key="p" p={p} />, ...(d.id ? [<Holds key="h" facts={p.facts} />] : []), score.toFixed(2), p.second, p.merged] }))} />}
    </div>
  );
}

export function Cross(c: Chosen) {
  const [text, setText] = useState("What stops two requests from writing to the database at the same time?");
  const [asked, setAsked] = useState<string | null>(null);
  return (
    <Stack>
      <div className="grid gap-4 @wide:grid-cols-2">
        <div className="rounded-lg p-4 ring-1 ring-border"><h3 className="text-sm font-semibold text-foreground">Searching: read apart</h3><p className="mt-1 text-sm leading-relaxed text-foreground">Each passage becomes numbers before anyone asks. The question becomes numbers too, and the two lists are compared. Fast, because the passages are ready. The model never sees both texts.</p></div>
        <div className="rounded-lg p-4 ring-1 ring-border"><h3 className="text-sm font-semibold text-foreground">Cross-encoder: read together</h3><p className="mt-1 text-sm leading-relaxed text-foreground"><Mono>[CLS] question [SEP] passage [SEP]</Mono> goes in as one text, and one number comes out. Every word of the question can look at every word of the passage. Nothing can be prepared, so each passage costs a full run of the model.</p></div>
      </div>
      <OneQuestion {...c}>{(d) => (
        <Stack>
          <div><Head right={<Saved date={c.a.made} />}>The same 30 passages in three orders</Head><Strips d={d} ways={["merged", "second", "cross"]} /></div>
          <div>
            <Head>Its first {d.sent}</Head>
            <Table numbers={2} head={["Place", "Passage", "Facts it holds", "Score", "Place now"]} rows={(inOrder(d.passages, "cross") ?? []).slice(0, d.sent).map((p) => ({ id: p.id, cells: [<B key="n">{p.cross}</B>, <Name key="p" p={p} />, <Holds key="h" facts={p.facts} />, p.cross_score!.toFixed(2), p.second] }))} />
            <p className="mt-2 text-sm text-foreground">The score has no fixed range. Only the order counts.</p>
          </div>
          <div><Head right={<Origin>Live in this browser</Origin>}>Run it yourself</Head><RunHere key={d.id} d={d} /></div>
        </Stack>)}</OneQuestion>
      <div>
        <Head right={<Origin>Live in this browser</Origin>}>Or with your own question</Head>
        <AskForm value={text} onChange={setText} onAsk={(q) => setAsked(q.trim())} busy={false} action="Find 30 passages" examples={[{ label: "One that search misses", question: "What stops two requests from writing to the database at the same time?" }]} />
        {asked && <div className="mt-4"><Loaded key={asked} load={() => rankingApi.pool(asked)} id={asked}>{(d) => <RunHere key={asked} d={d} />}</Loaded></div>}
      </div>
      <P>The model is ms-marco-MiniLM-L6-v2, trained on questions people typed into a search engine and web pages that answer them. It has never seen this app’s documents.</P>
    </Stack>
  );
}

// ------------------------------------------------------------------ 5. Claude as reranker

function AskNow({ a, d }: { a: About; d: Labelled }) {
  const [state, setState] = useState<{ busy: boolean; got: (Usage & { order: string[] }) | null; err: string | null }>({ busy: false, got: null, err: null });
  const run = async () => {
    setState({ busy: true, got: null, err: null });
    try { setState({ busy: false, got: await rankingApi.claude(d.id), err: null }); }
    catch (e) { setState({ busy: false, got: null, err: e instanceof Error ? e.message : String(e) }); }
  };
  const { got } = state, by = new Map(d.passages.map((p) => [p.id, p]));
  return (
    <div>
      <Head right={<Origin>{`Live, ${a.fast_model}`}</Origin>}>Ask Claude now</Head>
      <div className="flex flex-wrap items-center gap-3"><Button onClick={run} loading={state.busy} disabled={!a.claude_ready}>Put these 30 in order</Button>
        <span role="status" className="text-sm text-foreground">{!a.claude_ready ? "This server has no Claude key." : got ? `${seconds(got.ms)}, ${fmtNum(got.input_tokens)} tokens read, ${dollars(got.usd)}.` : "One paid call, about a tenth of a cent."}</span></div>
      {state.err && <div className="mt-3"><ErrorBox error={state.err} /></div>}
      {got && <div className="mt-3"><Table numbers={1} head={["Place", "Passage", "Facts it holds", "In the saved run"]} rows={got.order.flatMap((id, i) => { const p = by.get(id); return p ? [{ id, cells: [<B key="n">{i + 1}</B>, <Name key="p" p={p} />, <Holds key="h" facts={p.facts} />, p.rank_fast ?? "–"] }] : []; })} /><p className="mt-2 text-sm text-foreground">The order can differ a little from the saved one. Claude does not always choose the same way twice.</p></div>}
    </div>
  );
}

export function ByClaude(c: Chosen) {
  const small = c.a.claude.rank_fast;
  if (!small) return <Note>Claude has not been measured on this version of the documents yet.</Note>;
  return (
    <OneQuestion {...c}>{(d) => {
      const used = d.claude.rank_fast;
      return (
        <Stack>
          <div><Head right={<Saved date={small.made} />}>The same 30 passages</Head><Strips d={d} ways={["second", "cross", "rank_fast", "rank_main"]} /></div>
          {used && <Facts items={[["Tokens Claude read", fmtNum(used.input_tokens)], ["Tokens it wrote", fmtNum(used.output_tokens)], ["Time", seconds(used.ms)], ["Cost", dollars(used.usd)]]} />}
          <div>
            <Head>The first {d.sent} of the small model</Head>
            <Table numbers={1} head={["Place", "Passage", "Facts it holds", "Place now"]} rows={(inOrder(d.passages, "rank_fast") ?? []).slice(0, d.sent).map((p) => ({ id: p.id, cells: [<B key="n">{p.rank_fast}</B>, <Name key="p" p={p} />, <Holds key="h" facts={p.facts} />, p.second] }))} />
          </div>
          <details><summary className="cursor-pointer text-sm text-info underline">What Claude is told</summary><div className="mt-2 space-y-2"><Code>{c.a.prompts.rank_fast}</Code><P>Then come the question and the 30 passages, numbered in the order they have in the index. The numbers therefore say nothing about how search ranked them. The answer must be a list of numbers. Unknown and repeated numbers are dropped.</P></div></details>
          <AskNow key={d.id} a={c.a} d={d} />
        </Stack>);
    }}</OneQuestion>
  );
}

// ------------------------------------------------------------------ 6. all of them measured

const ORDER: Way[] = ["merged", "second", "cross", "rank_fast", "rank_main", "perfect"];

export function Proof({ a, onOpen }: { a: About; onOpen: (id: string) => void }) {
  const [which, setWhich] = useState<"all" | "tuned" | "held">("all");
  const [against, setAgainst] = useState<Way>("rank_fast");
  const rows = a.orders.filter((r) => which === "all" || r.held === (which === "held")), held = a.orders.filter((r) => r.held).length;
  const tested = ORDER.filter((w) => rows[0].ways[w]), rival = tested.includes(against) ? against : "cross", d = duel(rows, "second", rival);
  const range = a.gains[rival], signed = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(2)}`;
  const price: Partial<Record<Way, [string, string]>> = {
    merged: ["None", "$0"], cross: [seconds(a.cross_ms), "$0, needs a server"],
    ...(a.claude.rank_fast && { rank_fast: [seconds(a.claude.rank_fast.ms), dollars(a.claude.rank_fast.usd / a.claude.rank_fast.n)] }),
    ...(a.claude.rank_main && { rank_main: [seconds(a.claude.rank_main.ms), dollars(a.claude.rank_main.usd / a.claude.rank_main.n)] }),
  };
  const list = (r: OrderRow[]) => <ul className="mt-1 space-y-1 text-sm">{r.map((x) => <li key={x.id}><button type="button" data-inline onClick={() => onOpen(x.id)} className="text-left text-info underline pointer-coarse:py-1.5">{x.q}</button> <span className="whitespace-nowrap tabular-nums text-foreground">{x.ways.second.first ?? "none"} → {x.ways[rival].first ?? "none"}</span></li>)}</ul>;
  return (
    <Stack>
      <Pick label="Questions" value={which} onChange={setWhich} options={[{ id: "all", label: `All ${a.orders.length}` }, { id: "tuned", label: `The ${a.orders.length - held} the five signals were tuned on` }, { id: "held", label: `The ${held} held back` }]} />
      <div>
        <Head right={<Saved date={a.made} />}>The same candidates, six orders</Head>
        <Loaded load={() => rankingApi.question("D08")} id="time">{(one) => (
          <Table numbers={5} head={["Order", "Facts sent", "MRR", "nDCG", "Added time", "Cost per question"]} rows={tested.map((w) => {
            const t = total(rows, w), [time, cost] = price[w] ?? (w === "second" ? [`${one.second_ms.toFixed(1)} ms`, "$0"] : ["–", "–"]);
            return { id: w, strong: w === "second", cells: [<B key="n">{WAY_NAME[w]}</B>, `${t.found} of ${t.facts}`, <B key="m">{t.mrr.toFixed(2)}</B>, <B key="g">{t.ndcg.toFixed(2)}</B>, time, cost] };
          })} />)}</Loaded>
        <p className="mt-2 max-w-[70ch] text-sm text-foreground">Targets: MRR 0.70 and nDCG 0.70. The cross-encoder was timed on one core of a cloud machine, Claude from this app’s server, and the five signals just now. The perfect order puts the passages with most facts first, which needs the answer key.</p>
      </div>
      <div>
        <div className="mb-3"><Pick label="Question by question, the five signals against" value={rival} onChange={setAgainst} options={tested.filter((w) => w !== "second" && w !== "perfect").map((w) => ({ id: w, label: WAY_NAME[w] }))} /></div>
        <Facts items={[["First useful passage higher", String(d.better.length)], ["Same place", String(d.same)], ["Lower", String(d.worse.length)]]} />
        {range && <p className="mt-3 max-w-[70ch] text-sm text-foreground">Over all {a.orders.length} questions, MRR changes by <B>{signed(range.mrr[0])}</B>. With another draw of questions like these it would mostly land between {signed(range.mrr[1])} and {signed(range.mrr[2])}. {range.mrr[1] > 0 ? "That stays above zero, so the gain is probably real." : "That includes zero, so no gain is shown."}</p>}
        <div className="mt-4 grid gap-4 @wide:grid-cols-2"><div><Head>Higher with it</Head>{list(d.better as OrderRow[])}</div><div><Head>Lower with it</Head>{d.worse.length ? list(d.worse as OrderRow[]) : <p className="text-sm text-foreground">None.</p>}</div></div>
      </div>
      <Note><b className="text-foreground">A reason for doubt.</b> Claude wrote the test questions and decided which passages count as useful. A Claude model may share that taste, so its lead could be smaller with labels from people. Each Claude order is one run.</Note>
    </Stack>
  );
}

// ------------------------------------------------------------------ 7. what an order can't fix

export function Limit({ a, onOpen }: { a: About; onOpen: (id: string) => void }) {
  const lost = a.orders.filter((r) => r.in_pool < r.facts), t = total(a.orders, "second"), pool = a.orders.reduce((n, r) => n + r.in_pool, 0);
  const best = total(a.orders, "perfect").found;
  return (
    <Stack>
      <Table numbers={2} head={["Where a needed fact is lost", "Facts", "Share"]} rows={[
        { id: "a", cells: ["Sent to Claude", <B key="n">{t.found}</B>, pct(t.found / t.facts)] },
        { id: "b", cells: ["Among the 30, but not in the first six. A better order could help.", <B key="n">{pool - t.found}</B>, pct((pool - t.found) / t.facts)] },
        { id: "c", strong: true, cells: ["Not among the 30. No order can help.", <B key="n">{t.facts - pool}</B>, pct((t.facts - pool) / t.facts)] }]} />
      <P>Even a perfect order sends {best} of {t.facts}, because six passages do not always have room for every fact.</P>
      <div>
        <Head right={<Saved date={a.made} />}>The questions whose passages never reach the 30</Head>
        <Table numbers={1} head={["Question", "Facts among the 30"]} rows={lost.map((r) => ({ id: r.id, cells: [<button key="q" type="button" onClick={() => onOpen(r.id)} className={`${pickButton} text-left`}>{r.q}</button>, `${r.in_pool} of ${r.facts}`] }))} />
      </div>
      <P>The question that <To href="vectors&step=miss">Embeddings</To> starts with has the same problem. Both of its answers are more than 100 places down, so a reranker never sees them. The repair has to come earlier: change what is searched for. That is the second half of this path.</P>
    </Stack>
  );
}
