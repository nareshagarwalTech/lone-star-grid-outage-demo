"use client";

// Steps 7 to 10: scores into shares, temperature and top-p, one token at a time, and the context window.

import { useState } from "react";
import { Button } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import { CLAUDE } from "@/lib/insideLlm";
import { choose, draw, shares } from "@/lib/llmMath";
import { Facts, Pick } from "../parts";
import { B, Docs, FromDocs, FromGpt2, Go, Head, P, Shares, Slide, Stack, Story, Table, Tok, Top, pct, type Props } from "./shared";

const LAST = 9; // the setting for temperature 1.0 in the saved list
type Prompted = Props & { text: string; onText: (v: string) => void };
const PickText = ({ d, text, onText }: Prompted) => <Pick label="Text so far" value={text} onChange={onText} options={d.scores.map((x) => ({ id: x.text, label: `${x.text} …` }))} />;

export function Softmax(props: Prompted) {
  const { d, text } = props, s = d.scores.find((x) => x.text === text)!;
  const three = s.words.slice(0, 3), small = shares(three.map((w) => w.score)), powers = three.map((w) => Math.exp(w.score - three[0].score));
  const all = choose(s.words, s.settings[LAST], 1, Infinity), rest = 1 - all.slice(0, 8).reduce((a, b) => a + b, 0);
  return (
    <Stack>
      <PickText {...props} />
      <div>
        <Head right={<FromGpt2 />}>1. Three scores turned into shares</Head>
        <Table numbers={4} head={["Word", "Score", "Minus the best", "e to that power", "Share of the three"]} rows={three.map((w, i) => ({
          id: w.word, strong: !i, cells: [<Tok key="w">{w.word}</Tok>, w.score.toFixed(2), (w.score - three[0].score).toFixed(2), powers[i].toFixed(3), pct(small[i])] }))} />
        <p className="mt-3 max-w-[70ch] text-sm tabular-nums text-foreground">The powers add up to {powers.reduce((a, b) => a + b, 0).toFixed(3)}. The first share is 1.000 ÷ {powers.reduce((a, b) => a + b, 0).toFixed(3)} = <B>{pct(small[0])}</B>. This sum is called softmax. It keeps the order, makes every share positive, and makes them add up to 100%.</p>
        <div className="mt-2"><P>A score means nothing alone. Here they run from {three[0].score.toFixed(1)} down to {s.lowest.toFixed(1)}. Only the distance between them counts, so the best one can be set to 0.</P></div>
      </div>
      <div>
        <Head right={<FromGpt2 />}>2. The same for all {fmtNum(d.model.words)} tokens</Head>
        <Shares digits={1} rows={[...s.words.slice(0, 8).map((w, i) => ({ id: w.word, label: <Tok>{w.word}</Tok>, p: all[i] })), { id: "rest", label: `The other ${fmtNum(d.model.words - 8)} tokens together`, p: rest }]} />
      </div>
    </Stack>
  );
}

export function Temperature(props: Prompted) {
  const { d, text } = props, s = d.scores.find((x) => x.text === text)!;
  const [t, setT] = useState(1), [top, setTop] = useState(1);
  const [drawn, setDrawn] = useState<{ key: string; counts: number[] } | null>(null);
  const key = `${text}|${t}|${top}`, ps = [...d.top_ps, 1];
  const setting = t ? s.settings[d.temperatures.indexOf(t)] : null;
  const kept = !setting ? 1 : top < 1 ? setting.keep[d.top_ps.indexOf(top)] : d.model.words;
  const chances = setting ? choose(s.words, setting, top, kept) : s.words.map((_, i) => (i ? 0 : 1));
  const counts = drawn?.key === key ? drawn.counts : null, others = counts ? counts.slice(8).reduce((a, b) => a + b, 0) : 0;
  return (
    <Stack>
      <PickText {...props} />
      <div className="grid gap-4 @mid:grid-cols-2">
        <Slide label={<>Temperature: <B>{t.toFixed(1)}</B>{!t && ", always the best word"}</>} min={0} max={2} step={0.1} value={t} onChange={(v) => setT(Math.round(v * 10) / 10)} />
        <Slide label={<>Top-p: <B>{pct(top)}</B>{top === 1 && ", every token stays in"}</>} min={0} max={ps.length - 1} step={1} value={ps.indexOf(top)} onChange={(i) => setTop(ps[i])} />
      </div>
      <div>
        <Head right={<FromGpt2 />}>The chance of each next word</Head>
        <Shares digits={1} rows={[...s.words.slice(0, 8).map((w, i) => ({ id: w.word, label: <Tok>{w.word}</Tok>, p: chances[i], out: i >= kept, note: counts ? `${counts[i]}×` : undefined })),
          ...(kept > 8 ? [{ id: "rest", label: "All other tokens together", p: Math.max(0, 1 - chances.slice(0, 8).reduce((a, b) => a + b, 0)), note: counts ? `${others}×` : undefined }] : [])]} />
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2"><Button onClick={() => setDrawn({ key, counts: draw(chances, 100) })}>Draw 100 words</Button>
          <span className="text-sm text-foreground">{kept === 1 ? "1 token can be chosen." : `${fmtNum(kept)} tokens can be chosen.`} {counts ? "Counts of this draw are on the right." : "The draw runs in your browser."}</span></div>
      </div>
      <Table head={["Setting", "What it does", "What it can’t do"]} rows={[
        { id: "t", cells: ["Temperature", "Every score is divided by it before softmax. Below 1, the best word gains. Above 1, the shares even out.", "Make a wrong best word right"] },
        { id: "p", cells: ["Top-p", "Keeps the best words until their shares reach this total, and drops the rest.", "Tell a sensible rare word from a silly one"] },
        { id: "k", cells: ["Top-k", "Keeps a fixed number of best words. It is not on the slider.", "Adapt when many words would be fine"] }]} />
      <div>
        <Head right={<FromDocs />}>In this app</Head>
        <P>None of the three is sent. Both Claude models used here refuse them, and Claude works with its default temperature of 1.0 (<Docs to={CLAUDE.docs.sampling}>API notes</Docs>, <Docs to={CLAUDE.docs.sonnet}>Sonnet 5.5</Docs>, <Docs to={CLAUDE.docs.haiku}>Haiku 5.5</Docs>). So the same question can get different wording twice. The app limits what may be said through its sources and checks instead.</P>
      </div>
    </Stack>
  );
}

