# Transaction Pipeline — Delta

## ADDED Requirements

### Requirement: Long-backoff retry on AI rate limiting
The pipeline MUST NOT fail immediately when an AI-calling step (`classifyEmail` or `extractTransactionData`) fails because the AI provider reports a rate limit (HTTP 429 / provider rate-limit error); it MUST instead wait and retry the same step on the fixed schedule below.

Concretely, on a rate-limit failure the pipeline MUST wait and then retry the
failed step, using this fixed schedule of inter-attempt delays, in minutes:

`15, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300`

This yields up to **11 retries** after the initial failed attempt (12 attempts
total). The waits MUST be durable so they survive worker restarts and
redeployments, and MUST NOT hold a worker execution slot while idle. Each retry
MUST re-run only the failed step; steps that already succeeded MUST NOT be
repeated.

A rate-limit failure MUST be distinguishable from other failures: validation,
malformed-output, authentication, and any non-429 errors MUST keep their
existing short retry behaviour and MUST NOT trigger the long backoff schedule.

If the step is still rate limited after the final (300-minute) wait, the
pipeline MUST give up and return `status: "failed"`.

This requirement applies only to the AI-calling steps. `storeTransaction` does
not call the AI gateway and is unaffected.

#### Scenario: Rate limit clears after waiting
- **Given** `classifyEmail` fails with a provider rate-limit (HTTP 429) error
- **When** the pipeline waits 15 minutes and retries, and the provider now has capacity
- **Then** the step succeeds and the pipeline proceeds normally with no transaction lost

#### Scenario: A non-rate-limit error is not subject to long backoff
- **Given** `extractTransactionData` fails with a malformed-output / validation error (not 429)
- **When** the pipeline handles the failure
- **Then** the existing short retry policy applies and the long 15→300 minute schedule is NOT used

#### Scenario: Wait survives a worker restart
- **Given** the pipeline is waiting out a 60-minute rate-limit backoff
- **When** the worker process is restarted or redeployed during that window
- **Then** the wait resumes and the retry still fires at the scheduled time (no lost or duplicated wait)

#### Scenario: Each retry resumes from the failed step, not the start
- **Given** `classifyEmail` already succeeded and `extractTransactionData` is being retried under rate-limit backoff
- **When** a backoff retry fires
- **Then** only `extractTransactionData` runs again; `classifyEmail` is not re-invoked

#### Scenario: Schedule exhausted while still rate limited
- **Given** every attempt across the full schedule (initial attempt plus all 11 waits up to 300 minutes) returns a rate-limit error
- **When** the final retry still fails with 429
- **Then** the pipeline returns `{ status: "failed" }` and stores no transaction
