"use client";

// Steps 1 to 6: from text to tokens, to vectors, through attention and the layers.

import { useState } from "react";
import { ErrorBox, Skeleton } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import { CHARS_PER_TOKEN, loadTokenizer } from "@/lib/insideLlm";
import { HAND, lookBack, type Pair } from "@/lib/llmMath";
import { Facts, Pick, VectorBars, useLoad } from "../parts";
import type { WalkStep } from "../Walk";
import { B, ByHand, FromGpt2, LiveGpt2, Go, Head, P, Shares, Slide, Stack, Table, Tok, pct, shown, step, type Props } from "./shared";

export function Short({ d, steps }: Props & { steps: WalkStep[] }) {
  const m = d.model;
  return (
    <Stack>
      <div>
        <Head right={<FromGpt2 />}>The model opened up on these steps</Head>
        <Facts items={[["Learned numbers", `${Math.round(m.weights / 1e6)} million`], ["Layers", m.layers], ["Tokens it knows", fmtNum(m.words)], ["Tokens it can read at once", fmtNum(m.window)]]} />
      </div>
      <Table head={["Where a value comes from", "What it is used for"]} rows={[
        { id: "gpt2", cells: [<b key="n" className="text-foreground">GPT-2 small</b>, `A small open model by ${m.by} from ${m.year}. Its insides are public, so its real values can be shown. They were saved on ${d.recorded}.`] },
        { id: "hand", cells: [<b key="n" className="text-foreground">Small numbers of our own</b>, "Two steps use a few hand-made numbers, so that every sum can be followed."] },
        { id: "claude", cells: [<b key="n" className="text-foreground">Claude</b>, "The model this app uses. Its insides are not public. Only documented facts and measured counts are shown, and no value from GPT-2 stands for Claude."] }]} />
      <P>Models of this kind share the same main parts. GPT-2 is far smaller and older than Claude, so its mistakes are larger too.</P>
      <ol className="grid gap-x-6 @mid:grid-cols-2">{steps.slice(1).map((s, i) => <li key={s.id} className="border-t border-border py-2 text-sm"><Go to={step(s.id)}>{i + 2}. {s.title}</Go></li>)}</ol>
    </Stack>
  );
}

const TEXTS = [["A sentence", "The storm broke the pole."], ["A line number", "SEG-0702"], ["Trade words", "reclosers and sectionalizers"], ["Hindi", "तूफान से बिजली गई"]];
export function Tokens({ d }: Props) {
  const [text, setText] = useState(TEXTS[0][1]);
  const { data: cut, err, retry } = useLoad(loadTokenizer, "tokenizer");
  const tokens = cut?.(text) ?? [], size = d.prompt_size, guess = Math.round(size.characters / 4);
  return (
    <Stack>
      <div>
        <Head right={<LiveGpt2 />}>Try a text</Head>
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} aria-label="Your text" className="block w-full rounded-lg border border-border px-3 py-2 text-sm" />
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm"><span className="text-muted-foreground">Examples:</span>
          {TEXTS.map(([label, x]) => <button key={label} onClick={() => setText(x)} className="py-1 text-info underline">{label}</button>)}</div>
        {err ? <ErrorBox error={err} onRetry={retry} /> : !cut ? <Skeleton className="mt-3 h-24" label="Loading GPT-2’s list of pieces (0.5 MB)…" /> : <>
          <ol className="mt-3 flex flex-wrap gap-1.5" aria-label="Tokens">{tokens.map((t, i) => (
            <li key={i} className="rounded-md bg-info-soft px-2 py-1 text-center ring-1 ring-info/30"><code className="block font-mono text-sm text-foreground">{shown(t.text)}</code><span className="text-xs tabular-nums text-muted-foreground">{t.id}</span></li>))}</ol>
          <p className="mt-3 text-sm text-foreground"><B>{fmtNum([...text].length)}</B> characters, <B>{fmtNum(tokens.length)}</B> tokens. A dot marks a space, and � marks a piece of a character. The number is the token’s place in the model’s list.</p></>}
        <p className="mt-1 text-xs text-muted-foreground">This runs in your browser. Your text is not sent anywhere.</p>
      </div>
      <P>Common words stay whole. Rare words, codes and languages the model saw less of are cut into more pieces, so they cost more and leave less room. The search model of this app cuts text by other rules again. <Go to="/inside?layer=vectors&step=make">See its tokens</Go></P>
      <div>
        <Head>One real prompt from Ask, counted three ways</Head>
        <Table numbers={1} head={["Who counts", "Tokens"]} rows={[
          { id: "claude", strong: true, cells: ["Claude Sonnet 5.5, the count on the bill", fmtNum(size.claude)] }, { id: "gpt2", cells: ["GPT-2", fmtNum(size.gpt2)] },
          { id: "guess", cells: ["Rule of thumb, 4 characters per token", fmtNum(guess)] }]} />
        <div className="mt-3"><P>The prompt has {fmtNum(size.characters)} characters. Every model cuts text in its own way, so only the model’s own count is right. The rule of thumb is {pct(1 - guess / size.claude)} too low here, because the prompt is full of code and file names. The step <Go to="/inside?layer=prompt">Prompt and answer</Go> used that rule before. Its estimate now counts one token for {CHARS_PER_TOKEN} characters, the middle of our own recorded calls.</P></div>
      </div>
    </Stack>
  );
}

