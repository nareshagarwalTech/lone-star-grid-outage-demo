"use client";

// Steps 1 to 4: what can change, what the app's check says today, and how to tell a season from a real change.

import Link from "next/link";
import { useState } from "react";
import { api, fmtNum } from "@/lib/api";
import { faulty, mean, type Overview } from "@/lib/insideMonitoring";
import { training } from "@/lib/insideTraining";
import type { DriftReport } from "@/lib/types";
import { B, Head, Live, Loaded, P, Stack, Table, pct } from "../evaluation/shared";
import { Facts, Pick } from "../parts";
import type { WalkStep } from "../Walk";
import { A, Replayed, longDay, n1, sc } from "./shared";

const ADVICE: Record<DriftReport["advice"], string> = { stable: "No retrain needed", expected_storm: "Expected: a storm is loaded", expected_fallback: "Expected: the weather feed is off", retrain: "Look into retraining" };

export function Short({ o, steps }: { o: Overview; steps: WalkStep[] }) {
  const s = o.saved, quiet = s.days.filter((d) => !d.storm);
  const at = (id: string) => steps.findIndex((x) => x.id === id) + 1;
  return (
    <Stack>
      <Table head={["What is watched", "What it can tell", "What it cannot tell", "In the app"]} rows={[
        { id: "in", cells: [<b key="b">The facts going in</b>, "Today looks different from the past", "Whether the predictions got worse", "Yes"] },
        { id: "out", cells: [<b key="b">The scores coming out</b>, "The model now says something else", "Which of the two is right", "Yes, and the advice follows this"] },
        { id: "real", cells: [<b key="b">What really happened</b>, "Whether the predictions were right", "Anything about the last 72 hours", "No. Replayed here for past days"] }]} />
      <div>
        <Head right={<Replayed o={o} />}>What the replay found</Head>
        <P>The app’s daily check was run again for each of the {s.days.length} days that the trees did not learn from. Then two faults were planted in a copy of the data.</P>
        <ul className="mt-2 max-w-[70ch] list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-foreground">
          <li>On {quiet.length} ordinary days it never raised a false alarm.</li>
          <li>It missed one planted fault, and found the other only after weeks. <A step="missed">Step {at("missed")}</A></li>
          <li>It found that the model expected about twice as many outages on ordinary days as really happen. A drift score cannot show that. The model has been corrected since. <A step="worse">Step {at("worse")}</A></li>
          <li>Retraining did not simply repair a planted fault. <A step="repair">Step {at("repair")}</A></li>
        </ul>
      </div>
      <P>What a drift score is, and how it is worked out group by group, is explained in <Link href="/inside?layer=training&step=drift" scroll={false} className="text-info underline">Model training</Link>. This layer is about using it every day.</P>
    </Stack>
  );
}

export function Kinds({ o }: { o: Overview }) {
  const f = faulty(o.saved), of = (k: keyof typeof f[number]) => n1(mean(f.map((d) => Number(d[k]))));
  return (
    <Stack>
      <Table head={["What changed", "Example", "The facts", "The link from facts to outages", "Right reaction"]} rows={[
        { id: "feed", cells: [<b key="b">The data is broken</b>, "A supplier starts to send wind in km/h", "Look different, and are wrong", "The same", "Repair the feed. Never train on it"] },
        { id: "data", cells: [<b key="b">The world looks different</b>, "Winter comes, or a storm", "Look different, and are right", "The same", "Usually nothing. Watch if it is new to the model"] },
        { id: "link", cells: [<b key="b">The causes changed</b>, "A bad batch of cable starts to fail", "Look the same", "Different", "Find the cause, act on it, then teach the model"] }]} />
      <P>The second is called data drift, and the third concept drift. A drift score reacts to the first two and cannot tell them apart. It does not see the third.</P>
      <div>
        <Head right={<Replayed o={o} />}>Two of them, planted in a copy of the data</Head>
        <P>Both start on {longDay(o.saved.fault_day)}. The numbers are averages for the {f.length} days after that.</P>
        <div className="mt-3"><Table numbers={3} head={["Each day", "As it was", "Wind in km/h", "Bad cable"]} rows={[
          { id: "a", cells: ["Lines flagged for a patrol", of("flagged"), <B key="b">{of("km_flagged")}</B>, of("cable_flagged")] },
          { id: "b", cells: ["Lines expected to have an outage", of("expected"), <B key="b">{of("km_expected")}</B>, of("cable_expected")] },
          { id: "c", cells: ["Lines that had one", of("real"), of("real"), <B key="b">{of("cable_real")}</B>] }]} /></div>
        <p className="mt-2 max-w-[70ch] text-sm text-foreground">Wrong wind changes what the model says and not what happens. Bad cable changes what happens and hardly what the model says.</p>
        <p className="mt-2 max-w-[70ch] text-sm text-foreground">How they were planted: the wind forecast is multiplied by 1.609. Each of the {fmtNum(o.saved.underground)} underground lines gets an extra {pct(o.saved.cable_chance, 1)} chance of an outage per day, and the facts that count past outages are worked out again.</p>
      </div>
    </Stack>
  );
}

