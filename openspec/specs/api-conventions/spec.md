# API Conventions

## Purpose
Cross-cutting rules that every HTTP endpoint exposed by MyWallet MUST follow. These conventions establish the contract clients can rely on regardless of which capability owns the endpoint.

## Requirements

### Requirement: JSON request and response bodies
The API MUST accept and return `application/json` for all non-streaming endpoints. Field names in both directions MUST be `camelCase`. `snake_case` field names MUST be rejected as malformed input.

#### Scenario: Client sends camelCase body
- **Given** a client posts `{ "merchantName": "Acme" }` to a JSON endpoint
- **When** the request is parsed
- **Then** the controller receives `merchantName` as a property

#### Scenario: Client sends snake_case body
- **Given** a client posts `{ "merchant_name": "Acme" }` to a create-transaction endpoint
- **When** the request is validated
- **Then** the API responds with HTTP 400 and an error indicating the unexpected field

### Requirement: Bearer authentication on protected routes
Every route except `/api/health`, `/api/health/deep`, `/api/gmail/webhook`, and `/api/auth/:provider/callback` MUST require a Firebase ID token in the `Authorization: Bearer <token>` header. Missing or invalid tokens MUST return HTTP 401 with header `WWW-Authenticate: Bearer realm="MyWallet API"`.

#### Scenario: Request without Authorization header
- **Given** a client calls `GET /api/transactions` with no `Authorization` header
- **When** the auth middleware runs
- **Then** the response is HTTP 401, body `{ "error": "Unauthorized", "message": <reason> }`, header `WWW-Authenticate` set

#### Scenario: Request with expired token
- **Given** a client calls a protected route with a Firebase ID token that has expired
- **When** the auth middleware verifies the token
- **Then** the response is HTTP 401 so the client can refresh and retry

### Requirement: Standard error envelope
Every error response MUST be a JSON object containing `error` (machine-readable code, PascalCase or short slug) and `message` (human-readable). Validation errors MAY include `details` (array of field-level issues). Internal errors MUST NOT leak stack traces.

#### Scenario: Validation failure
- **Given** a `POST /api/budgets` body fails schema validation
- **When** the controller responds
- **Then** the body is `{ "error": "ValidationError", "message": "...", "details": [...] }` with HTTP 400

#### Scenario: Unhandled exception
- **Given** an internal exception escapes a controller
- **When** the error handler middleware runs
- **Then** the body is `{ "error": "InternalServerError", "message": "Something went wrong" }` with HTTP 500 and the stack is logged server-side only

### Requirement: Pagination contract
List endpoints that can return more than 50 items MUST accept `limit` and `offset` query params (or equivalent cursor) and MUST include a `pagination` object in the response with `total`, `limit`, and `offset`.

#### Scenario: Listing transactions with pagination
- **Given** a client calls `GET /api/transactions?limit=20&offset=40`
- **When** the response is built
- **Then** the body is `{ "transactions": [...], "pagination": { "total": N, "limit": 20, "offset": 40 } }`

### Requirement: Tenant scope is implicit
A client MUST NOT pass `userId` or `tenantId` in query strings or request bodies for routes that operate on the caller's own data. The server MUST derive the tenant from the verified ID token.

#### Scenario: Client tries to read another user's transactions
- **Given** a request to `GET /api/transactions` with a forged `?userId=other-user` query parameter
- **When** the controller resolves the tenant
- **Then** the parameter is ignored and only the caller's transactions are returned

### Requirement: OpenAPI documentation surface
The API MUST expose an OpenAPI 3 document at `/api/docs` (interactive UI) generated from in-source JSDoc annotations. Every route added to the system MUST include `@openapi` annotations describing its inputs, outputs, and error responses.
