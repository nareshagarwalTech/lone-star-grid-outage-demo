/** Every page of the app, in menu order. The menu, the quick search and the browser tab titles all read this list. */
export type NavItem = { href: string; label: string; icon: string; /** Other words people may type to find it. */ find?: string };
export type NavGroup = { id: string; label: string; items: NavItem[]; learning?: boolean; accent: string };

export const NAV_GROUPS: NavGroup[] = [
  { id: "grid", label: "Grid operations", accent: "bg-sky-500 text-white", items: [
    { href: "/", label: "Live Grid Map", icon: "1", find: "home risk score segments power lines shap" },
    { href: "/data-hub", label: "Reliability Data Hub", icon: "2", find: "bronze silver gold quarantine duckdb tables" },
    { href: "/model-lab", label: "Model Lab & ROI", icon: "3", find: "lightgbm threshold calibration backtest retrain" },
    { href: "/storm", label: "Storm Operations", icon: "4", find: "alpha bravo charlie crews patrol plan hospital" },
    { href: "/patrol", label: "Patrol Feedback", icon: "5", find: "finding rescore crew tree" },
  ] },
  { id: "ops", label: "AI Agents & Ops", accent: "bg-emerald-400 text-slate-950", items: [
    { href: "/agents", label: "LangGraph Agents", icon: "✦", find: "briefing steward approval human guardrail" },
    { href: "/planner", label: "Storm Planner", icon: "➤", find: "agent goal tools crews plan hospitals approve" },
    { href: "/rag-quality", label: "RAG Quality", icon: "◈", find: "recall precision faithfulness evaluation judge" },
    { href: "/drift", label: "Drift & Resilience", icon: "≈", find: "psi monitoring weather feed fallback" },
    { href: "/failures", label: "Failure Scenarios", icon: "⚠", find: "negative break error" },
    { href: "/audit", label: "Audit & Traces", icon: "☰", find: "log history record" },
  ] },
  { id: "how", label: "How it works", accent: "bg-amber-400 text-slate-950", items: [
    { href: "/walkthrough", label: "End-to-End Walkthrough", icon: "▶", find: "animation video tour databricks concepts" },
    { href: "/architecture", label: "Architecture & Flow", icon: "◇", find: "ai diagram high level low level flow rag agents claude azure aws databricks lakehouse" },
    { href: "/data-feeds", label: "Data Feeds", icon: "≋", find: "lidar scada ami oms weather sensors" },
    { href: "/training", label: "How We Train", icon: "◎", find: "pipeline leakage label" },
    { href: "/playground", label: "Model Playground", icon: "◉", find: "sliders try features" },
    { href: "/what-if", label: "What-If Simulator", icon: "⚡", find: "storm forecast wind rain" },
    { href: "/agent-evals", label: "How Agents Work", icon: "✦", find: "evals langgraph feedback loop" },
    { href: "/ask", label: "Ask Lone Star Grid", icon: "?", find: "chat assistant question cache" },
  ] },
  { id: "learning", label: "Learning", learning: true, accent: "bg-violet-400 text-slate-950", items: [
    { href: "/traces", label: "Step-by-Step Traces", icon: "⇣", find: "run spans tokens" },
    { href: "/interview-prep", label: "Interview Q&A", icon: "?", find: "questions answers" },
    { href: "/model-deep-dive", label: "Model Deep-Dive", icon: "∑", find: "math formula" },
  ] },
];

export const isActive = (href: string, path: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

export const pageLabel = (path: string) => NAV_GROUPS.flatMap((g) => g.items).find((n) => isActive(n.href, path))?.label;
