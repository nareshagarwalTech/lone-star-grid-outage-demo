// Learning-mode content: interview prep notes, deeper tooltip detail and the Q&A bank.
// None of this renders in Demo mode (the default), so the app stays clean when screen-sharing.

import type { ViewId } from "@/lib/aiArchitecture";
import { DATABRICKS_QA } from "./databricksQA";

/** Extra detail shown under a glossary tooltip in Learning mode, keyed by the glossary label. */
export const TIP_DETAIL: Record<string, string> = {
  "PR-AUC": "How to say it: 'Outages are about 4% of segment-days, so ROC-AUC flatters any model. PR-AUC starts at the base rate, so the lift over 0.04 is the honest measure of ranking skill.' If it drops, check label quality and drift before touching hyperparameters.",
  "ROC-AUC": "Threshold-free ranking metric. Fine for comparing models, but quote PR-AUC and Precision@capacity to operations people because they map to truck rolls.",
  "Precision@96": "This is the business KPI: crews can patrol 12 × 8 = 96 segments a day, so the only ranking that matters is the top 96. Lead with it when a client asks 'is it useful?'.",
  "Brier": "Brier mixes calibration and sharpness. Show it next to the reliability curve: a low Brier plus a diagonal curve means '30%' can be multiplied by customers to get expected impact.",
  "Calibration (reliability curve)": "Why isotonic and not CalibratedClassifierCV: isotonic is fit post hoc on a held-out time slice, and SHAP runs on the raw LightGBM booster. Wrapping the booster would break TreeExplainer.",
  "Leave-One-Storm-Out backtest": "Storms are the rare, high-stakes regime. Holding out a whole storm proves the model generalises to an unseen event, and stops leakage from neighbouring days of the same storm.",
  "Feature importance (gain)": "Gain is global and biased towards high-cardinality features. Use it for 'what does the model rely on overall', and SHAP for 'why this segment today'.",
  "Top reasons (TreeSHAP)": "TreeSHAP is exact for tree ensembles and fast (milliseconds per segment). Contributions add up to the log-odds score, so the explanation is faithful, not a surrogate.",
  "SHAP waterfall": "Start from the fleet average (base value), add each feature's push, end at this segment's score. Great for crew briefings: 'risk is high because the trim is 3 years overdue and gusts hit 60 mph'.",
  "Threshold": "Pick the threshold from crew capacity and cost of a miss, not 0.5. Walk the interviewer through the ROI slider to show the trade-off is an operations decision.",
  "Customers protected / day": "Turn model quality into money: customers protected × avoided CMI × value per customer-minute gives an ROI line for the business case.",
  "PSI": "Rule of thumb: < 0.1 stable, 0.1–0.2 watch, > 0.2 investigate or retrain. Pair with label-delay monitoring, since outage labels arrive days later.",
  "Score PSI": "Score drift is the earliest warning that inputs changed, even before labels arrive to confirm accuracy dropped.",
  "Expected customers at risk": "Probability × customers is only valid because the scores are calibrated. That is the bridge from ML output to an operations KPI.",
  "Hybrid RAG retrieval": "BM25 catches exact SOP codes and feeder IDs; TF-IDF + SVD catches paraphrases. Reciprocal Rank Fusion merges them with no score scaling, and no PyTorch dependency.",
  "Guardrails": "Two layers: a fast model screens input (prompt injection, unauthorised switching commands) and output (stays inside operational boundaries). Humans approve every write.",
};

export interface PageNote { title: string; points: string[]; say?: string }

