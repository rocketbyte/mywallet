# Budgets — Delta

## MODIFIED Requirements

### Requirement: Current budget endpoint
`GET /api/budgets/current` MUST return the caller's **effective budget** for the current calendar month (server timezone derived from the tenant), resolved by carry-forward:

1. If a budget row exists for the current `(userId, year, month)`, that row is the effective budget and `isCarriedForward` MUST be `false`.
2. Otherwise, if any earlier budget row exists, the most recent one at or before the current month MUST supply the limits, returned as a **derived** payload whose `year`/`month` are the **current** month, whose `id` is the source row's id, and with `isCarriedForward` set to `true`.
3. Only when the user has never set any budget MUST the response be `{ "budget": null }` (HTTP 200, not 404).

In all non-null cases, `spentAmount`/`transactionCount`, `totalSpent`, and `balance` MUST be computed for the **current** month's transactions, independent of which row supplied the limits.

#### Scenario: First-time user with no budget
- **Given** a user who never set a budget
- **When** they call `GET /api/budgets/current`
- **Then** the response is `{ budget: null }` with HTTP 200

#### Scenario: Budget carries forward into a new month
- **Given** the user set a budget for May 2026 (`Food: $500`, total `$3800`) and has no June 2026 row
- **And** the user has `$220` of Food debits in June 2026
- **When** they call `GET /api/budgets/current` in June 2026
- **Then** the response budget has `totalBudget: 3800`, `Food.budget: 500`, `Food.spent: 220`, `year: 2026`, `month: 6`, and `isCarriedForward: true`

#### Scenario: Persisting the current month replaces the carried base
- **Given** June currently shows a carried-forward budget from May
- **When** the user posts a June 2026 budget
- **Then** subsequent `GET /api/budgets/current` calls in June return `isCarriedForward: false` and the June row's limits

### Requirement: Category limits structure
Each budget MUST contain a `categories` array of `{ category, budgetAmount, spentAmount, transactionCount }`. `totalBudget` MUST equal the explicit total cap (`limitAmount`) supplied at upsert when one was provided; otherwise it MUST be the sum of category `budgetAmount`. `totalSpent` MUST be the tenant's total debit spending for the budget's month (covering all categories, including any the user did not explicitly budget, so remaining money is correct). The remaining plan MUST be exposed as `balance = totalBudget − totalSpent` and MUST be recomputed on every read so it stays live; `balance` MAY be negative when the user has overspent.

The serialized payload MUST also expose `year`, `month`, and `isCarriedForward`. For backward compatibility the payload MUST keep `limitAmount` as an alias equal to `totalBudget`.

#### Scenario: Balance reflects remaining plan
- **Given** a budget with `totalBudget: 3800` and `totalSpent: 1240.50`
- **When** the budget is serialized
- **Then** the payload includes `balance: 2559.50`

#### Scenario: Overspent balance goes negative
- **Given** a budget with `totalBudget: 500` and `totalSpent: 530`
- **When** the budget is serialized
- **Then** the payload includes `balance: -30`

### Requirement: Create / upsert
`POST /api/budgets` MUST accept `{ year, month, categories: [{ category, budgetAmount }] }` (a `periodStart` date MAY be sent instead of `year`/`month` for backward compatibility) and MUST upsert the row for that month. The server MUST initialize `spentAmount` and `transactionCount` for each category from existing transactions in that month, and the response MUST include the computed `totalSpent` and `balance`. Persisting the current month MUST make it the new carry-forward base for later months.

#### Scenario: Backfill spent on create
- **Given** the user already has $200 of `Food` transactions in May 2026
- **When** they create a May 2026 budget with `Food: $500`
- **Then** the persisted budget shows `spentAmount: 200, transactionCount: <n>` for `Food`, and the response `balance` reflects `totalBudget − 200`

## ADDED Requirements

### Requirement: Explicit total cap is authoritative and bounds category limits
When `POST /api/budgets` (or `PATCH /api/budgets/:id`) includes an explicit `limitAmount`, that value MUST be persisted and exposed as `totalBudget` even when it differs from the sum of category limits — it is the user's manually chosen cap. No category's `budgetAmount` MUST exceed the effective `totalBudget`; the server MUST clamp any category limit greater than the cap down to the cap before persisting. A category limit MUST NOT be negative.

#### Scenario: Cap differs from the sum of categories
- **Given** the user posts `limitAmount: 4000` with categories summing to `$2,600`
- **When** the budget is persisted and serialized
- **Then** `totalBudget` is `4000` (the explicit cap), not `2600`

#### Scenario: Category above the cap is clamped
- **Given** the user posts `limitAmount: 1000` with a `Food` limit of `1500`
- **When** the budget is persisted
- **Then** the stored `Food` `budgetAmount` is `1000` (clamped to the cap)
