// What Learning mode adds to each step of "Agent tools and memory": a way to say it aloud, and hard follow-up questions.
// Every answer ends with what to open as proof. Numbers come from the server. Demo mode never shows any of this.
import Link from "next/link";
import { usd, type Overview } from "@/lib/insideAgentTools";
import type { WalkStep } from "../Walk";
import { calls, example, link } from "./shared";

/** What to open while saying the answer. */
const Show = ({ step, href, children }: { step?: string; href?: string; children: React.ReactNode }) => (
  <span className="mt-1 block text-foreground">Show it: <Link href={href ?? `/inside?layer=tools&step=${step}`} scroll={Boolean(href)} className={link}>{children}</Link></span>
);

export function notes(o: Overview): Record<string, Pick<WalkStep, "say" | "asked">> {
  const run = example(o), s = o.recorded.summary, l = o.limits, v = o.saved;
  const plain = run.turns.reduce((a, t) => a + t.usd_no_cache, 0), paid = run.turns.reduce((a, t) => a + t.usd, 0);
  const inOne = Math.max(...o.recorded.runs.flatMap((r) => r.turns.map((t) => t.calls.length)));
  const total = o.recorded.runs.flatMap(calls).length;
  return {
    short: {
      say: `Think of a very capable adviser in a room with no phone and no computer, only a slot in the door. The adviser passes out a note: “please look up the hospital lines”. An assistant does it and passes the answer back in. After ${run.turns.length} notes the adviser passes out a finished plan. Claude is the adviser, and our code is the assistant. The assistant also has rules about which notes it will act on.`,
      asked: [
        { q: "Isn’t an agent just a chatbot with extra steps?", a: <>A chatbot answers from what it was given. An agent can go and get a fact, see that its first try failed, and try again. The difference is the loop, not the model.<Show step="loop">the water plants run, where the first plan failed</Show></> },
        { q: "Follow-up: could you have done this with one good prompt?", a: <>For a simple goal, yes, or with no AI at all. One prompt cannot see the result of a check, because the plan has to exist before it can be checked. That feedback is what the loop is for.<Show step="graph">where the simple ranked list was nearly as good</Show></> },
        { q: "Does Claude calculate the risk?", a: "No. Every probability comes from the trained risk model. Claude chooses which crews do what, and code builds and checks the plan." },
        { q: "What is the worst thing this agent can do?", a: <>Propose a poor plan with a convincing explanation. It cannot send a crew, because no such tool exists. A person approves each plan, and sees the checks next to it.<Show href="/planner">a plan with its checks</Show></> },
      ],
    },
    tool: {
      say: "A tool description is like a job card on the wall: the name of the job, when to ask for it, and a form with the boxes to fill in. Claude reads all the cards and fills in one form. It never sees who does the job, or how.",
      asked: [
        { q: "How does Claude know how to use your tools? Did you train it?", a: <>I did not train it. The model was already trained to use tools in general. My tools are described in the request, as a name, a sentence and a JSON schema.<Show step="tool">the text for any tool</Show></> },
        { q: "Follow-up: so what if the description is bad?", a: "Then Claude picks the wrong tool or fills it in badly, and no error tells you. So I treat descriptions as code. They are versioned, and after a change the test goals should be run again. That run costs money, so it is started by hand." },
        { q: "Why JSON Schema and not free text?", a: "Code can check it. A zone is one of eight names, a crew count is a whole number from 0 to 60, and unknown fields are refused. With free text I would have to guess." },
        { q: "Follow-up: does the schema guarantee a valid call?", a: <>No, not as I use it. I did not turn on strict mode, so I check each call again in code. Even strict mode would only guarantee the form. A well-formed call can still be wrong, such as 20 crews when the goal says 12.<Show step="wrong">“Changing the goal”</Show></> },
        { q: "How many tools are too many?", a: `There is no fixed number. Each one costs tokens on every call and makes the choice harder. I have ${o.tools.length}. Anthropic suggests looking at tool search from about ten, where Claude finds descriptions when it needs them. Here all of them are small and often used, so I send them all.` },
      ],
    },
    call: {
      say: "Claude does not run anything. It writes a note that says: tool number so-and-so, with these values, please. Then it stops. Our program reads the note, does the work, and sends back an answer with the same number on it. That number matters when there are several notes at once.",
      asked: [
        { q: "Does Claude execute the function?", a: <>No. That is the most common misunderstanding. Claude writes a request as data. My code decides whether to run it. That is also why the safety checks belong in my code.<Show step="call">the request and the answer side by side</Show></> },
        { q: "Follow-up: then why does the result have the role “user”?", a: "The conversation has two speakers: Claude, and everyone else. A tool result comes from outside Claude, so it goes in on the user side. The block type tool_result tells Claude that no person wrote it." },
        { q: "What happens if you forget a result?", a: "The API refuses the next request. Every tool_use needs a tool_result with its id in the next message. So a tool that crashes still has to return something, and my code returns an error message." },
        { q: "Can a tool result contain instructions that fool Claude?", a: <>Yes, that is indirect prompt injection. Here the tools return our own data and our own procedures, so the risk is low, but the rules do not depend on that. No tool can act on the grid, and code checks each plan. A tool that reads emails or web pages would need much more care.<Show href="/inside?layer=checks">the recorded attacks</Show></> },
      ],
    },
    loop: {
      say: "It works like cooking and tasting. Look at where you are, choose one step, taste the result, choose the next one. The recipe is not written down. What is written down is when to stop, and who has to approve the dish.",
      asked: [
        { q: "What is this pattern called?", a: "ReAct, short for reason and act. The model thinks, asks for an action, sees the result and thinks again. The alternative is plan-and-execute, where all steps are planned first. Here a failed check should change the next step, so I chose the loop." },
        { q: "Follow-up: is the “reason” Claude shows its real reasoning?", a: "Not necessarily. It is a sentence written for the reader, in a field that I added. It is useful for following a run, but it is not proof of what happened inside the model. The proof is the call and the check result." },
        { q: "The same goal twice: do you get the same steps?", a: `Not guaranteed. The tools give the same answers every time (${v.replay.same} of ${v.replay.calls} when I ran them again), but Claude may choose differently. So I check the plan, not the path.` },
        { q: "Why did you write your own loop and not use a ready-made agent?", a: "I need limits for cost and time, an approval step and a saved state between the steps. LangGraph gives me the states and the pause. The loop inside is short, and I can explain every line of it." },
        { q: "Can it call tools in parallel?", a: `Claude may ask for several at once, and the code accepts that. In the recorded runs it asked for ${inOne} at a time, always. If it did ask for more, my code would run them one after the other.` },
      ],
    },
    wrong: {
      say: "When a form is filled in wrongly, a bad office throws it away. A good office sends it back with a note: “this zone does not exist, here are the eight that do”. The second one gets a correct form next time. My error messages are written for Claude to read, and they say what to change.",
      asked: [
        { q: "Why send the error to Claude instead of stopping?", a: <>Most mistakes are easy to fix once you know what was wrong. In the recorded run, the message named the missing line, and two decisions later the plan passed.<Show step="wrong">the repaired plan</Show></> },
        { q: "Follow-up: what if Claude keeps making the same mistake?", a: `The limits end the run. For the text of a plan there is a special rule: at the third failed try, code writes a plain summary instead. The plan had already passed, so it would be a pity to lose it over one sentence.` },
        { q: "Could Claude cheat, and make the goal easier so the plan passes?", a: <>I expected that, so the goal is locked when the first plan exists. The number of crews is also compared with the officer’s own words. Other limits are not compared word by word, so a misread limit is possible. That is why the page shows how the goal was understood.<Show step="wrong">“Weakening the goal later”</Show></> },
        { q: "Your check refused “about 5%”, which was roughly right. Isn’t that a bug?", a: "It is a price I chose to pay. Code cannot tell a sound estimate from an invented number, so it accepts only numbers that a tool returned. The cost was one more decision. The other way round, an invented number could reach an officer." },
        { q: "Follow-up: does that check catch every false statement?", a: "No. It checks numbers, names and procedures, not the meaning. “Plan 2 is better than plan 1” with correct numbers can still be false, and I have seen one such sentence in a recorded run. The person who approves is the last check." },
      ],
    },
    limits: {
      say: "You give a taxi driver a budget, not only an address. Mine has four: number of decisions, number of tool calls, time and money. The driver is told that the budget is nearly used up, so there is a chance to finish properly. Then the ride ends, whatever the driver says.",
      asked: [
        { q: "How do you know the limits work, if no recorded run reached them?", a: <>I tested it. I replaced Claude with a stand-in that asks for the forecast for ever. The loop warned it after {v.stuck.warned_after} decisions and ended the run after {v.stuck.turns}.<Show step="limits">the test</Show></> },
        { q: `Follow-up: is ${usd(l.usd, 2)} a hard limit?`, a: "Almost. It is checked before each decision, so the last one can go over it by its own price, a cent or so. A truly hard limit would need a reservation before the call." },
        { q: "And the limit for a day?", a: `It is ${usd(l.daily_usd, 2)}, counted in memory. A restart sets it back to zero. For a demo that is acceptable. In production it belongs in a database, or in the spending limit of the API account.` },
        { q: "Claude is down. What does the user see?", a: "Each call has a timeout and one retry. If that fails, the run ends with a plain message. If a plan had already passed, it still goes to the person, with a summary written by code." },
      ],
    },
    graph: {
      say: "A train or a taxi. The storm briefing is a train: the same stops every time, cheap, predictable, easy to test. The planner is a taxi: it takes the route that fits the goal, and you do not know beforehand how long it will take. If a train goes there, take the train.",
      asked: [
        { q: "When would you not use an agent?", a: <>When I can write the steps down. Then a fixed graph is cheaper, faster and easier to test. The briefing always needs the same facts, so there is nothing to choose.<Show href="/inside?layer=agents">the briefing’s fixed steps</Show></> },
        { q: "Follow-up: then justify the planner.", a: "Goals differ in kind: a wind limit, crews in reserve, water plants first with one zone per crew. The ranked list ignores such limits, and it broke one in 4 of the 8 plans. For “cover the most customers” the agent’s gain was small, and I would not pay for it alone." },
        { q: "Why LangGraph at all?", a: "For two things that are hard to write well: saving the state after each step, and pausing for a person. Without those needs, a plain loop in Python would be enough." },
        { q: "How do you test something that takes a different route each time?", a: `I test the parts that must never vary, such as tools, checks and limits, with normal tests and a stand-in for Claude. Then I run ${s.goals} goals with the real model and judge how they end. ${s.ended_as_expected} of ${s.goals} ended correctly, one run each. That is a small sample, and I would want many runs per goal before quoting a rate.` },
      ],
    },
    state: {
      say: "It works like a computer game that saves after every level. The save file holds everything the run knows. You can switch the console off and go on tomorrow, but only from a save point, and only with what was written into the file.",
      asked: [
        { q: "What exactly is a checkpoint?", a: <>A copy of the run’s state after one step, plus which step comes next. It is stored under the id of the run, called the thread id.<Show step="state">the size of each one</Show></> },
        { q: "Follow-up: you store the whole conversation every time. Does that scale?", a: "Not for very long runs. Every state repeats all earlier messages, so the total grows much faster than the run. For runs of a few kilobytes it does not matter. For long ones I would store messages once, and delete the states of finished runs." },
        { q: "Is the state always on disk when the step ends?", a: "Not to the millisecond. By default LangGraph writes it in the background while the next step starts, so a crash at a bad moment can lose the newest one. There is a “sync” setting that waits for the write. I use the default." },
        { q: "Why are the plans not in the state?", a: "They are tables that the tools work with, and I kept them in memory because it was simpler. The price is that a run cannot go on after a crash in the middle. I would change that before real use." },
        { q: "Is there private data in those files?", a: "Here all data is invented. In a real system the state holds everything Claude saw, so it needs the same protection as the source data, and a date when it is deleted." },
      ],
    },
    pause: {
      say: "It is like leaving a form on the manager’s desk. Nobody stands there waiting. When the manager signs, whoever is on duty picks up the form and goes on. That works tomorrow, and with a different person on duty, as long as nobody has emptied the desk.",
      asked: [
        { q: "Is something running while you wait for approval?", a: <>No. The run has ended and its state is in a file. In my test a completely new program picked it up and finished it.<Show step="pause">the first row of the test</Show></> },
        { q: "Follow-up: why does the waiting step save nothing itself?", a: "LangGraph starts that step again from its first line when the answer arrives. Anything it wrote before the pause would be written twice. So that step only asks, and the next one writes." },
        { q: "Two people click Approve at the same moment?", a: "The second one is refused. A lock lets one decision through at a time, and a run that was already decided cannot be decided again. The lock is in memory, so with several servers I would need one in the database." },
        { q: "Follow-up: and a crash right after saving the plan?", a: "Then there is a small gap. The plan is saved but the run still looks undecided, so a second approval could save it twice. The table has no rule against that. The repair is one line: make the run id unique in that table." },
        { q: "The forecast changes while the plan waits. What then?", a: "The old plan can still be approved, and that is a real weakness. I would store the time of the forecast with the plan, and ask for a new plan when it is too old." },
      ],
    },
    memory: {
      say: "Short-term memory is the notepad on the desk during one job. Long-term memory is what you still know next month. My agent has a good notepad. It also has a filing cabinet, with every approved plan in it, but it never opens it. So it has records, and no long-term memory.",
      asked: [
        { q: "Does your agent learn from past runs?", a: <>No. In my test the second run with the same goal started with exactly the same message as the first.<Show step="memory">the test</Show></> },
        { q: "Follow-up: isn’t that a missing feature?", a: "It is a choice. In storm planning, facts expire within hours. An old plan in the conversation could be mistaken for a current one. What would be worth keeping is preferences, such as “always keep two crews back”, once a person has confirmed them." },
        { q: "How would you build long-term memory?", a: "A table with the fact, who confirmed it, when, and until when it holds. Look up the few that fit the goal, show them to the officer, and add them to the first message as background. Claude may suggest a new entry, but only a person saves it." },
        { q: "Follow-up: would you use a vector database for that?", a: "Not at first. A few dozen confirmed preferences fit in a normal table and can be found by site or zone. Search by meaning helps when there are thousands of entries in free text." },
        { q: "What can go wrong with long-term memory?", a: "Three things. Old facts look current. A false or planted entry affects every later run. And one person’s data can appear in another person’s run. So each entry needs a date, a source and an owner." },
        { q: "Is a cache a memory?", a: "No. A cache returns the same answer to the same question, to save work. You can delete it and nothing changes except speed and cost. If you delete a memory, the behaviour changes." },
      ],
    },
    cost: {
      say: `Imagine a colleague who forgets everything between two sentences, so you read the whole conversation aloud each time before you add one line. That is how these models work. The prompt cache is the discount for the part that was read before. In this run it cut the cost from ${usd(plain, 3)} to ${usd(paid, 3)}.`,
      asked: [
        { q: "Why does an agent get more expensive with every step?", a: <>Every decision sends the whole conversation again. The new part is small, but the old part is paid for each time. The discount makes that affordable.<Show step="cost">move the slider to 40</Show></> },
        { q: "Follow-up: when does the prompt cache not help?", a: "When the beginning changes. It works on an unchanged start of the text, so one different word near the top makes everything after it new. So I never edit earlier messages, and the instructions contain no time or date. It also expires after 5 minutes without use." },
        { q: "The conversation gets too long. What do you do?", a: "First, return less from each tool. Then remove old tool results that no longer matter. Then replace the middle with a summary. Each of these loses something and breaks the cache once. My runs are short enough to need none of them." },
        { q: "Why not use a cheaper model?", a: "I do for the first step: a small model checks whether the goal is safe. The planning itself uses the larger one. I have not measured the planner with the smaller model, so I cannot say it would fail." },
        { q: `What would 1,000 runs a day cost?`, a: `At the recorded average of ${usd(s.usd_average, 3)}, about $${Math.round(s.usd_average * 1000)} a day. That is a simple multiplication. This server allows one run at a time, so it could not do that many today.` },
      ],
    },
    mcp: {
      say: "MCP is like a standard socket. Before it, every AI program needed its own cable to every tool. With it, I put a socket on my tools once, and any program with the right plug can use them. The socket does not make the device behind it safe. That is still my job.",
      asked: [
        { q: "What is the difference between tool calling and MCP?", a: <>Tool calling is how a model asks for a tool, between Claude and my program. MCP is how a program finds and calls tools that live in another program. With an outside client, both happen: the client gets the list over MCP and passes it to its model.<Show step="mcp">the raw list request</Show></> },
        { q: "Follow-up: so why does your own planner not use it?", a: "The tools are in the same program, so a function call is simpler and faster. MCP would add a network step and give nothing back. If another team owned the tools, I would use it." },
        { q: "Why can’t an outside program build a plan?", a: "The locked goal, the limits and the approval belong to the planner’s run. An outside program has none of them, so it only gets the six tools that read." },
        { q: "Is it secure?", a: "It is good enough for invented data. The tools only read, and one shared passcode protects the address when it is set. For real use I would add a sign-in for each user, a rate limit and a log of every call. The label “read only” is just a hint to the client. What protects the data is that no writing tool exists there." },
        { q: "What changed in MCP lately?", a: `The version of 28 July 2026 removed the opening handshake and the sessions. Every request now carries its version. That suits this server, because it keeps nothing between requests. The recorded messages use version ${v.mcp.protocol}.` },
        { q: "MCP or a normal REST API?", a: "For my own web page, REST. It needs no description a model can read. MCP adds exactly that: a list with descriptions and schemas in a standard form. Underneath, both call the same functions." },
      ],
    },
    missing: {
      say: "I would rather name the gaps myself than have you find them. Each one has a reason, and each one has a point at which I would build it. Several agents and long-term memory are not missing by accident. I had no problem here that they would solve.",
      asked: [
        { q: "Everyone builds multi-agent systems. Why don’t you?", a: "Because each extra agent costs more calls and can lose facts at the handover. I would split when the tools fall into separate areas, or when the parts can run at the same time. For example, one agent per district and one that divides the crews." },
        { q: "Follow-up: but you do use two models.", a: "Yes, a small one checks the goal and a larger one plans. That is a fixed order in the code, called routing. Neither of them talks to the other, so I do not call it multi-agent." },
        { q: `12 of 12. Isn’t that suspicious?`, a: `It should make you careful. It is one run per goal, and I improved the instructions once on the same goals. So it shows that these cases work. For a success rate I would need new goals and many runs of each. The ${total} tool calls behind it are all recorded, so you can check them.` },
        { q: "What would you fix first?", a: "Storage that survives a restart, because without it every waiting approval is lost. Then plans in the saved state, and the unique run id. After that, more test goals written by someone else." },
      ],
    },
  };
}
