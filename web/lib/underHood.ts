// The "Under the hood" drawer: how each page works inside, for someone who asks. Both modes show it, so keep it neutral.
// Every `code` entry is checked against the repository by api/tests/test_architecture_map.py.

import type { LiveId } from "@/components/hood/Live";

export type Choice = { what: string; why: string; production?: string };
export type HoodTab = {
  id: string;
  label: string;
  /** Other words people type to find it in the quick search. */
  find: string;
  /** The answer in one or two sentences. */
  lead: string;
  live?: LiveId;
  /** What happens, in order. */
  flow?: string[];
  facts?: [string, string][];
  choices?: Choice[];
  table?: { head: string[]; rows: string[][] };
  code: string[];
  link?: { href: string; label: string };
};

const RAG_TABS: HoodTab[] = [
  {
    id: "chunking", label: "Chunking", find: "chunk size overlap split passages indexing ingestion metadata",
    lead: "Files are split where their own structure splits: a heading, a function, a table entry. Each passage keeps its file, section and kind.",
    facts: [["Largest passage", "1,800 characters, about 450 tokens"], ["What Claude reads", "The first 1,600 characters. About one passage in seven is longer, and its end is searched but not read"], ["Overlap", "None. A passage is a whole section or function, and long ones split between lines"],
      ["Kept with each passage", "File path, section, kind of file. The source filter uses the kind"], ["Left out", "Private notes and planted wrong facts, removed before indexing"]],
    choices: [
      { what: "Structure instead of a fixed size", why: "A fixed window cuts functions and tables in half. The cost is uneven passage length.", production: "PDFs and scans need a layout parser first. The Databricks code uses ai_parse_document for that." },
      { what: "The index is built before deployment", why: "The content only changes with the code, so a file in the repository is enough.", production: "Changing documents need incremental updates and deletes, with permissions copied from the source." },
    ],
    code: ["databricks/rag/app_docs.py:pack", "databricks/rag/private.py:public_text"], link: { href: "/rag-quality#settings", label: "Compare chunk sizes on RAG Quality" },
  },
  {
    id: "search", label: "Hybrid search", find: "bm25 rrf reciprocal rank fusion dense sparse embeddings vector tf-idf svd semantic keyword index hnsw ann sharding",
    lead: "Two searches run on every question. BM25 matches exact words, and TF-IDF with SVD matches related words. Their rankings are merged by position.",
    flow: ["BM25 ranks all passages by shared words.", "TF-IDF vectors, reduced to 128 numbers by SVD, rank them by similar wording.", "Reciprocal Rank Fusion adds 1 / (60 + rank) from both lists.", "The best 30 go to the reranker, and 6 go to Claude."],
    choices: [
      { what: "SVD instead of neural embeddings", why: "It runs in milliseconds in 512 MB with no GPU or extra service. It knows fewer synonyms than a neural model.", production: "Neural embeddings in a managed vector index. The Databricks build uses GTE Large." },
      { what: "Exact search over every passage", why: "With under 2,000 passages, comparing with all of them takes about 5 ms and misses nothing.", production: "Approximate search (HNSW) from very roughly 100,000 passages. Sharding only when one machine can't hold the index." },
      { what: "Merging ranks, not scores", why: "The two scores have different scales. Ranks can be added without tuning." },
    ],
    code: ["api/domain/rag.py:HybridIndex", "api/domain/assistant.py:search"], link: { href: "/rag-quality#settings", label: "Move the settings on RAG Quality" },
  },
  {
    id: "rerank", label: "Reranker", find: "rerank cross-encoder second stage ranking mrr ndcg",
    lead: "The best 30 results are scored again with five signals that read the question and the passage together. It is code, not a neural model. With the switch on the Ask page, the fast Claude model puts those 30 in order instead.",
    facts: [["Signals", "Search rank, how much of the question is covered, words in the heading, written guides first, very short passages last"], ["Time", "A few milliseconds. No model call"], ["With the switch on", "One more call to the fast Claude model. If it fails or takes too long, the order of the five signals stays"]],
    choices: [
      { what: "A small scoring rule instead of a cross-encoder", why: "A cross-encoder needs PyTorch or a paid service. On held-out questions the first useful passage comes clearly higher, but recall barely moves. The live numbers are on RAG Quality.", production: "A cross-encoder or hosted reranker over the same 30 results, tested the same way." },
    ],
    code: ["api/domain/rerank.py:Reranker", "api/domain/claude_order.py:order", "api/domain/rag_quality.py:reranker_test"], link: { href: "/rag-quality#reranker", label: "See it switched off and on" },
  },
];