/** Learning notes shown at the top of each screen in Learning mode, keyed by route. */
export const PAGE_NOTES: Record<string, PageNote> = {
  "/": {
    title: "Live Grid Map: what to point out",
    points: [
      "Every one of the 1,200 segments gets a calibrated 72-hour outage probability from the trained LightGBM + isotonic calibrator. Nothing on screen is simulated.",
      "Click the top segment: the drawer shows the probability, the band, and the TreeSHAP reasons. That answers 'why should I trust it?' before anyone asks.",
      "Expected customers at risk = Σ probability × customers. It is only meaningful because the probabilities are calibrated.",
    ],
    say: "This is the daily operating view: which segments are most likely to lose power in the next 72 hours, and why.",
  },
  "/data-hub": {
    title: "Data Hub: the data-engineering story",
    points: [
      "Medallion layers: Bronze lands raw feeds, Silver applies quality rules, Gold builds point-in-time features.",
      "Every seeded defect is caught and quarantined with a reason. Nothing is silently dropped, which is what auditors and regulators ask about.",
      "Point-in-time joins stop leakage: a feature for day D only uses data available on day D.",
      "On Databricks this maps to Delta tables + Delta Live Tables expectations + Unity Catalog lineage.",
      "Quarantine is the row-level cousin of Delta schema enforcement: enforcement rejects a whole write whose columns or types don't match, expectations set individual bad rows aside with a reason.",
    ],
  },
  "/model-lab": {
    title: "Model Lab: proving the model is good",
    points: [
      "Champion LightGBM vs a logistic-regression challenger. Always show a simple baseline, so the lift is visible.",
      "Lead with PR-AUC and Precision@96 (crew capacity), then the calibration curve and Brier, then the leave-one-storm-out backtest.",
      "The threshold slider turns the model into an operations decision: more flags means more recall but wasted truck rolls.",
      "If asked 'what if it underperforms?': check data quality and drift first, then labels, then features, and tune hyperparameters last.",
    ],
    say: "We judge it on ranking, calibration and unseen storms, and pick the threshold from crew capacity, not from 0.5.",
  },
  "/storm": {
    title: "Storm Operations: forecast-only scoring",
    points: [
      "Storm Alpha is scored only from the forecast issued before landfall. A leakage test proves no post-event data is used.",
      "Patrol plan = 12 crews × 8 segments ranked by probability × customers × criticality weight, so crews go where expected impact is highest.",
      "Risk vs consequence: the model only predicts the chance of failure. Hospitals, life-support, 911 and water pumps are a business rule after the model (weight ×3 to ×10, lower 10% bar, 1 reserved crew). Flip the ON/OFF switch to show the hospital line jump the queue; Storm Charlie has an 11% hospital line ranked above a 95% line.",
      "This is the moment to tie back to ROI: pre-staging crews cuts restoration time (SAIDI/CAIDI).",
    ],
  },
  "/patrol": {
    title: "Patrol Feedback: closing the loop",
    points: [
      "A crew finding is written to gold_patrol_labels and the segment is rescored live, with a before/after SHAP diff.",
      "Be precise if asked: the finding changes the segment's features and score now. The demo's retrain does not read the label table yet; in production those labels would join the training set.",
    ],
  },
  "/agents": {
    title: "Agents: AI vs agentic AI",
    points: [
      "The ML model predicts. The agents act on the prediction: draft a storm briefing grounded in SOPs, validate it, and stop for human approval.",
      "LangGraph StateGraph with a real interrupt(): the graph pauses, a human approves or edits, and only the downstream commit node writes to the database.",
      "Routing: the large model drafts and synthesises; the fast model runs guardrail and triage checks.",
    ],
  },
  "/planner": {
    title: "Storm Planner: what makes it an agent",
    points: [
      "A workflow has its steps in code. An agent chooses them. The briefing and steward assistants are workflows, and this is an agent: compare the tools used for two different goals.",
      "The model is trusted with strategy, not with facts or limits. Numbers come from tools, code counts the crews, and a plan that breaks a limit can't be submitted.",
      "Every loop needs an exit: a cap on turns, time and cost, a tool for saying 'this can't be done', and a stop button.",
      "Always compare with something simple. The ranked list is free and instant, so the agent is only worth its cost when the goal has limits the list can't express.",
      "The tools know nothing about Claude or LangGraph, so an MCP server could offer the same ones.",
    ],
    say: "I let the model decide how to reach the goal, and I let code decide whether it got there. If the agent isn't better than a sorted list, the page says so.",
  },
  "/drift": {
    title: "Drift & Resilience: running it in production",
    points: [
      "PSI and KS per feature plus score PSI tell you when the world no longer matches training.",
      "Kill the weather feed and the system falls back to a no-weather model and says DEGRADED, instead of failing or guessing.",
      "Retrain triggers: drift above threshold, a seasonal schedule, or, in production, enough new patrol labels.",
    ],
  },
  "/failures": {
    title: "Failure Scenarios: how to talk about what goes wrong",
    points: [
      "For any failure, answer four questions: where does it break, who notices, what does the user get, and what stops it next time.",
      "Say openly what is not caught. A missed search result, a valid query with the wrong formula and a unit change all look fine to the running app.",
      "Exact checks (does the source exist, is the SQL allowed) are cheap and certain. They can't tell whether an answer is true, so known-answer tests and a judge cover that.",
      "Every fallback is labelled for the user: passages instead of an answer, a template instead of a draft, DEGRADED instead of a normal score.",
    ],
    say: "I plant the fault and let the real code respond. Building this exposed gaps in my own app, such as a blank weather feed that looked like a calm day, and I fixed them.",
  },
  "/audit": {
    title: "Audit Log: governance",
    points: ["A log of every state change and agent run, with model, tokens and latency. This is the answer to 'how would a regulator review it?'."],
  },
  "/traces": {
    title: "Traces: how you would debug an AI system",
    points: [
      "Ordinary logs say a request took 8 seconds. A trace says which step took it, what that step was given and what it returned. In an AI system the usual question is 'did it get the wrong evidence, or did it misread good evidence?', and only the step inputs answer that.",
      "Read a bad answer backwards: were the claims backed, was the evidence in the prompt, did the search find the right chunk, was the question sent to the right place?",
      "Production tools do the same job: LangSmith, MLflow Tracing on Databricks, or OpenTelemetry. Here it is small and built in, so every value can be opened on the page.",
      "Traces hold prompts and user text, so they need masking, a size limit, a retention limit and access control. This demo does the first three. A real one would also restrict who can open them.",
    ],
  },
  "/architecture": {
    title: "Architecture: how to walk it",
    points: [
      "Start on the high-level map: people, web app, one API, then the AI systems, with Claude outside our own servers. Play 'Someone asks a question', then zoom into the part they ask about.",
      "Use 'Show me only' to answer one question at a time: where are the models, what are the safety checks, where does a person decide, what is stored?",
      "Play a failure in Ask or Storm Planner. Showing what goes wrong is more convincing than showing only the happy path.",
      "Mention the enterprise mapping: Databricks or Azure/AWS for the lakehouse, MLflow for registry, a scheduled job for daily scoring, an API for on-demand rescoring.",
      "Databricks end-to-end tab: sources → Auto Loader / Streaming / CDC → Bronze → Silver (expectations + quarantine) → features + MLflow scoring → Gold → BI, storm app, agents. Press 'Follow one SCADA event' and talk over it.",
      "Databricks end-to-end tab, row 8 'Compute & Spark engine': serverless by default, a job cluster with autoscale and spot workers, an interactive cluster with auto-stop, and the engine (Catalyst → AQE → Photon/Tungsten). Click each for details.",
      "Azure, AWS, Databricks tab: the Compute and Network & identity rows answer 'job clusters or serverless?' and 'how is it locked down?' (Private Link, private endpoints, SCIM groups with UC grants).",
    ],
  },
  "/walkthrough": {
    title: "Walkthrough: how to use it in an interview",
    points: [
      "Open with it when they ask 'walk me through the system'. Press Space to pause on any scene and talk; ←/→ jump scenes; F goes fullscreen.",
      "It runs about 2½ minutes at 1×. At 1.5× it fits a quick intro; pause on Storm, Patrol plan and Briefing agent, where most follow-up questions come from.",
      "Each scene has an 'Open this screen →' link so you can jump straight to the live page. ?scene=briefing deep-links to a scene.",
      "The AI architecture link opens the full diagram, for when they want to go deeper than the tour.",
      "Scene 'How Spark runs a query' covers the engine and compute questions: Catalyst's four plans, AQE, Photon vs Tungsten, driver and workers, autoscaling, spot, and serverless vs job vs interactive clusters.",
      "Databricks concepts tab: the Spark engine & compute group maps each fundamentals question (caching, data skipping, watermarks, managed vs external) to the notebook that runs it. Interview answers are on the Interview Q&A page.",
    ],
  },
  "/data-feeds": {
    title: "Data Feeds: connectivity",
    points: [
      "SCADA/ADMS stream via historians (OSIsoft PI / AVEVA) or OPC UA; OMS outage tickets via database replication or REST; AMI via the head-end MDM; GIS via nightly extracts.",
      "Each feed has a latency, a quality rule set, and a fallback if it fails.",
    ],
  },
  "/training": {
    title: "Training: what to emphasise",
    points: [
      "Label = sustained outage within 72 hours per segment-day. Train on all storm days + a weighted 15% sample of quiet days.",
      "Time-based split, monotone constraints on weather features, isotonic calibration, leave-one-storm-out backtest, TreeSHAP explanations.",
    ],
  },
  "/playground": {
    title: "Model Playground: the what-if sliders",
    points: [
      "Every slider change calls the real model: features → LightGBM raw score → isotonic → probability → SHAP. Nothing is faked.",
      "Good demo of monotonicity: more gust never lowers risk. Good demo of interactions: canopy matters more when the wind is high.",
    ],
  },
  "/what-if": {
    title: "What-If Simulator",
    points: [
      "Planners can test 'what if the forecast shifts 10 mph' before committing crews.",
      "The model is monotone in gust, rain and lightning, so more weather never lowers risk, which is a property operators expect.",
    ],
  },
  "/agent-evals": {
    title: "How the agents are evaluated",
    points: ["Each agent stage has an eval with a threshold: retrieval recall, guardrail block and false-positive rates, validator accuracy, groundedness, and a briefing rubric."],
  },
  "/rag-quality": {
    title: "RAG Quality: how to explain it",
    points: [
      "Score search and the answer separately. A wrong answer is either a search miss (the right text never reached the model) or an answer miss (it did, and the model left it out or added to it). The fix is different for each.",
      "Search scores are exact: every labelled question lists the facts it needs and the patterns that prove a chunk holds them. Answer scores need a judge, so each one carries a 'judged' badge.",
      "Faithfulness is not correctness. An answer can stick perfectly to the retrieved text and still be incomplete, because the text was incomplete.",
      "27 answerable questions is a small set: one question is worth about 4 points. Treat small gaps between settings as noise.",
      "Two loops: offline (test questions with an answer key, every score) decides what ships; online (new Ask answers, no answer key) gives faithfulness, groundedness, relevance and citation accuracy only, judged in the background by a smaller, different model.",
    ],
    say: "Our weak spot is ranking, not hallucination. Nearly every claim is backed by the documents, and when an answer falls short it is usually because search did not bring back the right passage.",
  },
  "/ask": {
    title: "Ask Lone Star Grid: a knowledge assistant over the app itself",
    points: [
      "Corpus: ~120 repo files (BUILD_SPEC, CLAUDE.md rules, READMEs, UC standards, databricks.yml, notebooks, agent, guardrail and API code, this app's explanatory content), chunked by structure so every chunk cites as [path § section].",
      "Databricks path: files → UC Volume lonestar_docs.app_docs → chunk table with Change Data Feed → Delta Sync Vector Search index (gte-large, HYBRID query) → ResponsesAgent with UC SQL function tools for live numbers → mlflow.genai evaluation → UC model @champion → scale-to-zero endpoint, also in the storm-desk Databricks App.",
      "Local path (when the endpoint is torn down): the same chunker feeding the API's zero-PyTorch hybrid RAG (BM25 + TF-IDF/SVD + RRF) and CLAUDE_MODEL. Guardrails refuse secrets, prompt injection and operational commands before retrieval.",
      "Text-to-SQL for data questions (supervisor pattern): a router sends \"how many / which / SAIDI by zone\" questions to SQL and how / why questions to the docs. On Databricks the agent calls the Genie space through the Genie Conversation API, with a governed run_sql tool (validated SELECT over the Genie tables, UC grants as the final control) as fallback. Locally Claude writes one DuckDB SELECT from a schema-grounded prompt; DuckDB's own parser rejects anything but a SELECT on allow-listed tables, the read is rolled back and capped at 200 rows, and one retry feeds the error back.",
      "Evaluated on 38 labelled questions: recall@k by source file first, then groundedness, sufficiency, correctness, safety, citations, refusals, tool choice, and execution accuracy for the text-to-SQL questions (the SQL it ran returns the same rows as a reference query).",
      "Answer cache: a key-value store in front of all of this. The key is a hash of the normalised question plus the version of the corpus, prompts and models; the value is the finished answer. If the exact key is missing, a semantic lookup tries stored questions with the same meaning. The guardrail still runs first, and evals never read the cache.",
      "Each answer streams over server-sent events: the panel shows every step live (guardrail, backend choice, retrieval with BM25 / semantic / RRF ranks, each tool call on Databricks, generation, citation check), then the answer token by token.",
    ],
    say: "Same pattern as the crew assistant, pointed at the system itself: retrieval is measured on its own before any judge looks at answers, and live numbers come from governed UC functions, not from the LLM.",
  },
};