function BiggestGroup({ fact }: { fact: string }) {
  return (
    <Loaded id={fact} load={() => training.shift(fact, "normal")}>{(d) => {
      const g = d.bins.reduce((a, b) => (b.adds > a.adds ? b : a));
      return (
        <div>
          <Head right={<Live />}>The largest part of that score, by hand</Head>
          <P>{d.label}, from {g.from} to {g.to}:</P>
          <ol className="mt-2 max-w-[70ch] list-decimal space-y-1.5 pl-5 text-sm tabular-nums leading-relaxed text-foreground">
            <li>In the training rows, {pct(g.then, 1)} of lines were in this group. Of 1,200 lines that would be {fmtNum(Math.round(g.then * 1200))}.</li>
            <li>Today it is {pct(g.now, 1)}, which is {fmtNum(Math.round(g.now * 1200))} lines.{g.now <= 0.0001 && " An empty group counts as 0.0001, because the logarithm of 0 does not exist."}</li>
            <li>The difference is {(g.now - g.then).toFixed(4)}. The ratio is {(g.now / g.then).toFixed(g.now / g.then < 0.1 ? 4 : 2)}, and its natural logarithm is {Math.log(g.now / g.then).toFixed(4)}.</li>
            <li>Multiply the two: <B>{g.adds.toFixed(4)}</B>. All {d.bins.length} groups together give <B>{d.psi.toFixed(4)}</B>.</li>
          </ol>
        </div>);
    }}</Loaded>
  );
}

