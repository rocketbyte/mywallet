# Transactions API — Delta

## ADDED Requirements

### Requirement: Transaction source validation
`POST /api/transactions` and `PATCH /api/transactions/:id` MUST validate a
supplied `source` against the recognized set `{ email, sms, manual, chat }`. An
unrecognized `source` MUST be rejected with HTTP 400 and MUST NOT mutate or
persist the row. When `source` is omitted on create, the stored transaction's
`source` MUST default to `manual` (a user-entered record), so manually logged
cash transactions are distinguishable from pipeline-ingested ones.

#### Scenario: Manual entry defaults to the manual source
- **Given** a user posts `{ merchant: "Bodega", amount: 8, category: "groceries", transactionType: "debit", transactionDate: "2026-06-05" }` with no `source`
- **When** the create handler runs
- **Then** the transaction is stored with `source: "manual"`

#### Scenario: An explicit known source is honored
- **Given** a user posts a draft with `source: "manual"`
- **When** the create handler runs
- **Then** the transaction is stored with `source: "manual"`

#### Scenario: An unknown source is rejected
- **Given** a user posts a draft with `source: "cashh"`
- **When** the create handler runs
- **Then** the response is HTTP 400 and nothing is persisted
