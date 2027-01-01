// What Learning mode adds to each step of "Cost, speed and scaling": a way to say it aloud, and hard follow-up questions.
// Every number comes from the server. Demo mode never shows any of this.
import Link from "next/link";
import { fmtNum } from "@/lib/api";
import { middle, perQuestion, pressure, usd, warm, type Overview } from "@/lib/insideCost";
import type { WalkStep } from "../Walk";
import { link } from "./shared";

/** What to open while saying the answer. */
const Show = ({ step, href, children }: { step?: string; href?: string; children: React.ReactNode }) => (
  <span className="mt-1 block text-foreground">Show it: <Link href={href ?? `/inside?layer=cost&step=${step}`} scroll={Boolean(href)} className={link}>{children}</Link></span>
);

export function notes(o: Overview): Record<string, Pick<WalkStep, "say" | "asked">> {
  const q = perQuestion(o), l = o.limits, b = o.recorded.briefing, f = o.measured.first_question, t = o.test_set, free = o.others.plans[0], standard = o.others.plans.find((p) => p.id === "standard")!;
  const word = middle(warm(o).map((x) => x.first_word_s)), route = o.recorded.questions[0].steps[1].ms / 1000;
  const crowd = o.measured.crowds[0].runs, most = crowd[crowd.length - 1], one = o.measured.crowds[2].runs, big = one[one.length - 1];
  const hundred = pressure(o, free, 100, 6, false), thousand = pressure(o, free, 1000, 6, false), used = (rows: typeof hundred, id: string) => rows.find((r) => r.id === id)!;
  const perDay = Math.floor(l.daily_usd / t.usd), throughput = Math.round(l.threads / q.seconds);
  return {
    short: {
      say: `Think of a restaurant kitchen. Finding the ingredients takes a moment, and the cooking takes the time. Here the cooking is Claude writing the answer. That is nearly all of the ${q.seconds.toFixed(0)} seconds and nearly all of the cost. So if I want it faster or cheaper, I work on what Claude writes and not on the search.`,
      asked: [
        { q: "Give me three numbers for this system.", a: <>About {q.seconds.toFixed(0)} seconds for an answer, about {word.toFixed(0)} until the first word, and one to two cents.<Show step="question">one question, step by step</Show></> },
        { q: "Follow-up: is that good?", a: <>The cost meets my target of {usd(t.target_usd, 2)}. The time does not. In the test set half the answers took over {(t.half_ms / 1000).toFixed(1)} seconds, and my target was {t.target_half_ms / 1000}. I would shorten the answers first.<Show step="first-word">the targets</Show></> },
        { q: "Did you measure this or estimate it?", a: "Both, and the page labels which is which. Single questions were recorded on the live server. Crowds were measured on a test machine. The figures for 1,000 people are worked out from those two." },
      ],
    },
    question: {
      say: "I follow one question like a parcel. Haiku reads it and says which shelf to look on. That takes about a second. The search finds the passages in about a tenth of a second. Then Sonnet writes, and that takes several seconds. A last check in code takes almost nothing.",
      asked: [
        { q: "What would you optimise first?", a: <>The length of the answer. Written tokens take most of the time, and each costs five times as much as one that is read. A search twice as fast would save a twentieth of a second.<Show step="question">the seconds and the cents</Show></> },
        { q: "Follow-up: how would you make answers shorter without making them worse?", a: "Ask for a short answer first, with details on request, and run the same test set before and after. If facts go missing, the change goes back." },
        { q: "Why not skip the first call to Claude?", a: "Often I could. Rules in code can route clear cases, and they already do when Haiku is not available. It would save about a second. The risk is a question sent to the wrong place, so I would compare both on the test questions first." },
        { q: "Follow-up: could the search start while Haiku decides?", a: "Yes. The search is cheap, so I could always run it and throw it away for a data question. But it saves only the search time, about a tenth of a second. Starting to write early would save more, and would cost money when the guess is wrong." },
        { q: "Why do more input tokens not matter much?", a: `They matter a little. A question sends about ${fmtNum(q.input)} tokens to the larger model, which is about half a cent. Sending twice as many passages would add that much again, and could distract the model.` },
      ],
    },
    "first-word": {
      say: "It is like a waiter who brings the bread. The meal is not ready any sooner, but nobody looks at an empty table. We show the words as Claude writes them, so people read while the rest arrives.",
      asked: [
        { q: "What is the difference between latency and time to first token?", a: <>Time to first token is how long the screen stays empty. Latency is how long until the answer is complete. Here they are about {word.toFixed(0)} and {q.seconds.toFixed(0)} seconds.<Show step="first-word">both for each question</Show></> },
        { q: "Follow-up: does streaming make it cheaper or faster?", a: "Neither. Claude writes the same number of tokens in the same time. Only the waiting feels shorter." },
        { q: "What is the risk of streaming?", a: "People read text before the last check has run. Here code checks the sources after the answer is complete, so the marks appear at the end. Where a wrong sentence could do harm, I would check first and show it afterwards. The briefing works that way." },
        { q: "Why look at 95 of 100 and not at the average?", a: `An average hides the slow ones. The people who complain are the slow five. For ${t.answers} answers that figure rests on one or two of them, so I read it as a hint and not as a promise.` },
        { q: "Why do your own numbers differ, six seconds here and seven and a half in the test set?", a: "Different questions, a different day, and the test set asked three at a time. That is why I show both, and use the worse one against my target." },
      ],
    },
    runs: {
      say: `A briefing is a long letter and an answer is a short note, so the letter costs more. The surprise in this recording is that Claude was not the slowest part. The server had to score ${fmtNum(b.lines_scored)} lines first, with a tenth of a processor.`,
      asked: [
        { q: "Why did the briefing take 45 seconds?", a: <>About 25 of them were our own scoring, because nobody had opened that storm since the start. About 18 were Claude writing. A second briefing for the same storm skips the scoring.<Show step="runs">the bars</Show></> },
        { q: "Follow-up: how would you fix that?", a: "Score the storms in advance, when the forecast arrives. Then no person waits for it. That is a queue and a worker, and it is on my list for production." },
        { q: "Why does an agent cost as much as a briefing when it writes less?", a: <>It calls Claude several times and sends the conversation each time. The prompt cache makes the repeated part cheap, but not free.<Show href="/inside?layer=tools&step=cost">the cost of each decision</Show></> },
        { q: "Is 4 cents for a briefing expensive?", a: "Compare it with the person who would write it. A few minutes of an engineer’s time cost far more. The better question is whether the engineer has to rewrite it, and I have no data on that yet." },
      ],
    },
    models: {
      say: "You do not send a surgeon to sort the post. Sorting goes to the small model, which costs a twentieth. Writing and judging goes to the larger one. I decide by asking what happens if it is wrong. A wrong route gives a weak answer. A wrong query gives a wrong number that looks right.",
      asked: [
        { q: "Why not use the best model for everything?", a: <>Because nobody would notice it when sorting, and everybody would wait for it. The table shows what the same question costs at each price.<Show step="models">the comparison</Show></> },
        { q: "Follow-up: then why not the cheapest for everything?", a: "It might be good enough, and I have not tested it. So I do not claim that Haiku writes worse here. The test set exists, so the comparison is one paid run away. I would switch if the scores hold." },
        { q: "How do you change a model safely?", a: "The names are settings and not code. I would run the test set with the new model, compare the scores, then give it to a small share of the users. The old name stays ready, so going back is one setting." },
        { q: "Isn’t Haiku judging Sonnet’s answers a weak check?", a: "It is a narrow task: does this passage say what this sentence says? That is easier than writing the answer. It is still not proof, and the main test set was judged by a stronger model." },
        { q: "What about hosting your own open model?", a: "You then pay for a graphics card all day, whether people ask or not. At a few hundred questions a day the calls to Claude cost a few dollars. It becomes interesting with steady high volume, or when data may not leave the company." },
      ],
    },
    saving: {
      say: "There are two different savings, and people mix them up. The answer cache is like a photocopy: same question, same page, no work. The prompt cache is like a colleague who has already read the file: you still pay for the new answer, but not for reading the file again.",
      asked: [
        { q: "What does prompt caching save you?", a: <>For ordinary questions, nothing. Only about {fmtNum(l.ask_fixed_tokens)} tokens are the same each time, too few to be stored. For the planner it saves a lot, because the conversation repeats.<Show step="saving">the same question, with and without</Show></> },
        { q: "Follow-up: then why do you show such a big saving?", a: "That is the best case: the same question with the same passages twice. I show it to explain how it works. In real use a repeated question would come from the answer cache and cost nothing at all." },
        { q: "Can the cache cost more than it saves?", a: "Yes. Storing costs a quarter more than normal reading. If nobody asks again within five minutes, that is lost. The stored run in the table was more expensive than the plain one." },
        { q: "What hit rate do you expect?", a: "I do not know, and I would not invent one. A help desk repeats itself a lot, analysts hardly do. I would measure for a week, and until then calculate with zero." },
        { q: "What is the danger of the answer cache?", a: <>An old answer, or one that another person was not allowed to see. Here everyone has the same rights. With roles, each group needs its own cache.<Show href="/inside?layer=caches">what clears it</Show></> },
      ],
    },
    start: {
      say: `The first customer of the day waits while we unlock the storeroom. The library that talks to Claude was loaded only when the first question came. On a normal computer that takes a second or two. This server has a tenth of a processor, so it took about ${route.toFixed(0)}. Now we unlock the storeroom right after opening the door.`,
      asked: [
        { q: "How did you find the cause?", a: <>I first ruled out the start-up itself, because the server had been running for over an hour. The slow step was the one that calls Claude first, and memory jumped at the same moment. Then I repeated it with a limited processor, and loaded the library early. The wait disappeared.<Show step="start">the test</Show></> },
        { q: "Follow-up: couldn’t it have been Claude or the network?", a: `Then loading the library early would not have helped. In the test it cut that step from ${f.as_it_was.first.route_s.toFixed(1)} to ${f.loaded_early.first.route_s.toFixed(1)} seconds, with the same stand-in for Claude.` },
        { q: "What does the repair cost?", a: `About ${f.loaded_early.memory_before_mb - f.as_it_was.memory_before_mb} MB from the start, and processor time in the first minute. I checked that the health check still answers then: its longest wait was ${f.loaded_early.health_s.toFixed(0)} seconds, and ${f.as_it_was.health_s.toFixed(0)} without the repair. In other runs both waited longer, up to half a minute.` },
        { q: "What is a cold start in general?", a: "Everything that happens once, before the first useful work: starting the machine, loading code, opening files, filling caches. You either do it before anyone arrives, or keep a server running all the time." },
      ],
    },
    limits: {
      say: `I set the limits like pocket money. There is an amount for one run, one for the planner’s day and one for everybody’s day. A public demo without a limit is an open wallet. The worst day costs ${usd(l.daily_usd, 2)}, unless the server restarts and forgets what it has spent.`,
      asked: [
        { q: "Two limits for a day, 2 dollars and 5 dollars. Which one counts?", a: <>Both. A planner run counts towards both. The planner stops at {usd(l.planner_daily_usd, 2)}, so it can never use up the whole {usd(l.daily_usd, 2)} that the questions need.<Show step="limits">the table</Show></> },
        { q: "Follow-up: how could someone get around them?", a: "A restart clears the count, because it is only in memory. Many addresses get around the limit for one visitor. The daily amount still holds in that case, and the limit of the Anthropic account holds in both." },
        { q: "Why not count the tokens before the call?", a: "You can count what you send. You cannot know what Claude will write, only set a maximum. A strict budget would reserve the maximum first and give back the rest. For a demo I accept going over by one call." },
        { q: "What does a user see when the budget is gone?", a: "A plain sentence that says so, and when it starts again. The maps, scores and recorded runs keep working, because they do not need Claude." },
        { q: "How would you share costs between departments?", a: "Write the team’s name on every call record, with the tokens and the cost. The app already stores tokens and cost for each run, so what is missing is the sign-in that tells me the team." },
      ],
    },
    crowd: {
      say: `Picture a shop with one cashier who works at a tenth of normal speed. The goods come quickly, but everyone has to pass the cashier. Claude can serve thousands at once. My server cannot, because each question needs a little of its processor. With ${most.people} people at once the first word took ${most.first_word_s.toFixed(0)} seconds.`,
      asked: [
        { q: "What is the bottleneck, and how do you know?", a: <>The processor. With the same code and the same memory, ten times more processor brought {most.people} people from {most.first_word_s.toFixed(1)} to {one.find((r) => r.people === most.people)!.first_word_s.toFixed(1)} seconds.<Show step="crowd">change the server size</Show></> },
        { q: "Follow-up: and when you have enough processor?", a: `Then the workers. The web framework lets ${l.threads} pieces of blocking work run at once, and a question holds one while it waits for Claude. With a full processor, ${big.people} people at once waited ${big.first_word_s.toFixed(1)} seconds for the first word.` },
        { q: "Why use threads at all, and not async?", a: "It was simpler, and it is enough for a demo. Waiting is exactly what async is good at, so for real use I would change the calls to Claude first. The database part can stay as it is." },
        { q: "Why didn’t you load-test the real server?", a: "It is one small server that visitors use, close to its memory limit. A test could have stopped it, and each question costs money. So I tested the same code with the same processor limit elsewhere, and I say so on the page." },
        { q: "Follow-up: then how much can I trust the numbers?", a: "Trust the order of the limits and the shape. Do not trust the exact seconds. One check that I have: scoring a storm needs the same processor time in both places, about two and a half seconds." },
        { q: "Are 20 people at once the same as 20 users?", a: `No. People read and think between questions. Someone who asks every ten minutes is busy for ${q.seconds.toFixed(0)} of 600 seconds. So 20 questions at the same moment correspond to about ${fmtNum(Math.round((20 * 600) / q.seconds / 100) * 100)} people.` },
      ],
    },
    scale: {
      say: "I go through the chain link by link and ask how much each one can carry. Then I look for the weakest. Here it is not technical at all. It is the five dollars. That is a decision, and I can change it in a minute. Behind it comes the processor, and that needs a larger server.",
      asked: [
        { q: "100 users tomorrow. What breaks?", a: <>The budget, after about {perDay} questions a day. At six questions an hour each they would need {fmtNum(used(hundred, "money").used)} times as much. The processor would be used to {fmtNum(used(hundred, "cpu").used * 100)}%, so it copes on average and gets slow in waves.<Show step="scale">100 people</Show></> },
        { q: "Follow-up: and 1,000?", a: <>Now the processor breaks as well. It would need {fmtNum(used(thousand, "cpu").used * 100)}% of what it has. One full processor would carry that on average. I would still take two servers, so that one can fail.<Show step="scale">1,000 people, then another server</Show></> },
        { q: "What surprises people here?", a: <>The limit for each address. A whole office often shares one, so 100 colleagues look like one very busy visitor and are stopped. Limits for people need a sign-in.<Show step="scale">tick the shared office</Show></> },
        { q: "Can you do this sum without the page?", a: `Yes. Questions per second is people times questions an hour, divided by 3,600. 1,000 people with 6 questions are 1.7 a second. Each needs about a tenth of a second of processor, so 0.17 processors. I have 0.1. Each lasts ${q.seconds.toFixed(0)} seconds, so about 10 are open at the same time.` },
        { q: "Follow-up: what is that last step called?", a: `Little’s law. The number in progress is the arrival rate times the time each one takes. It also gives the cap: ${l.threads} workers and ${q.seconds.toFixed(0)} seconds each are about ${throughput} questions a second, however large the processor is.` },
        { q: "When do you reach Anthropic’s limits?", a: `At this size, not soon. 1,000 people would use ${fmtNum(used(thousand, "claude").used * 100)}% of the smallest normal tier. The money limit of the tier would come first: $${fmtNum(o.others.claude[0].month_usd)} a month.` },
      ],
    },
    production: {
      say: "A second cashier does not help if both write in their own notebook and never compare. So the notebook comes first: a shared place for budgets, approvals and saved runs. Then I can add as many cashiers as I need. And long jobs go to a back office, so that the queue at the front keeps moving.",
      asked: [
        { q: "Why not start with Kubernetes?", a: <>Because it does not solve the first four problems. Two copies of this app would have two budgets, two sets of approvals and two caches. A managed platform can run several copies. I would take Kubernetes when the company already operates it.<Show step="production">the order</Show></> },
        { q: "Follow-up: what exactly breaks with two copies today?", a: "The approval. A briefing pauses on server A, the click arrives at server B, and B knows nothing about it. The daily budget would also count twice. So the state moves to Postgres before the second copy starts." },
        { q: "Claude returns error 429. What do you do?", a: "It means too many requests. Claude usually says how long to wait, so I wait that long and try again, with a growing and slightly random pause. Then I try a second model. If that fails too, I show the found passages and say so. Today I have one retry and the last step." },
        { q: "Follow-up: why the random part?", a: "Without it, everyone who failed together tries again together, and fails again. A small random delay spreads them out." },
        { q: "Isn’t a second model risky?", a: "Yes. It has not been tested with my prompts, and an answer that looks fine may be worse. So it has to pass the same test set beforehand, and the answer should say which model wrote it." },
        { q: "What stays in the request and what goes to a queue?", a: "Anything a person watches stays: a question that streams for some seconds. Anything longer goes to the queue: briefings, plans, scoring and judging. The page shows progress and can be closed." },
        { q: "How would you keep DuckDB?", a: "For reading and analysis it is a good fit, with one copy of the data on each server. Approvals and counters are many small writes from several servers, and that is a job for Postgres." },
      ],
    },
    month: {
      say: "I do it aloud, with round numbers. A hundred people, ten questions a day, 22 working days: 22,000 questions. At two cents each that is 440 dollars. The server is 25. The runs are small change. So the model is the bill, and the server is a rounding error.",
      asked: [
        { q: "And for 1,000 people?", a: <>Ten times the questions, so about 4,400 dollars at two cents. The server grows much less, to perhaps two of {usd(standard.usd, 0)}. Then I would look for repeated questions and a cheaper model for simple ones.<Show step="month">move the sliders</Show></> },
        { q: "Follow-up: how would you halve that?", a: "In this order. Shorter answers, because written text is most of the cost. Kept answers, if people repeat themselves. Haiku for simple questions, if it passes the test set. Work that can wait can go through Anthropic’s batch service at half price." },
        { q: "What did you leave out?", a: "People. Somebody has to look after it, review answers and update documents. In most companies that costs more than the calls to Claude. Logs, a database and network traffic come on top, but they are small here." },
        { q: "How sure are you about two cents?", a: `It is the average of ${t.answers} test questions, ${usd(t.usd, 4)}, rounded up. My ten recorded questions on another day were cheaper. Real users may paste longer texts, so I would check the real average after a week.` },
        { q: "Is it worth it?", a: "Ask what one answer replaces. If it saves a person two minutes, that is worth far more than two cents. The open question is how many answers really save those two minutes, and only users can tell me." },
      ],
    },
    unknown: {
      say: "I prefer to tell you where the numbers end. The single questions are real. The crowd is a test with a stand-in for Claude. The thousand people are arithmetic. If you gave me one more day, I would run the same test on a second server of the same size.",
      asked: [
        { q: "What is the weakest number on these pages?", a: <>The seconds in the crowd test. The processor and the network differ from the live ones. The order in which things break is much more reliable.<Show step="crowd">how it was tested</Show></> },
        { q: "Follow-up: what would change your mind?", a: "If the first word took as long on a full processor as on a tenth, then the processor would not be the cause. I tried exactly that, and it was much faster." },
        { q: "What would you monitor from the first day?", a: "Time to the first word and to the end for the slow five of 100, cost per question, share of kept answers, errors from Claude, memory, and how much of the daily budget is gone by noon. Each one needs a limit that wakes somebody up." },
      ],
    },
  };
}
