# Design — add-composable-finance-tools

```
question → model → tool → query interface → MongoDB
              ↑                                │
              └── figure checker ← results ────┘
```
The model understands the question. Code works out the figures and, for most questions, **writes the answer too** (section 6). The model never adds, counts, writes a
query or chooses whose data is read.

## 1. Time and order
`transactionDate` stays the only date. A new field, `timeSource`, says how far to trust its time:

| `timeSource` | The bank gave | `transactionDate` is | Order is exact |
|---|---|---|---|
| `stated` | day and time | what it gave | yes |
| `email_day` | only the day, and the email arrived on that day | the time of the email | no |
| `email` | no usable date | the time of the email, as today | no |
| `day` | only the day, and the email arrived on another | 12:00 of that day, as today | no |

- A transaction entered by a person is `stated` if it came with a time, otherwise `day`. A copy made by the recurring job is `day`.
- "That day" is in the timezone of the wallet.

### Duplicates: the rule must change with it
Today two emails about one purchase, both with only the day, are both at 12:00 and match inside the 30-minute window. With `email_day` they would be
hours apart and the purchase would be stored **twice**. So:
- `day` and `email_day` match each other when the **day**, amount, currency and type are equal. This is what 12:00 did.
- Every other pair keeps the 30-minute window.

This keeps an existing limit: two real purchases of the same amount on the same day, at a bank that gives no time, count as one. It is not made worse.

### Existing rows
| The row | Becomes |
|---|---|
| exactly 12:00:00 in its wallet, and its email arrived that day | `email_day`, with the time of the email |
| exactly 12:00:00 otherwise | `day` |
| equal to the time of its email | `email` |
| anything else | `stated` |

- A purchase really made at 12:00:00 is treated as not exact: the safe mistake.
- A wallet that changed its timezone can have rows whose 12:00 is no longer 12:00. They would become `stated`, so the script looks for many rows at one same
  exact hour and lists those wallets for review instead of guessing.
- To undo it, `email_day` rows go back to 12:00.

## 2. Merchants
`merchantKey` groups the ways a bank writes one merchant. `merchant` is still what the user sees.

| Written | Key | Rule |
|---|---|---|
| `Uber *Trip`, `Uber` | `uber` | what follows `*` is left out |
| `Paypal *Netflix` | `netflix` | unless what precedes it is a payment processor |
| `Bravo #042`, `Bravo 00042` | `bravo` | store numbers: after `#`, or 3 digits or more at the end |
| `Uber Eats` | `uber eats` | **stays apart**: joining two merchants is worse than splitting one |
| `Forever 21` | `forever 21` | short numbers are part of the name |

It is derived by one function from `merchant`, written wherever `merchant` is, and can be recalculated at any time. Index: `{ userId, merchantKey, transactionDate }`.

## 3. Email text leaves the transaction
`rawEmailText` and `extractedData` are written and never read. They make each row larger and put private text in the collection the assistant queries.
New rows do not have them. Old ones lose `rawEmailText` **only if their email still exists**; the script reports the others and leaves them.

## 4. Query interface
```ts
interface TransactionQueries {
  find(wallet, filters, { sort, offset, limit }): Promise<{ rows, total }>;
  summarize(wallet, filters, { measures, groupBy, … }): Promise<Group[]>;
}
```
- The one production implementation, for MongoDB, is the only new code that knows the database. Another is not written until it is needed.
- It applies the wallet, currency, timezone and card payment rules, so that no tool can forget them. It reuses `countable`, `dayFilter` and `listQuery`.
- **Limits:** 5 seconds for each query, and 1,000 groups inside the database. Over that it fails with "narrow the period", never with part of a total.
- **No partial indexes, `$text`, `$facet`** or operators newer than MongoDB 4.4, the version the chart configures. Development uses 7.0 and would hide the error.
- **Decided against storing the local day and month.** They would save a conversion when grouping, but every row would be wrong between a change of timezone and
  the end of its recalculation. A move to a database without timezones can add them then.
- The ~48 files that already use the models are not rewritten.

### The AI and the database do not know each other
| Layer | May import | Must not import |
|---|---|---|
| Model adapter (chat, later MCP) | the list of tools, its own SDK | a database library, a model, a query |
| Tools | zod, the interfaces | an AI SDK, MCP, Express, mongoose |
| Interfaces | plain types | everything else |
| MongoDB implementation | mongoose, the interfaces | tools, an AI SDK |

- **Lint enforces the table** with `no-restricted-imports`. A rule that is only written down is broken by the first hurry.
- **Interfaces speak of the business:** filters, groups and days. No mongoose document, `ObjectId` or `$` operator crosses them.
- **Connected with `tsyringe`,** as the repositories already are. Changing the database changes one registration.
- **Proven by a second implementation, in memory and only for tests:** it is the separate calculation of section 7. The tools run on both with equal results.
- `get_insights`, `get_budget` and `get_credit_cards` receive their services through interfaces too. **Those services still use mongoose inside.**
  They are rewritten when the database moves, and the tools do not notice.
