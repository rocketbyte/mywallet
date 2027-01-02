# Tasks — add-transaction-options-menu

## Implementation
- [x] Add a backend-owned canonical category module (`shared/categories.ts`): ordered `{ key, label }` list, `TRANSACTION_CATEGORY_KEYS`, `isTransactionCategoryKey`, `TRANSACTION_TYPES`, `isTransactionType`. Export from `shared/index.ts`.
- [x] Extend `CreateTransactionInput` with `transactionType?`, `currency?`, `subcategory?` (keep `isIncome?` for backward compat).
- [x] `TransactionService.update`: honor `transactionType` directly (preferred over `isIncome`); support `currency`, `subcategory`.
- [x] `TransactionService.listCategories`: return the canonical taxonomy.
- [x] `TransactionController.getCategories`: serve `GET /api/transactions/categories`.
- [x] Validate `category` and `transactionType` in create + update handlers; reject invalid with HTTP 400.
- [x] Register `GET /transactions/categories` BEFORE `/:id` so it is not shadowed; document it and the patch body in the OpenAPI JSDoc.
- [x] Update `project.md` API surface to list the categories endpoint.

## Tests
- [ ] API test: `GET /transactions/categories` returns all canonical keys once, in order.
- [ ] API test: `PATCH /:id { transactionType: "credit" }` flips the row and the balance endpoint counts it as income.
- [ ] API test: `PATCH /:id { category: "snacks" }` and `{ transactionType: "refund" }` each return 400 and leave the row unchanged.

## Cross-repo handoff
- [ ] Backend deploy MUST land before the mintly-app side is archived.
- [ ] Archive both change folders the same day once verified.
