// Learning mode only: what to click on each page, what appears, and what to say about it.
// Not part of the Ask index (databricks/rag/app_docs.py), so it can change without a rebuild.
import type { HowStep } from "./howItWorks";

export type Click = {
  click: string; see: string; say: string;
  /** The name on the button or card in Technical view, where it differs. */
  tech?: string;
};
export type ClickScript = {
  /** The first sentence to say, before any click. */
  open: string;
  clicks: Click[];
  /** The question most likely to follow, with a short answer. */
  asked: { q: string; a: string }[];
};

export const CLICKS: Record<string, ClickScript> = {
  "/": {
    open: "A power company can't check every line before every storm. This map shows which lines are most likely to fail in the next 72 hours.",
    clicks: [
      { click: "Point at the map colours", see: "Almost every line is green on a normal day.", say: "Each line on the map is one section of power line. Green is low risk, red is critical. Today is a calm day, so nearly everything is green." },
      { click: "The first row of the Top 20 table", see: "A panel opens with the chance of an outage and the reasons.", say: "This is the riskiest line today. The model gives a percentage, and then it tells me why." },
      { click: "Point at the red and blue bars", see: "Red bars raise the risk, blue bars lower it. A longer bar matters more.", say: "I never show a score without its reasons. A crew chief can see if it is the trees, the wind or old equipment." },
    ],
    asked: [
      { q: "Are these numbers real or typed in?", a: "The data is synthetic, but every score is worked out by a real trained LightGBM model. Nothing is typed in." },
      { q: "What does 28% mean?", a: "Of 100 lines with this score, about 28 would lose power within 72 hours. A step called calibration makes the percentage honest." },
    ],
  },
  "/data-hub": {
    open: "Before the model, the data. Raw records are messy, so they pass through three layers: Bronze, Silver and Gold.",
    clicks: [
      { click: "Outage records, in Bronze", see: "The first rows open right below, exactly as they arrived.", say: "Bronze keeps the raw outage records untouched, mistakes included. If a rule was wrong, I can always start again from here." },
      { click: "Rejected rows, in Silver", see: "Rejected rows, each with a reason.", say: "Silver removes duplicates and impossible values. Bad rows are never thrown away. They are set aside with a reason." },
      { click: "Facts for scoring, in Gold", see: "One row for each power line, with the facts the model reads.", say: "Gold is what the model sees: 1,200 lines, one row each, 26 facts per line." },
      { click: "Point at Mistakes planted and caught", tech: "Point at Seeded defects vs. Silver quarantine", see: "Planted and caught counts side by side.", say: "I planted mistakes on purpose, so I can prove that the rules catch them." },
    ],
    asked: [
      { q: "Where is the data stored?", a: "In one DuckDB file on the server. All three layers are in it, as separate schemas. In production they would be Delta tables in Databricks." },
      { q: "Why keep bad rows?", a: "To find the cause and fix it. If a feed suddenly sends more bad rows, that is a problem to report, not to hide." },
    ],
  },
  "/training": {
    open: "Now the model. It starts knowing nothing, and learns from about two years of past days and outages.",
    clicks: [
      { click: "Step 1, Define the question", see: "The yes or no question the model answers.", say: "One training row is one line on one day. The answer is yes if that line had a sustained outage in the next 72 hours." },
      { click: "Step 4, Split by time", see: "Older days for learning, newer days for the test.", say: "The model learns from the past and is tested on later days it has never seen, like a student who sits an exam with new questions." },
      { click: "Step 5, Train champion vs challenger", see: "LightGBM next to a simpler model.", say: "LightGBM builds hundreds of small decision trees, one after another. Each tree corrects the mistakes of the ones before it." },
      { click: "Step 6, Calibrate probabilities", see: "Predicted chance against what really happened.", say: "The raw score is too confident, so I correct it. After that, 30% really means about 30 in 100." },
    ],
    asked: [
      { q: "Is this a pre-trained model?", a: "No. LightGBM is only the learning method. This model learned everything from this data. Claude, on the later pages, is the one that arrives already trained." },
      { q: "Why LightGBM and not deep learning?", a: "The data is a table with 26 columns, and decision trees are usually strongest there. It trains in seconds on a normal processor, and its reasons can be explained exactly." },
    ],
  },
  "/model-lab": {
    open: "A model is only useful if I can show that it works on days it has not seen.",
    clicks: [
      { click: "Point at the champion and challenger table", see: "Two models, tested on the same days.", say: "I compare LightGBM with a simple model. For the 96 lines crews can visit, both are right 92% of the time. LightGBM is better overall, 0.651 against 0.563, because its scores hold up on calm days and storm days alike." },
      { click: "Move the threshold slider", see: "Outages caught and false alarms move in opposite directions.", say: "Lower the line and we catch more outages, but crews drive to more healthy lines. This is a business choice, not a technical one." },
      { click: "Point at Leave-One-Storm-Out", see: "One row for each past storm that was hidden from training.", say: "I hide a whole storm, train without it, then predict it. That is the closest test to a new storm arriving." },
      { click: "Point at Feature importance", see: "The facts the model uses most. Forecast wind is first.", say: "Wind matters most, then how close the trees are. That matches what an engineer would expect." },
    ],
    asked: [
      { q: "Why not report accuracy?", a: "Outages are rare. A model that always says no outage would be about 98% accurate and useless. So I measure how many of the lines we send crews to really fail." },
      { q: "If the simple model is as good for the top 96, why not use it?", a: "It is a fair choice, and I say so. I kept LightGBM because its percentages are more reliable, and the 25% cut-off and the customer estimates depend on those percentages." },
      { q: "Should I press Retrain?", a: "Not in the live demo. It is heavy for the small free server. The new model would also wait for a person before it goes live." },
    ],
  },
  "/storm": {
    open: "This is the moment the system is built for. A storm is forecast, and we have limited crews.",
    clicks: [
      { click: "Point at the numbers on the three storm cards", see: "Wind, rain and lightning for each storm. The dark mark is a normal day.", say: "Each storm is a forecast. Alpha is wind and lightning, Bravo is rain, Charlie is wind without rain. The model gets these three numbers for each zone." },
      { click: "Storm Alpha, then Trigger Storm Alpha", see: "All 1,200 lines are scored again with the storm forecast.", say: "The model is the same. Only the weather forecast changed. Risky lines go from almost none to 369." },
      { click: "Point at the five numbers", see: "What crews can cover and what they can't.", say: "Twelve crews with eight lines each can check 96 lines. The other flagged lines are shown too, because hiding them would be dishonest." },
      { click: "Critical-load priority, off and on", see: "Hospital and water lines move up the list.", say: "The model's percentages don't change. This is a business rule on top: hospitals go first." },
      { click: "Any row in the patrol plan", see: "The same panel with the reasons.", say: "Every line on the crew list can be explained." },
      { click: "Back to Normal Day, when you are done", see: "Every page returns to the everyday forecast.", say: "I put it back, so that the next pages start from a normal day." },
    ],
    asked: [
      { q: "Where do the storm numbers come from?", a: "I designed three storms to test three different kinds of weather. They are not real events. In production, a weather provider's forecast would fill the same table." },
      { q: "Do you use the weather that really happened?", a: "Never. That would be cheating, because we would not have it before the storm. Only forecast columns are allowed, and a test fails if anything else gets in." },
      { q: "Why chance times customers?", a: "A 40% chance on a line with 200 homes matters more than a 90% chance on a line with 5." },
    ],
  },
  "/patrol": {
    open: "Crews are not only users of the system. What they find changes it.",
    clicks: [
      { click: "Crew found no problem", tech: "Quick Finding: No issue", see: "The risk before and after, side by side.", say: "The crew checked the line and it was fine. The risk drops straight away, because a recent clean check is one of the facts the model uses." },
      { click: "Crew found trees too close", tech: "Quick Finding: Vegetation", see: "The risk goes up and the tree facts change.", say: "Now they report trees. The facts change first, then the same model scores the line again." },
      { click: "Point at the two lists of reasons", see: "Why it was risky before, and why now.", say: "I can show exactly which reason moved." },
    ],
    asked: [
      { q: "Why does the risk sometimes barely move?", a: "When a line is already at 95% in a storm, there is little room to go up. On a line in the middle the change is clear." },
      { q: "Does the model learn from this straight away?", a: "No. The facts change at once, the model does not. Findings are saved, and in production they would join the next training." },
    ],
  },
  "/ask": {
    open: "Next, a different kind of AI. The risk model works with numbers. Here Claude answers questions in words, from our own documents.",
    clicks: [
      { click: "A suggested question about how the system works", see: "The answer appears with its sources.", say: "First we search our own documents, then Claude writes from what was found. This is called RAG, retrieval-augmented generation." },
      { click: "Behind the scenes, under the answer", see: "Each step with its time.", say: "Safety check, search, writing, then a check that each source is real." },
      { click: "A suggested question about numbers", see: "A table, and the SQL behind it.", say: "Documents can't count. So for numbers, Claude writes a database query, and code checks that it can only read." },
      { click: "The same question again", see: "The answer comes back at once, marked as cached.", say: "A repeated question costs nothing, because the answer is stored." },
    ],
    asked: [
      { q: "How do you stop it from making things up?", a: "It is told to use only the passages it was given and to name them. Code then checks that each named source exists. Quality is measured on the next page." },
      { q: "What does one answer cost?", a: "About one to two cents. There is a daily limit of $5." },
    ],
  },
  "/rag-quality": {
    open: "I don't ask you to trust those answers. I measure them.",
    clicks: [
      { click: "Recall, in the first group", see: "The formula and the numbers behind the score.", say: "Recall asks: did search find the text that holds the answer? If search misses it, no AI model can answer well." },
      { click: "Faithfulness, in the second group", see: "How many claims are backed by the sources.", say: "Faithfulness asks: did the answer stick to the sources, or add something?" },
      { click: "Point at Search missed it", see: "The questions that went wrong, and why.", say: "I keep the failures on the page, sorted by cause. If search missed the text, I fix search. If Claude left it out, I fix the prompt." },
    ],
    asked: [
      { q: "Who decides what is right?", a: "I wrote the questions and the facts each answer needs. A Claude model then judges the answers. No person has checked its verdicts yet, and the page says so." },
      { q: "Precision looks low. Is that bad?", a: "We always send six passages, also when fewer would do. Recall matters more here, because a missing fact can't be recovered." },
    ],
  },
  "/agents": {
    open: "So far AI answered questions. Here it does paperwork in several steps, but a person has the last word.",
    clicks: [
      { click: "Run Storm Briefing", see: "Each step lights up in order.", say: "It checks the request, collects the storm facts, looks up our procedures and writes a draft. The order is fixed in code." },
      { click: "Point at Waiting for your decision", tech: "Point at Approval Queue", see: "The run has stopped, with a draft to read.", say: "It stops here. Nothing is issued until a person approves. The run is saved, so it can wait." },
      { click: "Reject, or edit and approve", see: "The result appears in the activity log.", say: "I can edit it, approve it or reject it. The decision is recorded." },
      { click: "Try a forbidden request", tech: "Test Guardrail", see: "It is refused at the first step.", say: "If someone asks it to send crews, it is stopped before any draft is written." },
    ],
    asked: [
      { q: "Why LangGraph?", a: "Because of the pause. It saves the state of the run and continues from the same point after the approval." },
      { q: "Can it send crews by itself?", a: "No. It has no tool for that. The safest protection is that the power is simply not there." },
    ],
  },
  "/planner": {
    open: "The last page had fixed steps. This agent gets a goal and chooses its own steps.",
    clicks: [
      { click: "A saved run, such as 12 crews, hospitals first", see: "Each decision, one after another. It costs nothing.", say: "I give it a goal in plain words. It decides what to look at first: the forecast, the hospitals or the areas." },
      { click: "Point at Checked by code", see: "Each limit, with a tick and the number behind it.", say: "Claude does not judge its own plan. Code checks every limit. If one fails, the agent reads the reason and tries again." },
      { click: "The run with 0 crews", see: "It says that the goal can't be reached.", say: "A good agent also says no. It does not invent a plan." },
    ],
    asked: [
      { q: "Do you need an agent for this?", a: "For a simple goal, no. The page shows that the plain ranked list is about as good and free. The agent helps when the goal has several limits at once." },
      { q: "How do you stop it running forever?", a: "It has a limit on turns and on cost. If it reaches one, it stops with nothing to approve." },
    ],
  },
  "/agent-evals": {
    open: "Now that you have seen the agents, this is how they are built and how each part is tested.",
    clicks: [
      { click: "1 · How it's built, then any step", see: "What the step does and which test guards it.", say: "Only one step writes with the large Claude model. The rest are rules, search, a quick safety check and a person." },
      { click: "2 · Evals at each stage", see: "A score for each stage.", say: "I test each step by itself, so when something fails I know where." },
      { click: "3 · Feedback loop", see: "Rejected drafts and new attacks become tests.", say: "When a person rejects a draft, it can become a test. The same mistake is then caught next time." },
    ],
    asked: [
      { q: "What is the difference between a guardrail and an eval?", a: "A guardrail works during a live run and stops something bad. An eval runs before a release and measures how good the system is." },
    ],
  },
  "/failures": {
    open: "Any demo looks good when everything works. So here I break it on purpose.",
    clicks: [
      { click: "Make it fail", see: "The same fault twice: without the protection, then with it.", say: "The weather feed goes blank just before a storm. Without a check, the scores look calm. With it, every page shows a warning, so people know not to trust the scores. It still can't see the storm without a forecast." },
      { click: "The wind feed switches from mph to km/h", see: "A fault that nobody notices.", say: "This one is not caught. I show it because an honest list of gaps is worth more than a perfect demo." },
      { click: "Point at handled, flagged and not caught", see: "The count of each ending.", say: "Handled means the system dealt with it. Flagged means it warned someone. Not caught is my list of what to build next." },
    ],
    asked: [
      { q: "Does this break the live system?", a: "No. Each run uses a private copy of the data that is thrown away afterwards." },
    ],
  },
  "/drift": {
    open: "A model slowly gets out of date. This page watches for that.",
    clicks: [
      { click: "Point at Retraining monitor", see: "The advice for today, in one line.", say: "The page compares today's data with the data the model learned from. A big change means it may be time to train again." },
      { click: "Point at the feature table", see: "One row per fact, marked green, amber or red.", say: "PSI is one number for how much a fact has changed. Above 0.2 is worth a look. Weather is marked as expected, because one day never looks like two years." },
      { click: "Kill Weather Feed, then restore it", see: "A yellow banner on every page.", say: "If the weather feed fails, a second model without weather takes over. It can't see a storm coming, so the app warns people on every page." },
    ],
    asked: [
      { q: "Does drift retrain the model by itself?", a: "No. It gives advice, and a person decides. The advice follows the change in the risk scores, not the change in one fact." },
      { q: "Why is it red during a storm?", a: "A storm is supposed to move the scores. The page knows a storm is loaded and says that it is expected." },
    ],
  },
  "/audit": {
    open: "Everything you saw me do in the last minutes is here.",
    clicks: [
      { click: "Point at the newest rows", see: "Your own clicks, with the time.", say: "The storm I triggered and the crew finding I saved are both here." },
      { click: "Show, on any row", see: "The full details of that event.", say: "Every entry says who, when and what changed. Reset Demo does not delete it." },
    ],
    asked: [
      { q: "Is this good enough for an auditor?", a: "The idea is, the storage is not. The free server loses new entries when it restarts. In production this would be a protected table that nobody can edit." },
    ],
  },
  "/architecture": {
    open: "You have now seen every part. This is how they fit together.",
    clicks: [
      { click: "Someone asks a question", see: "The path of one question lights up, step by step.", say: "The question passes a safety check, then search, then Claude, then a check of the sources." },
      { click: "Data becomes a risk map", see: "The path from raw data to the map.", say: "This is the other half: data, model, score, crew plan. It works without Claude." },
      { click: "Azure, AWS, Databricks", see: "The same design on each platform.", say: "The demo runs small. In a company, each box maps to a managed service. These views are designs, not running systems." },
    ],
    asked: [
      { q: "Where does it run?", a: "The website is on Vercel and the Python server is on Render, both small. The model needs only Python and LightGBM on a normal processor, no graphics card." },
      { q: "What would you change for production?", a: "A real database, sign-in for each user, scheduled runs, and real data feeds. Inside the System shows each of these layers." },
    ],
  },
  "/walkthrough": {
    open: "If you have only five minutes, this tour tells the whole story.",
    clicks: [
      { click: "Pause, then the arrow keys", see: "One scene at a time, at your own speed.", say: "I go through it scene by scene and stop wherever you have a question." },
      { click: "Databricks concepts", see: "Each idea, and whether it is built here.", say: "This tab is honest about what is built and what is only designed." },
    ],
    asked: [{ q: "Is the animation showing live numbers?", a: "Some scenes read live numbers from the server. The rest explain the idea." }],
  },
  "/inside": {
    open: "This is for the detailed questions. Every layer can be opened to see the real data inside it.",
    clicks: [
      { click: "Outage data, the first layer", see: "One outage, followed from the raw record to the model's facts.", say: "I always follow one real example, because one row is easier to understand than a diagram." },
      { click: "The numbered steps, in order", see: "One idea per step.", say: "Each step uses only ideas from the steps before it." },
      { click: "Next layer, at the end", see: "The next part of the system.", say: "There are six parts: data and model, finding text, writing the answer, agents, trust, and running it." },
    ],
    asked: [{ q: "Are these live values?", a: "A label on each panel says whether its values are live or recorded." }],
  },
  "/data-feeds": {
    open: "These are all the sources the model learns from, and what each one adds.",
    clicks: [
      { click: "LiDAR vegetation survey", see: "What the feed is and which facts it gives the model.", say: "LiDAR is a laser survey from the air. It measures how close the trees are to the wires. It is one of the strongest facts after forecast wind." },
      { click: "Sample data", see: "Real rows from this feed, raw and cleaned.", say: "Here is one raw row, and here is what it becomes after cleaning." },
      { click: "Ingestion tools", see: "How a company would load this feed.", say: "In this demo the data is generated. In a company, this is the tool that would bring it in." },
    ],
    asked: [{ q: "What if a feed is missing?", a: "If weather is missing, a backup model without weather takes over and every page shows a warning. If a line's place on the grid is unknown, it is left unscored instead of guessed." }],
  },
  "/playground": {
    open: "This is the real model with the lid off. I change one fact and you see what happens.",
    clicks: [
      { click: "Trim the trees", see: "The chance of an outage falls, step by step.", say: "I change only the tree facts. The model runs again, and the tree reasons shrink." },
      { click: "Storm intensifies", see: "Wind becomes the main reason.", say: "Now the same line with more wind. You can see which reason grew." },
      { click: "Reset sliders", see: "The real values return.", say: "Nothing was saved, so I can try anything." },
    ],
    asked: [{ q: "Why is the rank here different from the storm plan?", a: "This page ranks by chance times customers. The storm plan also moves hospitals and water sites up." }],
  },
  "/what-if": {
    open: "Forecasts change. This page shows what a stronger or weaker storm would mean for the crews.",
    clicks: [
      { click: "Calm day, then Squall line", see: "Flagged lines jump from almost none to hundreds.", say: "The lines, the trees and the equipment are the same. Only the weather changed." },
      { click: "Move the wind slider up by 10 mph", see: "More lines are flagged, never fewer.", say: "I told the model that more wind can never lower the risk. This makes it behave sensibly." },
      { click: "Move Crews available", see: "How many flagged lines stay unchecked.", say: "This turns a forecast into a staffing question: how many more crews do we need?" },
    ],
    asked: [{ q: "Is this different from Storm Operations?", a: "It is the same model. Storm Operations uses a stored forecast and changes the whole app. Here you make up the forecast and nothing is saved." }],
  },
};

/** Steps of "How it works" that newer versions of a page have overtaken. howItWorks.ts is in the Ask index: move these there at its next rebuild. */
export const NEWER_STEPS: Record<string, Record<number, HowStep>> = {
  "/inside": { 0: { title: "Choose a layer", plain: "Twenty layers in six parts: data and model, finding the right text, writing the answer, agents, trust, and running it.",
    tech: "Each layer reads the same tables, index, model and prompts that the app itself uses." } },
  "/drift": { 2: { title: "Recommend", plain: "A large shift in the risk scores recommends retraining, and a person decides. During a storm the shift is expected.",
    tech: "Recommended when the score PSI is above 0.2 outside a storm. Feature PSI above 0.2 is listed as worth watching." } },
};
