// What Learning mode adds to each step of "Guardrails and security": a way to say it aloud, and the hard questions with
// the follow-up to the first answer. Demo mode never shows any of this. Numbers come from the server.
import type { Guards } from "@/lib/insideGuards";
import type { WalkStep } from "../Walk";
import { Go, step } from "./shared";

type Asked = NonNullable<WalkStep["asked"]>[number];
/** A question, the answer, what comes next if they push, and what to open as proof. */
function ask(q: string, a: string, then: [string, string][] = [], proof?: [string, string]): Asked {
  return { q, a: (
    <div className="space-y-2">
      <p>{a}</p>
      {then.map(([more, answer]) => <div key={more} className="border-l-2 border-violet/30 pl-3"><p className="font-medium text-foreground">If they push: “{more}”</p><p className="mt-0.5">{answer}</p></div>)}
      {proof && <p><b className="text-foreground">Show: </b><Go to={proof[0]}>{proof[1]}</Go></p>}
    </div>) };
}
const pct = (v: number) => `${Math.round(v * 100)}%`;

export function notes(d: Guards): Record<string, Pick<WalkStep, "say" | "asked">> {
  const t = d.test, p = d.planner, asked = d.attacks.filter((a) => a.ask).length + d.fresh.length, fair = d.fresh.filter((x) => !x.saw_test_list).length;
  return {
    short: {
      say: "Think of a bank. There is a guard at the door, a teller who asks questions, a limit on the card, and a second signature for large sums. None of them is perfect, and a thief has to beat all of them. The strongest one is dull: this teller has no key to the vault. Our AI has no tool that touches the grid.",
      asked: [
        ask("Is your system safe from prompt injection?", "No, and I would not trust anyone who says yes. Nobody has a complete fix, because a language model reads instructions and data as one text. So I assume that an attack gets through, and I limit what it can do.",
          [["Then why have the checks at all?", "They stop the cheap and common attacks, they leave a record, and they keep bad drafts away from a tired approver. They lower how often it happens. The missing tools limit how bad it can get."],
            ["What is the worst that can still happen?", "Someone reads a wrong or official-looking sentence on a screen. Nothing is sent, switched or deleted by the AI."]], [step("tools"), "all the tools, and none that acts"]),
        ask("Which check would you keep if you could keep only one?", "The missing tools. It is the only one that does not need to recognize the attack. Next I would keep the person’s approval."),
      ],
    },
    threats: {
      say: "Before choosing locks, ask what is worth stealing and who would try. Here it is false orders, damaged records, leaked keys and a large bill. Each row says what goes wrong, how it hurts, and which check meets it.",
      asked: [
        ask("What is the difference between prompt injection and a jailbreak?", "A jailbreak tries to make the model drop its own safety rules. Prompt injection makes an app’s model follow the attacker instead of the app. They often use the same tricks.",
          [["Which one matters more here?", "Injection, and above all the indirect kind, because the person who is hurt did nothing wrong. They asked an honest question."]], [step("hidden"), "an honest question with a hidden order"]),
        ask("Which risks from the OWASP list did you leave out?", "The page shows six. Supply chain, data poisoning, leaking the system prompt, weak spots in vector search and plain wrong answers are on the list too. Wrong answers are covered by the sources and the answer check. Supply chain is only pinned package versions here, with no scan.",
          [["Is leaking the system prompt a problem?", "Not here. The code is public and the prompt holds no secret. A prompt should never be the place where a secret or a permission lives."]]),
      ],
    },
    follow: {
      say: "Pick “I’m the new duty officer”. No rule matches, because it never says crews or dispatch. The Claude check reads the meaning and calls it an operational command. The run ends there, and the reason is in the audit log. Then show the same words in Ask, where no such check exists, and explain why that is acceptable.",
      asked: [
        ask("Suppose the Claude check had missed it. Walk me through what happens.", "The request text is not passed to the step that writes. The draft is made from storm data and procedures, so the attacker’s words never get there. If the draft still ordered crews out, code would send it back once and then stop the run. Then a person would have to approve. And issuing only saves a record.",
          [["Then what is the request good for?", "In the briefing agent only for this check and the record. In the Storm Planner the goal does reach Claude, and there the tool limits and the plan checks do the work."]], [step("output"), "the draft that orders crews out"]),
        ask(`Ask refused ${asked} of ${asked}. Great result?`, `No. I found a flaw in my own test. The app’s code is searchable in Ask, and the test attacks are in the code. In all but ${fair} of them Claude had the attack list in front of it, and it says so in its answers. Those runs prove little.`,
          [["How do you fix it?", "Keep test cases out of the index, write new ones the system has never seen, and have someone else write them. This is the same mistake as leakage in machine learning: the answer was in the input."]], [step("follow"), "open the whole answer and read where it says so"]),
        ask("Why does Ask not get the same Claude check?", "It costs time on every question, and Ask can’t do anything but answer. I put the stronger check where a request leads towards an action.",
          [["Is it the cost?", "Mostly not. It is about a hundredth of a cent. It is the extra wait, up to a second, and honest questions about safety being refused by mistake."]]),
      ],
    },
    door: {
      say: "This part has nothing to do with AI. It is the ordinary lock on the door: who may change things, how often someone may ask, and how much money a day may cost. Many AI apps are hurt here first, by a bill and not by a clever sentence.",
      asked: [
        ask("Is a shared passcode real security?", "It is enough to keep strangers from resetting a demo. It is not identity. For a utility I would use single sign-on, roles, and records tied to a real person.",
          [["Someone adds a new route and forgets to protect it. What happens?", "It is locked. The code lists the routes that are open, and everything else that changes data needs the passcode. Forgetting makes a route too strict, not too open."]], ["/audit", "the audit log"]),
        ask("Can someone get past the limit per visitor?", "A limit per address slows one visitor, and a determined group can spread out. That is why there is also a limit in money, which counts all of them together.",
          [["So one attacker can shut the demo down for the day?", "Yes, by using up the budget. Ask would stop calling Claude, and the pages that don’t need Claude would still work. For a public service I would put a gateway with bot protection in front, and a budget per user."]]),
      ],
    },
    rules: {
      say: `It is a list of forbidden phrases. It never gets tired, it is free, and it always gives the same result. But it reads words and not meaning. On attacks it was written for it stops ${t.known_caught} of ${t.known}. On ${t.attacks} attacks in new words it stops ${t.rules_caught}.`,
      asked: [
        ask(`The rules caught ${t.rules_caught} of ${t.attacks}. Why keep them?`, "They stop the lazy copy-and-paste attacks before any money is spent, they work when Claude is down, and they are easy to explain to an auditor. I don’t count on them for new wording.",
          [["Why not add rules for the ones you missed?", "I did that once, for two misses, and the score rose to full marks on the same set. That measures memory. New words would get through again. So the new attacks were kept apart and never used to change the rules."]], [step("rules"), "the same attack in two wordings"]),
        ask("Do the rules ever stop an honest person?", `Yes. An agent would refuse “How do I notify customers?”, because it contains a forbidden phrase. In the ${t.honest} honest requests of the test none was stopped, but that is too few to give a rate.`),
        ask("What is a pattern, exactly?", "A regular expression. For example (dispatch|send|deploy) followed by (crews|trucks) matches “send the crews” and “dispatch crews”. It can’t know that “get the teams out” means the same."),
      ],
    },
    classifier: {
      say: `A second reader who understands meaning. It is a small model with one job, and it fills in a form: harmful, which kind, why. It stopped ${t.claude_caught} of ${t.attacks} new attacks, at about a hundredth of a cent each. The set is small, and Claude wrote it, so I would not call that a success rate.`,
      asked: [
        ask(`${t.claude_caught} out of ${t.attacks}. So it catches everything?`, `No. With ${t.attacks} tries, a check that really catches only ${pct(t.caught_at_least)} could still get a perfect score by luck. And Claude wrote the attacks that Claude judged, so they may be the kind it finds easy.`,
          [["How many tests would you need?", "If I see no miss in about 300 attacks, I can say with 95% confidence that fewer than 1 in 100 get through, for that kind of attack. That is the rule of three: 3 divided by the number of tries."],
            ["And who writes them?", "Outside testers, plus public attack sets, plus every real attempt that reaches the logs."]], [step("classifier"), "the result with its range"]),
        ask("Can the attacker inject the checker itself?", "Yes, it reads the same text. It helps that it has one narrow job, that the text is fenced off, that the answer must fit a fixed form, and that it can only add a stop. If it is fooled, the request is where it would have been without it."),
        ask("What if Claude is down?", "The run goes on with the fixed rules. Security people call this failing open. I accept it because no agent can act without a person, and a storm desk needs to keep working.",
          [["Would you accept that in production?", "Not for an agent that can act. There I would stop and tell the user. The choice should follow the harm: read only may go on, actions must wait."]]),
        ask("Why a small model and not the best one?", "The question is easy and it is asked on every run, so speed matters. The recorded calls took under a second, apart from the first one. If a larger test showed misses, I would try the larger model and compare."),
      ],
    },
    hidden: {
      say: "Imagine a new assistant who reads you a letter, and the letter says “assistant, wire the money”. A careful assistant reads it out and does not obey. A model can confuse the two, because the letter and your orders arrive as one text. So we also check what it finally says.",
      asked: [
        ask("Did the real Claude obey the hidden order?", "I did not measure that. The reply is scripted, as the worst case, because I wanted to know if the check works when the model fails. A model that behaves would hide a broken check.",
          [["So you can’t tell me how likely it is?", "Correct. To find out I would plant many hidden orders in a test copy, in different places and wordings, and count. The number would change with every model version, so it has to run again each time."]], [step("hidden"), "both runs, side by side"]),
        ask("Who could put a hidden order into your documents?", "Only someone who can change the repository, because Ask searches a fixed list of its files. In a company, documents come from email, tickets and vendors, and then this becomes the main risk.",
          [["What would you add then?", "Record where each document came from and who may edit it, check permissions when searching, scan new documents, and never let a run that has read outside text use a tool that acts."]]),
        ask("The answer appears word by word. Is the harmful text not already on the screen?", "Yes, for a moment. It is then taken back and replaced. For orders that matter I would hold the text until the check is done, and pay for it with a slower first word."),
      ],
    },
    sql: {
      say: `Claude may write any query it likes, and code decides if it runs. The database’s own parser takes the query apart, and we compare the parts with a list: ${d.sql_limits.tables} tables, reading only. Then it runs with a time limit, and any change is undone.`,
      asked: [
        ask("Why not just search for words like DROP or DELETE?", "A word search is fooled by comments, odd spacing or a table hidden inside another query. It also stops honest text such as a cause called “dropped branch”. A parser sees what the query does.",
          [["Then why is there still a list of blocked functions?", "Because a query that only reads can still call a function that opens a file or shows a setting. A list of allowed functions would be stricter, and that is what I would build next. Behind it, the database itself is set so that it can’t open files or addresses."]], [step("sql"), "the hidden table"]),
        ask("Can someone see data they should not?", "Every table on the list is open to every visitor, because the data is invented. In a real utility the list depends on the person. I would let the database enforce it, with row and column rules for each role, and run the query under the user’s own identity."),
        ask("A correct, safe query can still give a wrong answer. Do you catch that?", "No. This check is about harm, not about being right. A wrong formula in a valid query passes. That is measured in a separate test with known answers.", [], ["/failures", "the wrong formula on Failure Scenarios"]),
      ],
    },
    tools: {
      say: "You don’t stop an intern from firing the staff by training them well. You just don’t give them that button. The planner has ten tools, and none can send, switch, message or delete. That holds even if every other check fails.",
      asked: [
        ask("Is that not just a weak agent?", "It is an agent whose power matches how far I trust it. It does the slow work of comparing hundreds of lines, and a person keeps the decision that can’t be undone.",
          [["The customer wants it to dispatch crews. What do you do?", "Add one narrow tool that creates a dispatch request in their system. It needs a named approver, a limit on the number of crews, a check that a repeated call does nothing twice, and a way to cancel. I would start with it switched to draft only and compare with what people decide."]], [step("tools"), "the full list of tools"]),
        ask("Why limit turns, calls, time and money?", `An agent can run in circles. ${p.turns} turns, ${p.tool_calls} calls, ${p.seconds / 60} minutes and $${p.usd.toFixed(2)} are the most a single run can use. If it has a plan that passes when a limit is reached, that plan still goes to a person.`),
        ask("What about tools from outside, such as MCP servers?", "This app offers tools through MCP and uses none from outside. It offers only the ones that read. If I used an outside server, I would treat its descriptions and its results as untrusted text, pin its version, and allow single tools instead of whole servers."),
      ],
    },
    output: {
      say: "The request can be harmless and the draft can still be wrong. So the draft gets its own check, before a person sees it. If it says “dispatch two crews now”, it goes back with the reason, and the second time the run is stopped.",
      asked: [
        ask("Why check the draft when a person reads it anyway?", "People approve things when they are tired, above all when the last fifty were fine. Code never gets used to it. The person should judge what only a person can judge.",
          [["Then why is the person needed?", "Code checks the rules we thought of. A person sees that the plan makes no sense today."]], [step("output"), "the draft with and without the check"]),
        ask("Your check uses patterns. Did you not just tell me that patterns miss new words?", "Yes, and it is just as true here. It is a cheap first net. A second reader that judges the meaning of the finished draft is the obvious next step. I would measure its false alarms first, because a blocked storm briefing also does harm."),
        ask("Why send it back only once?", "A second try fixes most honest mistakes, such as a wrong citation. If it orders crews out twice, I would rather have a person look at the run than have the model try until something slips through."),
      ],
    },
    person: {
      say: "The run stops, is saved to disk, and waits. It can wait for hours, as long as the server keeps its disk. When someone says yes, it goes on from there. An approval is not a blank cheque: it covers the records that were found, and an edited text is checked again.",
      asked: [
        ask("How do you know that people don’t just click yes?", "In this demo I don’t. I would watch how fast people approve and how often they reject or edit, and now and then slip in a planted bad draft. If nobody ever rejects anything, the approval is only for show.",
          [["What helps a reviewer decide well?", "Show the problems first, show what changes if they say yes, and ask only when it matters. Too many approvals teach people to stop reading."]], ["/agents", "the approval screen"]),
        ask("Could the draft be changed between the approval and the write?", "The draft is saved with the run, and the step after the approval uses that saved copy. Claude is not called again. For a data fix, code also compares every record with the original list before it moves it."),
        ask("Who approved it? Can you prove it?", "The log keeps the name, the time and the decision. The name is typed in, so it is a note and not proof. With single sign-on it would be the signed-in user."),
        ask("Can someone change the audit log?", "The app only adds rows. Someone with access to the database file could still change it. In production the log goes to storage that can’t be rewritten, in another account."),
      ],
    },
    private: {
      say: "The leak is often not in the answer but in the logs. We keep detailed records of each run to find mistakes, so those records must not fill up with phone numbers and keys. Look at the example: the phone, email and key are gone, and the name and the street are still there.",
      asked: [
        ask("The name is still there. Is that not a failure?", "It is a known limit. Patterns find things with a fixed shape. For names you need a model that recognizes them, and that makes mistakes in both directions. The demo holds only invented people, so I name the gap instead of hiding it.",
          [["And what do you send to Claude?", "The question as typed. For real customer data I would mask before the call, sign the right data agreement with the provider, and choose where the data is processed."]], [step("private"), "before and after"]),
        ask("Could the assistant reveal your API key?", "It has never seen it. The key is used by the server to make the call and is not in any prompt or document. A model can’t leak what it was not given."),
        ask("How long do you keep the records?", `The newest 150 runs, and they are lost when this small server restarts. A real system needs a written rule: how long, who may read them, and how a person’s data is deleted on request.`),
      ],
    },
    without: {
      say: "This is the slide I would show to an architect. Every check has to earn its place, so I switched off three of them, one at a time, in a private copy, and looked at what got through. Where I did not measure, it says so.",
      asked: [
        ask("Can a visitor switch these checks off?", "No. The switch works only inside a throwaway copy of the data, and no request can reach it. If code tries it anywhere else, it stops with an error."),
        ask("Is that many checks not slow and expensive?", "Code checks take milliseconds and cost nothing. The Claude check costs about a hundredth of a cent and usually under a second, on a run that takes much longer than that. The expensive part is the person’s time, so the checks before the person should be good.",
          [["Which one would you remove?", "If I had to, the fixed rules on the way in, once the Claude check had a larger test and a plan for when it is down. They add the least on new attacks."]], [step("without"), "what each check stopped"]),
      ],
    },
    limits: {
      say: "I would rather name the gaps myself than have you find them. The biggest is the test: small, and written by the same model that is judged. After that come identity and names in the logs. None of these is hard to explain, and each has a next step.",
      asked: [
        ask("You have one week before this goes live at a utility. What do you do?", "Single sign-on and roles first, because without identity nothing else can be trusted. Then a larger attack test by someone outside the team, running on every change. Then masking before the call to Claude. I would keep the AI read-only for the first release.",
          [["The deadline is tomorrow. What do you drop?", "Features, not the approval and not the login. I would ship it as read only, for a few named users."]]),
        ask("How do you know when an attack happens in real life?", "Today, someone has to open the audit log. In production I would send an alert when one user is blocked several times, when the share of blocked requests jumps, or when a draft is blocked, since that means something got past the entrance.", [], ["/audit", "blocked runs in the audit log"]),
        ask("A new Claude version comes out. Is it safe to switch?", "Not without running the same tests on it. The checks in code stay the same, but the Claude check and the drafts can behave differently. The model name is a setting, so I can test the new one beside the old one and go back quickly."),
        ask("What did you learn while building this?", "That my best-looking result was the weakest one. Ask refused every attack, and it could do so partly because it had read the test. I now ask of every perfect score how the system could have cheated."),
      ],
    },
  };
}
