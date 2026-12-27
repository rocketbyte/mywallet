# Tasks — add-credit-cards

## Implementation
- [x] Pure card calculation module (cycle dates, interest, fees, minimum, payment split, loans)
- [x] Credit card model; `creditCardId` and `cardRole` on transactions
- [x] Card service, controller, routes and API docs
- [x] Link transactions on manual create/update, ingestion, recurring copies and card registration
- [x] Exclude card payments from every income and expense total
- [x] Add card costs to the budget balance

## Tests
- [x] Reproduce annexes I–IV of the regulator's method
- [x] Month-end cycle dates, loans, over-limit, payment split
- [x] Tenant isolation, sensitive-data rejection, payment not double-counted, budget cost
