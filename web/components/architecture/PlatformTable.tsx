"use client";

import { Fragment, useState } from "react";
import { Card } from "@/components/ui";
import { LANES, PLATFORMS, PLATFORM_ROWS, type Platform } from "@/lib/platformMap";

/** Which managed service would do each job elsewhere. A table, because there is nothing to follow here, only to look up. */
export default function PlatformTable() {
  const [platform, setPlatform] = useState<Platform>("databricks");
  const others = PLATFORMS.filter((p) => p.id !== "demo");
  return (
    <Card title="The same design on Azure, AWS and Databricks" subtitle="What does each job in this demo, and what would do it at a real utility. The Azure and AWS columns are designs, not running systems."
      right={
        <div className="flex gap-1 rounded-lg bg-muted p-1 text-sm font-medium @wide:hidden">
          {others.map((p) => <button key={p.id} aria-pressed={platform === p.id} onClick={() => setPlatform(p.id)} className={`rounded-md px-3 py-1.5 ${platform === p.id ? "bg-card shadow-sm" : "text-muted-foreground"}`}>{p.label}</button>)}
        </div>
      }>
      <div className="scroll-x"><table className="w-full text-left text-[13px] @max-mid:min-w-[32rem]">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th className="py-2 pr-3 font-semibold">Job</th><th className="py-2 pr-3 font-semibold">This demo</th>
            {others.map((p) => <th key={p.id} className={`py-2 pr-3 font-semibold ${p.id === platform ? "" : "hidden @wide:table-cell"}`}>{p.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {LANES.map((lane, l) => (
            <Fragment key={lane}>
              <tr><th colSpan={5} className="pt-4 pb-1 text-sm font-semibold text-foreground">{lane}</th></tr>
              {PLATFORM_ROWS.filter((r) => r.lane === l).map((r) => (
                <tr key={r.id} className="border-t border-border align-top text-foreground">
                  <td className="py-2 pr-3 font-medium text-foreground" title={r.what}>{r.label}</td>
                  <td className="py-2 pr-3 [overflow-wrap:anywhere]">{r.map.demo}</td>
                  {others.map((p) => <td key={p.id} className={`py-2 pr-3 ${p.id === platform ? "" : "hidden @wide:table-cell"}`}>{r.map[p.id]}</td>)}
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table></div>
    </Card>
  );
}
