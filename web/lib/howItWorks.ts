// What each page does, for the collapsible "How this page works" panel (Learning mode) and the sidebar tooltips (both modes).
// Steps follow the Plain English / Technical switch. Interview coaching belongs in PAGE_NOTES (lib/learning.ts), not here.

export type HowStep = { title: string; plain: string; tech: string };
export type HowItWorks = {
  /** One sentence, also the sidebar tooltip, so keep it neutral: Demo mode shows it. */
  what: string;
  steps: HowStep[];
  tryIt: string;
  goodToKnow: string;
};

export const HOW_IT_WORKS: Record<string, HowItWorks> = {
  "/": {
    what: "A map of every power line segment, coloured by its chance of an outage in the next 72 hours.",
    steps: [
      { title: "Collect the facts", plain: "Each of the 1,200 segments has 26 facts: age, trees, past faults, sensors and the forecast.",
        tech: "26 point-in-time features per segment from Gold, plus the 72h forecast_* columns." },
      { title: "Score", plain: "The trained model turns those facts into a chance of an outage.",
        tech: "LightGBM champion score, then isotonic calibration gives calibrated_prob: one table for ordinary days, one for all days, chosen by the forecast gust." },
      { title: "Set the level", plain: "45% or more is Critical, 25% High, 12% Medium, and the rest Low.",
        tech: "Bands cut at 0.45, 0.25 and 0.12. Flagged means calibrated_prob ≥ 0.25." },
      { title: "Explain", plain: "For any segment, the model shows which facts raised or lowered its risk.",
        tech: "shap.TreeExplainer on the LightGBM booster, in log-odds." },
    ],
    tryIt: "Click a line on the map, or a row in the table, to open its details and reasons.",
    goodToKnow: "The map shows whichever scoring mode is active. After a storm run it shows storm scores until you return to Normal Day.",
  },
  "/data-hub": {
    what: "How raw data is cleaned in three layers, with every rejected row counted and explained.",
    steps: [
      { title: "Bronze", plain: "Data is stored exactly as it arrived, mistakes included.",
        tech: "Append-only raw payloads with ingested_at and source_system." },
      { title: "Silver", plain: "Duplicates, impossible values and unknown segments are set aside with a reason.",
        tech: "Rules write failures to silver_quarantine with a reason_code. Late and unknown-cause rows are kept and marked." },
      { title: "Gold", plain: "Clean data becomes the facts the model reads, using only what was known at the time.",
        tech: "Point-in-time features: only events strictly before date t." },
    ],
    tryIt: "Click any table name to see its first 25 rows. Rebuild hub runs all three layers again and gives the same counts.",
    goodToKnow: "The mistakes were planted on purpose, so the page can compare how many were injected with how many were caught.",
  },
  "/model-lab": {
    what: "How good the model is, tested on data it was not trained on.",
    steps: [
      { title: "Train on the past", plain: "The model learns from older dates and is tested on the newest 20%.",
        tech: "Chronological 80/20 split. The isotonic tables are fitted on the validation slice and measured on blocks of dates it has not seen." },
      { title: "Compare", plain: "It has to beat a simpler model trained on the same data.",
        tech: "LightGBM champion against a scaled logistic regression, with the same split and features." },
      { title: "Test on unseen storms", plain: "Each past storm is hidden from training, then predicted.",
        tech: "3-fold Leave-One-Storm-Out, with a 3-day buffer around the held-out storm." },
      { title: "Pick a cut-off", plain: "A lower cut-off catches more outages but sends crews to more healthy lines.",
        tech: "Threshold sweep on the population-weighted validation window." },
    ],
    tryIt: "Move the threshold slider and watch precision, recall and flagged segments change together.",
    goodToKnow: "The slider is for exploring: the app itself always flags at 25%. A retrained model does not go live by itself: compare it under Trained models, then make it active.",
  },
  "/storm": {
    what: "Score every segment for a forecast storm and turn the result into a crew patrol plan.",
    steps: [
      { title: "Load the forecast", plain: "Only the forecast is used, never the weather that actually happened.",
        tech: "Only forecast_* columns are allowed. An observed-weather column raises LeakageError." },
      { title: "Score again", plain: "The same trained model scores all 1,200 segments with the storm forecast.",
        tech: "Champion and calibrator on scenario features. Nothing is retrained." },
      { title: "Rank", plain: "Priority = chance of an outage × customers × how critical the site is.",
        tech: "calibrated_prob × customers × criticality_weight. Critical sites join from 0.10, others from 0.25." },
      { title: "Fit to crews", plain: "The list stops at what crews can cover, then nearby segments are grouped per crew.",
        tech: "Cut at crews × segments per crew, then grouped by zone and feeder." },
    ],
    tryIt: "Trigger a storm, then turn critical-load priority off and on to see hospital and water lines move.",
    goodToKnow: "Changing critical-site settings only re-orders the list. The probabilities stay the same.",
  },
  "/patrol": {
    what: "Report what a crew found and see that segment's risk recalculated straight away.",
    steps: [
      { title: "Report", plain: "Pick a segment, what the crew saw, and how serious it is.",
        tech: "POST /api/patrol/findings with a finding_type and a severity from 1 to 5." },
      { title: "Update the facts", plain: "Trees raise tree cover, damage worsens condition, and a clean check resets the days since a clean patrol.",
        tech: "Changes that segment's canopy, trim, condition or clean-patrol features." },
      { title: "Score again", plain: "The same model scores that one segment and shows before and after.",
        tech: "Single-segment rescore with a before and after TreeSHAP comparison." },
      { title: "Keep a record", plain: "The finding is saved and added to the audit log.",
        tech: "Row in gold_patrol_labels plus a PATROL_FINDING audit entry." },
    ],
    tryIt: "Select a row in the patrol plan, then report trees too close, and compare the two sets of reasons.",
    goodToKnow: "The saved findings are not used by Retrain in this demo. A production system would add them to the training data.",
  },
  "/agents": {
    what: "Two AI assistants that draft a storm briefing or a data clean-up, and wait for a person to approve.",
    steps: [
      { title: "Check the request", plain: "Forbidden requests are stopped before any draft is written.",
        tech: "Deterministic input rules, plus fast-model triage when a model is configured." },
      { title: "Gather facts", plain: "The assistant reads this system's own numbers and the company procedures.",
        tech: "Storm context or an anomaly scan from DuckDB, then hybrid search over the SOPs." },
      { title: "Draft and check", plain: "The AI writes a draft. Automatic checks can send it back to be fixed.",
        tech: "Structured output, validator and output guardrail. At most 1 retry for a briefing, 2 for the steward." },
      { title: "Wait for a person", plain: "Nothing takes effect until someone approves.",
        tech: "LangGraph interrupt() saved by SqliteSaver. Writes happen only in the later commit node." },
    ],
    tryIt: "Run Storm Briefing and follow the steps, or press the forbidden-request button to see a refusal.",
    goodToKnow: "The assistants cannot dispatch crews or switch equipment. For the clean-up assistant, press Inject bad data first or it may find nothing to fix.",
  },
  "/planner": {
    what: "An AI agent that turns a goal into a storm patrol plan, choosing its own steps, for a person to approve.",
    steps: [
      { title: "Read the goal", plain: "A safety check comes first. Then the agent writes your goal down as limits that can be checked.",
        tech: "Rules plus fast-model triage, then set_requirements: a typed schema, locked once a plan exists." },
      { title: "Choose the next step", plain: "The agent looks at what it knows so far and picks a tool: the forecast, the risk by area, the hospitals, or building a plan.",
        tech: "A LangGraph loop. The model returns tool calls, code runs them, and the results go back. No order is coded." },
      { title: "Check and change", plain: "Code checks every plan against your limits. When one fails, the agent reads why and builds another.",
        tech: "Toolbox.check works from the plan's own rows. submit_plan refuses a plan with a failed check or an invented number." },
      { title: "Wait for a person", plain: "The plan is a proposal. It is saved only if someone approves it.",
        tech: "LangGraph interrupt(). The write happens in save_plan, after the approval. No tool can dispatch." },
    ],
    tryIt: "Run Hospitals first, then Avoid high wind, and compare which tools the agent chose.",
    goodToKnow: "For a simple goal the fixed ranked list is about as good and costs nothing. The page shows the difference every time. A server restart loses plans that are waiting for approval.",
  },
  "/rag-quality": {
    what: "Scores for how well the Ask assistant finds the right text and sticks to it.",
    steps: [
      { title: "Known questions", plain: "A fixed set of questions, each with the facts a full answer needs.",
        tech: "Labelled questions with required facts and the patterns that prove a chunk holds them." },
      { title: "Score the search", plain: "The search runs again now and is scored on whether it brought those facts back.",
        tech: "Recall, precision, MRR and nDCG recomputed live. No model call." },
      { title: "Score the answers", plain: "Recorded answers were read by an AI judge, which checked them against the sources.",
        tech: "One recorded run, judged once by Claude. Not human-reviewed." },
      { title: "Watch new answers", plain: "Real Ask answers are checked in the background as they arrive.",
        tech: "One pass by the fast model. The newest 200 are kept." },
    ],
    tryIt: "Click any score to see its formula, or change the search settings and watch the search scores move.",
    goodToKnow: "The setting sliders affect this page only. The live assistant keeps its own settings.",
  },
  "/drift": {
    what: "Checks whether today's data still looks like the training data, and lets you simulate broken feeds.",
    steps: [
      { title: "Compare inputs", plain: "Each fact is compared with how it looked in the training data.",
        tech: "PSI per feature, plus a KS statistic on a 6,000-row weighted baseline sample." },
      { title: "Compare scores", plain: "The spread of risk scores is compared in the same way.",
        tech: "Score PSI on calibrated probabilities." },
      { title: "Recommend", plain: "A large shift in the risk scores recommends retraining, and a person decides. During a storm the shift is expected.",
        tech: "Recommended when the score PSI is above 0.2 outside a storm. Feature PSI above 0.2 is listed as worth watching." },
      { title: "Fail safely", plain: "If a feed breaks, a backup model takes over or the segment is left unscored.",
        tech: "No-weather model, or 40 detached segments marked UNSCORED and left out of the plan." },
    ],
    tryIt: "Kill the weather feed, look at the banner and the map, then restore it.",
    goodToKnow: "A storm shifts the weather facts by design, so red weather rows during a storm do not mean the model is broken.",
  },
  "/failures": {
    what: "Break one part of the system on purpose and see how it is noticed and fixed.",
    steps: [
      { title: "Plant a fault", plain: "A bad record, a blank feed, or a wrong reply that stands in for Claude's.",
        tech: "Data faults are written to the copy. LLM faults come from a stand-in HTTP transport behind the real Anthropic client." },
      { title: "Use a private copy", plain: "Each run gets its own copy of the data, which is thrown away afterwards.",
        tech: "An attached in-memory DuckDB database: copied tables for writes, views for the rest, scoped to one request." },
      { title: "Run it twice", plain: "Where there is a safeguard, you see the failure without it and then with it.",
        tech: "Safeguards are switched off with a context variable that only works inside the private copy." },
      { title: "Judge the ending", plain: "The result is worked out from what really happened in the run.",
        tech: "Tests run every scenario and fail if its ending no longer matches the page." },
    ],
    tryIt: "Pick The weather feed goes blank before a storm, press Make it fail, and compare the two runs.",
    goodToKnow: "Claude's replies here are written in advance, so they show what the app does with a bad reply, not how often Claude sends one. The judge test at the bottom is the exception: it calls Claude for real.",
  },
  "/audit": {
    what: "A running record of every reset, training run, scoring run, patrol finding and agent decision.",
    steps: [
      { title: "Something happens", plain: "A person, a crew, an agent or the system does something.",
        tech: "Each write path calls audit.write(kind, summary, payload, actor)." },
      { title: "It is recorded", plain: "The time, who did it and what changed are saved.",
        tech: "One row in meta.audit_log with a JSON payload." },
      { title: "It stays", plain: "Reset Demo keeps the history too.",
        tech: "The reset copies the audit rows across when it restores the baseline snapshot." },
    ],
    tryIt: "Filter by kind, then open a payload to see the full details of one event.",
    goodToKnow: "The page shows the newest 300 entries. On the hosted demo, the log goes back to its deployed copy when the server restarts or sleeps.",
  },
  "/traces": {
    what: "Follow one real question or agent run from start to finish: what went into each step and what came out.",
    steps: [
      { title: "Something runs", plain: "Someone asks a question in Ask, or runs an agent.", tech: "POST /api/assistant/ask/stream or /api/agents/{graph}/stream." },
      { title: "Every step is recorded", plain: "The app keeps what each step received, what it did and what it returned.",
        tech: "Each step's input and output, plus every LLM, SQL, search and rule call made inside it (domain/capture.py)." },
      { title: "Private details are masked", plain: "Emails, phone numbers and keys are hidden before anything is saved.", tech: "Masked, cut to size and compressed into traces.db (SQLite)." },
      { title: "You open it", plain: "Open any step to see its real values and how its numbers were worked out.", tech: "GET /api/traces/{id}." },
    ],
    tryIt: "Ask a question, then choose Full trace under the answer. Ask it again to see how short a cached run is.",
    goodToKnow: "The newest 150 runs are kept until the hosted server restarts or sleeps. The data pipeline and the risk model are not traced here.",
  },
  "/walkthrough": {
    what: "An animated tour from raw data to an approved storm plan.",
    steps: [
      { title: "Watch", plain: "Short scenes follow the data from the grid to a decision.", tech: "SVG scenes driven by one timeline. Some use live numbers from the API." },
      { title: "Explore", plain: "The AI architecture link opens every part and every path.", tech: "Zoomable component map with playable flows." },
      { title: "Look up", plain: "The Databricks tab explains each idea and whether it is built.", tech: "Concepts with a build status and the code location." },
    ],
    tryIt: "Press play, or use the arrow keys to step through the scenes.",
    goodToKnow: "The caption wording follows the Plain English / Technical setting.",
  },
  "/architecture": {
    what: "Every part of the system, every path through it, and what happens when something fails.",
    steps: [
      { title: "See the whole", plain: "The high-level map shows how data, the risk model, Claude and people fit together.", tech: "One API on Render, two Claude models, DuckDB and SQLite, with Databricks as an option." },
      { title: "Zoom in", plain: "Open a part to see what is inside it.", tech: "Seven low-level views. Each part names the code behind it, and a test checks that the code still exists." },
      { title: "Play a flow", plain: "Follow one question, storm or plan from start to finish, or watch one fail.", tech: "Steps follow the code's own order, including retries, fallbacks and the approval pause." },
    ],
    tryIt: "Play \"Someone asks a question\", then zoom into Ask and play a failure.",
    goodToKnow: "The website runs the Demo version. The Azure and AWS views are designs, not running systems.",
  },
  "/data-feeds": {
    what: "Every data source the model uses, what it adds, and how a real utility would bring it in.",
    steps: [
      { title: "A feed arrives", plain: "Each feed has its own raw table.", tech: "One or more Bronze tables per feed, as delivered." },
      { title: "It is checked", plain: "Bad rows are set aside with a reason.", tech: "Silver rules, with quarantined examples shown under Sample data." },
      { title: "It becomes facts", plain: "Clean rows are turned into facts the model can read.", tech: "Point-in-time features. The map below shows which feed supplies which." },
    ],
    tryIt: "Pick a feed, open Sample data, and follow one row from raw to model feature.",
    goodToKnow: "All rows here are synthetic. The ingestion tools describe how it could be done on each platform.",
  },
  "/training": {
    what: "Ten steps from raw records to a trained model, with live numbers.",
    steps: [
      { title: "Prepare", plain: "Decide what to predict, choose which days to learn from, and build the facts.", tech: "72h label, stratified sampling with weights, point-in-time features." },
      { title: "Learn and correct", plain: "Train the model, then adjust its scores so the percentages are honest.", tech: "LightGBM, then isotonic calibration on the validation slice." },
      { title: "Prove and use", plain: "Test it, explain it, publish it, and keep watching it.", tech: "Metrics and Leave-One-Storm-Out, TreeSHAP, registry, PSI and KS monitoring." },
    ],
    tryIt: "Click a step on the left, or use Next to go through them in order.",
    goodToKnow: "This page only explains. To train a new model, use Retrain models in Model Lab.",
  },
  "/playground": {
    what: "Change one power line's conditions and watch the real model recalculate its risk.",
    steps: [
      { title: "Start from real values", plain: "The sliders begin at this line's current facts.", tech: "Baseline frame from Gold plus the active forecast." },
      { title: "Check and score", plain: "Your values are checked, then go through the same model as everywhere else.", tech: "Quality gates → 26 features → LightGBM → isotonic calibration." },
      { title: "Explain and place", plain: "You see the reasons, and where the line would rank for crews.", tech: "TreeSHAP and the rank by probability × customers, against a capacity of 96." },
    ],
    tryIt: "Press Trim the trees, then Storm intensifies, and compare the reasons.",
    goodToKnow: "Nothing is saved. The rank here leaves out critical-site weights, so it can differ from the storm patrol plan.",
  },
  "/what-if": {
    what: "Try a made-up forecast and see how many segments would be flagged.",
    steps: [
      { title: "Set the weather", plain: "Choose wind, rain and lightning for one zone or all of them.", tech: "Overrides the three forecast features. Every other feature keeps its value." },
      { title: "Score again", plain: "The real model scores all 1,200 segments.", tech: "Same champion and calibrator as Storm Operations." },
      { title: "Compare", plain: "Results are shown next to a normal day and your crew capacity.", tech: "Baseline comes from the normal-day scores. Capacity is crews × 8." },
    ],
    tryIt: "Pick a preset, then raise the gust by 10 mph and watch the flagged count.",
    goodToKnow: "Nothing is saved, and the top list leaves out critical-site weights.",
  },
  "/agent-evals": {
    what: "How the AI agents are built, and the test each stage has to pass.",
    steps: [
      { title: "Design", plain: "Click a step to see what it does and which test guards it.", tech: "LangGraph nodes for both graphs, with the eval mapped to each." },
      { title: "Test", plain: "Every stage is scored on examples with known right answers.", tech: "Deterministic evals against golden sets, each with a pass threshold." },
      { title: "Improve", plain: "Rejected drafts and new attacks can be added as tests for later versions.", tech: "Promoted cases join the regression set and are checked each time the suite runs." },
    ],
    tryIt: "Press Run evals, then open a stage to see the cases behind its score.",
    goodToKnow: "These evals make no AI model calls. They test the rules, the search and stored drafts.",
  },
  "/ask": {
    what: "Ask a question about this app and get an answer with its sources.",
    steps: [
      { title: "Safety check", plain: "Requests for secrets or grid commands are refused.", tech: "Deterministic input guardrail, before any model call." },
      { title: "Look for a stored answer", plain: "If the same question was answered recently, that answer is reused.", tech: "Exact key first, then a semantic match confirmed by a strict detail check." },
      { title: "Find the evidence", plain: "Questions about numbers query the database. Others search the documents.", tech: "Router to text-to-SQL, or to BM25 + TF-IDF/SVD with RRF and five signals, top 6 chunks. With the switch on, Haiku picks the 6 from the best 30." },
      { title: "Write and check", plain: "Claude answers from that evidence, and every source is checked.", tech: "Citations are verified, then a fast-model judge scores the answer in the background." },
    ],
    tryIt: "Ask a question twice to see a cache miss, then a hit. Open Behind the scenes to follow each step.",
    goodToKnow: "The formulas behind the quality scores are on the RAG Quality page.",
  },
  "/inside": {
    what: "The raw data and stored values behind each layer of the app, from a file to an answer and from an outage to a score.",
    steps: [
      { title: "Choose a layer", plain: "Twenty layers in six parts: data and model, finding the right text, writing the answer, agents, trust, and running it.", tech: "Each layer reads the same tables, index, model and prompts that the app itself uses." },
      { title: "Follow one example", plain: "Each layer opens on a real record, with its values at every stage.", tech: "Chunks, 128-number vectors, BM25 and cosine ranks, SQL checks, tree paths and saved agent states." },
      { title: "Try your own", plain: "Type a sentence, a question or a query and watch what happens to it.", tech: "Read-only routes. Typed text is limited in length and not stored." },
      { title: "Switch caches off and on", plain: "Run the same question with and without each cache and compare time and cost.", tech: "Exact, semantic, search and prompt caches, kept apart for each visit, plus a KV cache in a small model of our own." },
    ],
    tryIt: "Open Caches, switch off the first two, and run the same question twice.",
    goodToKnow: "A label on each panel says whether its values are live or recorded.",
  },
};