export function Today({ o }: { o: Overview }) {
  const y = o.saved.yardsticks, line = o.saved.chance.find((c) => c.lines === 1200)!, small = o.saved.chance.find((c) => c.lines === 150)!;
  const [picked, setFact] = useState<string | null>(null);
  return (
    <Stack>
      <Loaded id="drift" load={api.drift}>{(d) => {
        const red = d.features.filter((f) => f.status === "red"), amber = d.features.filter((f) => f.status === "amber"), expected = d.features.filter((f) => (f.status as string) === "expected");
        const fact = picked ?? red[0]?.feature ?? d.features[0].feature;
        return (
          <Stack>
            <div>
              <Head right={<Live />}>The app’s check, now</Head>
              <Facts items={[["Facts with a large shift", red.length], ["Facts to watch", amber.length], ["Weather and season, expected", expected.length], ["Drift score of the risk scores", sc(d.score_shift.psi)]]} />
              <p className="mt-3 text-sm text-foreground">Advice: <B>{ADVICE[d.advice]}</B>. It follows the risk scores and not the facts. All {d.features.length} facts are on the <Link href="/drift" className="text-info underline">drift page</Link>.</p>
            </div>
            <div>
              <Pick label="Look into one fact" value={fact} onChange={setFact} options={d.features.map((f) => ({ id: f.feature, label: `${f.label}: ${sc(f.psi)}` }))} />
              <div className="mt-4"><BiggestGroup key={fact} fact={fact} /></div>
            </div>
          </Stack>);
      }}</Loaded>
      <div>
        <Head right={<Replayed o={o} />}>Did the grid change, or is “then” a poor comparison?</Head>
        <P>The outage records start on {longDay(y.record_starts)}. For the first year of training rows, “outages in the last 12 months” had fewer than 12 months to count. So the app compares a full year now with part of a year then.</P>
        <div className="mt-3"><Table numbers={2} head={["Drift score of today’s lines", "Against all training rows", "Only rows with a full year behind them"]} rows={y.facts.slice(0, 6).map((f) => ({ id: f.id, cells: [f.label, sc(f.all), <B key="b">{sc(f.full)}</B>] }))} /></div>
        <p className="mt-2 max-w-[70ch] text-sm leading-relaxed text-foreground">The feeder outage rate falls from {sc(y.facts[0].all)} to {sc(y.facts[0].full)}, so most of that alarm came from the short record. Its average was {y.feeder_rate.short.toFixed(2)} in the first year, {y.feeder_rate.full.toFixed(2)} after it, and is {y.feeder_rate.now.toFixed(2)} today. “{y.facts[1].label}” stays high, at {sc(y.facts[1].full)}. It can look back at most as far as the record goes, and the record is still growing. That is a likely reason, not a proven one.</p>
      </div>
      <div>
        <Head right={<Replayed o={o} />}>How large is a score when nothing changed?</Head>
        <Table numbers={3} head={["Lines compared", "Typical score", "1 in 20 is above", "Largest seen"]} rows={o.saved.chance.map((c) => ({ id: String(c.lines), strong: c.lines === 1200, cells: [fmtNum(c.lines), c.middle.toFixed(4), c.high.toFixed(4), c.largest.toFixed(4)] }))} />
        <p className="mt-2 max-w-[70ch] text-sm leading-relaxed text-foreground">Training rows were compared with random samples of themselves. With 1,200 lines, chance alone stays below {sc(line.largest)}, far from the limit of {o.watch}. With 150 lines, about one zone, it reaches {sc(small.largest)}. The usual limits only fit large groups.</p>
      </div>
    </Stack>
  );
}

const MONTH: Record<number, string> = { 8: "August", 11: "November" };
export function Season({ o }: { o: Overview }) {
  const s = o.saved, q = s.days.filter((d) => !d.storm), m = s.yardsticks.months, lightning = m.find((x) => x.month === 11 && x.id === "forecast_lightning_density")!, gust = m.find((x) => x.month === 11 && x.id === "forecast_max_wind_gust")!;
  return (
    <Stack>
      <div>
        <Head right={<Replayed o={o} />}>One month of forecasts, compared in two ways</Head>
        <Table numbers={2} head={["Forecast for 2026", "Against all training rows", "Against the same month of 2025"]} rows={m.map((x) => ({ id: `${x.id}${x.month}`, cells: [`${x.label}, ${MONTH[x.month]}`, sc(x.all_year), <B key="b">{sc(x.same_month)}</B>] }))} />
        <p className="mt-2 max-w-[70ch] text-sm leading-relaxed text-foreground">November lightning looks like a huge shift against the whole record, and like nothing against last November. That was the season. November wind falls too, but stays at {sc(gust.same_month)}. Each month is only {gust.values} forecasts, 8 zones on about 30 days, and neighbours share the same weather. One calm November against one windy one can do this.</p>
      </div>
      <ul className="max-w-[70ch] list-disc space-y-2 pl-5 text-sm leading-relaxed text-foreground">
        <li><b>Season:</b> large against the whole year, small against the same weeks last year ({sc(lightning.all_year)} and {sc(lightning.same_month)} above).</li>
        <li><b>Real change:</b> still large against the same weeks of several years, and it does not go away.</li>
        <li><b>Broken feed:</b> a jump from one day to the next, often in every zone at once, by a suspicious factor.</li>
      </ul>
      <div>
        <Head>What the app does today</Head>
        <P>It does not compare seasons. It marks the five weather and season facts as “expected” and leaves them out of its count. That avoids {fmtNum(q.length)} alarms on {fmtNum(q.length)} ordinary days, and it has a price: a broken wind feed is marked “expected” too. With one earlier year, last year’s month is one sample of the season. A fair comparison needs several.</P>
      </div>
    </Stack>
  );
}
