# Workflows API

## Purpose
Operator-facing surface to start, observe, and cancel Temporal workflow executions without going through the Temporal UI.

## Requirements

### Requirement: Start an email-processing workflow
`POST /api/workflows/email-processing` MUST accept `{ searchQuery, maxResults?, afterDate? }` and MUST start an `emailProcessingWorkflow` for the caller's `userId` on the email-processing task queue. The response MUST include `{ workflowId, runId }`.

#### Scenario: Manual catch-up after a Gmail outage
- **Given** Gmail push was down for a window and some emails were missed
- **When** the operator posts `{ searchQuery: "from:bank after:2026/05/20" }`
- **Then** a new workflow is started, the response contains its `workflowId`, and processing proceeds

### Requirement: Inspect status
`GET /api/workflows/:workflowId` MUST return the current execution state: `{ workflowId, runId, status, startTime, closeTime?, result?, error? }`. `status` MUST be one of Temporal's documented values (`RUNNING`, `COMPLETED`, `FAILED`, `CANCELED`, `TERMINATED`, `CONTINUED_AS_NEW`, `TIMED_OUT`).

### Requirement: Cancel a running workflow
`POST /api/workflows/:workflowId/cancel` MUST request cancellation of the named workflow. The endpoint MUST return HTTP 202 (cancellation requested) regardless of whether the workflow has fully terminated yet. Calling it on an already-terminated workflow MUST return HTTP 409 with a body explaining the current state.

### Requirement: Caller can only act on own workflows
The system MUST refuse to start, inspect, or cancel a workflow whose input `userId` is not the caller's. Cross-tenant workflow access MUST return HTTP 404.

#### Scenario: Cross-tenant inspection
- **Given** Tenant A's user knows Tenant B's workflow id
- **When** they call `GET /api/workflows/<B's id>`
- **Then** the response is HTTP 404

### Requirement: Worker presence required
When the relevant Temporal task queue has no registered worker, start endpoints MUST return HTTP 503 with a clear message rather than silently queuing a workflow that nothing will process.
