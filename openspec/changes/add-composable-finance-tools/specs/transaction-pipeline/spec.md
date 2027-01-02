# Transaction Pipeline — Delta

## ADDED Requirements

### Requirement: The source of the time is recorded
Every transaction MUST record whether its time was stated or is an estimate. When an email gives only the day of a transaction and arrived on that day, in the tenant's timezone, its time MUST be the arrival of the email.

#### Scenario: Only the day, same day
- **Given** an email that arrives on December 15 at 14:32 and reports a purchase of "15/12/2026"
- **When** it is processed
- **Then** the transaction is at 14:32 of December 15, and is marked as not stated

#### Scenario: Only the day, another day
- **Given** an email that arrives on December 16 about a purchase of December 15
- **When** it is processed
- **Then** the transaction stays on December 15, and is marked as not stated

### Requirement: Estimated times do not create duplicates
Two notices of the same tenant that give only the day, with the same day, amount, currency and direction, MUST create one transaction, whenever each email arrives.

#### Scenario: Authorised, then posted
- **Given** a notice at 10:00 and another at 18:00 of the same day, for the same amount, both with only the day
- **When** both are processed
- **Then** there is one transaction

### Requirement: Transactions do not hold email text
The system MUST NOT copy the text of an email into the transaction it creates. The stored email MUST NOT be changed by this.

#### Scenario: New transaction
- **When** an email creates a transaction
- **Then** the transaction refers to its email and does not contain its text
