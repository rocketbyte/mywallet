# Tasks — modernize-app-as-billete (server)

Parts 1, 2 and 3 do not depend on each other and can be released apart. Each reaches the app when it is in `dev`, which deploys it.

## 0. Before starting
- [x] 0.1 The owner asked for the name Billete. The trademark risk is in the app's proposal; it does not hold the work
- [x] 0.2 The owner asked for access for agents

## 1. Projected interest
- [ ] 1.1 `monthCosts` gives `ifUnpaid` also as interest and fees, with the same results as today
- [ ] 1.2 `projected` in the month, from `monthCosts` and `projectCard`; types and API documentation
- [ ] 1.3 Tests: the five cards in December and November, their total, no cards, shared wallet, another tenant, and the properties over 300 random cards
- [ ] 1.4 Test: `withInterest` and every earlier field of the answer are the same as before

## 2. Agents
- [ ] 2.0 Section 3.8, Agent access, in `CLAUDE.md`, which holds the project document: read-only, by personal key, one wallet
- [ ] 2.1 Registry of calculations with its schemas; the assistant takes `get_card_interest` from it
- [ ] 2.2 Keys: model with indexes on the hash and on the user, the three addresses, expiry, limits
- [ ] 2.3 `POST /api/mcp` with the official SDK: key, `Origin`, limit by key, wallet context, log without private data
- [ ] 2.4 Tests: each tool against its address of the API with equal figures; wrong input; expired, removed and foreign keys; a key in the address; a Firebase token; an agent key on another address
- [ ] 2.5 Test that fails if a tool of the registry can write
- [ ] 2.6 Check with Claude Code and the MCP Inspector, and write the steps to connect in the API documentation

## 3. Name
- [ ] 3.1 Instructions of the assistant and API documentation; test of the name

## 4. Finish
- [ ] 4.1 Builds, `npm run test:unit`, lint and `node scripts/openspec-sync.mjs check`. Lint needs about 4 GB: `NODE_OPTIONS=--max-old-space-size=4096 npm run lint`. `npm run test` is not the test command
- [ ] 4.2 **Owner:** after it reaches `dev`: `/api/insights/monthly-expenses` and `/api/agent-keys` answer 401 without a session, and `/api/mcp` answers 401 without a key
