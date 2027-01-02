# Transactions API — Delta

## MODIFIED Requirements

### Requirement: Manual create
`POST /api/transactions` MUST accept a `TransactionDraft` (merchant, amount, currency, transactionDate, category, transactionType, optional subcategory, optional bankName, optional note) and MUST persist a new transaction with `userId` set from the auth context. The created transaction's `emailId` MUST be a generated synthetic id (so dedup rules still apply for future imports).

The submitted `merchant` value MUST be passed through the same normalisation function the pipeline uses (NFC → whitespace collapse + trim → strip surrounding punctuation → Title Case with preserved acronyms) before persistence. The normalised value MUST be what appears in the response and in subsequent reads. Other text fields (`note`, `subcategory`, `bankName`) MUST NOT be re-cased.

#### Scenario: User logs a cash expense manually
- **Given** a user spent $12 cash on lunch
- **When** they post `{ merchant: "chipotle", amount: 12, currency: "USD", category: "Food", transactionType: "debit", transactionDate: "2026-05-25" }`
- **Then** a new transaction is stored with `merchant: "Chipotle"` and the response returns the normalised value

#### Scenario: Noisy merchant input
- **Given** a user submits `{ merchant: "  AMAZON   MARKETPLACE.  ", ... }`
- **When** the create handler runs
- **Then** the persisted and returned `merchant` is `"Amazon Marketplace"`

### Requirement: Edit selected fields
`PATCH /api/transactions/:id` MUST accept partial updates to `merchant`, `amount`, `currency`, `category`, `subcategory`, `transactionType`, `note`, and `transactionDate`. AI-only fields (`confidence`, `extractedData`, `workflowId`) MUST be read-only via this API.

When the patch payload includes `merchant`, the value MUST be normalised before being written, using the same rule as the create and pipeline paths. `note` MUST be preserved verbatim.

#### Scenario: User corrects a miscategorized transaction
- **Given** a transaction auto-categorized as `Other`
- **When** the user patches it with `{ "category": "Subscriptions" }`
- **Then** the row is updated and budget aggregations reflect the new category

#### Scenario: User renames a merchant
- **Given** a transaction with `merchant: "Amzn Mktp"`
- **When** the user patches it with `{ "merchant": "amazon prime" }`
- **Then** the persisted merchant becomes `"Amazon Prime"` and the response reflects the normalised value
