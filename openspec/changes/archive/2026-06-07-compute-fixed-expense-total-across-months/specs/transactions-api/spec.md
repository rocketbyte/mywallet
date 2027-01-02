# Transactions API — Delta

## REMOVED Requirements

### Requirement: Period fixed-expense total
Reason: The fixed-expense total is moving off the range-scoped balance response
(where a range-independent field was a contract smell) onto a dedicated resource.
Replaced by the "Fixed-expense summary endpoint" requirement below. The balance
endpoint no longer returns a `fixedExpenses` field.

## ADDED Requirements

### Requirement: Fixed-expense summary endpoint
`GET /api/transactions/fixed-expenses` MUST return the caller's recurring
fixed-expense summary as `{ total }`, where `total` is the sum over the
**distinct fixed-expense signatures** (`category` + `amount` + `merchant`) of the
caller's fixed transactions (`transactionType: "debit"` and
`isFixedExpense: true`) whose `transactionDate` falls in the **previous or current
calendar month**, anchored on the server's current date. Each distinct signature
MUST be counted exactly once (an expense recurring in both months is not
double-counted): the result is every fixed expense established in the previous
month plus any new fixed expense first appearing in the current month.

`total` MUST be tenant-scoped, `0` when there are no such transactions, and a
non-negative magnitude. The endpoint MUST be reachable by any authenticated
caller, MUST NOT require a transaction to exist, and MUST be served by its own
handler (not shadowed by `GET /api/transactions/:id`). It takes no date-range
parameters — it is a rolling two-month view of committed costs, not a per-period
figure.

#### Scenario: Recurring expense in both months is counted once
- **Given** the current date is in June and the user has a "Netflix" fixed expense of 15.99 (category `subscriptions`) dated in both May and June
- **When** the user calls `GET /api/transactions/fixed-expenses`
- **Then** `total` includes 15.99 exactly once for that signature

#### Scenario: New fixed expense this month is included
- **Given** the user had a "Gym" fixed expense of 40 in May and adds a new "Insurance" fixed expense of 60 dated this month (not present in May)
- **When** the user calls `GET /api/transactions/fixed-expenses`
- **Then** `total` includes both 40 (from last month) and 60 (new this month)

#### Scenario: Route is not shadowed by the id route
- **Given** the path segment `fixed-expenses`
- **When** the client calls `GET /api/transactions/fixed-expenses`
- **Then** it is served by the summary handler and NOT interpreted as `GET /api/transactions/:id` with `id = "fixed-expenses"`

#### Scenario: No fixed expenses
- **Given** the user has no transactions flagged `isFixedExpense` in the previous or current month
- **When** the user calls `GET /api/transactions/fixed-expenses`
- **Then** `total` is `0`
