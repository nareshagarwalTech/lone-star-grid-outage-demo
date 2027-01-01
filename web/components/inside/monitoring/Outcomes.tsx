"use client";

// Steps 5 to 8: predictions against what happened, the wait for answers, faults the check misses, and alarm rules.

import { useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmtNum } from "@/lib/api";
import { SIGNALS, faulty, mean, ordinary, tryRule, type Overview, type ReplayDay, type SignalId } from "@/lib/insideMonitoring";
import { B, Head, P, Stack, Table, Yes } from "../evaluation/shared";
import { Pick } from "../parts";
import { AXIS, COLOR } from "../training/shared";
import { A, Legend, Replayed, longDay, n1, sc, shortDay, type Line as Series } from "./shared";

const BLEND = [35, 45]; // mph. A test compares it with api/domain/model.py

function DaysChart({ rows, lines, limit, max }: { rows: ({ day: string } & Record<string, string | number | undefined>)[]; lines: Series[]; limit?: number; max?: number }) {
  return (
    <div>
      <Legend lines={lines} />
      <div className="h-64 w-full"><ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 16, right: 24, bottom: 4, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="day" tickFormatter={shortDay} minTickGap={40} tick={AXIS} />
          <YAxis width={44} domain={[0, max ?? "auto"]} tickFormatter={(v) => String(Number(Number(v).toFixed(2)))} tick={AXIS} />
          <Tooltip labelFormatter={(d) => longDay(String(d))} formatter={(v, name) => [Number(v).toFixed(2), name]} />
          {limit !== undefined && <ReferenceLine y={limit} ifOverflow="extendDomain" stroke="var(--foreground)" strokeDasharray="4 4" label={{ value: "Limit", position: "insideTopLeft", ...AXIS }} />}
          {lines.map((s) => <Line key={s.key} dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? "5 4" : undefined} dot={false} isAnimationActive={false} />)}
        </LineChart>
      </ResponsiveContainer></div>
    </div>
  );
}

export function Worse({ o }: { o: Overview }) {
  const quiet = ordinary(o.saved), storm = o.saved.days.filter((d) => d.storm);
  const of = (d: ReplayDay[], k: "expected" | "expected_one_table" | "real" | "score" | "hits") => mean(d.map((x) => x[k]));
  const weeks = quiet.map((d, i) => ({ day: d.day, i })).filter((x) => x.i % 7 === 0 && x.i + 7 <= quiet.length).map(({ day, i }) => ({ day, expected: of(quiet.slice(i, i + 7), "expected"), before: of(quiet.slice(i, i + 7), "expected_one_table"), real: of(quiet.slice(i, i + 7), "real") }));
  const last = quiet[quiet.length - 1], all = o.saved.days;
  const row = (id: string, name: string, d: ReplayDay[]) => ({ id, cells: [name, fmtNum(d.length), n1(of(d, "expected_one_table")), n1(of(d, "expected")), <B key="b">{n1(of(d, "real"))}</B>, sc(of(d, "score"))] });
  return (
    <Stack>
      <div>
        <Head right={<Replayed o={o} />}>One day, checked</Head>
        <P>On the morning of {longDay(last.day)}, each of the {fmtNum(o.saved.lines)} lines got a chance. Added up, they say how many lines the model expects to have an outage in the next 72 hours: <B>{n1(last.expected)}</B>. Three days later the records show <B>{last.real}</B>.</P>
      </div>
      <div>
        <Head right={<Replayed o={o} />}>Every replayed day</Head>
        <Table numbers={5} head={["Days", "Number", "Expected before the correction", "Expected now", "Lines that had one", "Drift score of the scores"]} rows={[row("q", "Ordinary days", quiet), row("s", "Storm days", storm), row("a", "All days together", all)]} />
        <p className="mt-2 max-w-[70ch] text-sm leading-relaxed text-foreground">Before the correction, the model expected {(of(quiet, "expected_one_table") / of(quiet, "real")).toFixed(1)} times as many outages on ordinary days as really happened. Now the two numbers are close. In the storm it still expects too few. All days together would have hidden both, because the errors partly cancel.</p>
      </div>
      <div>
        <Head right={<Replayed o={o} />}>Lines expected and lines that had an outage, ordinary days, average of each seven</Head>
        <DaysChart rows={weeks} max={30} lines={[{ key: "before", name: "Expected before the correction", color: "var(--muted-foreground)", dashed: true }, { key: "expected", name: "Expected now", color: COLOR.learned }, { key: "real", name: "Had an outage", color: COLOR.held }]} />
      </div>
      <P>This was not drift. The gap was there from the first week, and the drift score was right to stay low, because nothing had changed. One calibration table served both kinds of day. The repair is a second table, made from ordinary days only. The forecast wind decides which one counts: below {BLEND[0]} mph the ordinary one, above {BLEND[1]} mph the one for all days, and a smooth mix between. The trees did not change, so the order of the lines on one day is almost the same.</P>
      <P>Two limits. The tables were made from a sample of these same days, so a completely new period could look worse. On days a table had not seen, the correction held in three separate sets of invented data. And the storm error is still open: a third table only for storms was tried, and it was better for two past storms and worse for the third.</P>
    </Stack>
  );
}

