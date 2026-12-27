# Tasks — add-credit-cards

## Implementation
- [ ] Pure card calculation module (cycle dates, interest, fees, minimum, payment split, loans)
- [ ] Credit card model; `creditCardId` and `cardRole` on transactions
- [ ] Card service, controller, routes and API docs
- [ ] Link transactions on manual create/update, ingestion, recurring copies and card registration
- [ ] Exclude card payments from every income and expense total
- [ ] Add card costs to the budget balance

## Tests
- [ ] Reproduce annexes I–IV of the regulator's method
- [ ] Month-end cycle dates, loans, over-limit, payment split
- [ ] Tenant isolation, sensitive-data rejection, payment not double-counted, budget cost

## Cross-repo handoff
- [ ] Verify the mintly-app change against the running API
