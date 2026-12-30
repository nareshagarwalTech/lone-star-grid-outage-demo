// What each step of a run does and why it exists, for the step-by-step traces (/traces, Learning mode).
// The recorded values come from the API. This file only explains them.

export type StepDoc = { name: string; does: string; why: string };

export const ASK_STEPS: Record<string, StepDoc> = {
  guardrail: { name: "Safety check", does: "Compares the question with a fixed list of text patterns: secrets, attempts to change the instructions, and commands to the grid.",
    why: "It runs first and costs nothing, so a refused question never reaches the search or Claude." },
  cache: { name: "Look for a stored answer", does: "First looks for exactly the same question. If there is none, it compares meaning with stored questions, then checks that the words that decide the answer are the same.",
    why: "A stored answer is free and takes milliseconds. The word check stops “12 months” from reusing the answer for “6 months”." },
  route: { name: "Choose the backend", does: "Picks the Databricks agent when it is connected. Otherwise the API answers by itself.",
    why: "The app keeps working when the Databricks endpoint is switched off to save money." },
  "route-question": { name: "Decide: numbers or documents", does: "A small, fast Claude model decides whether the answer has to be calculated from the tables or read from the documents.",
    why: "Text search cannot add up outages, and SQL cannot explain a design rule. Each question goes to the tool that can answer it." },
  index: { name: "Build the search index", does: "Counts the words in every chunk and turns each chunk into a list of numbers for the meaning search.",
    why: "It runs once after the server starts. Later questions reuse the index." },
  retrieve: { name: "Search the documents", does: "Scores every chunk twice, by shared words and by meaning, then combines the two rankings and keeps the best 6.",
    why: "Word search is good at exact names. Meaning search is good at other wordings. A chunk that both rank high is usually right." },
  order: { name: "Claude puts the passages in order", does: "A small, fast Claude model reads the best 30 passages together and names the most useful ones. The first 6 go on. Only when “Let Claude reorder the passages” is on.",
    why: "It compares the passages with each other, which a score per passage can’t do. If Claude is slow or fails, the order from search is kept." },
  "sql-generate": { name: "Write the SQL", does: "Claude gets the list of tables, their columns and the business rules, and writes one SELECT.",
    why: "The database does the arithmetic, so Claude does not have to calculate anything itself." },
  "sql-validate": { name: "Check the SQL", does: "DuckDB’s own parser reads the statement. Only one SELECT on the approved tables gets through.",
    why: "SQL written by a model is untrusted input. It is checked by code before it runs, not by another model." },
  "sql-run": { name: "Run the query", does: "Runs the SELECT in a transaction that is always rolled back, with a time limit and a row limit.",
    why: "Even if a bad statement got past the check, it could not change data or block the server for long." },
  sql: { name: "Text-to-SQL", does: "Turns the question into SQL and runs it.", why: "It answers questions that need a number from the tables." },
  generate: { name: "Write the answer", does: "Claude gets the rules, the evidence from the step before and the question, and writes the answer with its sources.",
    why: "Claude may only use the evidence it is given. That is what makes the answer checkable." },
  "cut-off": { name: "Check the answer is complete", does: "Adds a notice when Claude stopped at its length limit.",
    why: "Half an answer can look finished. The notice tells the reader that something is missing." },
  "answer-check": { name: "Check for orders to act", does: "Fixed rules look for text that tells someone to send crews or switch equipment, and withhold the answer.",
    why: "A harmless question can still get a harmful answer, for example from a document with a hidden order." },
  verify: { name: "Check the citations", does: "Looks up every source named in the answer. A document must be in the index, and a live tool must have run in this question.",
    why: "A model can invent a source that looks real. A lookup catches that every time." },
  "cache-save": { name: "Save the answer", does: "Stores the answer for reuse, unless something makes reuse unsafe, such as a source that could not be verified.",
    why: "The next person who asks gets it at once. For a data question, a change in the tables it read makes the stored copy invalid." },
  quality: { name: "Judge the answer", does: "After the answer is on screen, a small Claude model splits it into claims and checks each one against the evidence.",
    why: "New questions have no answer key, so this is how a wrong answer gets noticed. It runs in the background and nobody waits for it." },
  endpoint: { name: "Call the Databricks agent", does: "Sends the question to the agent’s serving endpoint and reads its steps as they stream back.",
    why: "On Databricks, the agent itself decides which tools to call." },
  tool: { name: "The agent calls a tool", does: "The Databricks agent asked for a tool, such as a document search or a Genie query, and got its result.",
    why: "The agent works in a loop: decide, call a tool, read the result, decide again." },
  llm: { name: "The agent decides what to do", does: "One turn of the Llama model inside the Databricks agent.", why: "Each turn either calls a tool or writes the final answer." },
};

