# add-monthly-financial-note

## Why
The dashboard's MONTHLY NOTE card (`AiNote` in mintly-app's `MobileDashboard.tsx` and `index.web.tsx`) currently renders a hardcoded sentence. We want it to show a real, AI-written summary of how the **current calendar month** is going: pace against budget, where the money went, and the notable month-over-month shift — one short paragraph.

The daily analysis (`add-daily-financial-analysis-schedule`) already distills each day into a ≤200-char `summary`. The monthly note is the natural rollup of those daily summaries: instead of re-feeding a month of raw transactions to the model, we feed the handful of compact daily summaries plus a single pre-computed numeric block. This is the explicit design constraint — **minimum AI tokens**: the model only ever sees short text it already produced, never raw transaction rows, and the run is skipped entirely on days when nothing changed. Numbers come from a cheap DB aggregation, never from the model.

Running on a Temporal Schedule keeps cost ~zero (self-hosted Temporal + LiteLLM → local Ollama) and obeys the architecture rule that all orchestration goes through Temporal.

## What changes
- `transaction-analysis`: ADDED — a `MonthlyAnalysis` entity (collection `monthly_analyses`, unique on `(userId, year, month)`) holding a single short `note`, a per-tenant Temporal-scheduled rollup workflow that is **registered together with the daily analysis schedule and fires 10 minutes after it** (04:10 vs 04:00) targeting the current month, the "derive from daily summaries, never raw transactions" input contract, the skip-when-unchanged rule, and the read API (`GET /api/analyses/monthly/latest`, `GET /api/analyses/monthly`, `POST /api/analyses/monthly/run`).
- `pipeline-config`: MODIFIED — adds the `analyze_month` step key so the monthly prompt, model, and `maxTokens` are runtime-editable through the existing `/api/pipeline/steps` surface.

## Impacted capabilities
- `transaction-analysis` (ADDED)
- `pipeline-config` (MODIFIED)

## Depends on
- `add-daily-financial-analysis-schedule` — this change builds on the `TransactionAnalysis` daily entity and the `analyze_day` pipeline step. That change MUST be archived (or applied) first; the `pipeline-config` MODIFIED requirement here assumes `analyze_day` already exists and adds `analyze_month` alongside it.

## Out of scope
- A long-form monthly narrative, suggestion list, or per-category AI breakdown. v1 produces exactly one short `note` to keep `maxTokens` tiny. A monthly detail screen can be added later.
- Multi-currency aggregation. v1 assumes one currency per tenant.
- Backfill of notes for historical months. Coverage starts at the first scheduled run.
- Emitting alerts from the monthly note. Alerts remain budget-threshold driven.
- A paid AI fallback. v1 uses LiteLLM pointed at a local Ollama model.

## Cross-repo
Paired with `mintly-app/openspec/changes/add-monthly-financial-note/`. See `openspec.link.json`. Backend (producer) ships first and must have produced at least one monthly note (nightly cycle or `POST /api/analyses/monthly/run`) before the frontend side merges, so the card isn't permanently in its empty state.