export function Numbers({ d }: Props) {
  const { words, places } = d.vectors;
  const [word, setWord] = useState(words[0].word);
  const [place, setPlace] = useState(places[0].place);
  const w = words.find((x) => x.word === word)!, p = places.find((x) => x.place === place)!;
  return (
    <Stack>
      <div>
        <Head right={<FromGpt2 />}>The row for one token</Head>
        <Pick label="Token" value={word} onChange={setWord} options={words.map((x) => ({ id: x.word, label: x.word.trim() }))} />
        <div className="mt-3"><VectorBars key={word} vector={w.numbers} label={`The ${d.model.width} numbers of the token ${word}`} /></div>
      </div>
      <div>
        <Head right={<FromGpt2 />}>Tokens with the most similar rows</Head>
        <Shares digits={0} rows={w.near.map((x) => ({ id: x.word, label: <Tok>{x.word}</Tok>, p: x.closeness }))} />
        <div className="mt-3"><P>100% would be the same direction. Nobody wrote these rows. They were learned, and tokens used in similar ways ended up close.</P></div>
      </div>
      <div>
        <Head right={<FromGpt2 />}>The row for one place in the text</Head>
        <Pick label="Place" value={String(place)} onChange={(v) => setPlace(Number(v))} options={places.map((x) => ({ id: String(x.place), label: `Token ${x.place + 1} of the text` }))} />
        <div className="mt-3"><VectorBars key={place} vector={p.numbers} label={`The ${d.model.width} numbers of place ${place + 1}`} /></div>
        <p className="mt-3 text-sm tabular-nums text-foreground">First number of the sum: {w.numbers[0].toFixed(3)} + {p.numbers[0].toFixed(3)} = <B>{(w.numbers[0] + p.numbers[0]).toFixed(3)}</B></p>
      </div>
      <P>The two rows are added number by number. Attention, the next step, compares words but does not see their order. The second row is what tells it that “the storm broke the pole” is not “the pole broke the storm”. GPT-2 has {fmtNum(d.model.window)} rows for places, which is why it can’t read a longer text. Many newer models mark places in another way.</P>
    </Stack>
  );
}