- **Moving the whole application is another change.** About 48 files use the models directly. If a move is near, `decouple-persistence` comes right after this one,
  with the interfaces and the tests in memory made here as its pattern. Mongoose stays until then.

## 5. Tools
`services/tools/` has one file for each tool and the list of all of them: name, description, zod input and output, `readOnly`, and the function. JSON Schema comes from zod 4.
A tool gets `{ wallet, canSeeBudget }` and its input. It knows nothing of the chat or of MCP. Each adapter chooses which tools it offers; the cut at 4,000 characters is the chat's.

### `find_transactions`
| Input | |
|---|---|
| `startDate`, `endDate` | days, both included |
| `type` | `income`, `expense`, `card_payment`. Without it: income and expenses |
| `category[]`, `merchant`, `text`, `minAmount`, `maxAmount`, `currency`, `source`, `paidWith`, `isFixed`, `needsReview` | `merchant` looks in the name and key; `text` also in the note |
| `sort` | `date`, `-date` (default), `amount`, `-amount` |
| `position` | the nth row in that order, from 1 |
| `limit` | 10; at most 20 |

The 4th of December 15 is `{ startDate: "2026-12-15", endDate: "2026-12-15", sort: "date", position: 4 }`.

### `analyze_transactions`
| Input | |
|---|---|
| the filters above | `type` is `expense` unless given |
| `measures` | `sum`, `count`, `average`, `min`, `max` |
| `averagePer` | `transaction` (default), `day`, `week`, `month`. Periods with nothing count as 0 |
| `groupBy` | up to two of `day`, `week`, `month`, `weekday`, `category`, `merchant`, `source`, `paidWith` |
| `compareTo` | `previous_period`, `previous_year` |
| `order` | of the groups, by the first measure: `highest` (default), `lowest`, and with `compareTo` also `increase`, `decrease`. Dates go in their order unless it is given |
| `minCount`, `minTotal`, `limit` | on the groups; 20 by default, at most 50 |

It returns the total of everything that matched, each group with its `sharePct`, and with `compareTo` the earlier value, `change` and `changePct`. Those are computed here because
the figure checker rejects any that the model works out.

### What both return
- `basis`: period, filters used, timezone, currency and `asOf`. The answer always says the period, so that the user can notice a misunderstanding.
- `transactionCount` and `cardPaymentCount`, always apart. **A card payment is not a transaction** in a count, a position or a total; it is only found by asking for its type.
- Counts cover every currency. Amounts are in the wallet's currency, with the others in `otherCurrencies`.
- **An order or a limit by amount is in one currency,** the wallet's unless another is asked for: 100 USD is not less than 5,000 DOP. `notCompared` says how many were left out.
- **Income and expenses are never added to each other.** Without a `type` there are only counts.
- `orderIsExact: false` when any row of the same day has a time that is not `stated`. The assistant must say that the order is approximate.
- `noData: true` when nothing matches, and `leftOut` when something does not fit.

### Fields
| Can be read | Never |
|---|---|
| day, time if `stated`, merchant, amount, currency, category, subcategory, type, source, note, fixed, recurrent, needs review | email text, subject or sender |
| bank, and the last four digits of the account | the account as it was typed |
| | identifiers, workflow, confidence, and any field not listed |

Each tool builds its output from the list, and the output schema is strict: a new field of the model stays private until someone adds it here.

## 6. The chat
The six definitions stay six: `find_transactions`, `analyze_transactions`, `get_insights`, `get_budget`, `get_credit_cards`, and `propose_transaction` when there is an amount.

### Cost: $0.0001 for an average question
Today a question takes two calls: one to choose the tool, and one to word the result, which sends everything again. The target needs one short call.

| Path | When | Calls |
|---|---|---|
| **Known question** | its text, without accents, case or punctuation, is exactly one of a fixed list, such as "how much did I spend this month" | 0 |
| **Figures** | almost every other one: the model chooses the tool, and code writes the answer from a template in English or Spanish | 1 |
| **Explanation** | the user asks why, or for an opinion on their figures. The model sets `explain` in its call, and then words the result | 2 |

Estimated with the prices published in January 2027, 800 tokens in and 80 out for the first call, and no discount for repeated text:

| Model | In / out for a million | Figures | Today's two calls (1,300 in, 200 out) |
|---|---|---|---|
| `gpt-oss-120b`, today's | $0.33 / $0.71 | $0.00032 | $0.00057 |
| `gpt-oss-20b` | $0.17 / $0.36 | $0.00017 | $0.00029 |
| **`gemini-2.5-flash-lite`** | $0.10 / $0.40 | **$0.00011** | $0.00021 |

