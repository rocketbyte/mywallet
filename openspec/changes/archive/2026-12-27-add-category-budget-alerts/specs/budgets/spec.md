# Budgets — Delta

## MODIFIED Requirements

### Requirement: Threshold evaluation triggers alerts
When a `debit` transaction is stored, the system MUST evaluate the affected category against
its budget for the transaction's calendar month. Because per-category `spentAmount` is
computed live (not persisted), the evaluation MUST aggregate the category's month-to-date
debit total for the transaction's month (including the just-stored transaction) and compare
it against the category's **effective** budget limit — the limit from the exact month's
budget, or, when none exists, the most recent budget at or before that month
(carry-forward).

When the aggregated total meets or exceeds the effective limit, the system MUST trigger the
`alerts` capability to create an `over` alert for that `(tenant, category, year, month)`. The
alert lifecycle, content, and once-per-period idempotency are owned by the `alerts` capability
— see its spec. When the category is not budgeted, its effective limit is `0`, or no budget
exists, the evaluation MUST NOT trigger an alert.

#### Scenario: Crossing the limit via a stored transaction
- **Given** a `Shopping` budget of $500 with $480 of `Shopping` debits so far this month
- **When** a new $50 `Shopping` debit is stored
- **Then** the month-to-date `Shopping` total is $530, the evaluation runs, and the alerts
  capability is asked to create an `over` alert for `Shopping` this month

#### Scenario: Carried-forward limit is used
- **Given** the user set a `Shopping` limit of $500 in a prior month and no budget row exists
  for the current month
- **When** a `Shopping` debit brings the current month's `Shopping` total to $520
- **Then** the evaluation resolves the carried-forward $500 limit and triggers the `over` alert

#### Scenario: Unbudgeted category does not trigger
- **Given** the effective budget has no `Shopping` category (or its limit is $0)
- **When** a `Shopping` debit is stored
- **Then** the evaluation completes without triggering any alert
