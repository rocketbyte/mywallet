# Alerts

## Purpose
Surface time-sensitive insights to a tenant — budget breaches, unusually large charges, low balance reminders, and AI-generated tips — and track which ones the user has acknowledged.

## Requirements

### Requirement: Alert envelope
Each `Alert` MUST be `{ id, userId, kind, title, body, isRead, createdAt, readAt? }` with `kind ∈ { over, large, low, tip }`. Alerts MUST be scoped by `userId`.

### Requirement: List endpoint
`GET /api/alerts` MUST return the caller's alerts sorted by `createdAt` descending. Read and unread alerts MUST both be included; the client filters as needed.

### Requirement: Mark as read
`PATCH /api/alerts/:id/read` MUST set `isRead: true` and `readAt` to now on the alert if it belongs to the caller. The endpoint MUST be idempotent (re-marking an already-read alert returns 200 without changing `readAt`).

#### Scenario: User taps a notification
- **Given** an unread alert with id A1
- **When** the client calls `PATCH /api/alerts/A1/read`
- **Then** the alert is `isRead: true`, `readAt` is set, and subsequent reads do not advance `readAt`

### Requirement: Manual create
`POST /api/alerts` MUST allow creating an alert with `{ kind, title, body }`. This exists for tests, admin curation, and the chat assistant. Validation MUST reject unknown `kind` values.

### Requirement: Delete
`DELETE /api/alerts/:id` MUST permanently remove the alert when it belongs to the caller.

### Requirement: Over-budget alert generation
When the budgets capability signals a category crossed 80% or 100%, exactly one `over` alert MUST be created per crossing, with `title` summarizing the category and `body` showing the amount and percentage. The system MUST NOT generate a duplicate alert within the same budget period for the same threshold.

#### Scenario: First 100% crossing
- **Given** Food budget is $500 and spent reaches $510 for the first time this month
- **When** the threshold evaluation runs
- **Then** one `over` alert is created with text indicating the breach amount

#### Scenario: Subsequent transactions still over
- **Given** the over-100% alert for Food/May already exists
- **When** another Food transaction is stored later in May
- **Then** no additional 100% alert is created

### Requirement: Large-charge detection
The system SHOULD generate a `large` alert when a single transaction's `amount` exceeds a configurable threshold (default: 3× the tenant's rolling 90-day average for that category) and `transactionType` is `debit`.

#### Scenario: $800 charge against typical $100 category average
- **Given** the tenant's recent Food charges average $100
- **When** an $800 Food charge is stored
- **Then** a `large` alert is generated for that transaction
