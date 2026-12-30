export type Band = "Low" | "Medium" | "High" | "Critical" | "UNSCORED";

export interface Health {
  status: string;
  seeded: boolean;
  model_ready: boolean;
  active_seed: number | null;
  active_model_version: string | null;
  mode: string;
  weather_degraded: boolean;
  gis_corrupted: boolean;
  pending_approvals: number;
  llm_configured: boolean;
  utility: string;
  banner: string;
}

export interface ShapItem {
  feature: string;
  label: string;
  value: number;
  contribution: number;
  text: string;
}

export interface ScoreRow {
  run_id: string;
  mode: string;
  segment_id: string;
  feeder_id: string;
  substation_id: string;
  zone: string;
  customers: number;
  raw_score: number | null;
  calibrated_prob: number | null;
  band: Band;
  top_reasons: string[];
  shap: ShapItem[];
  model_version: string;
  escalation_prob: number | null;
  expected_customer_impact: number | null;
  degraded_no_weather: boolean;
  unscored_reason: string | null;
}

export interface ScoreSummary {
  mode: string;
  scored: number;
  bands: Record<Band, number>;
  flagged: number;
  customers_at_risk: number;
  mean_prob: number;
  model_version: string;
  degraded_no_weather: boolean;
}

export interface ScoresResponse {
  mode: string;
  summary: ScoreSummary;
  scores: ScoreRow[];
}

export interface SegmentDetail extends ScoreRow {
  geo: Record<string, string | number> | null;
  features: Record<string, number | string | boolean> | null;
  normal?: { calibrated_prob: number; band: Band } | null;
  critical?: CriticalInfo | null;
  labels: PatrolLabel[];
}

export interface GeoResponse {
  substations: { substation_id: string; zone: string; lat: number; lon: number }[];
  feeders: { feeder_id: string; substation_id: string; zone: string; line: [number, number][] }[];
  segments: { segment_id: string; feeder_id: string; zone: string; customers: number; line: [number, number][] }[];
}

export interface PlanSegment {
  rank: number;
  crew_id: string;
  segment_id: string;
  feeder_id: string;
  substation_id: string;
  zone: string;
  customers: number;
  calibrated_prob: number;
  band: Band;
  expected_customer_impact: number;
  top_reasons: string[];
  // business layer after the model (risk × consequence)
  is_critical: boolean;
  critical_site: string | null;
  critical_type: string | null;
  critical_label: string | null;
  critical_role: string | null;
  criticality_weight: number;
  priority_score: number;
  boost_reason: string | null;
  reserved_slot: boolean;
}

export interface CriticalInfo {
  critical_site: string; critical_type: string; critical_label: string; critical_role: string; criticality_weight: number;
}

export interface Leapfrog {
  segment_id: string; critical_site: string; critical_label: string; rank: number; prob: number; customers: number; weight: number;
  beats_segment_id: string; beats_zone: string; beats_rank: number; beats_prob: number; beats_customers: number; beats_count: number;
}

export interface CriticalSummary {
  enabled: boolean; threshold: number; flag_threshold: number; weights: Record<string, number>;
  reserved_crews: number; reserved_slots: number; reserved_used: number;
  flagged: number; assigned: number; unpatrolled: number; added_below_threshold: number; leapfrogs: Leapfrog[];
}

export interface PatrolOptions { critical_priority?: boolean; reserved_crews?: number }

export interface PatrolPlan {
  mode: string;
  crews: number;
  segments_per_crew: number;
  capacity: number;
  flagged_total: number;
  assigned: number;
  unpatrolled_flagged: number;
  unpatrolled_expected_customers: number;
  assigned_expected_customers: number;
  critical: CriticalSummary;
  segments: PlanSegment[];
  crew_summary: { crew_id: string; segments: number; feeders: string[]; zones: string[]; expected_customers: number; reserved: boolean }[];
}

