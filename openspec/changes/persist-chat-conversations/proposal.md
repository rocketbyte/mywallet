# persist-chat-conversations

**Depends on** `raise-production-quality` (assistant, route access, credential encryption), which is already in `main`.

## Why
- **The conversation is lost.** It lives only in the browser tab, or in the memory of the phone app. Another device, a new tab
  or a restart shows an empty assistant.
- **A proposal can be saved twice.** Whether a proposed expense was saved is known only by the device that saved it.
- **The server trusts the client's copy.** Every message carries the earlier turns, the assistant's included, and figures in
  those turns count as verified. A modified client can put words and amounts in the assistant's mouth.

## What changes
- `chat-assistant`: conversations are stored on the server, encrypted, for the person who wrote them. The app can list them,
  read them in pages and delete them. The model gets the stored conversation, not the client's.
- `chat-assistant`: sending again after a lost connection neither repeats a question nor pays for the same answer twice.
- `transactions-api`: a proposal creates one transaction, however many times and from however many devices it is saved.

## Impacted capabilities
- `chat-assistant` (ADDED, MODIFIED), `transactions-api` (ADDED)

## Out of scope
- Searching inside messages, renaming or sharing a conversation, exporting it, attachments.
- Memory between conversations: the assistant only knows the one that is open.
- Pushing messages live to a second open device. It sees them when it opens or returns to the assistant.
- Conversations for read-only members: the assistant stays for the owner of the wallet.
- Automatic database backups and a newer database version. See "Before release" in design.md.

## Cross-repo
`mintly-app` has the matching change, and its app side is already built against the contract in design.md. So names, statuses and
codes there are fixed: change one only together with the app.

**This one is deployed first**, and the app is not released until it answers on the server.
