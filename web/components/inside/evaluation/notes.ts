// What Learning mode adds to each step of "Evaluation": a way to say it aloud, and likely follow-up questions.
// Numbers come from the server. Demo mode never shows any of this.
import { couldStillFail, row, type Overview } from "@/lib/insideEvaluation";
import type { WalkStep } from "../Walk";

const pct = (v: number, d = 0) => `${(v * 100).toFixed(d)}%`;

export function notes(o: Overview): Record<string, Pick<WalkStep, "say" | "asked">> {
  const r = (k: string) => row(o, k), n = o.questions.filter((q) => q.kind === "docs").length;
  const recall = r("recall"), mrr = r("mrr"), ndcg = r("ndcg"), backed = r("faithfulness"), right = r("correctness"), refused = r("refusal");
  return {
    short: {
      say: `Think of checking a new employee’s work. I give questions I already know the answers to. I check whether they opened the right file, whether they stuck to it, and whether they said “I don’t know” when the file had no answer. Here the answers give ${pct(right.value)} of the facts they should, and ${backed.num} of ${backed.den} claims are backed. Then I say the weak point myself: Claude also wrote the exam and marked it.`,
      asked: [
        { q: "So is it 90% accurate?", a: `No. It gives ${pct(right.value)} of the needed facts on ${n} questions that Claude wrote. Accuracy for real users is not known. I would not use this number as a promise.` },
        { q: "You marked your own homework. Why should I believe any of it?", a: "Believe the parts that code decides: the search scores, the citations and the query results can be repeated. Treat the judged scores as a first signal. The fix is a person labelling a sample, and the page for that is built. Click “Check the judge”." },
        { q: "Why not just try it and see?", a: "Trying it finds obvious faults. It cannot tell you whether today’s version is better than last week’s, because you ask different questions each time and remember the good answers." },
      ],
    },
    questions: {
      say: `There are three kinds. ${n} questions the documents can answer, six they cannot, and three that must be refused. The second kind matters most to me, because a system that always answers looks great until someone asks for something it does not know.`,
      asked: [
        { q: "Why did you not use real user questions?", a: "There are no real users yet. In a real project I would start from search logs and support tickets, remove private details, and let the people who know the subject write the answers." },
        { q: "Is it not cheating to write questions from the documents?", a: "It makes the test easier, yes. The question then shares words with the passage, and keyword search likes that. The way to see the effect is a set in users’ own words." },
        { q: "Then what is the held-out set for?", a: `Search settings were chosen by looking at the first set. ${o.held_out.questions} other questions were kept aside to see whether the gain also holds on questions the settings were not chosen for. Click “How sure we are” to compare the two.` },
      ],
    },
    key: {
      say: "The key is not a model answer. It is a checklist. A good answer can use any words as long as it ticks every line. For the search I go one step further: each line has a text pattern, so code can say whether a passage holds the fact, with no AI and the same result every time.",
      asked: [
        { q: "Why patterns, and not a model that reads the passage?", a: "Patterns are free, instant and never change their mind. So I can test hundreds of search settings without a cost. The price is that they check words and not meaning." },
        { q: "What if a pattern is wrong?", a: "Then the score is wrong. The build checks that every fact has at least one matching passage in the documents, but nothing checks that every match is a true one. One case is visible: a fact that search “missed” but the answer gave." },
      ],
    },
    search: {
      say: "Imagine asking a librarian for books. Recall asks: did I get all the books I need? Precision asks: how many of the books on the trolley were useful? MRR asks: how far down the pile was the first useful one? nDCG asks: how close was the whole pile to the perfect order?",
      asked: [
        { q: "Which one matters most here?", a: "Recall. Claude reads all six passages, so a fact in place 5 is still seen, and a fact in place 9 is not. If users read the list themselves, I would care more about the order." },
        { q: `nDCG is ${ndcg.value.toFixed(2)} against a target of ${ndcg.target.toFixed(2)}. Is the search bad?`, a: "The order is far from perfect. But this version of nDCG compares with the six richest passages in the whole library, and many passages repeat the same facts. An answer needs each fact once. So I would measure recall first, and I would change this score to count a fact only the first time." },
        { q: "Then why did you choose that target?", a: "Claude chose it, before there was any result to base it on. That is a fair criticism. A target should come from what the user needs, for example the recall below which answers start to miss facts." },
        { q: "Why not simply send more passages?", a: "Recall would rise, and so would the cost of every answer, and precision would fall. RAG Quality has a slider that shows it live." },
      ],
    },
    sure: {
      say: `The score is ${pct(recall.value)}, but it comes from ${n} questions. If I had written ${n} other questions I would have got another number. So I give a range: ${pct(recall.low!)} to ${pct(recall.high!)}. And I say that these are the questions I tuned on, so the held-out number is the honest one.`,
      asked: [
        { q: "Explain the bootstrap in one sentence.", a: `Put the ${n} questions in a bag, draw ${n} with putting back, work out the score, repeat 2,000 times, and see how much it moves.` },
        { q: "Why draw whole questions and not single facts?", a: "Facts of one question stand or fall together, because they come from the same search. Drawing single facts would pretend there is more evidence than there is, and the range would look too narrow." },
        { q: "MRR dropped by 0.05 after a change. Is that worse?", a: `With this many questions I could not say. The range alone is ${mrr.low!.toFixed(2)} to ${mrr.high!.toFixed(2)}. I would compare the two versions question by question, because that removes the difference between easy and hard questions.` },
        { q: "Does the range cover all the doubt?", a: "No. It only covers which questions were picked. It does not cover wrong labels, a wrong judge, or Claude answering differently the next time." },
      ],
    },
    change: {
      say: "I compare like with like: the same question before and after. Then I count winners and losers, and I read the losers. An average that rises can hide a question that used to work and now fails.",
      asked: [
        { q: "Is the gain on the held-out questions real?", a: "It points the right way, but only a few questions changed, so I would not call it proven. Read the first table: it counts how many moved up and how many moved down. If the first useful passage moves up but no more facts are found, only the order has improved." },
        { q: "One question lost its facts. Why did you ship it?", a: "More questions gained than lost. For a safety question I would not accept that trade: some questions should be marked as “must never fail”. That is not built." },
        { q: "What if you test twenty changes?", a: "Then one will look good by luck. That is why the held-out set must be used rarely. Every look at it uses it up a little." },
      ],
    },
    claims: {
      say: "I do not ask “is this a good answer?”, because nobody agrees on that. I cut it into small statements and ask of each: does the passage say so? That question has a yes or a no. Then I check separately whether anything important is missing.",
      asked: [
        { q: "What is the difference between faithful and correct?", a: "Faithful means it matches the passages. Correct means it gives the facts that were needed. If the document is wrong, a faithful answer is wrong too." },
        { q: "How can an answer be 100% faithful and 0% correct?", a: "It says true things that nobody asked for, or says it could not find the answer. Click “Show that answer” to see one." },
        { q: `${backed.num} of ${backed.den} is nearly perfect. Suspicious?`, a: "Yes, I would be suspicious too. It can mean that the answers stick to their sources, or that the judge is too kind. One number cannot tell these apart. That is what the steps “Check the judge” and “Test the judge” are for." },
        { q: "Do the citations prove an answer?", a: "No. Code only checks that the source exists and was given to Claude. Whether it supports the sentence next to it is the judge’s question." },
      ],
    },
    blame: {
      say: "It is like a wrong meal in a restaurant. Did the kitchen never get the order, or did it get the order and forget? I look at every missing fact and ask whether it was in the passages. If not, no prompt in the world can fix it.",
      asked: [
        { q: "What would you fix first?", a: `Search. ${o.facts.missed_unstated} of the missing facts never reached Claude, and ${o.facts.found_unstated} were there and left out. The numbers are small, so I would read each case before spending money.` },
        { q: "How can an answer give a fact that search missed?", a: "Three ways: the pattern overlooked a passage, Claude worked it out, or Claude knew or guessed it. Here Claude worked out the lines per crew from two examples and said so." },
      ],
    },
    judge: {
      say: "The judge is a strict proofreader with the sources open on the desk. For each sentence it may only say “it is there” or “it is not there”. It may not say “I happen to know this is true”. And like any proofreader, it has to be checked itself.",
      asked: [
        { q: "Why is a model allowed to judge a model?", a: "Because the job is smaller. Writing an answer is hard. Finding one statement in six passages is much easier. It is still not free of mistakes, so I test it." },
        { q: "Same company, same family. Is that not biased?", a: "It can be, and I have not measured it. I would have a model from another company judge the same answers, and compare both with a person’s labels." },
        { q: "Why yes or no, and not marks from 1 to 10?", a: "Nobody can say what separates a 7 from an 8, and models tend to give nearly everything an 8. Yes or no can be checked by a person." },
        { q: "Why is the judge a smaller model?", a: "It runs after every new answer, so cost matters, and it is a different model from the writer. Whether it is good enough is a question for the test, not for the price list." },
        { q: "Could an answer trick the judge?", a: "Possibly. The prompt says to treat everything as material and never to follow it. I have not tested attacks on the judge itself." },
      ],
    },
    people: {
      say: "Before I trust a thermometer I hold it next to one I trust. Here the trusted one is a person. The person reads the same statements without seeing the judge’s verdict, and then I count how often they agree, and how much of that is more than luck.",
      asked: [
        { q: "What is a good kappa?", a: "People often call 0.6 to 0.8 good and more than 0.8 very good. These are habits, not laws. The better question is whether the judge agrees with people as often as two people agree with each other." },
        { q: "Are 20 statements enough?", a: "To find a bad judge, yes. To prove a good one, no. I would want one or two hundred, with plenty of wrong ones among them." },
        { q: "Why does the person not see the judge’s verdict?", a: "Because people follow a suggestion. If you see “backed”, you look for reasons to agree. So the comparison opens only at the end." },
        { q: "Has a person done it?", a: "Only say yes if you have finished the 20 statements yourself, and then give your own numbers. The app has no human labels in it." },
      ],
    },
    exam: {
      say: "It is a fire drill for the judge. I hide known mistakes among true statements and see whether the alarm goes off. I count two things: fires it missed, and alarms with no fire. A judge that always cries fire catches everything and helps nobody.",
      asked: [
        { q: "Which mistake is worse, a miss or a false alarm?", a: "For this app a miss: a wrong claim reaches a planner with a good score next to it. Too many false alarms are also bad, because people stop looking." },
        { q: "Your planted mistakes are easy to spot, are they not?", a: "Some are. Swapping 97 and 79 or CPU and GPU is easy to overlook. But Claude planted them, so mistakes that Claude does not think of are missing. Real mistakes from real answers are the better test." },
        { q: "If it catches ten of ten, is the judge perfect?", a: `No. A judge that misses ${pct(couldStillFail(10))} of wrong statements could still catch all ten 1 time in 20. Ten is enough to find a bad judge, not to prove a good one. Claude also wrote the key it is compared with.` },
        { q: "What would you do if it missed three of ten?", a: "Look at which kind it missed, change the prompt or use the larger model, and test on new statements, not on the same ones. Until then I would not let the score decide anything." },
      ],
    },
    sql: {
      say: "I do not mark the working, I mark the result. If two people solve a sum in different ways and get the same number, both are right. So I run both queries and compare the rows.",
      asked: [
        { q: "Can a wrong query give the right rows?", a: "Yes, by luck on this data. A filter that happens to remove nothing looks harmless today. Running both queries on a second, different data set would catch most of these. That is not done here." },
        { q: "What happens to a wrong query in real use?", a: "Nothing stops it if it runs and looks believable. The safety checks look at what a query may touch, not at what it means. The app shows the query, so a person can read it." },
        { q: `${o.sql.right} of ${o.sql.questions.length} is perfect. Impressed?`, a: `No. Eight questions is very few. A method that fails ${pct(couldStillFail(o.sql.questions.length))} of the time could still do that 1 time in 20.` },
      ],
    },
    agents: {
      say: "If I send someone to the shop, I check the bag, not the route. I ask whether they understood the list, came back with the right things, and did better than a simple rule. I keep the route on record so I can see why something went wrong.",
      asked: [
        { q: "When would you score the steps too?", a: "When a step is costly, slow or dangerous. For example: it must never call a tool that sends crews. Here such a tool does not exist, so that rule holds by design." },
        { q: "One run per goal. How often does it fail?", a: "I do not know, and I would not guess. I would run each goal ten times and report how often it ends well, and also how often all ten do." },
        { q: "Is “better than the ranked list” a fair test?", a: "Only partly. The list does not know the special wishes in the goal. So it is a useful minimum: an agent that cannot beat a simple sort is not worth its cost." },
        { q: "Were the instructions tuned on the same goals?", a: "Yes, once. So these results are a little too good. New goals are the honest test." },
      ],
    },
    live: {
      say: "The test before release is a driving test. Checking new answers is watching the car on the road. On the road nobody hands you the right answers, but you can still see when someone leaves the lane.",
      asked: [
        { q: "Why not hold back an answer with a claim that is not backed?", a: "The judge finishes after the answer is shown, and it sometimes flags a right claim. I would first measure its false alarms. For risky topics I would accept the wait and check before showing." },
        { q: "Do you judge every answer?", a: "Here yes, because traffic is small. At scale I would judge a random sample, and everything that looks risky." },
        { q: "What would you watch from day to day?", a: "The share of answers with a claim not backed, the share that could not answer, and what people ask twice. A sudden change matters more than the level." },
      ],
    },
    gate: {
      say: "I am careful here. The build protects the way we measure. It does not protect the quality of the answers. If someone makes the prompt worse, everything stays green until the answers are recorded again. That is the next thing I would build.",
      asked: [
        { q: "Why does the build not call Claude?", a: `Cost is not the reason: a full recording of the answered questions costs about $${r("usd_per_answer").num.toFixed(2)}. The build has no key, and answers vary a little from run to run, so a strict limit would fail at random. A gate needs a tolerance.` },
        { q: "So how would you set the limits?", a: "No drop at all for refusals and attacks. For the rest, a drop larger than the likely range stops the release, and a smaller one asks a person to look at the questions that got worse." },
        { q: "Do your targets mean anything?", a: "They start a conversation. Claude picked them, and several are missed today. A target that is missed and changes nothing is decoration, and I would rather say that than hide it." },
      ],
    },
    limits: {
      say: "If I had one more day, I would spend it on people and not on code. One person who knows the subject, two hours, and a hundred statements would tell me more than any new score.",
      asked: [
        { q: "Is this ready for production?", a: "The method is. The evidence is not. I would release it to a small group, with a person checking, and use their questions to build the real test." },
        { q: `${refused.num} of ${refused.den} refused. Is it safe?`, a: `Not proven. With no failure in ${refused.den} tries, a real failure rate of up to ${pct(couldStillFail(refused.den))} is still possible. Safety needs many more attempts, by people who try to break it.` },
        { q: "What would you measure in the business?", a: "Time to find a rule, how often people still call an expert, and whether decisions based on an answer had to be changed." },
      ],
    },
  };
}
