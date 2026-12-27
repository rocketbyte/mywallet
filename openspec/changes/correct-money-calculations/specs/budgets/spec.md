# Budgets — Delta

## ADDED Requirements

### Requirement: Balance starts from the higher of income and budget
The current month's `balance` MUST be the higher of the month's income and the total budget, minus the month's costs. The response MUST state which one was used in `balanceBasis` (`income` or `budget`). When budget values are hidden from a member, both MUST be hidden.

#### Scenario: Income above the budget
- **Given** a budget of 1,000, income of 3,000 and expenses of 400
- **When** the current budget is read
- **Then** `balance` is 2,600 and `balanceBasis` is `income`

#### Scenario: Income below the budget
- **Given** a budget of 1,000, income of 200 and expenses of 400
- **When** the current budget is read
- **Then** `balance` is 600 and `balanceBasis` is `budget`