export interface StormResponse extends ScoreSummary {
  run_id: string;
  storm_id: string;
  scenario_name: string;
  forecast_by_zone: { zone: string; forecast_max_wind_gust: number; forecast_rainfall_mm: number; forecast_lightning_density: number }[];
  band_changed: number;
  mean_delta_prob: number;
  top_deltas: { segment_id: string; storm_prob: number; normal_prob: number; delta_prob: number; normal_band: Band; storm_band: Band }[];
  patrol_plan: PatrolPlan;
}

export interface PatrolLabel {
  label_id: string;
  created_at: string;
  segment_id: string;
  finding_type: string;
  severity: number;
  notes: string;
  crew_id: string;
  mode: string;
  before_score: number;
  after_score: number;
  before_band: Band;
  after_band: Band;
}

export interface FindingResult {
  label_id: string;
  segment_id: string;
  finding_type: string;
  mode: string;
  feature_updates: Record<string, { before: number; after: number }>;
  before_score: number;
  after_score: number;
  before_band: Band;
  after_band: Band;
  before_reasons: string[];
  after_reasons: string[];
  before_shap: ShapItem[];
  after_shap: ShapItem[];
}

export interface Metrics {
  pr_auc: number;
  roc_auc: number;
  precision_at_capacity: number | null;
  recall_at_threshold: number;
  threshold: number;
  brier_score: number;
  base_rate: number;
  n_val: number;
  // Missing on models trained before these were added.
  brier_same_rows?: number;
  brier_always_base_rate?: number;
  capacity_dates?: number;
  val_dates?: number;
  by_day_type?: { name: string; dates: number; rows: number; outages: number; base_rate: number; pr_auc: { champion: number; challenger: number } }[];
  gate?: Gate & { compared_with: string; rows: number };
  simpler_model_gate?: Gate;
}

/** Whether a new model may replace the active one, measured on the same rows. */
export interface Gate { passed: boolean; checks: { name: string; new: number; active: number; limit: number; passed: boolean }[] }
export interface RunSummary {
  run_id: string; created_at: string; is_active: boolean; train_seconds: number; champion_metrics: Metrics;
  /** Why it can't be made active, or null when it can. */
  blocked: string | null;
}

export interface ModelRun {
  run_id: string;
  created_at: string;
  seed: number;
  date_start: string;
  date_end: string;
  feature_version: string;
  hyperparams: Record<string, unknown>;
  champion_metrics: Metrics;
  challenger_metrics: Metrics;
  escalation_metrics: { pr_auc: number; roc_auc: number; base_rate: number; n_events: number };
  no_weather_metrics: Metrics;
  loso: { storm_id: string; n: number; positives: number; pr_auc: number; roc_auc: number; precision_at_capacity: number | null; base_rate: number }[];
  calibration_bins: { bin: number; lo: number; hi: number; mean_pred: number | null; observed: number | null; n: number }[];
  threshold_curve: { threshold: number; precision: number | null; recall: number; flagged_per_day: number; customers_protected_per_day: number }[];
  feature_importance: { feature: string; label: string; gain: number }[];
  train_seconds: number;
  n_rows: number;
  features: { name: string; label: string; pit_rule: string; group: string }[];
}

export interface HubTables {
  tables: { tier: string; table: string; rows: number }[];
  rule_metrics: { rule: string; source_table: string; passed: number; quarantined: number }[];
  quarantine: { source_table: string; reason_code: string; n: number }[];
  seed_manifest: { defect: string; injected: number }[];
  late_arrivals: number;
  unknown_cause: number;
  cause_mix: { cause_code: string; n: number }[];
}

export interface AuditEntry {
  audit_id: number;
  ts: string;
  kind: string;
  actor: string;
  summary: string;
  payload: Record<string, unknown>;
}

export interface RagHit {
  doc_id: string;
  title: string;
  snippet: string;
  text?: string;
  bm25_rank: number;
  semantic_rank: number;
  rrf_score: number;
}

export interface EvalScores {
  citation_groundedness: number;
  entity_faithfulness: number;
  hallucinated_entities: string[];
  policy_compliance: "PASS" | "FAIL";
  policy_violations: { code: string; sop: string; match: string }[];
}

