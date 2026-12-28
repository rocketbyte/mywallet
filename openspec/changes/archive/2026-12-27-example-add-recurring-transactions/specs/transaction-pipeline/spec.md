# Transaction Pipeline — Delta

## ADDED Requirements

### Requirement: Recurring group linking after store
After `storeTransaction` succeeds with status `stored`, the pipeline MUST invoke `linkRecurringGroup` which examines transactions in the last 90 days for the same `userId` and either assigns the new transaction to an existing `recurringGroupId` or creates a new group. The linker MUST consider two transactions "matching" when they share normalized merchant (case-insensitive, punctuation-stripped), amount within ±15%, and day-of-month within ±2 days.

#### Scenario: Sixth monthly Netflix charge
- **Given** five prior Netflix charges of $15.99 on the 14th already share group `rg_netflix_abc`
- **When** a sixth Netflix charge of $15.99 is stored on May 14
- **Then** `linkRecurringGroup` assigns `recurringGroupId: "rg_netflix_abc"` to the new transaction

#### Scenario: First-ever charge from a new merchant
- **Given** the user has no prior transactions from "Acme Coffee"
- **When** their first Acme Coffee charge is stored
- **Then** `linkRecurringGroup` does NOT create a group yet (one observation is not a pattern), and `recurringGroupId` is `null`

### Requirement: Linking is idempotent on replay
`linkRecurringGroup` MUST be safe to re-run on the same transaction id: a second run MUST detect the existing assignment and return without re-writing or creating duplicate groups.
