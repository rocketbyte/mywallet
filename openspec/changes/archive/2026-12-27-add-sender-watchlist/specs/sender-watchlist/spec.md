# Sender Watchlist — Delta

## ADDED Requirements

### Requirement: Watchlist entries
Each tenant MUST have an independent list of watched senders. An entry is a
normalized value of one of two kinds:

- `address` — a full email address; matches the sender address exactly
  (case-insensitive).
- `domain` — a bare domain; matches any sender address at that domain or at any
  of its subdomains.

Normalization MUST trim whitespace, lowercase the value, and strip a leading
`@` from domain input. Input containing a display name or angle brackets
(`Bank <alerts@bank.com>`) MUST be reduced to the bare address. The kind MUST
be derived from the value (contains `@` after normalization → `address`, else
`domain`). Each entry MUST record its provenance (`manual`, `backfill`, or
`onboarding`) and creation time. Entries MUST be unique per tenant by
normalized value, and MUST never be visible to or shared with another tenant.

#### Scenario: Domain entry matches subdomains
- **Given** a tenant with the domain entry `bancopopular.com.do`
- **When** an email arrives from `"Banco Popular" <no-reply@notificaciones.bancopopular.com.do>`
- **Then** the sender matches the watchlist

#### Scenario: Address entry is exact
- **Given** a tenant with only the address entry `alertas@bank.com`
- **When** an email arrives from `promos@bank.com`
- **Then** the sender does NOT match the watchlist

### Requirement: List endpoint
`GET /api/senders` MUST return the caller's watchlist as
`{ senders: [{ id, value, kind, source, createdAt }] }`, sorted by `value`
ascending. The list MUST be tenant-scoped and readable by wallet members
(read-only context).

#### Scenario: Owner lists their senders
- **Given** a tenant with two entries
- **When** they call `GET /api/senders`
- **Then** both entries are returned with their kind and source

### Requirement: Add endpoint
`POST /api/senders` MUST accept `{ value }` (a full email address or a domain,
display-name forms allowed), normalize it, and persist it for the caller's
tenant with `source: "manual"` (or `"onboarding"` when the request passes
`source: "onboarding"`). The created entry MUST be returned. A value that
normalizes to an entry the tenant already has MUST be idempotent — the existing
entry is returned and no duplicate row is created. A value that is neither a
plausible email address nor a plausible domain MUST be rejected with HTTP 400.
Only `manual` and `onboarding` are accepted as caller-supplied sources; any
other value MUST be rejected with HTTP 400.

#### Scenario: User adds their bank's alert address
- **Given** an authenticated owner
- **When** they post `{ "value": "Alertas <ALERTAS@BancoPopular.com.do>" }`
- **Then** an entry `{ value: "alertas@bancopopular.com.do", kind: "address", source: "manual" }` is stored and returned

#### Scenario: Adding a duplicate is idempotent
- **Given** the tenant already has `alertas@bancopopular.com.do`
- **When** they post `{ "value": "alertas@bancopopular.com.do" }` again
- **Then** the response returns the existing entry and the list still has one row

#### Scenario: Garbage input is rejected
- **Given** an authenticated owner
- **When** they post `{ "value": "not a sender!!" }`
- **Then** the response is HTTP 400 and nothing is stored

### Requirement: Remove endpoint
`DELETE /api/senders/:id` MUST remove the entry if it belongs to the caller's
tenant, else return HTTP 404. Removal MUST take effect for the next processing
batch (already-running batches keep the list they loaded).

#### Scenario: Cross-tenant delete is invisible
- **Given** an entry owned by tenant B
- **When** tenant A calls `DELETE /api/senders/:id` with B's entry id
- **Then** the response is HTTP 404 and B's entry is unchanged

### Requirement: Watchlist is enforced on every AI entry point
No email content from a sender outside the tenant's watchlist may ever be sent
to an AI provider — on any path. This includes the automatic ingestion
workflow (both trigger modes) AND the manual pipeline trigger
(`POST /api/pipeline/run/:emailId`), which MUST reject an unwatched sender's
email with HTTP 403 instead of starting the pipeline. Reprocessing a
previously-skipped email is done by first adding its sender to the watchlist,
then triggering the run.

#### Scenario: Manual pipeline run on an unwatched sender is rejected
- **Given** a stored email from `news@substack.com` and a watchlist without that sender
- **When** a caller posts `POST /api/pipeline/run/:emailId` for it
- **Then** the response is HTTP 403 with `SENDER_NOT_WATCHED` and no workflow (and no AI call) is started

#### Scenario: Add-then-reprocess works
- **Given** an email skipped by the gate
- **When** the user adds its sender to the watchlist and then triggers the manual run
- **Then** the pipeline starts normally

### Requirement: Backfill from stored extraction history
The system MUST provide a one-off backfill that, for every tenant, derives the
distinct sender addresses of stored emails that are linked to an extracted
transaction, and inserts them as `address` entries with `source: "backfill"`.
The backfill MUST be idempotent (re-running inserts nothing new), MUST NOT
overwrite or remove existing entries, and MUST support a dry-run mode that
reports what would be inserted without writing.

#### Scenario: Existing user sees their list pre-populated
- **Given** a tenant whose stored emails from `alertas@bancopopular.com.do` and `notificaciones@banreservas.com` produced transactions
- **When** the backfill runs
- **Then** the tenant's watchlist contains both addresses with `source: "backfill"`, and the app shows them without any user action

#### Scenario: Re-running the backfill is a no-op
- **Given** the backfill has already run for a tenant
- **When** it runs again
- **Then** no duplicate entries are created and manual entries are untouched
