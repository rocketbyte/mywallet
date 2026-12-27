# Transaction Analysis — Delta

## ADDED Requirements

### Requirement: Budget figures match the budget screen
Daily and monthly analyses MUST use the month's effective budget, including one carried forward, and spending computed from the month's transactions.

#### Scenario: Carried-forward budget
- **Given** a 1,500 budget set last month and 900 spent this month
- **When** this month's analysis is prepared
- **Then** it uses 1,500 as the budget, 900 as spent and 60 percent used
