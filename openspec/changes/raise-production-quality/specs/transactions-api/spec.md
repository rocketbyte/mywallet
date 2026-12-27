# Transactions API — Delta

## ADDED Requirements

### Requirement: Filters that answer questions
`GET /api/transactions` MUST also accept `type` (`income`, `expense`, `card_payment`), several `category` values, `minAmount`, `maxAmount`, `creditCardId`, `currency`, `source` and `needsReview`, combined with each other and with the existing filters. `sort` MUST accept `date` and `amount`, in both directions, with a stable order across pages.

#### Scenario: Large purchases on a card
- **When** the user asks for expenses of at least 2,000 on one card, largest first
- **Then** only those are returned, in that order, and no page repeats or skips a row

#### Scenario: Impossible range
- **When** `minAmount` is greater than `maxAmount`
- **Then** the API answers 400

### Requirement: Totals of the filtered set
A list response MUST include income, expenses, net and count for every matching transaction, not only the current page, per currency.

#### Scenario: Second page
- **Given** 120 matching transactions and pages of 50
- **When** any page is requested
- **Then** the totals cover the 120

### Requirement: Doubtful transactions are marked
A transaction MUST have `needsReview: true` when its extraction was uncertain or did not match its email. Editing or confirming it MUST clear the mark.

#### Scenario: Confirming
- **Given** a marked transaction
- **When** the user confirms it without changes
- **Then** the mark is cleared and every other field is unchanged
