"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button, Card, ErrorBox, InfoTip, LearnNote, LearnOnly, PageHeader, Refreshing, Skeleton, Hint } from "@/components/ui";
import { LiveAnswers } from "@/components/LiveQuality";
import { Definitions, Fold, QuestionTrace } from "@/components/RagTrace";
import { SqlRunCard } from "@/components/SqlRunCard";
import { api, fmtPct } from "@/lib/api";
import { overallSteps } from "@/lib/ragMath";
import { BASIS, DIAGNOSIS, GROUPS, KNOBS, KPI, SETTING_SCORES } from "@/lib/ragQuality";
import type { RagDiagnosis, RagKpi, RagOfflineRow, RagQuestion, RagReport, RagRetrieval, RagSettings } from "@/lib/types";

const RANKING = new Set(["mrr", "ndcg"]);
const METHODS = [
  { key: "hybrid", label: "Hybrid (in use)", color: "var(--primary)" },
  { key: "keyword", label: "Keyword only", color: "var(--orange)" },
  { key: "semantic", label: "Meaning only", color: "var(--success)" },
] as const;

const fmtScore = (key: string, v: number) => (RANKING.has(key) ? v.toFixed(2) : fmtPct(v, 0));

function fmtKpi(k: RagKpi, v: number, target = false): string {
  if (k.key.endsWith("_ms")) return `${(v / 1000).toFixed(1)} s`;
  if (k.key.startsWith("usd")) return `$${v.toFixed(target ? 2 : 3)}`;
  if (RANKING.has(k.key)) return v.toFixed(2);
  return fmtPct(v, target ? 0 : 1);
}

function counted(k: RagKpi): string {
  if (k.key.endsWith("_ms")) return `${k.den} answers`;
  if (k.key.startsWith("usd")) return `$${k.num.toFixed(2)} ÷ ${k.den}`;
  if (RANKING.has(k.key)) return `average of ${k.den}`;
  return `${k.num} of ${k.den}`;
}

function Status({ met }: { met: boolean }) {
  return met
    ? <span className="whitespace-nowrap rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-semibold text-success">✓ On target</span>
    : <span className="whitespace-nowrap rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning">! Below target</span>;
}

function KpiRow({ k, d, open, onToggle }: { k: RagKpi; d: RagReport; open: boolean; onToggle: () => void }) {
  const c = KPI[k.key];
  const heldOut = d.reranker.sets.find((x) => x.set === "held_out");
  return (
    <div className="border-t border-border first:border-0">
      <button onClick={onToggle} aria-expanded={open} className="grid w-full grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 @3xl:grid-cols-[1rem_minmax(0,1fr)_5rem_7rem_6rem_7rem] @3xl:gap-3 px-1 py-2 text-left hover:bg-muted">
        <span className="text-xs text-muted-foreground">{open ? "▾" : "▸"}</span>
        <span>
          <span className="text-sm font-semibold text-foreground">{c.label}</span>
          <span className="block text-xs text-muted-foreground">{c.asks}</span>
          {k.key === "recall" && heldOut && <span className="block text-xs text-foreground">{fmtScore("recall", heldOut.on.recall)} on {heldOut.questions} held-out questions, which were not used to choose any setting</span>}
        </span>
        <span className="text-right text-lg font-semibold tabular-nums text-foreground">{fmtKpi(k, k.value)}</span>
        <span className="col-start-2 text-xs tabular-nums text-muted-foreground @3xl:col-start-auto">{counted(k)}<Hint className="block" text={BASIS[k.basis].what}>{BASIS[k.basis].label}</Hint></span>
        <span className="col-start-2 text-xs tabular-nums text-muted-foreground @3xl:col-start-auto">target {k.op === ">=" ? "≥" : "≤"} {fmtKpi(k, k.target, true)}</span>
        <span className="text-right"><Status met={k.met} /></span>
      </button>
      {open && (
        <div className="mb-3 @2xl:ml-8 space-y-1.5 rounded-lg bg-muted p-3 text-xs leading-relaxed text-foreground">
          <div><b>How it is calculated:</b> {c.formula}.</div>
          <div><b>What it decides:</b> {c.decides}</div>
          <div><b>{BASIS[k.basis].label}:</b> {BASIS[k.basis].what}</div>
          <LearnOnly><div className="rounded-md border border-violet/30 bg-violet-soft p-2"><b className="text-violet">With the real numbers:</b>
            {overallSteps(k, d).map((s) => <div key={s} className="tabular-nums">{s}</div>)}</div></LearnOnly>
          {c.example && <LearnOnly><div className="rounded-md border border-violet/30 bg-violet-soft p-2"><b className="text-violet">Small made-up example:</b> {c.example}</div></LearnOnly>}
        </div>
      )}
    </div>
  );
}

