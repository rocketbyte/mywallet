# API Conventions — Delta

## ADDED Requirements

### Requirement: Restrictive CORS policy
The API MUST restrict cross-origin browser access to an explicit allowlist of
origins read from configuration (`CORS_ALLOWED_ORIGINS`, comma-separated). The API
MUST NOT reflect an arbitrary `Origin` back as `Access-Control-Allow-Origin`. When
the allowlist is empty under `NODE_ENV=production`, the API MUST deny cross-origin
credentialed access rather than allowing all origins. Non-browser clients (no
`Origin` header) MUST continue to work.

#### Scenario: Request from an allowed origin
- **Given** `CORS_ALLOWED_ORIGINS` contains `https://app.mintly.example`
- **When** a browser at that origin makes a request
- **Then** the response includes `Access-Control-Allow-Origin: https://app.mintly.example`

#### Scenario: Request from a disallowed origin
- **Given** an origin not present in the allowlist
- **When** the browser makes a cross-origin request
- **Then** the response does NOT include an `Access-Control-Allow-Origin` for that origin and the browser blocks the read

### Requirement: Rate limiting on public and sensitive routes
The API MUST apply rate limiting. A baseline limit MUST apply to all routes, and a
stricter limit MUST apply to unauthenticated endpoints (`/api/gmail/webhook`, the
OAuth callback) and to expensive endpoints (`POST /api/chat`). Exceeding a limit
MUST return HTTP 429 using the standard error envelope.

#### Scenario: Client exceeds the chat limit
- **Given** a caller has exceeded the configured request budget for `POST /api/chat` within the window
- **When** they make another request
- **Then** the API responds `{ "error": "TooManyRequests", "message": "..." }` with HTTP 429

### Requirement: Bounded request bodies
The API MUST cap the size of JSON request bodies and MUST cap the **decompressed**
size of `Content-Encoding: gzip` bodies. A body exceeding the cap MUST be rejected
with HTTP 413 (standard error envelope) and MUST NOT be buffered to completion.

#### Scenario: Oversized JSON body
- **Given** a request whose JSON body exceeds the configured limit
- **When** the body parser runs
- **Then** the API responds with HTTP 413 and does not invoke the route handler

#### Scenario: Gzip decompression bomb
- **Given** a small gzip body that inflates beyond the decompressed cap
- **When** the decompression middleware runs
- **Then** decompression is aborted and the API responds with HTTP 413 rather than exhausting memory

### Requirement: Secrets excluded from request logs
Request/response logging MUST NOT record secret-bearing values: the `Authorization`
header, OAuth authorization codes, OAuth refresh/access tokens, private keys, and
passwords. These fields MUST be redacted (e.g. replaced with `[REDACTED]`) before a
log line is written, in both request bodies and headers.

#### Scenario: Linking a Gmail account
- **Given** `POST /api/gmail/link` is called with a `refreshToken` in the body
- **When** the request logger records the call
- **Then** the logged body shows `refreshToken: "[REDACTED]"` and the real token never appears in logs

### Requirement: Query and body operators rejected
For routes that build database queries from request input, scalar parameters MUST
be treated as scalars. Values supplied as objects or arrays in order to inject
query operators (e.g. `?category[$ne]=x`) MUST be ignored or rejected and MUST NOT
be passed through to the data store.

#### Scenario: Operator injection in a query parameter
- **Given** a request `GET /api/transactions?category[$ne]=groceries`
- **When** the controller builds the Mongo query
- **Then** the `category` filter is treated as absent or invalid (never `{ $ne: "groceries" }`) and no operator reaches the database