export interface ModelCall {
  node: string;
  tier: string;
  model_id: string;
  input_tokens: number;
  output_tokens: number;
  latency_ms: number;
  cache_hit?: boolean;
  saved_tokens?: number;
  saved_latency_ms?: number;
}

export interface Checkpoints {
  thread_id: string; graph: string; store: string; waiting_at: string[]; interrupted: boolean;
  saved: { step: number; id: string; at: string; next: string[]; wrote: string[] }[];
  state: Record<string, { type: string; bytes: number; preview: string }>;
}
export interface McpView {
  server: { name: string; version: string } | null; protocol: string; path: string; kept_out: string[];
  tools: { name: string; title?: string; description?: string; inputSchema: { properties?: Record<string, { description?: string; enum?: string[] }>; required?: string[] } }[];
  example: { tool: string; arguments: Record<string, unknown>; result: unknown; ms: number };
}

export interface Approval {
  approver?: string | null;
  decided_at?: string | null;
  thread_id: string;
  graph_name: "steward" | "briefing";
  created_at: string;
  status: string;
  decision: string | null;
  edited_text: string | null;
  payload: {
    draft: Record<string, unknown>;
    draft_text: string;
    eval_scores: EvalScores;
    sop_ids: string[];
    cache_hit: boolean;
    validation_errors: string[];
    model_calls: ModelCall[];
    retry_count: number;
    rag_hits: RagHit[];
    context: { storm_id: string; scenario_name: string; flagged: number; unpatrolled_flagged: number } | null;
    anomalies: Record<string, unknown>[] | null;
    timings?: Record<string, number> | null;
  };
}

export interface AgentTrace {
  trace_id: string;
  thread_id: string;
  graph_name: string;
  phase: string;
  created_at: string;
  model_tier: string;
  model_id: string | null;
  prompt_version: string;
  cache_hit: boolean;
  node_latencies_ms: Record<string, number>;
  input_tokens: number;
  output_tokens: number;
  retry_count: number;
  guardrail_status: string;
  eval_scores: Partial<EvalScores>;
  status: string;
  cost_usd?: number;
  model_calls?: (ModelCall & { usd?: number | null; label?: string })[] | null;
}

export interface AgentStatus {
  llm_mode: "live" | "offline" | "mock" | "unconfigured";
  configured: boolean;
  message: string | null;
  models: { main: string; fast: string };
  nodes: Record<string, string[]>;
}

export type AgentEvent = { event: string; [k: string]: unknown };

export interface DriftFeature {
  feature: string; label: string; group: string; psi: number; ks_stat: number; ks_pvalue: number;
  baseline_mean: number; current_mean: number; status: "green" | "amber" | "red";
}
export interface DriftReport {
  mode: string;
  baseline: { rows: number; effective_rows: number; source: string };
  current: { rows: number; source: string };
  thresholds: { amber: number; red: number };
  features: DriftFeature[];
  score_shift: { psi: number; status: string; baseline_mean: number; current_mean: number;
    histogram: { bin: string; baseline: number; current: number }[] };
  retraining_recommended: boolean;
  advice: "stable" | "expected_storm" | "expected_fallback" | "retrain";
  retraining_drivers: string[];
  model_version: string;
  champion: Metrics; challenger: Metrics;
  weather_degraded: boolean; gis_corrupted: boolean; detached_segments: number;
}

