# Transactions API — Delta

## ADDED Requirements

### Requirement: Link a transaction to a card
A transaction MUST accept an optional card reference on create and edit, and MAY be marked as a payment to that card. A reference to a card the tenant does not own MUST be rejected with HTTP 400. Clearing the reference MUST also clear the payment mark.

#### Scenario: Card of another tenant
- **When** a tenant creates a transaction that references another tenant's card
- **Then** the response is HTTP 400 and nothing is stored

### Requirement: Card payments are not income or expense
A card payment MUST be excluded from income, expense, category, fixed-expense, pace, budget, alert and analysis totals, while still appearing in the transaction list.

#### Scenario: Buying and then paying
- **Given** a 100 purchase on a card
- **When** a 100 payment to that card is recorded in the same month
- **Then** the month's expenses are 100, not 200
