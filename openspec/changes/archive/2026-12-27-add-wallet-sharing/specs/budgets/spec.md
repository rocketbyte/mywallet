# Budgets — Delta

## ADDED Requirements

### Requirement: Budget value visibility for members
Each wallet MUST carry a `showBudgetToMembers` setting, default `true`,
editable only by the wallet owner via `PATCH /api/tenants/me`. When the
setting is `false` and a request runs in member context, budget-bearing
responses MUST mask configured budget values while preserving everything a
member needs to read balances and progress:

- Budget DTOs (`GET /api/budgets/current`, budget list/detail): `totalBudget`,
  `limitAmount`, `balance` (budget minus spent — it would reveal the budget),
  and every category `budget` MUST be `null`; `budgetHidden: true` MUST be
  set; server-computed `progressPercent` (overall and per category, spent ÷
  budget, capped at 100) MUST be included so clients can render progress
  bars. Spent amounts and transaction counts MUST remain.
- `GET /api/tenants/me` in member context MUST return `budgetLimit: null`.
- When the setting is `true` (default) members receive the same budget
  payloads as the owner.

Masking MUST be applied at the API response layer only — stored data,
analyses, and workflow inputs keep real values.

#### Scenario: Hidden budget still shows progress
- **Given** tenant A has `showBudgetToMembers: false`, a 1000 budget and 400 spent
- **When** member B calls `GET /api/budgets/current` with `X-Wallet-Id: <tenantA>`
- **Then** the body has `totalBudget: null`, `budgetHidden: true`, `progressPercent: 40`, and `totalSpent: 400`

#### Scenario: Default is visible
- **Given** tenant A has never changed the setting
- **When** member B fetches the current budget in A's wallet context
- **Then** the body contains the real `totalBudget` and `budgetHidden` is absent or `false`

#### Scenario: Owner is never masked
- **Given** tenant A has `showBudgetToMembers: false`
- **When** owner A fetches their own current budget
- **Then** the body contains the real budget values

#### Scenario: Only the owner can change visibility
- **Given** member B acting in tenant A's wallet
- **When** B calls `PATCH /api/tenants/me` with `{ "showBudgetToMembers": true }` and `X-Wallet-Id: <tenantA>`
- **Then** the response is HTTP 403 (`READ_ONLY_MEMBER`)
