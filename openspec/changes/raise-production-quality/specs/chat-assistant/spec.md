# Chat Assistant — Delta

## ADDED Requirements

### Requirement: The assistant proposes, the user decides
The assistant MUST NOT create, change or delete data. When the user reports an expense or income, it MUST send a `proposal` event with a complete draft that passes the same validation as a new transaction.

#### Scenario: Reporting an expense
- **When** the user writes "Gasté 1,250.50 en Bravo ayer"
- **Then** a proposal for an expense of 1,250.50 at Bravo, dated yesterday, is sent, and nothing is stored

#### Scenario: A question with a number
- **When** the user asks "How much did I spend in the last 30 days?"
- **Then** no proposal is sent

### Requirement: Answers come from computed figures
Every amount, percentage and date in an answer MUST come from a tool result of that conversation. For totals, comparisons, forecasts and cards the assistant MUST use the insights and card tools instead of adding rows.

#### Scenario: Comparing months
- **When** the user asks whether they spent more than last month
- **Then** the answer uses the comparison from the insights summary

#### Scenario: No data
- **Given** no transactions in the period
- **When** the user asks about it
- **Then** the assistant says there is no data and gives no figure

### Requirement: Token budget per message
Each message MUST stay within the limits in this change's design.md. The recorded question set MUST use at least 30% fewer input tokens than before this change, with an equal or higher score.

#### Scenario: Large result
- **Given** a tool result over the limit
- **When** it is passed to the model
- **Then** it contains whole rows only, plus how many were left out

### Requirement: Daily limit
A tenant MUST have a configurable daily token limit for the assistant. Once it is reached the API MUST answer 429 with `AI_DAILY_LIMIT` and the time it resets, without calling the model.

#### Scenario: Limit reached
- **Given** a tenant at its limit
- **When** a member sends a message
- **Then** they are told when they can continue, and email ingestion keeps working
