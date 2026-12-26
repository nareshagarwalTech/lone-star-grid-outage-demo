"use client";

// The layer "Inside the language model": from a text to the next word, and what that means for this app, as a path of steps.

import { useState } from "react";
import { ErrorBox, Skeleton } from "@/components/ui";
import { loadSaved, type Saved } from "@/lib/insideLlm";
import { Softmax, Temperature, Window, Writing } from "./llm/Choosing";
import { Limits, MoreTraining, Training } from "./llm/Learning";
import { notes } from "./llm/notes";
import { AttentionByHand, Layers, Numbers, RealAttention, Short, Tokens } from "./llm/Reading";
import { False, Settings, Sources } from "./llm/Truth";
import { useLoad } from "./parts";
import { Walk, type WalkStep } from "./Walk";

export function LanguageModel() {
  const { data, err, retry } = useLoad(loadSaved, "llm");
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!data) return <Skeleton className="h-96" label="Loading the saved values…" />;
  return <Path d={data} />;
}

function Path({ d }: { d: Saved }) {
  const [text, setText] = useState(d.scores[0].text);
  const chosen = { d, text, onText: setText };
  const steps: WalkStep[] = [
    { id: "short", label: "The short version", title: "What does a language model do?", body: null,
      lead: "It reads a text and gives every possible next word a chance. One is chosen and added, and then it starts again. Everything it writes comes from this one move." },
    { id: "tokens", label: "Text to tokens", title: "How does it read text?", body: <Tokens d={d} />,
      lead: "It does not see letters or words. The text is cut into pieces from a fixed list, called tokens, and each piece has a number." },
    { id: "numbers", label: "Tokens to vectors", title: "How does a token become something to calculate with?", body: <Numbers d={d} />,
      lead: `Each token has a row of ${d.model.width} learned numbers. A second row says where in the text it stands. The two are added.` },
    { id: "hand", label: "Attention by hand", title: "How does a word look at the words before it?", body: <AttentionByHand />,
      lead: "It compares its question with a label on every earlier word. The better they match, the more it takes from that word. This is attention." },
    { id: "attention", label: "Real attention", title: "What does attention look like in a real model?", body: <RealAttention d={d} />,
      lead: "The same sum, done many times side by side. Some heads do something a person can recognize." },
    { id: "layers", label: "Layer by layer", title: "Why are there many layers?", body: <Layers d={d} />,
      lead: "Each layer works on the result of the one before. A guess for the next word forms on the way, and a word’s numbers start to depend on its sentence." },
    { id: "scores", label: "Scores to chances", title: "How does it get from numbers to the next word?", body: <Softmax {...chosen} />,
      lead: "The last layer gives every token in the list a score. A short sum, softmax, turns the scores into chances." },
    { id: "temperature", label: "Temperature", title: "What do temperature and top-p change?", body: <Temperature {...chosen} />,
      lead: "Only how the next word is picked from the chances. They change nothing in what the model knows." },
    { id: "writing", label: "One token at a time", title: "How does one word become a whole answer?", body: <Writing d={d} />,
      lead: "By repeating the same move. Each chosen token is added to the text, and the longer text goes in again." },
    { id: "window", label: "The context window", title: "What happens when the text gets too long?", body: <Window d={d} />,
      lead: "A model can only use what is in its window. What falls out is gone, and it answers as if it had never been there." },
    { id: "false", label: "False statements", title: "Why does a model state things that are not true?", body: <False d={d} />,
      lead: "Because it was built to continue a text in a likely way. Nothing in that step checks whether the words are true." },
    { id: "sources", label: "Adding a source", title: "How does a source in the prompt help?", body: <Sources d={d} />,
      lead: "It puts the fact in front of the model, where attention can reach it. That makes the right word much more likely, and it lets the app check the answer." },
    { id: "settings", label: "This app’s settings", title: "Which settings does this app send to Claude?", body: <Settings />,
      lead: "Few: the model, a limit on the answer, sometimes an effort level, and a fixed form for the reply. Temperature is not one of them." },
    { id: "training", label: "How it learns", title: "Where do the learned numbers come from?", body: <Training />,
      lead: "From guessing the next word in a lot of text, and being corrected a little after every guess." },
    { id: "more", label: "Further training", title: "Should you train the model on your own data?", body: <MoreTraining d={d} />,
      lead: "Rarely as a first step. It suits style and format. For facts that change, a passage in the prompt is easier to update and to check." },
    { id: "limits", label: "What is not shown", title: "What can’t this layer show?", body: <Limits />,
      lead: "How Claude itself works inside. These are the gaps between the small model on these steps and the one the app uses." },
  ];
  const extra = notes(d);
  return <Walk layer="llm" steps={steps.map((s) => ({ ...s, ...extra[s.id], body: s.body ?? <Short d={d} steps={steps} /> }))} />;
}
