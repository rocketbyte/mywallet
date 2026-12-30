# Transactions API — Delta

## ADDED Requirements

### Requirement: Filter by how it was paid
The list and its totals MUST accept a filter for what was paid with a card and one for what was not, and combine it with every other filter. Any other value MUST be rejected with HTTP 400.

#### Scenario: From the figure to its transactions
- **Given** a month with 65,239.75 spent without cards in 42 expenses
- **When** its expenses not paid with a card are listed
- **Then** the totals say 42 transactions and 65,239.75

#### Scenario: Payments to a card
- **Given** a payment to a card in the month
- **When** either value of the filter is used with the type expense
- **Then** the payment is in neither list
