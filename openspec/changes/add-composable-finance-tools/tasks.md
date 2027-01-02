# Tasks — add-composable-finance-tools

Parts 1 and 2 go first. Part 3 can be built at the same time as part 2, and part 4 needs both.

## 0. Before starting
- [ ] 0.1 **Owner:** confirm the version of MongoDB that runs in production; the chart says 4.4.18
- [ ] 0.2 **Owner:** automatic daily backup off the machine, and one restore tested. Nothing in 1.6 to 1.8 runs on real data before this
- [ ] 0.3 **Owner:** confirm that a card payment is counted apart from transactions

## 1. Data
- [ ] 1.1 `timeSource` in the model, the pipeline, the API and the recurring job; time of the email when only the day is given
- [ ] 1.2 Duplicate rule by day for `day` and `email_day`. Tests: two notices of one purchase hours apart, a stated time, no date, and around midnight in the wallet's timezone
- [ ] 1.3 `merchantKey` from one function, written with every `merchant`, with its index. Tests: the table of the design, and that applying it twice changes nothing
- [ ] 1.4 Stop writing `rawEmailText` and `extractedData`
- [ ] 1.5 Main merchants of the insights grouped by `merchantKey`
- [ ] 1.6 Script for `timeSource`: `--dry-run`, in batches, repeatable, `--undo`; reports wallets that may have changed timezone
- [ ] 1.7 Script for `merchantKey`: `--dry-run`, and a list of the names it joins, for a person to read
- [ ] 1.8 Script that removes the email text only where the email exists; `--dry-run`, and a count of the rows it leaves

## 2. Queries
- [x] 2.1 `TransactionQueries` and its MongoDB implementation, with the limits of time and groups, registered with `tsyringe`
- [x] 2.2 The implementation in memory, for tests, and 300 random wallets where both must be equal, in `test:unit`
- [x] 2.3 The same tests on MongoDB 4.4.18, through an address given by the environment (`TEST_MONGODB_URI`), and a job in CI that runs them. Passed on 4.4.18 and 8.2; the job itself has not run yet
- [x] 2.4 An index for each new query, and no row of another tenant. In the tests of the queries, not in `query-plans.test.ts`, which goes through HTTP

## 3. Tools
- [x] 3.1 Definition and list of tools; move `get_insights`, `get_budget` and `get_credit_cards` with the same results as today
- [x] 3.2 `find_transactions` and `analyze_transactions`; remove `query_transactions` and `get_spending_summary`, and move their tests
- [x] 3.3 Lint rules for the table of imports in the design, with a check that each one fails on a forbidden import
- [x] 3.4 The tools run on the implementation in memory, without MongoDB
- [x] 3.5 Tests: a field that is not listed never comes out, a tenant in the input is ignored, and every tool but the proposal is `readOnly`

## 4. Chat
- [ ] 4.1 Chat adapter and instructions, with no database import: the language and the wallet of the user reach it as data; measure their tokens against the limit of 700. Connected and without a database import. Measured: about 1,020 tokens with the proposal and 910 without (characters ÷ 4), so the limit is not met yet
- [ ] 4.2 Check of counts, one more attempt, and the three replies, in English and Spanish
- [ ] 4.3 Count of what could not be answered; test that no text or amount is in the log
- [ ] 4.4 50 more questions, recorded for runs without a model
- [x] 4.5 Answers written by code for each tool, in English and Spanish, with the period; test that every figure in them is in the result. Measured with the recorded questions: about 1,040 tokens in for a question without history, in one call, instead of about 2,170
- [ ] 4.6 `eval:ai` with each model of the cost table and each fallback. Write here the score, calls, tokens and **dollars for a question**. Choose the cheapest that passes
  - First run, `gpt-oss-120b`, 2027-01-02: 13 right of the 16 questions that reached the model, before the last two fixes. The quotas of Groq and Gemini ran out, so there is no complete score yet
- [ ] 4.7 Known questions without a call; the limits of history, output and calls. Done: `explain` with a second call
- [ ] 4.8 Cost in dollars by the model that answered, with the prices in the configuration. A model without a price is logged, not counted as free
- [ ] 4.9 **Owner:** new daily limit for each user. Today's 200,000 tokens allow about $0.02 a day

## 5. Finish
- [ ] 5.1 In `modernize-app-as-billete`: its list of calculations is the one of this change, `find_transactions` is this one, and `analyze_transactions` is added
- [ ] 5.2 Domain model and tools in `openspec/project.md`
- [ ] 5.3 Builds, `npm run test:unit`, lint and `node scripts/openspec-sync.mjs check`

## 6. Release
- [ ] 6.1 Deploy the code first: it reads rows with and without the new fields. Until 1.6 and 1.7 finish, a row without `timeSource` is not exact, and one without `merchantKey` groups by `merchant`
- [ ] 6.2 **Owner:** backup, each script with `--dry-run`, read its report, then run it: 1.6, 1.7, and 1.8 last
- [ ] 6.3 **Owner:** ask both examples in the app and compare them with the list of transactions
