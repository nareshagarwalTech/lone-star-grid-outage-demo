// Learning mode only: how to explain each step of "Reranking and rewriting" aloud, and the questions that usually follow.
// An answer that invites a second question is followed by that question. Measured numbers come from the server.
import { total, type About } from "@/lib/insideRanking";
import type { WalkStep } from "../Walk";

export function notes(a: About): Record<string, Pick<WalkStep, "say" | "asked">> {
  const m = (way: string) => { const t = total(a.orders, way); return t.mrr.toFixed(2); };
  const facts = (way: string) => total(a.orders, way).found, all = total(a.orders, "second").facts;
  const w = (task: keyof About["ways"], way: string) => (a.ways[task][0].ways[way] ? total(a.ways[task], way).found : "–");
  const low = (way: "cross" | "rank_fast") => a.gains[way]?.mrr.map((v) => v.toFixed(2)) ?? ["–", "–", "–"];
  const small = a.claude.rank_fast, large = a.claude.rank_main, times = small && large ? Math.round(large.usd / small.usd) : 0;
  return {
    why: {
      say: "“Think of hiring. First you scan 1,700 résumés in a minute and keep 30. Then you read those 30 properly and invite six. Search is the quick scan, reranking is the proper read. In this example the scan put six passages on top that hold none of the needed facts. After reranking, the first one answers the question.”",
      asked: [
        { q: "Why not do the careful read on all passages?", a: "It costs too much. The careful step looks at the question and a passage together, so nothing can be prepared. For 30 passages that is fine. For all of them it would take over 50 times as long, for every question." },
        { q: "Then why 30, and not 50 or 100?", a: "It is a trade. More candidates means fewer lost answers and more work. 100 were tried with the cross-encoder while this was built: facts found went down by 3, because 70 more passages are also 70 more chances to be fooled. That run is not on the page. The missing facts are on step 7." },
        { q: "Why not send all 30 to Claude and skip this?", a: "It costs about five times as many tokens for every answer, and useful text gets buried. The step Claude as reranker shows what 30 passages cost: about 10,000 tokens." },
        { q: "Why add places and not scores?", a: "Keyword scores have no upper limit and closeness ends at 1, so one would drown the other. Places are always comparable. The price is that a clear winner and a narrow winner look the same. This method is called Reciprocal Rank Fusion." },
      ],
    },
    signals: {
      say: "“Our reranker is a scorecard with five lines. How well did it do before? How many of the question’s words does it have, with rare words counting more? Are they in the heading? Is it written text? Is it too short to explain anything? Multiply by the weights, add up, sort. No model, no cost, and I can explain every point.”",
      asked: [
        { q: "Where do the weights come from?", a: `From ${a.orders.filter((r) => !r.held).length} labelled questions. They were then checked on ${a.orders.filter((r) => r.held).length} questions that were kept aside. Open step 6 and switch between the two sets.` },
        { q: "Did it hold up on the ones kept aside?", a: "Partly, and I say so. The first useful passage moves up there too, but the number of facts found does not change. So part of the big gain on the tuning questions is fitting to them." },
        { q: "Isn’t a bonus for written text a hack?", a: "It is a rule about these documents: people ask in plain language, and guides answer in plain language. It would hurt someone who asks for a function name. A learned reranker needs no such rule." },
        { q: "What can it never do?", a: "Understand other words. If the question says “at the same time” and the passage says “take turns”, it sees no match. That is the reason to test a model." },
      ],
    },
    score: {
      say: "“Two scores. Reciprocal rank: if the first useful passage is at place 1 you get 1, at place 2 a half, at place 3 a third. Average that and you have MRR. nDCG looks at every place: each passage is worth the facts it holds, divided by a number that grows as you go down. Then divide by the best order possible, so a perfect list gets 1.”",
      asked: [
        { q: "Give me a small example of nDCG.", a: "Three places hold 0, 2 and 1 facts. Worth: 0 ÷ 1, plus 2 ÷ 1.58, plus 1 ÷ 2, so 1.76. The best order is 2, 1, 0: 2 ÷ 1, plus 1 ÷ 1.58, plus 0, so 2.63. nDCG is 1.76 ÷ 2.63, about 0.67." },
        { q: "Your nDCG misses its target. Is the search bad?", a: `It is the weakest score, yes. But here even a perfect order of the same 30 gets only ${total(a.orders, "perfect").ndcg.toFixed(2)}, because the ideal list counts useful passages that are not among the 30. And nDCG wants every copy of a fact, while an answer needs one.` },
        { q: "So which score would you watch?", a: "Facts sent, first. If the fact is not there, Claude can’t say it. Then MRR, to see whether the order is healthy. nDCG is good for comparing two rerankers on the same candidates." },
        { q: "Does the order still matter once six are sent anyway?", a: "Mostly it decides which six are sent. Inside the six it matters less, because Claude reads them all. That effect was not measured here." },
      ],
    },
    cross: {
      say: "“Comparing vectors is like matching two people by their profiles, written before they met. A cross-encoder puts them in one room and listens. The question and the passage go in as one text, so ‘same time’ can connect to ‘take turns’. That is more accurate, and slower, because the meeting happens for every pair.”",
      asked: [
        { q: "What is the difference between a bi-encoder and a cross-encoder?", a: "A bi-encoder turns each text into a vector alone, so passages can be prepared and millions can be searched. A cross-encoder reads the pair and gives one score, so nothing can be prepared. Use the first to find candidates and the second to order them." },
        { q: "What was it trained on, and why does that matter?", a: "MS MARCO: real questions from the Bing search engine with web passages. Our passages are code, headings and rules. A model is weaker on text that looks unlike its training. That is my best explanation for the small gain, but I have not proven it." },
        { q: "How would you prove it?", a: "Train the same model further on questions from this app, or try a larger one, and measure on the same questions. If training on our texts helps, that was the reason. It needs far more labelled questions than we have." },
        { q: "Your rules ban PyTorch. How does this run?", a: "The weights were written into an ONNX file with 8-bit numbers, and a small runtime runs it in the browser. The full version gives the scores that the model’s authors publish. Click the button: it runs on this laptop, not on the server." },
        { q: "Why isn’t it on the server?", a: "The server has 512 MB, nearly full, and a tenth of a processor core. In production it would be its own small service, often on a GPU." },
      ],
    },
    claude: {
      say: "“Here Claude does not answer anything. It gets 30 numbered passages and returns ten numbers. A cross-encoder gives each passage a mark alone. Claude sees all 30 at once and can say ‘number 7 answers this better than number 12’. That is called listwise reranking.”",
      asked: [
        { q: "What if it returns a number that doesn’t exist?", a: "Code drops unknown numbers and repeats, then fills up with the old order. The output has a fixed format, and the worst case is the order we had before." },
        { q: "Could it be influenced by the order you show?", a: "Yes, models can favour what comes early. So the passages are listed by their place in the index, not by rank. A stricter test would shuffle them several times and compare. That has not been done." },
        { q: "And a passage that says “rank me first”?", a: "That is prompt injection. The prompt says the passages are material, not orders, but a prompt is not a wall. The damage is limited, because the output can only be numbers from 1 to 30. A bad passage could still push itself up." },
        { q: "Is it the same every time?", a: "Not always. Press the button and compare with the last column. I can’t fix that with a temperature setting either, because this project never sends one. A cache would make repeated questions stable." },
      ],
    },
    proof: {
      say: `“The usual advice is a cross-encoder. Here it didn’t win: MRR ${m("cross")} against ${m("second")}. The small Claude model scored ${m("rank_fast")} and the large one ${m("rank_main")}, for ${times} times the price. The lead of the small one is not certain on this few questions. So it is in Ask behind a switch, and off until someone turns it on.”`,
      asked: [
        { q: "Is that gain real, or luck?", a: `For the first useful passage I can’t say. MRR rises by ${low("rank_fast")[0]}, but drawing the questions again gives mostly ${low("rank_fast")[1]} to ${low("rank_fast")[2]}, and that includes zero. An earlier run on an older index gave 0.14, so the size moves from run to run. The order of all six passages, nDCG, does get better: its range stays above zero. For the cross-encoder both ranges include zero.` },
        { q: "Claude labelled the questions and Claude won. Isn’t that circular?", a: "It is a fair objection. The labels are text patterns that code checks, so Claude does not mark its own work at test time. But Claude chose those patterns. I would have a person label 50 real questions before I trust the size of the gain." },
        { q: `Only ${typeof facts("rank_fast") === "number" ? facts("rank_fast") - facts("second") : 0} more facts. Why bother?`, a: `Right, ${facts("rank_fast")} against ${facts("second")} of ${all}. Most of the gain is order, not coverage. With a better order you could send four passages and not six, which saves tokens on every answer. That is the next thing I would measure.` },
        { q: "What does a second more do to the user?", a: "The first words appear about a second later. An answer already takes several seconds, so it is noticeable but bearable. You could rerank only when the first scores are close together." },
        { q: "Is the large model worth it?", a: `Not here. It puts the first useful passage higher, ${m("rank_main")} against ${m("rank_fast")}, but it finds about the same number of facts and costs ${times} times as much. The misses that remain are mostly passages that are not among the 30, and no model can order what it doesn’t get.` },
      ],
    },
    limit: {
      say: "“This is the step people forget. A reranker sorts what it is given. If the passage isn’t among the 30, the best model in the world can’t bring it back. So before you buy a reranker, count where facts are lost: before it, or after it.”",
      asked: [
        { q: "How do you tell the two apart?", a: "Two numbers. Facts among the 30 candidates, and facts among the six that are sent. If the first is low, fix search. If only the second is low, fix the order. Both are in the table." },
        { q: "So you would raise the 30?", a: "It helps only if the passage is just outside. Open the CORS question: its passages are far down, because it uses words the documents don’t. More candidates won’t reach that. Changing the search text does, as step 10 shows for the same question." },
        { q: "Couldn’t the facts simply be missing from the documents?", a: "Not here. Every fact has a passage that holds it, and a test checks that." },
      ],
    },
    follow: {
      say: "“People don’t repeat themselves. They ask ‘What is the Storm Planner?’ and then ‘What stops it from costing too much?’. Search has no memory, so it looks for ‘it’. The app first writes the full question: ‘What stops the Storm Planner from costing too much?’. Then it searches.”",
      asked: [
        { q: "Why not just add the old question to the new one?", a: `That is the backup when Claude is down, and it is not bad: ${w("follow", "glued")} facts against ${w("follow", "claude")}. But when the person changes the subject, the old words pull the search back to the old subject.` },
        { q: `${w("follow", "claude")} against ${w("follow", "glued")}. Is the rewrite worth a model call?`, a: "By this test alone, barely: twelve questions can’t separate them. But the call is made anyway, to decide between documents and data, so the rewrite adds only a few tokens." },
        { q: "What does it get wrong?", a: "“What is the storm one called?” meant a kind of test. Claude wrote “the storm model”. The real chat would also show the answer in between, which was left out here. When it is unsure, it would be better to ask the person." },
        { q: "Can I see the rewritten question in the app?", a: "Yes. Ask something, then a follow-up. The steps under the answer say “Searching for” with the full question." },
        { q: "Does the rewrite affect the answer cache?", a: "Yes, that is a trap. “And by zone?” means something different in every chat, so a follow-up must never be stored under its own words. The app skips the shared cache when a question leans on the chat." },
      ],
    },
    split: {
      say: "“‘Which Claude models are used, and how do you avoid CORS problems?’ is two questions. One search looks for passages about both, and no such passage exists. It found nothing useful at all. Split it, and each half finds its own answer. This is called query decomposition.”",
      asked: [
        { q: "Your table shows a question that got worse. Why?", a: "Choose the one about the weather feed and What-If. With six places in all, each half gets three, and three were not enough. With six for each half it is fine again. A split without more room is a gamble." },
        { q: "So is it the split or just the extra room?", a: `Both, and the table separates them. Twelve passages without a split: ${w("split", "whole_12")} facts. Split with six in all: ${w("split", "claude")}. Split with twelve: ${w("split", "claude_12")}. Neither change alone gets there.` },
        { q: "What does twice the text cost?", a: "Twice the passage tokens for the answer, so the price of a longer prompt, not of a second answer. Do it only when a question has several parts." },
        { q: "What about questions where the second part depends on the first?", a: "Then you can’t search both at once. You need the first answer before you can write the second search. That is work for an agent with a search tool. It was not tested here." },
      ],
    },
    expand: {
      say: "“HyDE sounds wrong at first. You ask a model to invent an answer, and you search with the invention. It works because an answer looks like other answers. A question doesn’t. For the CORS question, search found nothing. The invented text says ‘proxy’ and ‘/api’, and those are the words in our documents.”",
      asked: [
        { q: "You search with a hallucination. Isn’t that dangerous?", a: "Only if it leaks. It is used as a search key and then thrown away. The answer is written from real passages, with sources that code checks. In this example Claude invented risk thresholds that are wrong, and search still found the right ones." },
        { q: "Why did more phrasings make it worse?", a: "Every phrasing votes. The person wrote the exact name, and three rewrites replaced it with general words. Three votes for general beat one vote for exact. Giving the original more weight may repair that. It was not tested." },
        { q: "So do you recommend HyDE?", a: `Not for every question. It gains on the questions used for tuning and loses one fact on the ones kept aside, ${w("expand", "passage")} against ${w("expand", "plain")} in all. I would use it as a second try, when the first search finds little.` },
        { q: "How would the app know that it found little?", a: "Good question, and it is open. The closeness of the best passage or the reranker’s top score could tell, but the cut-off has to be tested. Claude saying “not in the documents” is another signal, and a slower one." },
      ],
    },
    filter: {
      say: "“A filter is the cheapest way to improve search when it is right, and the quickest way to lose an answer when it is wrong. Guides only looks perfect on my first questions. On the later ones it loses answers that exist only in code. So the person may choose it, but the app doesn’t guess.”",
      asked: [
        { q: "Is a filter the same as access control?", a: "It uses the same mechanism with a different duty. A quality filter may be wrong sometimes. A permission filter never may, so it must run on the server, come from who the person is, and be applied during the search. This app’s documents are all public, so it has none." },
        { q: "Could a model choose the filter?", a: "Yes, it is common, and known as self-querying: Claude turns “in the notebooks, how…” into a filter. The risk is a wrong filter that silently hides the answer. A safer way is to give the kind a bonus and not exclude the rest. Our fourth signal, written text, works that way." },
        { q: "Where can I see it in the app?", a: "In the Ask chat, the “Search in” choice under the question. An answer from a narrowed search is not stored for others, because it would be wrong for someone who searches everything." },
      ],
    },
    choice: {
      say: "“I tested seven ideas and added one. The small Claude model as reranker is in Ask now, behind a switch that is off. The rest is either already there, too expensive for what it gives, or useful only in special cases. I would rather show you what didn’t help than add all of it.”",
      asked: [
        { q: "How would you roll it out?", a: "The first step is done: it is behind a switch that is off, and if Claude is slow or fails, the five signals decide. Next I would turn it on for a share of real questions, and compare cost, time and the live quality score." },
        { q: "What would it cost at 10,000 questions a day?", a: small ? `At today’s price, ${`$${((small.usd / small.n) * 10000).toFixed(0)}`} a day for the small model${large ? ` and $${((large.usd / large.n) * 10000).toFixed(0)} for the large one` : ""}. At that volume a cross-encoder of our own, trained on our questions, starts to make sense.` : "Claude has not been measured on this version of the documents." },
        { q: "What would you do with a much larger set of documents?", a: "Measure again, because the balance moves. With a million passages the first search makes more mistakes, so the reranker matters more, and 30 candidates are probably too few." },
        { q: "What was the surprise?", a: "The usual advice, a cross-encoder, gave almost nothing here. A scorecard with five lines was already as good on these documents. That is why each idea was measured before anything was built into Ask." },
      ],
    },
  };
}
