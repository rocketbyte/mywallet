# Follow-ups — raise-production-quality

Found during the final reviews and left out, because they are outside this change.

## Worth doing first
- **Budget figures can leak to members.** In a wallet that hides its budget, a member can still
  read budget figures in `GET /api/analyses` and in the text of an over-budget alert.
- **Unit tests do not run in CI.** Only lint does. Add `npm run test:unit` to the workflow.
- **Two equal charges by email.** A second bank email with the same amount, currency and direction
  within 30 minutes counts as one purchase announced twice. A real double charge that arrives this
  way is dropped, so it never reaches the "possible duplicate" check.
- **A wallet in the wrong currency shows zeros.** Totals cover the wallet's currency, so a wallet
  left on USD with purchases in DOP shows 0, with the DOP amounts only under `otherCurrencies`.

## Smaller
- The base `chat-assistant` spec lists `get_balance` and `create_alert`, tools that never existed.
- An email whose own text reads like an order to the model ("ignore the instructions … $350") can
  lose that amount. It is rare, and the email is marked for review.
- `getTemporalClient()` can open two connections when two requests arrive at once after a start.
- 14 moderate and 1 low advisories remain in the production packages (`uuid`, `qs`, `semver`,
  `fast-xml-parser`, `@tootallnate/once`), below the "high" level this change set as its limit.
- `redoc-express` in `backend-apis` and several direct dependencies of `temporal-worker` are unused.
- The root `npm test` runs `jest`, which has no tests. The real command is `npm run test:unit`.
- `packages/temporal-workflows/prisma/` is no longer used by any code. The owner decides whether
  to delete it.