const n2 = (v: number) => v.toFixed(2);
export function AttentionByHand() {
  const [at, setAt] = useState(3);
  const [query, setQuery] = useState<Pair>(HAND[3].query);
  const { rows, total, mix } = lookBack(at, query), best = rows.reduce((a, b) => (b.share > a.share ? b : a)), i = rows.indexOf(best);
  const move = (which: 0 | 1) => (v: number) => setQuery((q) => (which ? [q[0], v] : [v, q[1]]));
  return (
    <Stack>
      <div>
        <Head right={<ByHand />}>1. A word asks a question</Head>
        <P>The text is “storm broke pole it”. Every word has a question (what it looks for), a label (what it offers to a search) and a content (what it passes on). Real models learn these. Here each has two numbers: the first is about things that can break, the second about weather.</P>
        <div className="mt-3 grid gap-4 @mid:grid-cols-3">
          <Pick label="Word that is looking" value={String(at)} onChange={(v) => { setAt(Number(v)); setQuery(HAND[Number(v)].query); }} options={HAND.map((w, k) => ({ id: String(k), label: w.word }))} />
          <Slide label={<>Looks for things that break: <B>{query[0]}</B></>} min={0} max={3} step={0.5} value={query[0]} onChange={move(0)} />
          <Slide label={<>Looks for weather: <B>{query[1]}</B></>} min={0} max={3} step={0.5} value={query[1]} onChange={move(1)} />
        </div>
      </div>
      <div>
        <Head>2. Compare the question with every label so far</Head>
        <Table numbers={5} head={["Word", "Label", "Question × label", "÷ √2", "e to that power", "Share"]} rows={rows.map((r) => ({
          id: r.word, strong: r === best, cells: [r.word, `${r.key[0]}, ${r.key[1]}`, n2(r.match), n2(r.score), n2(r.power), pct(r.share)] }))} />
        <p className="mt-3 max-w-[70ch] text-sm tabular-nums text-foreground">For “{best.word}”: {query[0]} × {best.key[0]} + {query[1]} × {best.key[1]} = {n2(best.match)}. Divided by √2 that is {n2(best.score)}. The last column is {n2(rows[i].power)} ÷ {n2(total)} = <B>{pct(best.share)}</B>.</p>
        <div className="mt-2"><P>Words after “{HAND[at].word}” are not in the table. The model writes from left to right, so a word may only look back.</P></div>
      </div>
      <div>
        <Head>3. Mix the contents by those shares</Head>
        <Table numbers={2} head={["Word", "Content", "Share × content"]} rows={rows.map((r) => ({ id: r.word, cells: [r.word, `${r.value[0]}, ${r.value[1]}`, `${n2(r.share * r.value[0])}, ${n2(r.share * r.value[1])}`] }))} />
        <p className="mt-3 max-w-[70ch] text-sm text-foreground">The sum is <B>{n2(mix[0])}, {n2(mix[1])}</B>. It is added to the row of “{HAND[at].word}”, which now carries something about {mix[0] >= mix[1] ? "a thing that can break" : "the weather"}.</p>
        <div className="mt-2"><P>The label and the content of a word never change while the model writes on, so they can be kept and used again. That store is the KV cache. <Go to="/inside?layer=caches">See it switched on and off</Go></P></div>
      </div>
    </Stack>
  );
}

