"use client";

// Steps 7 to 9: one tree by hand, many trees in a row, and the settings.

import { useState } from "react";
import { Button, ErrorBox, Skeleton } from "@/components/ui";
import { fmtNum } from "@/lib/api";
import { SETTINGS, TRIED, training, type Hand, type Overview, type Small } from "@/lib/insideTraining";
import { Pick, useLoad } from "../parts";
import { B, COLOR, Head, Kept, LineDay, Live, P, Stack, Table, TreesChart, pct } from "./shared";

const n3 = (v: number) => v.toFixed(3);
const signed = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(3)}`;

function HandLoad({ children }: { children: (h: Hand) => React.ReactNode }) {
  const { data, err, retry } = useLoad(training.hand, "hand");
  return err ? <ErrorBox error={err} onRetry={retry} /> : !data ? <Skeleton className="h-64" label="Growing trees on twelve rows…" /> : <>{children(data)}</>;
}

function OneTree({ h }: { h: Hand }) {
  const r = h.rounds[0], win = r.tried.find((t) => t.fact === r.winner)!, at = h.facts.findIndex((f) => f.id === r.winner);
  const yes = h.rows.filter((x) => x.label).length;
  return (
    <Stack>
      <div>
        <Head right={<Live />}>1. Start with one guess for everyone</Head>
        <P>Here are {h.rows.length} real rows and three of their facts. {yes} of the {h.rows.length} say yes, so the first guess for every row is <B>{pct(r.rows[0].chance, 0)}</B>. The error is the answer minus the guess.</P>
        <div className="mt-3"><Table head={["Line and day", ...h.facts.map((f) => f.label), "Answer", "Guess", "Error"]} rows={h.rows.map((x, i) => ({ id: `${x.segment_id}${x.day}`, cells: [<LineDay key="l" line={x.segment_id} day={x.day} />, ...x.values, x.label ? "1, yes" : "0, no", n3(r.rows[i].chance), signed(r.rows[i].error)] }))} /></div>
      </div>
      <div>
        <Head>2. Try every question, and keep the best</Head>
        <P>For each fact, every possible cut between two rows is tried. The gain says how much better the errors sort into two groups. The highest gain wins.</P>
        <div className="mt-3"><Table strong={r.winner} head={["Best question for this fact", "Gain"]} rows={r.tried.map((t) => ({ id: t.fact, cells: [t.cut === undefined ? t.label : `${t.label}: ${Number(t.cut.toFixed(3))} or less?`, t.gain?.toFixed(3) ?? "None"] }))} /></div>
      </div>
      <div>
        <Head>3. Give each side its points</Head>
        <P>Points = learning rate × sum of errors ÷ (sum of guess × (1 − guess) + {h.lambda}). The + {h.lambda} keeps a side with few rows from getting a large value. The rate here is {h.rate}, so that the steps are easy to see.</P>
        <div className="mt-3"><Table head={["Side", "Rows", "Sum of errors", "Sum of guess × (1 − guess)", "Points"]} rows={r.ends.map((e) => ({ id: e.side, cells: [`${win.label} is ${e.side === "yes" ? "" : "more than "}${Number(win.cut!.toFixed(3))}${e.side === "yes" ? " or less" : ""}`, e.rows, signed(e.error_sum), n3(e.room_sum), <B key="p">{signed(e.points)}</B>] }))} /></div>
        <p className="mt-2 max-w-[70ch] text-sm tabular-nums text-foreground">First side: {h.rate} × {r.ends[0].error_sum.toFixed(2)} ÷ ({r.ends[0].room_sum.toFixed(2)} + {h.lambda}) = {signed(r.ends[0].points)}. For {h.rows[0].segment_id}, the fact is {h.rows[0].values[at]}, so its score goes from {n3(r.rows[0].before)} to {n3(r.rows[0].after)}, and its guess from {pct(r.rows[0].chance)} to {pct(r.rows[0].chance_after)}.</p>
      </div>
      <P>The real model does the same with 26 facts and up to 31 ends per tree. An automatic test checks these sums against LightGBM, the library that trains the real model.</P>
    </Stack>
  );
}

export const TreeStep = () => <HandLoad>{(h) => <OneTree h={h} />}</HandLoad>;

function Rounds({ h }: { h: Hand }) {
  const [n, setN] = useState(3);
  const r = h.rounds[n - 1], win = r.tried.find((t) => t.fact === r.winner)!;
  const wrong = h.rows.reduce((s, x, i) => s + Math.abs(x.label - r.rows[i].chance_after), 0) / h.rows.length;
  return (
    <div>
      <Head right={<Live />}>The same twelve rows, tree after tree</Head>
      <label className="mb-3 block text-sm text-foreground">Tree <B>{n}</B> of {h.rounds.length}<input type="range" min={1} max={h.rounds.length} value={n} onChange={(e) => setN(Number(e.target.value))} className="mt-2 block w-full" /></label>
      <P>Tree {n} asks: <b className="text-foreground">{win.label}: {Number(win.cut!.toFixed(3))} or less?</b> It looks at the errors left by {n === 1 ? "the first guess" : n === 2 ? "tree 1" : `trees 1 to ${n - 1}`}. After it, the guesses are off by <B>{pct(wrong)}</B> on average.</P>
      <div className="mt-3"><Table head={["Line and day", "Answer", "Error before", "Points added", "Guess after"]} rows={h.rows.map((x, i) => ({ id: `${x.segment_id}${x.day}`, cells: [<LineDay key="l" line={x.segment_id} day={x.day} />, x.label ? "1, yes" : "0, no", signed(r.rows[i].error), signed(r.rows[i].after - r.rows[i].before), pct(r.rows[i].chance_after)] }))} /></div>
    </div>
  );
}

function TrainNow() {
  const [rate, setRate] = useState("0.04");
  const [leaves, setLeaves] = useState("31");
  const [d, setD] = useState<Small | null>(null);
  const [trained, setTrained] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = () => {
    setBusy(true); setErr(null);
    training.small(rate, leaves).then((x) => { setD(x); setTrained(`Learning rate ${rate}, ${leaves} ends per tree`); }).catch((e) => setErr(e instanceof Error ? e.message : String(e))).finally(() => setBusy(false));
  };
  const last = d?.curve[d.curve.length - 1];
  return (
    <div>
      <Head right={<Live />}>Train a small model now</Head>
      <P>This trains 100 trees on a sample of 3,000 rows and checks every step on 3,000 held-back rows. The app’s own model is not changed.</P>
      <div className="my-3 flex flex-wrap items-end gap-4">
        <Pick label="Learning rate" value={rate} onChange={setRate} options={[{ id: "0.04", label: "0.04, small steps" }, { id: "0.1", label: "0.1" }, { id: "0.3", label: "0.3, large steps" }]} />
        <Pick label="Ends per tree" value={leaves} onChange={setLeaves} options={[{ id: "4", label: "4, simple trees" }, { id: "31", label: "31, detailed trees" }]} />
        <Button onClick={go} loading={busy}>Train it</Button>
      </div>
      {err && <ErrorBox error={err} onRetry={go} />}
      {d && last && (
        <div aria-live="polite">
          <p className="mb-3 text-sm text-foreground">{trained}. Trained and checked in <B>{fmtNum(d.ms)} ms</B> on the server. On held-back rows the best score came after <B>{d.best}</B> {d.best === 1 ? "tree" : "trees"}.</p>
          <TreesChart rows={d.curve} mark={{ x: d.best, label: "Best" }} series={[{ key: "learned", name: "Rows it learned from", color: COLOR.learned }, { key: "held_back", name: "Held-back rows", color: COLOR.held }]} />
          <p className="mt-2 max-w-[70ch] text-sm text-foreground">After 100 trees it scores <B>{n3(last.learned)}</B> on rows it has seen and <B>{n3(last.held_back)}</B> on rows it has not. The gap is what it learned by heart.</p>
        </div>)}
    </div>
  );
}

export const Boosting = () => <Stack><HandLoad>{(h) => <Rounds h={h} />}</HandLoad><TrainNow /></Stack>;

export function Settings({ o }: { o: Overview }) {
  const s = o.saved, used = s.settings[0];
  const best = s.settings.reduce((a, b) => (b.storm_mean > a.storm_mean ? b : a));
  const seeds = s.luck.seeds.map((x) => x.held_back), lo = Math.min(...seeds), hi = Math.max(...seeds);
  const top = s.curve.reduce((a, b) => (b.held_back > a.held_back ? b : a));
  return (
    <Stack>
      <div>
        <Head right={<Live />}>The settings of the active model</Head>
        <dl className="text-sm">{SETTINGS.map((x) => <div key={x.id} className="grid grid-cols-[1fr_auto] gap-x-4 border-t border-border py-2 @mid:grid-cols-[14rem_1fr_5rem]"><dt className="font-medium text-foreground">{x.name}</dt><dd className="order-last col-span-2 text-foreground @mid:order-none @mid:col-span-1">{x.what}</dd><dd className="text-right font-semibold tabular-nums text-foreground">{o.settings[x.id]}</dd></div>)}</dl>
        <p className="mt-3 max-w-[70ch] text-sm text-foreground"><b className="text-foreground">Fixed directions.</b> For {o.up.length} facts a higher value may never lower the risk, such as {o.up[0]} and {o.up[o.up.length - 3]}. For {o.down.length}, a higher value may never raise it: {o.down.join(" and ")}.</p>
      </div>
      <div>
        <Head right={<Kept o={o} />}>More trees, up to the {o.settings.n_estimators} in use</Head>
        <TreesChart rows={s.curve} series={[{ key: "learned", name: "Rows it learned from", color: COLOR.learned }, { key: "held_back", name: "Held-back rows", color: COLOR.held }, { key: "storm_mean", name: "Storms left out, average", color: COLOR.storm }]} />
        <p className="mt-2 max-w-[70ch] text-sm text-foreground">On held-back rows the score is best near {top.trees} trees ({n3(top.held_back)}) and is {n3(s.curve[s.curve.length - 1].held_back)} at {o.settings.n_estimators}. Training did not stop there, because no early stopping is used. On storms left out, it is about level after 150 trees. The three lines come from different days, so compare how each one moves, not how high it is.</p>
      </div>
      <div>
        <Head right={<Kept o={o} />}>The same training with one setting changed</Head>
        <Table strong="as_used" head={["Version", "Rows it learned from", "Held-back rows", "Storms left out, average"]} rows={s.settings.map((x) => ({ id: x.id, cells: [TRIED[x.id], n3(x.learned), n3(x.held_back), n3(x.storm_mean)] }))} />
        <p className="mt-2 max-w-[70ch] text-sm text-foreground">All numbers are PR-AUC, a score for how well the lines are ordered, where 1 is perfect. Compare within a column, because each column has different days. Six runs that differ only in the seed gave {n3(lo)} to {n3(hi)} on held-back rows, so differences of about {(hi - lo).toFixed(2)} can be chance.</p>
      </div>
      <P>The settings were chosen by hand, not by a search. {best.id !== "as_used" && <>The version “{TRIED[best.id]}” did best on storms left out ({n3(best.storm_mean)} against {n3(used.storm_mean)}) and scored {n3(best.held_back)} against {n3(used.held_back)} on held-back rows. It is a good candidate for a next model. </>}A fair search would need a third set of days, kept untouched until the end.</P>
    </Stack>
  );
}
