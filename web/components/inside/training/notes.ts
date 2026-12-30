// What Learning mode adds to each step of "Model training": a way to say it aloud, and likely follow-up questions.
// Numbers come from the server, so they stay right after a retrain. Demo mode never shows any of this.
import type { WalkStep } from "../Walk";
import { TRIED, type Overview } from "@/lib/insideTraining";

const pct = (v: number, d = 1) => `${(v * 100).toFixed(d)}%`;
const num = (v: number) => v.toLocaleString("en-US");

export function notes(o: Overview): Record<string, Pick<WalkStep, "say" | "asked">> {
  const c = o.counts, t = o.results.trees, l = o.results.logistic, s = o.saved;
  const cheat = (id: string) => s.cheating.find((x) => x.id === id)!.held_back.toFixed(3);
  const rival = (id: string) => s.rivals.find((x) => x.id === id)!;
  const tried = (id: string) => s.settings.find((x) => x.id === id)!;
  const storm = t.by_day_type?.find((d) => d.name === "Storm days"), quiet = t.by_day_type?.find((d) => d.name === "Quiet days");
  const alt = s.settings.reduce((a, b) => (b.storm_mean > a.storm_mean ? b : a));
  return {
    short: {
      say: `Think of a trainee who studies ${num(c.learned)} old cases. Each case says what was known about one power line that morning, and whether it lost power in the next three days. The trainee looks for patterns, takes an exam on newer days never seen before, and only starts work when a supervisor agrees. This page follows those steps in order.`,
      asked: [
        { q: "Is this generative AI?", a: "No. It is classical machine learning on table data. The language model in this app writes text and answers questions. It never makes a risk score." },
        { q: "Why not use a neural network?", a: `There are ${num(c.rows)} rows and ${o.facts.length} columns. On tables of this size, boosted trees usually do as well or better, train in seconds on one processor, and give exact reasons for each score. I have not tested a neural network here.` },
      ],
    },
    question: {
      say: "A label is just the answer in the back of the book. For a past day we already know whether the line lost power in the next 72 hours, so we write 1 or 0 next to the facts. The model learns to guess that answer from the facts alone.",
      asked: [
        { q: "Why 72 hours?", a: "Crews need time to act, and a weather forecast is still useful three days ahead. One day would be too late to plan, and a week would rest on a poor forecast." },
        { q: "What counts as an outage?", a: "A lasting outage in the outage system’s records. Short flickers do not count as the answer. They are one of the facts, because they often come before an outage." },
        { q: "Two outages in the three days?", a: "Still 1. The model predicts whether at least one happens, not how many." },
      ],
    },
    row: {
      say: "Imagine freezing time on the morning of that day and writing down only what you could have known. Five outages in the year before: allowed. The outage two days later: not allowed, that is the answer. Every fact is counted this way, and here you can see the records it was counted from.",
      asked: [
        { q: "Why use the forecast and not the real weather for training?", a: "Because the model will only have a forecast when it is used. If it learned from measured wind, it would trust wind more than a forecast deserves." },
        { q: "What if a fact is missing?", a: "Facts without records get a fixed value, such as 25 feet of clearance when there was no survey. If the whole weather feed is missing, a spare model without weather takes over." },
        { q: "Are training and live scoring calculated the same way?", a: "Yes. The same function works out the facts for old days and for today, so the two cannot drift apart. The weather part is read from two tables: old forecasts for training, and the chosen day’s forecast for scoring." },
      ],
    },
    rare: {
      say: `Outages are rare. If I say “no outage” every time I am right ${pct(1 - c.real_rate)} of the time and useless. So we keep every outage, keep only ${pct(o.sample_rate, 0)} of the boring quiet rows, and remember that each boring row stands for ${(1 / o.sample_rate).toFixed(2)} rows.`,
      asked: [
        { q: "Why not SMOTE, or copying the rare rows?", a: "Invented in-between rows can describe lines that do not exist. A weight gives the same balance with only real rows." },
        { q: "Does a weight not spoil the probabilities?", a: "It does. With the weight, raw scores are far too high. That is why calibration comes later. The weight only helps the trees find patterns." },
        { q: "Did the extra weight for “yes” help?", a: `Not measurably. Without it the held-back score is ${tried("no_yes_weight").held_back.toFixed(3)} against ${tried("as_used").held_back.toFixed(3)}, which is within what a different seed can do.` },
        { q: "Why are the trees not given the sampling weight?", a: `That is a choice in the code. I measured the other way: ${tried("row_weights").held_back.toFixed(3)} on held-back days, better, but ${tried("row_weights").storm_mean.toFixed(3)} on storms left out, worse than ${tried("as_used").storm_mean.toFixed(3)}. So there is no clear winner.` },
      ],
    },
    split: {
      say: "You do not test a student with the questions from the homework. We learn from the older days and test on the newer ones, just as in real life, where you always predict the future. Then comes a harder exam: hide one whole storm and see if the model copes with it.",
      asked: [
        { q: "Why not a random split?", a: `Lines on the same day share the same weather. With a random split the model learns how bad a day was from some lines and is tested on others. Measured here, that lifts the score from ${cheat("past_only")} to ${cheat("same_days")} without being any better on a new day.` },
        { q: "Why leave out 3 days around a storm?", a: "An answer looks 3 days ahead, so rows just before a storm contain part of it. Dropping them stops that storm from leaking in." },
        { q: "Is there a third, untouched set?", a: "No, and that is a weakness. The held-back days both make the calibration and measure the model. With more storms I would keep the newest season for one final test." },
      ],
    },
    leakage: {
      say: `Leakage is seeing the answer before the exam. A good warning sign is a score that is too good. I added one forbidden fact, the meters’ “power lost” signals from the three days after, and the score jumped to ${cheat("gasps_after")}. It looks brilliant, and it would fail on the first real day.`,
      asked: [
        { q: "Is there any leakage left?", a: `Two known kinds. Condition, loading and canopy have no history, so old rows use today’s value. And facts go by the day something happened, not the day we heard of it: ${o.late_inspections} late pole inspections are counted too early on the current day.` },
        { q: "How would you find leakage in a real project?", a: "Look at the most important facts and ask when each value became known. Change the future and check that no fact moves. Be suspicious of any single fact that nearly solves the problem." },
      ],
    },
    tree: {
      say: "It is the game of twenty questions, with a rule for choosing the question. For every fact, try every cut and see how well it separates rows where we guessed too low from rows where we guessed too high. Take the best cut, then give each side a small correction.",
      asked: [
        { q: "What is the error, exactly?", a: "The answer minus the current guess. A row that says yes with a guess of 50% has an error of +0.5. In textbooks this is the negative gradient of the log loss." },
        { q: "What is guess × (1 − guess)?", a: "It is largest at 50% and small near 0% or 100%. So the correction is careful where the model is unsure, and it scales the step. In textbooks it is the second derivative, or hessian." },
        { q: "What does LightGBM do differently from this?", a: "It sorts values into at most 255 bins, so it tries fewer cuts, and it always splits the end with the highest gain next, instead of growing level by level. The formula for the gain is the same." },
      ],
    },
    boosting: {
      say: "The first tree makes a rough guess. The second looks only at what the first got wrong, the third at what is still wrong, and so on. Each adds a small correction. It is like editing a draft many times instead of writing one perfect version.",
      asked: [
        { q: "How is this different from a random forest?", a: "A forest grows its trees independently and averages them. Boosting grows them one after another, each on the errors of the ones before, and adds them up." },
        { q: "How do you see overfitting?", a: "Train the small model with a learning rate of 0.3. The score on rows it has seen climbs to almost 1, while the score on held-back rows peaks early and then stays lower." },
        { q: "How do you prevent it?", a: "Small steps, a minimum number of rows per end, random parts of rows and facts per tree, and fixed directions. Stopping early when the held-back score stops improving is the usual extra, and it is not used here." },
      ],
    },
    settings: {
      say: `I did not search for the best settings, and I say so. I did measure ${s.settings.length - 1} other versions. ${alt.id !== "as_used" ? `“${TRIED[alt.id]}” did at least as well, so I would test a simpler model next.` : "None did better on the storms left out."}`,
      asked: [
        { q: "How would you tune it properly?", a: "Give a search tool a range for each setting, score every try by its average on storms left out, and keep a last set of days aside that the search never sees. Then compare the winner with the model in use." },
        { q: "Why fixed directions?", a: `Trust. Nobody should see the risk fall because the wind rose. It costs almost nothing here: ${tried("as_used").held_back.toFixed(3)} with them and ${tried("no_directions").held_back.toFixed(3)} without, on held-back days.` },
        { q: "Is a gain of 0.01 real?", a: `Not on its own. Changing only the seed moves the score between ${Math.min(...s.luck.seeds.map((x) => x.held_back)).toFixed(3)} and ${Math.max(...s.luck.seeds.map((x) => x.held_back)).toFixed(3)}.` },
      ],
    },
    calibration: {
      say: "If a weather app says 30% rain on a hundred days, it should rain on about thirty of them. Our raw scores fail that test, because we made outages look common during training. So we look up what really happened to rows with a similar score, and use that rate.",
      asked: [
        { q: "Why does it matter?", a: "The app multiplies the chance by the number of customers. 10% of 200 customers is 20 people. If the chance is wrong, so is every number after it." },
        { q: "Why isotonic regression and not Platt scaling?", a: "Platt scaling fits one S-shaped curve. Isotonic regression only assumes that a higher score means a higher risk, so it follows the real shape. It needs more data, which we have." },
        { q: "Why is it separate from the model?", a: "So that the reasons can be worked out directly on the trees. For lines in the same wind, calibration keeps their order." },
        { q: "Why are there two lookups?", a: "I compared expected with real outages for each kind of day. With one lookup, ordinary days came out about twice too risky, because it is mostly shaped by storms. A second one, made from ordinary days, repaired that. The forecast wind chooses between them." },
        { q: "Is it measured fairly?", a: "Yes, for the Brier score and the bar. Each block of days is calibrated by the other blocks, so no row is judged by a lookup it helped to make." },
      ],
    },
    results: {
      say: `Start with what crews feel: they can visit 96 lines, and in the held-back storm ${pct(t.precision_at_capacity, 0)} of the lines we picked really had an outage. Say in the same breath that this is one storm, and that across three storms it was ${pct(Math.min(...o.storms.map((x) => x.precision_at_capacity)), 0)} to ${pct(Math.max(...o.storms.map((x) => x.precision_at_capacity)), 0)}. Then be open: on quiet days the model beats random picks, but most picks would still be wrong, because outages are so rare then.`,
      asked: [
        { q: "What is PR-AUC in one sentence?", a: `It is the average precision as you go down the list from the highest score. Random picks would get ${t.base_rate.toFixed(2)} here, and the model gets ${t.pr_auc.toFixed(2)}.` },
        { q: "Why not ROC-AUC?", a: `It counts all the easy “no” rows, so it looks high (${t.roc_auc.toFixed(2)}) even when a list is full of false alarms. PR-AUC looks only at the lines you would act on.` },
        { q: "Is the overall number misleading?", a: `It mixes two things: ${storm?.pr_auc.champion.toFixed(2)} on storm days and ${quiet?.pr_auc.champion.toFixed(2)} on quiet days. I always show both.` },
        { q: "How good would it be on a real grid?", a: "I cannot say. The data is invented, so these numbers prove the method, not the real performance." },
      ],
    },
    baseline: {
      say: "Always race a complicated model against a simple one. Overall the trees win clearly. But for the order of lines on one day, it is nearly a tie. I would tell a client that, because a simpler model is cheaper to run and easier to explain.",
      asked: [
        { q: "Then why keep LightGBM?", a: `The app needs a true chance, not only an order, and there it is better: a Brier score of ${t.brier_score.toFixed(4)} against ${l.brier_score.toFixed(4)}, where lower is better. It also handles effects that depend on each other without extra work.` },
        { q: "Why is it better overall if the daily order is the same?", a: `Putting all days in one list also asks which days are dangerous. The trees learn that wind matters little until it is strong, and then a lot. Overall they get ${rival("trees").held_back.toFixed(2)} against ${rival("logistic").held_back.toFixed(2)}.` },
        { q: "Is wind alone enough?", a: `No. It gets ${rival("gust").held_back.toFixed(2)}. It can tell a storm day from a quiet one, but lines in one zone share a forecast, so it cannot choose between them.` },
      ],
    },
    threshold: {
      say: "The model gives a chance, and people decide when a chance is worth a truck. A low bar finds more outages and wastes more visits. A high bar does the opposite. No setting avoids both, so it is a business decision.",
      asked: [
        { q: "Why 25% and not 50%?", a: "A missed outage usually costs more than a wasted visit, so the bar should be below 50%. The exact 25% was set by hand." },
        { q: "How would you choose it?", a: "Ask what a wasted visit costs and what a missed outage costs. If a missed outage costs four times as much as a visit, a visit pays off when the chance is above 1 in 4, which is 25%." },
        { q: "What about a hospital?", a: "Lines that feed critical sites use a lower bar of 10% in the patrol plan. The model’s score stays the same. Only the decision changes." },
      ],
    },
    reasons: {
      say: "It is like splitting a restaurant bill. Start from the average score, then show how much each fact added or took away. The parts add up to the total exactly, so nothing is hidden.",
      asked: [
        { q: "What is SHAP?", a: "A fair way to share a result among the facts that produced it, taken from game theory. For trees it can be worked out exactly and fast. That version is called TreeSHAP." },
        { q: "Is this the same as feature importance?", a: "No. Importance says what the model uses overall. This says why one line got its score today." },
        { q: "Does it show the cause of an outage?", a: "No. It shows what the model relied on. Two facts that move together, such as age and condition, can share or swap credit." },
        { q: "Why are the units not percent?", a: "Trees add points on the log-odds scale, where adding makes sense. The total becomes a percentage at the end." },
      ],
    },
    release: {
      say: "A new model is a candidate, like a new employee on trial. It has to match the current one on the same exam, and then a person says yes. If it goes wrong, the old one is still on file.",
      asked: [
        { q: "Can you reproduce a model?", a: "Yes. The rows, the settings and the seed are recorded, and training twice gave exactly the same scores." },
        { q: "Where would this live in a larger system?", a: "In a model registry such as MLflow, which keeps versions, metrics and who approved what. Here a database table and a folder do that job on a small scale." },
        { q: "Why may a new model be slightly worse?", a: "Small differences are chance. The check allows 0.005 lower PR-AUC and 0.0005 higher Brier score. More than that is refused." },
      ],
    },
    drift: {
      say: "The model learned from the past. If today stops looking like the past, its advice gets old. So we compare the two. One unusual fact is something to watch. When the scores themselves move on a normal day, it is time to retrain.",
      asked: [
        { q: "What is PSI?", a: "Cut a fact into ten groups using the training rows, then compare what share of lines falls in each group then and now. Equal shares give 0. Big moves add up." },
        { q: "Why is the wind always far out?", a: "Today has one forecast per zone, while the training rows cover two years of weather. That is expected, so the app does not raise an alarm." },
        { q: "What is better than watching drift?", a: "Checking predictions against what really happened. It is the only direct proof, but it always comes 72 hours late. Drift is the early warning." },
      ],
    },
    limits: {
      say: "I prefer to name the weak points myself. The largest one is that the data is invented. The next is that there are only three storms. None of the others is hard to fix, and each has a clear next step.",
      asked: [
        { q: "What would you do first with real data?", a: "Check when every value became known, rebuild the history of values that change, and then measure the simple model before the complicated one." },
        { q: "Why not fix these now?", a: "Changing the facts or settings gives a new model, and every number in the app would change with it. That deserves its own comparison and its own approval." },
      ],
    },
  };
}
