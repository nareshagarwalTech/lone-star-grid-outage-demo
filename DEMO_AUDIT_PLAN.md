# Demo audit plan: senior technical panel

Phase 1 result, 23 Dec 2026. No application code has been changed. Audited: `main` plus PR 43 (the interactive diagram on `/architecture`, still an open draft).

## 1. Verdict

The core is real and holds up: hybrid search with measured scores, two LangGraph workflows that pause for a person, a tool-choosing Storm Planner, 18 failure scenarios, and honest cost figures. What would hurt in front of a panel is different:

1. **Your private interview notes appear in Demo mode.** Ask uses `web/lib/learning.ts` as a source. On the live site, "What is the biggest weakness of this demo?" answers with your prepared answer and cites that file.
2. **Some screens claim controls the app does not have**, such as a promotion gate, a release gate, automatic labels and a permanent audit log. A panelist who checks the code would find this.
3. **Pages lose their state** when you leave, refresh, reset or lose the connection.
4. **RAG arrives late and nothing leads to the next page.** All 20 pages would take roughly 45 to 60 minutes (an estimate).

### What was checked

- Baseline is clean: 246 backend tests, lint, types and build pass. All 22 pages load in both modes at 1440 and 1280 wide with no console errors, apart from map tiles my test environment blocks.
- Four read-only reviewers: presenter, AI architect, ML platform and security, UX and QA.
- I confirmed these myself: the interview notes in Ask (live site), the refused fair question (live site), the drift warning (live site), the SQL bypass and its fix (scratch copy). In the code: unchecked briefing edits, guardrail order, automatic promotion, calibration on the same rows, preset stacking, the wrong segment, and the missing end-of-run check. Other items rest on a reviewer's evidence.
- **Not tested:** a full agent or planner run with real Claude, waking from sleep on the live site, Safari, and the Databricks workspace.
- My four live questions are in the live site's public trace list until the server restarts.

### Severity

**P0** breaks or embarrasses a live demo. **P1** is a claim or depth gap a panel would press on. **P2** is story and polish. Size: S small, M medium, L large.

## 2. How I read three of your rules (correct me if wrong)

1. **Technical proof in Demo mode.** Scores, traces, settings and costs may appear in Demo mode inside a closed "Under the hood" drawer. Talking points and likely questions stay in Learning mode only.
2. **No visible mode switch.** Demo mode should not show "Switch view" buttons or the Demo / Learning choice. The shortcut (Ctrl/Cmd+Shift+L) and `?mode=learning` stay.
3. **Only claim what runs.** Anything not built is labelled "Not built, and why". Nothing is simulated to look real.

## 3. Demo path and menu

**25-minute path (9 stops).** Everything else stays one search away.

| Minutes | Stop | What it proves |
|---|---|---|
| 0-2 | `/architecture`, play "Someone asks a question" | The whole system |
| 2-4 | `/`, open the top line | Real model score and its reasons |
| 4-6 | `/storm` | Forecast to crew plan |
| 6-7 | `/model-lab` | Metrics and threshold |
| 7-12 | `/ask` | Basic RAG, SQL route, cache, refusal |
| 12-16 | `/rag-quality` | Advanced RAG, measured |
| 16-19 | `/agents` | Fixed workflow, human approval |
| 19-22 | `/planner` | Agent that chooses its own tools |
| 22-25 | `/failures` | Limits, stated openly |

**Menu, basic to advanced:** Data & model, then RAG (Ask, RAG Quality), then Agents (LangGraph Agents, How Agents Work, Storm Planner), then Production (Failures, Drift, Audit, Architecture, Walkthrough).

## 4. Findings by page

### Every page