const HOW: Record<string, string> = { "0": "always the best word", "0.7": "careful", "1": "as learned", "1.5": "loose" };
export function Writing({ d }: Props) {
  const { prompt, runs } = d.writing;
  const [run, setRun] = useState(0), [n, setN] = useState(6);
  const r = runs[run], now = r.steps[n - 1], again = runs.slice(0, run + 1).filter((x) => x.temperature === r.temperature).length;
  const label = (i: number) => { const x = runs[i], same = runs.filter((y) => y.temperature === x.temperature).length > 1; return `${x.temperature}, ${HOW[x.temperature]}${same ? `, run ${runs.slice(0, i + 1).filter((y) => y.temperature === x.temperature).length}` : ""}`; };
  return (
    <Stack>
      <div className="grid gap-4 @mid:grid-cols-2">
        <Pick label="Temperature" value={String(run)} onChange={(v) => setRun(Number(v))} options={runs.map((_, i) => ({ id: String(i), label: label(i) }))} />
        <Slide label={<>Token <B>{n}</B> of {r.steps.length}</>} min={1} max={r.steps.length} step={1} value={n} onChange={setN} />
      </div>
      <div>
        <Head right={<FromGpt2 />}>The text after {n === 1 ? "one token" : `${n} tokens`}</Head>
        <Story given={prompt} added={r.steps.slice(0, n).map((x) => x.word).join("")} />
      </div>
      <div>
        <Head>How token {n} was chosen</Head>
        <Top words={now.top.some((x) => x.word === now.word) ? now.top : [...now.top, { word: now.word, p: now.p }]} mark={now.word} />
        <p className="mt-3 max-w-[70ch] text-sm text-foreground"><Tok>{now.word}</Tok> was chosen, with a chance of {pct(now.p, 1)}. It is now part of the text, and the whole model runs again for the next token. {r.temperature ? `Run ${again} is one random draw. Another draw gives another text.` : "With temperature 0 there is no draw."}</p>
      </div>
      <div>
        <Head right={<FromGpt2 />}>Always taking the best word gets stuck</Head>
        <Story given={d.loop.prompt} added={d.loop.text} />
        <div className="mt-3"><P>This is the run with temperature 0, continued. It repeats whole sentences, because each repeated sentence makes the next repeat more likely. Larger models do this much less.</P></div>
      </div>
      <P>Nothing is planned or taken back in this loop. A chosen token stays, also when it was a poor choice. Rereading the whole text for every token would be slow, so the work for earlier tokens is kept. <Go to="/inside?layer=caches">See the KV cache switched on and off</Go></P>
      <P>The random runs were picked from ten per temperature. Runs that name real people or companies were left out, because GPT-2 invents things about them.</P>
    </Stack>
  );
}

export function Window({ d }: Props) {
  const w = d.window, fits = w.runs.filter((r) => !r.cut).at(-1)!, cut = w.runs.find((r) => r.cut)!, size = d.prompt_size.claude;
  return (
    <Stack>
      <div>
        <Head right={<FromGpt2 />}>A rule at the start, more and more text after it, then a question</Head>
        <P>The rule says “at least 10 feet”. The question asks for that number. GPT-2 can read {fmtNum(w.window)} tokens at once.</P>
        <div className="mt-3"><Table numbers={3} head={["Best next word", "Tokens in all", "Cut off the start", "Chance of “10”"]} rows={w.runs.map((r) => ({ id: String(r.between), strong: r === cut, cells: [<Tok key="w">{r.top[0].word}</Tok>, fmtNum(r.tokens), r.cut || "None", pct(r.p)] }))} /></div>
        <p className="mt-3 max-w-[70ch] text-sm text-foreground">With {fmtNum(fits.tokens)} tokens the chance of the right number is <B>{pct(fits.p)}</B>. With {cut.cut} tokens too many, the first words of the rule are cut off, and it falls to <B>{pct(cut.p)}</B>. The model gives no warning. It just answers something else.</p>
      </div>
      <div>
        <Head right={<FromDocs />}>Claude in this app</Head>
        <Facts items={[["Window of both Claude models", "1 million tokens"], ["One recorded Ask prompt", `${fmtNum(size)} tokens`], ["Part of the window used", pct(size / CLAUDE.window, 1)], ["Longest answer in Ask", "4,000 tokens"]]} />
      </div>
      <Table head={["What gets too long", "What happens"]} rows={[
        { id: "ask", cells: ["A passage or a chat in Ask", "The app cuts it before sending: 1,600 characters per passage, six passages, and the last six messages at 600 characters each"] },
        { id: "in", cells: ["A prompt over the window", <>Claude’s server refuses it with an error, “prompt is too long” (<Docs key="d" to={CLAUDE.docs.window}>documentation</Docs>)</>] },
        { id: "out", cells: ["An answer that reaches a limit", "It stops in the middle, and the reply says why. Ask marks such an answer as cut off"] }]} />
      <P>Room is not the only limit. Anthropic’s documentation says that accuracy and recall fall as the text grows. Every token is also paid for again on each request. So Ask sends six good passages and not all files.</P>
    </Stack>
  );
}
