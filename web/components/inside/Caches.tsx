"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button, Card, ErrorBox, LearnNote, Skeleton } from "@/components/ui";
import { fmtNum, fmtUsd } from "@/lib/api";
import { fmtBytes } from "@/lib/inside";
import {
  CACHES, EXAMPLES, SWITCHES, TRIES, VISIT_MINUTES, cacheApi, type CacheKey, type KvRun, type LabRun, type LabStep, type StepState, type Switches, type TryId, type Tried,
} from "@/lib/insideCaches";
import { AskForm, Facts, Mono, Origin, Sub, useLoad } from "./parts";

const LIVE = <Origin>Live from the server</Origin>;
const fmtMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : ms >= 10 ? `${Math.round(ms)} ms` : ms >= 0.01 ? `${ms.toFixed(2)} ms` : "under 0.01 ms");
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Switch({ on, onChange, label, busy }: { on: boolean; onChange: (on: boolean) => void; label: string; busy?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={busy} onClick={() => onChange(!on)}
      className="inline-flex shrink-0 items-center gap-2 rounded-full py-1 text-sm font-semibold text-foreground disabled:opacity-60">
      <span className={`relative h-6 w-11 rounded-full transition-colors ${on ? "bg-info" : "bg-input"}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-card transition-[left] ${on ? "left-[1.375rem]" : "left-0.5"}`} /></span>
      <span className="w-7 text-left">{on ? "On" : "Off"}</span>
    </button>
  );
}

/** How the run with the cache compares with the run without it. */
function Difference({ off, on }: { off?: number; on?: number }) {
  if (off === undefined || on === undefined) return <span className="text-muted-foreground">Try both to compare</span>;
  if (on >= off * 0.95) return <span>{on > off * 1.05 ? "The cache is slower here" : "About the same"}</span>;
  const times = off / Math.max(on, 0.001);
  return <span>{times > 1000 ? "Over 1,000" : times >= 10 ? fmtNum(Math.round(times)) : times.toFixed(1)} times faster</span>;
}

// ------------------------------------------------------------------ one question through every cache

const STEP: Record<LabStep["id"], string> = { exact: "Same question", similar: "Same meaning", search: "Search results", claude: "Prompt cache" };
const STATE: Record<StepState, { text: string; tone: string }> = {
  hit: { text: "Hit", tone: "bg-success-soft text-success ring-success/30" },
  miss: { text: "Miss", tone: "bg-warning-soft text-warning ring-warning/30" },
  off: { text: "Off", tone: "bg-card text-foreground ring-input" },
  skipped: { text: "Skipped", tone: "bg-muted text-foreground ring-border" },
  unavailable: { text: "Unavailable", tone: "bg-destructive-soft text-destructive ring-destructive/30" },
};
const BY: Record<LabRun["answered_by"], string> = {
  exact: "Same-question cache", similar: "Same-meaning cache", claude: "Claude", guardrail: "Guardrail", nobody: "Nobody",
};

const newVisit = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join("");

function versus(now: LabRun, before: LabRun) {
  const ms = before.ms - now.ms, usd = before.usd - now.usd;
  const time = Math.abs(ms) < 50 ? "took about as long" : `was ${fmtMs(Math.abs(ms))} ${ms > 0 ? "faster" : "slower"}`;
  const money = Math.abs(usd) < 0.00001 ? "cost the same" : `cost ${fmtUsd(Math.abs(usd))} ${usd > 0 ? "less" : "more"}`;
  return `This run ${time} and ${money} than the run before it.`.replace("as long and", "as long, and").replace("cost the same than", "cost the same as");
}