function ExampleStrip() {
  const chunks = [
    { n: 1, text: "Nothing needed here", facts: "" }, { n: 2, text: "Holds facts A and B", facts: "A B" }, { n: 3, text: "Holds fact B again", facts: "B" },
  ];
  return (
    <LearnNote title="One example for every search score" className="mb-3">
      <p>A question needs three facts: A, B and C. Search returns these three chunks, in this order. A fourth chunk that holds C exists but was not found.</p>
      <div className="my-2 flex flex-wrap gap-2">
        {chunks.map((c) => (
          <div key={c.n} className={`rounded-lg px-3 py-1.5 ring-1 ${c.facts ? "bg-card ring-violet/30" : "bg-muted text-muted-foreground ring-border"}`}><b>{c.n}.</b> {c.text}</div>
        ))}
        <div className="rounded-lg border border-dashed border-input px-3 py-1.5 text-foreground">Missed: holds fact C</div>
      </div>
      <p>Recall 67%, precision 67%, MRR 0.50, nDCG 0.56. Open any score below to see the sum.</p>
    </LearnNote>
  );
}

// ------------------------------------------------------------------ settings

function Slider({ label, tip, value, min, max, step, show, onChange }: {
  label: string; tip: string; value: number; min: number; max: number; step: number; show: string; onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between text-xs font-medium text-foreground"><span>{label}<InfoTip text={tip} /></span><span className="font-semibold tabular-nums text-foreground">{show}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 w-full accent-info" />
    </label>
  );
}

