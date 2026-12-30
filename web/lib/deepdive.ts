// Learning-mode content: the expert model deep-dive, glossary and data-source guide.
// Numbers come from the seed-42 training run (matches the Model Lab page). Synthetic data only.

export type Block =
  | { p: string }
  | { say: string }
  | { list: string[] }
  | { table: { head: string[]; rows: string[][] } };

export interface DeepSection { id: string; title: string; blocks: Block[]; href?: string; link?: string }

export const GLOSSARY: { group: string; rows: [string, string, string, string][] }[] = [
  {
    group: "Words about the data",
    rows: [
      ["Base rate", "—", "How common outages are before any model: the share of segment-days that really had one.", "4.0%: about 4 in every 100 segment-days."],
      ["Label", "—", "The right answer the model learns from: 1 if an outage happened, 0 if not.", "1 if a sustained outage started on the segment within 72 hours."],
      ["Positive / negative", "—", "A positive is a segment-day that really had an outage; a negative is one that did not.", "2,116 positive rows in the hold-out."],
      ["Class imbalance", "—", "One answer is far more common than the other.", "96 'no' for every 4 'yes'. Always saying 'no' is 96% accurate and useless."],
      ["Feature", "—", "One input the model looks at.", "26 inputs: forecast gust, LiDAR clearance, pole strength, asset age…"],
      ["Leakage", "data leakage", "Training on information you would not have at prediction time. Looks great in testing, fails live.", "Using the wind that actually blew instead of the forecast. Blocked by LeakageError."],
      ["Hold-out / validation", "—", "Data kept aside, never trained on, used for an honest test.", "Last 20% of dates (from 30 Jul 2026), including storm H3."],
      ["LOSO", "Leave-One-Storm-Out", "Train without one storm, test on it, repeat for each storm.", "H1 0.85, H2 0.63, H3 0.82 PR-AUC."],
    ],
  },
  {
    group: "Words about how good the model is",
    rows: [
      ["Threshold", "decision threshold", "Cut-off score above which a segment is flagged.", "0.25 = 'High' band."],
      ["Precision", "—", "Of the segments we flagged, how many really failed. 'When we raise an alarm, how often are we right?'", "64% at 0.25: 64 of 100 flags were real, 36 false alarms."],
      ["Recall", "sensitivity, true positive rate (TPR)", "Of all real outages, how many we flagged. 'How many problems did we catch?'", "59% at 0.25: caught 59 of every 100 outages."],
      ["Precision@96", "precision at K, K = 96", "Take the 96 riskiest segments (12 crews × 8). What share really fail?", "92%, about 88 of 96 (storm days)."],
      ["False positive rate (FPR)", "—", "Of segments with no outage, how many we wrongly flagged.", "Used to draw the ROC curve."],
      ["ROC curve", "Receiver Operating Characteristic", "Recall against false positive rate at every threshold (name comes from WWII radar).", "—"],
      ["ROC-AUC", "Area Under the ROC Curve", "0.5 = coin flip, 1.0 = perfect. Chance a random failing segment outranks a random healthy one.", "0.932."],
      ["PR-AUC", "Area Under the Precision-Recall Curve (average precision, AP)", "How clean the top of the ranking is. Random = the base rate; perfect = 1.0.", "0.651, about 16× random. Challenger 0.563."],
      ["Brier score", "named after G. Brier (1950)", "Average squared gap between predicted probability and what happened. Lower is better.", "0.022 vs 0.038 for always guessing 4%: 42% better."],
      ["Lift", "—", "How many times better than random.", "0.651 / 0.04 ≈ 16×."],
    ],
  },
  {
    group: "Words about the model",
    rows: [
      ["LightGBM", "Light Gradient Boosting Machine", "Hundreds of small decision trees, each fixing the mistakes of the ones before.", "Champion, 350 trees."],
      ["Champion / challenger", "—", "The model in use vs a simpler rival it must keep beating.", "LightGBM vs logistic regression."],
      ["Logistic regression", "—", "A straight-line model that turns a weighted sum into a probability.", "Can't capture 'wind matters more when trees are close'."],
      ["scale_pos_weight", "scale positive-class weight", "Counts each outage example ~9× so the model focuses on the rare class.", "9.06. Inflates raw scores; calibration fixes it."],
      ["Monotone constraint", "—", "Forces risk to only go up (or only down) as a feature grows.", "Worse condition can never lower risk."],
      ["Calibration", "probability calibration", "Adjusting scores so '30%' really means 30 in 100 fail.", "Raw scores average 23%; true rate 4%; calibrated average 4%."],
      ["Isotonic fit", "isotonic = 'same order'", "A never-decreasing mapping from raw score to real probability; keeps the ranking.", "Fitted on the hold-out; a raw 0.80 might map to 0.30."],
      ["Reliability curve", "calibration curve", "Predicted vs observed. On the diagonal = well calibrated.", "Right-hand chart on Model Lab."],
      ["Band", "risk band", "Label from the calibrated probability.", "Low <12%, Medium 12–25%, High 25–45%, Critical ≥45%."],
    ],
  },
  {
    group: "Words about explaining and monitoring",
    rows: [
      ["SHAP", "SHapley Additive exPlanations", "Splits one prediction into how much each feature pushed risk up or down (game theory).", "'LiDAR clearance 4 ft pushed risk up most.'"],
      ["TreeSHAP", "SHAP for tree models", "Fast, exact SHAP for tree models.", "Runs on all 1,200 segments every rescore."],
      ["Drift", "data / model drift", "Today's data, or its link to outcomes, no longer looks like training.", "A storm makes the forecast look very different."],
      ["PSI", "Population Stability Index", "One number for how much a feature's spread of values has shifted.", "<0.1 green, 0.1–0.2 amber, >0.2 red."],
      ["KS test", "Kolmogorov–Smirnov test", "Statistical test of whether two sets of values have the same distribution.", "Shown next to PSI on the Drift page."],
      ["Concept drift", "—", "Same inputs start leading to different outcomes. PSI can't see it; only real outcomes can.", "New pole materials make wind less damaging."],
    ],
  },
];