export interface QA { q: string; a: string[]; href?: string; link?: string }
export interface QASection { title: string; items: QA[] }

/** Interview Q&A bank (Learning mode only). */
export const QA_BANK: QASection[] = [
  {
    title: "What the system is",
    items: [
      { q: "What does this system do, in one sentence?", a: [
        "It predicts, for every feeder segment, the probability of a sustained outage in the next 72 hours, explains why, and turns that into a ranked patrol plan for crews before and during storms.",
      ], href: "/", link: "Live Grid Map" },
      { q: "When is it used, and by whom?", a: [
        "Daily, for blue-sky planning: vegetation trims, inspections and asset replacement priorities (asset management, reliability engineers).",
        "Before a storm (24–72 hours out): pre-staging crews and mutual aid, scored from the forecast only (storm/emergency operations).",
        "During and after a storm: patrol ordering by probability × customers, and field findings update the segment and its score (distribution operations, crews).",
      ], href: "/storm", link: "Storm Operations" },
      { q: "A line has a low chance of failing but serves a hospital. How does the model handle that?", a: [
        "I don't change the model. The model answers 'how likely is this line to fail?' from physics and data; a hospital doesn't make a pole weaker, and putting criticality into the features would bias the probabilities and break calibration.",
        "A business layer after the model answers 'how bad would it be?': priority = probability × customers × criticality weight (hospital ×10, life-support ×10, 911 ×8, water ×5, shelter ×3).",
        "Critical sites also join the patrol list at 10% risk instead of 25%, and one of the 12 crews can be reserved for them so a big storm never crowds them out. Unused reserved slots go back to the general pool.",
        "Weights come from operations and the critical-customer registry, not from training, so they can change without a retrain. Analogy: an ER nurse triages by severity and by who the patient is.",
      ], href: "/storm", link: "Storm Operations" },
      { q: "What business KPIs does it move?", a: [
        "SAIDI and SAIFI (fewer and shorter outages), CMI (customer-minutes interrupted), truck rolls per real problem found, and storm restoration time.",
        "In the demo, 'customers protected per day' at the chosen threshold is the ROI proxy.",
      ], href: "/model-lab", link: "Model Lab & ROI" },
    ],
  },
  {
    title: "Training and data",
    items: [
      { q: "How is the model trained, and on what data?", a: [
        "Unit of prediction: one segment-day. Label: did a sustained outage happen on that segment in the next 72 hours (from OMS outage records).",
        "Features (point-in-time, no leakage): asset age and condition, inspection findings, vegetation canopy and trim cycle, momentary interruptions from SCADA/AMI, historical outages, LiDAR clearance, line sensors, pole data, and weather forecast (gust, rain, lightning).",
        "Sampling: every storm day plus a weighted 15% sample of quiet days, then reweighted so probabilities match the true base rate.",
        "Model: LightGBM with monotone constraints on weather, a logistic-regression challenger, isotonic calibration on a later time slice, TreeSHAP for explanations.",
      ], href: "/training", link: "How We Train" },
      { q: "Is the model static or continuously retrained?", a: [
        "Neither extreme. In production scoring would run daily, and on every new forecast during a storm. Here one click starts it. In this demo a person starts retraining. In production I would trigger it on a schedule (e.g. monthly or seasonally), when the scores drift with no storm to explain it (score PSI > 0.2), or when enough new outage labels arrive from storms.",
        "Here a new model is compared with the current one and a person makes it active. In production I would make the gate stricter: beat the champion on PR-AUC and Precision@capacity, keep calibration, pass the leave-one-storm-out backtest, then shadow-score a storm before switching.",
        "Labels lag (outage tickets close days later), so we never retrain on the fly from today's scores.",
      ], href: "/drift", link: "Drift & Resilience" },
      { q: "Why is this more than just downloading XGBoost?", a: [
        "The algorithm is maybe 10% of the work. The rest is: building a trustworthy label from OMS data, point-in-time feature joins so the model never sees the future, handling 4% class imbalance, calibration so probabilities mean something, storm-aware validation, explainability for operators, drift monitoring, fallbacks when a feed dies, and the human approval loop.",
        "A model that scores 0.95 ROC-AUC with leakage is worse than useless in a storm. The engineering around the model is what makes it safe to act on.",
      ] },
      { q: "What do you tune when the model underperforms?", a: [
        "In this order: 1) data quality and feed health (a broken feed looks like bad modelling), 2) drift: has the population changed?, 3) labels: are outage causes and timestamps right?, 4) features: add or fix the signal (e.g. vegetation, LiDAR), 5) sampling and class weights, 6) hyperparameters last (num_leaves, learning_rate, min_child_samples, regularisation), then recalibrate.",
        "Always compare against the logistic baseline. If the baseline is close, the problem is the data, not the model.",
      ], href: "/model-lab", link: "Model Lab" },
    ],
  },
  {
    title: "Earning client trust: validation KPIs",
    items: [
      { q: "How do you convince a utility client to trust the scores?", a: [
        "Show four things: it ranks well (PR-AUC, Precision@crew capacity), its probabilities are honest (calibration curve, Brier), it works on storms it has never seen (leave-one-storm-out), and every score has reasons operators recognise (TreeSHAP).",
        "Then run it in shadow mode for a storm season next to the current process, and compare where crews would have gone.",
      ] },
      { q: "AUC: ROC-AUC vs PR-AUC?", a: [
        "ROC-AUC is the chance a random outage segment ranks above a random quiet one. With 4% positives it looks great for almost any model.",
        "PR-AUC starts at the base rate (≈0.04 here), so it shows real lift. Lead with PR-AUC and Precision@96.",
      ] },
      { q: "What are Brier score and calibration?", a: [
        "Calibration: when the model says 30%, about 30% of those segments really fail. The reliability curve plots predicted vs observed per bin; the diagonal is perfect.",
        "Brier is the mean squared error of the probabilities: lower is better. It matters because we multiply probability by customers to get expected impact.",
      ] },
      { q: "Feature importance vs SHAP?", a: [
        "Feature importance (gain) is global: what the model relies on overall. SHAP is local: why this segment is high today, and the contributions add up exactly to the score.",
        "We run TreeExplainer directly on the LightGBM booster (not on a calibrated wrapper) so explanations are exact and fast.",
      ] },
    ],
  },
  {
    title: "Platform and integration",
    items: [
      { q: "How do you cache AI answers without serving stale or wrong ones?", a: [
        "A key-value cache sits in front of the assistant. The key is the question plus the version of the documents, prompts and models, so changing any of those retires old answers automatically.",
        "Data answers carry a fingerprint of each table they read, checked on every lookup. If the data changed, it is a miss.",
        "It has two layers: an exact match, then a semantic match for rewordings. Similarity only nominates a stored question; a detail check must agree on every zone, number, metric and negation, because look-alike questions can need opposite answers. Safety checks run before the lookup, and evals skip the cache.",
        "Today it is in one server's memory. With several servers I would move it to a shared store such as Redis, keeping the same keys.",
      ], href: "/ask", link: "Ask Lone Star Grid" },
      { q: "How does this fit on Databricks?", a: [
        "Bronze/Silver/Gold Delta tables with Delta Live Tables expectations for the quarantine rules, Unity Catalog for lineage and access, Feature Store for point-in-time features, MLflow for experiment tracking and the model registry, Workflows for daily scoring and retraining, Model Serving for on-demand rescoring, and Lakehouse Monitoring for drift.",
        "This demo uses DuckDB locally as a stand-in for the same medallion pattern.",
      ], href: "/architecture", link: "Architecture & Flow" },
      { q: "What utility systems feed it, and how do you connect?", a: [
        "SCADA / ADMS (switching, breaker ops, momentaries): via the historian (e.g. OSIsoft PI / AVEVA) or OPC UA / DNP3 gateways, streamed with Kafka or Event Hubs.",
        "OMS (outage tickets, causes, restoration times): database replication or CDC, or REST APIs. This is the label source.",
        "AMI / MDM (meter last-gasp, voltage): head-end or MDM exports and events.",
        "GIS (network connectivity, customers per segment): nightly extracts. Asset management / EAM (age, condition, inspections) and vegetation management systems: batch.",
        "Weather: vendor forecast APIs (gust, rain, lightning) on every model run. Plus LiDAR surveys and line sensors where available.",
      ], href: "/data-feeds", link: "Data Feeds" },
    ],
  },
  {
    title: "AI vs agentic AI",
    items: [
      { q: "What is the difference between the AI and the agentic AI here?", a: [
        "Predictive AI (LightGBM) answers 'where is risk highest?'. It is a scored number with reasons.",
        "Agentic AI acts on that answer: it retrieves the right storm SOPs (hybrid RAG), drafts a crew briefing and patrol plan, validates it against rules and guardrails, and pauses for a human to approve before anything is written.",
      ], href: "/agents", link: "LangGraph Agents" },
      { q: "What are good agentic use cases for a utility?", a: [
        "Storm briefings and crew packets grounded in SOPs, patrol-finding triage from crew notes, mutual-aid request drafting, regulatory storm reports, customer ETR messaging drafts, and work-order creation with human approval.",
        "Keep agents out of real-time switching and protection: those stay with ADMS and operators.",
      ] },
      { q: "How do you keep agents safe and measurable?", a: [
        "Human-in-the-loop interrupt before any write, input and output guardrails, structured output with validators, groundedness checks on citations, an eval per stage with thresholds, and full traces of model, tokens and latency.",
      ], href: "/agent-evals", link: "Agent Design & Evals" },
    ],
  },
  {
    title: "The what-if playground",
    items: [
      { q: "What does the slider playground show?", a: [
        "You move the inputs for one segment (gust, rain, canopy, trim overdue, condition…) and each change calls the real model: raw LightGBM score → isotonic → probability → SHAP reasons.",
        "Use it to show monotonicity (more wind never lowers risk), feature interactions, and that explanations move with the inputs.",
      ], href: "/playground", link: "Model Playground" },
    ],
  },
  {
    title: "Expert deep-dive: the model",
    items: [
      { q: "Why does PR-AUC matter more than ROC-AUC at a 4% base rate?", a: [
        "ROC's false-positive rate divides by all negatives (about 51,000 weighted rows), so hundreds of false alarms barely move it. Precision divides by what you flagged, which is what crews feel.",
        "Proof on screen: champion and challenger have the same ROC-AUC (0.932) but PR-AUC 0.651 vs 0.563. A random model's PR-AUC equals the base rate, so 0.651 is about 16x lift.",
      ], href: "/model-lab", link: "Model Lab & ROI" },
      { q: "Isn't a 0.93 ROC-AUC just 'storms cause outages'?", a: [
        "Partly, and I measured it: forecast gust alone scores ROC-AUC 0.89. Pooling storm and quiet days makes ranking look easy.",
        "The fair number is within-day: average ROC-AUC per validation date is 0.80. On H3 storm days PR-AUC is 0.81 (29% base rate); on quiet days 0.04 (0.8% base rate, about 5x lift).",
      ] },
      { q: "Precision@96 is 92%. Too good?", a: [
        "It is a storm-day number: it is only computed on dates with the full fleet, which in validation are the 5 H3 storm dates, where about 350 of 1,200 segments fail. The challenger also gets 92%, so the metric is saturated.",
      ] },
      { q: "How is the split leakage-safe?", a: [
        "Chronological 80/20 by date (cut 2026-07-30): storms H1 and H2 train, H3 is unseen in validation. Random K-fold would leak through overlapping 72h windows and slow features.",
        "Leave-One-Storm-Out drops a 3-day buffer each side of the held-out storm. PR-AUC: H1 0.85, H2 0.63 (rain storm, weakest), H3 0.82.",
        "Scoring raises LeakageError if any observed-weather column reaches the model; it only ever sees the 72h forecast issued that morning.",
      ], href: "/training", link: "How We Train" },
      { q: "Why scale_pos_weight and then calibrate?", a: [
        "The weight (about 9) makes the trees spend splits on the rare class; it also inflates scores (mean raw 0.23 vs true 0.04). The isotonic calibrator restores real probabilities: Brier 0.093 raw to 0.022 calibrated, on dates the calibrator has not seen.",
        "Honest note: sample weights are used for metrics and calibration but not in the LightGBM fit; the calibrator absorbs that bias.",
      ] },
      { q: "You fit the calibrator on the validation set. Leakage?", a: [
        "Not for ranking: PR-AUC (0.651) is measured on the raw tree scores, before any calibration.",
        "For Brier and the reliability curve it would be. So the validation dates are cut into 5 blocks and each block is calibrated by the other four: 0.0220, against 0.0201 on the rows that made the tables.",
        "There are two tables. One table for all days read ordinary days as about twice too risky, because storms shape it. A second one, from ordinary days only, repaired that. The forecast gust blends the two between 35 and 45 mph.",
      ] },
      { q: "Why isotonic and not CalibratedClassifierCV?", a: [
        "Wrapping the booster would stop TreeSHAP from explaining it directly. Keeping booster and calibrator separate means SHAP is exact on the booster and the calibrator is its own inspectable step. SmoothIsotonic interpolates between plateau midpoints so a field finding always moves the probability.",
      ] },
      { q: "What are the SHAP caveats?", a: [
        "Values are in raw log-odds and the base value is inflated by scale_pos_weight, so show them as drivers, not probability points. Correlated features (momentaries 7d/30d/90d, trim, canopy and LiDAR) split credit. SHAP explains the model, not causality.",
      ], href: "/playground", link: "Model Playground" },
      { q: "When do you retrain?", a: [
        "On a schedule (monthly or quarterly), after every major storm, or when realised precision@96 or Brier on 72h-late labels drops. Refit only the calibrator if ranking holds but calibration drifts.",
        "Red PSI on weather in storm mode is expected covariate shift, not a reason to retrain; PSI cannot see concept drift.",
      ], href: "/drift", link: "Drift & Resilience" },
      { q: "What is the biggest weakness?", a: [
        "It is synthetic: the model recovers relationships the generator wrote, so the metrics prove the method, not real-world accuracy.",
        "Only one storm in validation and two in training; a rain-dominated storm (H2) drops Precision@96 to 70%. And patrols that fix problems turn true risks into 0 labels, a feedback loop to handle with intervention flags.",
      ] },
    ],
  },
  {
    title: "Field troubleshooting, work orders and migration (Databricks)",
    items: [
      { q: "How would you build a troubleshooting assistant for field technicians?", a: [
        "Two sources: the equipment manuals for procedures and values, and the work-order history for what actually broke on this asset and what fixed it across the fleet.",
        "Manuals: ai_parse_document into typed elements, structure-aware chunks (one section at a time, tables kept whole, figure descriptions), a Delta Sync Vector Search index queried in hybrid mode so fault codes match exactly.",
        "Agent: an MLflow ResponsesAgent with four tools (manual search, asset history, fleet failure patterns, segment equipment), section-level citations like [MRA-R27 4.4], and deterministic refusals for bypassing interlocks or grounding. Switching always needs a switching order.",
      ] },
      { q: "How do you know retrieval is good enough?", a: [
        "Measure retrieval on its own first: 24 technician questions labelled with the manual sections that answer them, recall@1/3/5 for each chunking strategy and query type.",
        "Then judge answers with MLflow GenAI evaluation: groundedness against the retrieved chunks, retrieval sufficiency and correctness against expected facts, safety, plus code scorers for citations, refusals and tool choice.",
        "Record the parse method, chunker and embedding model on every run, so a change is a fair A/B.",
      ] },
      { q: "Why not just split the PDF every 800 characters?", a: [
        "Because a fault-code table cut in half separates the code from the action, and headers and footers repeated on every page pollute every chunk.",
        "Section-aware chunks also carry their section id, which becomes the citation and the eval label. The fixed chunker stays in the job as the baseline, so the gain is measured, not assumed.",
      ] },
      { q: "How do you migrate a SQL Server or ADX workload to Delta without downtime?", a: [
        "One table at a time. Initial load at a high-water mark (SQL Server max LSN, or ADX max ingestion_time), then apply only the changes after it: CDC rows through a MERGE where the last change per key wins and deletes are applied, or new ADX extents through an insert-only MERGE that ignores replays.",
        "Dual run: the source keeps taking writes; every round compares row counts, an order-independent checksum and a per-key hash diff, and logs it. The demo plants a CDC gap; the diff finds the three rows and a keyed repair MERGE fixes them.",
        "Cutover: after two clean rounds a gated task flips the flag and re-points the consumer view, which is atomic. Rollback re-points it back while the legacy system stays up.",
      ] },
      { q: "How is the maintenance data modelled?", a: [
        "EAM-style entities: asset register, problem-cause-remedy failure codes, work orders and labor. Bronze keeps the export as received; Silver conforms names, types and the labor file's US dates and quarantines 125 planted defects behind a DQ gate.",
        "Gold work_order_history ties each work order to the asset, model, segment, feeder, outage and the manual section for its problem code, with labor cost and a repeat-failure flag. asset_reliability adds MTBF and the segment's outage risk.",
      ] },
      { q: "What would change on Azure?", a: [
        "Nothing in the notebooks or bundle. Around them: Entra ID and SCIM, ADLS Gen2 through an access connector, VNet injection with Private Link, Key Vault-backed secrets, and separate dev / test / prod workspaces each bound to its own catalog.",
        "Legacy sources come in through Lakehouse Federation or Lakeflow Connect for SQL Server, and the Kusto connector or continuous export for ADX.",
      ] },
    ],
  },
  ...DATABRICKS_QA,
];

