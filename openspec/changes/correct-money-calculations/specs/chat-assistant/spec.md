# Chat Assistant — Delta

## ADDED Requirements

### Requirement: Budget answers match the budget screen
When the assistant looks up the budget it MUST receive the same limit, spending and balance the budget endpoint returns.

#### Scenario: Asking what is left
- **Given** the budget screen shows a balance of 600
- **When** the user asks how much is left this month
- **Then** the assistant is given 600
