# Financial Insights — Delta

## ADDED Requirements

### Requirement: A month with and without cards
For a month of the tenant's calendar the system MUST return its total expenses, divided into what was paid with a registered card and what was not. The two parts MUST add up to the total, and the total MUST equal the expenses of the summary for that month. Payments to cards MUST be reported apart and MUST NOT be part of any of them.

#### Scenario: Purchases and a card payment
- **Given** 65,239.75 spent without cards, 31,240.50 of purchases on cards, and a card payment of 15,000 in December
- **When** December is requested
- **Then** the expenses are 96,480.25, divided into 65,239.75 and 31,240.50, and the 15,000 are reported only as a card payment

#### Scenario: Deleted card
- **Given** purchases on a card that was deleted later
- **When** their month is requested
- **Then** they still count as paid with a card

#### Scenario: Another tenant
- **Given** expenses of tenant A
- **When** tenant B requests the same month
- **Then** nothing of tenant A is in the answer

#### Scenario: Month to come
- **When** a month after the current one is requested
- **Then** the response is HTTP 400

### Requirement: Card interest of a month
The month MUST include the interest and fees of its cards in two separate amounts: what is already certain, and what the statements still to close in that month would add if nothing more is paid. It MUST also return the expenses with both added. A charge that already appears as a transaction MUST NOT be added again.

#### Scenario: One card charged, one still avoidable
- **Given** expenses of 96,480.25, a statement closed on December 20 with 420 of interest, and another card with 3,100 due on December 30 that closes on the 31st at 60% a year
- **When** December is requested on the 27th
- **Then** 420 is charged, 155 is added only if it is not paid, and the month with interest is 97,055.25

#### Scenario: Paid in time
- **Given** the same month
- **When** the 3,100 are paid on December 28
- **Then** the amount that depends on not paying is 0

#### Scenario: The bank announced the interest
- **Given** the bank's email about 420 of interest was stored as an expense
- **When** the month is requested
- **Then** the 420 are part of the expenses on cards, are named as a bank charge, and are not added a second time

#### Scenario: Statement of next month
- **Given** a card whose next statement closes in January
- **When** December is requested
- **Then** the interest of that statement is not in December

### Requirement: Unknown interest is not zero
For a month before the first statement known of a card, the system MUST say that its interest is not known, and MUST NOT report it as zero.

#### Scenario: Card added in December
- **Given** the only card, whose entered statement closed in December
- **When** October is requested
- **Then** the interest charged is reported as unknown

### Requirement: What is paid every month
The month MUST list the expenses marked as fixed, with their amount, usual day and whether they were already paid, and their total paid and still to come.

#### Scenario: Bill still to come
- **Given** 39,733 of fixed expenses paid in December and a bill of 2,850 that was paid last month and not yet in this one
- **When** December is requested
- **Then** the total is 42,583, with 39,733 paid and 2,850 still to come

### Requirement: Months side by side
The answer MUST include the month and the five before it, each with its expenses without cards, on cards, and its card interest.

#### Scenario: Month without expenses
- **Given** nothing recorded in September
- **When** December is requested
- **Then** September is present with zeros, in its place
