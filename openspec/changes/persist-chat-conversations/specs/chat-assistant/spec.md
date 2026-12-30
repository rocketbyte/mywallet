# Chat Assistant — Delta

## ADDED Requirements

### Requirement: Conversations are kept
Every question sent in a conversation and its answer MUST be stored on the server before the answer is reported as finished. They MUST be available from any device where the same person signs in, and MUST be kept until that person deletes them.

#### Scenario: Another device
- **Given** a conversation held on the web
- **When** the same person opens the assistant on their phone
- **Then** the conversation is there with its questions, answers and proposals, in order

#### Scenario: The answer cannot be stored
- **When** storing the finished answer fails
- **Then** the stream ends with the error `ANSWER_NOT_SAVED`, and never with `done`

#### Scenario: The question cannot be stored
- **When** the storage is not available as a question arrives
- **Then** the request fails with 503 and the model is not called

### Requirement: A conversation is private to its owner
Conversations MUST be readable, continued and deleted only by the person who wrote them. A conversation of someone else MUST answer exactly like one that does not exist. Read-only members MUST NOT reach the conversations of the wallet's owner.

#### Scenario: Another person's id
- **Given** the id of a conversation of another user
- **When** a signed-in user asks for its messages
- **Then** the answer is 404, the same as for an id that does not exist

#### Scenario: Read-only member
- **Given** a member acting in a shared wallet
- **When** they ask for conversations
- **Then** the answer is 403

### Requirement: Conversations are encrypted at rest
Questions, answers, titles and proposals MUST be stored encrypted with a key that is not in the database and is used for nothing else. An encrypted text MUST NOT open for another user or in another message. The key MUST be replaceable without losing conversations.

#### Scenario: Copy of the database
- **Given** a copy of the database without the key
- **When** someone reads the stored conversations
- **Then** they find no question, answer, title, merchant or amount

#### Scenario: Key replaced
- **Given** conversations stored under the earlier key
- **When** a new key is in use
- **Then** they still open, and new messages use the new key

### Requirement: Private data is not spread
Full card numbers, card security codes and PINs MUST be masked before a message is stored or sent to the model. The results of tools MUST NOT be stored with the conversation. The text of messages MUST NOT appear in logs, and the answers that carry it MUST NOT be cached.

#### Scenario: Card number in a message
- **When** the user writes a full card number
- **Then** the stored question and the one the model receives show only its last four digits

#### Scenario: Logs
- **When** an answer fails or a stored text cannot be opened
- **Then** the log line has the ids and the reason, and no part of the conversation

### Requirement: Sending again is safe
A question sent again with the same id MUST NOT appear twice. When its answer was complete, that answer MUST be returned without calling the model.

#### Scenario: Connection lost after the answer
- **Given** an answer that was stored but did not reach the user
- **When** the app sends the same question again
- **Then** the same answer arrives, no tokens are used, and the conversation has it once

#### Scenario: Question with a card number
- **Given** a question with a full card number, stored with only its last four digits
- **When** the app sends the same question again with the same id
- **Then** it is recognised as the same question, and not rejected

#### Scenario: Try again after saving a proposal
- **Given** an answer that was cut off after proposing an expense, and that expense already saved
- **When** the user tries again and the assistant drafts the same expense
- **Then** the conversation shows it once, as saved

#### Scenario: Two attempts at once
- **Given** an answer in progress
- **When** the same question is sent again
- **Then** only the answer of the last attempt is kept

### Requirement: Conversations are read in pages
The list of conversations and the messages of one MUST be returned in pages of at most 50, latest first, with a cursor for the next. Reading a page MUST NOT cost more in a longer conversation.

#### Scenario: New messages while reading back
- **Given** a user reading earlier pages
- **When** new messages arrive in that conversation
- **Then** no earlier message is repeated or skipped

### Requirement: The owner can delete conversations
A person MUST be able to delete one conversation or all of theirs. Deleting MUST remove their text from the database for good, and MUST NOT delete the transactions saved from them.

#### Scenario: Delete one
- **When** the user deletes a conversation
- **Then** no device shows it any more, and its saved transactions stay in Activity

#### Scenario: Deleted while answering
- **Given** an answer in progress
- **When** its conversation is deleted
- **Then** the answer is not stored

### Requirement: Earlier figures are looked up again
Amounts in turns from an earlier day MUST NOT count as verified in a new answer, nor as an expense the user is reporting now.

#### Scenario: Back after a month
- **Given** an answer of November that said "you spent RD$5,000 this month"
- **When** the user asks in December "and now?"
- **Then** the answer uses figures looked up in December

## MODIFIED Requirements

### Requirement: SSE streaming endpoint
`POST /api/chat` MUST accept `{ conversationId, messageId, message }` and respond with a Server-Sent Events stream. The first message of an unknown `conversationId` MUST create that conversation. The connection MUST stay open until the assistant completes, errors, or the client aborts. A request without `conversationId` MUST keep working with the client's `history`, and MUST NOT be stored.

#### Scenario: Client asks "how much did I spend on food this month?"
- **Given** an authenticated client opens `POST /api/chat` with the question
- **When** the assistant processes the turn
- **Then** the response is a stream of SSE frames terminating in a `done` frame

#### Scenario: Installed older app
- **Given** an app that sends only `message` and `history`
- **When** it asks a question
- **Then** it is answered as before

### Requirement: SSE event types
The server MUST emit only these event payload types:

- `{ type: "delta", text }`
- `{ type: "tool_call", id, name, input }`
- `{ type: "tool_result", id, output, isError? }`
- `{ type: "proposal", id, transaction }`
- `{ type: "done", reason }`
- `{ type: "error", error, message, requestId? }`

#### Scenario: Answer with a lookup
- **When** the model looks something up and answers
- **Then** `tool_call` and `tool_result` arrive before the `delta` events with the text of the answer

#### Scenario: Proposal
- **When** the user reports an expense
- **Then** the `proposal` event carries a draft to confirm and an id, and reading the conversation later returns the same proposal with that id

#### Scenario: End of the stream
- **When** the stream ends without the client closing it
- **Then** the last event is `done`, once the answer is stored, or `error`

### Requirement: Conversation history rolling window
The model MUST receive the most recent turns of the stored conversation, limited in number and tokens. When a `conversationId` is sent, turns supplied by the client MUST be ignored.

#### Scenario: Invented history
- **Given** a request with a `conversationId` and a `history` holding an invented answer of the assistant
- **When** the assistant answers
- **Then** the invented answer has no effect

### Requirement: Abort handling
When the client aborts the SSE connection, the server MUST stop streaming, abort any in-flight model call, and MUST NOT execute any further tool calls. What was written until then MUST be stored and marked as stopped.

#### Scenario: User navigates away mid-stream
- **Given** an active SSE stream from the chat endpoint
- **When** the client closes the connection
- **Then** the server detects the abort and cancels the upstream LLM call within one event loop tick

#### Scenario: Seen from another device
- **Given** an answer that was stopped halfway
- **When** the conversation is opened on another device
- **Then** it shows the text received, marked as incomplete
