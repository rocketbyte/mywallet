# Budgets — Delta

## ADDED Requirements

### Requirement: Card costs reduce the month's balance
The budget MUST report the month's estimated card interest, penalties and loan interest as `cardCosts`, and MUST subtract them from `balance`. They MUST NOT be added to `totalSpent` or to a category. Interest that can still be avoided by paying on time MUST NOT be included.

#### Scenario: Interest charged this month
- **Given** a balance of 1,000 before card costs
- **When** a card statement closes this month with 120 of interest
- **Then** `cardCosts` is 120 and `balance` is 880
