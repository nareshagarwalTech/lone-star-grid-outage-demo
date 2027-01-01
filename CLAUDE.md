# CLAUDE.md — Outage Prediction Demo Rules

## Source of Truth
Read `BUILD_SPEC.md` completely before writing code. Execute milestones **M1 through M8** strictly in order and obey the hard **P0 acceptance gate at M6** before writing any P1 code.

## Non-Negotiable Architecture Rules
1. **No simulated scores:** Every risk probability must come from the trained LightGBM artifact + post-hoc `IsotonicRegression` calibrator, with `shap.TreeExplainer` run directly on the LightGBM booster. Never wrap the booster in `CalibratedClassifierCV` for SHAP.
2. **Claude API models & routing (P1):** Route complex synthesis/briefing/steward nodes to `CLAUDE_MODEL` (default `claude-sonnet-5-5`) and fast guardrail/triage checks to `CLAUDE_FAST_MODEL` (default `claude-haiku-5-5`). Read both from environment variables so model IDs can be swapped without code edits. NEVER pass `temperature`, `top_p`, or `top_k` to `claude-sonnet-5-5` (returns HTTP 400).
3. **Real LangGraph HITL (P1):** Use `langgraph` `StateGraph` + `langgraph-checkpoint-sqlite` (`SqliteSaver` backed by `data/langgraph_checkpoints.db`) with native `interrupt()` and `Command(resume=...)`. Keep the `interrupt()` node completely free of database writes (LangGraph re-runs that node from line 1 on resume); execute approved writes in the downstream commit node.
4. **Zero-PyTorch Hybrid RAG (P1):** Implement Hybrid RAG exclusively with `rank-bm25` + scikit-learn `TfidfVectorizer`/`TruncatedSVD` + Reciprocal Rank Fusion (RRF). NEVER install PyTorch or `sentence-transformers`.
5. **Next.js & DuckDB stability:**
   - Proxy `/api/:path*` server-side via `web/next.config.ts` rewrites to `${process.env.API_BASE_URL || "http://127.0.0.1:8000"}/api/:path*`. `web/lib/api.ts` must call relative `/api/*` paths only.
   - Load Leaflet maps via `next/dynamic(..., { ssr: false })` so `npm run build` passes cleanly on Vercel.
   - Serialize all DuckDB writes and rebuilds behind a single `threading.Lock` in `api/domain/db.py`, and auto-bootstrap (`seed -> hub rebuild -> train -> normal score`) on FastAPI startup if `data/hub.duckdb` or the active model artifact is missing.
6. **Training compute budget:** Keep `gold_training_set` to ~45,000–75,000 rows (all outage/storm segment-days + 15% stratified quiet segment-days, or 3-day cadence) so full training + 3-fold Leave-One-Storm-Out backtesting finishes in under 25 seconds and under 512 MB RAM.
7. **Fictional branding only:** Utility name is strictly `Lone Star Grid — Demo Utility`. Every screen must display the visible banner: `Synthetic demo data — fictional utility. Not an EY or Eversource system.` Never add real utility, client, EY, or Eversource data, branding, logos, or screenshots.
8. **Secrets hygiene:** Keep `ANTHROPIC_API_KEY` and `LANGSMITH_API_KEY` strictly server-side in `api/`. Never commit `.env` or expose keys to `web/`.

## Verification Commands (Run After Every Milestone)
- Backend tests: `cd api && pytest -q`
- Frontend build check: `cd web && npm run build`
- Report concise pass/fail evidence after every milestone before advancing. Stop after M6 for P0 review before starting M7.

## Interface: Standard UI

Every screen follows the Standard UI design system. Use the `standard-ui` skill for any interface work.

- Colours, radii, shadows and type sizes come from tokens: `bg-card`, `text-muted-foreground`, `border-border`,
  `var(--primary)`. Never a raw colour or a Tailwind palette class such as `bg-blue-600`.
- `web/standard-ui/` is a copy of https://github.com/nareshagarwalTech/standard-ui. Do not edit it: change the design
  there and run its `scripts/sync.mjs`.
- The page is light. The sidebar, the architecture stage, the walkthrough player and the Ask header are dark surfaces: their root element carries `class="dark"`, and everything inside uses the same token names.
- The risk scale on the map (`BAND_COLORS[...].hex`) is data drawn on a canvas, so it stays as hex values.
- `npm --prefix web run lint` lists anything that is not a token. Keep it at 0 errors.
