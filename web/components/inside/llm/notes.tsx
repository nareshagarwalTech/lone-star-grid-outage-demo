// What Learning mode adds to each step of "Inside the language model": a way to say it aloud, and the hard questions with
// the follow-up to the first answer. Demo mode never shows any of this. Numbers come from the saved values.
import { fmtNum } from "@/lib/api";
import type { Saved } from "@/lib/insideLlm";
import type { WalkStep } from "../Walk";
import { Go, pct, step } from "./shared";

type Asked = NonNullable<WalkStep["asked"]>[number];
/** A question, the answer, what comes next if they push, and what to open as proof. */
function ask(q: string, a: string, then: [string, string][] = [], proof?: [string, string]): Asked {
  return { q, a: (
    <div className="space-y-2">
      <p>{a}</p>
      {then.map(([more, answer]) => <div key={more} className="border-l-2 border-violet/30 pl-3"><p className="font-medium text-foreground">If they push: “{more}”</p><p className="mt-0.5">{answer}</p></div>)}
      {proof && <p><b className="text-foreground">Show: </b><Go to={proof[0]}>{proof[1]}</Go></p>}
    </div>) };
}

export function notes(d: Saved): Record<string, Pick<WalkStep, "say" | "asked">> {
  const c = d.sources.clearance.cases, g = d.sources.gust.cases[1], size = d.prompt_size, w = d.window;
  const fits = w.runs.filter((r) => !r.cut).at(-1)!, cut = w.runs.find((r) => r.cut)!;
  return {
    short: {
      say: "Think of the word suggestions on your phone. You type a few words, and it offers the next one. A language model does the same, but it looks at the whole text and not only at the last words. It picks one, adds it, and asks itself again. To show it for real, I opened up GPT-2, a small public model. I can’t open Claude, and I don’t pretend to.",
      asked: [
        ask("Is it really just predicting the next word?", "The output is. What it needs inside to predict well is more than that. To guess the next word of a proof or a query, it helps to have learned something about proofs and queries.",
          [["So does it understand?", "I avoid that word, because we would first argue about what it means. I look at what I can test: is the answer right, is it backed by the source, and does it hold when I change the question."]], ["/inside?layer=evaluation", "how the answers are tested"]),
        ask("Why show GPT-2 when your app uses Claude?", "Because GPT-2 is open, and Claude’s insides are not public. The main parts are the same kind: tokens, attention, layers and softmax. Every value on the page says which model it came from.",
          [["How do you know Claude works like that?", "Anthropic’s glossary describes it as a model that predicts the next word from the text before it, followed by more training. The exact layers, sizes and details are not published, so I make no claim about them."]], [step("limits"), "what this layer can’t show"]),
      ],
    },
    tokens: {
      say: `Take “SEG-0702”. To us it is one name. To the model it is several pieces, because that name was never common in its training text. That matters for two reasons: we pay per token, and the model has to put the pieces back together. My example: one real prompt from Ask has ${fmtNum(size.characters)} characters. The rule of thumb says about ${fmtNum(Math.round(size.characters / 4))} tokens. Claude billed ${fmtNum(size.claude)}.`,
      asked: [
        ask("Why not use whole words, or single letters?", "Whole words would need an endless list, and a new word would have no entry. Single letters would make every text several times longer. Pieces are the middle way: common words stay whole, and anything can be spelled from smaller pieces.",
          [["How is the list made?", "For GPT-2, start with single bytes. Find the pair that appears most often side by side, make it one piece, and repeat 50,000 times. It is called byte pair encoding."]]),
        ask("Your cost estimate was wrong, then?", `It was. The estimate on the Prompt and answer step used the rule of thumb, which is ${pct(1 - Math.round(size.characters / 4) / size.claude)} too low in this example. Now it uses our own recorded calls. The costs of recorded runs are not affected, because they use the counts that Claude returns.`,
          [["How did you fix it?", "I set the rule from our own recorded prompts: one token for about 2.35 characters. Exact would be Claude’s token counting service, which costs an extra call. I would not use another company’s tokenizer, because it cuts text differently."]], ["/inside?layer=prompt", "the estimate next to the real prompt"]),
        ask("Why do models miscount letters in a word?", "They never see the letters. They see one or two pieces with a number. They can learn how a word is spelled, but they can’t look at it the way we do."),
        ask("Is this the same as the tokens in your search?", "No. Three models cut text here, each in its own way: the small embedding model used in the search experiments, GPT-2 on this page, and Claude. A token of one is not a token of another.", [], ["/inside?layer=vectors&step=make", "the embedding model’s tokens"]),
      ],
    },
    numbers: {
      say: "You can’t multiply the word “storm”. So every token gets a row of numbers, like coordinates on a map, only with 768 directions and not two. On that map “storm” ends up near “hurricane”, and nobody put it there. Then we add a second row that says “you are the fifth word”.",
      asked: [
        ask("What does one of the 768 numbers mean?", "Usually nothing that a person can name. The meaning is spread over many numbers. What you can use is the distance between two rows."),
        ask("Is this the same as the embeddings in your search?", "The idea is the same, the use is not. Here there is one row per token, and it is only the start of the calculation. A search embedding is one row for a whole passage, made by a model that was trained to put similar passages close together.",
          [["Could you use these rows for search?", "Poorly. The row of “line” is the same for a power line and a line of code. The difference only appears in the layers."]], [step("layers"), "the word “line” in four sentences"]),
        ask("How do newer models handle position?", "Many turn the question and label vectors by an angle that depends on the place. It is called rotary position embedding, or RoPE. It works with distances between words, and it can be stretched to longer texts more easily. What Claude uses is not public."),
      ],
    },
    hand: {
      say: "Imagine you walk into a library with a question. Every book has a label on its back, and content inside. You compare your question with every label, take a lot from the best match and a little from the others. Here “it” asks for a thing that can break. “Pole” has the matching label, so “it” takes about 81% from “pole”. Now the row for “it” knows what “it” is.",
      asked: [
        ask("Why three vectors? Would one not do?", "What a word looks for, what it can be found by, and what it hands over are different things. “It” looks for a noun, but it is not a noun you would want to find. With one vector, every word would mostly match itself."),
        ask("Why divide by the square root?", "With more numbers per vector, the products get larger. Then softmax gives nearly everything to one word, and learning almost stops. Dividing by the square root of the length keeps the scores in a useful range. In my example the length is 2. In GPT-2 it is 64.",
          [["Why the square root, and not the length?", "If the numbers are random with a spread of 1, the sum of 64 products has a spread of 8, which is the square root of 64."]]),
        ask("What does this cost for a long text?", "Every token is compared with every earlier one, so twice the text means about four times the comparisons. That is one reason why long prompts are slower.",
          [["But each new word is cheap?", "Yes, with the KV cache. The labels and contents of earlier words are kept, so only the new word’s question has to be compared. The price is memory for every token."]], ["/inside?layer=caches", "the KV cache switched on and off"]),
        ask("Why can’t it look ahead?", "Because it writes from left to right, and the later words don’t exist yet. In training they do exist, so they are hidden. Otherwise it would copy the answer. It is the same idea as leakage in our outage model.", [], ["/inside?layer=training&step=leakage", "leakage in the outage model"]),
      ],
    },
    attention: {
      say: "Now the real thing. Layer 5, head 12 always looks at the word just before. That is simple, and useful. Layer 8, head 9 connects “it” with “the line”. No one programmed that. But I say it openly: I looked for heads that are easy to read, and most are not.",
      asked: [
        ask("So attention explains the answer?", "No. It shows where numbers were taken from in one head. There are 144 heads and also the plain networks between them, and a high share does not prove that it mattered for the answer.",
          [["Then how would you explain an answer to a regulator?", "Not from inside the language model. I show the sources it was given, the check that they back each claim, and the person who approved. For the risk score I use SHAP, because there the contributions add up exactly to the score."]], ["/inside?layer=model", "the exact contributions for a risk score"]),
        ask("Why several heads and not one large one?", "One head gives one set of shares, so it can follow one kind of link well. With twelve, one can watch the word before, another a pronoun, another a repeated word. Each works with 64 of the 768 numbers, so the total work stays about the same."),
        ask("Why does the first word get so much?", "The shares must add up to 100%, also when a head finds nothing useful. Models learn to put the rest on the first token, where it does little harm. Researchers call it an attention sink."),
      ],
    },
    layers: {
      say: "Think of twelve editors who pass on a note. Each one changes it a little. In the first example the first guess is just the last word, “power”. After a few layers it becomes “outage”, and at the end “out”, the first piece of “outages”. In the second part, the word “line” starts the same everywhere, and then the sentence pulls it apart.",
      asked: [
        ask("What else is in a layer besides attention?", "A plain network that works on each token alone. Attention moves information between words. The network then works on it. It holds about two thirds of the weights in GPT-2’s layers, and many learned facts seem to sit there."),
        ask("How sure are you about reading the middle layers?", "Not very. The method is called the logit lens. It applies the last step early, and the model was never trained for that. I use it to show that the guess forms step by step, not to claim what a layer thinks."),
        ask("The differences for “line” look small.", "They are. In the middle, same meaning is around 0.81 to 0.86, and different meaning around 0.73 to 0.78. All of the pairs are on the right side, but four sentences are an illustration and not a test."),
        ask("Would more layers always help?", "More capacity helps when there is enough data to train it, and it costs time and money for every token. That is why this app uses a large model to write and a small one to sort and check.", [], [step("settings"), "which model does what"]),
      ],
    },
    scores: {
      say: "The model hands out points to all 50,257 tokens. Points are hard to read, so we turn them into shares. Only the distance matters. If one word is 0.3 points behind, it gets about three quarters of the share of the best one. If it is 5 points behind, it gets less than 1%.",
      asked: [
        ask("Why e to the power, and not simply divide by the sum?", "Scores can be negative, and then shares would make no sense. The exponential is always positive, keeps the order, and turns equal distances into equal ratios. It also fits the way the model is trained, where the error becomes simply the share minus the truth.", [], [step("training"), "that error by hand"]),
        ask("Is the share the model’s confidence?", "It is confidence that this word comes next, not that the statement is true. “Austin” can lose share because “the city of” could go on in many ways, and not because of doubt.",
          [["Can I use it to catch wrong answers?", "It can help as one signal, for example when the shares of a key number are spread out. As far as I know, the Claude API does not return them, so this app checks answers against their sources instead."]], [step("false"), "a false sentence in a sure tone"]),
        ask("How is this different from the probability of your outage model?", "The outage score is calibrated: we check on past storms that lines with 20% really fail about 20% of the time. A next-word share has no such check on facts. I never mix the two."),
      ],
    },
    temperature: {
      say: "Temperature is like a judge’s mood. At low temperature the favorite nearly always wins. At high temperature outsiders get a real chance. Top-p is a door: only the best words that together make up, say, 90% get in. Move the slider to 2 and draw 100 words, and you see nonsense appear.",
      asked: [
        ask("What temperature do you use?", "None. The two Claude models we use don’t accept the setting. The documentation says they run with the default of 1.0. A request with another value comes back with error 400, so the app sends none, and a test checks that.",
          [["Then how do you get stable answers?", "By narrowing what can be said: fixed passages, clear rules, a fixed form for the reply where code reads it, and a check afterwards. An answer that passed can be stored and served again."],
            ["And if I insist on the same answer twice?", "Then store the answer. The answer cache does that. Even where temperature 0 is allowed, Anthropic’s glossary says that results are not fully the same every time."]], [step("settings"), "every request and its settings"]),
        ask("Does temperature 0 stop hallucination?", "No. It picks the most likely word every time. If the most likely word is wrong, you get the same wrong answer every time. It gives you consistency, not truth.",
          [["Show me.", "For the question on clearance without a source, GPT-2’s best next word is “$”, which makes no sense. Temperature 0 would always choose it. Adding the source is what changes the best word to 10."]], [step("sources"), "the same question with a source"]),
        ask("Why would temperature 0 give different results at all?", "On large servers, requests are worked on in groups, and rounding depends on the group. When two words are almost equal, a tiny difference changes the choice, and every later word follows from it."),
        ask("Temperature and top-p together?", "Usually change one and leave the other alone. They act on the same shares, so together it is hard to tell what caused what."),
      ],
    },
    writing: {
      say: "Drag the slider and watch the sentence grow. At each stop you see the candidates and the one that was picked. Look at the first run at 0.7: it sounds like a news report, and none of it happened. Once a word is chosen it stays, so one odd choice pulls the rest along.",
      asked: [
        ask("Why does the answer appear word by word on screen?", "Because it is made that way. We show each part as soon as it is there. The total time is the same, but the reader can start with the first words and does not wait for the whole text."),
        ask("Can it correct itself?", "It can’t take a token back. It can write “that is wrong” and go on. Models such as Claude can also think first: they write a draft of their reasoning before the answer, so there is room to notice an error.",
          [["Does thinking make it true?", "It helps with hard problems. The thinking is written in the same way, one token at a time, so it can be wrong too."]]),
        ask("Why does the best word every time end in a loop?", "A repeated sentence is strong evidence that it will be repeated again. The model has learned that from text. Some randomness, a penalty for repeats, or a larger model breaks it."),
        ask("Why are output tokens more expensive than input tokens?", "The prompt can be read in one go, in parallel. The answer has to be made one token after the other, and each one needs a full pass through the model. For the current prices, use the price list.", [], ["/inside?layer=caches", "the time per word with and without the KV cache"]),
      ],
    },
    window: {
      say: `The window is a desk. Only what lies on the desk can be used. I put a rule at the start, and then more and more paper on top. At ${fmtNum(fits.tokens)} tokens it still finds the number, with ${pct(fits.p)}. ${cut.cut} tokens more, and the first line falls off the desk. Now it is ${pct(cut.p)}, and it does not tell me that anything is missing.`,
      asked: [
        ask("Claude has a million tokens. Why not send all your files?", "For cost, time and quality. Every request would pay for every token again. And Anthropic’s documentation says that recall gets worse as the text grows. Six good passages are cheaper, and easier to check.",
          [["When would you use the long window?", "When the answer needs one whole long document, such as a contract, and search would cut it apart. With prompt caching, repeated reading gets much cheaper."]], ["/inside?layer=search", "how six passages are chosen"]),
        ask("What happens in a long chat in your app?", "Only the last six messages go along, at 600 characters each. Older ones are dropped without a notice.",
          [["Isn’t that the same silent loss you just criticized?", "Yes, in small form. For short questions about the app it is good enough. For long talks I would keep a summary of the older part and say that it was shortened."]], ["/inside?layer=tools", "what the agents remember and lose"]),
        ask("What does Claude do when it is full?", "It depends on the side. If the prompt alone is too long, the request is refused with an error. If the answer reaches the end of the window, it stops and the reply gives that as the reason. GPT-2 has no such guard, so the program around it must cut the text."),
        ask("Is a fact in the middle found as well as one at the start?", "Not always. Models tend to use the start and the end better, which is known as “lost in the middle”. My example has the fact at the start and the question at the end, so it does not test that."),
      ],
    },
    false: {
      say: "I asked GPT-2 when Lone Star Grid was founded. We made that company up. Six runs, six different years, each with a nice story. It is not lying, because it has no idea what is true. It was asked for a likely sentence, and that is what a likely sentence looks like.",
      asked: [
        ask("Can hallucination be fixed?", "It can be made rarer, not removed. Better models, a source in the prompt, permission to say “I don’t know”, and a check afterwards all help. Anthropic’s guide says itself that these steps don’t remove it.",
          [["Then why would a utility use it?", "For work where a person can check the result against a source: a draft, a summary, a search. Not for the risk score, and not for a switching order. In this app those are kept away from the language model."]], ["/inside?layer=guardrails&step=tools", "what the AI is not able to do"]),
        ask("Why does it not just say that it does not know?", "A raw model has mostly read texts where the sentence goes on with an answer. “I don’t know” is rarely the likely next phrase. Later training can teach it, and in our prompt we ask for it in so many words.",
          [["Does it obey?", "Mostly. It is tested with questions whose answers are not in the files. The Evaluation layer shows the results, and how small the test is."]], ["/inside?layer=evaluation", "the test results"]),
        ask("Your source check passes. Is the answer true, then?", "No. The first check proves that the named source exists. The second, by another model, says whether the source supports the claim. If the source itself is wrong, both pass.", [], [step("sources"), "a wrong copy of the procedure"]),
      ],
    },
    sources: {
      say: `Same model, same question: how much clearance? Without the procedure, “10” gets ${pct(c[0].chances[" 10"])}. I paste the procedure above the question, and it gets ${pct(c[1].chances[" 10"])}. No training, just text in the prompt. Then I change the text to 25 feet, and the model says 25. So the source has to be right, and that is a job for people who own the documents.`,
      asked: [
        ask("So retrieval solves hallucination?", `It moves the problem. Now the right passage must be found, must be up to date, and must be read correctly. The second example shows the last one: the right procedure is there, and GPT-2 takes 40 with ${pct(g.chances[" 40"])} and 58 with ${pct(g.chances[" 58"])}.`,
          [["Would Claude make that mistake?", "I would expect it to do far better, but I have not measured this case. What I can show is the test of real answers from Ask, where a second model checks each claim."]], ["/inside?layer=evaluation", "claims checked against their sources"]),
        ask("How does the model copy a number from the prompt?", "With attention. The question contains “clearance” and “at least”, the passage contains the same words followed by “10”. Some heads look for an earlier place with the same words and take what came next. They are called induction heads."),
        ask("What if someone plants a false document?", "Then the answer is false and well cited. The defense is outside the model: who may change the files, a review before they go into the index, and a version for every index.", [], ["/inside?layer=guardrails&step=hidden", "an order hidden in a document"]),
        ask("What if the model knows better than the source?", "With a strong model the two can pull in different directions. Our prompt says to answer only from the passages. For a utility that is the right side to be on, because the local procedure counts, and not what is usual elsewhere."),
      ],
    },
    settings: {
      say: "This is the complete list. Two models: Sonnet writes, Haiku sorts and checks. A limit per answer, so that a run can’t get endlessly long. Medium effort for the planner, because it makes many calls. And no temperature, because these models don’t take it.",
      asked: [
        ask("Why two models?", "Sorting a question or judging a request is a small task that happens every time, so it should be fast and cheap. Writing an answer from six passages is harder. Each job gets the smallest model that does it well enough.",
          [["How do you know that Haiku is good enough?", "For judging requests there is a small test with attacks and honest requests. For sorting questions there is one too. Both sets are small, and Claude wrote them, so I treat them as a warning light and not as proof."]], ["/inside?layer=guardrails&step=classifier", "the test of the Claude check"]),
        ask("What does effort do, compared with temperature?", "They have nothing in common. Effort says how much work Claude puts in: how long it thinks and how much it writes. Temperature says how the next word is drawn. More effort costs more and takes longer. Temperature does not add work.",
          [["Why not always the highest effort?", "It costs more and takes longer, and easy tasks don’t get better. I would raise it for one job at a time, and only when a test shows a gain."]]),
        ask("Why is the most tokens limit 8,000 for a short query?", "Claude’s thinking counts towards it too. With a tight limit, the thinking can use it up, and the query is cut off. You pay for the tokens that are used, not for the limit."),
        ask("What if Anthropic changes the model?", "The model’s name is a setting, so a switch needs no new code. It does need the tests to run again, because the same prompt can behave differently. Fixed names mean that it does not change without us."),
      ],
    },
    training: {
      say: "Move the slider. At 0 the model knows nothing, and every word is as likely as any other. After 60 rounds it knows that “broke” comes after “storm”. All it did was guess, compare and adjust. GPT-2 does the same with 124 million numbers. The method is simple. The size makes the difference.",
      asked: [
        ask("Why does the surprise not go down to zero?", "Because the text itself is not fully predictable. After “the” there are four words that are equally common. The best possible guess is 25% for each. Going lower would mean learning it by heart from more context.",
          [["What is this number called?", "Cross-entropy loss. The outage model is trained with the same measure, for only two outcomes: outage or no outage. There it is called log loss."]], ["/inside?layer=training", "how the outage model learns"]),
        ask("Does it store the training text?", "Mostly it stores patterns. Text that appears many times can be learned word for word, and that is a real risk for private data. It is one more reason not to train on customer records."),
        ask("How does the change reach all the layers?", "The error is passed back through every layer, and each number gets its share of the blame. It is called backpropagation. My small model has only one layer of scores, so there is nothing to pass back."),
        ask("Does Claude learn from your users’ questions here?", "Not while it answers. Its numbers are fixed, and each request starts fresh. What seems like memory is text that the app sends along again. Whether a provider uses data for later training is a matter of the contract, so I would check the terms and not guess."),
      ],
    },
    more: {
      say: "Now I train the small model further, on two sentences about a drone. It learns them. But look at the old sentences: the surprise more than doubles. It forgets. If I mix the old text in, it stays. So further training is not like adding a page to a book. It changes the whole book a little.",
      asked: [
        ask("Why did you not fine-tune?", "Four reasons. The facts change, and a passage is updated in minutes. Each answer needs a source, and a trained model can’t name one. I don’t have thousands of good examples. And the Claude API does not offer it.",
          [["Is it impossible with Claude?", "Anthropic’s documentation says the API does not currently offer it, and to ask them if you are interested. Amazon Bedrock has offered it for Claude 3 Haiku, an older model. With an open model I could do it myself."],
            ["And if the API offered it tomorrow?", "I would still start with the prompt and the search, measure, and look at what is left. If the remaining errors are about form or style, and I have examples, then I would try it."]]),
        ask("When would you fine-tune?", "When the task is narrow and stable, when there are many checked examples, and when a small model could then replace a large one. For example, sorting outage notes into fixed causes."),
        ask("What is LoRA?", "A cheaper way to train further. The original numbers stay as they are, and a small set of extra numbers is trained beside them. It needs less memory, and you can take it off again. It lowers forgetting but does not rule it out. This app does not use it."),
        ask("Retrieval or fine-tuning, in one sentence?", "Retrieval changes what the model can see, fine-tuning changes how it behaves. Facts belong in the first, habits in the second.", [["Can you combine them?", "Yes. For example, train a model to answer in a fixed format from given passages, and still give it fresh passages for each question."]], [step("sources"), "what a passage changes, measured"]),
        ask("How does a raw model become an assistant?", "In two more rounds of training. First with examples of good answers. Then with feedback: people or another model compare answers, and the better kind is made more likely. The GPT-2 reply here shows what is missing without it."),
      ],
    },
    limits: {
      say: "I end with what I can’t show. I can’t see inside Claude, and neither can you. So I don’t ask anyone to trust it. I show what goes in, what comes out, and the checks in between.",
      asked: [
        ask("Isn’t it a problem to depend on a model that you can’t inspect?", "It is a risk that I manage from outside. Fixed model names, tests on our own questions, records of every run, limits on what it can do, and pages that work without it. With an open model I could look inside, but as you saw, looking inside does not yet explain an answer.",
          [["Would you prefer an open model, then?", "It depends on where the data may go, who will run the servers, and how good the answers have to be. For strict data rules or very high volume it can be the better choice. I would compare both on our own test questions."]], ["/inside?layer=checks", "what is recorded about each run"]),
        ask("What did you simplify?", "The plain network in each layer, the scaling steps between them, and most of the training. The small models on two steps use a few hand-made numbers. The GPT-2 values are real, and the script that made them is in the repository."),
        ask("What would you add next?", "A test of how often Claude picks the wrong number when a passage holds two, like 40 and 58 mph. The GPT-2 example shows that the mistake exists. It says nothing about our real rate."),
      ],
    },
  };
}