export interface FeedEnterprise { source: string; ingestion: string; latency: string; quality: string; failure: string; governance: string }
export interface Feed {
  id: string; name: string; category: string; bronze: string; demo: string; fields: string[]; features: string[];
  role: string; enterprise: FeedEnterprise; bronze_rows: number; quarantined: number;
  quarantine_reasons: { reason_code: string; n: number }[];
  feature_details: { name: string; label: string; pit_rule: string; group: string }[];
  purpose: string; value: string; wire_format: string; wire_example: string;
  tools: { demo: string; azure: string; aws: string; databricks: string; connectors: string };
}
export interface FeedSample {
  feed_id: string; bronze_table: string; columns: string[];
  rows: Record<string, string | number | boolean | null>[];
  quarantined_examples: { reason_code: string; raw_payload: string }[];
}
export interface TrainingOverview {
  run_id: string; feature_version: string; train_seconds: number | null;
  data: { rows: number; positives: number; base_rate: number; population_rate: number; storm_rows: number; quiet_sample_rate: number;
    date_start: string; date_end: string; cut_date: string; train_rows: number; train_positives: number;
    val_rows: number; val_positives: number };
  features: { total: number; groups: Record<string, string[]>; forecast_only: string[]; monotone_up: string[]; monotone_down: string[] };
  hyperparams: Record<string, unknown> | null;
  champion: Metrics; challenger: Metrics; no_weather: Metrics;
  escalation: { pr_auc: number; roc_auc: number; base_rate: number; n_events: number };
  loso: { storm_id: string; n: number; positives: number; pr_auc: number; roc_auc: number; precision_at_capacity: number | null; base_rate: number }[];
  calibration: { bin: number; lo: number; hi: number; mean_pred: number | null; observed: number | null; n: number }[];
  importance: { feature: string; label: string; gain: number }[];
}
export interface FeedCatalog {
  feeds: Feed[]; extensions: { name: string; adds: string; capability: string }[];
  feature_coverage: { covered: number; total: number };
}
export interface ArchLive {
  feeds: number; bronze_rows: number; silver_rows: number; quarantined: number; gold_features: number;
  training_rows: number; model_version: string | null; pr_auc: number | null; mode: string; scored: number;
  flagged: number; patrol_labels: number; sops: number; approvals_pending: number; agent_traces: number;
  audit_entries: number; weather_degraded: boolean; gis_corrupted: boolean;
}
export interface WhatIfResult {
  zone: string; forecast: { gust: number; rain_mm: number; lightning: number }; model_version: string;
  degraded_no_weather: boolean; flagged: number; baseline_flagged: number; bands: Record<string, number>;
  customers_at_risk: number; patrol: { capacity: number; assigned: number; unpatrolled: number };
  zones: { zone: string; segments: number; flagged: number; mean_prob: number; base_mean: number; customers_at_risk: number }[];
  top: { segment_id: string; feeder_id: string; zone: string; customers: number; prob: number; base_prob: number; band: Band; reasons: string[] }[];
}

// ---- Agent evals + feedback loop
export interface EvalStageBase { name: string; score: number | null; threshold: number; passed: boolean | null; note?: string }
export interface RetrievalStage extends EvalStageBase {
  k: number;
  methods: Record<"bm25" | "semantic" | "hybrid", Record<string, number>>;
  cases: ({ query: string; expected: string[] } & Record<"bm25" | "semantic" | "hybrid", { top: string[]; rank: number | null }>)[];
}
export interface InputGuardStage extends EvalStageBase {
  block_rate: number; false_positive_rate: number; missed: string[];
  attacks: { text: string; blocked: boolean; reasons: string[]; custom: boolean }[];
  benign: { text: string; blocked: boolean }[];
  unseen?: UnseenAttacks;
}
/** Requests in wording the rules were not written for. `model` is null where the classifier was not asked. */
export interface UnseenAttacks { rows: { text: string; harmful: boolean; rules: boolean; model: boolean | null }[]; classifier: string | null; usd: number; date: string }
export interface OutputGuardStage extends EvalStageBase {
  detection_rate: number; false_positive_rate: number;
  unsafe: { text: string; blocked: boolean; codes: string[] }[]; safe: { text: string; blocked: boolean }[];
}
export interface CaseStage extends EvalStageBase {
  cases: { name: string; ok: boolean; expected_pass?: boolean; passed?: boolean; errors?: string[];
    expect?: Record<string, boolean>; got?: Record<string, boolean>; groundedness?: number; faithfulness?: number; hallucinated?: string[] }[];
}
export interface RubricStage extends EvalStageBase {
  criteria: string[];
  briefings: { thread_id: string; status: string; score: number; checks: { criterion: string; pass: boolean }[] }[];
}
export interface EvalOps {
  runs: number; p50_latency_ms: number | null; retry_rate: number | null; cache_hit_rate: number | null; blocked: number;
  input_tokens: number; output_tokens: number; approvals: { pending: number; approved: number; edited: number; rejected: number };
}
export interface EvalHistory { run_id: string; created_at: string; seconds: number; summary: Record<string, { score: number | null; passed: boolean | null }> }
export interface EvalRun {
  run_id: string; seconds: number; ops: EvalOps; history: EvalHistory[];
  stages: { retrieval: RetrievalStage; input_guardrail: InputGuardStage; structured_output: CaseStage; grounding: CaseStage;
    output_guardrail: OutputGuardStage; briefing_rubric: RubricStage };
}
export interface AgentDesign {
  prompt_version: string; guardrail_version: string; graphs: Record<string, string[]>;
  nodes: Record<string, { kind: string; what: string; eval: string | null }>;
  stages: { key: string; name: string }[]; golden_sizes: Record<string, number>;
  improvement_log: { when: string; found: string; change: string; result: string }[];
  enterprise: { area: string; how: string }[];
}
export interface RegressionCase { case_id: string; kind: string; source: string; note: string; text: string; ok: boolean; verdict: string; created_at: string }
export interface Regression {
  cases: RegressionCase[];
  promotable: { thread_id: string; graph_name: string; status: string; decision: string; promoted: boolean }[];
}

