"use client";

// Steps 14 to 17: why a score is what it is, how a model is saved and put into use, when to replace it, and the limits.

import Link from "next/link";
import { useState } from "react";
import { ErrorBox, Refreshing, Skeleton } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import { fmtBytes } from "@/lib/inside";
import type { Day, ModelFiles } from "@/lib/insideData";
import { TRIED, training, type Gate, type Overview, type Shift } from "@/lib/insideTraining";
import { Checks, Facts, Mono, Pick, useLoad } from "../parts";
import { B, Head, Kept, Live, P, Stack, Table, pct } from "./shared";

const signed = (v: number, d = 3) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(d)}`;

export function ReasonsStep({ files, segment, onSegment }: { files: ModelFiles; segment: string; onSegment: (s: string) => void }) {
  const [day, setDay] = useState<Day>("alpha");
  const [all, setAll] = useState(false);
  const { data: d, loading, err, retry } = useLoad(() => training.reasons(segment, day), `${segment}|${day}`);
  const max = Math.max(...(d?.facts ?? []).map((f) => Math.abs(f.push)), 1e-9);
  const rest = d ? d.facts.slice(8).reduce((s, f) => s + f.push, 0) : 0;
  return (
    <Stack>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap gap-4">
          <Pick label="Power line" value={segment} onChange={onSegment} options={[...new Set([files.example, segment, ...files.segments])].map((s) => ({ id: s, label: s }))} />
          <Pick label="Day" value={day} onChange={setDay} options={files.days.map((x) => ({ id: x.id, label: x.name }))} />
        </div>
        <Live />
      </div>
      {err ? <ErrorBox error={err} onRetry={retry} /> : !d ? <Skeleton className="h-64" label="Splitting the score…" /> : (
        <Refreshing active={loading}><Stack>
          <div>
            <div className="flex justify-between gap-4 border-b border-slate-300 pb-2 text-sm text-slate-800"><span>Starting value: the model’s average score</span><B>{signed(d.start)}</B></div>
            <ul>{(all ? d.facts : d.facts.slice(0, 8)).map((f) => (
              <li key={f.id} className="grid grid-cols-[1fr_4rem] items-center gap-x-4 border-b border-slate-200 py-2 text-sm @mid:grid-cols-[16rem_1fr_4rem]">
                <span className="text-slate-800">{f.label}: {f.value}</span>
                <span aria-hidden className="relative order-last col-span-2 h-3 @mid:order-none @mid:col-span-1"><span className="absolute inset-y-0 left-1/2 w-px bg-slate-400" /><span className={`absolute inset-y-0 rounded-sm ${f.push >= 0 ? "bg-orange-600" : "bg-blue-600"}`} style={{ width: `${(Math.abs(f.push) / max) * 50}%`, [f.push >= 0 ? "left" : "right"]: "50%" }} /></span>
                <span className="text-right tabular-nums text-slate-900">{signed(f.push)}</span>
              </li>))}
              {!all && <li className="flex justify-between gap-4 border-b border-slate-200 py-2 text-sm text-slate-700"><span>The other {d.facts.length - 8} facts together</span><span className="tabular-nums text-slate-900">{signed(rest)}</span></li>}
            </ul>
            <div className="flex justify-between gap-4 pt-2 text-sm font-semibold text-slate-900"><span>Sum</span><span className="tabular-nums">{signed(d.sum)}</span></div>
            <p className="mt-1 text-sm text-slate-700">Orange pushes the risk up, blue pushes it down. <button onClick={() => setAll((v) => !v)} aria-expanded={all} className="py-1 text-sky-800 underline">{all ? "Show the top 8" : `Show all ${d.facts.length}`}</button></p>
          </div>
          <P>The trees’ own total for this line is <B>{signed(d.total)}</B>, the same number. That becomes a raw score of <B>{d.raw.toFixed(3)}</B>, and after calibration a chance of <B>{pct(d.probability)}</B>.</P>
          <P>The pushes explain the trees, before calibration. They say what the model used, not what causes outages.</P>
        </Stack></Refreshing>)}
    </Stack>
  );
}

const gateItems = (g: Gate) => g.checks.map((c) => ({ id: c.name, label: c.name === "PR-AUC" ? "PR-AUC is not clearly lower" : "Brier score is not clearly higher", state: c.passed ? "passed" as const : "failed" as const,
  note: `New ${c.new.toFixed(4)}, active ${c.active.toFixed(4)}, limit ${c.limit.toFixed(4)}` }));

export function Release({ o, files }: { o: Overview; files: ModelFiles }) {
  const r = o.run;
  return (
    <Stack>
      <div>
        <Head right={<Live />}>1. Save the model with its record</Head>
        <Facts items={[["Run", r.run_id], ["Seed", r.seed], ["Rows", fmtNum(r.rows)], ["Training days", `${r.from} to ${r.to}`], ["Version of the facts", r.facts_version], ["Trained in", `${fmtNum(r.seconds, 1)} s, all models and tests`], ["Fingerprint of the trees", `${r.fingerprint.slice(0, 16)}…`]]} />
        <ul className="mt-4">{files.files.map((x) => <li key={x.name} className="grid gap-x-4 border-t border-slate-200 py-2 text-sm @mid:grid-cols-[14rem_1fr_auto]"><Mono>{x.name}</Mono><span className="text-slate-700">{x.holds}</span><span className="tabular-nums text-slate-900">{fmtBytes(x.bytes)}</span></li>)}</ul>
        <p className="mt-2 text-sm text-slate-700">{o.saved.luck.same_seed_identical ? "Training twice with the same rows and seed gave exactly the same scores (saved test)." : "Training twice with the same seed did not give the same scores (saved test)."}</p>
      </div>
      <div>
        <Head right={<Live />}>2. Compare it with the model in use</Head>
        {o.gate ? <><p className="mb-3 text-sm text-slate-700">Compared with <Mono>{o.gate.compared_with ?? "the model in use then"}</Mono> on the same held-back rows:</p><Checks items={gateItems(o.gate)} /></>
          : <P>The active model was made when the app’s data was set up, so there was no earlier model to compare it with.</P>}
        <p className="mb-3 mt-4 max-w-[70ch] text-sm text-slate-700">To show a refusal, the same check is run on the simpler model as if it wanted to replace the trees. {o.simpler_gate.passed ? "It passes." : "It is refused:"}</p>
        <Checks items={gateItems(o.simpler_gate)} />
      </div>
      <div>
        <Head right={<Live />}>3. A person puts it into use</Head>
        <P>A new model waits. A person makes it active in <Link href="/model-lab" className="text-sky-800 underline">Model Lab</Link>, all lines are scored again, and an earlier model can be made active again the same way. If scoring fails, the app goes back to the model it had.</P>
        <div className="mt-3"><Table strong={r.run_id} head={["Newest runs", "In use", "PR-AUC", "Brier score"]} rows={o.runs.map((x) => ({ id: x.run_id, cells: [<Mono key="r">{x.run_id}</Mono>, x.active ? "Yes" : "No", x.pr_auc.toFixed(3), x.brier.toFixed(4)] }))} /></div>
      </div>
    </Stack>
  );
}

function ShiftView({ d }: { d: Shift }) {
  const big = d.bins.reduce((a, b) => (b.adds > a.adds ? b : a));
  const state = d.psi > d.act ? "a large shift" : d.psi > d.watch ? "a shift to watch" : "stable";
  return (
    <Stack>
      <p className="text-base text-slate-800">Drift score (PSI): <B>{d.psi.toFixed(3)}</B>, {state}. Up to {d.watch} is stable, and above {d.act} is a large shift.</p>
      <Table strong={String(big.from)} head={[d.label, "Then: training rows", "Now: today’s lines", "Adds to the score"]} rows={d.bins.map((b) => ({ id: String(b.from), cells: [`${b.from} to ${b.to}`, pct(b.then), pct(b.now), b.adds.toFixed(4)] }))} />
      <p className="max-w-[70ch] text-sm tabular-nums text-slate-700">Each group adds (now − then) × ln(now ÷ then). For {big.from} to {big.to}: ({big.now.toFixed(4)} − {big.then.toFixed(4)}) × ln({big.now.toFixed(4)} ÷ {big.then.toFixed(4)}) = {big.adds.toFixed(4)}. An empty group counts as 0.0001, because ln(0) does not exist.</p>
      {d.weather && <P>This is a weather fact. One day’s forecast never looks like two years of weather, so the app marks such a shift as expected and does not advise a retrain because of it.</P>}
    </Stack>
  );
}

export function Drift({ o, files }: { o: Overview; files: ModelFiles }) {
  const [fact, setFact] = useState("asset_age_years");
  const [day, setDay] = useState<Day>("normal");
  const { data, loading, err, retry } = useLoad(() => training.shift(fact, day), `${fact}|${day}`);
  return (
    <Stack>
      <div>
        <Head right={<Live />}>Compare one fact, then and now</Head>
        <div className="mb-4 flex flex-wrap gap-4">
          <Pick label="Fact" value={fact} onChange={setFact} options={o.facts.map((f) => ({ id: f.id, label: f.label }))} />
          <Pick label="Day" value={day} onChange={setDay} options={files.days.map((x) => ({ id: x.id, label: x.name }))} />
        </div>
        {err ? <ErrorBox error={err} onRetry={retry} /> : !data ? <Skeleton className="h-64" label="Comparing…" /> : <Refreshing active={loading}><ShiftView d={data} /></Refreshing>}
      </div>
      <div>
        <Head>When does the app advise a retrain?</Head>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-700">
          <li>Facts that shift while the scores stay the same: watch them.</li>
          <li>Scores that shift during a storm, or while the weather feed is off: expected.</li>
          <li>Scores that shift on a normal day: retrain.</li>
        </ol>
        <p className="mt-2 text-sm text-slate-700">The <Link href="/drift" className="text-sky-800 underline">drift page</Link> applies this to all facts. A person starts the retrain. Nothing starts it automatically.</p>
      </div>
      <P>Drift says that the inputs changed, not that the model got worse. That takes real answers, which arrive 72 hours later. The app does not collect them, because its data ends on one fixed day.</P>
    </Stack>
  );
}

export function Limits({ o }: { o: Overview }) {
  const s = o.saved, same = s.cheating.find((c) => c.id === "same_days")!;
  const alt = s.settings.reduce((a, b) => (b.storm_mean > a.storm_mean ? b : a));
  const items: [string, React.ReactNode, string][] = [
    ["The data is invented", "A simulator made the outages from many of the same facts the model gets. The scores show that the method works, not how well it would do on a real grid.", "Train and test on real outage history."],
    [`There are only ${o.storms.length} storms`, `The held-back days contain one of them. Leaving out each storm in turn helps, but the results differ widely, from ${Math.min(...o.storms.map((x) => x.pr_auc)).toFixed(2)} to ${Math.max(...o.storms.map((x) => x.pr_auc)).toFixed(2)}.`, "Add more years and more kinds of storm."],
    ["The settings were not searched", <>Chosen by hand, without early stopping.{alt.id !== "as_used" && <> “{TRIED[alt.id]}” did at least as well.</>}</>, "Search on one set of days, and confirm on another."],
    ["No untouched final test", "The held-back days make the calibration and also measure the result. The five blocks reduce this problem for the Brier score, but there is no third set of days.", "Keep the newest storm season aside until the end."],
    ["Three facts have no history", "Condition, loading and canopy use today’s value in old rows.", "Store each value with the dates it was valid."],
    ["Facts go by event date", `Records that arrived late are counted too early. Today that is ${o.late_inspections} pole inspections.`, "Also filter on the arrival date."],
    ["Crew findings do not teach the model", "A finding changes that line’s facts and score at once. It is stored, but training does not use it as an answer.", "Add confirmed findings as labelled rows, and watch for bias towards the lines crews were sent to."],
    ["Retraining is started by hand", "There is no schedule, and no check of past predictions against real outages.", "Score last week’s predictions every week, and retrain on a clear drop."],
  ];
  return (
    <Stack>
      <div>
        <Head right={<Kept o={o} />}>What is not done, and what would fix it</Head>
        <ul>{items.map(([name, what, fix]) => (
          <li key={name} className="grid gap-x-6 gap-y-1 border-t border-slate-200 py-3 text-sm @wide:grid-cols-[14rem_1fr_1fr]"><b className="text-slate-900">{name}</b><span className="text-slate-700">{what}</span><span className="text-slate-700"><b className="text-slate-900">Fix: </b>{fix}</span></li>))}
        </ul>
      </div>
      <P>What is done: rows are split by time, whole storms are left out as a test, and the calibration is measured on days it has not seen. Learning from the tested days would have looked better ({same.held_back.toFixed(3)} against {s.cheating.find((c) => c.id === "past_only")!.held_back.toFixed(3)}), and it would have been wrong.</P>
    </Stack>
  );
}
