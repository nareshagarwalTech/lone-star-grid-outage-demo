// What Learning mode adds to the ten layers that have panels instead of steps: a way to say the layer aloud, one line for
// each panel, and likely follow-up questions. Demo mode never shows any of this. The other layers have a notes file each.
import type { LayerId } from "@/lib/inside";
import type { Practice } from "./Spoken";

/** An opening sentence, then one line for each numbered panel. */
const Script = ({ open, panels }: { open: string; panels: string[] }) => (
  <>
    <p>{open}</p>
    <ol className="mt-2 list-decimal space-y-1 pl-5">{panels.map((p) => <li key={p}>{p}</li>)}</ol>
  </>
);

export const PANEL_NOTES: Partial<Record<LayerId, Practice>> = {
  data: {
    say: <Script open="“Everything else rests on this layer. I follow one real row, because it is easier to believe than a diagram.”" panels={[
      "“This outage arrives as a raw row. It is checked, cleaned, and ends up as part of one fact about one power line. Now I pick a bad one: it stops at the check, and it is set aside with a reason, not deleted.”",
      "“Any fact the model uses can be worked out again from its rows. The stored number and the new number agree, and here is the query.”",
      "“Bronze is what arrived, Silver is what we trust, Gold is what we use. The set-aside rows are counted here, so nothing disappears quietly.”"]} />,
    asked: [
      { q: "Why keep the raw rows after cleaning?", a: "To prove what arrived, and to repair a mistake. If a cleaning rule was wrong, I fix the rule and build Silver again from Bronze. Without the raw rows the original value would be gone." },
      { q: "Why set bad rows aside instead of dropping them?", a: "A dropped row is a silent error. A row in quarantine has a reason, so someone can fix the source, and a sudden rise in one reason tells you that a feed has changed." },
      { q: "How do you decide which duplicate is the right one?", a: "Here the first copy goes on and the others are set aside, because the copies are the same. When a later copy corrects the first, this rule is wrong. Then you keep the newest version by its report time. The Data platform layer shows that gap." },
      { q: "How do you know the facts do not use the future?", a: "Every window ends the day before the row’s own day. The same function works out facts for training and for today. One weakness: it goes by the day an event happened, not the day it was reported, so a late report is counted too early." },
      { q: "Is this real utility data?", a: "No. It is generated from a fixed seed, for a fictional utility. The bad rows were planted on purpose, so I can check that every one is caught. The scores show that the method works, not how accurate it would be at a real utility." },
      { q: "Would DuckDB work in production?", a: "Not for many writers. It is one file with one lock, which is simple and safe for a demo. The same steps are also written for Databricks, where tables are shared and loads run in parallel." },
    ],
  },
  model: {
    say: <Script open="“The model is not a black box. I can take one line and show every step from its facts to its percentage.”" panels={[
      "“This is one example it learned from: what was known on that day, and what happened in the next three days.”",
      "“One tree asks a few yes or no questions. Each path ends in a small number of points.”",
      "“All 350 trees add up their points. A formula turns the sum into a raw score, and the calibrator turns that into a probability I can trust. Probability times customers decides who gets a crew first.”",
      "“These are the files. A model is only numbers in files, so an old version can be put back.”"]} />,
    asked: [
      { q: "Why is the raw score not already a probability?", a: "The trees were told to pay extra attention to outages, because outages are rare. That improves the learning and pushes every score up. The calibrator looks at held-back days and learns how often a given score really ended in an outage." },
      { q: "Does calibration change the order of the lines?", a: "Not for lines in the same wind: there, a higher raw score never gets a lower probability. There are two lookups, one for ordinary days and one for all days, and the forecast wind decides which one counts. The patrol order can still differ, because it also counts the customers." },
      { q: "Where do the reasons for a score come from?", a: "From SHAP, run directly on the trees. It splits the raw score between the facts, and the parts add up exactly. It explains the score before calibration, and it says what the model used, not what causes outages." },
      { q: "Does a language model have any part in this number?", a: "None. The probability comes from LightGBM and the calibrator. Claude may explain a score in words, but it never makes one." },
      { q: "Why do the points of the first tree look so low?", a: "The first tree also carries the starting value of the whole model, before any question is asked. The later trees only correct it a little at a time." },
      { q: "What if the weather feed is down?", a: "A second set of trees was trained without weather. The app switches to it and says so on the screen. It is less accurate, but a missing feed is never treated as good weather." },
    ],
  },
  ingestion: {
    say: <Script open="“Before Claude can answer from documents, the documents must be prepared. Claude cannot read hundreds of files for each question, so we cut them up and make them searchable.”" panels={[
      "“This file is cut at its headings. Under each piece you see why the cut is there. A good cut keeps one topic together.”",
      "“Each chunk becomes 128 numbers. First every word gets a weight, and rare words weigh more. Then thousands of weights are squeezed into 128.”",
      "“You can type a sentence and watch the same thing happen. Close numbers mean similar words.”",
      "“It is all small enough to sit in memory, so the app does not need a vector database.”",
      "“On Databricks the steps are the same, with bigger tools: a neural model for the numbers and a managed search index.”"]} />,
    asked: [
      { q: "How did you choose the chunk size?", a: "At most 1,800 characters, about one full section. Too small, and a chunk loses its context. Too large, and one chunk mixes topics and wastes the prompt. Structure comes first: a cut falls at a heading or function, and size only decides when a section is too long." },
      { q: "Do the chunks overlap?", a: "No. Overlap helps when text is cut blindly every so many characters. These cuts follow the structure, and each chunk carries its file and section name. A long section can still be split in the middle, and there a small overlap could help. I would test it before adding it." },
      { q: "Why does a chunk sometimes begin with the end of the section before it?", a: "A leftover shorter than 160 characters joins the next chunk, because such a small piece explains nothing alone. That is a trade-off: the start of that chunk is slightly off topic." },
      { q: "Why TF-IDF and not a neural embedding?", a: "The server has 512 MB of memory and the project rules out PyTorch. I also measured it: in the full search a neural model found one more fact in 43 questions. The Embeddings layer shows that test, and also the kind of question where word counts fail." },
      { q: "What happens when a document changes?", a: "The index has to be built again. The stored text and vectors belong together, so they get one version number, and saved answers from the old version are no longer used. In production, a change in the document store would trigger that for the changed files only." },
      { q: "How do you keep private text out?", a: "Only files on a fixed list are read, and marked parts are taken out before the cutting. Text that never enters the index cannot be found by any question. That is safer than asking the model to keep a secret." },
    ],
  },
  search: {
    say: <Script open="“This decides the quality of the answer. If the right passage is not among the six we send, Claude cannot use it.”" panels={[
      "“I ask a question about the data-quality gate, the check that stops bad data. No AI is called, so this is free.”",
      "“Two searches run side by side. One looks for the exact words, one compares the 128 numbers. I merge the two lists, look again at the best 30, and keep six.”",
      "“The word search needs words and how rare they are. The other needs the question as numbers, made the same way as the chunks.”",
      "“This is the whole comparison: multiply position by position and add up.”",
      "“Reranking looks at the question and the chunk together, with five simple signals.”",
      "“And every score can be checked by hand. Now I switch to a question it misses, because that shows the limit.”"]} />,
    asked: [
      { q: "Why two searches?", a: "They fail in different ways. The word search is best for exact names, such as a table or an error code. The vector search also gives credit for words that often appear together. In this app both start from the words in the text, so neither really understands a synonym." },
      { q: "Is the vector search a semantic search?", a: "Only weakly. It is TF-IDF reduced with SVD, also called LSA. It learns that some words go together in these files. It does not know that “bad load” and “corrupt batch” mean the same unless the files use them alike. A neural model does better there." },
      { q: "Why merge by place and not by score?", a: "The two scores are on different scales: one has no upper limit, the other ends at 1. Reciprocal rank fusion uses only the place, 1 / (60 + place), and adds the two. The 60 keeps a single first place from deciding everything." },
      { q: "What would you do about the missed question?", a: "The question says “two requests at the same time”, and the document says “lock”. Three options: a neural model, a better question written by Claude, or clearer words in the document. The next two layers measure the first two." },
      { q: "Why six chunks?", a: "Six fit in a short prompt and usually hold what a question needs. More chunks find a few more facts, but cost more on every question and give Claude more to be distracted by." },
      { q: "Is this fast enough with a million documents?", a: "Not like this. It compares the question with every chunk, which is a few milliseconds here. The time grows with the number of chunks. For millions I would use an index such as HNSW, which finds almost the same results and skips most of the comparisons." },
    ],
  },
  prompt: {
    say: <Script open="“This is everything Claude sees. There is no hidden memory: rules, six passages and the question. In a conversation, the last few messages are added.”" panels={[
      "“I use the same question as in Search. The prompt is built here, and not sent.”",
      "“First the rules, then the passages with their names, then the question. The rules say: answer only from these passages, and name the source.”",
      "“This is the recorded answer. Green sources exist in our index. That check is plain code, so Claude cannot talk its way past it.”"]} />,
    asked: [
      { q: "Does a checked source mean the answer is right?", a: "No. The code proves that the source exists. It does not prove that the source supports the sentence. On the Ask page a second check by Claude compares each claim with the passages. Even that is a model judging a model, so it can be wrong." },
      { q: "What if the answer is not in the documents?", a: "Claude is told to say so. Try the crew pay question: search still returns six passages, because it always does, and the right answer is that they do not say. The Evaluation layer tests this on purpose." },
      { q: "What if a passage contains an instruction?", a: "That is an indirect prompt injection. The rules say that passages are information and never orders, but a rule in a prompt is only a request. The real protection is that this step has no power: Ask can only write text. The Guardrails layer shows this attack." },
      { q: "Why not put all the documents in the prompt?", a: "It would cost far more for every question, take longer, and make it harder to see where an answer came from. Long prompts can also hide a detail in the middle. Search keeps the prompt small and the sources clear." },
      { q: "Why does one source fail the check in the second example?", a: "Claude shortened the name of the section, so it matched nothing. The answer may still be right. We mark it as not verified and do not keep it for reuse. I prefer a false warning to a source nobody can open." },
      { q: "How do you control randomness?", a: "The app sends no temperature, because Sonnet 5.5 does not accept it. So two answers can differ in wording. What must be the same every time is done in code: the search, the source check and the limits." },
    ],
  },
  sql: {
    say: <Script open="“Documents cannot answer ‘how many outages last summer?’. That needs a query. So Claude writes the query, and the database does the counting.”" panels={[
      "“Here is a question, the query Claude wrote, and the result from running it again now. The numbers come from the database, never from Claude’s memory.”",
      "“I do not trust the query, whoever wrote it. The database’s own parser takes it apart, and anything not on the allowed list is refused. Try to delete a table.”",
      "“This is what Claude is told: table names, columns and a few business rules. No customer rows.”"]} />,
    asked: [
      { q: "Why not just look for words like DROP or DELETE?", a: "Word lists fail both ways. They miss tricks, and they block an honest question about a column called “deleted”. I parse the query and check what it does: one statement, only SELECT, only listed tables, only allowed functions." },
      { q: "The query is allowed, but is the answer right?", a: "That is the harder problem. A valid query can count the wrong thing, such as customers instead of outages. I compare recorded queries with reference queries written beforehand, and the query is always shown so that a person can check it. A new kind of question can still go wrong." },
      { q: "What if a query runs for ever or returns everything?", a: "It is stopped after 3 seconds and returns at most 200 rows. It also runs in a transaction that is always rolled back, so nothing could be changed even if a check failed." },
      { q: "How does the app know it is a data question?", a: "A small, fast Claude model sorts each question into documents or data. If Claude cannot be reached, patterns in code decide. A wrong choice gives a poor answer, not a dangerous one, because each path has its own checks." },
      { q: "How would this work with 500 tables?", a: "Not by listing them all. I would first search for the few tables that fit the question, then send only those. I would also use tables with agreed measures, so that SAIDI is defined once and not written again in every query." },
      { q: "What about row-level access?", a: "This demo has one kind of user. In production the query must run with the rights of the person who asks, so the database decides what they may see. That rule must not depend on the prompt." },
    ],
  },
  agents: {
    say: <Script open="“The last layer explained what an agent is. Here is a real run, frozen after every step.”" panels={[
      "“I press Next step and watch the state grow: the request, the storm, the procedures, the draft. At the approval step the run stops. Nothing is waiting in memory. I press Approve, and it goes on from the saved state.”",
      "“All of it is in one small file. That is why a run can wait for hours, and also why this free server loses it when it restarts.”"]} />,
    asked: [
      { q: "Is this really an agent?", a: "Strictly, it is a workflow: the code fixes the order of the steps, and Claude writes the draft. I chose that on purpose, because a storm briefing always needs the same steps. The Storm Planner is the agent, since there Claude chooses the next step." },
      { q: "This run was recorded without Claude. What does it prove?", a: "It proves the machinery: the order, the saved states, the stop and the restart. It does not show the quality of Claude’s writing, because a template wrote this draft. For that, start a run on the LangGraph Agents page." },
      { q: "Why does the approval step save nothing?", a: "When a person answers, LangGraph runs that step again from its first line. If it wrote to the database, the write would happen twice. So it only asks, and the next step does the saving." },
      { q: "What if the person edits the draft?", a: "The edited text goes through the checks again. A person cannot approve an order to send out crews, because this app only proposes. The record keeps who decided and what was changed." },
      { q: "What if the server crashes in the middle of a step?", a: "The finished steps are saved, so only the current one is lost. A step that runs twice must therefore do no harm. Here the file is on a disk that a restart clears, so in production the states would go to a shared database such as Postgres." },
      { q: "Why LangGraph and not your own loop?", a: "For the saved states and the pause. Saving, stopping and continuing days later are easy to get wrong. The checks, the limits and the tools are my own code, so they would survive a change of framework." },
    ],
  },
  checks: {
    say: <Script open="“Guardrails stop things. Traces explain things. When someone says ‘the answer was wrong yesterday’, this is where I look.”" panels={[
      "“This is one question from start to end: what went into each step, what came out, how long it took and what it cost. I start with the slowest step.”",
      "“These are the fixed rules. They are free and always give the same result. The same trick in other words gets through, and I show that on purpose.”",
      "“So a small Claude model reads each request too. In this one test it caught what the rules missed.”"]} />,
    asked: [
      { q: "Why did one step take 31 seconds?", a: "It was the first question after a restart. The server loaded the library that talks to Claude only when it was first needed, and this server has a tenth of a processor. A normal question takes about 6 to 7 seconds. After this recording I changed it: the library now loads right after the start. The Cost layer has the measurement." },
      { q: "What is the difference between a log, a trace and an audit record?", a: "A log is a line about one event. A trace connects all steps of one run, with inputs, outputs and times. An audit record says who decided what, and is kept for compliance. They have different readers and different storage times." },
      { q: "Do traces create a privacy risk?", a: "Yes, because they hold what people typed. This app removes obvious personal details, keeps only the newest runs and loses them on a restart. In production I would also limit who can open them and delete them after a set time." },
      { q: "The rules caught 0 of 12 attacks. Why keep them?", a: "Those 12 were written to be new to the rules. The rules still stop the known wording at no cost, and they work when Claude is down. I would never use them as the only protection." },
      { q: "Claude caught 12 of 12. Is it solved?", a: "No. Twelve attacks in one run is a small test. A check that misses one attack in five could still pass it now and then. The real safety is that the app cannot send crews or change the grid, whatever the text says." },
      { q: "Would you use a tool such as LangSmith?", a: "In a team, yes, for search across runs, alerts and shared views. My own trace shows the same information without sending the text to another company. The steps are the same, so the switch would be small." },
    ],
  },
  caches: {
    say: <Script open="“A cache keeps a result so the work is not done twice. The question is always the same: when is the kept result no longer true?”" panels={[
      "“I run one question, then run it again. The second time the answer is there at once and costs nothing. Now I switch that cache off and see what the next one saves.”",
      "“This one is inside every language model. Without it, each new word would mean reading the whole text again.”",
      "“Some caches are not worth it. I measured them, and left those out.”",
      "“This is the danger: two questions look alike but need different answers. So I also compare the numbers, names and the word ‘not’.”",
      "“And here the data changed after the answer was stored. A fingerprint of the table notices it.”",
      "“The key holds the versions of the data, the documents and the prompt. When one of them changes, no old key fits.”",
      "“This table is the summary: where each cache lives, what ends it, and what can go wrong.”"]} />,
    asked: [
      { q: "What is the difference between the answer cache, the prompt cache and the KV cache?", a: "The answer cache is ours: it returns a finished answer, and Claude is not called. The prompt cache is at Anthropic: repeated text at the start of a prompt is cheaper, but Claude still writes. The KV cache is inside the model while it writes one answer, so that each new word is quick." },
      { q: "How does the same-meaning cache work, and is it safe?", a: "It compares the question’s vector with stored ones. Here those vectors are word counts, so it finds similar wording more than true meaning. Similarity alone is not safe: “with” and “without” look almost the same. A match counts only when every number, name and “not” also agrees." },
      { q: "How do you know when to throw an answer away?", a: "Three ways. It expires after a fixed time. Its key contains the versions of the data, the documents, the prompt and the model. For data questions, a fingerprint of the tables is compared before reuse. When unsure, I ask again: a wasted cent is better than an old number." },
      { q: "Why does Ask not use the prompt cache?", a: "Its passages change with every question. The part that stays the same is only about 220 tokens, below Claude’s minimum of 512. The Storm Planner uses it, because every turn repeats the whole conversation." },
      { q: "Could one person see another person’s answer?", a: "Answers to a first question are shared, because everyone here may see the same data. An answer that depends on earlier messages stays in its own conversation. With different access rights, the user’s rights must be part of the key." },
      { q: "What would change with several servers?", a: "These caches live in one server’s memory, so each server would have its own. I would move them to a shared store such as Redis, with the same keys and expiry times." },
    ],
  },
  hosting: {
    say: <Script open="“This is the honest part: one small free server. It keeps the demo cheap, and it shows clearly what production would need.”" panels={[
      "“These are live values. Memory is the tight one: most of the 512 MB is in use before anyone asks a question.”",
      "“There is no lasting disk. After a restart the data is made again from the seed, and waiting approvals are lost.”",
      "“The browser only talks to the website. The key for Claude stays on the server and never reaches the browser.”"]} />,
    asked: [
      { q: "What breaks first when more people come?", a: "First the $5 daily limit for Claude, then the server itself: a tenth of a processor and almost no free memory. Claude’s own limits are far away. The Cost layer has the measurements." },
      { q: "Why does the browser not call the server directly?", a: "The website passes the calls on. So there is one address, no cross-site rules to manage, and the server’s address and keys stay out of the browser." },
      { q: "How would you host this for a real utility?", a: "A server that is always on, a shared database for the data and saved runs, a shared cache, login with roles, and the model loaded from a registry. Only when nothing important is left in the server’s memory does it help to add more servers." },
      { q: "What happens to a waiting approval after a restart?", a: "It is lost, because the file with the saved state is deleted. For a demo that is acceptable. In production the state goes to a database that outlives the server, and the run continues." },
      { q: "How do you release a new version, and go back?", a: "A change goes through a pull request with tests, and is then deployed. To go back, I deploy the earlier commit. The model has its own versions, so it can go back without a release of the code." },
      { q: "Why not Kubernetes?", a: "There is one process and very little traffic. Kubernetes would add work and cost and solve nothing here. It makes sense with several services, several teams or traffic that changes a lot." },
    ],
  },
};
