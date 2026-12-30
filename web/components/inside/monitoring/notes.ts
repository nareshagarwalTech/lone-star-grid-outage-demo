// What Learning mode adds to each step of "Drift and monitoring": a way to say it aloud, and likely follow-up questions.
// Numbers come from the saved replay, so they stay right when it is made again. Demo mode never shows any of this.
import { faulty, mean, ordinary, tryRule, type Overview, type RepairId } from "@/lib/insideMonitoring";
import type { WalkStep } from "../Walk";

export function notes(o: Overview): Record<string, Pick<WalkStep, "say" | "asked">> {
  const s = o.saved, q = ordinary(s), f = faulty(s), w = s.waiting, y = s.yardsticks, r = s.repair;
  const n = (v: number, d = 1) => v.toFixed(d), avg = (k: keyof typeof q[number], days = q) => mean(days.map((d) => Number(d[k])));
  const m = (id: RepairId) => r.models.find((x) => x.id === id)!, app = tryRule(s, "score", 0.2, 1), wind = tryRule(s, "wind", 1.2, 1), out = tryRule(s, "outcomes", 2, 1);
  return {
    short: {
      say: "Think of a doctor’s check-up. The facts going in are what the patient eats. The scores are what the thermometer shows. The real outages are whether the patient got ill. You look at the first two every day because they are quick, and you trust the third because it is true.",
      asked: [
        { q: "Do you monitor this model today?", a: "Partly. The app compares today’s facts and scores with training and gives advice. It does not compare predictions with later outages, because its data ends on one fixed day. For this page I replayed past days to show what that comparison would find." },
        { q: "If you could watch only one thing?", a: "Predictions against real outages, split by kind of day. It is slow, but it is the only one that says whether the model is right. While waiting for it, I would check the feeds." },
        { q: "Is this replay honest?", a: "The trees never saw these days. The calibration table was made from a sample of them, so if anything the numbers look a little too good. The page says so." },
      ],
    },
    kinds: {
      say: "Your car’s fuel use goes up. Maybe the gauge is broken. Maybe it is winter. Or maybe the engine has a fault. You would not buy a new engine because of a broken gauge. It is the same here: broken data, a different world, or different causes.",
      asked: [
        { q: "What is the difference between data drift and concept drift?", a: "Data drift: the facts look different, but the same facts still lead to the same risk. Concept drift: the same facts now lead to another risk. A drift score on the facts sees the first and not the second." },
        { q: "Give me concept drift in a utility.", a: "Stronger poles are installed, so 50 mph wind breaks fewer lines. The forecast looks the same as before, and the model now expects too many outages." },
        { q: "Then is your drift score useless for it?", a: "For the start of it, yes. Outages do feed back into facts such as “outages in the last 12 months”, but slowly. In the replay that did not move the count of shifted facts enough to notice." },
      ],
    },
    today: {
      say: `The feeder outage rate is red. I did not start a retrain. I asked what it is compared with. The records begin in December 2024, so the first year of training rows could not count a full year of outages. Against rows with a full year, the score falls from ${n(y.facts[0].all, 2)} to ${n(y.facts[0].full, 2)}. The grid did not change that much. The yardstick was short.`,
      asked: [
        { q: "So is your training data wrong?", a: "Those early rows are incomplete, and the model learned from them. The right repair is to start learning after one full year of records, or to divide by the number of days counted. That makes a new model, so it needs its own comparison." },
        { q: "The other fact stays red. Why?", a: `“${y.facts[1].label}” is ${n(y.facts[1].full, 2)} even then. It can only look back as far as the record goes, so it keeps growing. That is my explanation, and I have not proved it.` },
        { q: "Are 0.1 and 0.2 scientific limits?", a: `No, they are a habit from credit scoring. I tested them: with 1,200 lines, chance alone gave at most ${n(s.chance[1].largest, 2)}. With 150 lines it gave ${n(s.chance[0].largest, 2)}, so the same limit would ring for nothing.` },
        { q: `There are 1,200 lines. Are they 1,200 separate facts?`, a: `Not for this one. All lines on a feeder share one rate, and there are ${y.feeders} feeders. So it is closer to ${y.feeders} values, and it jumps more easily.` },
      ],
    },
    season: {
      say: "A shop that sells ice cream does not panic in November. It compares with last November. Lightning in November looks alarming against the whole year, and ordinary against last November.",
      asked: [
        { q: "Why does the app not do this?", a: "It has two years of data, so each season has one earlier example. One year is not a pattern. The app takes the simple way and marks weather as expected." },
        { q: "What does that shortcut cost?", a: "A broken wind feed is also marked as expected. I planted one, and the check missed it. The step “What it misses” shows it." },
        { q: "How would you build it?", a: "Compare each week with the same weeks of several earlier years, and check each feed against a second source. The first handles the season, the second handles faults." },
      ],
    },
    worse: {
      say: `I added up the chances. On ordinary days the model expected about ${n(avg("expected_one_table"), 0)} lines with an outage, and about ${n(avg("real"), 0)} had one. The drift score was calm the whole time, and it was right, because nothing drifted. The model was like this from the first day. So I corrected it, and now it expects about ${n(avg("expected"), 0)}. That is why I would never watch drift alone.`,
      asked: [
        { q: "How did nobody notice before?", a: "The model was right on average over the held-back rows, and not for each kind of day. The errors cancelled. I found it in this replay, and it is the strongest argument for checking results in groups." },
        { q: "What did you change?", a: "The same raw score means a lower risk on a quiet day than in a storm, and one table can only give one answer. So there are two now, and the forecast wind chooses. The trees, and every storm number in this demo, stayed the same. More wind can still never lower a chance." },
        { q: "Did it change the crews’ list?", a: "In a storm, no. On an ordinary day nothing reaches the 25% bar now, so there is no list of flagged lines. That is honest: even the riskiest line rarely fails on such a day. The map still shows which lines come first." },
        { q: "Why not use accuracy?", a: "Almost every line has no outage, so “nothing will happen” is right about 99% of the time on an ordinary day. Expected against real shows the problem at once." },
      ],
    },
    waiting: {
      say: `On the storm morning the model expected ${n(w.expected, 0)} lines with an outage. After one day only ${w.known.find((k) => k.hours === 24)!.lines} were reported, so it looked far too high. In the end there were ${w.real}, so it was too low. The same prediction looked wrong in the opposite direction, only because somebody looked too early.`,
      asked: [
        { q: "What is this problem called?", a: "Delayed labels. The label is the true answer. The time until it is complete is sometimes called the maturity window." },
        { q: "What do you do in those three days?", a: "Check the feeds, the number of flagged lines and early signs such as flickers. I would not judge the model or retrain it on answers that are not complete." },
        { q: "And if crews prevent the outage?", a: "Then a good prediction looks like a false alarm. I would record what the crew found, and leave a small random share of flagged lines unvisited only if the utility agrees that it is safe." },
      ],
    },
    missed: {
      say: `I broke my own monitoring on purpose. Wind in km/h sends crews to about ${n(avg("km_flagged", f), 0)} lines a day for nothing. The drift score noticed it only after ${app.wind} days, on the first windy one. The bad cable it never noticed. A simple comparison of forecast and measured wind shows the first fault clearly.`,
      asked: [
        { q: "Your check did badly. Why show that?", a: "Because it is what the numbers say, and it decides what to build next. A check that was never tested with a planted fault is only a hope." },
        { q: "Why does the drift score find the wind fault so late?", a: `The scores’ groups are made from training rows, each about a tenth of them. On calm days the wrong unit moves few lines to another group. Only when the wind is above about 25 mph does the wrong number look like a storm, and then many lines move at once.` },
        { q: "Would a lower limit do?", a: `A limit of 0.1 finds the wind fault after ${tryRule(s, "score", 0.1, 1).wind} days, with ${tryRule(s, "score", 0.1, 1).falseAlarms} false alarm in the replay. It still does not find the cable. You can try it in the next step.` },
        { q: "How would you find the cable without knowing where to look?", a: "Check expected against real for every group that somebody could act on, such as zone, kind of line and age. Demand a larger gap when there are more groups, because one of many will stand out by chance." },
      ],
    },
    alarms: {
      say: `A smoke alarm that rings whenever you make toast gets its battery taken out. The app’s rule had ${app.falseAlarms} false alarms in ${app.days} days, found the wind fault after ${app.wind} days, and never found the cable. The comparison of forecast and measured wind had ${wind.falseAlarms}, and found the wind fault after ${wind.wind} days. Each signal is good at one thing.`,
      asked: [
        { q: "How do you choose the limit?", a: "Look at ordinary days first, and pick a limit that rings about as often as somebody has time to look. Then plant faults and see what it finds. That is what this step does." },
        { q: "Why wait for two or three days in a row?", a: "One odd day is often chance. Waiting removes those, and costs a day or two. For a broken feed I would not wait. For slow drift I would." },
        { q: "How fast is the cable found?", a: `With an average above 2 underground lines a day, after ${out.cable} days, including the wait for the answers. But I picked that signal after I knew the fault. In real use I would expect it to take longer.` },
        { q: "Why not alarm on p-values?", a: "With thousands of rows, a tiny and harmless difference is significant. The size of a shift matters, not only whether it is there." },
      ],
    },
    repair: {
      say: `This surprised me. Five weeks after the cable went bad I retrained in several ways. The normal retrain learned nothing about it, because it keeps the newest days for the test. Learning only from new days did find the cable, but in a storm it was right for ${n(m("recent").storm_hits!, 0)} of 96 lines instead of ${n(m("keep").storm_hits!, 0)}. So a retrain is not a repair button.`,
      asked: [
        { q: "So when does a retrain help?", a: "When there are enough new examples, and the facts can describe the change. Until then, a rule made by people is faster and safer." },
        { q: "Why does the app hold back the newest days?", a: "Because testing on newer days is honest. The usual way out is to test like that first, and then train once more on all days with the same settings before release. Here even that expected too few." },
        { q: "Would you give new days more weight?", a: "Yes, I would try that next. The risk is the one you see here: the more the new days count, the more it forgets storms. So storm days need a test of their own." },
        { q: "The hits column hardly changes. Why?", a: `On an ordinary day about ${n(r.real, 0)} of 1,200 lines have an outage, so 96 picks find only a few. The difference between ${n(m("keep").hits)} and ${n(m("all_days").hits)} is small enough to be chance.` },
      ],
    },
    path: {
      say: "Alarm, data, cause, and only then training. Most teams want to jump to training. If the feed is broken, that teaches the model the broken feed. And the old model stays on file, so there is always a way back.",
      asked: [
        { q: "Why not retrain automatically every week?", a: "Here it would not help: a model almost seven months older does as well. And without a check it could learn from a broken feed. I would automate the training and the comparison, and leave the decision to a person." },
        { q: "What if the gate refuses the new model but the old one is wrong too?", a: "Then neither is good. Go back to rules and to the people who know the grid, and say openly that the scores are not reliable for that group." },
        { q: "How would you release more safely?", a: "Let the new model score in the background for some days and compare. Then use it in one zone first. This app has neither." },
        { q: "When is going back the wrong answer?", a: "When the world changed. The old model does not know about it either. Going back only repairs a mistake in the release." },
      ],
    },
    ai: {
      say: "The language model has no accuracy number of its own, so its answers are watched. A second model checks whether each claim is in the sources. The version matters most: if the provider or we change it, every old test score belongs to another model.",
      asked: [
        { q: "What if the provider changes the model silently?", a: "Use a fixed version where one is offered, record the name with each answer, and ask the same test questions on a schedule. This app records the name. It does not have the schedule." },
        { q: "The judge is also a language model. Who watches the judge?", a: "A person has to label a sample, and the judge is compared with that. The Evaluation layer is ready for it, and nobody has done it yet." },
        { q: "Is a rise in refusals good or bad?", a: "It can be either: more bad questions, or a rule that became too strict. So look at a few refused questions before changing anything." },
        { q: "Can you see quality fall after 20 answers?", a: `Only a very large fall. From 90% to 80% needs about 200 answers on each side. That is why a fixed test set is asked after each change.` },
      ],
    },
    limits: {
      say: "I would rather tell you what nobody would notice today. A wrong feed that is not blank. Predictions that miss. And nobody gets a message. The first thing I would build is a small daily job that compares predictions with real outages, by kind of day.",
      asked: [
        { q: "How much work is that job?", a: "The parts exist: scores, outages and the comparison on this page. It needs dated scores that are kept, a run each day, and a decision on who reads it. The hard part is the last one." },
        { q: "Which tools would you use?", a: "On Databricks, Lakehouse Monitoring on a table with predictions and outcomes, as in notebook 14. MLflow keeps the versions. The tool matters less than having an owner for each alarm." },
        { q: "What would you tell a client who has nothing?", a: "Start with three: did the data arrive and look right, how many lines were flagged, and how did last week’s predictions do. Add drift scores after that." },
      ],
    },
  };
}
