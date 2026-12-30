# Design — persist-chat-conversations

## What is stored
Two collections. The unit is an **exchange**: a question together with its answer.

| `chat_conversations` | |
|---|---|
| `userId`, `conversationId` | the owner, and the id the app made. Unique together |
| `title` | the first question, cut at 80 characters. **Encrypted** |
| `lastMessageAt`, `createdAt` | server time |

| `chat_exchanges` | |
|---|---|
| `userId`, `conversationId`, `messageId` | `userId` + `messageId` is unique |
| `question`, `answer` | **encrypted** |
| `proposals[]` | `id`, `status` (`open`, `saved`, `dismissed`), `transactionId`, and the draft, **encrypted** |
| `status`, `failureCode` | `answering`, `complete`, `stopped`, `failed` |
| `attempt` | goes up with each retry |
| `askedAt`, `answeredAt` | server time |

**Why one document per exchange.** The database is a single instance without transactions, and a write to one document is
atomic: a question can never be separated from its answer, and a retry replaces the answer in place.

**Why not one document per conversation.** An array that grows without end reaches the 16 MB limit and is rewritten with every
message. MongoDB lists it as an anti-pattern.

**Never stored:** the results of tools (they hold bank data that already lives elsewhere), the instructions, the raw reply of
the provider, full card numbers, and card codes or PINs.

## Contract
All routes are `owner`, answer `Cache-Control: no-store`, and take the owner from the session, never from the request.

### `POST /api/chat`
```jsonc
{ "conversationId": "uuid", "messageId": "uuid", "message": "¿Cuánto gasté?" }
```
- The app makes both ids. The first message creates the conversation, so there are no empty ones and no extra request.
- `history` next to a `conversationId` is ignored.
- **Without `conversationId`** the request works as today: it uses `history` and stores nothing. This is for app versions
  already installed; remove it in a later change.
- One id without the other is a 400.
- The `proposal` event also carries its `id`. The other events do not change.
- `done` is sent only after the answer is stored. When storing it fails, the stream ends with `error: "ANSWER_NOT_SAVED"`.

| The `messageId` is | The server |
|---|---|
| new | stores the question, then calls the model |
| known, `complete` | sends the stored answer again, without the model: its text as `delta`, its proposals with the same ids, then `done` |
| known, any other status | answers again in the same exchange, as a new `attempt` |
| known, with another text or conversation | 409 `MESSAGE_ID_REUSED` |

- Texts are compared **after masking**, because only the masked one is stored. Otherwise a question with a card number could never be sent again.
- **A new attempt keeps the proposals already `saved`** and replaces the others. When the new answer drafts the same transaction as a saved one
  (type, amount, merchant and day), it keeps that id and status, so that Try again does not offer the same expense twice.

### Reading and deleting
| Route | Answer |
|---|---|
| `GET /api/chat/conversations?limit=20&cursor=` | `{ conversations: [{ id, title, lastMessageAt }], pagination: { limit, nextCursor } }`, latest first |
| `GET /api/chat/conversations/:id/messages?limit=30&cursor=` | `{ messages: [Exchange], pagination: { limit, nextCursor } }`, the latest page first, oldest to newest inside it |
| `PATCH /api/chat/conversations/:id/proposals/:proposalId` | body `{ "status": "dismissed" }`; 200 `{ proposal }`, also when it was dismissed before; 404 `PROPOSAL_NOT_FOUND`; 409 `PROPOSAL_ALREADY_SAVED` |
| `DELETE /api/chat/conversations/:id` | 204, also when it no longer exists |
| `DELETE /api/chat/conversations` | 204, deletes all of the caller's |

```jsonc
// Exchange
{
  "id": "uuid", "question": "", "answer": "", "askedAt": "2026-12-29T20:11:22Z",
  "status": "complete", "failureCode": null,
  "proposals": [{ "id": "uuid", "status": "open", "transactionId": null, "transaction": {} }]
}
```
- `limit` is at most 50. `nextCursor` is `null` on the last page and replaces `total` and `offset`: counting would read
  everything, and an offset skips or repeats rows while messages arrive.
- Reading a conversation that is not the caller's answers 404 `CONVERSATION_NOT_FOUND`, the same as one that does not exist.

### `POST /api/transactions` with `proposalId`
- The transaction's `emailId` becomes `chat-<proposalId>`. The unique index on `userId` + `emailId` already exists, so the
  database itself refuses a second one. The first request gets 201, and any later one the first transaction with 200, both as
  `{ transaction }`, and no second budget alert. A `proposalId` that is not a UUID is a 400.
- The transaction is created first and the proposal is marked `saved` after. If marking fails, saving again repairs it.
- A dismissed proposal can still be saved, from a device that had not seen it dismissed. It becomes `saved`.
- An id of a proposal that was deleted still saves the transaction: it is only a key against duplicates.

## Life of an answer
1. Check the minute limit. A known, complete `messageId` is answered from the database here, also at the daily limit. Then check the daily
   limit: when it is reached nothing is stored, as the model is not called.
2. Store the exchange as `answering`. If this fails, answer 503 and do not call the model.
3. Stream. **No write per piece of text**: one write at the start and one at the end.
4. Store the answer, its proposals and the status, only where `attempt` is still the same. An attempt that was replaced, or a
   conversation deleted meanwhile, writes nothing.

