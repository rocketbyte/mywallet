# Tasks — raise-production-quality

Do the phases in order. After each one the three builds and the unit tests pass. Change
only what a task names; do not reformat other files.

## 1. Access and data protection
- [x] 1.1 Table-driven test over every registered route: signed out, another tenant, member, owner, administrator. It fails for a route missing from the table
- [x] 1.2 Make every route meet that table, using shared guards instead of checks inside controllers
- [x] 1.3 Gmail linking completes only for the user who started it; credentials are never shown in a page
- [x] 1.4 Encrypt stored email credentials; read older rows and encrypt them on the next write
- [x] 1.5 In production, refuse to start when a required protection setting is missing, naming the setting
- [x] 1.6 Zod schemas for body, query and params on every route; remove the hand-written validators they replace
- [x] 1.7 One error helper and one error shape; internal details stay in the logs under a request id
- [x] 1.8 Log method, route, status, duration and request id; never bodies, query values, email text, merchants or amounts
- [x] 1.9 Rate limits per user after sign-in and per client address before it, correct behind the proxy
- [x] 1.10 Finish open requests on shutdown, then close Temporal and MongoDB
- [x] 1.11 Update dependencies until `npm audit --omit=dev --audit-level=high` reports none; list any that has no fix

## 2. Correct money and dates
- [x] 2.1 Tenant timezone: field, validation, update endpoint, default
- [x] 2.2 One module for days and months in a timezone; replace every server-local and UTC month calculation, cards included
- [x] 2.3 Schedules run in the tenant's timezone and move when it changes
- [x] 2.4 Totals per currency in the shared money module; budgets, alerts, balance and pace use the tenant's currency
- [x] 2.5 New transactions default to the tenant's currency
- [x] 2.6 A bank alert for a card's interest or fee replaces the estimate for that cycle instead of adding to it

## 3. Insights and filters
- [x] 3.1 Pure functions for every formula in design.md, with its worked example and its "cannot be computed" case
- [x] 3.2 Insights service, controller, route and API docs, following the contract in design.md
- [x] 3.3 Existing pace and balance endpoints reuse those functions, so no figure has two formulas
- [x] 3.4 Transaction filters, sorting and totals
- [x] 3.5 `needsReview` on transactions, set at ingestion and cleared when the user edits or confirms
- [x] 3.6 Check the query plan of each list and summary query on 20,000 generated rows; add missing indexes, drop redundant ones

## 4. AI: fewer tokens, better answers
- [x] 4.1 Record tokens in and out per tenant, day, feature and model; fix the analysis figures that store them wrongly
- [x] 4.2 Measure the current token use of the fixed question set with a fake gateway and save it as the baseline
- [x] 4.3 Assistant on the provider's own tool calls, with the text protocol only as a fallback
- [x] 4.4 Stable instructions, shorter history, compact tool results, at most 3 steps
- [x] 4.5 Tools `get_insights` and `get_credit_cards`; `propose_transaction` with its event
- [x] 4.6 Daily token limit for the assistant
- [x] 4.7 One email cleaner for all Gmail paths; rules that decide without a model; trimmed input
- [x] 4.8 Check extracted amount and card digits against the email; mark doubtful results for review
- [x] 4.9 Compute anomalies in code and pass them to the daily analysis; at most 2 calls per analysis
- [x] 4.10 Rewrite the five seeded prompts to match, each shorter than today, and test their variables
- [x] 4.11 `npm run eval:ai`: 20 questions and 20 emails in English and Spanish, scored in code; the unit tests run it with recorded answers

## 5. Code health
- [x] 5.1 ESLint with type-aware rules; fix the errors; `npm run lint` in CI
- [x] 5.2 Remove code nobody calls, after proving it: old activities, unused repositories, unused exports
- [x] 5.3 Merge duplicated helpers: rounding, secret comparison, HTML cleaning, date ranges, amount sign
- [x] 5.4 Split `shared/types.ts` and any file over 400 lines by responsibility, keeping workflow history compatible
- [x] 5.5 Replay test for each workflow this change touches

## 6. Final passes
- [x] 6.1 Review every module against the checklist in design.md; fix what is found, with a test for each bug
- [x] 6.2 Second review by a fresh reader; fix, and record anything out of scope in `follow-ups.md` here
- [x] 6.3 Token use against the baseline, query times and test results in `results.md` here
