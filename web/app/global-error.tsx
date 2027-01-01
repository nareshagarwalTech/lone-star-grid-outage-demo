"use client";

import "./globals.css";

/** Last resort: the app frame itself crashed, so this page brings its own. */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body className="grid min-h-dvh place-items-center bg-background p-6 text-center text-foreground">
        <div role="alert">
          <title>Something went wrong · Lone Star Grid — Demo Utility</title>
          <h1 className="text-xl font-semibold">Lone Star Grid — Demo Utility could not start</h1>
          <p className="mt-2 text-sm text-muted-foreground">Please try again. If it keeps happening, reload the page.</p>
          <button onClick={reset} className="mt-5 rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background">Try again</button>
          <p className="mt-6 text-xs text-warning">Synthetic demo data — fictional utility. Not an EY or Eversource system.</p>
        </div>
      </body>
    </html>
  );
}