export const DATA_SOURCES: { feed: string; plain: string; features: string; source: string; access: "Internal" | "Public" | "Mixed"; note: string }[] = [
  { feed: "SCADA / ADMS events", plain: "'Blinks': short interruptions where a recloser trips and recovers. Repeated blinks often mean a branch touching the line or failing equipment.", features: "momentaries 7d / 30d / 90d", source: "Control-room historian, recloser logs", access: "Internal", note: "Operational, security-restricted." },
  { feed: "AMI smart meters", plain: "Meter signals: 'last gasp' messages when power is lost, blink counts, how many meters report.", features: "AMI blink rate, last gasps, coverage", source: "AMI head-end and meter data management", access: "Internal", note: "Customer-level data, privacy-protected." },
  { feed: "OMS outage records", plain: "History of real outages: where, when, cause, customers. Also where the label comes from.", features: "outages 12m, days since last outage, feeder rate, label", source: "Outage Management System", access: "Internal", note: "Public only as totals (EIA-861 SAIDI/SAIFI, state filings, county-level ORNL EAGLE-I). Not usable for segment training." },
  { feed: "Asset registry (EAM)", plain: "What is on the line and its state: age, condition score, overhead or underground, loading.", features: "asset age, condition, overhead, loading %", source: "Enterprise asset management (Maximo, SAP)", access: "Internal", note: "" },
  { feed: "GIS network topology", plain: "Which segment connects to which feeder and substation, and how many customers are behind it. The key joining every feed.", features: "feeder, customers, connectivity check", source: "GIS / utility network model", access: "Internal", note: "Sensitive critical-infrastructure data. Public HIFLD covers transmission, not distribution." },
  { feed: "Vegetation management", plain: "When trees were last trimmed, the trim cycle, and canopy density.", features: "canopy, years since trim, trim overdue", source: "Vegetation work-management system", access: "Mixed", note: "Canopy can be approximated from public USFS/NLCD (30 m); trim history is internal." },
  { feed: "Patrol history & findings", plain: "What crews actually saw: no issue, vegetation, damaged equipment. Feeds back into the model.", features: "days since clean patrol; findings update condition/trim", source: "Mobile field apps", access: "Internal", note: "" },
  { feed: "LiDAR survey", plain: "Laser scans measuring the exact gap between trees and wires.", features: "LiDAR min clearance (2nd most important)", source: "Utility-commissioned flights, satellite analytics vendors", access: "Internal", note: "Paid. Public USGS 3DEP LiDAR is too infrequent and coarse for conductor clearance." },
  { feed: "Line sensors", plain: "Clip-on sensors that hear early warning signs (partial discharge, fault current) before failure.", features: "sensor installed, sensor anomalies 30d", source: "Line-sensor platforms", access: "Internal", note: "" },
  { feed: "Pole inspections", plain: "How much strength each wooden pole has left; below 67% is the usual reject line.", features: "weakest pole strength %", source: "Inspection contractors into the asset system", access: "Internal", note: "" },
  { feed: "Weather forecast (72h)", plain: "Expected gusts, rain and lightning for the next 3 days per zone. The main 'when' signal.", features: "forecast gust, rain, lightning", source: "NOAA / NWS (HRRR, GFS, NDFD); paid vendors", access: "Public", note: "Free from NOAA; vendors add resolution and storm detail." },
  { feed: "Observed weather", plain: "What actually happened. Analysis only, never a model input (not known at prediction time).", features: "soil saturation (day before)", source: "NOAA ASOS / NCEI, utility weather stations", access: "Mixed", note: "Public NOAA plus internal stations. Soil moisture public (NASA SMAP)." },
  { feed: "Storm catalog", plain: "Named storms with start and end dates, used to build the training set and LOSO test.", features: "storm ID (sampling and LOSO only)", source: "Emergency-management log; IEEE 1366 major event days", access: "Internal", note: "Public context: NOAA Storm Events Database." },
];

