# Transactions API — Delta

## ADDED Requirements

### Requirement: Recurrent flag
Every transaction MUST carry a boolean `isRecurrent` (default `false`) indicating
the user wants it re-created automatically each month. The flag MUST be included
in every transaction returned by the read and write endpoints, and
`PATCH /api/transactions/:id` MUST accept an `isRecurrent` boolean and persist it
to the target transaction only (it does NOT propagate to other rows). A non-boolean
`isRecurrent` MUST be rejected with HTTP 400.

#### Scenario: User marks a transaction recurrent
- **Given** a transaction the user wants repeated monthly
- **When** they `PATCH` it with `{ "isRecurrent": true }`
- **Then** the row is stored with `isRecurrent: true` and the response reflects it

#### Scenario: Flag defaults to false
- **Given** a newly created transaction with no recurrence specified
- **When** it is read back
- **Then** `isRecurrent` is `false`

#### Scenario: Invalid value rejected
- **Given** any transaction owned by the caller
- **When** they `PATCH` it with `{ "isRecurrent": "yes" }`
- **Then** the response is HTTP 400 and the row is unchanged
