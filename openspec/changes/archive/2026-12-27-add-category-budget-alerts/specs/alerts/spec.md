# Alerts — Delta

## MODIFIED Requirements

### Requirement: Alert envelope
Each `Alert` MUST be `{ id, userId, kind, title, body, read, createdAt, readAt? }` with
`kind ∈ { over, large, low, tip }`. Alerts MUST be scoped by `userId`. The `read` field is
the canonical read-state flag exposed by the API (there is no `isRead`). `readAt` MUST be
present once the alert has been read and absent otherwise.

System-generated alerts MAY carry an internal `dedupeKey`. When present, `(userId, dedupeKey)`
MUST be unique so the same underlying condition never produces more than one alert. The
`dedupeKey` is an implementation detail and MUST NOT be required or interpreted by clients.

#### Scenario: Manual alert has no dedupe key
- **Given** a client creates an alert via `POST /api/alerts`
- **When** the alert is persisted
- **Then** it has no `dedupeKey` and is never deduplicated against other alerts

### Requirement: Mark as read
`PATCH /api/alerts/:id/read` MUST set `read: true` and `readAt` to now on the alert if it
belongs to the caller. The endpoint MUST be idempotent: re-marking an already-read alert
returns 200 and MUST NOT advance `readAt`.

#### Scenario: User taps a notification
- **Given** an unread alert with id A1
- **When** the client calls `PATCH /api/alerts/A1/read`
- **Then** the alert is `read: true`, `readAt` is set, and subsequent reads do not advance `readAt`

### Requirement: Over-budget alert generation
The system MUST create exactly one `over` alert for a `(tenant, category, year, month)` when
a stored `debit` transaction brings that category's month-to-date debit total to or past its
effective budget limit for the transaction's calendar month. The alert `title` MUST name the
category and the `body` MUST show the spent amount, the limit, and the percentage, in the
tenant's currency.

Generation MUST be idempotent per `(tenant, category, year, month)`: retries of the storing
activity, replays of the same email, and every subsequent transaction in the same category
and month MUST NOT create a second `over` alert for that period. Generation MUST use the
effective (carry-forward-aware) budget limit, and MUST NOT fire when the category is not
budgeted or its limit is `0`. Credit transactions MUST NOT trigger over-budget alerts.

#### Scenario: A stored transaction pushes a category over its limit
- **Given** a Shopping budget of $500 and $480 of Shopping debits so far this month
- **When** a newly ingested $50 Shopping debit is stored
- **Then** one `over` alert is created naming Shopping and reporting $530 spent of $500 (106%)

#### Scenario: Subsequent transactions still over do not re-alert
- **Given** the Shopping over-budget alert for the current month already exists
- **When** another Shopping debit is stored later the same month
- **Then** no additional `over` alert is created for Shopping that month

#### Scenario: Retry or replay does not duplicate
- **Given** the storing activity for an email already created the Shopping `over` alert
- **When** the activity is retried or the same email is reprocessed
- **Then** the idempotent path still evaluates the budget but no second alert is created

#### Scenario: Category has no budget limit
- **Given** the user has no budget entry for the transaction's category (or its limit is $0)
- **When** a debit in that category is stored
- **Then** no `over` alert is created
