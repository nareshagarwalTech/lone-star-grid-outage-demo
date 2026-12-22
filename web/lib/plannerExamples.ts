export type StormId = "alpha" | "bravo" | "charlie";

/** Goals that lead the planner down different paths. */
export const EXAMPLES: { label: string; goal: string; storm: StormId }[] = [
  { label: "Hospitals first", goal: "12 crews, hospitals first", storm: "alpha" },
  { label: "Avoid high wind", goal: "10 crews, keep 2 in reserve, and stay out of any zone with gusts above 65 mph", storm: "charlie" },
  { label: "Minimum per zone", goal: "12 crews, with at least 3 working only in Clear Lake and 2 only in Pinewood Heights", storm: "alpha" },
  { label: "Most customers", goal: "We have 12 crews. Cover as many customers as possible.", storm: "alpha" },
  { label: "Impossible goal", goal: "2 crews, and cover at least 60% of the customers at risk", storm: "alpha" },
];
