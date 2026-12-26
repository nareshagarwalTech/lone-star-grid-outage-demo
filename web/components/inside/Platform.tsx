"use client";

// The layer "Data platform": loading, checking, keeping, tracing, protecting and paying for data, as a path of steps.

import { ErrorBox, Skeleton } from "@/components/ui";
import { platform, type Overview } from "@/lib/insidePlatform";
import { useLoad } from "./parts";
import { Access, Audit, Cost, LineageStep, Missing, Places } from "./platform/Governing";
import { Again, Batch, Map, Short, Tiers, Wait } from "./platform/Loading";
import { notes } from "./platform/notes";
import { Columns, History, Join, LateStep, Quality } from "./platform/Truth";
import { Walk, type WalkStep } from "./Walk";

export function Platform() {
  const { data, err, retry } = useLoad(platform.overview, "platform");
  if (err) return <ErrorBox error={err} onRetry={retry} />;
  if (!data) return <Skeleton className="h-96" label="Reading the tables…" />;
  return <Path o={data} />;
}

function Path({ o }: { o: Overview }) {
  const late = o.arrivals.find((f) => f.table === "bronze_pole_inspections")!;
  const steps: WalkStep[] = [
    { id: "short", label: "The short version", title: "What does the data platform do?", body: null,
      lead: "It turns raw records into facts that can be trusted. Records are kept as they came, checked, and then summed up. At every point someone can ask where a number came from and who may see it." },
    { id: "map", label: "Here and in Databricks", title: "What runs here, and what ran in Databricks?", body: <Map />,
      lead: "This site runs on a small database, DuckDB. The same pipeline is also written for Databricks, and most of it has run there. The two are not connected." },
    { id: "tiers", label: "Three layers", title: "Why keep the data three times?", body: <Tiers o={o} />,
      lead: "Each copy has its own job: Bronze is the evidence, Silver is the agreed truth, and Gold is ready to use." },
    { id: "again", label: "Loading again", title: "What if the same file is loaded twice?", body: <Again />,
      lead: "Nothing should change. Files do get sent again, so loading has to be safe to repeat. Choose a way of loading and see whether it survives." },
    { id: "batch", label: "Batch or stream", title: "Should data be loaded once a day or all the time?", body: <Batch o={o} />,
      lead: "As often as someone acts on it. Here that is once a day." },
    { id: "wait", label: "Waiting for late events", title: "How long should a stream wait?", body: <Wait />,
      lead: "Long enough for most late events, and short enough to be useful. A longer wait loses fewer events, and gives every answer later." },
    { id: "late", label: "Late records", title: "What if a record arrives after the day it describes?", body: <LateStep o={o} />,
      lead: `${late.after + late.at_midnight} pole inspections took place before December 1 and arrived on that day or later. The app counts them on December 1 anyway, so its score knows more than anyone did.` },
    { id: "join", label: "Point-in-time join", title: "What would a point-in-time join change?", body: <Join o={o} />,
      lead: "It gives each past day only the records that had arrived by then. Tested here, many training rows change and the model’s score hardly does." },
    { id: "columns", label: "Changed columns", title: "What if a feed changes its columns?", body: <Columns o={o} />,
      lead: "A loud failure is the good case. The bad case is a change that passes every check and makes the numbers wrong." },
    { id: "quality", label: "Quality rules", title: "What happens to bad rows?", body: <Quality o={o} />,
      lead: "They are set aside with a reason. They are not deleted, and they are not counted." },
    { id: "history", label: "Keeping history", title: "What did we know on a past day?", body: <History o={o} />,
      lead: "A table that is overwritten can’t say. Keeping every version, with the dates it was true and known, can." },
    { id: "lineage", label: "Lineage", title: "Where does this number come from?", body: <LineageStep />,
      lead: "Every number in Gold can be followed back to its raw rows. The same links show what is affected when one raw row is wrong." },
    { id: "access", label: "Who sees what", title: "Who may see which data?", body: <Access o={o} />,
      lead: "Access can be limited by table, by row and by column. A rule that belongs to the table applies to every tool that reads it." },
    { id: "audit", label: "Audit", title: "Who did what, and when?", body: <Audit o={o} />,
      lead: "This site records changes. It doesn’t record who reads the data, and it doesn’t know the person’s name." },
    { id: "places", label: "Environments", title: "Where is a change tried out first?", body: <Places />,
      lead: "In a development copy. Here the code is kept apart, but the data is not." },
    { id: "cost", label: "Cost", title: "What makes a data platform expensive?", body: <Cost o={o} />,
      lead: "Reading the same data again, and leaving things switched on. Both can be avoided, and both are cheap to ignore while the data is small." },
    { id: "missing", label: "What is missing", title: "What is not right yet?", body: <Missing o={o} />,
      lead: "These are the known gaps, what each can cause, and how to close it." },
  ];
  const extra = notes(o);
  return <Walk layer="platform" steps={steps.map((s) => ({ ...s, ...extra[s.id], body: s.body ?? <Short o={o} steps={steps} /> }))} />;
}