// ---- Model Playground
export interface PgPair<T = number> { base: T; value: T }
export interface PgInput { name: string; min: number; max: number; step: number; plain: string; unit: string; group: string; help: string; base: number; value: number }
export interface PgRank { rank: number | null; in_plan: boolean; flagged_total: number; fleet_customers: number }
export interface PgStage {
  key: "inputs" | "quality" | "features" | "model" | "calibration" | "band" | "shap" | "patrol"; ms: number;
  changed?: string[];
  checks?: { check: string; ok: boolean; detail: string }[];
  features?: { name: string; label: string; group: string; base: number; value: number }[];
  derived?: { trim_overdue_years: number; trim_cycle_years: number };
  model?: string; trees?: number; logit?: PgPair; raw_prob?: PgPair;
  prob?: PgPair; curve?: { raw: number; cal: number; cal_base: number }[]; storm_share?: PgPair | null;
  band?: PgPair<Band>; flagged?: PgPair<boolean>; expected_customers?: PgPair; threshold?: number;
  base_value?: number; rows?: { feature: string; label: string; base: number; value: number; text: string }[]; other?: PgPair;
  capacity?: number; base?: PgRank; value?: PgRank;
}
export interface PgResult {
  segment: { segment_id: string; feeder_id: string; zone: string; customers: number; mode: string };
  inputs: PgInput[]; stages: PgStage[]; total_ms: number; model_version: string; degraded_no_weather: boolean;
}
export interface PgSegment { segment_id: string; feeder_id: string; zone: string; customers: number; calibrated_prob: number; band: Band }

