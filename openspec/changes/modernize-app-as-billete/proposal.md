# modernize-app-as-billete

**Pairs with** `modernize-app-as-billete` in `mintly-app`, the design and the screens. This side ships first.
**Builds on** `add-monthly-expenses-view` and `rename-app-to-kualtico`, both already on `main`. Archive them before this one.

## Why
- The month says what its cards have charged, but not what its bills will cost if they are not paid. Each card closes and is due on its own days, so that
  interest often falls in the next month and today reads as 0: a card that closes on December 31 with 5,000 of purchases shows nothing in December, and
  adds 250.00 on January 31.
- The user wants their own AI agents to ask for these figures. Today only the assistant inside the app can, and an agent that does the sums itself gets them wrong.
- The app is now called Billete.

## What changes
- `financial-insights`: the month adds the **projected** interest of its bills, card by card, with the day each amount is charged. What is certain keeps its own figure.
- `agent-access` (new): a read-only MCP server over the calculations that already exist, with personal keys that the user creates and removes.
- `chat-assistant`: the assistant can answer about card interest, with the same calculation, and calls itself Billete.

## Impacted capabilities
- `financial-insights` (ADDED), `agent-access` (new, ADDED), `chat-assistant` (ADDED, REMOVED)

## Out of scope
- New formulas. Interest, fees and minimum payment stay as `add-credit-cards` defines them, from the regulator's method.
- Agents that create, change or delete data.
- Signing in from an agent with OAuth, which some web clients require. See `design.md`.
- Card colours: the server already accepts any `#RRGGBB`.
- The name of this project, its addresses and the Firebase project.
