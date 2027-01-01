// What Learning mode adds to each step of "Data platform": a way to say it aloud, and the hard questions with
// the follow-up to the first answer. Demo mode never shows any of this. Numbers come from the server.
import { PAIRS, type Overview } from "@/lib/insidePlatform";
import type { WalkStep } from "../Walk";
import { Go, num, step } from "./shared";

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

export function notes(o: Overview): Record<string, Pick<WalkStep, "say" | "asked">> {
  const s = o.saved, r = o.raw_or_clean, h = s.history, ran = PAIRS.filter((p) => p.state === "ran").length;
  const rule = (id: string) => s.arrival.rules.find((x) => x.id === id)!;
  const app = rule("happened"), fair = rule("by_midnight"), strict = rule("before_midnight");
  const poles = o.arrivals.find((f) => f.table === "bronze_pole_inspections")!, late = poles.after + poles.at_midnight;
  const times = Math.round(o.rows.bronze / o.rows_a_day);
  return {
    short: {
      say: "Think of a restaurant kitchen. Deliveries come in at the back door and are logged as they are. A cook checks them, throws nothing away unseen, and preps them. Only finished plates go to the guests. Bronze is the delivery, Silver is the prep, Gold is the plate. If a guest complains, you can trace the plate back to the delivery.",
      asked: [
        ask("Give me your data architecture in one minute.", `Raw feeds land in Bronze unchanged. Silver removes copies, checks rules and sets bad rows aside with a reason. Gold holds facts per line and day for the model and the screens. This site runs it on DuckDB with ${num(o.rows.bronze)} raw rows. The same design is written for Databricks with Delta, Unity Catalog and a declarative pipeline.`,
          [["So is this site running on Databricks?", "No. It is a separate, smaller version, so that it is cheap and always on. The Databricks version has run on its own in a trial workspace."]], [step("map"), "what runs here and what ran there"]),
        ask("What are you least happy with?", "Records count from the day they happened and not from the day they arrived. A past score can therefore use facts nobody had. I measured the effect, and the fix is known.", [], [step("missing"), "the list of gaps"]),
      ],
    },
    map: {
      say: `I keep three things apart: what you can click here, what is written as Databricks code, and what has really run there. Of ${PAIRS.length} ideas, ${ran} have run. Code that has not run is a plan, and I say so.`,
      asked: [
        ask("Why DuckDB and not Databricks for the live site?", "The data is small. DuckDB runs inside the web server, starts at once and adds no service to pay for. Databricks earns its cost with many users, large data, access rules and streaming.",
          [["At what point would you move?", "When one machine can’t rebuild in the time allowed, when several teams write at once, or when access must be controlled per person. The first of those I can calculate. The other two are organization questions."]], [step("cost"), "how the rows grow"]),
        ask("How do I know the two versions agree?", "They start from the same generator and seed, and the Databricks gate checks that exactly the same bad rows are caught. I have not compared every Gold value between them, so I can’t claim more than that."),
        ask("Which of these have you not run?", "The watermark notebook, the test of Delta’s schema enforcement, and the job that starts when a file arrives. The first two are written with no run on record. The third is switched off to save credit.", [], [step("map"), "the last column"]),
      ],
    },
    tiers: {
      say: `If you count outages straight from the raw feed you get ${num(r.rows_raw)} for the last year. After cleaning it is ${num(r.rows_clean)}. And ${r.lines_wrong} lines would have the wrong number. Silver exists so that this is fixed once, and not in every report.`,
      asked: [
        ask("Is three copies not a waste of storage?", "Storage is the cheap part. Without Bronze I can’t repair a mistake in the cleaning code, because the original is gone. Without Silver, every team cleans in its own way and gets its own number.",
          [["Would you ever skip a layer?", "Yes. A small trusted reference table can go straight to Silver. The layers are a habit with a purpose, not a law."]], [step("tiers"), "Bronze against Silver"]),
        ask("Where do business rules belong?", "Rules about what a record is, such as one spelling per cause, go in Silver. Rules about how it is used, such as outages in the last 12 months, go in Gold."),
        ask("Is your Silver really a full copy?", "Not exactly. It is the checked and typed version. Bronze has more rows, and it also keeps feeds that Silver merges or reshapes."),
      ],
    },
    again: {
      say: "Loading should be like pressing a lift button. Press it twice and you still get one lift. The word for that is idempotent. Try it here: just adding rows breaks on the first repeat. Updating by outage number survives all four cases.",
      asked: [
        ask("What does exactly-once mean?", "Every record changes the result once, even if it is delivered several times. In practice that is at-least-once delivery plus a write that is safe to repeat.",
          [["Does a checkpoint give you that?", "Only for files it knows. If the source sends the same data under a new file name, it is a new file. You still need a key and a merge."]], [step("again"), "same file with a new name"]),
        ask("Your Databricks Silver keeps the first row per outage. What about a correction?", "It is lost. The correction lands in quarantine as a duplicate, and the merge in Gold never sees it. That is a real flaw in my design. I would keep the newest version per outage number.",
          [["And on this site?", "Different flaw. It drops only exact copies, so an outage and its correction would both be counted."], ["How would you order the versions?", "By the source’s own change time, not by load time. Otherwise an old file loaded late would win."]], [step("again"), "a corrected file, keep the first row"]),
        ask("Do all feeds have this protection?", "No. Meter totals, laser surveys and pole inspections have no rule for copies, here or in the Databricks code. There are no copies in them today, which I checked, but nothing would stop one.", [], [step("missing"), "the gap"]),
      ],
    },
    batch: {
      say: "Ask who acts on the data and how often. Crews are planned once a day, for a chance that looks three days ahead. A list that refreshes every second would not send a truck out sooner. If I needed an alarm for a line that just went down, I would stream that one feed.",
      asked: [
        ask("Is Auto Loader batch or streaming?", "Both. It is a streaming reader with a memory of what it has read. With availableNow it processes everything new and stops, so I get streaming’s bookkeeping at the price of a batch.",
          [["Then why not leave it running?", "A running stream is paid for all day. Here most feeds arrive a day or more late, so it would mostly wait."]], [step("batch"), "delay per feed"]),
        ask("The utility wants live alerts. What changes?", "The breaker and sensor feeds go to a stream with a short wait. The daily risk pipeline stays as it is. I would not make everything streaming because one use needs it."),
        ask("Have you run a stream in production?", "No. This is a demo. Auto Loader and a streaming table ran in a trial workspace. The watermark notebook is written, with no run on record."),
      ],
    },
    wait: {
      say: "Picture counting votes. At some point you close the box and announce the result. A letter that arrives afterwards is not counted. The watermark is that closing time, and it moves with the newest event seen. With a 30-minute wait, one late event makes it and one does not.",
      asked: [
        ask("Is the watermark based on the clock on the wall?", "No. It follows the newest event time in the data. If no new events come, it does not move, and the last window never closes.",
          [["Is that a problem?", "At night on a quiet feed, yes. The last counts would stay open until morning. A regular heartbeat event solves it."]], [step("wait"), "events still waiting"]),
        ask("Is a late event always dropped?", "Spark promises to keep events within the wait. Later ones may be dropped, and it doesn’t promise either way. So I don’t rely on it: a daily batch from Bronze corrects the counts."),
        ask("How would you choose the wait?", "Measure how late events really are, then pick the wait that covers, say, 99 percent, and ask the business whether the delay is acceptable. Both numbers belong in the decision.", [], [step("wait"), "try 0, 30 and 60 minutes"]),
      ],
    },
    late: {
      say: `Imagine marking an exam with notes the student got two weeks later. ${late} pole inspections took place in November, but the results came in December. The app uses them on December 1 anyway. The dates are right. They are just the wrong dates to filter on.`,
      asked: [
        ask("Is this data leakage?", "Yes, a mild form. The fact is true and it is from the past, but nobody had it yet. It makes past scores look better informed than they could have been.",
          [["How much does it matter?", "For single lines, a lot. For the crew list, almost nothing. You can see both on this step, and I would fix it either way, because I can’t promise it stays small."]], [step("late"), "one line’s chance both ways"]),
        ask("Is it only pole inspections?", "No. When I checked every feed I also found late outages. One was reported a month after it happened. Outages matter more, because they count for the neighbouring lines as well.", [], [step("late"), "the second table"]),
        ask("Why not wait until everything has arrived?", "Laser surveys take three weeks. A risk list for tomorrow can’t wait for that. You use what you have and record what you knew."),
      ],
    },
    join: {
      say: `Every record needs two dates: when it was true and when we knew it. A fair training row uses only records where both are earlier. I trained the model again that way. ${num(fair.rows_changed)} of ${num(fair.rows)} rows changed, and the score went from ${app.held_back.toFixed(3)} to ${fair.held_back.toFixed(3)}. That is noise. I would still fix it, because the reason is honesty and not points.`,
      asked: [
        ask("The score went up with the fix. Is it a better model?", "I wouldn’t claim that. Another random seed moves the score by about as much, and on storms left out it went slightly down.",
          [["Then what did the experiment tell you?", "That the reported score was not inflated by this mistake. That is worth knowing before anyone relies on it."]], [step("join"), "the saved results"]),
        ask("What went wrong when you required “before midnight”?", `All ${num(strict.rows_changed)} rows changed. Meter totals are stamped exactly at midnight, so a strict “before” threw away a day of good data. One character, “less than” or “less than or equal”, decided it.`),
        ask("Doesn’t the Databricks feature lookup solve this?", "Only if you give it the right date. It finds the newest row at or before a time. My code gives it the day of the event, so it has the same gap. The feature table would need the arrival time as its time column."),
        ask("Can you do this for every feed?", "No. The asset register and the trim history carry one export time for everything, so there is no real arrival date. You can’t rebuild what was never recorded. That is why Bronze should stamp every load."),
      ],
    },
    columns: {
      say: "If someone renames a column, the load crashes. That is annoying and safe. If someone sends seconds where minutes were expected, nothing crashes, and every outage is 60 times longer. Fear the quiet one.",
      asked: [
        ask("How do you handle schema changes?", "New columns are let into Bronze and ignored until someone needs them. A renamed or missing required column should stop the load. A changed meaning needs a check on the values, because the schema looks the same.",
          [["Do you have that last check?", "Not yet. I would compare the usual value per feed with the previous month and stop when it jumps."]], [step("columns"), "the last row"]),
        ask("In Databricks, would a renamed column stop the load?", "From reading my code: the load stops once, because the new name is an unknown column. After a restart it continues, and the old column is empty. A renamed cause then becomes UNKNOWN everywhere and no rule notices. So automatic schema evolution can hide a problem.",
          [["Did you run that?", "No. I ran the test on this site. The Databricks side comes from the code and the documentation, and the page says so."]]),
        ask("What is a data contract?", "A written agreement with the source: columns, types, units, how late, and who tells whom before a change. The unit is the part people forget, and it is the one that would have caught this case."),
      ],
    },
    quality: {
      say: `Like airport security: a bag that fails the check is not thrown away. It goes to a side room with a label saying why. ${o.held} rows are in the side room, and for every feed raw minus clean equals what is in there. Nothing went missing.`,
      asked: [
        ask("Why not just delete bad rows?", "Then nobody can tell a clean feed from a broken one. With the reason and the original row kept, the owner can fix the source, and the row can be loaded again.",
          [["When should the load stop instead?", "When the share of bad rows is unusual. Ten bad rows in a million are normal. Ten percent means the feed is broken, and yesterday’s Gold is better than today’s."]], [step("quality"), "raw, clean and set aside"]),
        ask("Your Databricks gate expects exactly the planted rows. Is that realistic?", "No. It proves that the rules work on data where I know the answer. With real data, one new bad row would stop every load. It needs limits per rule.", [], [step("missing"), "the fix"]),
        ask("Which bad rows would your rules miss?", "Wrong values that are possible. A pole at 80% that is really 50% passes. So would a wrong but existing line number. Rules catch the impossible, not the untrue."),
      ],
    },
    history: {
      say: `Overwriting a record is like repainting a wall: you can’t see the old color. ${h.example[0].segment_id} got worse on October 27, but the system heard about it on November 26. If someone asks why we did nothing on November 10, the honest answer needs both dates.`,
      asked: [
        ask("What is SCD type 2?", "Instead of overwriting, you close the old row with an end date and add a new one. Then you can join any event to the version that was valid that day. Type 1 just overwrites.",
          [["Which date do you use for the start?", "The date of the change at the source. My Databricks history does that. It doesn’t use the date we learned of it, so it tells what was true and not what was known."]], [step("history"), "true and known on one day"]),
        ask("Does your model use this history?", `No, and it should. The model’s facts take today’s condition for every past day, here and in Databricks. ${num(h.rows_wrong_condition)} of ${num(h.training_rows)} training rows would change. Only the reporting tables join to the right version.`, [["What did that cost in accuracy?", "I haven’t measured it. This history is synthetic and is not loaded here, so a number would say little about a real grid."]], [step("missing"), "the gap"]),
        ask("Is Delta time travel not enough?", "No. It keeps old versions of the whole table for a limited time, a week by default once old files are cleaned up. It is for undoing a bad load. History that the business needs belongs in rows."),
      ],
    },
    lineage: {
      say: "Someone points at a number and asks where it comes from. I open the clean rows it counts, then the raw rows, including the ones set aside and why. Then I turn it round: if this one outage were wrong, these training rows would be too.",
      asked: [
        ask("Does Unity Catalog give you this for free?", "Partly. It records which tables and columns feed which, as queries run. It doesn’t follow single rows. For that you need keys that survive every step, such as the outage number and the source file.",
          [["Is its lineage complete?", "Not always. It sees what runs through Databricks. A file exported and changed elsewhere is a gap, and the records are kept for about a year."]], [step("lineage"), "one number to its rows"]),
        ask("What do you do with it in practice?", "Two things. Before a change, I see who will be affected. After a mistake, I see what has to be rebuilt, and whether the model has to be trained again.", [], [step("lineage"), "what one outage reaches"]),
        ask("Is it tracked automatically on this site?", "No. The links are read from the code, and a test fails if the code and the list differ."),
      ],
    },
    access: {
      say: "Think of a medical file. The receptionist sees your name, the doctor sees the diagnosis, and another clinic sees nothing. The rule belongs to the file, not to the person asking politely. Tick the boxes and the same table changes.",
      asked: [
        ask("Why put the rule on the table and not in the app?", "Because the app is only one way in. A notebook, a dashboard and an AI assistant all read the table. If the rule is on the table, all of them get it.",
          [["What does it cost you?", "Some features don’t work on such a table. It can’t feed a Vector Search index, for example. And the rule runs with every query, so it should be simple."]], [step("access"), "the two rules"]),
        ask("Is your masking good enough?", "No. The address is tagged as personal but visible, the critical need can reveal an illness, and the phone mask keeps the part that differs. Also, the table is filled before the masks are set, so for a moment everything is open. I would create it empty, set the rules, and then fill it.", [], [step("access"), "the three gaps"]),
        ask("Masking or encryption?", "They answer different threats. A mask decides what a user of the platform sees. Encryption protects the files if someone gets the disk. You want both, and Databricks encrypts storage by default."),
        ask("Who is allowed what on this site?", "Everyone sees the same, because the data is synthetic and holds no customers. A shared passcode can protect changes. For real data that would not do. I would need sign-in and roles."),
      ],
    },
    audit: {
      say: "Lineage tells you about the data. Audit tells you about the people. This site’s log can say that the model was trained, but not by whom. For a real utility that is not enough.",
      asked: [
        ask("What makes a good audit log?", "It names the person, it covers reads as well as changes, and the people it watches can’t edit it. This site’s log has none of the three in full.",
          [["Why show it then?", "It is useful for following what the app did. I just don’t call it a security audit."]], ["/audit", "the log as it is"]),
        ask("The AI agent writes something. Who is the actor?", "Both should be recorded: the agent as the tool, and the person who approved it as the one responsible. Here the approval is recorded, but the person has no signed-in identity."),
        ask("How long do you keep it?", "That is set by law and policy, so I would ask rather than guess. Platform defaults are often shorter than a regulator wants, so plan a copy."),
      ],
    },
    places: {
      say: "Development and demo have their own code, but they share one set of tables. It is like rehearsing a play on the real stage during the show. It was fine for one person in a trial. It would not be fine for a team.",
      asked: [
        ask("How do you get a change into production?", "On a branch, tests run. After the merge, the bundle is deployed. The bundle holds jobs, pipelines and permissions as text, so an environment can be built again from Git.",
          [["Does that deploy run today?", "The step is written. It is skipped unless a workspace address and token are stored in GitHub. The deploys so far were started by hand."]], [step("places"), "the two targets"]),
        ask("One workspace or three?", "For a team, three: development, staging and production, each with its own catalog. People get rights in development, and only the deploy account writes to production."),
        ask("What do you test with, if production data is private?", "Synthetic data like this first. Then a masked copy, because real data has problems nobody would invent. A shallow clone is quick, but a table with masks can’t be cloned, so that needs a plan."),
      ],
    },
    cost: {
      say: `Every rebuild here reads about ${times} times more rows than arrived that day. At this size it takes seconds and nobody cares. At a million lines with a reading every 15 minutes, that would be billions of rows a day.`,
      asked: [
        ask("Then why do you rebuild everything?", `Because ${s.rebuild_seconds} seconds is cheap and always right. Loading only changes needs keys, late-record handling and repair. I would add that when the size calls for it, not before.`,
          [["What would you change first?", "The meter feed. It is most of the rows, it only grows, and old days don’t change."]], [step("cost"), "change the size"]),
        ask("What did your Databricks work cost?", "I don’t show a figure here, because this site can’t read the bill. The code has views on the billing tables, by run and by day. The part to watch is anything that is billed while it is idle.", [["Such as?", "Vector Search. It is charged as long as the endpoint exists, even with no questions. So a script removes it after each demo."]]),
        ask("How do you make queries cheaper?", "Read fewer files. Sort the table by what people filter on, here day and zone, so whole files can be skipped. Then keep small files from piling up. More machines come last."),
      ],
    },
    missing: {
      say: "I would rather show you the gaps than have you find them. If I had one week, I would fix the arrival date first, because it touches the score, and the correction of outages second.",
      asked: [
        ask("If you know the gaps, why are they still there?", "They were found by testing for this page. Each fix changes the data and the model, so it deserves its own change with its own test, and not a quiet edit."),
        ask("Which one would stop you from going live with real data?", "Access. A wrong score can be corrected. Customer details that got out can’t be taken back.", [["And second?", "The shared catalog. One test run could wipe the tables people depend on."]], [step("access"), "who sees what"]),
        ask("How would you find gaps you don’t know about?", "Do on purpose what goes wrong in life: send a file twice, rename a column, change a unit, delay a record. Those experiments are how most of this list came about.", [], [step("columns"), "one change at a time"]),
      ],
    },
  };
}