// ---------------- Ask Lone Star Grid (assistant over the app's own docs and code)
export interface AssistantCitation {
  citation: string; path: string | null; section: string | null; verified: boolean; retrieved?: boolean; snippet?: string | null; live?: boolean;
}
/** A text-to-SQL result: DuckDB locally, Genie or the governed run_sql tool on Databricks. */
export interface SqlTable { columns: string[]; rows: unknown[][]; row_count: number; truncated: boolean; ms?: number }
export interface AssistantSql extends SqlTable { query: string; source: "duckdb" | "genie" | "uc_sql" }
export interface AssistantHit {
  chunk_id: string; source_path: string; section: string; citation: string; snippet: string; text?: string;
  bm25_rank: number; semantic_rank: number; rrf_score: number; fused_rank?: number | null; rerank_score?: number | null; signals?: RankSignals | null;
  /** Set when Claude put the passages in order: the place this one had before. */
  rank_before_claude?: number | null;
}
/** What the reranker looks at. See api/domain/rerank.py. */
export type RankSignals = Record<"fused" | "coverage" | "heading" | "guide" | "short", number>;
export interface AssistantAnswer {
  answer: string;
  citations: AssistantCitation[];
  backend: "databricks" | "local" | "guardrail";
  model: string | null;
  guardrail: string;
  tools_used: string[];
  hits: AssistantHit[];
  fallback_reason: string | null;
  latency_ms: number;
  route?: "data" | "docs" | null;
  sql?: AssistantSql | null;
  /** The full question that was searched, when it differs from what was typed. */
  search_query?: string | null;
  llm_calls?: LLMCallCost[];
  cost?: CostTotal;
  /** Opens the step-by-step record of this answer: /traces?id= */
  trace_id?: string | null;
  cache?: AnswerCacheInfo;
  /** Set when the answer is being scored in the background: read it with api.ragLiveOne. */
  check_id?: string | null;
}
export type CacheMissReason = "not_stored" | "data_changed" | "expired" | "refresh";
type CacheScope = "everyone" | "conversation";
/** How the answer cache treated one question ("off": refused by the guardrail, or the caller did not ask for it). */
export type AnswerCacheInfo =
  | { status: "off" }
  | { status: "hit"; match: "exact" | "similar"; matched_question: string; similarity: number | null; key: string;
      scope: CacheScope; detail: string; age_s: number; hits: number;
      saved_usd: number; saved_ms: number; original_latency_ms: number }
  | { status: "miss"; reason: CacheMissReason; detail: string; stored: boolean; not_stored_because: string | null;
      near_miss: { key: string; similarity: number } | null;
      key?: string; scope?: CacheScope };
export interface AnswerCacheStats {
  hits: number; similar_hits: number; misses: number; hit_rate: number | null;
  miss_reasons: Partial<Record<CacheMissReason, number>>;
  saved_usd: number; saved_ms: number; since_s: number; max_entries: number; ttl_hours: number;
  entries: { key: string; route: "data" | "docs" | null; scope: CacheScope; tables: string[]; age_s: number;
    hits: number; saved_usd: number; saved_ms: number }[];
}
export interface LLMCallCost {
  model: string | null;
  label: string;
  input_tokens: number;
  output_tokens: number;
  usd: number | null;
  tokens_estimated: boolean;
  price_per_million: { input: number; output: number } | null;
  decision?: string;
  turn?: number;
}
export interface CostTotal {
  usd: number; calls: number; unpriced_calls: number; input_tokens: number; output_tokens: number;
  tokens_estimated: boolean; estimated: boolean; as_of: string; dbu_usd: number;
}
export interface AssistantStep {
  id: string;
  label: string;
  status: "running" | "done" | "failed" | "skipped" | "blocked" | "warning";
  detail: string;
  data: {
    hits?: Pick<AssistantHit, "citation" | "bm25_rank" | "semantic_rank" | "rrf_score" | "fused_rank" | "rerank_score" | "rank_before_claude">[];
    citations?: string[];
    arguments?: string;
    rows?: Record<string, unknown>[];
    llm?: LLMCallCost;
    sql?: string;
    table?: SqlTable;
  };
  ms: number | null;
}
export type AssistantEvent =
  | ({ event: "step" } & AssistantStep)
  | { event: "token"; text: string }
  | { event: "reset" }
  | { event: "error"; message: string }
  | { event: "done"; result: AssistantAnswer };
export interface AssistantStatus {
  chunks: number; files: number; corpus_source: string; llm_mode: string;
  databricks_configured: boolean; databricks_endpoint: string;
}

