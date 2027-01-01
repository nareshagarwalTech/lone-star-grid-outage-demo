import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-lg py-16 text-center">
      <h1 className="text-xl font-semibold">There is no page at this address</h1>
      <p className="mt-2 text-sm text-muted-foreground">Pick a page from the menu, or press Ctrl/⌘ + K to search.</p>
      <Link href="/" className="mt-5 inline-block rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background hover:bg-foreground/90">Go to the Live Grid Map</Link>
    </div>
  );
}
