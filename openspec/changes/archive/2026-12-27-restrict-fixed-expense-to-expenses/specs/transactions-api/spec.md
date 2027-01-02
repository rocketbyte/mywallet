# Transactions API — Delta

## ADDED Requirements

### Requirement: Fixed expense restricted to expenses
`isFixedExpense` MUST be `true` only for debit (expense) transactions. The system
MUST reject, with HTTP 400, any `POST /api/transactions` or
`PATCH /api/transactions/:id` that would leave a transaction marked
`isFixedExpense: true` while its (resulting) `transactionType` is `credit`. A
PATCH that both converts the transaction to `debit` and sets `isFixedExpense:
true` in the same request MUST be allowed.

Fixed-expense **propagation** (marking the signature group) MUST only update
debit transactions, and fixed-expense **ingestion inheritance** (auto-flagging a
newly created/ingested transaction from a previous-month match) MUST only apply
to debit transactions — a credit MUST never become fixed by either path.

#### Scenario: Marking an income transaction as fixed is rejected
- **Given** a transaction stored as `transactionType: "credit"` (income)
- **When** the user patches it with `{ "isFixedExpense": true }`
- **Then** the response is HTTP 400 and the transaction is left unmarked

#### Scenario: Converting to expense while marking is allowed
- **Given** a transaction stored as `transactionType: "credit"`
- **When** the user patches it with `{ "transactionType": "debit", "isFixedExpense": true }`
- **Then** the transaction becomes a debit marked `isFixedExpense: true`

#### Scenario: Propagation skips income siblings
- **Given** a debit and a credit transaction that share the same category, amount, and merchant
- **When** the user marks the debit as a fixed expense
- **Then** the debit (and matching debits) are flagged but the credit is left unmarked

#### Scenario: Income never inherits the flag on ingestion
- **Given** the previous month has a fixed debit with a given category/amount/merchant
- **When** a new credit transaction with the same signature is created or ingested
- **Then** the new credit is stored with `isFixedExpense: false`
