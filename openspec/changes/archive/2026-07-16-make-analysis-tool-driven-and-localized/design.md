# Design — make-analysis-tool-driven-and-localized

## 1. Analysis methodology (research grounding)

The prompts and required report content follow published personal-finance
review practice rather than an invented rubric:

- **CFPB — budget creation & spending review** (consumerfinance.gov,
  "Budgeting: How to create a budget and stick with it" and "Assess your
  spending"): track spending against the plan, compare actual leftover money to
  what the budget predicts, and watch for less-frequent expenses (insurance,
  annual fees, seasonal costs) that distort a single month.
- **FINRA — Financial Foundations** (finra.org): a review compares income
  against expenses to derive **net cash flow**; positive = living within means,
  negative = strain that needs action.
- **50/30/20 benchmark** (Elizabeth Warren's rule, per Britannica/UNFCU
  write-ups): needs ≤50%, wants ≤30%, savings/debt ≥20% of take-home income —
  used as a *soft* benchmark for the savings-rate observation, never a hard
  verdict.
- **Daily check-in practice** (CFPB spending-tracker guidance): review
  yesterday's transactions while they are fresh — the goals are catching
  unrecognized or duplicate charges early, keeping category awareness, and
  checking budget pace, not producing a mini monthly report.

Derived required content:

| Daily check-in | Monthly review |
| --- | --- |
| Yesterday's transactions reviewed for anomalies (unrecognized merchant, duplicate, unusually large vs. history) | Net cash flow: income − expenses, stated plainly |
| Day's spending tally by category | Budget variance: actual vs. budget per category, biggest overspends called out |
| Budget pace: % of budget used vs. % of month elapsed / days remaining | Savings rate vs. the ~20% guideline (soft benchmark) |
| Short, habit-forming summary (≤200 chars) + up to 4 suggestions | Fixed vs. variable split and irregular/less-frequent expenses flagged |
| Trend context from prior daily summaries | Month-over-month trend + 2–4 concrete, category-targeted recommendations |

## 2. Tool calling, not (yet) MCP

**Decision: OpenAI-format function calling through the existing LiteLLM
gateway, executed inside the analyze activity. No MCP server.**

Why:
- The gateway already speaks OpenAI-compatible chat; LiteLLM passes `tools` /
  `tool_calls` through to Groq/Gemini/etc. unchanged. Zero new infrastructure
  on the Pi.
- An MCP server would add a long-running process, a client host inside the
  worker, and a transport to secure — for the same observable behavior (the
  model requests data mid-analysis).
- **Escape hatch:** tools are executed through an `AnalysisToolRegistry`
  abstraction (name → handler + JSON schema). Backing that registry with an
  MCP client later is a drop-in swap; nothing in the analyzers or workflows
  would change.

Mechanics:
- `AIGatewayInterface` gains `chatWithTools(request): Promise<ToolChatResult>`
  alongside `extractStructuredData` (which stays for the pipeline steps).
- The loop is bounded: max **6 tool rounds** per analysis, then the model must
  answer. Every round heartbeats the activity (same 20s cadence as today).
- Tool handlers are **read-only** and **tenant-scoped server-side**: the
  handler closes over the `userId` from the workflow input; the model's
  arguments can select dates/categories/limits, never the tenant.
- Tool calls are recorded (`modelMeta.toolCalls: [{ name, args, ms }]`) for
  observability and prompt debugging.

Toolsets per analyzer (deliberately different):
- **Daily**: `getTransactionsForDay`, `getPriorDailySummaries`,
  `getBudgetSnapshot`, `getMerchantHistory` (last N charges for a merchant —
  powers the anomaly check).
- **Monthly**: `getDailySummariesForMonth`, `getBudgetSnapshot`,
  `getCategoryTotalsForMonth`, `getMonthTotals` (current + prior months).
  **No raw-transaction tool** — this preserves the existing requirement that
  the monthly note derives from daily summaries and pre-aggregated numbers,
  never raw rows, and keeps token discipline.

Fallback: if the active model rejects tool calls (some fallback-chain models
may), the analyzer degrades to the current single-shot path using the
pre-aggregated context — the aggregate step therefore continues to build the
baseline context it builds today. This keeps the Groq → Gemini/Kimi → Ollama
fallback chain fully working.

## 3. Retries and durability (unchanged contract)

- The workflow shape stays aggregate → analyze → persist. The tool loop lives
  entirely inside the analyze **activity**, so `ANALYSIS_RETRY_POLICY`,
  `heartbeatTimeout`, and the failed-status row behavior are untouched.
- A retried activity restarts the tool loop from scratch. That is safe because
  every tool is read-only; there is no partial state to corrupt (persisting
  remains a separate activity).
- The monthly `sourceHash` skip stays — with one addition: **the tenant's
  language and the analyzer/prompt version join the hash inputs**, otherwise a
  user who switches language would keep a stale-language note forever.

## 4. Injectable analyzer strategies

```
FinancialAnalyzerInterface
  readonly kind: 'daily' | 'monthly' | string
  analyze(context: AnalyzerContext): Promise<AnalyzerResult>
```

- `DailyFinancialAnalyzer` and `MonthlyFinancialAnalyzer` implement it; both
  are registered in the tsyringe container under a keyed registry
  (`AnalyzerRegistry.get(kind)`), following the interface-suffix convention.
- Activities resolve the analyzer by kind; workflows keep passing plain
  serializable inputs and never know which strategy runs. A future analyzer
  (weekly, quarterly, category deep-dive) is: implement interface → register →
  seed its prompt step — no workflow or activity edits.
- The analyzer owns prompt rendering, the tool loop, and output validation;
  the activity owns Temporal concerns (heartbeats, timeouts).

## 5. Localization

- `aggregate*Context` reads `User.language` (enum `en`/`es`, default `en`) and
  puts it on the context; the analyzer renders a `{{language}}` directive into
  the prompt ("Write every user-facing field in <language>").
- Deterministic strings that never touch the model — the empty-day result and
  failure placeholders — come from a tiny server-side `en`/`es` catalog in the
  workflows package (the backend has no i18n runtime; two literals per string
  are enough at this scale).
- The persisted analysis row gains a `language` field so the API/client can
  tell what it received (camelCase, per convention).

## 6. Sources

- https://www.consumerfinance.gov/about-us/blog/budgeting-how-to-create-a-budget-and-stick-with-it/
- https://www.consumerfinance.gov/owning-a-home/prepare/assess-your-spending/
- https://www.finra.org/investors/investing/investing-basics/financial-foundations
- https://www.britannica.com/money/what-is-the-50-30-20-rule
- https://www.unfcu.org/financial-wellness/50-30-20-rule/
