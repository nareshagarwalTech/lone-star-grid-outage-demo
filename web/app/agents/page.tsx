"use client";

import { Card, PageHeader } from "@/components/ui";

export default function Page() {
  return (
    <div>
      <PageHeader step="P1" title="Agents" subtitle="This P1 capability is built after the P0 acceptance gate." />
      <Card><p className="text-sm text-slate-600">Coming in the P1 milestone.</p></Card>
    </div>
  );
}
