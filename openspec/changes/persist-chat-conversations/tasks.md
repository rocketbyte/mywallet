# Tasks — persist-chat-conversations (server)

## 1. Storage
- [ ] 1.1 Take the cipher out of `credential-cipher` so that it accepts a key set and a context; stored credentials still open, with a test on one written before
- [ ] 1.2 `CHAT_ENCRYPTION_KEY` and its previous keys: start-up check, `.env.example`, Helm secret and its example; the chart does not render without the first, with a test or a recorded `helm template`
- [ ] 1.3 Models and indexes of both collections; a store that is the only code reading or writing them, and that requires `userId` in every call
- [ ] 1.4 Tests: a text moved to another user, conversation, message or field does not open; an old key opens; a wrong key fails without the text in the log
- [ ] 1.5 Script that encrypts again under the current key, in batches, repeatable, with `--dry-run`

## 2. Conversation
- [ ] 2.1 `POST /chat` with both ids: the four cases of the table, and the request without ids as today
- [ ] 2.2 Store at the start and at the end, before `done`; `stopped`, `failed`, `interrupted`, the 2-minute limit, and shutdown
- [ ] 2.3 Context from the database; the date rule for earlier days, with a test that an old amount is not repeated as a fact
- [ ] 2.4 Mask card numbers, codes and PINs before storing and before the model, in questions and answers
- [ ] 2.5 Tests: retry after a lost connection, retry of a complete answer without a model call, two attempts at once, deleting during an answer, database down before and after the model
- [ ] 2.6 A new attempt keeps saved proposals and does not offer the same transaction again

## 3. Routes
- [ ] 3.1 List, read, delete one, delete all, dismiss, with schemas, API docs and `no-store`
- [ ] 3.2 Each route in the access table test: signed out, another user, member, owner
- [ ] 3.3 Pages: no message repeated or skipped while new ones arrive; a cursor that was altered is a 400

## 4. Proposals
- [ ] 4.1 `proposalId` in `POST /transactions`; two requests at the same moment create one transaction and one alert
- [ ] 4.2 Mark as saved, and repair on the second request; save one that was dismissed

## 5. Finish
- [ ] 5.1 The recorded question set scores the same or better, with no more input tokens
- [ ] 5.2 One user with 2,000 conversations and one conversation of 20,000 exchanges: query plans use the indexes and read at most `limit` + 1; note the real size per exchange
- [ ] 5.3 Update the domain model and the routes in `openspec/project.md`
- [ ] 5.4 Builds, lint, unit tests and `node scripts/openspec-sync.mjs check` pass

## 6. Release — only the owner can do these, after the pull request
- [ ] 6.1 **Owner:** automatic daily backup off the machine, and one restore tested
- [ ] 6.2 **Owner:** create `CHAT_ENCRYPTION_KEY`, add it to the GitHub secret `HELM_VALUES_SECRETS` and keep a copy outside the cluster, before this reaches `dev`
- [ ] 6.3 **Owner:** bring `main` into `dev`, which deploys, then confirm that `GET /api/chat/conversations` without a session answers 401, not 404. Only then release the app
