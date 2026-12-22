"use client";

import Link from "next/link";
import { useApp } from "@/components/AppState";
import { PageHeader } from "@/components/ui";
import { DATA_SOURCES, DEEP_SECTIONS, GLOSSARY, type Block } from "@/lib/deepdive";

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div className="scroll-x rounded-lg border border-slate-200">
      <table className="w-full text-left text-[12.5px] @max-wide:min-w-[40rem]">
        <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
          <tr>{head.map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r, i) => (
            <tr key={i} className="align-top">
              {r.map((c, j) => <td key={j} className={`px-3 py-2 ${j === 0 ? "font-semibold text-slate-900" : "text-slate-700"}`}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BlockView({ b }: { b: Block }) {
  if ("p" in b) return <p>{b.p}</p>;
  if ("say" in b) return <p className="rounded-lg border-l-4 border-violet-400 bg-violet-50 px-3 py-2 text-violet-950"><span className="font-semibold">Say it like this: </span>“{b.say}”</p>;
  if ("list" in b) return <ul className="list-disc space-y-1 pl-5">{b.list.map((x) => <li key={x}>{x}</li>)}</ul>;
  return <Table head={b.table.head} rows={b.table.rows} />;
}

const ACCESS_STYLE: Record<string, string> = {
  Internal: "bg-slate-100 text-slate-700 ring-slate-300",
  Public: "bg-emerald-50 text-emerald-800 ring-emerald-300",
  Mixed: "bg-amber-50 text-amber-800 ring-amber-300",
};

const NAV = [
  { id: "glossary", title: "Glossary (plain English)" },
  { id: "sources", title: "Data feeds: public or internal?" },
  ...DEEP_SECTIONS.map((s) => ({ id: s.id, title: s.title })),
];

export default function ModelDeepDive() {
  const { learning, setLearning } = useApp();
  if (!learning)
    return (
      <div className="mx-auto mt-16 max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600 shadow-sm">
        <div className="font-semibold text-slate-900">This page is not available in the current view.</div>
        <button onClick={() => setLearning(true)} className="mt-4 rounded-lg px-3 py-1.5 text-xs ring-1 ring-slate-300 hover:bg-slate-50">Switch view</button>
        <div className="mt-3"><Link href="/" className="text-xs font-semibold text-sky-700 hover:underline">Back to Live Grid Map</Link></div>
      </div>
    );
  const card = "space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-[13px] @max-xl:p-4 leading-relaxed text-slate-700 shadow-sm";
  return (
    <div>
      <PageHeader step="Learning · Technical" title="Model Deep-Dive"
        subtitle="Everything an ML expert may ask about the model: plain-English glossary, where each data feed comes from, and the design choices, metrics, caveats and weaknesses. Numbers are from the current seed-42 run. Only visible in Learning mode." />
      <div className="grid grid-cols-1 gap-6 @mid:grid-cols-[180px_minmax(0,1fr)] @wide:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="On this page" className="h-fit gap-x-1 text-sm @max-mid:flex @max-mid:flex-wrap @mid:sticky @mid:top-24 @mid:space-y-1 @wide:top-20">
          {NAV.map((n) => (
            <a key={n.id} href={`#${n.id}`} className="block rounded-md px-2 py-1 text-slate-600 hover:bg-white hover:text-slate-900">{n.title}</a>
          ))}
        </nav>
        <div className="space-y-6">
          <section id="glossary" className="scroll-mt-20">
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-violet-700">Glossary: the key terms in plain English</h2>
            <div className={card}>
              <p>Each morning every one of the 1,200 segments gets a score from 0 to 1: “how likely is an outage in the next 72 hours?” About 4 in every 100 segment-days really have one.</p>
              {GLOSSARY.map((g) => (
                <div key={g.group} className="space-y-2">
                  <h3 className="pt-2 text-sm font-semibold text-slate-900">{g.group}</h3>
                  <Table head={["Term", "Full form", "What it means", "Example here"]} rows={g.rows} />
                </div>
              ))}
              <p className="font-medium text-slate-900">Why PR-AUC beats ROC-AUC here: ROC counts false alarms against all 96% of quiet segments, so it barely notices them; PR-AUC counts them against what you flagged, which is what crews feel.</p>
            </div>
          </section>

          <section id="sources" className="scroll-mt-20">
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-violet-700">Data feeds: what each one tells the model, and where it comes from</h2>
            <div className={card}>
              <p>Every feed in this demo is synthetic. In a real utility most predictive data is internal; weather is the main public exception. Rule of thumb: <span className="font-semibold text-slate-900">weather tells you when; internal asset, vegetation and reliability data tell you where.</span></p>
              <div className="scroll-x rounded-lg border border-slate-200">
                <table className="w-full text-left text-[12.5px] @max-wide:min-w-[40rem]">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                    <tr>{["Feed", "What it tells the model", "Features", "Real-world source", "Access"].map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {DATA_SOURCES.map((d) => (
                      <tr key={d.feed} className="align-top">
                        <td className="px-3 py-2 font-semibold text-slate-900">{d.feed}</td>
                        <td className="px-3 py-2">{d.plain}</td>
                        <td className="px-3 py-2 text-slate-600">{d.features}</td>
                        <td className="px-3 py-2 text-slate-600">{d.source}</td>
                        <td className="px-3 py-2">
                          <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${ACCESS_STYLE[d.access]}`}>{d.access}</span>
                          {d.note && <div className="mt-1 text-[11.5px] text-slate-500">{d.note}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>Could you build this from public data alone? Only partly: forecast gust alone ranks outages with ROC-AUC 0.89, but it says “this zone”, not “this segment”. Segment targeting needs the utility’s OMS, asset, vegetation and GIS data, so a real project starts with a data-sharing agreement and data-quality work.</p>
              <Link href="/data-feeds" className="inline-block text-xs font-semibold text-sky-700 hover:underline">Show it on screen: Data Feeds →</Link>
            </div>
          </section>

          {DEEP_SECTIONS.map((s) => (
            <section key={s.id} id={s.id} className="scroll-mt-20">
              <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-violet-700">{s.title}</h2>
              <div className={card}>
                {s.blocks.map((b, i) => <BlockView key={i} b={b} />)}
                {s.href && <Link href={s.href} className="inline-block text-xs font-semibold text-sky-700 hover:underline">Show it on screen: {s.link} →</Link>}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