- **The user stops, or the connection drops:** the model is cancelled as today, and what was written is stored as `stopped`.
- **The server dies:** an exchange `answering` for more than 2 minutes is reported as `failed`, code `interrupted`. The time is
  checked when reading, so no job is needed. An answer takes at most 2 minutes; then it is cancelled and stored as `failed`.
- **The server is replaced:** open answers are stored before the database connection closes.

## What the model gets
- The last 12 messages and 1,500 tokens, as today, now read from the database: 6 exchanges, one indexed query.
- `stopped` and `failed` exchanges are left out.
- **Old figures are not facts.** A conversation can now go on weeks later, when "you spent 5,000 this month" is no longer true.
  Turns from an earlier day, in the wallet's timezone, carry their date, and their amounts do not count as verified or as
  something the user just reported. The assistant has to look them up again.
- Stored text is sent only as `user` or `assistant`, never as instructions.

## Security
| Risk | Protection |
|---|---|
| Someone asks for another person's conversation | every query has `userId` from the session; ids are never enough. A test covers each route |
| A read-only member reads the owner's chat | all routes are `owner` |
| The database or a backup is copied | AES-256-GCM on question, answer, title and drafts, with a key that is not in the database |
| An encrypted text is moved to another row | the user, conversation, message and field are part of the encryption, so it does not open |
| One key leaks | the chat has **its own key**, apart from the mailbox credentials |
| The key has to change | each text carries its key's id. The old key still opens; a script encrypts everything again, in batches |
| A card number, CVV or PIN typed in the chat | the number is masked to its last four digits and the code completely, before it is stored or sent to the model. `sensitive-data` already recognises both; it needs a function that masks |
| Text in logs | logs hold ids, status and sizes only, also when decryption fails |
| Too much use | the existing 20 messages a minute and the daily token limit; pages of at most 50; 4,000 characters a question |

- **Settings:** `CHAT_ENCRYPTION_KEY` and `CHAT_ENCRYPTION_KEY_PREVIOUS`, with the format of `TOKEN_ENCRYPTION_KEY`. With `NODE_ENV=production`,
  which the Raspberry Pi uses, the API does not start without the first. The Helm chart also refuses to render without it, with a message that
  names the setting: the deploy then fails before it changes anything, and the version that is running goes on. The cipher is shared with the credentials; their stored format does not change.
- **Not end-to-end encrypted.** The server must read the text to answer. Whoever controls both the server and the key can read it.
- **Not encrypted:** ids, dates, status. They are needed to search and order.

## Kept until the user deletes it
Conversations do not expire. The user can delete one or all. Deleting is final: exchanges first, then the conversation, so a failure
leaves it visible and it can be repeated. A message sent afterwards from a device that still showed it starts that conversation again,
with only the new message. Transactions saved from it stay. When an "erase my account" exists, it must include
both collections.

## Scale
- **Indexes**, all starting with `userId`, so they also serve as a shard key later:
  conversations `{ userId, conversationId }` unique and `{ userId, lastMessageAt: -1, _id: -1 }`; exchanges
  `{ userId, messageId }` unique, `{ userId, conversationId, _id: -1 }`, and `{ userId, 'proposals.id' }` partial.
- A page reads at most its `limit` + 1 documents, no matter how long the conversation is.
- The API keeps no state between requests, so more copies of it can run.
- **Size, an estimate to check in task 5.2:** about 1.2 KB per exchange. 1,000 people with 20 a day add close to 9 GB a year, without indexes.

## Rejected
- **Finishing the answer after the user leaves.** It needs a queue and a way to tell "stop" from "connection lost", and spends tokens
  on answers nobody may read. Retry covers it.
- **A key per user kept in a key service.** Better, but the cluster has no such service. The key's id in each text leaves room for it.
- **Uploading the conversations open in browsers today.** The server cannot know that the assistant's part is authentic.

## Before release
There is one server, a Raspberry Pi with real data. **A push to `dev` deploys to it by itself**, and `main` only builds images. So the pull request can be
merged into `main` at any time, but the two points marked "Needed" come before it reaches `dev`.

Storing the only copy on the server makes its database matter more. In the repository I found one MongoDB 4.4 instance on one disk
of 10 GB, and only a manual backup command.
- **Needed:** an automatic daily backup, kept off that machine, and one restore tested.
- **Needed:** `CHAT_ENCRYPTION_KEY` in the GitHub secret `HELM_VALUES_SECRETS`, where the deploy reads its settings, and a copy outside the cluster and
  apart from the backups. Without it the conversations cannot be opened.
- **Advised:** a supported MongoDB version, in its own change.

## Sources
[MongoDB: unbounded arrays](https://www.mongodb.com/docs/manual/data-modeling/design-antipatterns/unbounded-arrays/) ·
OWASP [cryptographic storage](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html),
[key management](https://cheatsheetseries.owasp.org/cheatsheets/Key_Management_Cheat_Sheet.html),
[object authorization](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/),
[resource limits](https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/),
[agent memory](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html)

OWASP also advises that agent memory expires. Here it does not, because the owner asked that conversations are kept; the
date rule above and deletion by the user cover part of that risk.
