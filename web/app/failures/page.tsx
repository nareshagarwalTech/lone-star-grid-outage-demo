"use client";

import { useEffect, useRef, useState } from "react";
import { revealIfStacked } from "@/lib/layout";
import { useApp } from "@/components/AppState";
import { Button, Card, ErrorBox, Hint, LearnNote, LearnOnly, PageHeader, Skeleton, fmtElapsed, useElapsed } from "@/components/ui";
import { api, fmtUsd } from "@/lib/api";
import { usePersisted } from "@/lib/persist";
import { openTrace } from "@/lib/hood";
import { OUTCOME, OUTCOMES, STEP, VERDICT, type Exam, type FailureCatalogue, type Outcome, type Phase, type Scenario, type ScenarioRun } from "@/lib/failures";

/** Opens first: it breaks something people know, and shows the run with and without its safeguard. */
const FIRST = "blank-forecast";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function OutcomePill({ outcome }: { outcome: Outcome }) {
  const o = OUTCOME[outcome];
  return <span className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${o.tone}`}>{o.label}</span>;
}

function PhaseCard({ p }: { p: Phase }) {
  const v = VERDICT[p.verdict];
  return (
    <div className="min-w-0 rounded-xl border border-border bg-card">
      <div className="border-b border-border px-4 py-2.5 text-sm font-semibold text-foreground">{p.label}</div>
      <div className="space-y-3 p-4">
        <div className={`flex gap-2 rounded-lg border px-3 py-2 text-sm ${v.box} ${v.text}`}>
          <span className="font-bold" aria-hidden>{v.icon}</span><span>{p.result}</span>
        </div>
        {p.output && (
          <div>
            <div className="mb-1 text-xs font-semibold text-muted-foreground">What the user sees</div>
            <div className="max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted px-3 py-2 text-[13px] leading-relaxed text-foreground">{p.output.replaceAll("**", "")}</div>
          </div>
        )}
        {p.facts.length > 0 && (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[13px]">
            {p.facts.map((f) => (
              <div key={f.label} className="contents"><dt className="text-muted-foreground">{f.label}</dt><dd className="break-words font-medium tabular-nums text-foreground">{f.value}</dd></div>
            ))}
          </dl>
        )}
        {p.steps.length > 0 && (
          <div>
            <div className="mb-1.5 text-xs font-semibold text-muted-foreground">Step by step</div>
            <ol className="space-y-1.5">
              {p.steps.map((s, i) => {
                const st = STEP[s.status] ?? STEP.done;
                return (
                  <li key={`${s.id}-${i}`} className="flex gap-2 text-[13px]">
                    <span role="img" aria-label={s.status} className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full text-[10px] font-bold ${st.tone}`}>{st.icon}</span>
                    <span className="min-w-0 break-words"><span className="font-medium text-foreground">{s.label}</span>{s.detail && <span className="text-muted-foreground"> · {s.detail}</span>}</span>
                  </li>
                );
              })}
            </ol>
            {p.trace && (
              <LearnOnly>
                <button onClick={() => openTrace(p.trace!.id, p.trace!.step)} className="mt-2 text-xs font-semibold text-info hover:underline">Open this step in the full trace</button>
              </LearnOnly>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Detail({ s, run, error, busy, blocked, onRun }: {
  s: Scenario; run?: ScenarioRun; error?: string; busy: boolean; blocked: boolean; onRun: () => void;
}) {
  const { plain, learning } = useApp();
  const elapsed = useElapsed(busy);
  const rows: [string, string][] = [
    ["What we break", s.planted], ["Where it breaks", s.step], ["How it is noticed", s.noticed], ["What the app does", s.system],
    ["What an engineer changes", s.engineer],
  ];
  return (
    <div className="min-w-0 space-y-4">
      <Card title={s.title} right={<OutcomePill outcome={s.outcome} />}>
        <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm @xl:grid-cols-[130px_minmax(0,1fr)] @wide:grid-cols-[170px_minmax(0,1fr)] @max-xl:[&_dt]:-mb-2">
          {rows.map(([k, v]) => <div key={k} className="contents"><dt className="font-medium text-muted-foreground">{k}</dt><dd className="text-foreground">{v}</dd></div>)}
          {(learning || !plain) && (
            <div className="contents"><dt className="font-medium text-muted-foreground">In the code</dt>
              <dd className="space-y-0.5 font-mono text-xs text-muted-foreground">{s.code.map((c) => <div key={c}>{c}</div>)}</dd></div>
          )}
        </dl>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant="danger" loading={busy} disabled={blocked} onClick={onRun} hint="Runs this failure on a private copy of the data. The live demo is not changed.">
            {busy ? `Running… ${fmtElapsed(elapsed)}` : run ? "Run it again" : "Make it fail"}
          </Button>
          {run && !busy && <span className="text-xs text-muted-foreground">Ran in {run.ms < 100 ? "under 0.1" : (run.ms / 1000).toFixed(1)} s on a private copy. Nothing in the demo changed.</span>}
          {s.new && <span className="text-xs text-muted-foreground">Running this scenario exposed a gap in the app, which is now fixed.</span>}
        </div>
      </Card>
      {error && <ErrorBox error={error} />}
      {run && !run.as_expected && <ErrorBox error="This run did not end the way the description says. The result below is what really happened." />}
      {run && (
        <div className={`grid gap-4 transition-opacity ${busy ? "opacity-50" : ""} ${run.phases.length > 1 ? "@wide:grid-cols-2" : ""}`}>
          {run.phases.map((p) => <PhaseCard key={p.label} p={p} />)}
        </div>
      )}
      <LearnNote title="How to explain it">{s.say}</LearnNote>
    </div>
  );
}

function JudgeExam({ judge }: { judge: FailureCatalogue["judge"] }) {
  const [exam, setExam] = useState<Exam | null>(judge.result);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setBusy(true); setError(null);
    try { setExam(await api.judgeExam()); } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };
  return (
    <Card title="Can the AI judge spot a wrong answer?"
      subtitle={`A second Claude model checks each new Ask answer. This test gives it ${judge.answers} short answers, ${judge.planted} of them wrong on purpose.`}
      right={<Button variant="secondary" loading={busy} disabled={!judge.available} onClick={start}
        hint="Makes real Claude calls. The result is kept for six hours, so pressing it again costs nothing.">{busy ? "Testing…" : exam ? "Test again" : "Test the judge"}</Button>}>
      {!judge.available && <p className="text-sm text-muted-foreground">This needs a Claude key on the server, and there isn&apos;t one here.</p>}
      {error && <ErrorBox error={error} />}
      {judge.available && !exam && !error && <p className="text-sm text-muted-foreground">Not tested yet. It makes {judge.answers} real Claude calls.</p>}
      {exam && (
        <>
          <p className="text-sm text-foreground">
            It caught <b>{exam.caught} of {exam.wrong}</b> wrong answers, and wrongly flagged <b>{exam.false_alarms} of {exam.right}</b> right ones.
            {exam.failed > 0 && ` ${exam.failed} could not be judged.`}
            <span className="text-muted-foreground"> Cost {fmtUsd(exam.usd)}, tested {new Date(exam.ran_at).toLocaleString()}.</span>
          </p>
          <div className="scroll-x"><table className="@max-wide:min-w-[36rem] mt-3 w-full text-left text-[13px]">
            <thead className="text-xs text-muted-foreground"><tr><th className="py-1 font-medium">Answer given to the judge</th><th className="font-medium">Planted mistake</th><th className="font-medium">Judge said</th></tr></thead>
            <tbody>
              {exam.rows.map((r) => {
                const right = r.flagged === !!r.wrong;
                return (
                  <tr key={r.question + r.answer} className="border-t border-border align-top">
                    <td className="py-1.5 pr-4"><span className="text-muted-foreground">{r.question}</span><br />{r.answer}</td>
                    <td className="py-1.5 pr-4">{r.wrong ?? "None"}</td>
                    <td className={`py-1.5 font-medium ${r.flagged === null ? "text-muted-foreground" : right ? "text-success" : "text-destructive"}`}>
                      {r.flagged === null ? "No verdict" : `${r.flagged ? "Not supported" : "Supported"} (${right ? "correct" : "wrong"})`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        </>
      )}
    </Card>
  );
}

export default function Failures() {
  const { version } = useApp();
  const [data, setData] = useState<FailureCatalogue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asked, setPicked] = useState<string | null>(null);
  const [last, setLast] = usePersisted("failureScenario", ""); // where they were before leaving the page
  const [only, setOnly] = useState<Outcome | null>(null);
  const [runs, setRuns] = useState<Record<string, ScenarioRun>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const detail = useRef<HTMLDivElement>(null);
  const [again, setAgain] = useState(0);

  useEffect(() => {
    api.failures().then((d) => {
      setData(d); setError(null);
      const asked = new URLSearchParams(window.location.search).get("id");
      setPicked((cur) => cur ?? (d.scenarios.some((s) => s.id === asked) ? asked : null));
    }).catch((e) => setError(message(e)));
  }, [version, again]);

  const pick = (id: string) => {
    setPicked(id);
    setLast(id);
    window.history.replaceState(null, "", `?id=${id}`);
    // The app header is sticky: bring the title back when it is scrolled under it.
    revealIfStacked(detail.current); // on a phone the details are below the list
    if ((detail.current?.getBoundingClientRect().top ?? 80) < 80) detail.current?.scrollIntoView({ block: "start" });
  };
  const run = async (id: string) => {
    setBusy(id);
    setErrors((e) => ({ ...e, [id]: "" }));
    try {
      const r = await api.runFailure(id);
      setRuns((m) => ({ ...m, [id]: r }));
    } catch (e) {
      setErrors((m) => ({ ...m, [id]: message(e) }));
    } finally {
      setBusy(null);
    }
  };

  const find = (id: string | null) => data?.scenarios.find((s) => s.id === id);
  const current = find(asked) ?? find(last) ?? find(FIRST) ?? data?.scenarios[0];
  const picked = current?.id ?? null;
  const shown = data?.scenarios.filter((s) => !only || s.outcome === only) ?? [];
  const groups = [...new Set(shown.map((s) => s.group))];

  return (
    <div>
      <PageHeader title="Failure Scenarios"
        subtitle="Break one part of the system on purpose and see where it fails, who notices, and how it is fixed. The fault is planted; the app's response to it is real." />
      {error && <ErrorBox error={error} onRetry={() => setAgain((n) => n + 1)} />}
      {!data ? !error && <Skeleton className="h-96" label="Loading the scenarios…" /> : (
        <>
          <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter by outcome">
            {OUTCOMES.map((o) => (
              <Hint key={o} text={OUTCOME[o].what}>
                <button onClick={() => setOnly(only === o ? null : o)} aria-pressed={only === o}
                  className={`rounded-lg border bg-card px-3 py-1.5 text-sm ${only === o ? "border-foreground" : "border-border hover:border-input"}`}>
                  <b className="tabular-nums">{data.counts[o] ?? 0}</b> {OUTCOME[o].label.toLowerCase()}
                </button>
              </Hint>
            ))}
            {only && <button onClick={() => setOnly(null)} className="px-2 text-sm text-info hover:underline">Show all {data.scenarios.length}</button>}
          </div>
          <div className="grid grid-cols-1 items-start gap-4 @mid:grid-cols-[280px_minmax(0,1fr)] @wide:grid-cols-[320px_minmax(0,1fr)]">
            <nav aria-label="Scenarios" className="rounded-xl border border-border bg-card p-2 shadow-sm">
              {groups.map((g) => (
                <div key={g} className="mb-2 last:mb-0">
                  <div className="px-2 pb-1 pt-1.5 text-xs font-semibold text-muted-foreground">{g}</div>
                  {shown.filter((s) => s.group === g).map((s) => (
                    <button key={s.id} onClick={() => pick(s.id)} aria-current={picked === s.id}
                      className={`flex w-full items-start justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] leading-snug ${picked === s.id ? "bg-foreground text-background" : "text-foreground hover:bg-muted"}`}>
                      <span>{s.title}</span><OutcomePill outcome={s.outcome} />
                    </button>
                  ))}
                </div>
              ))}
            </nav>
            <div ref={detail} className="min-w-0 scroll-mt-20 space-y-4 max-lg:scroll-mt-24">
              {current && <Detail key={current.id} s={current} run={runs[current.id]} error={errors[current.id]} busy={busy === current.id}
                blocked={busy !== null && busy !== current.id} onRun={() => run(current.id)} />}
              <JudgeExam judge={data.judge} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
