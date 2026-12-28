# Alerts — Delta

## ADDED Requirements

### Requirement: Per-account alert preferences
Each account MUST have an `alertPreferences` object with boolean keys `overBudget`,
`largeTransaction`, `lowBalance`, and `weeklySummary`. Each key that is unset MUST be
treated as enabled (`true`), so an account that never touched the setting behaves as if
all alerts are on. Preferences are personal to the account that owns the data (the wallet
owner); they MUST NOT be shared with or applied to other tenant members.

The preferences MUST be exposed on `GET /me` and updatable via `PATCH /me`, alongside
`theme` and `language`. `PATCH /me` MUST accept a partial `alertPreferences` object and
merge it over the stored value, leaving unspecified keys unchanged. Non-boolean values for
any key MUST be rejected.

#### Scenario: Defaults when never set
- **Given** an account that has never set alert preferences
- **When** it calls `GET /me`
- **Then** `alertPreferences` reports every key as `true`

#### Scenario: Partial update merges
- **Given** an account with all alert preferences enabled
- **When** it sends `PATCH /me` with `{ alertPreferences: { overBudget: false } }`
- **Then** `overBudget` becomes `false` and `largeTransaction`, `lowBalance`, and
  `weeklySummary` remain `true`

#### Scenario: Invalid value rejected
- **Given** any account
- **When** it sends `PATCH /me` with `{ alertPreferences: { overBudget: "no" } }`
- **Then** the request is rejected and no preference is changed

## MODIFIED Requirements

### Requirement: Over-budget alert generation
The system MUST create exactly one `over` alert for a `(tenant, category, year, month)` when
a stored `debit` transaction brings that category's month-to-date debit total to or past its
effective budget limit for the transaction's calendar month — **unless the data owner's
`overBudget` alert preference is disabled**, in which case no `over` alert is created. The
alert `title` MUST name the category and the `body` MUST show the spent amount, the limit,
and the percentage, in the tenant's currency.

Generation MUST be idempotent per `(tenant, category, year, month)`: retries of the storing
activity, replays of the same email, and every subsequent transaction in the same category
and month MUST NOT create a second `over` alert for that period. Generation MUST use the
effective (carry-forward-aware) budget limit, and MUST NOT fire when the category is not
budgeted or its limit is `0`. Credit transactions MUST NOT trigger over-budget alerts.

#### Scenario: A stored transaction pushes a category over its limit
- **Given** a Shopping budget of $500, $480 of Shopping debits so far this month, and the
  account's `overBudget` preference enabled
- **When** a newly ingested $50 Shopping debit is stored
- **Then** one `over` alert is created naming Shopping and reporting $530 spent of $500 (106%)

#### Scenario: Over-budget alerts disabled
- **Given** the account's `overBudget` preference is `false`
- **When** a Shopping debit pushes the month-to-date total past the Shopping limit
- **Then** no `over` alert is created

#### Scenario: Subsequent transactions still over do not re-alert
- **Given** the Shopping over-budget alert for the current month already exists
- **When** another Shopping debit is stored later the same month
- **Then** no additional `over` alert is created for Shopping that month

#### Scenario: Category has no budget limit
- **Given** the user has no budget entry for the transaction's category (or its limit is $0)
- **When** a debit in that category is stored
- **Then** no `over` alert is created