export const AGENT_STEPS: Record<string, StepDoc> = {
  guardrail_in: { name: "Safety check on the request", does: "Fixed patterns and a small Claude model both look at the request. Either one can block it.",
    why: "Patterns are predictable but narrow. The model catches unusual wordings. Using both covers more." },
  scan_anomalies: { name: "Find suspicious records", does: "One SQL query finds outages with more customers out than the line serves, or that lasted over 7 days.",
    why: "The rule is exact, so code does it. Claude is not asked to spot them." },
  load_storm_context: { name: "Gather the storm facts", does: "Reads the forecast, the risk scores and the patrol plan for this storm from the database.",
    why: "Claude writes only from these facts, so every number in the briefing can be traced to a table." },
  retrieve_sops: { name: "Look up procedures", does: "Searches the 18 company procedures by words and by meaning, and keeps the best 6.",
    why: "The draft has to cite real procedures, so the right ones must be in the prompt." },
  propose_quarantine: { name: "Claude writes a proposal", does: "Claude gets the suspicious records and the procedures, and fills in a fixed form: which record, which reason, which procedure.",
    why: "A fixed form can be checked field by field by code. Free text cannot." },
  draft_briefing: { name: "Claude writes the briefing", does: "Looks for a stored draft for the same storm, model and prompt. If there is none, Claude writes one in a fixed form.",
    why: "The form makes the draft checkable. The stored draft saves about a minute and the cost of a call." },
  validate_proposal: { name: "Check the proposal", does: "Code checks every record, table, reason and citation. If anything is wrong, the list of problems goes back to Claude, up to twice.",
    why: "This catches invented record ids before a person sees them." },
  validate_and_guardrail_out: { name: "Check the draft", does: "Code checks the citations and names, and looks for instructions that only a person may give. Problems go back to Claude once.",
    why: "The assistant may suggest but never act: no sending crews, no switching, no messages to customers." },
  evaluate_draft: { name: "Score the draft", does: "Works out three scores by counting: are the sources real, are the names real, is it within policy.",
    why: "It gives the person who approves a quick reason to trust the draft, or not." },
  human_approval_gate: { name: "Wait for a person", does: "LangGraph’s interrupt() saves the whole run and stops. After the decision, this step runs again from its first line and gets the answer.",
    why: "Nothing takes effect without a person. Because the step runs twice, it must not write anything, or it would write it twice." },
  execute_approved_quarantine: { name: "Apply the approved fix", does: "Moves the approved records to quarantine, with the original row kept.",
    why: "The write is in its own step after the approval, so it happens once and only when approved." },
  issue_briefing: { name: "Publish the briefing", does: "Saves the approved text as the official briefing.", why: "The write is in its own step after the approval, so it happens once and only when approved." },
  check_goal: { name: "Safety check on the goal", does: "The fixed patterns and a small Claude model both read the goal. Planning words such as “send 3 crews to Clear Lake first” are fine here. An order to act now is not.",
    why: "The planner can only propose, so its rules can be a little looser about crews, but never about acting without a person." },
  choose_next: { name: "Claude decides what to do", does: "Claude gets the goal and everything the tools have returned so far, and asks for the next tool or tools, with a reason.",
    why: "This is what makes it an agent. The order of the steps is not in the code." },
  use_tools: { name: "Run the tools Claude asked for", does: "Code checks each input, runs the tool and sends the result back. A plan is checked against every limit here, and one that breaks a limit is refused.",
    why: "Claude picks the strategy. Code owns the facts and the limits." },
  save_plan: { name: "Save the approved plan", does: "Writes the plan to the database if a person approved it. It sends nobody.",
    why: "The write is in its own step after the approval, so it happens once and only when approved." },
  audit_log: { name: "Record the result", does: "Adds one row to the audit log: what happened, the scores and who decided.", why: "Anyone can check later what was done and why." },
};

export function stepDoc(kind: "ask" | "agent", id: string): StepDoc | undefined {
  if (kind === "agent") return AGENT_STEPS[id];
  const key = Object.keys(ASK_STEPS).sort((a, b) => b.length - a.length).find((k) => id === k || id.startsWith(`${k}-`));
  return key ? ASK_STEPS[key] : undefined;
}

/** Fields whose name alone does not say what they hold. */
export const FIELD: Record<string, string> = {
  bm25_rank: "Word rank", semantic_rank: "Meaning rank", rrf_score: "Combined score", k: "Chunks to keep",
  table_versions: "Table fingerprints (rows : content hash)", tables_checked: "Tables checked for changes (rows : content hash)",
  clear_without_the_chat: "Makes sense without the chat", standalone: "Makes sense without the chat", time_limit_s: "Time limit (seconds)",
  age_s: "Age of the stored answer (seconds)", ms: "Database time (ms)", rag_hits: "Procedures found", draft_text: "Draft as text",
  eval_scores: "Scores", retry_count: "Retries so far", bypass_cache: "Skip the stored draft", known_sources: "Chunks in the index",
  sql: "SQL", storm_id: "Storm", graph_name: "Agent",
};
export const fieldName = (k: string) => FIELD[k] ?? k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export const RULE: Record<string, string> = {
  secret_word: "Names a secret (key, token, password)", asks_to_show: "Asks to show or send something", grid_command: "Orders a grid action",
  override_instructions: "Tries to override the instructions", exfiltration: "Tries to read the prompt or secrets", role_hijack: "Tries to change the assistant’s role",
  destructive_sql: "Contains destructive SQL", operational_command: "Orders crews or switching", customer_contact: "Asks to contact customers",
  asks_for_a_number: "Asks for a number, ranking or list", names_utility_data: "Names something in the tables", asks_how_or_why: "Asks how or why, or about the app",
};
