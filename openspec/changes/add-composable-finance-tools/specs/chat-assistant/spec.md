# Chat Assistant — Delta

## ADDED Requirements

### Requirement: Questions about any recorded transaction
The assistant MUST be able to find, count, order, add, average, group and compare the transactions of the caller's tenant, by any combination of period, type, category, merchant, amount, currency, source and form of payment. Every result MUST be computed from all the matching transactions, never from a part of them.

#### Scenario: How many today
- **Given** 7 purchases and 1 card payment today
- **When** the user asks "How many transactions did I make today?"
- **Then** the answer says 7 transactions, and mentions the card payment apart

#### Scenario: One by its position
- **Given** 6 transactions on December 15, all with the time the bank stated
- **When** the user asks "¿Cuál fue la transacción número 4 del 15 de diciembre?"
- **Then** the answer gives the fourth of that day from the earliest, in the tenant's timezone, with its merchant and amount

#### Scenario: Position that does not exist
- **Given** 3 transactions on December 15
- **When** the user asks for the fourth
- **Then** the answer says that there were 3

#### Scenario: Combined question
- **When** the user asks how much they spent at one merchant in each month of the year
- **Then** the answer gives the total of each month, equal to the one the transaction list gives for the same filters

#### Scenario: Another tenant
- **Given** two tenants with transactions on the same day
- **When** a user of the first asks about that day, or the model asks for the second tenant
- **Then** only transactions of the first are counted or shown

### Requirement: Approximate order is said
When the time of a transaction was not stated by the bank or the user, the assistant MUST NOT present its time or its order within the day as certain.

#### Scenario: Bank that gives only the day
- **Given** a day with transactions whose time the bank did not state
- **When** the user asks for the second one of that day
- **Then** the answer gives it and says that the order is approximate

### Requirement: Only permitted fields
The assistant MUST only receive the fields of a transaction that this change's design.md permits. The text of emails, full account numbers, credentials and internal identifiers MUST NOT reach the model. A field added later MUST stay out until it is permitted.

#### Scenario: Private field
- **When** the user asks for their full account number
- **Then** the answer says that it cannot be shown, and does not say that there is no data

### Requirement: Counts are verified
A number of transactions in an answer MUST come from a tool result, whatever its size.

#### Scenario: Wrong small count
- **Given** a tool result with 7 transactions
- **When** the model writes "You made 9 transactions"
- **Then** that sentence is not shown

### Requirement: An unanswered question gets an honest reply
The assistant MUST distinguish between having no data, not being able to show something, and not being able to work it out. When all of an answer was rejected, it MUST try once more before saying so. The system MUST record the reason a question was not answered, without its text, the answer or any amount.

#### Scenario: Rejected answer
- **Given** an answer whose every figure lacks a source
- **When** the second attempt uses figures from the tools
- **Then** the user sees only the second

#### Scenario: Cannot be worked out
- **When** the user asks something the tools cannot express
- **Then** the answer says that it could not be worked out, without figures, and the reason is recorded

### Requirement: Low cost for each question
The average cost of the recorded question set MUST be at most $0.0001 for each question, at the prices configured for the model that answered, while meeting its required score. A question that only asks for figures MUST NOT need more than one successful call to the model. The cost of each tenant MUST be recorded by day and model.

#### Scenario: Question about figures
- **When** the user asks how much they spent at a merchant last month
- **Then** the model is called once, and the answer has the same figures as the tool

#### Scenario: Known question
- **When** the user asks exactly one of the known questions
- **Then** it is answered from their current data without calling the model

#### Scenario: Asking why
- **When** the user asks why they spent more this month
- **Then** the model may be called a second time to explain the figures

#### Scenario: Another model answered
- **Given** the configured model is unavailable and another one answers
- **When** the cost is recorded
- **Then** it is recorded under the one that answered, at its price

## MODIFIED Requirements

### Requirement: Current tool catalog
The assistant MUST expose these tools:

- `find_transactions` — transactions by any combination of filters, in a chosen order, or the one at a position
- `analyze_transactions` — count, sum, average, lowest and highest, in groups, and compared with an earlier period
- `get_insights` — the explained summary of a period, with its forecast
- `get_budget` — the budget of the current month
- `get_credit_cards` — what each card owes, and when
- `propose_transaction` — a draft the user confirms; only offered when the user wrote an amount

New tools MUST be added via an OpenSpec change.

#### Scenario: Question without an amount
- **Given** a message with no amount
- **When** the assistant answers it
- **Then** every tool it is offered only reads
