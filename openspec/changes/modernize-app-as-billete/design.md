# Design — modernize-app-as-billete (server)

## 1. Calculated and projected interest

| Figure | Means | Field |
|---|---|---|
| **Calculated** | already certain in this month | `cardInterest.charged`, unchanged |
| **Projected** | what not paying adds, until the statement that charges for this month's bill | `cardInterest.projected`, new |

**The bill of a month** is the statement that closes in it. Its interest is charged one closing later, and only if it is not paid in full by its due date.

So for a month M and a card, the projection has at most two charges:

1. **The statement still to close in M**, if there is one: exactly today's `ifUnpaid`, which already leaves out what is certain.
2. **The statement that closes in M + 1**: interest and fees of the `none` choice of `projectCard` at that closing.

```
projected.total = ifUnpaid(M) + interest(none, closing M+1) + fees(none, closing M+1)
```

- **One assumption:** nothing more is paid from today, and nothing more is bought.
- **`withInterest` does not change.** What is charged in January belongs to January. The projection is a figure beside the month and is never added to it.
- **Loan interest is apart.** It is charged whether the bill is paid or not, so it is not a cost of not paying.
- **`evenIfPaid`** is the part that paying everything on time from today no longer avoids, from the `full` choice: the days that already passed on an overdue card.
- **`projected` is `null`** when the closing of M + 1 has passed for every card: by then that month's `charged` says what happened.
  A card for which it has passed is left out. Without cards, `total` is 0 and `cards` is empty.
- **Purchases after the closing** are in the next bill. `unbilled` says how much, so that nobody looks for them in this one.

### Contract: `GET /api/insights/monthly-expenses?month=2026-12`
Only this is added, inside `cardInterest`:
```jsonc
"projected": {
  "asOf": "2026-12-30",
  "total": 1850, "interest": 1850, "fees": 0,
  "evenIfPaid": 0,
  "cards": [
    {
      "cardId": "", "name": "Mastercard Blue",
      "balance": 10000,                                            // owed today, everything included
      "unbilled": 6000,                                            // bought since the last closing
      "toPayNow": { "amount": 4000, "dueDate": "2026-12-30", "isOverdue": false },
      "bill": { "closingDate": "2026-12-31", "dueDate": "2027-01-30", "isClosed": false },
      "charges": [
        { "closingDate": "2026-12-31", "interest": 200, "fees": 0 },
        { "closingDate": "2027-01-31", "interest": 500, "fees": 0 }
      ],
      "loanInterest": 0, "total": 700, "evenIfPaid": 0
    }
  ]
}
```
Charges of 0 are left out of `charges`. A card with a total of 0 is left out of `cards`. The address, its other fields and its number of queries stay the same.

### Worked examples (test fixtures)
Run against the current calculator as of 2026-12-30. All: limit 50,000 at 60% a year, minimum of one twelfth.

| Card | Calculated in Dec | Charged on Dec 31 | At the next closing | Projected |
|---|---|---|---|---|
| **A.** Closed Dec 20 with 18,000 + 420 of interest, due Jan 12; bought 3,000 on Dec 23 | 420.00 | – | Jan 20: 900.00 | **900.00** |
| **B.** Closed Nov 30 with 4,000, due Dec 30; bought 6,000 on Dec 5 | 0 | 200.00 | Jan 31: 500.00 | **700.00** |
| **C.** Closed Nov 30 with 8,000, due Dec 20 and paid on the 18th; bought 5,000 on Dec 10 | 0 | 0 | Jan 31: 250.00 | **250.00** |
| **D.** As A without the purchase, late fee of 500, loan of 12,000 at 24% with 3 of 12 billed | 420.00 | – | Jan 20: 900.00 + 500 of fee | **1,400.00**, and 185.24 of loan interest apart |
| **E.** As B but due Dec 20, so already overdue | 200.00 | 0 more | Jan 31: 500.00 | **500.00** |
| **All five** | **1,040.00** | | | **3,750.00** |

- E is the case that is easy to get wrong: its 200 are already calculated, so they must not be projected too.
- The same cards in November: A and D give `null` (their closing of December 20 passed), B 200.00, C 0, E 200.00 with 187.10 in `evenIfPaid`.

### Rules for every calculation
- **One place.** The app, the assistant and agents get the figure from the same function. None of them adds, multiplies or rounds.
- **Method:** the regulator's, already in `credit-card.cycle.ts`: average daily unpaid principal × annual rate ÷ 12, never interest on interest.
- **Rounding:** to cents at each charge, as a statement does, not at the end.
- **Days** are those of the wallet's timezone, and `asOf` says which one was used.
- **What is not known is `null`**, never 0.
- **To be tested over 300 random cards:** `total` is the sum of its charges; it is at least `ifUnpaid`; paying more never raises it; calculated and projected never share an amount.

