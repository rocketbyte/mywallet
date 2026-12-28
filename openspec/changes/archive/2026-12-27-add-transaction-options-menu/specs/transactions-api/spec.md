# Transactions API — Delta

## ADDED Requirements

### Requirement: Supported categories endpoint
`GET /api/transactions/categories` MUST return the canonical, supported category
taxonomy as `{ categories: [{ key, label }, ...] }`, where `key` is the stored
lowercase contract value and `label` is a human-readable display name. The list
MUST be returned in a stable, display-ready order and MUST be the authoritative
set of category values the write endpoints (`POST /api/transactions`,
`PATCH /api/transactions/:id`) accept. The endpoint MUST be reachable by any
authenticated caller and MUST NOT require a transaction to exist.

#### Scenario: Client loads the category picker
- **Given** an authenticated user
- **When** they call `GET /api/transactions/categories`
- **Then** the response is `{ categories: [ { "key": "food", "label": "Food & Dining" }, … , { "key": "other", "label": "Other" } ] }` containing every canonical key exactly once

#### Scenario: Route is not shadowed by the id route
- **Given** the path segment `categories`
- **When** the client calls `GET /api/transactions/categories`
- **Then** it is served by the categories handler and NOT interpreted as `GET /api/transactions/:id` with `id = "categories"`

## MODIFIED Requirements

### Requirement: Manual create
`POST /api/transactions` MUST accept a `TransactionDraft` (merchant, amount, currency, transactionDate, category, transactionType, optional subcategory, optional bankName, optional note) and MUST persist a new transaction with `userId` set from the auth context. The created transaction's `emailId` MUST be a generated synthetic id (so dedup rules still apply for future imports).

The submitted `category` MUST be one of the keys returned by `GET /api/transactions/categories`; any other value MUST be rejected with HTTP 400. When `transactionType` is supplied it MUST be one of `debit` or `credit`; any other value MUST be rejected with HTTP 400. The submitted `merchant` value MUST be passed through the same normalisation function the pipeline uses before persistence.

#### Scenario: User logs a cash expense manually
- **Given** a user spent $12 cash on lunch
- **When** they post `{ merchant: "Chipotle", amount: 12, currency: "USD", category: "food", transactionType: "debit", transactionDate: "2026-05-25" }`
- **Then** a new transaction is stored against their tenant and returned in the response

#### Scenario: Unknown category is rejected
- **Given** a user submits `{ merchant: "Chipotle", amount: 12, category: "snacks", transactionType: "debit", transactionDate: "2026-05-25" }`
- **When** the create handler runs
- **Then** the response is HTTP 400 and nothing is persisted

### Requirement: Edit selected fields
`PATCH /api/transactions/:id` MUST accept partial updates to `merchant`, `amount`, `currency`, `category`, `subcategory`, `transactionType`, `note`, and `transactionDate`. AI-only fields (`confidence`, `extractedData`, `workflowId`) MUST be read-only via this API.

When the patch payload includes `transactionType`, the value MUST be one of `debit` or `credit` and MUST be written directly to the transaction (it MUST NOT be silently ignored). `transactionType: "credit"` marks the transaction as income; `transactionType: "debit"` marks it as an expense. When the patch payload includes `category`, the value MUST be one of the keys returned by `GET /api/transactions/categories`. An invalid `transactionType` or an unknown `category` MUST be rejected with HTTP 400 and MUST NOT mutate the row. When the patch payload includes `merchant`, the value MUST be normalised before being written. `note` MUST be preserved verbatim.

#### Scenario: User flips a transaction to income
- **Given** a transaction stored as `transactionType: "debit"`
- **When** the user patches it with `{ "transactionType": "credit" }`
- **Then** the row is updated to `credit`, it is counted as income by the balance endpoint, and the response reflects the new type

#### Scenario: User corrects a miscategorized transaction
- **Given** a transaction auto-categorized as `other`
- **When** the user patches it with `{ "category": "subscriptions" }`
- **Then** the row is updated and budget aggregations reflect the new category

#### Scenario: Invalid transaction type is rejected
- **Given** any transaction owned by the caller
- **When** the user patches it with `{ "transactionType": "refund" }`
- **Then** the response is HTTP 400 and the stored row is unchanged
