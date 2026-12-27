# Chat Assistant

## Purpose
Conversational interface over the caller's own financial data. The assistant MUST be able to call tools that read transactions, summarize spending, and produce insights, all scoped to the authenticated tenant.

## Requirements

### Requirement: SSE streaming endpoint
`POST /api/chat` MUST accept `{ message: string, history?: ChatTurn[] }` and respond with a Server-Sent Events stream. The connection MUST stay open until the assistant completes, errors, or the client aborts.

#### Scenario: Client asks "how much did I spend on food this month?"
- **Given** an authenticated client opens `POST /api/chat` with the question
- **When** the assistant processes the turn
- **Then** the response is a stream of SSE frames terminating in a `done` frame

### Requirement: SSE event types
The server MUST emit only these event payload types:

- `{ type: "delta", text }` — incremental assistant text
- `{ type: "tool_call", id, name, input }` — a tool the model decided to invoke
- `{ type: "tool_result", id, output, isError? }` — result of a tool execution
- `{ type: "done", reason }` — terminal success
- `{ type: "error", message }` — terminal failure

### Requirement: Tenant-scoped tools
Every tool MUST receive the caller's `userId` from the server (never from the model) and MUST scope all data queries to that user. The model MUST NOT be able to read or summarize data outside the caller's tenant by manipulating tool inputs.

#### Scenario: Model emits a tool call with no userId
- **Given** the model produces `query_transactions({ category: "Food" })`
- **When** the tool executor runs
- **Then** the server injects the caller's `userId` server-side and the query returns only that tenant's rows

### Requirement: Current tool catalog
The assistant MUST expose at minimum these tools:

- `query_transactions(category?, type?, merchantContains?, startDate?, endDate?, limit?)` — returns up to `limit` recent transactions
- `get_spending_summary(startDate, endDate, groupBy?)` — aggregates totals; `groupBy ∈ {category, merchant, day}`
- `get_balance(startDate?, endDate?)` — income/expenses/net
- `get_budget(year?, month?)` — current budget snapshot
- `create_alert(kind, title, body)` — for tip/insight alerts

New tools MUST be added via an OpenSpec change.

### Requirement: Tool result size limit
Tool outputs returned to the model MUST be truncated to a configured character ceiling so a noisy result does not blow the context window. The truncation MUST be communicated back to the model in the result payload (e.g., `truncated: true`).

### Requirement: Bounded tool-call loop
The assistant MUST cap the number of consecutive tool-call/tool-result turns per request (default 5). When the cap is hit, the assistant MUST emit a final natural-language response based on the results collected so far.

### Requirement: Conversation history rolling window
The server MUST trim incoming `history` to the most recent N turns (configurable) before sending it to the model so token usage stays bounded across long sessions.

### Requirement: Abort handling
When the client aborts the SSE connection, the server MUST stop streaming, abort any in-flight model call, and MUST NOT execute any further tool calls.

#### Scenario: User navigates away mid-stream
- **Given** an active SSE stream from the chat endpoint
- **When** the client closes the connection
- **Then** the server detects the abort and cancels the upstream LLM call within one event loop tick

### Requirement: Errors do not leak provider details
When the upstream AI provider returns an error, the server MUST emit a single `{ type: "error", message }` frame with a sanitized human-readable message and MUST log the full provider response server-side only.