const PRESETS = [
  { id: "before", label: "Looks at the word just before", layer: 5, head: 12, word: 6 },
  { id: "it", label: "Connects “it” with “line”", layer: 8, head: 9, word: 6 },
  { id: "broken", label: "Connects “broken” with “line”", layer: 5, head: 4, word: 8 },
];
export function RealAttention({ d }: Props) {
  const { words, looks } = d.attention;
  const [layer, setLayer] = useState(8), [head, setHead] = useState(9), [word, setWord] = useState(6);
  const given = looks[layer - 1][head - 1][word], best = given.indexOf(Math.max(...given));
  const first = looks.flat().reduce((sum, h) => sum + h[word][0], 0) / looks.flat().length;
  const count = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(i + 1), label: String(i + 1) }));
  return (
    <Stack>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm"><span className="text-muted-foreground">Examples:</span>
        {PRESETS.map((p) => <button key={p.id} onClick={() => { setLayer(p.layer); setHead(p.head); setWord(p.word); }} className="py-1 text-left text-info underline">{p.label}</button>)}</div>
      <div className="grid grid-cols-1 gap-3 @sm:grid-cols-3">
        <Pick label="Word that is looking" value={String(word)} onChange={(v) => setWord(Number(v))} options={words.map((w, i) => ({ id: String(i), label: `${i + 1}. ${w.trim()}` }))} />
        <Pick label="Layer" value={String(layer)} onChange={(v) => setLayer(Number(v))} options={count(d.model.layers)} />
        <Pick label="Head" value={String(head)} onChange={(v) => setHead(Number(v))} options={count(d.model.heads)} />
      </div>
      <div>
        <Head right={<FromGpt2 />}>Where “{words[word].trim()}” looks, in layer {layer}, head {head}</Head>
        <Shares rows={given.map((g, i) => ({ id: String(i), label: words[i].trim(), p: g / 100, mark: i === best }))} />
      </div>
      <P>Each layer has {d.model.heads} heads, and each head looks for something else. There are {d.model.layers * d.model.heads} heads in all. For “{words[word].trim()}”, they give the first word {first.toFixed(0)}% on average. Heads that find nothing useful tend to rest there.</P>
      <P>These examples were picked because they are easy to read. Most heads are not. Attention shows where numbers came from, and it does not prove why a model gave an answer.</P>
    </Stack>
  );
}

export function Layers({ d }: Props) {
  const { lens, meanings } = d.layers;
  const [text, setText] = useState(lens[0].text);
  const [layer, setLayer] = useState(8);
  const chosen = lens.find((x) => x.text === text)!;
  return (
    <Stack>
      <div>
        <Head right={<FromGpt2 />}>What it would say if it stopped early</Head>
        <Pick label="Text" value={text} onChange={setText} options={lens.map((x) => ({ id: x.text, label: `${x.text} …` }))} />
        <div className="mt-3"><Table numbers={1} head={["After", "Best next word", "Runners-up", "Share of the best"]} rows={chosen.after.map((top, i) => ({
          id: String(i), strong: i === chosen.after.length - 1, cells: [i ? `Layer ${i}` : "Start", <Tok key="w">{top[0].word}</Tok>, <span key="r" className="space-x-2">{top.slice(1).map((w) => <Tok key={w.word}>{w.word}</Tok>)}</span>, pct(top[0].p)] }))} /></div>
        <div className="mt-3"><P>Each layer changes the numbers a little, and a guess forms on the way. The last step of the model was applied early to read these. It was not trained for that, so the early rows are only a rough view.{text === lens[0].text && <> The last guess, <Tok> out</Tok>, is the first piece of “outages”.</>}</P></div>
      </div>
      <div>
        <Head right={<FromGpt2 />}>The same word in four sentences</Head>
        <ol className="space-y-1 text-sm text-foreground">{meanings.texts.map((t, i) => <li key={t}>{i + 1}. {t.replace(/ line$/, "")} <b>line</b></li>)}</ol>
        <div className="mt-3"><Slide label={<>{layer ? <>After layer <B>{layer}</B></> : <B>Before the first layer</B>}</>} min={0} max={d.model.layers} step={1} value={layer} onChange={setLayer} /></div>
        <div className="mt-3"><Shares rows={meanings.pairs.map((p) => ({ id: `${p.a}${p.b}`, label: `“line” in ${p.a + 1} and in ${p.b + 1}${(p.a < 2) === (p.b < 2) ? ", same meaning" : ""}`, p: p.closeness[layer], mark: (p.a < 2) === (p.b < 2) }))} /></div>
        <div className="mt-3"><P>All four start almost equal, because the token is the same. In the middle layers, the two power lines stay closer to each other than to the lines of code, and the other way round. The gap is modest. Near the end all rows move together again.</P></div>
      </div>
    </Stack>
  );
}