/** Learning mode only: how to talk through each view of the AI architecture diagram. */
export const ARCH_TALK: Record<ViewId, string> = {
  overview: "Say what is AI and what is not. The outage probability comes from LightGBM, never from Claude. Claude explains, drafts and plans around it. Then point at human approval: every path that changes something goes through it.",
  ask: "The likely question is 'why not just use embeddings?' Word search finds exact names such as SAIDI, meaning search finds rewordings, and rank fusion needs no tuning between the two. For SQL, stress that the model writes it and a parser decides whether it may run.",
  briefing: "This is a workflow, not a free agent. The steps are fixed because a briefing should be made the same way every time. Claude fills one step. That makes it easy to test and to audit.",
  steward: "A good example of keeping the model on a short lead. SQL finds the problems, Claude explains them, code rejects any record the SQL did not find, and a person approves the change.",
  planner: "Here the model does choose its own steps, because goals differ too much to script. Compare it with the briefing agent, and explain what makes it safe: locked limits, plans checked by code, and caps on turns, time and cost.",
  model: "Two points carry this view. Features are point in time, so the model never learns from the future. And a crew finding updates the score at once, but retraining does not read findings today. Say so before they ask.",
  quality: "Lead with the misses. Four of the 18 failures are not caught, and the page says which. Then explain the split: the model gives verdicts, code does the arithmetic.",
  hosting: "It is one process on purpose. If asked how it would scale: move DuckDB to a warehouse, SQLite to Postgres and the cache to Redis, and keep the same code around them.",
};
