/** Every page of the app, in menu order. The menu, the quick search and the browser tab titles all read this list. */
export type NavItem = { href: string; label: string; icon: string; /** Other words people may type to find it. */ find?: string };
export type NavGroup = { id: string; label: string; items: NavItem[]; learning?: boolean; accent: string };

/** From the basics to the advanced topics: the order of the menu is the order of the demo. */
export const NAV_GROUPS: NavGroup[] = [
  { id: "grid", label: "Data & model", accent: "bg-sky-500 text-white", items: [
    { href: "/", label: "Live Grid Map", icon: "⌂", find: "home risk score segments power lines shap" },
    { href: "/data-hub", label: "Reliability Data Hub", icon: "▤", find: "bronze silver gold quarantine duckdb tables" },
    { href: "/training", label: "How We Train", icon: "◎", find: "pipeline leakage label" },
    { href: "/model-lab", label: "Model Lab & ROI", icon: "∿", find: "lightgbm threshold calibration backtest retrain" },
    { href: "/storm", label: "Storm Operations", icon: "↯", find: "alpha bravo charlie crews patrol plan hospital" },
    { href: "/patrol", label: "Patrol Feedback", icon: "✓", find: "finding rescore crew tree" },
  ] },
  { id: "rag", label: "RAG", accent: "bg-teal-400 text-slate-950", items: [
    { href: "/ask", label: "Ask Lone Star Grid", icon: "?", find: "chat assistant question cache rag" },
    { href: "/rag-quality", label: "RAG Quality", icon: "◈", find: "recall precision faithfulness evaluation judge" },
  ] },
  { id: "ops", label: "Agents", accent: "bg-emerald-400 text-slate-950", items: [
    { href: "/agents", label: "LangGraph Agents", icon: "✦", find: "briefing steward approval human guardrail" },
    { href: "/planner", label: "Storm Planner", icon: "➤", find: "agent goal tools crews plan hospitals approve" },
    { href: "/agent-evals", label: "Agent Design & Evals", icon: "☑", find: "how agents work evals langgraph feedback loop" },
  ] },
  { id: "prod", label: "Production", accent: "bg-amber-400 text-slate-950", items: [
    { href: "/failures", label: "Failure Scenarios", icon: "⚠", find: "negative break error" },
    { href: "/drift", label: "Drift & Resilience", icon: "≈", find: "psi monitoring weather feed fallback" },
    { href: "/audit", label: "Audit Log", icon: "☰", find: "log history record traces" },
    { href: "/architecture", label: "Architecture & Flow", icon: "◇", find: "ai diagram high level low level flow rag agents claude azure aws databricks lakehouse" },
  ] },
  { id: "how", label: "Explore", accent: "bg-sky-300 text-slate-950", items: [
    { href: "/walkthrough", label: "End-to-End Walkthrough", icon: "▶", find: "animation video tour databricks concepts" },
    { href: "/inside", label: "Inside the System", icon: "⊞", find: "raw data chunks chunking embeddings vectors storage search ranking bm25 rrf rerank prompt citation cache caching semantic kv sql query bronze silver gold record lineage tree lightgbm model agent state checkpoint approval guardrail trace hosting memory restart under the hood infrastructure" },
    { href: "/data-feeds", label: "Data Feeds", icon: "≋", find: "lidar scada ami oms weather sensors" },
    { href: "/playground", label: "Model Playground", icon: "◉", find: "sliders try features" },
    { href: "/what-if", label: "What-If Simulator", icon: "⚡", find: "storm forecast wind rain" },
  ] },
  { id: "learning", label: "Learning", learning: true, accent: "bg-violet-400 text-slate-950", items: [
    { href: "/traces", label: "Step-by-Step Traces", icon: "⇣", find: "run spans tokens" },
    { href: "/interview-prep", label: "Interview Q&A", icon: "?", find: "questions answers" },
    { href: "/model-deep-dive", label: "Model Deep-Dive", icon: "∑", find: "math formula" },
  ] },
];

export const isActive = (href: string, path: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

const findGroup = (path: string) => NAV_GROUPS.find((g) => g.items.some((n) => isActive(n.href, path)));
export const groupLabel = (path: string) => findGroup(path)?.label;

/** The page after this one in the demo. Nothing after the last page, or on the pages to explore freely. */
export function nextPage(path: string): NavItem | undefined {
  const story = NAV_GROUPS.filter((g) => !g.learning && g.id !== "how").flatMap((g) => g.items);
  const at = story.findIndex((n) => isActive(n.href, path));
  return at < 0 ? undefined : story[at + 1];
}

export const pageLabel = (path: string) => NAV_GROUPS.flatMap((g) => g.items).find((n) => isActive(n.href, path))?.label;
export const isLearningPage = (path: string) => !!findGroup(path)?.learning;
