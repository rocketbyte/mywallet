# Financial Insights — Delta

## ADDED Requirements

### Requirement: One summary for a period
`GET /api/insights/summary` MUST return the figures in this change's design.md for the requested period, computed from stored data without a model. Without dates it covers the current month to date.

#### Scenario: Month without data
- **Given** a tenant with no transactions this month
- **When** the summary is requested
- **Then** amounts are 0, ratios are `null`, lists are empty, and the response is 200

#### Scenario: Same figures everywhere
- **Given** any month of transactions
- **When** the summary, the budget and the balance are requested for it
- **Then** income, expenses and balance are identical in all of them

### Requirement: Currencies are never mixed
Totals MUST add only amounts in the tenant's currency. Amounts in other currencies MUST be returned separately per currency.

#### Scenario: Two currencies
- **Given** a tenant in DOP with expenses of 5,000 DOP and 100 USD
- **When** the summary is requested
- **Then** expenses are 5,000 and `otherCurrencies` reports 100 USD

### Requirement: Fair comparison
A period MUST be compared with the same number of days of the previous period, and the change MUST be `null` when there is nothing to compare with.

#### Scenario: Month to date
- **Given** today is December 27, with 1,200 spent since December 1 and 1,000 from November 1 to 27
- **When** the summary is requested
- **Then** the change in expenses is 20%

#### Scenario: Shorter previous month
- **Given** March 1 to 31 is requested
- **When** the comparison is calculated
- **Then** it uses all of February

### Requirement: Savings rate
The savings rate MUST be net divided by income, and `null` without income.

#### Scenario: Positive month
- **Given** income of 40,000 and expenses of 30,000
- **Then** the savings rate is 25%

### Requirement: Forecast that settles
The projection MUST weigh this month's pace against the usual pace of the last three complete months, trusting this month more as it advances, and MUST add fixed expenses once.

#### Scenario: Worked example
- **Given** day 10 of 30, variable spending of 6,000, a usual daily rate of 400, and fixed expenses of 9,000 of which 5,000 is posted
- **When** the forecast is calculated
- **Then** projected expenses are 24,333.33

#### Scenario: Too early to tell
- **Given** day 2 of the month and no past months
- **When** the forecast is calculated
- **Then** projected expenses are `null`

### Requirement: Safe to spend agrees with the balance
The daily amount that is safe to spend MUST come from the same balance the budget shows, minus fixed expenses not yet posted, spread over the days left including today.

#### Scenario: Twelve days left
- **Given** a balance of 10,000, 4,000 of fixed expenses not yet posted, and 12 days left
- **Then** 500 per day is safe to spend

#### Scenario: Nothing left
- **Given** a balance below the fixed expenses not yet posted
- **Then** the amount is 0, never negative

### Requirement: Unusual spending
A category MUST be marked unusual only by the rule in design.md, so small categories do not raise noise.

#### Scenario: Clearly higher
- **Given** 13,000 on groceries so far, a usual 10,000 by this day, and 50,000 of total expenses
- **Then** groceries is marked unusual

#### Scenario: Large percentage, small amount
- **Given** 300 on education so far, a usual 100, and 50,000 of total expenses
- **Then** education is not marked

### Requirement: Recurring charges
The summary MUST list charges that repeat monthly, their total, and when each is next expected.

#### Scenario: Subscription
- **Given** charges of 15 from the same merchant on October 5, November 5 and December 5
- **When** the summary is requested on December 27
- **Then** it is listed with January 5 as its next date

### Requirement: What is coming
The summary MUST list fixed expenses not yet posted this month and card payments due in the next 30 days. A card payment MUST NOT be added to expenses.

#### Scenario: Card due next week
- **Given** a card with 8,000 due on January 3
- **When** the summary is requested on December 27
- **Then** it is listed with its due date, and expenses do not change

### Requirement: Hidden budgets stay hidden
When a wallet hides its budget from members, a member's summary MUST NOT contain any figure from which the budget can be calculated.

#### Scenario: Member of a wallet with a hidden budget
- **When** that member requests the summary
- **Then** budget amounts, balance and forecast are masked, and spending is still shown

### Requirement: Fast on real volumes
With 20,000 transactions in the tenant, the summary and any filtered list MUST read only that tenant's rows through an index.

#### Scenario: Query plan
- **Given** 20,000 generated transactions in one of several tenants
- **When** each query is explained
- **Then** none scans the whole collection
