# Tasks — add-monthly-expenses-view (server)

## 1. Projection
- [ ] 1.1 Pure function over `closeCycle` for the three choices, sharing the roll-forward with `cardStatus` instead of copying it
- [ ] 1.2 Tests: cards A, B and C of design.md to the cent; the balance property over random cards; the first closing with nothing paid equals `expectedCharges`; credit balance; over the limit; announced charges
- [ ] 1.3 `GET /credit-cards/projection` with its schema and API docs, registered before `/:id`

## 2. Month
- [ ] 2.1 Expenses by month and card role in the shared money rules; `withoutCards + onCards` equals `cashFlow.expenses` for the same month
- [ ] 2.2 `ifUnpaid` beside `costsInMonth`, with tests for: closes this month, closes next month, already past due, paid, announced by the bank
- [ ] 2.3 `null` and `isPartial` before the entered statement
- [ ] 2.4 `GET /insights/monthly-expenses` with its schema and API docs

## 3. Filter
- [ ] 3.1 `paidWith=card|other` in the transactions list and its totals, together with every other filter
- [ ] 3.2 The total of the filtered list equals the figure of the month, with a test

## 4. Finish
- [ ] 4.1 Both routes in the access table test: signed out, another tenant, member, owner
- [ ] 4.2 Query plans on 20,000 rows; add an index only if one is missing
- [ ] 4.3 Builds, lint and tests pass; `node scripts/openspec-sync.mjs check`
