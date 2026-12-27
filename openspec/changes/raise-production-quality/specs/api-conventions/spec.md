# API Conventions — Delta

## ADDED Requirements

### Requirement: Input is validated before use
Every endpoint MUST validate its body, query and path parameters against a schema before any database or workflow call. Unknown body fields MUST be rejected or ignored explicitly, and text and lists MUST have a maximum size.

#### Scenario: Amount that is not a number
- **When** a transaction is sent with `amount: "abc"`
- **Then** the API answers 400 with a message that names `amount`, and nothing is stored

### Requirement: One error shape
Every error MUST have `error` (a stable code), `message` (a sentence safe to show) and `requestId`. A response MUST NOT contain stack traces, addresses, model names or messages from other services.

#### Scenario: AI provider fails
- **Given** the AI gateway answers with an error
- **When** the user is waiting for the assistant
- **Then** they receive a generic message with the request id, and the detail is only in the logs

### Requirement: Logs without financial or personal content
Request logs MUST contain only method, route pattern, status, duration, request id and internal user id. Bodies, query values, email content, merchants, amounts and credentials MUST NOT be logged.

#### Scenario: Searching for a merchant
- **When** a user searches their transactions for a merchant
- **Then** the merchant's name does not appear in any log line

### Requirement: Fair limits behind a proxy
Rate limits MUST count per user on signed-in requests and per real client address on the others. A limited request MUST answer 429 with `Retry-After`.

#### Scenario: Two users behind one address
- **Given** two signed-in users who share an internet address
- **When** one of them reaches the limit
- **Then** the other can still use the API

### Requirement: Protection settings are required in production
In production the API MUST refuse to start when a setting that protects data or verifies a caller is missing, and MUST name the setting.

#### Scenario: Missing setting
- **Given** a production start without the credential encryption key
- **When** the process starts
- **Then** it exits with an error that names the setting, before it accepts requests

### Requirement: Clean shutdown
On a stop signal the API MUST stop accepting connections, finish open requests for up to 10 seconds, and then close its connections.

#### Scenario: Deploy during a request
- **Given** a request in progress
- **When** the process receives SIGTERM
- **Then** the request receives its complete response
