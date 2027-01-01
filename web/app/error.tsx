"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui";

/** A page that crashes shows this inside the app, so the menu and the banner stay usable. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div role="alert" className="mx-auto max-w-lg py-16 text-center">
      <h1 className="text-xl font-semibold">This page ran into a problem</h1>
      <p className="mt-2 text-sm text-muted-foreground">The rest of the app still works. Try the page again, or go back to the map.</p>
      <div className="mt-5 flex justify-center gap-3">
        <Button onClick={reset}>Try again</Button>
        <Link href="/" className="rounded-lg px-3 py-1.5 text-sm font-medium ring-1 ring-border hover:bg-muted">Live Grid Map</Link>
      </div>
      {error.digest && <p className="mt-4 text-xs text-muted-foreground">Reference {error.digest}</p>}
    </div>
  );
}