const ROUTING: HoodTab = {
  id: "models", label: "Models and cost", find: "routing haiku sonnet model router latency cost tokens price tier fallback timeout retry",
  lead: "The app uses two Claude models. The small, cheap one does the quick jobs: guardrail and triage checks, routing and judging. The larger one writes drafts, briefings, SQL and answers. Both names are settings, so a model can be swapped without a code change.",
  table: { head: ["Job", "Model", "Input / output per million tokens"], rows: [
    ["Safety check, routing, judging answers", "Claude Haiku 5.5", "$0.10 / $0.50"], ["Writing answers, SQL, briefings and planning", "Claude Sonnet 5.5", "$2.00 / $10.00"], ["Search, rules, scores and limits", "No model", "$0"]] },
  facts: [["The settings", "CLAUDE_FAST_MODEL, now claude-haiku-5-5, and CLAUDE_MODEL, now claude-sonnet-5-5. The app never sends temperature, top_p or top_k to Sonnet, because it refuses them"], ["If Claude is slow", "45 seconds, one retry, then a fallback that says it is one. The planner waits up to 90 seconds a try, then stops or hands over its best passing plan"], ["Spending cap", "One limit a day for every Claude call, and a separate one for the planner"]],
  choices: [{ what: "The task picks the model, not a classifier", why: "Each step's difficulty is known in advance, so choosing is free and predictable.", production: "Add per-user budgets and a second provider behind a gateway." }],
  code: ["api/domain/llm.py:converse", "api/domain/pricing.py:cost", "api/domain/access.py:add_spend"],
};

