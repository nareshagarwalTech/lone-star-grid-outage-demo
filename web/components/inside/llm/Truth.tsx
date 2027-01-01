"use client";

// Steps 11 to 13: why a model states false things, what a source changes, and the settings of this app's requests.

import { useState } from "react";
import { fmtNum } from "@/lib/api";
import { CALLS, CLAUDE, type Case } from "@/lib/insideLlm";
import { B, Docs, FromDocs, FromGpt2, Go, Head, P, Stack, Story, Table, Tok, Top, pct, type Props } from "./shared";

export function False({ d }: Props) {
  const f = d.founded, texas = d.scores[0], year = (t: string) => t.trim().slice(0, 4);
  const chance = (i: number) => pct(texas.settings[9].best * Math.exp(texas.words[i].score - texas.words[0].score));
  return (
    <Stack>
      <div>
        <Head right={<FromGpt2 />}>Six answers about a company that does not exist</Head>
        <P>Lone Star Grid is made up, so no text about it was ever learned. The model still completes the sentence, each time in the same sure tone. The years are {f.runs.map((r) => year(r.text)).join(", ")}.</P>
        <div className="mt-3 space-y-2">{f.runs.map((r) => <Story key={r.seed} given={f.prompt} added={`${r.text}…`} />)}</div>
        <p className="mt-2 text-xs text-muted-foreground">Picked from 31 runs at temperature 0.7. Runs that name real people or companies were left out.</p>
      </div>
      <div>
        <Head right={<FromGpt2 />}>The scores do hold a hint</Head>
        <Top words={f.top.slice(0, 5)} />
        <div className="mt-3"><P>No year gets more than {pct(Math.max(...f.top.filter((x) => /\d/.test(x.word)).map((x) => x.p)), 1)}. The model spreads its bet, but the finished sentence does not show that. And a high share is no proof either: it says that a word fits the text, not that it is true.</P></div>
      </div>
      <div>
        <Head right={<FromGpt2 />}>A real fact looks much the same</Head>
        <p className="max-w-[70ch] text-sm text-foreground">{texas.text} … <Tok>{texas.words[0].word}</Tok> {chance(0)}, <Tok>{texas.words[1].word}</Tok> {chance(1)}, <Tok>{texas.words[2].word}</Tok> {chance(2)}. The first is right, and the wrong ones are close behind.</p>
      </div>
      <P>Claude is much larger and has had much more training, so it does this less often. It also writes by choosing likely words, so the risk does not reach zero. Anthropic’s guide to <Docs to={CLAUDE.docs.false}>fewer false statements</Docs> says the same.</P>
    </Stack>
  );
}

const TITLE: Record<Case["label"], string> = { none: "No source", right: "With the right procedure", wrong: "With a wrong copy (25 feet)" };
export function Sources({ d }: Props) {
  const { clearance: c, gust: g } = d.sources, [kind, setKind] = useState<Case["label"]>("right");
  const now = c.cases.find((x) => x.label === kind)!;
  return (
    <Stack>
      <div>
        <Head right={<FromGpt2 />}>One question, with and without a source in the prompt</Head>
        <Table numbers={2} head={["Prompt", "Best next word", "Chance of “10”", "Chance of “25”"]} rows={c.cases.map((x) => ({ id: x.label, strong: x.label === kind, cells: [TITLE[x.label], <Tok key="w">{x.top[0].word}</Tok>, pct(x.chances[" 10"]), pct(x.chances[" 25"])] }))} />
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm"><span className="text-muted-foreground">Show the prompt:</span>{c.cases.map((x) => <button key={x.label} aria-pressed={x.label === kind} onClick={() => setKind(x.label)} className={`py-1 underline ${x.label === kind ? "font-semibold text-foreground" : "text-info"}`}>{TITLE[x.label]}</button>)}</div>
        <div className="mt-2"><Story given={`${now.passage ? `${now.passage}\n\n` : ""}${c.question}`} added={now.top[0].word} /></div>
        <div className="mt-3"><P>The model itself did not change. Attention can now reach the number in the text, so its share rises. It follows a wrong copy just as readily. A source makes an answer checkable, and only a right source makes it right.</P></div>
      </div>
      <div>
        <Head right={<FromGpt2 />}>The right source, and still the wrong number</Head>
        <Story given={`${g.cases[1].passage}\n\n${g.question}`} added={g.cases[1].top[0].word} />
        <p className="mt-3 max-w-[70ch] text-sm text-foreground">The procedure says 58 mph for gusts and 40 mph for steady wind. GPT-2 gives “40” <B>{pct(g.cases[1].chances[" 40"])}</B> and “58” <B>{pct(g.cases[1].chances[" 58"])}</B>. Larger models read much better, but this kind of mistake is why the answer is checked against its source.</p>
      </div>
      <Table head={["What this app does about it", "Where to see it"]} rows={[
        { id: "find", cells: ["Search brings six passages into the prompt", <Go key="g" to="/inside?layer=search">Search</Go>] },
        { id: "rule", cells: ["The rules say: answer only from these passages, and say when they don’t hold the answer", <Go key="g" to="/inside?layer=prompt">Prompt and answer</Go>] },
        { id: "cite", cells: ["Code checks that every named source exists", <Go key="g" to="/inside?layer=prompt">Prompt and answer</Go>] },
        { id: "judge", cells: ["A second Claude model compares the answer with its sources", <Go key="g" to="/inside?layer=evaluation">Evaluation</Go>] },
        { id: "score", cells: ["Risk scores never come from Claude", <Go key="g" to="/inside?layer=model">Risk model</Go>] }]} />
    </Stack>
  );
}

export function Settings() {
  return (
    <Stack>
      <div>
        <Head>Every kind of request the app sends to Claude</Head>
        <Table numbers={1} head={["What for", "Where", "Model", "Effort", "Reply", "Most tokens"]} rows={CALLS.map((c) => ({ id: c.id, cells: [c.job, c.page, CLAUDE[c.tier].name, c.effort ?? `${CLAUDE[c.tier].effort} (default)`, c.reply, fmtNum(c.max_tokens)] }))} />
        <div className="mt-3"><P>An automatic test compares this list with the requests the app’s code really makes. The cache tryout on the Caches layer sends one more kind, with low effort and short answers.</P></div>
      </div>
      <div>
        <Head right={<FromDocs />}>What each setting does</Head>
        <Table head={["Setting", "Meaning", "In this app"]} rows={[
          { id: "model", cells: ["Model", "Which Claude model answers", "Sonnet writes. Haiku, faster and cheaper, sorts and checks. Both can be changed without new code"] },
          { id: "max", cells: ["Most tokens", "A hard stop. Claude’s thinking counts too", "Set per job. An answer that hits it is marked as cut off"] },
          { id: "effort", cells: ["Effort", "How much Claude thinks and writes before it is done", "Set to medium for the planner, which makes many calls in a row. Otherwise the default"] },
          { id: "format", cells: ["Fixed fields", "The reply must fit a form, such as yes or no and a reason", "Used wherever code reads the reply"] },
          { id: "sampling", cells: ["Temperature, top-p, top-k", "How the next word is drawn", "Not sent. Both models refuse them"] }]} />
        <div className="mt-3"><P>Read on {CLAUDE.read}: <Docs to={CLAUDE.docs.sonnet}>Claude Sonnet 5.5</Docs>, <Docs to={CLAUDE.docs.haiku}>Claude Haiku 5.5</Docs>, <Docs to={CLAUDE.docs.sampling}>sampling settings</Docs>.</P></div>
      </div>
    </Stack>
  );
}