| ID | Sev | Finding | Fix | Size |
|---|---|---|---|---|
| G1 | P0 | Anyone with the address can reset, retrain, approve or inject bad data, even mid-demo. Only the Storm Planner has a spending cap. | Presenter passcode, checked on the server, for actions that change shared state. Ask stays open, with a per-visitor limit and one daily Claude cap. | M |
| G2 | P0 | `/traces`, `/interview-prep` and `/model-deep-dive` show a "Switch view" button in Demo mode that reveals the Interview Q&A menu. Settings shows "Demo / Learning" beside the Technical view. | Remove both from Demo mode; keep the shortcut. | S |
| G3 | P0 | After Reset Demo, results and the Ask chat stay on screen under a "Normal Day" badge (seen on `/storm` and `/ask`). | Clear page results and chat on reset. | S |
| G4 | P1 | Quick search found no page for 24 of 32 technical topics tried, including reranker, RRF, chunking, cache and prompt injection. | Topic entries that open the exact panel. | M |
| G5 | P1 | Proof is scattered, and full traces are hidden in Demo mode. | One shared "Under the hood" drawer. It reuses the existing trace view, scores and settings. | M |
| G6 | P1 | Backend tests, web build and evals never run on pull requests. Only Databricks checks do. | GitHub workflow: tests, lint, build and the evals that need no key. | S |
| G7 | P1 | Restart losses and single-server limits are spread over several pages. | One "What changes in production" table on `/architecture`, linked from the drawers. | S |
| G8 | P2 | No cue to the next page; menu names differ from page titles; two pages are both "Step 2". | New menu groups, matching names, a quiet "Next" link, no step numbers. | M |
| G9 | P2 | With the weather feed off, Storm shows 1 flagged line and looks broken. | Reuse the notice from What-If on Storm, Planner and Playground. | S |
| G10 | P2 | Leaving loses the chosen tab or opened run on `/agent-evals`, `/failures`, `/planner` and `/architecture`. | Keep the choice in the address. | S |

### Basic: data and model

| ID | Page | Sev | Finding | Fix | Size |
|---|---|---|---|---|---|
| B1 | `/storm` | P0 | Leaving or refreshing loses the results, plan and critical sites. | Load the active storm's plan on arrival. | M |
| B2 | `/playground` | P0 | Presets stack while only the last is highlighted. After "Trim", "Storm intensifies" shows risk going down. | Start each preset from the real values. | S |
| B3 | `/patrol` | P0 | For a line outside the plan, one click can log the finding on a different line. | Act only on the chosen line. | S |
| B4 | `/model-lab`, `/training` | P1 | Brier score and calibration chart use the same rows that fitted the calibrator, yet read as hold-out. PR-AUC is not affected. | Say so on the card now. Then use a separate time slice and publish the new numbers. | S, then M |
| B5 | `/model-lab` | P1 | Headline metrics are driven by storms. A reviewer measured PR-AUC 0.813 on storm days and 0.039 on quiet days. Precision@96 (92%) comes from 5 dates in one storm. | Drawer with a storm / quiet table and the date basis. | S |
| B6 | `/model-lab` | P1 | Logistic regression ties LightGBM on ROC-AUC (0.932) and Precision@96. "Why LightGBM?" has a thin answer. | One honest line: same at crew capacity, better PR-AUC (0.651 against 0.563). | S |
| B7 | `/training`, `/model-lab` | P1 | Every retrain goes live, even if worse. No way back. | Promotion gate: compare PR-AUC and Brier, keep the old model if worse, add "Make active". | M |
| B8 | `/data-hub` | P1 | "Every defect accounted for" sits beside 25 injected and 32 caught, unexplained. | Find the cause, explain the extras, hide the raw JSON. | S |
| B9 | `/storm`, `/patrol` | P2 | Raw validation errors reach the screen. Picking another storm leaves the old storm's results unlabelled. | Limit inputs, plain messages, name the storm on results. | S |
| B10 | `/` | P2 | Drawer numbers are cut off, the Top 20 table scrolls sideways, and it says "Normal day" during a storm. | Wrap values, fewer columns, label follows the mode. | S |
| B11 | `/model-lab`, `/training` | P2 | Base rate is 4.0% on one page and 2.4% on the other. | Label the period each one covers. | S |
| B12 | `/what-if`, `/patrol` | P2 | Errors stay after the server recovers. | Shared error box with Retry. | S |

`/data-feeds` had no finding of its own.

### Intermediate: RAG