export const DEEP_SECTIONS: DeepSection[] = [
  {
    id: "sixty", title: "The model in 60 seconds",
    blocks: [
      { p: "Every morning, for each of 1,200 line segments, the model estimates the probability of at least one sustained outage in the next 72 hours. LightGBM on 26 point-in-time features, with monotone constraints and scale_pos_weight for the 4% base rate; a separate isotonic calibrator makes the scores real probabilities; TreeSHAP explains each one. Probability × customers = expected impact; crews patrol the top 96 (12 × 8)." },
      { say: "It's a ranking problem under a capacity constraint, so I optimised and reported the top of the list: PR-AUC and precision at 96, not accuracy. Calibration matters because the score is multiplied by customers, so 0.3 must really mean 30%." },
      { table: { head: ["Item", "Value"], rows: [
        ["Training set", "55,951 segment-days, Mar 2025 – Nov 2026"],
        ["Split", "Train 42,501 rows before 2026-07-30; validation 13,450 rows over 45 dates"],
        ["Storms", "H1, H2 in train; H3 (Sep 2026) only in validation"],
        ["Champion PR-AUC / ROC-AUC", "0.651 / 0.932"],
        ["Challenger PR-AUC / ROC-AUC", "0.563 / 0.932"],
        ["Precision@96 / Recall@0.25", "92% / 59%"],
        ["Brier (climatology)", "0.0220 (0.0380) → skill 0.42"],
        ["scale_pos_weight", "9.06"],
        ["No-weather fallback", "PR-AUC 0.127, ROC-AUC 0.755"],
        ["Escalation model", "PR-AUC 0.536, ROC-AUC 0.940, 40,702 events"],
        ["Train time", "~13 s locally incl. challenger, fallback, 3 LOSO folds"],
      ] } },
    ],
    href: "/model-lab", link: "Model Lab & ROI",
  },
  {
    id: "label", title: "Problem framing and the 72h label",
    blocks: [
      { p: "Unit: one segment-day. Label = 1 if any OMS sustained outage starts on the segment in [t, t+3 days): cs_out[:, t+3] − cs_out[:, t] > 0 (hub.py). Features use only data strictly before t." },
      { list: [
        "Why 72h: matches forecast skill (~3 days) and crew / mutual-aid planning. 24h has too few positives and no lead time; 7 days blurs the signal.",
        "Why binary: the decision is patrol or not. A discrete-time hazard model is the natural upgrade.",
        "Why segment: the unit a crew patrols and a device isolates. Pole is too sparse, feeder too coarse.",
        "Overlapping windows: neighbouring dates share 2 of 3 label days, so split by date and bootstrap by date.",
        "Escalation side model: given a momentary, will a sustained outage follow within 24h? Event-level, own calibrator; scored with event_hour fixed at 14, so it is a what-if.",
      ] },
    ],
  },
  {
    id: "features", title: "Features and point-in-time correctness",
    blocks: [
      { p: "All 26 features live once in features.py with a PIT rule, group and SHAP text template, shared by training and scoring (no train/serve skew)." },
      { list: [
        "The key leakage rule: forecast weather only, never observed. assert_no_leakage raises LeakageError on any obs_* column (tested in tests/test_leakage.py).",
        "Training uses the historical 72h forecast issued on each as-of date, so forecast error is learned.",
        "Future-timestamped Bronze rows are quarantined in Silver with counts, not silently dropped.",
        "Weakness: missing LiDAR / pole data default to 25 ft / 100% ('good'). Add missing-indicator features.",
      ] },
    ],
    href: "/data-feeds", link: "Data Feeds",
  },
  {
    id: "split", title: "Sampling and the leakage-safe split",
    blocks: [
      { list: [
        "Storm windows keep every day (storm start −2 to end). Quiet days: 3-day cadence, all positives, 15% of negatives with weight 1/0.15 ≈ 6.67.",
        "Weights ARE used for metrics, the isotonic fit, threshold curve and drift baseline. They are NOT passed to the LightGBM fit, so raw scores are biased (mean 0.23 vs 0.04); the calibrator absorbs it.",
        "Chronological 80/20 by date. Random K-fold would leak through overlapping labels and slow-moving features.",
        "LOSO drops ±3 days around the held-out storm. LOSO is a storm-generalisation test, not strictly time-forward.",
      ] },
      { table: { head: ["Held-out storm", "Base rate", "PR-AUC", "ROC-AUC", "Precision@96"], rows: [
        ["H1 squall line", "36.9%", "0.850", "0.899", "96%"],
        ["H2 tropical rain", "15.9%", "0.626", "0.877", "70%"],
        ["H3 Gulf system", "29.1%", "0.817", "0.901", "93%"],
      ] } },
      { say: "The model is strongest on wind storms; a rain-dominated storm costs about 25 points of precision at capacity." },
    ],
    href: "/training", link: "How We Train",
  },
  {
    id: "lgbm", title: "Why LightGBM, and the hyperparameters",
    blocks: [
      { p: "Tabular, mixed-scale data full of interactions (gust × canopy × overhead, weak pole × gust). Trees find them without hand-made crosses, need no scaling, train in seconds and have exact TreeSHAP. LightGBM over XGBoost/CatBoost: native 'advanced' monotone constraints, fastest on CPU, no high-cardinality categoricals." },
      { table: { head: ["Parameter", "Value", "Why"], rows: [
        ["n_estimators, learning_rate", "350, 0.04", "Stable regime. No early stopping: the validation set is already used for calibration and reporting."],
        ["num_leaves", "31", "Enough for 3-way interactions."],
        ["min_child_samples", "40", "Stops memorising single storm-days."],
        ["subsample / colsample_bytree", "0.8 / 0.8", "Variance reduction."],
        ["reg_lambda", "1.0", "Mild L2."],
        ["scale_pos_weight", "≈ 9.06", "Focus splits on the rare class; distorts scale, calibrator fixes it."],
        ["monotone_constraints", "15 up, 2 down, 9 free", "Field feedback stays sane, safe out of range, auditable SHAP."],
        ["deterministic, seed", "true, 42", "Same seed → same model, for audit."],
      ] } },
      { list: [
        "Alternatives: discrete-time survival model (best long-term), GNN over feeder topology (hard to explain), per-storm-type models (only 3 storms).",
      ] },
    ],
  },
  {
    id: "calibration", title: "Calibration",
    blocks: [
      { list: [
        "Raw booster is miscalibrated by design: mean raw 0.23 vs true 0.04; Brier 0.093 raw → 0.022 calibrated, on dates the calibrator has not seen.",
        "Isotonic over Platt: fixes any monotone distortion; needs ~1,000+ positives (validation has 2,116).",
        "Not CalibratedClassifierCV: wrapping hides the booster from TreeSHAP. SHAP sums to raw log-odds, not to the probability.",
        "SmoothIsotonic interpolates between plateau midpoints so each map is strictly increasing, and a field finding always moves the probability.",
        "Two maps: all days, and ordinary days only (forecast gust below 40 mph), blended between 35 and 45 mph. With one map, ordinary days expected about 20 outages where 9 happened. PR-AUC is reported on the raw scores (0.6508); on the final probabilities it is 0.691, because the forecast wind now also separates the days.",
        "Brier is cross-fitted: 5 blocks of dates, each calibrated by the other four (0.0220, against 0.0201 on the same rows). Still open: storm days are given too low a chance.",
        "Upper reliability bins are noisy (100–500 rows each, mostly H3).",
      ] },
    ],
  },
  {
    id: "metrics", title: "Metrics, and why PR-AUC beats ROC-AUC at 4%",
    blocks: [
      { p: "ROC's false-positive rate divides by all ~51,000 weighted negatives, so hundreds of false alarms barely move it. Precision divides by what you flagged. Proof: champion and challenger tie on ROC-AUC (0.932) but differ on PR-AUC (0.651 vs 0.563). Random PR-AUC = base rate, so always quote it as lift (~16×)." },
      { p: "The pooled-AUC trap (raise it first): 82% of validation positives come from 5 H3 storm dates. Weather alone separates storm from quiet days." },
      { table: { head: ["Slice", "Base rate", "PR-AUC", "ROC-AUC"], rows: [
        ["All validation (headline)", "4.0%", "0.651", "0.932"],
        ["H3 storm days only", "29.1%", "0.813", "0.899"],
        ["Quiet days only", "0.8%", "0.039", "0.788"],
        ["Mean within-day ROC-AUC (45 dates)", "—", "—", "0.799"],
        ["Forecast gust alone", "4.0%", "0.367", "0.888"],
      ] } },
      { list: [
        "Precision@96 is only computed on full-fleet dates = the 5 H3 storm dates. Saturated: challenger also 92%.",
        "Add with more time: quiet-day Precision@K, date-level bootstrap intervals, customer-weighted recall, ECE and calibration slope.",
      ] },
    ],
    href: "/model-lab", link: "Model Lab & ROI",
  },
  {
    id: "threshold", title: "Threshold selection and ROI",
    blocks: [
      { p: "Two rules: the patrol plan is top-K by expected customer impact (capacity decides, no threshold); bands and alerts use a probability threshold (0.25 = High)." },
      { table: { head: ["Threshold", "Precision", "Recall", "Flagged/day", "Customers on true positives/day"], rows: [
        ["0.10", "40%", "74%", "86", "5,284"],
        ["0.20", "57%", "62%", "51", "4,452"],
        ["0.25", "64%", "59%", "43", "4,224"],
        ["0.35", "74%", "53%", "34", "3,850"],
        ["0.50", "80%", "48%", "28", "3,462"],
      ] } },
      { list: [
        "0.25 sits near the precision/recall crossover and fits within 96-segment capacity on average.",
        "Principled: patrol when p × customers × value per avoided interruption × patrol effectiveness > patrol cost. Only meaningful because p is calibrated.",
        "'Customers protected' is an upper bound: it assumes a patrol prevents the outage.",
      ] },
    ],
  },
  {
    id: "shap", title: "TreeSHAP caveats",
    blocks: [
      { list: [
        "Exact for trees, local accuracy: base + contributions = model output. Top 8 stored; top 3 become plain-English reasons.",
        "Units are raw log-odds, not probability points; base value inflated by scale_pos_weight.",
        "Correlated features split credit (momentaries 7d/30d/90d; trim; canopy and LiDAR). Use grouped SHAP.",
        "Path-dependent (default) vs interventional SHAP: different answers when features correlate.",
        "Not causal. SHAP explains the model, not the grid.",
        "Monotone constraints fix direction but SHAP signs can still flip slightly through interactions.",
        "Model Lab ranks by gain, which is biased; mean |SHAP| on validation is the better global ranking.",
      ] },
    ],
    href: "/playground", link: "Model Playground",
  },
  {
    id: "challenger", title: "Champion vs challenger, and the fallback",
    blocks: [
      { p: "Challenger: StandardScaler + LogisticRegression(C=0.5, class_weight='balanced'), same split and features, own calibrator. Champion wins PR-AUC by +0.088, Brier 17% lower, recall at 25% 0.50 against 0.32; ties on ROC-AUC and Precision@96. The gap lives where interactions matter." },
      { list: [
        "Significance: bootstrap the 45 dates, paired; also compare per LOSO fold.",
        "Promotion rule: win PR-AUC with an interval excluding zero, no loss on calibration or Precision@K, then shadow-score live.",
        "No-weather fallback: LightGBM without forecasts and soil. PR-AUC 0.127; recall@0.25 only 4.5%, so lean on top-K in degraded mode.",
      ] },
    ],
  },
  {
    id: "drift", title: "Drift, PSI and when to retrain",
    blocks: [
      { p: "drift.py compares the current scoring frame with the sample-weighted training baseline: per-feature PSI (10 quantile bins), KS test on a 6,000-row weighted resample, and score PSI. Red > 0.2. Retraining is recommended if any feature is red or score PSI > 0.2." },
      { table: { head: ["Signal", "Means", "Action"], rows: [
        ["Weather PSI red in storm mode", "Expected covariate shift", "Check within training range; no retrain"],
        ["Asset / vegetation PSI red on a normal day", "Real change or pipeline bug", "Investigate data, then retrain"],
        ["Score PSI red, features green", "Model or calibrator issue", "Check calibration on recent labels"],
        ["Realised Precision@96 or Brier falling", "Concept drift (PSI can't see it)", "Retrain; refit calibrator first"],
      ] } },
      { list: [
        "Retrain on a schedule, after every major storm, or on a sustained performance drop. Labels lag 72h.",
        "Limits: one day of 1,200 rows vs an all-season baseline (season/soil look drifted); use a seasonal baseline and chi-squared for binary features.",
      ] },
    ],
    href: "/drift", link: "Drift & Resilience",
  },
  {
    id: "weak", title: "Known weaknesses and limits of synthetic data",
    blocks: [
      { say: "The numbers show the method works. The data comes from a generator I wrote, so the model recovers relationships I put in. On real data I'd expect lower PR-AUC, and the first month would be about data quality and label definition, not modelling." },
      { list: [
        "One storm in validation; 82% of validation positives from 5 dates.",
        "No untouched final period: the validation window makes the calibration and, in cross-fitted blocks, measures it.",
        "Sample weights not passed to the LightGBM fit.",
        "No hyperparameter search (use nested rolling-origin CV).",
        "No confidence intervals; single seed.",
        "Patrol feedback loop: fixing a risk turns it into a 0 label. Record interventions; keep evaluation on untouched segments.",
        "Real data adds messy OMS labels, missing / late feeds, more storm types and spatial correlation.",
      ] },
    ],
  },
];
