# Design — AI Rate-Limit Backoff

## Why a workflow-orchestrated schedule (not a Temporal retry policy)

Temporal's activity `retry` policy only produces **geometric** backoff:
`delay(n) = min(initialInterval × backoffCoefficient^(n-1), maximumInterval)`.

The required schedule is `15, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300`
minutes. It doubles for the first two steps (15→30→60) and then increases
**linearly** by 30 each step (60→90→120…). No `(initialInterval,
backoffCoefficient, maximumInterval)` triple can reproduce a geometric head
with a linear tail. So the schedule cannot live in a retry policy; it must be
driven explicitly by the workflow using durable timers (`sleep`).

(The proposal calls this "exponential" colloquially; it is more precisely a
fixed/custom schedule. We treat the listed numbers as the contract.)

## Mechanism

1. **Detect 429 at the gateway.** `OpenAIGateway.extractStructuredData` already
   calls the OpenAI SDK, which throws `OpenAI.APIError` with `status === 429`
   (or `OpenAI.RateLimitError`) on rate limiting. The gateway catches this and
   rethrows a dedicated, named error — `AIRateLimitError` — so the type is
   stable regardless of provider wording. Optionally carry the provider's
   `Retry-After` for future use, but the spec mandates the fixed schedule, so we
   do not honour `Retry-After` for now.

2. **Make the activity surface it immediately.** Add `AIRateLimitError` to the
   `nonRetryableErrorTypes` of `PIPELINE_RETRY_POLICY`. This stops the existing
   3-attempt quick loop from consuming attempts on a rate limit; the failure
   propagates straight to the workflow as an `ActivityFailure` whose cause is an
   `ApplicationFailure` of type `AIRateLimitError`. Non-429 errors are
   unaffected and keep the existing short retries.

3. **Backoff loop in the workflow.** Wrap each AI step call
   (`classifyEmail`, `extractTransactionData`) in a helper that:
   - calls the activity;
   - on failure, checks whether the cause type is `AIRateLimitError`;
   - if yes and there are remaining waits, `await sleep(schedule[i])` then retry;
   - if not a rate-limit error, rethrow immediately (preserve current behaviour);
   - if the schedule is exhausted, rethrow → the pipeline ends `failed`.

   Because `classifyEmail` and `extractTransactionData` are separate activities
   invoked at different points in the workflow, wrapping each call site means a
   retry naturally resumes from the failed step only — already-completed steps
   are not re-run.

## Schedule constant

```ts
// constants.ts — minutes between rate-limited retries of an AI step.
// Geometric head (15,30,60) then +30 linear tail to 300. 11 waits, ~26.75h total.
export const AI_RATE_LIMIT_BACKOFF_MINUTES = [
  15, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300
] as const;
```

## Durability & resource use

`sleep()` registers a Temporal timer held by the server, not the worker. The
workflow is not in memory while waiting, so a sleeping run holds no worker slot
and the wait survives worker restarts/deploys — satisfying the "durable wait"
and "survives a worker restart" scenarios. The single-concurrency pipeline
worker is therefore not blocked by emails parked in backoff.

## Idempotency

Retries re-run `classifyEmail` / `extractTransactionData`, which are pure AI
reads with no side effects, so repetition is safe. `storeTransaction` still runs
once at the end and its existing `(userId, emailId)` dedup guarantees no double
write even across manual reruns. No new idempotency concerns.

## Trade-offs / risks

- **Long-lived workflows.** A rate-limited email becomes a workflow that may
  live ~27 hours. This is visible in the workflows API / Temporal UI as a
  running workflow sleeping on a timer. Acceptable and intended; operators can
  still terminate or reset it.
- **AI timeout interaction.** `PIPELINE_ACTIVITY_TIMEOUTS.AI_CALL` is 1 hour and
  `heartbeatTimeout` is 2 minutes. The 429 is raised fast (the provider rejects
  the request), well within those, so timeouts are not affected by the backoff —
  the waiting happens in the workflow between activity invocations, not inside
  an activity.
- **No early wake on recovery.** We always wait the next scheduled interval even
  if the provider recovers sooner. This matches the requested contract and keeps
  the design simple; a signal-based early wake is a possible later enhancement.