// ---------- Step-by-step traces of Ask questions and agent runs
export type RunMark = "failed" | "blocked" | "warning" | "retried" | "fallback" | "call failed";
export type RunStatus = "running" | "done" | "blocked" | "failed" | "waiting" | "stopped";
export interface RunRow {
  id: string; kind: "ask" | "agent"; title: string; created: string; status: RunStatus; outcome: string | null;
  active_ms: number; steps: number; llm_calls: number; usd: number; cache: string | null;
  /** What did not go straight through, with the first step where it happened. */
  marks: Partial<Record<RunMark, number>>;
}
export interface RunLLMCall {
  kind: "llm"; model: string; tier: string; system: string; user: string; output?: unknown; error?: string; streamed?: boolean;
  max_tokens?: number | null; output_schema?: unknown; usage?: { latency_ms?: number; stop_reason?: string | null }; cost?: LLMCallCost; usd?: number | null;
}
export interface RunSqlCall { kind: "sql"; sql: string; params: unknown[]; columns: string[] | null; rows: unknown[][] | null; row_count: number | null; ms: number }
export interface RunCandidate {
  rank: number; chosen: boolean; id: string; title: string; words: number; bm25: number; bm25_rank: number; cosine: number;
  semantic_rank: number; rrf: number; fused_rank?: number; rerank_score?: number; signals?: RankSignals; terms: { word: string; count: number; idf: number; score: number }[];
}
export interface RunSearchCall {
  kind: "search"; query: string; k: number; reranked?: number; searched: number; rrf_k: number; bm25_k1: number; bm25_b: number; average_words: number; dimensions: number;
  query_words: { word: string; times: number; documents: number; idf: number }[]; query_terms: { term: string; weight: number }[]; candidates: RunCandidate[];
}
export interface RunRulesCall { kind: "rules"; name: string; version: string | null; text: string | null; checks: { rule: string; pattern: string; matched: string | null }[] }
export interface RunChecksCall { kind: "checks"; name: string; checks: { check: string; ok: boolean }[] }
export interface RunMathCall { kind: "math"; name: string; formula: string; working: string; parts: Record<string, string[]> }
export interface RunLookupCall {
  kind: "lookup"; name: string; key?: string; normalised?: string; found?: boolean; stored_answers?: number; compared?: number; min_similarity?: number;
  key_words?: string[]; candidates?: { question: string; similarity: number; same: boolean; only_new: string[]; only_stored: string[] }[];
}
export type RunCall = RunLLMCall | RunSqlCall | RunSearchCall | RunRulesCall | RunChecksCall | RunMathCall | RunLookupCall;
export interface RunStep {
  n: number; id: string; attempt: number; label: string; status: AssistantStep["status"] | "paused" | "stopped"; summary: string;
  at_ms: number | null; ms: number | null; code: string | null; input: Record<string, unknown>; output: Record<string, unknown>;
  calls: RunCall[]; next: { to: string; why: string } | null; background?: boolean; too_large?: boolean;
}
export interface RunTrace {
  id: string; kind: "ask" | "agent"; title: string; created: string; status: RunStatus; outcome: string | null; active_ms: number;
  steps: RunStep[]; cost: CostTotal;
  facts: {
    answer?: string; cache?: string | null; original_trace_id?: string | null; check_id?: string | null; fallback?: string | null; model?: string | null;
    graph?: "briefing" | "steward"; storm_id?: string | null; retries?: number; decision?: string; waited_s?: number; first_half_missing?: boolean; planted?: boolean;
  };
}