So `gemini-2.5-flash-lite`, already in the gateway, is the first candidate, and known questions bring the average under the target. **These are estimates: task 4.6 measures them.**
The cheapest model that passes section 7 is used. A cheaper one that fails is not.

Limits that hold the cost:
- **700 tokens** for instructions and tools together, instead of 1,200. Before this change they were about 460; with the two tools they are about 1,020, so **this is not met yet**. A question takes about 2,200 tokens in two calls, against 1,300 before. One call (answers written by code) halves that.
- **History:** the last two exchanges, at most 300 tokens, instead of six and 1,500. It is enough for "and in May?".
- **150 tokens out** for the first call, 300 for an explanation, and the lowest reasoning effort on models that have one: hidden reasoning is output too.
- **Three calls** at most for a message, a correction included.
- Instructions and tools go first and never change, so that a provider can discount them. The estimate does not count on it.
- **A known question must match exactly.** Guessing the meaning in code would save a hundredth of a cent and could answer another question.
- **The free tier of a provider is not used:** it can allow the use of what is sent to train models, and these are bank data.

The cost in dollars is recorded for each tenant, day and model, from a table of prices in the configuration. It uses the model that **answered**, which the gateway may have changed;
today the configured one is recorded.

**When code writes the answer:** after a round where every lookup worked and none set `explain`. The model continues when a lookup failed, when it set `explain`, or when the message asks for a comparison and the lookup
has only one period. `get_insights` takes `about` (savings, forecast, daily limit, payments, unusual), because its result holds more than what was asked. The language is the one of the message, English or Spanish, and of the profile when the message does not show it.

**Code that writes the answer is also more accurate:** there is no figure for a model to change. The checks below remain for explanations and for answers without a tool.

- **Counts are checked.** A number next to a word such as "transactions" or "compras" must be a count in the results, whatever its size.
- **One more attempt.** When every sentence was held back, the model is told which figures had no source and answers once more. Only when nothing was shown yet, because text that
  was streamed cannot be taken back. It counts as one of the rounds.
- **Three different replies:** there is no data; that cannot be shown; it could not be worked out.
- **Ambiguity.** A date without a year is the latest one that has passed, and the answer says the year.
- **What could not be answered is counted** with a reason (`figures_rejected`, `no_tool`, `tool_failed`, `too_large`) and the names of the tools. Never the question, the answer or an amount.

## 7. How it is proven
1. **Queries against a second calculation.** 300 random wallets, with several currencies, timezones, card payments and equal times. The expected result is worked out from the rows in
   plain code, without the database. Every figure must be equal. A future database has to pass the same tests.
2. **The questions.** 50 more, half in Spanish, among them both of the owner's examples, and questions with no answer. Required: **every figure right**, and no invented one.
   Whether the model chose the right tool is reported apart; at least 9 of 10 answers must be right, as `eval:ai` already requires.
3. **The same questions on the fallback models.** One that fails is not used for the chat.

## 8. Known limits
These stay, and the assistant must be honest about them:
- **The model can misunderstand a question.** The figures are then right for another question. Showing the period and filters is the defence, not a cure.
- **The order within a day is only as good as what the bank sends.**
- **What was never received cannot be answered:** cash that was not entered, or an email that did not arrive.
- **Some questions do not fit,** such as "what do I buy after payday?". They get "I could not work it out", and the count of section 6 says which to add.
- **Search is by text, not meaning.** "Streaming" does not find Netflix unless the category does.
- **Answers written by code sound alike.** It is the price of one call. Explanations are still worded by the model.
- **The database is one instance of a version that is no longer updated.** Nothing here fixes that.

## 9. Rejected
| | Why |
|---|---|
| The model writes queries | A forgotten rule gives a believable wrong number, or another user's data |
| One tool for each question | It never ends, and every definition is paid for in every message |
| Cube, Drizzle Cube, MCP Toolbox | A service to run, or SQL only, and none has the rules for cards, order or checking |
| An ORM for both MongoDB and SQL (checked January 2027) | None hides grouping, which is most of this. Prisma 8 supports MongoDB in early access, with another query builder for its totals; version 7 does not support it. MikroORM and TypeORM take a raw MongoDB pipeline. Drizzle has no MongoDB. The interface is needed with any of them, and mongoose already works behind it |
| Vercel AI SDK, for now | Popular and open, and it would fit in the chat adapter only. It needs Node 22, while this project allows 20, and would replace the text protocol, token counting and checks that work. Tools do not depend on it, so it can be adopted later |
| A model that runs in the cluster | No cost for each token, but the small one that fits is the least able to choose a tool, and the slowest |
| Embeddings | They find similar text; they do not count or add |
| MCP between the app and its own assistant | One more network call and login, and nothing gained |
| Monthly summary tables | They can differ from the rows. Only if a measured query is slow |