function Lab() {
  const visit = useRef("");
  const [question, setQuestion] = useState(EXAMPLES[0].question);
  const [switches, setSwitches] = useState<Switches>({ exact: true, similar: true, search: true, prompt: true });
  const [runs, setRuns] = useState<(LabRun & { question: string; n: number })[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { visit.current = newVisit(); }, []);

  const go = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy || question.trim().length < 2) return;
    setBusy(true);
    try {
      const r = await cacheApi.ask(visit.current, question, switches);
      setRuns((all) => [{ ...r, question, n: (all[0]?.n ?? 0) + 1 }, ...all].slice(0, 12));
      setErr(null);
    } catch (x) { setErr(message(x)); }
    setBusy(false);
  };
  const restart = () => { cacheApi.forget(visit.current).catch(() => {}); visit.current = newVisit(); setRuns([]); setErr(null); };
  const last = runs[0], before = runs[1];
  const cell = "py-2 pr-4 align-top";
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {EXAMPLES.map((x) => (
          <button key={x.label} onClick={() => setQuestion(x.question)} aria-pressed={question === x.question}
            className={`rounded-lg px-3 py-2 text-sm font-medium ring-1 ${question === x.question ? "bg-info-soft text-info ring-info" : "bg-card text-foreground ring-border hover:bg-muted"}`}>{x.label}</button>))}
      </div>
      <form onSubmit={go} className="mt-3 flex flex-wrap gap-2">
        <input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={300} aria-label="Question" className="min-w-0 flex-1 basis-60 rounded-lg border border-border px-3 py-2 text-sm" />
        <Button type="submit" loading={busy} disabled={question.trim().length < 2}>Run</Button>
        {runs.length > 0 && <Button variant="secondary" onClick={restart} disabled={busy}>Empty my caches</Button>}
      </form>
      <ul className="mt-4 grid gap-x-8 gap-y-3 @mid:grid-cols-2">
        {SWITCHES.map((s) => (
          <li key={s.id} className="flex items-start justify-between gap-4">
            <span className="text-sm"><b className="text-foreground">{s.label}</b><span className="block text-foreground">{s.what}</span></span>
            <Switch on={switches[s.id]} onChange={(on) => setSwitches({ ...switches, [s.id]: on })} label={s.label} busy={busy} />
          </li>))}
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">A run that reaches Claude costs about one cent. Your runs use their own caches, kept for {VISIT_MINUTES} minutes, so they change nothing for other visitors.</p>
      {err && <div className="mt-4"><ErrorBox error={err} /></div>}
      {last && (
        <div className="mt-6 space-y-6" aria-live="polite">
          <div>
            <Sub>Run {last.n}: answered by {BY[last.answered_by]} in {fmtMs(last.ms)} on the server, {fmtUsd(last.usd)}</Sub>
            {before && <p className="mb-3 text-sm text-foreground">{versus(last, before)}</p>}
            <ol className="space-y-2">
              {last.steps.map((s) => (
                <li key={s.id} className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 text-sm">
                  <span><span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${STATE[s.state].tone}`}>{STATE[s.state].text}</span></span>
                  <span className="text-foreground"><b className="text-foreground">{STEP[s.id]}.</b> {s.note}{s.ms !== null && <span className="whitespace-nowrap text-muted-foreground"> ({fmtMs(s.ms)})</span>}</span>
                </li>))}
            </ol>
            {last.answer && <p className="mt-4 whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm text-foreground [overflow-wrap:anywhere]">{last.answer}</p>}
            {last.kept === false && <p className="mt-2 text-sm text-foreground">This answer was not kept, because it was cut short or a source in it could not be verified.</p>}
          </div>
          <div>
            <Sub>Your runs</Sub>
            <div className="scroll-x"><table className="w-full min-w-[52rem] text-left text-sm tabular-nums text-foreground">
              <thead className="text-xs text-muted-foreground"><tr>{["Run", "Question", "Switched on", "Answered by", "Time on the server", "First word", "Tokens read in full", "Tokens reused", "Cost"].map((h) => <th key={h} className="py-1 pr-4 align-bottom font-medium">{h}</th>)}</tr></thead>
              <tbody>{runs.map((r) => (
                <tr key={r.n} className="border-t border-border">
                  <td className={cell}>{r.n}</td><td className={`${cell} min-w-40`}>{r.question}</td>
                  <td className={cell}>{SWITCHES.filter((s) => r.switches[s.id]).map((s) => s.label).join(", ") || "None"}</td>
                  <td className={cell}>{BY[r.answered_by]}</td><td className={`${cell} whitespace-nowrap font-semibold text-foreground`}>{fmtMs(r.ms)}</td>
                  <td className={`${cell} whitespace-nowrap`}>{r.usage ? fmtMs(r.usage.first_word_ms) : ""}</td>
                  <td className={cell}>{r.usage ? fmtNum(r.usage.input_tokens + r.usage.cache_write_tokens) : 0}</td>
                  <td className={cell}>{r.usage ? fmtNum(r.usage.cache_read_tokens) : 0}</td><td className="whitespace-nowrap py-2 align-top">{fmtUsd(r.usd)}</td>
                </tr>))}</tbody>
            </table></div>
          </div>
        </div>
      )}
      <LearnNote title="Reading the prompt cache" className="mt-4">
        The first run stores the prompt at 1.25 times the input price. A repeat within 5 minutes reads it at one twentieth of the price on Sonnet 5.5. To see it, switch off the first two caches and run the same question twice.
        {last?.usage && last.usage.usd_uncached !== null && last.usage.usd !== null && ` The last run that reached Claude cost ${fmtUsd(last.usage.usd)}, and would have cost ${fmtUsd(last.usage.usd_uncached)} with no prompt cache.`}
        {" "}Ask does not use it: its passages change with every question, and its fixed opening is about 220 tokens, below Claude&apos;s minimum of 512. The Storm Planner does, because each of its turns repeats the whole conversation.
      </LearnNote>
      <LearnNote title="Why the order matters" className="mt-3">
        The cheapest check that saves the most goes first. A hit on the same question skips everything after it. The prompt cache comes last and saves only part of one Claude call: Claude still writes the whole answer.
      </LearnNote>
    </>
  );
}

// ------------------------------------------------------------------ KV cache

function Kv() {
  const [on, setOn] = useState(false);
  const [runs, setRuns] = useState<{ off?: KvRun; on?: KvRun }>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async (v: boolean) => {
    setOn(v); setBusy(true);
    try { const r = await cacheApi.kv(v); setRuns((x) => ({ ...x, [v ? "on" : "off"]: r })); setErr(null); } catch (e) { setErr(message(e)); }
    setBusy(false);
  };
  const { off, on: kept } = runs;
  const any = kept ?? off;
  const data = any?.steps.map((_, i) => ({ word: i + 1, off: off?.steps[i].ms, on: kept?.steps[i].ms }));
  const row = (r?: KvRun) => (r ? [fmtNum(r.tokens_read), fmtMs(r.ms), r.on ? fmtBytes(r.cache_bytes) : "None"] : ["", "", ""]);
  const [a, b] = [row(off), row(kept)];
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Switch on={on} onChange={go} label="KV cache" busy={busy} />
        <Button onClick={() => go(on)} loading={busy} variant="secondary">Write 48 words</Button>
        <span className="text-sm text-foreground">Turning the switch also runs it.</span>
      </div>
      {err && <div className="mt-4"><ErrorBox error={err} /></div>}
      {any && (
        <div className="mt-5 space-y-5">
          <div className="scroll-x"><table className="w-full min-w-[26rem] text-left text-sm tabular-nums text-foreground">
            <thead className="text-xs text-muted-foreground"><tr><th className="py-1 pr-4 font-medium" /><th className="py-1 pr-4 font-medium">Off</th><th className="py-1 pr-4 font-medium">On</th></tr></thead>
            <tbody>{["Words read to write 48", "Time", "Memory for the cache"].map((h, i) => <tr key={h} className="border-t border-border"><th className="py-2 pr-4 font-medium">{h}</th><td className="py-2 pr-4 text-foreground">{a[i]}</td><td className="py-2 pr-4 text-foreground">{b[i]}</td></tr>)}</tbody>
          </table></div>
          {off && kept && <p className="text-sm text-foreground"><b className="text-foreground"><Difference off={off.ms} on={kept.ms} /></b>. {off.written.join() === kept.written.join() ? "Both runs wrote exactly the same 48 words." : "The two runs wrote different words, which should not happen."}</p>}
          <div>
            <Sub>Milliseconds for each new word</Sub>
            <div className="h-64"><ResponsiveContainer width="100%" height="100%">
              <LineChart data={data} margin={{ top: 8, right: 12, bottom: 16, left: 0 }}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="word" tick={{ fontSize: 12, fill: "var(--foreground)" }} interval={7} label={{ value: "New word", position: "insideBottom", offset: -8, fontSize: 12, fill: "var(--foreground)" }} />
                <YAxis tick={{ fontSize: 12, fill: "var(--foreground)" }} width={40} />
                <Tooltip formatter={(v) => `${Number(v).toFixed(2)} ms`} labelFormatter={(n) => `New word ${n}`} />
                <Legend verticalAlign="top" height={28} formatter={(t) => <span className="text-sm text-foreground">{t}</span>} />
                {off && <Line dataKey="off" name="Cache off" stroke="var(--orange)" strokeWidth={2} dot={false} isAnimationActive={false} />}
                {kept && <Line dataKey="on" name="Cache on" stroke="var(--primary)" strokeWidth={2} dot={false} isAnimationActive={false} />}
              </LineChart>
            </ResponsiveContainer></div>
          </div>
        </div>
      )}
      <p className="mt-4 max-w-3xl text-sm text-foreground">To write each new word, a model looks back at every earlier one. The KV cache keeps two rows of numbers for each earlier word, its key and its value, so they are not worked out again. Claude&apos;s own KV cache runs inside Anthropic&apos;s servers and can&apos;t be switched off, so this is a tiny model of our own. Its weights are random and its words mean nothing, but the work, times and memory are real.</p>
      <LearnNote title="The arithmetic" className="mt-4">
        Without the cache, word 1 reads the 96-word prompt, word 2 reads 97, up to word 48 reading 143. Together that is (96 + 143) × 48 ÷ 2 = 5,736 words. With it, the prompt is read once and then one word at a time: 96 + 47 = 143.
        The cache holds 143 words × 2 layers × 2 rows (key and value) × 128 numbers × 8 bytes = 585,728 bytes.
      </LearnNote>
    </>
  );
}

// ------------------------------------------------------------------ the small caches

type Both = { off?: number; on?: number; did?: string; err?: string; note?: string };

/** Downloads one of this page's own files twice over: from the network, or from the browser's store. */
async function browserFile(on: boolean): Promise<Both> {
  const files = performance.getEntriesByType("resource").map((e) => e as PerformanceResourceTiming).filter((e) => e.name.includes("/_next/static/") && e.name.startsWith(location.origin));
  const file = files.sort((x, y) => y.decodedBodySize - x.decodedBodySize)[0];
  if (!file) return { err: "This browser does not say which files the page loaded." };
  if (on) await (await fetch(file.name, { cache: "force-cache" })).arrayBuffer(); // so that it is stored before the timing starts
  const started = performance.now();
  const size = (await (await fetch(file.name, { cache: on ? "force-cache" : "no-store" })).arrayBuffer()).byteLength;
  return { [on ? "on" : "off"]: performance.now() - started, did: on ? `Read a ${fmtBytes(size)} file of this page from the browser's store.` : `Downloaded a ${fmtBytes(size)} file of this page again.` };
}

async function serverTry(id: TryId, on: boolean): Promise<Both> {
  const r: Tried = await cacheApi.tryOne(id, on);
  const built = r.recorded ? ` Building it from the text took ${r.recorded.seconds} s in a run recorded on ${r.recorded.date} on a faster machine.` : "";
  return { ...(r.available === false ? {} : { [on ? "on" : "off"]: r.ms }), did: r.did, note: built };
}

function TryRow({ label, use, run }: { label: string; use: string; run: (on: boolean) => Promise<Both> }) {
  const [on, setOn] = useState(false);
  const [d, setD] = useState<Both>({});
  const [busy, setBusy] = useState(false);
  const go = async (v: boolean) => {
    setOn(v); setBusy(true);
    const r = await run(v).catch((e): Both => ({ err: message(e) }));
    setD((x) => ({ ...x, err: undefined, ...r }));
    setBusy(false);
  };
  return (
    <li className="border-t border-border py-4 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h3 className="text-sm font-semibold text-foreground">{label}</h3>
        <span className="flex items-center gap-3"><Button variant="secondary" loading={busy} onClick={() => go(on)}>Run</Button><Switch on={on} onChange={go} label={`${label} cache`} busy={busy} /></span>
      </div>
      <p className="max-w-3xl text-sm text-foreground">{use}</p>
      {d.err && <div className="mt-2"><ErrorBox error={d.err} /></div>}
      {(d.off !== undefined || d.on !== undefined || d.did) && (
        <div className="mt-3" aria-live="polite">
          <Facts items={[["Off", d.off === undefined ? "Not run yet" : fmtMs(d.off)], ["On", d.on === undefined ? "Not run yet" : fmtMs(d.on)], ["Difference", <Difference key="d" off={d.off} on={d.on} />]]} />
          <p className="mt-2 text-sm text-foreground">{d.did}{d.note}</p>
        </div>
      )}
    </li>
  );
}

// ------------------------------------------------------------------ when a cache is wrong

function LookAlikes() {
  const { data: d, err, retry } = useLoad(cacheApi.pairs, "pairs");
  const [limit, setLimit] = useState(80);
  const [check, setCheck] = useState(false);
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!d) return <Skeleton className="h-48" label="Comparing 60 pairs of questions…" />;
  const served = d.pairs.filter((p) => p.similarity >= limit / 100 && (!check || p.details_agree));
  const wrong = served.filter((p) => !p.same).sort((a, b) => b.similarity - a.similarity);
  const same = d.pairs.filter((p) => p.same).length;
  return (
    <>
      <div className="space-y-4">
        <label className="block text-sm text-foreground">Reuse the answer when questions are at least <b className="tabular-nums">{limit}%</b> similar
          <input type="range" min={50} max={100} step={1} value={limit} onChange={(e) => setLimit(Number(e.target.value))} className="mt-2 block w-full" />
        </label>
        <div className="flex items-start justify-between gap-4 text-sm"><span><b className="text-foreground">Compare the details too</b><span className="block text-foreground">Every number, name and “not” must match.</span></span><Switch on={check} onChange={setCheck} label="Compare the details too" /></div>
      </div>
      <div className="mt-4" aria-live="polite"><Facts items={[
        ["Wrong answers served", `${wrong.length} of ${d.pairs.length - same} look-alikes`], ["Answers rightly reused", `${served.length - wrong.length} of ${same} rewordings`]]} /></div>
      {wrong.length > 0 ? (
        <ul className="mt-4 space-y-2">{wrong.slice(0, 4).map((p) => (
          <li key={p.stored + p.asked} className="rounded-lg bg-destructive-soft p-3 text-sm text-foreground ring-1 ring-destructive/30">
            <b>{p.asked}</b><span className="block">would get the answer to “{p.stored}” ({Math.round(p.similarity * 100)}% similar)</span>
          </li>))}</ul>
      ) : <p className="mt-4 text-sm text-foreground">No look-alike gets a wrong answer with these settings.</p>}
      <p className="mt-3 text-sm text-foreground">Ask uses {Math.round(d.used_similarity * 100)}% with the detail check on. The 60 test pairs were written and labelled by Claude, not by a person.</p>
    </>
  );
}

function StaleTry() {
  const [check, setCheck] = useState(false);
  const { data: d, loading, err, retry } = useLoad(() => cacheApi.stale(check), String(check));
  return (
    <>
      <div className="flex items-start justify-between gap-4 text-sm"><span><b className="text-foreground">Check the table before reusing</b><span className="block text-foreground">Compare its row count and content with the time the answer was stored.</span></span><Switch on={check} onChange={setCheck} label="Check the table before reusing" busy={loading && !err} /></div>
      {err ? <div className="mt-4"><ErrorBox error={err} onRetry={retry} /></div> : !d ? <Skeleton className="mt-4 h-24" label="Adding an outage to a private copy…" /> : (
        <div className={loading ? "opacity-60" : ""} aria-live="polite">
          <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm text-foreground">
            <li>“How many outages are recorded?” is answered and stored: <b className="text-foreground">{fmtNum(d.stored)}</b>.</li>
            <li>One more outage arrives, so the right answer is now <b className="text-foreground">{fmtNum(d.truth)}</b>.</li>
            <li>The question is asked again and gets <b className="text-foreground">{fmtNum(d.served)}</b>. {d.wrong ? "The stored answer is out of date." : "The change was noticed and the query ran again."}</li>
          </ol>
          <p className={`mt-3 rounded-lg p-3 text-sm font-semibold ring-1 ${d.wrong ? "bg-destructive-soft text-destructive ring-destructive/30" : "bg-success-soft text-success ring-success/30"}`}>{d.wrong ? "Wrong answer served" : "Right answer served"}</p>
          <LearnNote title="The two fingerprints" className="mt-3"><span className="[overflow-wrap:anywhere]">Before: {d.fingerprint_before}. After: {d.fingerprint_after}. The first part is the row count, the second a hash of every row.</span></LearnNote>
        </div>
      )}
      <p className="mt-3 text-sm text-foreground">This runs on a private copy of the data that is thrown away.</p>
    </>
  );
}

function Rules() {
  const { data: d } = useLoad(cacheApi.status, "status");
  const now: Record<string, string> = d ? {
    "Same question": `${fmtNum(d.answers.entries)} of ${fmtNum(d.answers.max)} answers, ${fmtNum(d.answers.hits - d.answers.similar_hits)} hits`,
    "Same meaning": `${fmtNum(d.answers.similar_hits)} hits`, "Search index": d.index_in_memory ? "In memory" : "Not loaded yet",
    "Word lists for ranking": `${fmtNum(d.word_lists.entries)} lists, ${fmtNum(d.word_lists.hits)} hits`, "Storm briefing": `${fmtNum(d.briefings)} stored`,
  } : {};
  const cell = "py-2 pr-4 align-top";
  return (
    <>
      <div className="scroll-x"><table className="w-full min-w-[60rem] text-left text-sm text-foreground">
        <thead className="text-xs text-muted-foreground"><tr>{["Cache", "Used", "Right now", "Where it lives", "What ends it", "What can go wrong"].map((h) => <th key={h} className="py-1 pr-4 font-medium">{h}</th>)}</tr></thead>
        <tbody>{CACHES.map((c) => <tr key={c.name} className="border-t border-border"><th className={`${cell} font-semibold text-foreground`}>{c.name}</th><td className={cell}>{c.use}</td><td className={`${cell} tabular-nums`}>{now[c.name] ?? "Not counted"}</td><td className={cell}>{c.lives}</td><td className={cell}>{c.ends}</td><td className="py-2 align-top">{c.risk}</td></tr>)}</tbody>
      </table></div>
      <p className="mt-3 text-sm text-foreground">Everything in the server&apos;s memory is also lost when the server restarts or sleeps. The storm briefing has its own switch on <Link href="/agents" className="text-info underline">LangGraph Agents</Link>, and the stored answers are listed on <Link href="/ask" className="text-info underline">Ask Lone Star Grid</Link>.</p>
    </>
  );
}

function KeyMaker() {
  const [text, setText] = useState(EXAMPLES[0].question);
  const [made, setMade] = useState<CacheKey[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const make = async (question: string) => {
    setBusy(true);
    try { const k = await cacheApi.key(question); setMade((m) => [k, ...m].slice(0, 5)); setErr(null); } catch (e) { setErr(message(e)); }
    setBusy(false);
  };
  const [now, before] = made;
  return (
    <>
      <AskForm value={text} onChange={setText} onAsk={make} busy={busy} action="Make the key" examples={[
        EXAMPLES[0], { label: "Other capitals and spaces", question: "  how does STORM MODE avoid   data leakage" }, { label: "One word changed", question: EXAMPLES[2].question }]} />
      {err && <div className="mt-4"><ErrorBox error={err} /></div>}
      {now && (
        <div className="mt-4 space-y-4" aria-live="polite">
          <ol className="list-decimal space-y-2 pl-5 text-sm text-foreground">
            <li>Capitals, extra spaces and the last question mark are removed: <Mono>{now.normalised}</Mono></li>
            <li>A version number is added. It stands for {now.version_covers.slice(0, -1).join(", ")} and {now.version_covers.at(-1)}. When one of them changes, no old key matches.</li>
            <li>The three parts are joined: <Mono>{now.input}</Mono></li>
            <li>SHA-256 turns them into a short, fixed-length key: <b><Mono>{now.key}</Mono></b></li>
          </ol>
          {before && <p className="text-sm font-semibold text-foreground">{now.key === before.key ? "Same key as your last question, so its answer would be reused." : "A different key from your last question. The same-meaning check would look next."}</p>}
          {now.own_only && <p className="text-sm text-foreground">This wording may lean on earlier messages, so Ask skips the same-meaning check for it.</p>}
          {made.length > 1 && <ul className="space-y-1 text-sm text-foreground">{made.map((k, i) => <li key={made.length - i}><Mono>{k.key}</Mono> <span className="whitespace-pre-wrap">{k.question}</span></li>)}</ul>}
        </div>
      )}
      <p className="mt-3 text-sm text-foreground">This page does not say whether an answer is stored under a key, because visitors share that cache.</p>
    </>
  );
}

export function Caches() {
  return (
    <div className="space-y-4">
      <Card title="1. One question through every cache" subtitle="Run it once, change a switch, and run it again. The first cache that has the answer ends the run." right={LIVE}><Lab /></Card>
      <Card title="2. The KV cache inside a language model" right={<Origin>Live, on a tiny model of our own</Origin>}><Kv /></Card>
      <Card title="3. The smaller caches" subtitle="Times are the middle of five runs. The index and browser file are timed once." right={LIVE}>
        <ul>{TRIES.map((t) => <TryRow key={t.id} label={t.label} use={t.use} run={(on) => serverTry(t.id, on)} />)}
          <TryRow label="Browser files" use="In use. Your browser keeps this page's files, so the next visit does not download them again." run={browserFile} /></ul>
      </Card>
      <div className="grid items-start gap-4 @wide:grid-cols-2">
        <Card title="4. When a cache answers the wrong question" right={LIVE}><LookAlikes /></Card>
        <Card title="5. When a cache is out of date" right={LIVE}><StaleTry /></Card>
      </div>
      <Card title="6. How a stored answer gets its name" subtitle="The key decides whether two questions count as the same." right={LIVE}><KeyMaker /></Card>
      <Card title="7. Where each cache lives and what ends it"><Rules /></Card>
    </div>
  );
}
