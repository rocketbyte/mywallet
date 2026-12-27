# Transactions API — Delta

## ADDED Requirements

### Requirement: Spending pace measures the current month
Spending pace MUST be computed from the current calendar month whatever date range is requested, because it compares against a monthly budget and the days elapsed in this month.

#### Scenario: Client asks for a longer range
- **Given** 100 spent this month and 900 spent last month
- **When** pace is requested for the last 90 days
- **Then** the daily average reflects only the 100

### Requirement: Income is never a fixed expense
Changing a transaction from expense to income MUST clear its fixed-expense mark.

#### Scenario: Correcting a misread refund
- **Given** an expense marked as fixed
- **When** it is changed to income
- **Then** it is no longer marked as fixed
