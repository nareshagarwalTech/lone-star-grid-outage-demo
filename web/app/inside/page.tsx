"use client";

import { Ingestion } from "@/components/inside/Ingestion";
import { PageHeader } from "@/components/ui";
import { LAYERS } from "@/lib/inside";

export default function InsidePage() {
  return (
    <div>
      <PageHeader title="Inside the System" about={LAYERS[0].label} subtitle={LAYERS[0].what} />
      <Ingestion />
    </div>
  );
}
