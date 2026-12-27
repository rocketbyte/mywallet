# Results — raise-production-quality

Measured on 27 December 2026. No real model, Gmail account or production data was used.

## Tokens
| | Before | After | Change |
|---|---|---|---|
| Assistant, 20 questions, input tokens | 41,407 | 28,380 | −31.5% |
| Assistant, questions right | 14 of 20 | 20 of 20 | |
| Emails, right | not measured | 20 of 20 | |

**How:** the same 20 questions ran on the old and the new code against a local server that plays
recorded model answers. Tokens are estimated as characters ÷ 4 of what was sent. This proves what the
code sends, checks and stores. It does not prove how well a real model answers: run
`npm run eval:ai` against the real gateway for that.

Length of the instructions, in characters:

| Prompt | Before | After |
|---|---|---|
| Classify an email | 1,841 | 921 |
| Extract a transaction | 4,395 | 2,040 |
| Store step | 84 | 6 |
| Daily analysis | 3,631 | 1,236 |
| Monthly analysis | 4,795 | 1,146 |

## Query times
One tenant with 20,000 transactions, on a local in-memory MongoDB. Every query uses an index and none
scans a collection. The slowest took 75 ms, in the summary of a full year.

## Checks
| Check | Before | After |
|---|---|---|
| Tests | 258 passed | 486 passed, 0 failed |
| Type errors | 0 | 0 |
| Lint errors | no configuration | 0 |
| Critical or high advisories, production packages | 28 | 0 |

The tests and type check pass on the new packages and on the ones installed before this change.
14 recorded workflow histories replay on the new code, 12 of them recorded on the old code.

## Not run
- `npm run eval:ai` against a real model.
- Signed-in requests through the running app, which need a Firebase account. The real routers were
  tested with a test user and an in-memory MongoDB instead.
- `helm template`: Helm is not available here.
- A real Gmail account, end to end.