| ID | Page | Sev | Finding | Fix | Size |
|---|---|---|---|---|---|
| R1 | `/ask` | P0 | Interview notes are cited in Demo mode (confirmed live). | Remove `learning.ts`, `deepdive.ts`, walkthrough narration and the interview parts of `BUILD_SPEC.md` from the index. Goes with R4. | M |
| R2 | `/ask` | P0 | Fair questions are refused. "What is the API key used for?" is blocked live. | Narrow the rules; add these as must-answer tests. | S |
| R3 | `/ask` | P0 | Reloading mid-answer leaves the question unanswered for good. Errors have no Retry, and slow answers show no timer. | Mark it interrupted with "Ask again"; add Retry and a timer. | M |
| R4 | `/ask`, `/rag-quality` | P1 | The index is out of date: it lacks the code for the planner, cache, SQL route and failures. In a reviewer's test, a rebuild alone cut recall from 91.3% to 83.8%. | Rebuild with R1, relabel, re-record and re-judge as one change. Publish whatever the scores are. | L |
| R5 | `/ask` | P1, security | The SQL check can be bypassed to read a file on the server. I confirmed it on a scratch copy with hand-written SQL; an attacker would still have to get Claude to write it. | Turn off file and network access in the database, lock that setting, tighten the check, add tests. Blocked in my test. | S |
| R6 | `/ask` | P1 | Follow-ups search with the raw words, so "why is that?" finds unrelated text. | The router also returns a full, standalone question. Show it in the drawer. | M |
| R7 | `/rag-quality` | P1 | No reranker, and ranking is the weak spot: MRR 0.63 and nDCG 0.40 against targets of 0.70. | Small reranker with an on/off switch and before/after ranks. On by default only if it helps on held-out questions. | M |
| R8 | `/rag-quality` | P1 | Settings were chosen on the same 27 questions used for the score. The AI judge has no human check. | Add held-out questions, state who wrote and judged them, and give you about 20 answers to label. | M |
| R9 | `/ask` | P1 | Retrieved text cannot be opened in Demo mode, there is no filter by source type, and "verified" only means the source exists. | Expandable passages with scores, a source filter, and separate "exists" and "was retrieved" marks. | S |
| R10 | `/ask` | P1 | The eval for generated SQL (8 questions) has no result on screen. | Record a run and show it with its size. | S |
| R11 | `/ask` | P1 | One slow query can block the whole app for up to 10 s. A slow Claude call can wait 120 s, with up to 3 tries. | 3 s for SQL; 45 s and one retry for Claude, then the existing fallback. | S |
| R12 | `/ask`, `/architecture` | P1 | The showcase question "How does Storm Mode avoid leakage?" ranks an unrelated passage first. A suggested question is a known bad answer. | Replace both with tested questions. | S |
| R13 | `/traces` | P1, privacy | Anyone can read every visitor's questions. | Show question text only with the presenter passcode (needs G1). | S |
| R14 | `/ask`, `/rag-quality` | P2 | Long answers open at the end. The sliders sit about 1,600 px down. | Scroll to the start of the answer; add jump links. | S |

### Advanced: agents

| ID | Page | Sev | Finding | Fix | Size |
|---|---|---|---|---|---|
| A1 | `/agents` | P0 | If the connection drops mid-run, a step says "working…" forever. | Treat a missing final event as a failure and offer "Run again". | S |
| A2 | `/agents`, `/planner` | P0 | A server error shows only "502" for about 9 s, then nothing. | Lasting plain message with Retry. | S |
| A3 | `/agents` | P0 | Leaving loses every step, though the approval is still waiting. | Rebuild the steps from the saved run. | M |
| A4 | `/agents` | P0 | Running a briefing silently switches the whole app to that storm, even if you reject it. | Keep the current mode. | M |
| A5 | `/agents` | P1 | Text edited by the approver is issued without the safety check. | Check the edited text before issuing. | S |
| A6 | `/agents`, `/planner` | P1 | The screen says fixed rules run before Haiku. The code calls Haiku first. | Run rules first; skip Haiku when they block. | S |
| A7 | `/agents`, `/audit` | P1 | The issued briefing and the human's edit cannot be found afterwards. The approver has no name, and the log still says "awaiting approval". | Show original against edited, record a name, update the status. | M |
| A8 | `/agents` | P1 | Demo mode shows only ranks and event names: no state, prompt or checkpoint. | Trace view in the drawer (G5). | M |
| A9 | `/agents` | P1 | A stored draft can return after the Claude model or procedures change. | Add both to the cache key. | S |
| A10 | `/agent-evals` | P1 | "100% blocked" is 10 known attacks. A reviewer's 15 rewordings all passed the fixed rules; the Haiku check was not tested. | Add a held-out attack set, run it through rules and Haiku, and show both results with their size. | M |
| A11 | `/planner` | P1 | Prompt caching is real but its token savings are not visible. | Show cached and new tokens. Needs new recorded runs; the last 12 averaged $0.027 each. | S |
| A12 | `/planner` | P1 | One recorded plan passes every check while Claude's note says a 45 mph rule bans the work. | Show the "patrols finish before the storm" assumption beside the checks. | S |
| A13 | `/planner` | P1 | No MCP. The tools are already separate from Claude and LangGraph code. | Small read-only MCP server over those tools, with a live tool list in the drawer. **Optional.** | M |
| A14 | `/agent-evals` | P1 | Hybrid ties with keyword search on 18 procedures, which invites "hybrid does nothing". "Groundedness" means two different things. | Explain the small set, link to RAG Quality, rename one. | S |
| A15 | `/agents` | P2 | Approve sits about 1,600 px down. | "Waiting for your decision" bar that jumps to it. | S |

