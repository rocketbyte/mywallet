# Budgets

## Purpose
Let a tenant define category-level spending limits for a calendar month, see live progress against them, and feed the alerting capability when thresholds are approached.

## Requirements

### Requirement: One budget per (user, year, month)
A `Budget` MUST be uniquely keyed by `(userId, year, month)`. Creating a budget for an existing key MUST upsert rather than fail.

#### Scenario: User sets May 2026 budget twice
- **Given** an existing budget for `(userId, 2026, 5)`
- **When** the user posts a new budget for that same month
- **Then** the existing row is replaced and `updatedAt` advances

### Requirement: Category limits structure
Each budget MUST contain a `categories` array of `{ category, budgetAmount, spentAmount, transactionCount }`. The sum of `budgetAmount` MUST be exposed as `totalBudget`. The sum of `spentAmount` MUST be exposed as `totalSpent`.

### Requirement: Current budget endpoint
`GET /api/budgets/current` MUST return the caller's budget for the current calendar month (server timezone derived from the tenant). When no budget exists for the current month, the response MUST be `{ "budget": null }` (HTTP 200, not 404).

#### Scenario: First-time user with no budget
- **Given** a user who never set a budget
- **When** they call `GET /api/budgets/current`
- **Then** the response is `{ budget: null }` with HTTP 200

### Requirement: Create / upsert
`POST /api/budgets` MUST accept `{ year, month, categories: [{ category, budgetAmount }] }` and MUST upsert. The server MUST initialize `spentAmount` and `transactionCount` for each category from existing transactions in that month.

#### Scenario: Backfill spent on create
- **Given** the user already has $200 of `Food` transactions in May 2026
- **When** they create a May 2026 budget with `Food: $500`
- **Then** the persisted budget shows `spentAmount: 200, transactionCount: <n>` for `Food`

### Requirement: Patch existing budget
`PATCH /api/budgets/:id` MUST allow editing any category's `budgetAmount`, adding categories, and removing categories. Spent totals MUST be recomputed for any category whose set changes.

### Requirement: Last-calculated freshness
Each `Budget` MUST record `lastCalculatedAt`. The server SHOULD refresh `spentAmount` totals on read when `lastCalculatedAt` is older than a configured staleness window or when transactions have been mutated since.

### Requirement: Currency follows tenant
Budget amounts MUST be denominated in the tenant's configured currency. Mixed-currency transactions in a category MUST be summed in the tenant currency (using stored amounts as-is for v1; multi-currency conversion is out of scope until a dedicated change adds it).

### Requirement: Threshold evaluation triggers alerts
Whenever a budget's `spentAmount` for a category crosses 80% or 100% of `budgetAmount`, the system MUST trigger evaluation in the alerts capability and MAY produce an `over` alert. This contract is consumed by the `alerts` capability; see its spec for the alert lifecycle.

#### Scenario: Crossing the 100% line
- **Given** a `Food` budget of $500 with current `spentAmount` of $480
- **When** a new $50 Food transaction is stored
- **Then** the budget now shows `spentAmount: 530`, the threshold evaluation runs, and an `over` alert is created