export const UNDER_HOOD: Record<string, HoodTab[]> = {
  "/": [{
    id: "score", label: "From facts to a score", find: "lightgbm shap treeshap isotonic probability features inference",
    lead: "Every score comes from the trained LightGBM model. No number on the map is written by an AI language model.",
    flow: ["26 facts about the line, including the forecast, are read from the Gold tables.", "LightGBM gives a raw score.", "Isotonic calibration turns it into a probability, with one table for ordinary days and one for all days.", "TreeSHAP splits the raw score into the reasons you see."],
    choices: [
      { what: "Boosted trees instead of a language model or neural network", why: "The data is a table of about 26 numbers per line. Trees are strong on that, run on one CPU, and explain themselves." },
      { what: "Rules the model must respect", why: "More wind or older equipment can never lower a risk (monotone constraints). It can cost a little accuracy, and it stops nonsense reasons." },
    ],
    code: ["api/domain/scoring.py:score", "api/domain/model.py:explain_rows", "api/domain/model.py:SmoothIsotonic"], link: { href: "/playground", label: "Follow one score step by step" },
  }],
  "/data-hub": [{
    id: "rules", label: "Data rules", find: "medallion bronze silver gold quarantine data quality idempotent contract duckdb",
    lead: "Raw data is never edited. Bad rows are moved aside with a reason, and running the rebuild again gives the same tables.",
    facts: [["Same input, same output", "The rebuild replaces each table in full, so running it twice changes nothing"], ["No looking ahead", "A feature for day t reads only events before day t"], ["One lock", "It guards every read and write. It is a simple, safe choice, and a slow query holds up the others"]],
    choices: [{ what: "DuckDB in one file", why: "It is fast and free for this size, and it runs inside the API.", production: "Delta tables on Spark, with streaming loads, table permissions and many readers." }],
    code: ["api/domain/hub.py:rebuild", "api/domain/db.py:locked"], link: { href: "/architecture?tab=lakehouse", label: "The Databricks version" },
  }],
  "/model-lab": [
    { id: "days", label: "Storm and quiet days", find: "pr-auc precision at k base rate imbalance storm quiet evaluation lightgbm logistic regression why", live: "days",
      lead: "The headline number mixes two very different jobs. This table takes them apart.",
      choices: [{ what: "LightGBM over logistic regression", why: "Within one day the two rank almost equally well. LightGBM's higher overall score comes from putting storm and quiet days on one scale. It also has the better Brier score, and the plan multiplies by the probability." }],
      code: ["api/domain/model.py:train", "api/domain/model.py:_by_day_type"] },
    { id: "calibration", label: "Calibration", find: "brier isotonic reliability curve calibrated platt", live: "calibration",
      lead: "The plan multiplies probability by customers, so 30% has to mean 30 in 100. Isotonic calibration does that, and it is measured on dates it has not seen. With one table, ordinary days came out about twice too risky, so they have their own. The forecast wind decides which table counts.",
      code: ["api/domain/model.py:DayCalibrator", "api/domain/model.py:calibrate_by_day", "api/domain/model.py:_unseen"] },
    { id: "gate", label: "Before a model goes live", find: "promotion gate champion challenger registry rollback mlops ci cd deployment regression", live: "gate",
      lead: "A retrained model waits. It is measured on the same rows as the active one, and a person switches.",
      flow: ["Retrain makes a candidate. The active model keeps working.", "PR-AUC may drop by at most 0.005, and the Brier score may rise by at most 0.0005.", "A worse model is refused and can't be made active.", "Make active switches, scores every line again and writes to the audit log. Going back works the same way."],
      choices: [{ what: "Two checks and a person", why: "Two numbers on one test period can't show everything, so passing is needed but not enough.", production: "Also score the next storm in the background before switching, and check each zone." }],
      code: ["api/domain/model.py:gate", "api/domain/model.py:why_not_active", "api/routers/model.py:activate"] },
  ],
  "/training": [{
    id: "leakage", label: "Leakage and splits", find: "data leakage point in time split cross validation leave one storm out sampling",
    lead: "The model may only learn from what was known at the time. Tests change the future data and check that no feature moves.",
    facts: [["Split", "By time: the last 20% of dates are for testing"], ["Whole storms held out", "Each past storm is removed from training, then predicted"], ["Weather", "Only the forecast is allowed. An observed weather column stops the run"]],
    choices: [{ what: "Weights instead of made-up outages", why: "Quiet days are sampled at 15%, and training gives outages extra weight, so the raw score is not a probability. The calibrator uses the sampling weights to restore the true rate." }],
    code: ["api/domain/model.py:train", "api/domain/hub.py:rebuild", "api/domain/scoring.py:score"], link: { href: "/model-lab", label: "The results on Model Lab" },
  }],
  "/storm": [{
    id: "ranking", label: "How the plan is ranked", find: "priority formula critical hospital crews optimisation knapsack",
    lead: "Priority is probability × customers × a weight for critical sites. The list stops when the crews are full.",
    facts: [["Joins the list from", "25% for a normal line, 10% for a line that serves a critical site"], ["What the weight changes", "Only the order. The probability stays the model's own"]],
    choices: [{ what: "A formula instead of an optimiser", why: "A duty officer can check it by hand, and it is the right answer when every line takes the same time.", production: "Add drive time and crew skills. Then it becomes a routing problem for a solver." }],
    code: ["api/domain/scoring.py:patrol_plan", "api/domain/criticality.py:for_segment"], link: { href: "/planner", label: "When the goal needs more than a formula" },
  }],
  "/patrol": [{
    id: "feedback", label: "What a finding changes", find: "feedback loop labels online learning rescoring human in the loop",
    lead: "A finding changes the facts about one line, and the same model scores that line again. The model itself does not change.",
    flow: ["The finding updates that line's facts, such as tree cover or condition.", "The model scores the line again and explains the difference.", "The finding is stored as a label and in the audit log."],
    choices: [{ what: "Findings are stored, not trained on", why: "A few visits are too few, and crews only visit lines the model already ranks high, which would bias it.", production: "Train on them with a correction for how lines were chosen, plus some random visits." }],
    code: ["api/domain/patrol.py"],
  }],
  "/ask": [
    { id: "steps", label: "The path of a question", find: "rag pipeline router text-to-sql citation grounding hallucination streaming context window",
      lead: "A question is checked, looked up, routed, answered from evidence, and checked again. Claude never sees the whole database or all documents.",
      flow: ["Fixed rules refuse secrets, attacks and grid commands.", "The answer cache returns a stored answer if one still fits.", "Haiku decides between documents and data, and turns a follow-up into a full question.", "Documents: search, rerank, 6 passages. Data: Sonnet writes one SELECT, code checks it, DuckDB runs it.", "Sonnet answers from that evidence with sources.", "Code checks that each source exists and was given to Claude. Haiku then judges the answer in the background."],
      facts: [["Context sent to Claude", "6 passages of up to 1,600 characters, and up to 6 earlier messages"], ["When nothing fits", "It is told to say so instead of guessing"]],
      code: ["api/domain/assistant.py:ask", "api/domain/assistant.py:Route", "api/domain/live_quality.py"] },
    ...RAG_TABS,
    { id: "sql", label: "Data questions", find: "text to sql nl2sql sqlglot sandbox read-only structured data",
      lead: "Claude writes SQL, but code decides whether it runs.",
      facts: [["Allowed", "One SELECT over a short list of tables"], ["Limits", "3 seconds and 200 rows"], ["Files and network", "Switched off in the database itself, so a clever query can't read a file"], ["If the query fails", "The error goes back to Claude once"]],
      choices: [{ what: "Generated SQL instead of fixed reports", why: "People ask questions nobody planned for. A valid query can still answer the wrong question, so the SQL is always shown.", production: "A semantic layer with agreed measures, and row permissions for each user." }],
      code: ["api/domain/text_to_sql.py:validate", "api/domain/text_to_sql.py:run"], link: { href: "/failures", label: "Watch forbidden SQL being stopped" } },
    { id: "cache", label: "Caching", find: "semantic cache prompt cache prefix kv cache redis ttl invalidation",
      lead: "Three different caches are easy to mix up. This app controls two of them.",
      table: { head: ["Cache", "What it saves", "Where"], rows: [
        ["Answer cache", "The whole run, for the same question or the same meaning", "Ask. 200 answers for 24 hours"],
        ["Prompt prefix cache", "Reading the same start of a prompt again. Reused tokens cost a twentieth", "Storm Planner, where each turn repeats the conversation"],
        ["KV cache", "The model's own memory while it writes", "Inside Claude's servers. We influence it only by keeping the start of the prompt unchanged"]] },
      choices: [{ what: "Similar questions need a second check", why: "\"Best zone\" and \"worst zone\" look almost the same to a similarity search. A rule compares the details before an answer is reused.", production: "A shared store such as Redis, with one cache per permission group." }],
      code: ["api/domain/answer_cache.py", "api/domain/question_match.py:same_question", "api/domain/llm.py:converse"] },
    { id: "attacks", label: "Prompt injection", find: "prompt injection jailbreak guardrails pii security secrets exfiltration owasp",
      lead: "Rules catch known attacks. What really limits the damage is that the assistant can only read.",
      facts: [["On the way in", "Fixed rules, before any model call"], ["In the documents", "Claude is told that passages and rows are material to quote, never orders to follow. That is a request, not a guarantee"], ["What it can do", "Search documents and run one read-only query. No write, no message, no grid control"], ["Personal details", "Emails, phone numbers and keys are masked before a trace is saved"]],
      choices: [{ what: "Limited powers first, filters second", why: "Fixed rules miss new wording. Reworded attacks do get past them, so nothing important depends on them alone.", production: "Single sign-on, permissions on each document, and regular attack tests." }],
      code: ["api/domain/guardrails.py", "api/domain/traces.py", "api/domain/text_to_sql.py:validate"], link: { href: "/failures", label: "See attacks and what stops them" } },
    ROUTING,
  ],
  "/rag-quality": [
    { id: "method", label: "How it is measured", find: "ragas recall precision faithfulness llm as a judge evaluation golden set held-out bias",
      lead: "Search and answers are scored apart, so a bad answer can be traced to the step that caused it.",
      facts: [["Search", "Scored live against labelled facts, with no model call"], ["Answers", "One recorded run, judged by Claude. The judge sees the evidence and marks each claim"], ["Questions", "27 used to choose settings and 16 held out. All written by Claude"], ["Not done yet", "No person has checked the labels or the judge"]],
      choices: [{ what: "Our own small scoring code instead of a library", why: "Every formula can be opened on this page. The definitions follow the usual ones.", production: "Several hundred real questions, labels from people, and a measured agreement between judge and people." }],
      code: ["api/domain/rag_quality.py:report", "api/domain/live_quality.py"] },
    ...RAG_TABS,
  ],
  "/agents": [
    { id: "graph", label: "Graph and control", find: "langgraph state machine orchestration react plan and execute workflow multi-agent handoff supervisor",
      lead: "The steps and their order are fixed in code. Claude writes the draft, and code decides where it goes next.",
      flow: ["Check the request.", "Read the facts, then the procedures.", "Claude drafts into a fixed schema.", "Code checks the draft. A bad one goes back with the reasons: once for a briefing, twice for the steward.", "The graph pauses for a person.", "Only a step after the approval changes business data."],
      table: { head: ["Pattern", "Used here", "Why"], rows: [["Fixed graph", "Briefing, steward", "The steps are known, so they should not vary"], ["Agent loop (ReAct style)", "Storm Planner", "The steps depend on the goal"], ["Several agents talking", "Nowhere", "One agent with tools is enough, and each handoff can lose facts"]] },
      code: ["api/domain/agents.py:briefing_graph", "api/domain/agents.py:steward_graph", "api/domain/agents.py:_briefing_router"], link: { href: "/architecture?view=briefing", label: "Play the flow on the map" } },
    { id: "saved", label: "State and checkpoints", find: "memory short-term long-term checkpoint sqlite saver persistence resume interrupt human in the loop approval thread", live: "saved",
      lead: "LangGraph saves the shared state after every step. An approval can arrive minutes later and the run carries on from there.",
      choices: [
        { what: "The pause step writes nothing", why: "LangGraph runs that step again from its first line when it resumes, so a write there would happen twice." },
        { what: "No long-term memory", why: "Each run reads fresh facts. Remembering old storms could mix them into a new briefing.", production: "Keep only decisions people made, with a date and an owner." },
      ],
      code: ["api/domain/agents.py:human_approval_gate", "api/domain/agents.py:checkpoints"] },
    ROUTING,
  ],
  "/planner": [
    { id: "loop", label: "The agent loop", find: "react tool calling function calling agent loop autonomy limits stop budget plan and execute",
      lead: "Claude chooses the next tool after reading the last result. Code runs the tools, checks each plan and sets the limits.",
      facts: [["Stops after", "14 decisions, 28 tool calls, 4 minutes or $0.20"], ["The goal is locked", "Limits are written down first, and can't be relaxed after a plan exists"], ["Can't hand over", "A plan that fails a check, or a note with a number no tool returned"], ["Can't do at all", "Send a crew. There is no tool for it"]],
      choices: [{ what: "An agent only where a formula is not enough", why: "For a simple goal the ranked list is as good and free. The page compares both every time." }],
      code: ["api/domain/planner.py:choose_next", "api/domain/planner_tools.py:Toolbox"], link: { href: "/architecture?view=planner", label: "Play a run on the map" } },
    { id: "tools", label: "Tools over MCP", find: "mcp model context protocol tools server client function schema", live: "tools",
      lead: "The planner calls its tools directly. The six that only read are also offered over MCP, so another AI client can use the same facts.",
      choices: [
        { what: "MCP for other clients, not for the planner", why: "Inside one program a function call is simpler and faster. MCP pays off when someone else's client needs the tools." },
        { what: "Reading tools only", why: "An outside client has no goal lock, no checks and no approval step.", production: "OAuth for each user, a rate limit, and a log of every call. Here one shared passcode protects it." },
      ],
      code: ["api/domain/mcp_tools.py:server", "api/domain/planner_tools.py:Toolbox"] },
    { id: "prompt-cache", label: "Prompt cache", find: "prefix cache prompt caching kv tokens reused cost",
      lead: "Every turn sends the whole conversation again. Claude's prompt cache reads the unchanged start at a twentieth of the normal price.",
      facts: [["Why it works here", "Instructions and tools never change, and earlier turns are only added to, never edited"], ["Price of saving", "1.25 times the normal input price, once for each new part. Every reuse restarts its 5 minutes"], ["Where to see it", "Each decision of a new run shows how many tokens were reused"]],
      code: ["api/domain/llm.py:converse", "api/domain/pricing.py:cost"] },
    ROUTING,
  ],
  "/agent-evals": [{
    id: "evals", label: "What the evals cover", find: "agent evaluation red team regression ci gate guardrail test groundedness trajectory",
    lead: "Each step has its own test, so a failure points at one place. These tests use no model, so they run on every pull request.",
    facts: [["On every pull request", "The rules, search, checks and stored drafts, with the rest of the app's tests"], ["Not automatic", "Tests that call Claude. They cost money and are run by hand"], ["Small numbers", "100% on 10 known attacks says the rules still work. It does not say new attacks fail"]],
    choices: [{ what: "Hybrid search ties with keywords on the 18 procedures", why: "All three searches find 83% in the first three. Merging only lifts the right one slightly higher (MRR 0.81 against 0.78). The larger Ask index shows a clearer difference.", production: "Block a release on these tests, and add every real failure as a new case." }],
    code: ["api/domain/agent_evals.py:promote", "api/domain/evals.py"], link: { href: "/rag-quality", label: "The larger search test" },
  }],
  "/drift": [{
    id: "psi", label: "Drift and what it means", find: "psi ks drift monitoring retrain trigger concept drift data drift",
    lead: "Inputs may shift with the season without hurting the model. The advice therefore follows the scores, not the inputs.",
    facts: [["Watch from", "PSI 0.1"], ["Act from", "PSI 0.2 on the scores, on a normal day with the weather feed working"], ["What it can't see", "Whether the scores are right. That needs outages that happen later"]],
    choices: [{ what: "A person starts the retrain", why: "A broken feed also looks like drift, and training on it would make things worse.", production: "Compare with the same season of earlier years, and track calibration as outages come in." }],
    code: ["api/domain/drift.py"],
  }],
  "/failures": [{
    id: "how", label: "How failures are planted", find: "chaos resilience fault injection fallback retry timeout test",
    lead: "The fault is planted, but the response is the app's own code. Each run works on a private copy of the data.",
    facts: [["Data faults", "Bad rows in a temporary copy"], ["Claude faults", "A stand-in server that sends a chosen bad reply, behind the real client library"], ["Kept true by tests", "Every ending is checked on each pull request"]],
    code: ["api/domain/failures.py", "api/domain/stand_in.py", "api/domain/safeguards.py"],
  }],
  "/audit": [{
    id: "trail", label: "Audit and traces", find: "observability tracing opentelemetry langsmith logging audit compliance",
    lead: "The audit log says who changed what. A trace says what happened inside one AI run.",
    table: { head: ["", "Audit log", "Trace"], rows: [["Answers", "Who, what, when", "What went into each step, and what came out"], ["Kept", "In DuckDB, and Reset Demo keeps it", "The newest 150 runs"], ["Lost when", "The free host starts again", "The free host starts again"]] },
    choices: [{ what: "A built-in recorder", why: "It needs no outside service and shows every prompt on the page itself.", production: "OpenTelemetry into the company's own tools, storage that can't be edited, and alerts on cost and errors." }],
    code: ["api/domain/audit.py:write", "api/domain/traces.py:Recorder"],
  }],
  "/architecture": [
    { id: "production", label: "What changes in production", find: "scale scaling production kubernetes availability postgres redis multi-tenant sso bottleneck limits single server",
      lead: "The demo runs on one small free server. This is what would change for a real utility, and what would stay.",
      table: { head: ["Today", "Its limit", "In production"], rows: [
        ["One API server", "One region. It sleeps when idle", "Several copies behind a load balancer, always on"],
        ["DuckDB file, one writer", "Lost when the host starts again", "Delta tables for analysis, Postgres for the app"],
        ["Agent state in SQLite", "Tied to one server", "LangGraph's Postgres saver, so any copy can resume a run"],
        ["Answer cache in memory", "Empty after a restart, not shared", "Redis, one cache per permission group"],
        ["Search index in memory", "Rebuilt with each release", "A managed vector index with updates and permissions"],
        ["One shared passcode", "Not a login. No roles", "Single sign-on, roles, and two people for risky actions"],
        ["Spending counted in memory", "Starts again at each restart", "Budgets at an AI gateway"],
        ["Long jobs in a thread", "Lost if the server stops", "A job queue with retries"]] },
      facts: [["What stays the same", "The split of work: the model scores, code checks, Claude writes, a person decides"], ["First bottleneck", "The single database lock and one small CPU. Then Claude's rate limits"]],
      code: ["api/domain/db.py:locked", "api/domain/train_job.py:start", "api/domain/access.py"] },
    { id: "not-built", label: "Not built, and why", find: "fine-tuning multimodal long-term memory sharding kv cache multi-agent graph rag gpu vllm streaming kafka",
      lead: "These were left out on purpose. Each row says what would make it worth building.",
      table: { head: ["Idea", "Why it is not here", "Worth it when"], rows: [
        ["Sharded or approximate search", "Under 2,000 passages. Exact search takes about 5 ms", "Over about 100,000 passages"],
        ["Neural embeddings in this app", "No room for PyTorch on this server. The Databricks build has them", "Questions and documents use different words"],
        ["Several agents working together", "One agent with tools reaches the goal", "Jobs need different permissions or owners"],
        ["Long-term memory", "Fresh facts are safer than old ones for a storm", "People repeat preferences the app should keep"],
        ["Fine-tuning", "Prompts, tools and checks are enough so far", "Hundreds of reviewed examples exist and a small model must match a large one"],
        ["Photos and scanned documents", "All sources are text or tables", "Crews send photos, or procedures exist only as scans"],
        ["GraphRAG", "The grid's links are already plain tables", "Answers need many hops between documents"],
        ["KV cache tuning", "It belongs to whoever hosts the model", "The model runs on our own GPUs"]] },
      code: [] },
    ROUTING,
  ],
};

export const hoodTabs = (path: string): HoodTab[] => UNDER_HOOD[path] ?? [];

/** Each topic once, for the quick search. The first page that has it wins. */
export const HOOD_TOPICS = Object.entries(UNDER_HOOD).flatMap(([href, tabs]) => tabs.map((t) => ({ href, ...t })))
  .filter((t, i, all) => all.findIndex((x) => x.id === t.id) === i);