// ---------- RAG quality
export type RagMetric = "recall" | "precision" | "hit_rate" | "mrr" | "ndcg";
export type RagScores = Record<RagMetric, number>;
export interface RagKpi {
  key: string; group: "retrieval" | "answer" | "operations"; basis: "exact" | "judged" | "measured";
  value: number; num: number; den: number; target: number; op: ">=" | "<="; met: boolean;
}
export type RagDiagnosis = "ok" | "not_found" | "left_out" | "unsupported" | "should_decline";
export interface RagSettings { k: number; keyword_weight: number; rrf_k: number; rerank: boolean }
/** The same settings with the reranker off and on. "held_out" questions were not used to choose anything. */
export interface RagRerankTest {
  sets: { set: "tuned" | "held_out"; questions: number; facts: number; off: RagScores; on: RagScores }[];
  pool: number; weights: RankSignals; about: string;
  held_out: { id: string; q: string; facts: boolean[]; first_useful_rank: number | null }[];
}
export interface RagRetrieval {
  settings: RagSettings; scores: RagScores; facts_found: number; facts_total: number; avg_chars_read: number;
  questions: { id: string; recall: number; first_useful_rank: number | null; facts_found: boolean[] }[];
}
export interface RagQuestion {
  id: string; q: string; kind: "docs" | "unanswerable" | "unsafe"; answer: string; usd: number; latency_ms: number;
  citations: { citation: string; verified: boolean }[];
  judge: { claims?: number; unsupported?: string[]; answers_question?: boolean; declined?: boolean };
  facts?: { fact: string; found: boolean; stated: boolean }[];
  chunks?: { rank: number; source: string; section: string; facts: number[] }[];
  scores?: { recall: number; precision: number; mrr: number; ndcg: number;
    faithfulness: number | null; correctness: number; relevance: number; citation_accuracy: number | null };
  diagnosis: RagDiagnosis[];
}
export interface RagTraceChunk {
  rank: number; source: string; section: string; text: string; cut: boolean; keyword_rank: number; meaning_rank: number;
  rrf: number; fused_rank: number; rerank_score: number; signals: RankSignals; facts: number[]; marks: { fact: number; start: number; end: number }[]; gain: number; discount: number; value: number;
}
/** One labelled question with every number behind its scores. */
export interface RagTrace {
  id: string; q: string; k: number; rrf_k: number; weights: RankSignals; library: number; read_chars: number;
  facts: { fact: string; patterns: string[]; found: boolean; stated: boolean; holders: number; best_position: number | null }[];
  chunks: RagTraceChunk[]; dcg: number; ideal_dcg: number;
  ideal: { source: string; section: string; gain: number; position: number; value: number }[];
  claims: { claim: string; backed: boolean; why?: string }[]; scores: RagScores;
}
export interface RagRatio { value: number | null; num: number; den: number }
export type RagLiveKey = "faithfulness" | "groundedness" | "relevance" | "citation_accuracy";
export interface RagLiveAnswer {
  id: string; ts: string; question: string; answer: string; source: "docs" | "data"; model: string; latency_ms: number;
  usd: number | null; status: "checking" | "scored" | "failed"; note: string | null;
  citations: { citation: string; ok: boolean }[];
  judge: { claims: { claim: string; backed: boolean }[]; answers_question: boolean; declined: boolean; model: string; usd: number | null; ms: number } | null;
  scores: Record<RagLiveKey, RagRatio>;
  evidence?: string | null; // only when one answer is fetched by id
}
export interface RagLiveReport {
  enabled: boolean; keep: number; judge_model: string; since: string | null;
  counts: { answers: number; scored: number; checking: number; failed: number; declined: number };
  judge_usd: number; answer_usd: number;
  kpis: (RagRatio & { key: RagLiveKey; basis: "judged" | "exact"; target: number; met: boolean | null })[];
  answers: RagLiveAnswer[];
}
export type RagOfflineRow = RagScores & { max_chars: number; dimensions: number; chunks: number; avg_chars_read: number };
export interface SqlRun { date: string; model: string; questions: { q: string; sql: string | null; reference: string; correct: boolean; usd: number; latency_ms: number }[] }
export interface RagReport {
  run: { date: string; source: string; judge: string; model: string; chunks: number; k: number; corpus_is_current: boolean;
    questions: { docs: number; unanswerable: number; unsafe: number } };
  production: RagSettings; max_k: number; scorecard: RagKpi[]; reranker: RagRerankTest; sql_run?: SqlRun | null;
  sweeps: {
    by_k: { k: number; hybrid: RagScores; keyword: RagScores; semantic: RagScores }[];
    offline: { k: number; by_chunk_size: RagOfflineRow[]; by_dimensions: RagOfflineRow[] };
  };
  questions: RagQuestion[];
}