### Production

| ID | Page | Sev | Finding | Fix | Size |
|---|---|---|---|---|---|
| P1 | `/drift` | P0 | A clean normal day says "Retraining Recommended" with 7 of 26 features red (confirmed live), because one day is compared with about two years. | Compare with the same season. Base the advice on score drift, which is very low (0.012). | M |
| P2 | `/architecture`, `/training`, `/agent-evals`, `/audit`, `/walkthrough` | P1 | Untrue or overstated wording (section 5). | Correct it. | S |
| P3 | `/architecture` | P1 | No Demo answer on sharding, KV cache, multi-agent handoffs, long-term memory or multimodal input. | One "Not built, and why" drawer (section 6). | S |
| P4 | `/walkthrough` | P2 | Shows PR-AUC 0.56; Model Lab shows 0.65. They are different models. | Label it "Databricks run". | S |
| P5 | Live server | P1 | The free server sleeps after about 15 minutes idle. The drift page took 8 s on my first call. | "Get ready" check that warms each page and reports what is ready. An open tab calls the server every 5 s, which should keep it awake; I will test that. | S |

`/failures` is the strongest page for this panel and needs nothing beyond G10.

## 5. Wording to correct

| On screen now | What is true |
|---|---|
| A model is promoted only if it beats the current one and is signed off | Every retrain goes live. Becomes true for the comparison after B7. |
| Crew findings become labels automatically | They update that line's score and are stored. Training does not read them. |
| A new forecast triggers scoring automatically | A person starts it. |
| Release gate; "a test the next version must pass" | Evals are run by hand. Becomes true for the no-key evals after G6, if you require the check on GitHub. |
| Audit rows can never be edited or deleted | The app only adds rows. Reset rewrites the table, and a redeploy loses it. |
| A paused approval survives a restart | A process restart, yes. A redeploy on this host, no. |
| A procedure is cited for each statement | At least one citation in the draft, and each one must have been looked up. |
| Every answer cites the file and section | Claude is told to; the app checks that cited sources exist. |
| LangSmith traces are in this demo | LangSmith is switched off. The app uses its own recorder. |
| Two LangGraph agents | Two approval workflows, plus the Storm Planner. |
| Learning notes: one-click rollback, nothing ships unless evals pass | Not in this app. Say "In production I would". |

## 6. Depth: build, surface or say no

| Topic | Today | Plan |
|---|---|---|
| Hybrid search, rank fusion, answer cache, SQL route, approval, tool calls, cost | Real | Surface in drawers |
| Chunking | Real; no way to open a chunk | Surface (R9) |
| Reranker, follow-up rewriting, metadata filter | Missing in the web app | Build small (R7, R6, R9) |
| Prompt-prefix caching | Real in the Storm Planner | Surface (A11) |
| MCP | Missing | Optional small build (A13) |
| Neural embeddings, managed vector index, PDF parsing | Databricks code only | Honest note |
| Sharding, approximate search | Not needed at about 1,000 chunks | Honest note |
| KV cache | Runs inside the model provider | Honest note |
| Multi-agent handoffs, long-term memory | Missing | Honest note; no task here needs them |

## 7. Batches after approval

Each batch is tested before the next starts.

1. **Safe to show:** all P0 items except R1, plus R5 and all of section 5. As a stopgap for R1, the notes are filtered out of Ask search at once.
2. **Ask and RAG:** R1 with R4, then R6 to R12 and R14.
3. **Under the hood:** G4, G5, G7, B4 to B8, A5 to A12, A14, P3 and R13.
4. **Story:** menu, "Next" links, P5 and the remaining P2 items.
5. **Checks:** G6 is added early. Then the browser smoke test, a re-run of the AI architect and UX reviewers, and `DEMO_CHEAT_SHEET.md`.

The work builds on PR 43, so merging it would also bring in PR 43. The live API needs a manual deploy after merging. I will ask before merging or deploying.

**Costs money:** re-recording Ask answers, the attack set and planner runs uses your Claude key. I will give an estimate before running them.

## 8. Your choices

| Choice | Recommendation |
|---|---|
| Presenter passcode (G1) | Yes. You would add one secret on Render. |
| MCP server (A13) | Leave out unless the role stresses it. |
| Paid Render plan | Not needed if the "Get ready" check works. It would remove the sleep. |
| Banner text "Not an EY or Eversource system" | Your project rule, so it stays. It may prompt the question "why those two?" |
