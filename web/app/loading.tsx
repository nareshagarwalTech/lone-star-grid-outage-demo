import { Skeleton } from "@/components/ui";

// Shown by the App Router while a route's code loads during navigation.
export default function Loading() {
  return (
    <div className="space-y-4">
      <div className="h-10 w-80 animate-pulse rounded-lg bg-secondary-hover/70" />
      <Skeleton className="h-96" label="Loading page…" />
    </div>
  );
}