export function Waiting({ o }: { o: Overview }) {
  const w = o.saved.waiting, [at, setAt] = useState(24), now = w.known.find((k) => k.hours === at)!, final = w.known[w.known.length - 1];
  const most = Math.max(w.expected, w.real);
  const bar = (v: number, color: string) => <span aria-hidden className="mt-1 block h-3 rounded-sm bg-muted"><span className={`block h-3 rounded-sm ${color}`} style={{ width: `${(v / most) * 100}%` }} /></span>;
  return (
    <Stack>
      <div>
        <Head right={<Replayed o={o} />}>The storm morning of {longDay(w.day)}</Head>
        <Pick label="Look at the answers after" value={String(at)} onChange={(v) => setAt(Number(v))} options={w.known.map((k) => ({ id: String(k.hours), label: `${k.hours} hours` }))} />
        <dl className="mt-4 space-y-3 text-sm text-foreground">
          <div><dt>Lines the model expected to have an outage: <B>{fmtNum(Math.round(w.expected))}</B></dt><dd>{bar(w.expected, "bg-primary")}</dd></div>
          <div><dt>Lines with an outage reported so far: <B>{fmtNum(now.lines)}</B></dt><dd>{bar(now.lines, "bg-orange")}</dd></div>
        </dl>
        <p className="mt-3 max-w-[70ch] text-sm leading-relaxed text-foreground" aria-live="polite">{now.lines < w.expected
          ? <>Judged now, the model would seem to have expected {fmtNum(Math.round(w.expected - now.lines))} lines too many.</>
          : <>{now.hours >= final.hours ? "With all reports in" : "By now"}, the model expected {fmtNum(Math.round(now.lines - w.expected))} lines too few.</>} In the end {fmtNum(w.real)} lines had an outage.</p>
      </div>
      <P>Judged too early, a missing answer looks like a false alarm. So a day should be scored only when its 72 hours are over and the reports are in.</P>
      <div>
        <Head right={<Replayed o={o} />}>Reports are late too</Head>
        <P>Half of the {fmtNum(w.reports)} outage reports arrived within {n1(w.middle_hours)} hours of the outage. {w.over_3_days} took more than three days, and the slowest took {Math.round(w.longest_days)}. A score for a past day can therefore still change, and it should be worked out again after a month.</P>
      </div>
      <div>
        <Head>What can be watched while waiting</Head>
        <Table head={["Signal", "Known", "What it says"]} rows={[
          { id: "f", cells: ["Did every feed arrive, complete and in its usual range?", "At once", "The most common cause of bad predictions is bad data"] },
          { id: "s", cells: ["Scores and number of flagged lines", "At once", "The model says something unusual"] },
          { id: "m", cells: ["Flickers and lost meter signals on flagged lines", "Within hours", "An early hint. Not the real answer"] },
          { id: "o", cells: ["Outages in the records", "After 72 hours and more", "Whether the prediction was right"] }]} />
      </div>
    </Stack>
  );
}

const HAPPENED = { wind: "Wind arrives in km/h", cable: "Bad batch of underground cable" };
export function Missed({ o }: { o: Overview }) {
  const [which, setWhich] = useState<"wind" | "cable">("wind"), s = o.saved, f = faulty(s), wind = which === "wind";
  const top = (v: (number | undefined)[]) => Math.max(...v.map(Number)), avg = (k: keyof ReplayDay) => mean(f.map((d) => Number(d[k])));
  const scores = f.map((d) => Number(wind ? d.km_score : d.cable_score)), over = scores.filter((v) => v > o.act).length, found = tryRule(s, "score", o.act, 1);
  const worst = top(scores), facts = f.filter((d) => d.cable_calm_facts !== d.calm_facts).length;
  return (
    <Stack>
      <Pick label="Fault" value={which} onChange={setWhich} options={(["wind", "cable"] as const).map((id) => ({ id, label: HAPPENED[id] }))} />
      <div>
        <Head right={<Replayed o={o} />}>What the app’s check saw in {f.length} days</Head>
        <Table head={["Check", "Result", "Noticed?"]} rows={[
          { id: "score", cells: ["Drift score of the risk scores, limit 0.2", over ? `Above it on ${over} of ${f.length} days, the first time after ${wind ? found.wind : found.cable} days` : `Highest value ${sc(worst)}`, <Yes key="y" ok={worst > o.act} yes={over ? "Yes, but late" : undefined} />] },
          { id: "facts", cells: ["Drift score of each fact", wind ? "The wind forecast is far out, but it is marked “expected” as on every other day" : facts ? `The number of facts with a large shift differed on ${facts} of ${f.length} days` : `Exactly as many facts with a large shift as without the fault`, <Yes key="y" ok={!wind && facts > 0} />] },
          { id: "blank", cells: ["Check for a blank weather feed", wind ? "The feed is not blank" : "Nothing to do with weather", <Yes key="y" ok={false} />] }]} />
      </div>
      <div>
        <Head right={<Replayed o={o} />}>What would have shown it</Head>
        {wind ? <>
          <Table numbers={2} head={["Average per day", "As it was", "With the fault"]} rows={[
            { id: "r", cells: ["Forecast wind ÷ measured wind", sc(avg("wind")), <B key="b">{sc(avg("km_wind"))}</B>] }, { id: "f", cells: ["Lines flagged for a patrol", n1(avg("flagged")), <B key="b">{n1(avg("km_flagged"))}</B>] }]} />
          <p className="mt-2 max-w-[70ch] text-sm leading-relaxed text-foreground">On an ordinary day almost no line is flagged. With the fault, crews would drive to about {n1(avg("km_flagged"))} lines a day for nothing. The drift score of the scores passes its limit only on windy days, when the wrong unit makes ordinary wind look like a storm. On the other days most lines keep a tiny risk, and it stays low. Comparing two sources shows the fault at once.</p>
        </> : <>
          <Table numbers={2} head={["Lines per day, with the fault", "Expected", "Had an outage"]} rows={[
            { id: "a", cells: ["All lines", n1(avg("cable_expected")), n1(avg("cable_real"))] }, { id: "u", cells: ["Underground lines only", n1(avg("cable_expected_under")), <B key="b">{n1(avg("cable_real_under"))}</B>] }]} />
          <p className="mt-2 max-w-[70ch] text-sm leading-relaxed text-foreground">The total shows that something is wrong, and not what. Before the correction in the step <A step="worse">Proof</A> it did not even show that, because the model expected too many outages anyway. The group shows the cause. That is why results are also checked by zone, by kind of line and by kind of day.</p>
        </>}
      </div>
    </Stack>
  );
}