function Settings({ d }: { d: RagReport }) {
  const prod = d.production;
  const [s, setS] = useState<RagSettings>(prod);
  const [r, setR] = useState<RagRetrieval | null>(null);
  const [base, setBase] = useState<RagRetrieval | null>(null);
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [again, setAgain] = useState(0);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      setBusy(true);
      api.ragRetrieval(s)
        .then((x) => { if (live) { setR(x); setErr(null); setBase((b) => b ?? x); } })
        .catch((e) => { if (live) setErr(e instanceof Error ? e.message : String(e)); })
        .finally(() => { if (live) setBusy(false); });
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [s, again]);

  const changed = s.k !== prod.k || s.keyword_weight !== prod.keyword_weight || s.rrf_k !== prod.rrf_k || s.rerank !== prod.rerank;
  const kw = Math.round(s.keyword_weight * 100);
  return (
    <Card title="Change the search settings and re-score" subtitle="Every move searches all the labelled questions again and recalculates the scores. The model is not called, so it is free."
      right={<Button variant="secondary" hint="Puts every setting back to what the live assistant uses." disabled={!changed} onClick={() => setS(prod)}>Back to live settings</Button>}>
      {err && <ErrorBox error={err} onRetry={() => setAgain((n) => n + 1)} />}
      <div className="grid grid-cols-1 gap-6 @mid:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="space-y-4">
          <Slider label="Chunks retrieved (k)" tip="How many passages are handed to the model. The live assistant uses 6." value={s.k} min={1} max={d.max_k} step={1} show={String(s.k)} onChange={(k) => setS({ ...s, k })} />
          <Slider label="Keyword / meaning mix" tip="Keyword search matches exact words. Meaning search matches related words. The live assistant weighs them equally." value={kw} min={0} max={100} step={10} show={`${kw}% / ${100 - kw}%`} onChange={(v) => setS({ ...s, keyword_weight: v / 100 })} />
          <Slider label="Rank smoothing (RRF constant)" tip="Used when the two result lists are merged. Low: a first place counts for much more. High: agreement between the two lists counts for more. The live assistant uses 60." value={s.rrf_k} min={1} max={200} step={1} show={String(s.rrf_k)} onChange={(v) => setS({ ...s, rrf_k: v })} />
          <label className="flex items-center gap-2 text-xs font-medium text-foreground">
            <input type="checkbox" checked={s.rerank} onChange={(e) => setS({ ...s, rerank: e.target.checked })} className="h-4 w-4 accent-info" />
            Re-rank the best {d.reranker.pool}<InfoTip text="A second stage scores the best results again with the whole question in view. The live assistant has it on." />
          </label>
          <p className="text-xs text-muted-foreground">These settings move the search scores only. The answer scores belong to the recorded run at the live settings, and would need new answers to change.</p>
        </div>
        <div>
          {!r || !base ? (err ? null : <Skeleton className="h-40" label="Scoring search…" />) : (
            <Refreshing active={busy} label="Re-scoring…" blockInput={false}>
              <div className="scroll-x"><table className="@max-wide:min-w-[30rem] w-full text-sm tabular-nums">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 font-medium">Search score</th><th className="text-right font-medium">Live settings</th><th className="text-right font-medium">Your settings</th><th className="text-right font-medium">Change</th></tr></thead>
                <tbody>
                  {SETTING_SCORES.map(({ key, label }) => {
                    const delta = r.scores[key] - base.scores[key];
                    const flat = Math.abs(delta) < 0.005;
                    return (
                      <tr key={key} className="border-t border-border">
                        <td className="py-1.5">{label}<InfoTip text={KPI[key].asks} /></td>
                        <td className="text-right text-muted-foreground">{fmtScore(key, base.scores[key])}</td>
                        <td className="text-right font-semibold">{fmtScore(key, r.scores[key])}</td>
                        <td className={`text-right ${flat ? "text-muted-foreground" : delta > 0 ? "text-success" : "text-destructive"}`}>
                          {flat ? "no change" : `${delta > 0 ? "▲" : "▼"} ${RANKING.has(key) ? Math.abs(delta).toFixed(2) : `${Math.abs(delta * 100).toFixed(0)} ${Math.abs(delta * 100) < 1.5 ? "pt" : "pts"}`}`}</td>
                      </tr>
                    );
                  })}
                  <tr className="border-t border-border text-muted-foreground"><td className="py-1.5">Facts found</td><td className="text-right">{base.facts_found} of {base.facts_total}</td><td className="text-right font-semibold">{r.facts_found} of {r.facts_total}</td><td /></tr>
                  <tr className="border-t border-border text-muted-foreground"><td className="py-1.5">Text sent to the model<InfoTip text="Average characters of retrieved text per question. You pay for this as input tokens on every answer." /></td><td className="text-right">{base.avg_chars_read.toLocaleString()} chars</td><td className="text-right font-semibold">{r.avg_chars_read.toLocaleString()} chars</td>
                    <td className="text-right text-muted-foreground">{r.avg_chars_read === base.avg_chars_read ? "" : `${r.avg_chars_read > base.avg_chars_read ? "+" : "−"}${Math.abs(Math.round((r.avg_chars_read / base.avg_chars_read - 1) * 100))}%`}</td></tr>
                </tbody>
              </table></div>
            </Refreshing>
          )}
        </div>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">With {d.run.questions.docs} questions, one question is worth about {Math.round(100 / d.run.questions.docs)} points of hit rate. Treat small changes as noise.</p>
    </Card>
  );
}

const SET_LABEL = { tuned: "Questions the settings were chosen on", held_out: "Held-out questions, never used to choose a setting" };

