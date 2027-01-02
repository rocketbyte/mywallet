# Transaction Pipeline — Delta

## MODIFIED Requirements

### Requirement: Deduplication on store
`storeTransaction` MUST suppress duplicate writes using two ordered checks, both
scoped to the tenant (`userId`). When either matches, the pipeline MUST return
`{ status: "duplicate", reason }`, MUST NOT create another row, and MUST still
mark the source email processed (pointing at the surviving transaction).

1. **Idempotency — same email.** If a transaction already exists for
   `(userId, emailId)`, it is a duplicate with reason `same-email`. This guards
   replays (Temporal retry, manual rerun, two providers delivering one message).

2. **Recent duplicate — same purchase re-notified.** Otherwise, if a transaction
   already exists for the same tenant matching ALL of:
   - exact `amount`,
   - same `currency`,
   - same `transactionType` (`debit` | `credit`), and
   - a `transactionDate` within `±DUPLICATE_LOOKBACK_MINUTES` of the new
     transaction's date (symmetric window),

   then it is a duplicate with reason `recent-same-amount`.

`DUPLICATE_LOOKBACK_MINUTES` MUST be 30 (a ±30-minute window). The window is
deliberately tight: a same-purchase re-notification arrives within minutes, so a
wider window would suppress legitimate repeat charges of the same amount. The
match key MUST NOT include the merchant — a re-notification can carry slightly
different merchant text, and requiring an exact merchant match would let real
duplicates through. The recent-duplicate check MUST run only after the
idempotency check and only for genuine inserts; it MUST NOT run for manual
entries that do not flow through this pipeline.

#### Scenario: Replay of the same email after a worker crash
- **Given** a transaction was already stored for `emailId = M1`
- **When** the pipeline is replayed for `M1` (Temporal retry, manual rerun, etc.)
- **Then** no second row is created and the result is `{ status: "duplicate", reason: "same-email" }`

#### Scenario: Same purchase notified twice within minutes
- **Given** a stored 5.75 USD debit dated 2026-06-10T08:00:00Z
- **When** the pipeline stores a second 5.75 USD debit dated 2026-06-10T08:18:00Z (a "posted" notification of the same purchase, 18 min later)
- **Then** no second row is created and the result is `{ status: "duplicate", reason: "recent-same-amount" }`

#### Scenario: Same amount outside the window is NOT a duplicate
- **Given** a stored 12.00 USD debit dated 2026-06-10T12:00:00Z
- **When** the pipeline stores a 12.00 USD debit dated 2026-06-10T18:00:00Z (6h later, beyond ±30 min — a genuine second charge)
- **Then** both rows are persisted and the second result is `{ status: "stored" }`

#### Scenario: Same amount but opposite direction within the window
- **Given** a stored 30.00 USD debit dated 2026-06-10T10:00:00Z
- **When** the pipeline stores a 30.00 USD credit (a refund) dated 2026-06-10T10:15:00Z
- **Then** both rows are persisted and the second result is `{ status: "stored" }`