## 2. Agents (MCP)

### The server
- `POST /api/mcp`, in this API. `/api` is already published, so the ingress does not change.
- **Without sessions.** The 2026-07-28 revision of the protocol removed them, and one POST per message fits a server that can restart at any time.
  Use the official TypeScript SDK, and check it with Claude Code and with the MCP Inspector, because clients of earlier revisions are still in use.
- An `Origin` header that is not allowed is refused with 403, as the protocol requires against DNS rebinding.
- It has its own check of access. A Firebase token does not open it, and an agent key opens nothing else in `/api`.

### Tools
Eight, all read-only. Each is one function that already exists, so there is no arithmetic here.

| Tool | Answers | From |
|---|---|---|
| `get_month` | what a month cost: with and without cards, every month, calculated and projected interest | monthly expenses |
| `get_card_interest` | only the interest of a month, card by card, with its dates | monthly expenses |
| `list_cards` | what each card owes, its minimum, its dates and its limit | cards |
| `project_cards` | up to 12 months paying all, the minimum or nothing | projection |
| `preview_payment` | what paying an amount to a card today would do | payment preview |
| `get_summary` | income, expenses, categories, comparison and forecast of a period | insights summary |
| `get_budget` | the budget and what is left | budget |
| `find_transactions` | transactions by date, category, text or card, with totals; 50 at most | transactions |

What makes the answers right for an agent:
- **Names and descriptions say when to use each one**, and what it does not do. An input that can only have some values lists them.
- **`inputSchema` and `outputSchema` come from the same zod schemas** as the API. The answer goes in `structuredContent`, and as text for clients that do not read it.
- **Every answer says its basis:** `asOf`, `currency`, `timezone` and `assumptions`, a list of short sentences such as "No new purchases".
- **An input that is wrong** returns `isError: true` and one sentence that says how to correct it, for example with the names of the cards that exist.
- **Annotations:** `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`. They are hints for the client. The protection is that
  the server has no tool that writes.
- **Text written by others**, such as a merchant's name or a note, is data. The description of `find_transactions` says so.

**One registry.** `services/calculations/` holds name, description, schemas and function. The MCP server publishes all of it. The assistant keeps its own short list, because each
definition is paid for in every message, and takes only `get_card_interest` from the registry.

### Keys
| | |
|---|---|
| **Form** | `blt_` and 32 random bytes. It is shown once, when it is created |
| **Stored** | its SHA-256, the last four characters, name, user, wallet, and when it was created, last used and expires. A fast hash is enough: the key is random, not a password |
| **Lasts** | 30, 90 or 365 days; 90 unless the user chooses |
| **Reads** | one wallet, with the access its user has now. Someone who leaves a shared wallet loses it, and a hidden budget stays hidden |
| **Limits** | 5 active keys for each user, 60 calls a minute for each key |
| **Sent** | only in the `Authorization` header. A key in the address is refused, because addresses end up in logs |

`GET`, `POST /api/agent-keys` and `DELETE /api/agent-keys/:id`, with the user's session. Removing a key stops it at once. The log has the tool, the key's last four characters, how long it took and the result;
never the amounts, the names or the key.

### Decisions
- **Personal keys, not OAuth, for now.** The protocol makes authorization optional and describes OAuth 2.1. That needs an authorization server with consent screens, which Firebase
  does not give. Keys work with clients that let the user set a header, such as Claude Code. Clients that only accept OAuth, such as connectors on the web, cannot connect yet: that is a later change.
- **Read-only.** An agent can be misled by the text of an email or a merchant. Without tools that write, the worst case is a wrong answer.
- **Rejected: a tool per address of the API.** An agent chooses worse among forty tools than among eight.
- **Rejected: a general calculator tool.** It would invite agents to rebuild the formulas with their own inputs, which is what this avoids.

## 3. Name
Only the words change: the assistant's instructions and the API documentation. Data, addresses and the project keep their names.

The project document, in `CLAUDE.md`, says that what it does not describe is out of scope, and it describes no access for agents. The owner asked for it, so this change adds section 3.8.

## Sources
- Interest: *Instructivo para la Aplicación del Reglamento de Tarjetas de Crédito*, 2013, as cited in `add-credit-cards`.
- [MCP, authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization), [transport](https://modelcontextprotocol.io/specification/latest/basic/transports/streamable-http), [tools](https://modelcontextprotocol.io/specification/latest/server/tools) and [annotations](https://blog.modelcontextprotocol.io/posts/2026-03-16-tool-annotations/).