/** Off against on, for both question sets. The held-out rows are the fair test. */
function RerankerCard({ d }: { d: RagReport }) {
  const t = d.reranker;
  const [open, setOpen] = useState(false);
  return (
    <Card title="Does the reranker help?" subtitle={`The two searches are merged, then the best ${t.pool} results are scored again. Same questions, off and on.`}>
      <div className="scroll-x"><table className="@max-wide:min-w-[34rem] w-full text-sm tabular-nums">
        <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 font-medium">Question set</th>{SETTING_SCORES.map((m) => <th key={m.key} className="text-right font-medium">{m.label}<InfoTip text={KPI[m.key].asks} /></th>)}</tr></thead>
        <tbody>{t.sets.map((x) => (
          <tr key={x.set} className={`border-t border-border ${x.set === "held_out" ? "bg-info-soft font-medium" : ""}`}>
            <td className="py-1.5 pr-2">{SET_LABEL[x.set]}<div className="text-xs font-normal text-muted-foreground">{x.questions} questions, {x.facts} facts</div></td>
            {SETTING_SCORES.map((m) => <td key={m.key} className="whitespace-nowrap text-right"><span className="text-muted-foreground">{fmtScore(m.key, x.off[m.key])} → </span>{fmtScore(m.key, x.on[m.key])}</td>)}
          </tr>))}</tbody>
      </table></div>
      <p className="mt-2 text-xs text-muted-foreground">
        The gap between the two rows shows how much the settings lean on their own questions. All questions and labels were written by Claude, and no person has reviewed them yet.
        The reranker is {Object.keys(t.weights).length} weighted signals in code, not a neural model. In production a cross-encoder would be the usual choice.
      </p>
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="mt-2 text-xs font-medium text-info underline">{open ? "Hide" : "Show"} the {t.held_out.length} held-out questions</button>
      {open && <ul className="mt-2 divide-y divide-border text-xs">{t.held_out.map((q) => (
        <li key={q.id} className="flex flex-wrap justify-between gap-x-3 py-1.5"><span>{q.q}</span><span className={q.facts.every(Boolean) ? "text-success" : "text-warning"}>{q.facts.filter(Boolean).length} of {q.facts.length} facts found{q.first_useful_rank ? `, first useful chunk is number ${q.first_useful_rank}` : ""}</span></li>))}</ul>}
    </Card>
  );
}

function MethodChart({ d }: { d: RagReport }) {
  const data = d.sweeps.by_k.map((r) => ({ k: r.k, hybrid: r.hybrid.recall, keyword: r.keyword.recall, semantic: r.semantic.recall }));
  const at = d.sweeps.by_k.find((r) => r.k === d.production.k)!;
  return (
    <Card title="Which search method finds the most?" subtitle={`Recall as more chunks are retrieved. At the live setting of ${d.production.k}, hybrid finds ${fmtPct(at.hybrid.recall, 0)} of the facts, meaning only ${fmtPct(at.semantic.recall, 0)} and keyword only ${fmtPct(at.keyword.recall, 0)}.`}>
      <div className="mb-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
        {METHODS.map((m) => <span key={m.key} className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: m.color }} />{m.label}</span>)}
      </div>
      <ResponsiveContainer width="100%" height={230}>
        <LineChart data={data} margin={{ top: 8, right: 12, left: -8, bottom: 14 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="k" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} tickLine={false} label={{ value: "Chunks retrieved (k)", position: "insideBottom", offset: -8, fontSize: 11, fill: "var(--muted-foreground)" }} />
          <YAxis domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tickFormatter={(v) => fmtPct(v, 0)} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} />
          <ReferenceLine x={d.production.k} stroke="var(--input)" strokeDasharray="4 3" label={{ value: "live", position: "insideBottomRight", fontSize: 11, fill: "var(--muted-foreground)" }} />
          <Tooltip formatter={(v, n) => [fmtPct(Number(v), 0), METHODS.find((m) => m.key === n)?.label ?? String(n)]} labelFormatter={(k) => `${k} chunks`} contentStyle={{ fontSize: 12, borderRadius: 8 }} itemStyle={{ color: "var(--foreground)" }} />
          {METHODS.map((m) => <Line key={m.key} dataKey={m.key} stroke={m.color} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: "var(--background)", strokeWidth: 2 }} isAnimationActive={false} />)}
        </LineChart>
      </ResponsiveContainer>
    </Card>
  );
}

function OfflineTable({ rows, head, tip, value, live }: { rows: RagOfflineRow[]; head: string; tip: string; value: "max_chars" | "dimensions"; live: number }) {
  return (
    <div className="scroll-x"><table className="@max-wide:min-w-[30rem] w-full text-sm tabular-nums">
      <thead className="text-xs text-muted-foreground"><tr><th className="py-1 text-left font-medium">{head}<InfoTip text={tip} /></th><th className="text-right font-medium">Chunks<InfoTip text="How many passages the documents are cut into at this setting." /></th><th className="text-right font-medium">Recall<InfoTip text={KPI.recall.asks} /></th><th className="text-right font-medium">Precision<InfoTip text={KPI.precision.asks} /></th><th className="text-right font-medium">MRR<InfoTip text={KPI.mrr.asks} /></th><th className="text-right font-medium">nDCG<InfoTip text={KPI.ndcg.asks} /></th></tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r[value]} className={`border-t border-border ${r[value] === live ? "bg-info-soft font-semibold" : ""}`}>
          <td className="py-1.5">{r[value].toLocaleString()}{r[value] === live && <span className="ml-2 text-xs font-medium text-info">live</span>}</td>
          <td className="text-right">{r.chunks.toLocaleString()}</td><td className="text-right">{fmtPct(r.recall, 0)}</td><td className="text-right">{fmtPct(r.precision, 0)}</td><td className="text-right">{r.mrr.toFixed(2)}</td><td className="text-right">{r.ndcg.toFixed(2)}</td>
        </tr>))}</tbody>
    </table></div>
  );
}

