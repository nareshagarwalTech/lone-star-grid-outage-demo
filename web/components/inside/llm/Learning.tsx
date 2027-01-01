"use client";

// Steps 14 to 16: how a model learns, what more training does, and what can't be shown.

import { useMemo, useState } from "react";
import { CLAUDE } from "@/lib/insideLlm";
import { NEW_TEXT, OLD_TEXT, RATE, WORDS, after, loss, rounds, untrained } from "@/lib/llmMath";
import { Pick } from "../parts";
import { B, ByHand, Docs, FromGpt2, Head, P, Shares, Slide, Stack, Story, Table, pct, type Props } from "./shared";

const ROUNDS = 60, MORE = 40;
const FIRST = rounds(untrained(), OLD_TEXT, ROUNDS);
const ASKED = ["storm", "the", "crew", "broke"];
const Sentences = ({ items }: { items: string[] }) => <ul className="mt-2 space-y-0.5 text-sm text-foreground">{items.map((x) => <li key={x}>“{x}”</li>)}</ul>;
const signed = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(2)}`;

export function Training() {
  const [n, setN] = useState(0), [word, setWord] = useState("storm");
  const w = FIRST[n], guess = after(w, word), storm = after(FIRST[0], "storm"), start = storm[0].p;
  const pairs = OLD_TEXT.reduce((s, x) => s + x.split(" ").length, 0), times = OLD_TEXT.filter((x) => x.includes("storm")).length;
  return (
    <Stack>
      <div>
        <Head right={<ByHand />}>A model that learns four sentences</Head>
        <Sentences items={OLD_TEXT} />
        <div className="mt-3"><P>It has one score for every pair of words, {WORDS.length * WORDS.length} in all, and it sees only one word back. GPT-2 learns with the same loop, but it has 124 million numbers and reads far more text.</P></div>
      </div>
      <div>
        <Slide label={<>Rounds of training: <B>{n}</B></>} min={0} max={ROUNDS} step={1} value={n} onChange={setN} />
        <p className="mt-3 text-sm text-foreground">Surprise per word: <B>{loss(w, OLD_TEXT).toFixed(2)}</B> (it started at {loss(FIRST[0], OLD_TEXT).toFixed(2)}, and 0 would be a perfect guess every time)</p>
        <div className="mt-4"><Pick label="Which word comes after" value={word} onChange={setWord} options={ASKED.map((x) => ({ id: x, label: x }))} /></div>
        <div className="mt-3"><Shares digits={0} rows={guess.slice(0, 5).map((x) => ({ id: x.word, label: x.word, p: x.p }))} /></div>
      </div>
      <div>
        <Head>One step by hand: the word after “storm”, round 1</Head>
        <Table numbers={4} head={["Next word", "Guess", "Really followed", "Difference", "New score"]} rows={["broke", "pole"].map((x) => {
          const real = x === "broke" ? 1 : 0;
          return { id: x, strong: !!real, cells: [x, pct(start), real ? "Yes, 1" : "No, 0", signed(real - start), signed((RATE * times / pairs) * (real - start))] };
        })} />
        <p className="mt-3 max-w-[70ch] text-sm tabular-nums text-foreground">At first all {WORDS.length} words get the same share. “storm broke” appears {times} times among {pairs} word pairs, and the step size is {RATE}. So the score of “broke” moves by {RATE} × {times} ÷ {pairs} × {signed(1 - start)} = <B>{signed((RATE * times / pairs) * (1 - start))}</B>. All other words go down a little.</p>
      </div>
      <P>Guess the next word, compare it with the real one, move the numbers a little, repeat. The surprise is the minus logarithm of the share given to the real word. No one tells the model what a storm is.</P>
    </Stack>
  );
}

export function MoreTraining({ d }: Props) {
  const [n, setN] = useState(0), [mix, setMix] = useState(false);
  const tuned = useMemo(() => rounds(FIRST[ROUNDS], mix ? [...OLD_TEXT, ...NEW_TEXT] : NEW_TEXT, MORE), [mix]), w = tuned[n];
  const row = (label: string, text: string[]) => ({ id: label, cells: [label, loss(tuned[0], text).toFixed(2), loss(w, text).toFixed(2)] });
  return (
    <Stack>
      <div>
        <Head right={<ByHand />}>The same small model, trained further on two new sentences</Head>
        <Sentences items={NEW_TEXT} />
        <div className="mt-4 grid items-end gap-4 @mid:grid-cols-2">
          <Slide label={<>More rounds: <B>{n}</B></>} min={0} max={MORE} step={1} value={n} onChange={setN} />
          <label className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" checked={mix} onChange={(e) => setMix(e.target.checked)} />Mix the old sentences in</label>
        </div>
        <div className="mt-3"><Table numbers={2} head={["Surprise per word, lower is better", "Before", "Now"]} rows={[row("New sentences", NEW_TEXT), row("Old sentences", OLD_TEXT)]} /></div>
        <div className="mt-4"><Head>After “the”</Head><Shares rows={["drone", "storm", "crew", "pole", "line"].map((x) => ({ id: x, label: x, p: after(w, "the").find((y) => y.word === x)!.p, mark: x === "drone" }))} /></div>
        <div className="mt-3"><P>The new sentences are learned, and the old ones get worse. This is called forgetting. Mixing old text in keeps most of the old knowledge, and learns the new more slowly.</P></div>
      </div>
      <div>
        <Head right={<FromGpt2 />}>Why a raw model is not yet an assistant</Head>
        <Story given={d.base.prompt} added={d.base.text} />
        <div className="mt-3"><P>GPT-2 has only learned to continue text, so it does not know that a question wants a helpful answer. Assistants such as Claude get more training after that, with example answers and with feedback on which answers are better (<Docs to={CLAUDE.docs.glossary}>Anthropic’s glossary</Docs>).</P></div>
      </div>
      <div>
        <Head>Three ways to give a model your knowledge</Head>
        <Table head={["", "Instructions in the prompt", "Search and add passages", "Further training"]} rows={[
          { id: "changes", cells: ["What changes", "The text sent", "The text sent, for each question", "The model’s numbers"] },
          { id: "update", cells: ["A procedure changes", "Edit the text", "Update the index", "Train again, and test again"] },
          { id: "source", cells: ["Can it name its source?", "Partly", "Yes", "No"] },
          { id: "best", cells: ["Best for", "Rules and tone", "Facts that change", "A fixed style or format, with many examples"] },
          { id: "here", strong: true, cells: ["In this app", "Yes", "Yes, in Ask", "No"] }]} />
        <div className="mt-3"><P>This app trains no language model. Its facts change, each answer needs a source, and the Claude API does not offer further training. The outage risk model is a different kind of model, and the app does train that one.</P></div>
      </div>
    </Stack>
  );
}

export function Limits() {
  return (
    <Stack>
      <Table head={["What is missing", "Why it matters"]} rows={[
        { id: "claude", cells: ["Claude’s tokens, scores and attention are not shown", "They are not public. How Claude got to an answer can’t be read here, only what went in and what came out"] },
        { id: "gpt2", cells: ["GPT-2 is small and from 2019", "The parts are real, but the quality is not that of a current model. A test on GPT-2 says nothing about how often Claude is wrong"] },
        { id: "few", cells: ["The comparisons use single examples", "Each one shows that something can happen. None of them measures how often"] },
        { id: "picked", cells: ["Attention examples were picked", "They were chosen because they are easy to read"] },
        { id: "feed", cells: ["The second half of each layer is not opened", "After attention, each layer has a plain network that works on one token at a time. It holds about two thirds of GPT-2’s layer weights"] },
        { id: "think", cells: ["Claude’s thinking before an answer is not covered", "It is more text written in the same way before the answer. This app does not show it"] }]} />
      <P>In this app, the way to trust an answer is not to look inside Claude. It is to check the answer against its source.</P>
    </Stack>
  );
}
