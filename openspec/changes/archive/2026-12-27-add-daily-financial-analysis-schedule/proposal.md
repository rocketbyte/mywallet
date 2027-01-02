# add-daily-financial-analysis-schedule

## Why
We have transactions, balances, and budgets but no daily wrap-up that tells the user "here's what yesterday cost you, here's where it lands you against this month's plan, here's what you should change." We want a once-a-day, per-tenant analysis that runs at 04:00 (tenant time), reads **yesterday's** transactions plus the current balance and current-month budget (including how many days remain in that period), produces a structured report with a short and a long summary plus actionable suggestions, and persists the result. The short summary is what the dashboard's existing SUGGESTIONS cell renders; tapping a cell opens the full summary on a detail screen. Each day's run also reads the recent history of short summaries as compact context, so the AI can spot multi-day patterns without us re-feeding raw transaction history — keeping token cost low and quality higher.

Running on a Temporal Schedule keeps cost ~zero (self-hosted Temporal + LiteLLM → local Ollama model) and obeys the architecture rule that all orchestration goes through Temporal.

## What changes
- `transaction-analysis`: ADDED — new capability. Defines the `TransactionAnalysis` entity (collection `transaction_analyses`) with both `summary` (short) and `fullSummary` (long) fields, the daily Temporal-scheduled workflow, the history-as-context input, and the read-side API (`GET /api/analyses`, `GET /api/analyses/latest`, `GET /api/analyses/:id`).
- `pipeline-config`: MODIFIED — adds the new pipeline step key `analyze_day` so the analysis prompt is editable at runtime through the existing `/api/pipeline/steps` surface.

## Impacted capabilities
- `transaction-analysis` (ADDED)
- `pipeline-config` (MODIFIED)

## Out of scope
- Multi-currency aggregation. v1 assumes one currency per tenant.
- Forecasting. The report is descriptive + tactical, not predictive.
- Emitting alerts from analysis findings. Alerts continue to be budget-threshold driven only; analysis-driven alerts can be added later as a separate change.
- Operator-tunable cron expression per tenant. v1 hardcodes daily 04:00 in the tenant's stored timezone.
- A paid AI fallback. v1 uses LiteLLM pointed at a local Ollama model.
- Backfill of analyses for historical days. Coverage starts at first scheduled run.

## Cross-repo
Paired with `mintly-app/openspec/changes/add-daily-financial-analysis-schedule/`. See `openspec.link.json`. Backend (producer) ships first; the frontend points its existing SUGGESTIONS cell at the new endpoints and adds the detail route.