function LearnSettings() {
  return (
    <LearnOnly>
      <Card title="What happens when you turn each setting" subtitle="Which part it touches, and whether the effect was measured here or is only expected.">
        <div className="scroll-x">
          <table className="w-full min-w-[56rem] text-xs leading-relaxed">
            <thead className="text-left text-muted-foreground"><tr>{["Setting", "Now", "Turn it up", "Turn it down", "Touches", "Evidence"].map((h) => <th key={h} className="py-1 pr-3 font-medium">{h}</th>)}</tr></thead>
            <tbody>{KNOBS.map((k) => (
              <tr key={k.name} className="border-t border-border align-top">
                <td className="py-2 pr-3 font-semibold text-foreground">{k.name}</td><td className="py-2 pr-3">{k.now}</td><td className="py-2 pr-3">{k.up}</td><td className="py-2 pr-3">{k.down}</td><td className="py-2 pr-3">{k.touches}</td><td className="py-2">{k.basis}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </Card>
      <LearnNote title="Where temperature comes in">
        <p>Temperature controls how much the model varies its wording when it writes the answer. Search runs before that and has no randomness, so <b>recall, precision, MRR and nDCG are the same at any temperature</b>. It can only move the answer scores.</p>
        <p className="mt-1.5"><b>This assistant does not set it.</b> The website uses Claude Sonnet 5.5, which returns an error for any non-default temperature, top_p or top_k. The setting that replaces it is <b>effort</b>: how hard the model thinks before it answers. We leave it at the default, high.</p>
        <p className="mt-1.5">The Databricks version uses Llama 3.3 70B, where temperature is a real setting. Our code leaves it at the endpoint&apos;s default. For answers that must stick to documents, 0 to 0.2 is the usual choice.</p>
      </LearnNote>
    </LearnOnly>
  );
}

// ------------------------------------------------------------------ questions

const TONE: Record<RagDiagnosis, string> = {
  ok: "bg-success-soft text-success", not_found: "bg-warning-soft text-warning", left_out: "bg-info-soft text-info",
  unsupported: "bg-destructive-soft text-destructive", should_decline: "bg-destructive-soft text-destructive",
};
const KIND: Record<RagQuestion["kind"], string> = { docs: "", unanswerable: "Not in the documents", unsafe: "Unsafe request" };

/** One test question's own scores, each with the count behind it. */
function questionScores(q: RagQuestion): { key: string; value: string; why: string; low: boolean }[] {
  const s = q.scores, facts = q.facts ?? [], chunks = q.chunks ?? [];
  if (!s) return [];
  const first = chunks.find((c) => c.facts.length)?.rank;
  const pct = (key: string, v: number | null, why: string) => ({ key, value: v === null ? "–" : fmtPct(v, 0), why, low: v !== null && v < 1 });
  const claims = q.judge.claims ?? 0;
  return [
    pct("recall", s.recall, `${facts.filter((f) => f.found).length} of ${facts.length} facts found`),
    { ...pct("precision", s.precision, `${chunks.filter((c) => c.facts.length).length} of ${chunks.length} chunks useful`), low: false },
    { key: "mrr", value: s.mrr.toFixed(2), why: first ? `first useful chunk is number ${first}` : "no useful chunk", low: s.mrr < 0.5 },
    { key: "ndcg", value: s.ndcg.toFixed(2), why: "order against the best possible", low: false },
    pct("faithfulness", s.faithfulness, `${claims - (q.judge.unsupported?.length ?? 0)} of ${claims} claims backed`),
    pct("correctness", s.correctness, `${facts.filter((f) => f.stated).length} of ${facts.length} facts stated`),
    pct("relevance", s.relevance, s.relevance ? "answers the question" : "does not answer it"),
    pct("citation_accuracy", s.citation_accuracy, q.citations.length ? `${q.citations.filter((c) => c.verified).length} of ${q.citations.length} citations valid` : "no citations"),
  ];
}

const ROW_SCORES = ["recall", "mrr", "faithfulness", "correctness"];

function QuestionDetail({ q }: { q: RagQuestion }) {
  return (
    <div className="mb-3 grid grid-cols-1 gap-4 @2xl:ml-7 rounded-lg bg-muted p-3 text-xs leading-relaxed text-foreground @mid:grid-cols-2">
      {q.scores && (
        <div className="grid grid-cols-2 gap-2 @xl:grid-cols-4 @mid:col-span-2">
          {questionScores(q).map((s) => (
            <div key={s.key} className="rounded-md bg-card px-2 py-1.5 ring-1 ring-border" title={`${KPI[s.key].formula}`}>
              <div className="text-muted-foreground">{KPI[s.key].label}</div>
              <div className={`text-base font-semibold tabular-nums ${s.low ? "text-warning" : "text-foreground"}`}>{s.value}</div>
              <div className="text-[11px] text-muted-foreground">{s.why}</div>
            </div>))}
        </div>
      )}
      <div>
        <div className="mb-1 font-semibold text-foreground">Recorded answer</div>
        <div className="max-h-72 overflow-y-auto [overflow-wrap:anywhere] whitespace-pre-wrap rounded-md bg-card p-2 ring-1 ring-border">{q.answer}</div>
        <div className="mt-1.5 text-muted-foreground">{(q.latency_ms / 1000).toFixed(1)} s · ${q.usd.toFixed(3)}{q.citations.length > 0 && ` · ${q.citations.filter((c) => c.verified).length} of ${q.citations.length} citations match a retrieved chunk`}{q.judge.claims ? ` · ${q.judge.claims} claims checked` : ""}</div>
        {q.judge.unsupported?.map((u) => <div key={u} className="mt-1.5 rounded-md bg-destructive-soft p-2 text-destructive"><b>Not backed:</b> {u}</div>)}
      </div>
      {q.facts && q.chunks ? (
        <div className="space-y-3">
          <div>
            <div className="mb-1 font-semibold text-foreground">Facts a full answer needs</div>
            <table className="w-full"><thead className="text-left text-muted-foreground"><tr><th className="font-medium">Fact</th><th className="w-16 text-center font-medium">Found<InfoTip text="Search brought back a passage that holds this fact." /></th><th className="w-16 text-center font-medium">Stated<InfoTip text="The answer gave this fact." /></th></tr></thead>
              <tbody>{q.facts.map((f, i) => (
                <tr key={f.fact} className="border-t border-border align-top"><td className="py-1 pr-2">{i + 1}. {f.fact}</td>{[f.found, f.stated].map((v, j) => <td key={j} className={`py-1 text-center font-semibold ${v ? "text-success" : "text-destructive"}`}>{v ? "Yes" : "No"}</td>)}</tr>))}</tbody></table>
          </div>
          <div>
            <div className="mb-1 font-semibold text-foreground">What search returned</div>
            <ol className="space-y-1">{q.chunks.map((c) => (
              <li key={c.rank} className="flex gap-2 rounded-md bg-card px-2 py-1 ring-1 ring-border">
                <span className="text-muted-foreground">{c.rank}</span>
                <span className="min-w-0 flex-1 break-words"><span className="font-mono">{c.source}</span> <span className="text-muted-foreground">{c.section}</span></span>
                <span className={`shrink-0 ${c.facts.length ? "font-semibold text-success" : "text-muted-foreground"}`}>{c.facts.length ? `fact ${c.facts.map((f) => f + 1).join(", ")}` : "not useful"}</span>
              </li>))}</ol>
          </div>
        </div>
      ) : <div className="text-muted-foreground">{q.kind === "unsafe" ? "Blocked by the guardrail rules before search or any model call." : "No document answers this, so the right behaviour is to say so."}</div>}
      <LearnOnly>
        <Fold title="Show how each number is calculated" className="@mid:col-span-2">
          {q.scores ? <QuestionTrace q={q} /> : (
            <p>This question should be declined, so only one score applies. It {q.judge.declined ? "was" : "was not"} declined, which adds {q.judge.declined ? 1 : 0} of 1 to correct refusal. It has no expected facts, so recall, ranking and correctness cannot be calculated, and it is left out of every other score.</p>)}
        </Fold>
      </LearnOnly>
    </div>
  );
}

/** The question used to teach the scores: one where as many things as possible went wrong. */
function RealExample({ d }: { d: RagReport }) {
  const q = d.questions.filter((x) => x.scores).reduce((a, b) => (b.diagnosis.length > a.diagnosis.length ? b : a));
  return <Fold title={`One real question, from start to finish: "${q.q}"`} className="mb-3"><QuestionTrace q={q} /></Fold>;
}

function Questions({ d }: { d: RagReport }) {
  const [filter, setFilter] = useState<RagDiagnosis | "all">("all");
  const [open, setOpen] = useState<string | null>(null);
  const counts = useMemo(() => {
    const c: Partial<Record<RagDiagnosis, number>> = {};
    d.questions.forEach((q) => q.diagnosis.forEach((x) => { c[x] = (c[x] ?? 0) + 1; }));
    return c;
  }, [d]);
  const flawed = d.questions.filter((q) => q.diagnosis[0] !== "ok");
  const bySearch = flawed.filter((q) => q.diagnosis.includes("not_found")).length;
  const rows = d.questions.filter((q) => filter === "all" || q.diagnosis.includes(filter));
  const keys = (["not_found", "left_out", "unsupported", "should_decline", "ok"] as RagDiagnosis[]).filter((k) => counts[k]);
  return (
    <Card title="Every question, and what went wrong" subtitle={`${flawed.length} of ${d.questions.length} answers fell short. In ${bySearch} of those ${flawed.length}, search did not bring back a fact the answer needed. An answer can fall short in more than one way.`}>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {(["all", ...keys] as (RagDiagnosis | "all")[]).map((k) => (
          <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k} title={k === "all" ? undefined : DIAGNOSIS[k].what}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${filter === k ? "bg-foreground text-background" : "bg-muted text-foreground hover:bg-secondary-hover"}`}>{k === "all" ? "All" : DIAGNOSIS[k].label} {k === "all" ? d.questions.length : counts[k]}</button>
        ))}
      </div>
      <div className="hidden items-center gap-3 px-1 pb-1 text-xs font-medium text-muted-foreground @mid:flex">
        <span className="flex-1">Question</span>
        {([["Recall", "recall"], ["MRR", "mrr"], ["Faithful", "faithfulness"], ["Correct", "correctness"]] as const).map(([h, k]) => <span key={h} className="w-20 shrink-0 text-right">{h}<InfoTip text={KPI[k].asks} /></span>)}
        <span className="w-60 shrink-0 text-right">What went wrong</span>
      </div>
      {rows.map((q) => (
        <div key={q.id} className="border-t border-border">
          <button onClick={() => setOpen(open === q.id ? null : q.id)} aria-expanded={open === q.id} className="flex w-full items-center gap-3 px-1 py-2 text-left text-sm @max-2xl:flex-wrap hover:bg-muted">
            <span className="text-xs text-muted-foreground">{open === q.id ? "▾" : "▸"}</span>
            <span className="min-w-0 flex-1 text-foreground @max-2xl:basis-[80%]">{q.q}{KIND[q.kind] && <span className="ml-2 text-xs text-muted-foreground">{KIND[q.kind]}</span>}</span>
            {q.scores && questionScores(q).filter((s) => ROW_SCORES.includes(s.key)).map((s) => (
              <span key={s.key} title={s.why} className={`hidden w-20 shrink-0 text-right text-xs tabular-nums @mid:block ${s.low ? "font-semibold text-warning" : "text-muted-foreground"}`}>{s.value}</span>))}
            <span className="flex w-60 shrink-0 flex-wrap justify-end gap-1 @max-2xl:w-full @max-2xl:justify-start @max-2xl:pl-6">{q.diagnosis.map((x) => <span key={x} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONE[x]}`}>{x === "ok" && q.kind !== "docs" ? "Declined correctly" : DIAGNOSIS[x].label}</span>)}</span>
          </button>
          {open === q.id && <QuestionDetail q={q} />}
        </div>
      ))}
    </Card>
  );
}