export function Alarms({ o }: { o: Overview }) {
  const [id, setId] = useState<SignalId>("score"), [limit, setLimit] = useState(0.2), [row, setRow] = useState(1);
  const signal = SIGNALS.find((x) => x.id === id)!, r = tryRule(o.saved, id, limit, row);
  const when = (n: number | null) => (n === null ? "Never" : n === 0 ? "The same day" : `After ${n} ${n === 1 ? "day" : "days"}`);
  const q = ordinary(o.saved), ks = q.map((d) => d.ks), facts = q.map((d) => d.facts);
  const lines: Series[] = [{ key: "cable", name: "Bad cable", color: COLOR.storm }, { key: "wind", name: "Wind in km/h", color: COLOR.held }, { key: "real", name: "As it was", color: COLOR.learned, dashed: true }];
  return (
    <Stack>
      <div>
        <Head right={<Replayed o={o} />}>Try an alarm rule</Head>
        <div className="flex flex-wrap gap-4">
          <Pick label="Signal" value={id} onChange={(v) => { setId(v); setLimit(SIGNALS.find((x) => x.id === v)!.start); }} options={SIGNALS} />
          <Pick label="Alarm when above" value={String(limit)} onChange={(v) => setLimit(Number(v))} options={signal.limits.map((l) => ({ id: String(l), label: String(l) }))} />
          <Pick label="For" value={String(row)} onChange={(v) => setRow(Number(v))} options={[1, 2, 3].map((n) => ({ id: String(n), label: n === 1 ? "1 day" : `${n} days in a row` }))} />
        </div>
        <p className="mt-2 text-sm text-foreground">{signal.what}</p>
        <div className="mt-4" aria-live="polite"><Table numbers={1} head={["Result", ""]} rows={[
          { id: "f", cells: [`False alarms on ${r.days} ordinary days`, <B key="b">{r.falseAlarms}</B>] },
          { id: "w", cells: ["Wind in km/h noticed", <B key="b">{when(r.wind)}</B>] }, { id: "c", cells: ["Bad cable noticed", <B key="b">{when(r.cable)}</B>] }]} /></div>
        <div className="mt-4"><DaysChart rows={r.series} lines={lines} limit={limit} /></div>
        <p className="mt-2 max-w-[70ch] text-sm text-foreground">Both faults start on {longDay(o.saved.fault_day)}. Storm days are left out. Where the lines lie on each other, the fault does not change the signal.</p>
      </div>
      <P>No signal finds both faults quickly and without false alarms. Watching more signals finds more, and every extra one adds false alarms. If each of 26 facts had a 5% chance of a false alarm on a day, and they were independent, about 3 days in 4 would have one: 1 − 0.95²⁶ = {(1 - 0.95 ** 26).toFixed(2)}.</P>
      <P>It is worse in practice. An alarm on any of the 26 facts above 0.2 would ring on {facts.filter((n) => n > 0).length} of {q.length} ordinary days. The second test on the drift page (KS) finds at least {Math.min(...ks)} of the 21 facts without weather “significantly different” every day. With this many rows, even a harmless difference is significant. After a week of that, nobody reads the alarms.</P>
      <P>The last two signals were chosen after the faults were known, so they look better here than they would in real use. A limit has to be set on ordinary days, before the fault.</P>
      <P>So a good alarm has one owner and one action. The rest belongs on a page that somebody looks at once a week. <A step="path">What happens after an alarm</A></P>
    </Stack>
  );
}