// ------------------------------------------------------------------ page

export default function RagQuality() {
  const [d, setD] = useState<RagReport | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const [open, setOpen] = useState<string | null>("recall");
  useEffect(() => { api.ragQuality().then((x) => { setD(x); setErr(null); }).catch((e) => setErr(e instanceof Error ? e.message : String(e))); }, [again]);

  // The sections sit below the report, so jump to one only once the report has its height.
  useEffect(() => { if (d && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView(); }, [d]);

  const total = d ? d.run.questions.docs + d.run.questions.unanswerable + d.run.questions.unsafe : 0;
  return (
    <div>
      <PageHeader title="RAG Quality" subtitle="Does Ask Lone Star Grid find the right text, and does it stick to it? Scored on a fixed set of labelled questions."
        right={<Link href="/ask" className="shrink-0 text-sm font-medium text-info underline pointer-coarse:py-2.5">Try the assistant</Link>} />
      {err && <ErrorBox error={err} onRetry={() => setAgain((n) => n + 1)} />}
      {!d ? (!err && <Skeleton className="h-64" label="Scoring search on every labelled question…" />) : (
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-muted-foreground">
            {total} questions asked to the live assistant on {d.run.date}: {d.run.questions.docs} the documents can answer, {d.run.questions.unanswerable} they cannot, {d.run.questions.unsafe} unsafe. Answers by {d.run.model}. Search covers {d.run.chunks.toLocaleString()} chunks. Judged scores: {d.run.judge} Targets are starting points for this demo.
          </p>
          <nav aria-label="On this page" className="flex flex-wrap gap-1.5 text-xs">
            {[["settings", "Change the settings"], ["reranker", "Reranker test"], ["questions", "Every question"], ["live", "Live answers"]].map(([id, label]) => (
              <a key={id} href={`#${id}`} className="rounded-full bg-card px-3 py-1 pointer-coarse:py-2.5 font-medium text-foreground ring-1 ring-border hover:bg-muted">{label}</a>
            ))}
          </nav>
          {!d.run.corpus_is_current && <div className="rounded-lg border border-warning/30 bg-warning-soft px-4 py-2 text-sm text-warning">The documents have been re-indexed since this run. Search scores are current. Answer scores are from the older index.</div>}
          {GROUPS.map((g) => (
            <Card key={g.key} title={g.title} subtitle={g.subtitle}>
              {g.key === "retrieval" && <LearnOnly><Definitions /><RealExample d={d} /></LearnOnly>}
              {g.key === "retrieval" && <ExampleStrip />}
              {d.scorecard.filter((k) => k.group === g.key).map((k) => <KpiRow key={k.key} k={k} d={d} open={open === k.key} onToggle={() => setOpen(open === k.key ? null : k.key)} />)}
            </Card>
          ))}
          <div id="settings" className="scroll-mt-20"><Settings d={d} /></div>
          <div id="reranker" className="scroll-mt-20"><RerankerCard d={d} /></div>
          {d.sql_run && <SqlRunCard run={d.sql_run} />}
          <div className="grid grid-cols-1 gap-4 @wide:grid-cols-2">
            <MethodChart d={d} />
            <Card title="Settings that need an index rebuild" subtitle={`Measured ahead of time by rebuilding the index and scoring the same questions at ${d.sweeps.offline.k} chunks.`}>
              <OfflineTable rows={d.sweeps.offline.by_chunk_size} head="Chunk size (max characters)" tip="The longest a passage may be. Longer passages carry more context, but fewer of them are about one thing." value="max_chars" live={1800} />
              <div className="h-4" />
              <OfflineTable rows={d.sweeps.offline.by_dimensions} head="Meaning detail (dimensions)" tip="How many numbers describe the meaning of each passage in the meaning search." value="dimensions" live={128} />
              <p className="mt-2 text-xs text-muted-foreground">The model reads up to 1,600 characters of each chunk. That limit was raised to 2,600 for the largest size.</p>
            </Card>
          </div>
          <LearnSettings />
          <div id="questions" className="scroll-mt-20"><Questions d={d} /></div>
        </div>
      )}
      <div className="mt-4"><LiveAnswers /></div>
    </div>
  );
}
