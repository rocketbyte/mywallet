# Add AI Rate-Limit Backoff to the Transaction Pipeline

## Why

When an email is processed, the pipeline's two AI steps (`classifyEmail`,
`extractTransactionData`) call the LiteLLM/OpenAI gateway. When the provider is
rate limited it returns HTTP 429. Today that error is treated like any other
transient failure: the activity retry policy makes **3 attempts a few seconds
apart** and then the pipeline fails with `status: failed`. The email is never
turned into a transaction, and there is no operator-visible recovery — the only
fix is a manual rerun.

Provider rate limits clear on the order of minutes-to-hours, not seconds. A
handful of sub-minute retries cannot outlast a real rate-limit window, so
legitimate transaction emails are silently dropped whenever the AI backend is
saturated (which, on the home k3s/Ollama/LiteLLM setup, is common).

We want a rate-limited AI step to **wait and retry on a long, fixed schedule**
that spans roughly a day, so the email is eventually processed once capacity
returns — without a worker sitting blocked or an operator intervening.

## What changes

- A rate-limit (HTTP 429) failure from the AI gateway becomes a **distinct,
  typed error** that the pipeline can recognise, separate from validation or
  auth errors.
- When an AI step fails due to rate limiting, the pipeline **does not fail
  immediately**. It waits, then retries the same step, on this fixed schedule
  of inter-attempt delays (minutes):

  `15, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300`

  i.e. up to **11 retries** after the first failed attempt (12 attempts total),
  spanning ~26.75 hours.
- The wait is **durable** — implemented with Temporal workflow timers — so it
  survives worker restarts and deploys and consumes no worker slot while idle.
- All **non-rate-limit** failures keep their current short retry behaviour
  unchanged.
- If the step is still rate limited after the last (300-minute) wait, the
  pipeline gives up with `status: failed`, as it does today.

This only affects the AI-calling steps. `storeTransaction` does not call the AI
gateway and is out of scope.

## Impact

- Affected capability: `transaction-pipeline`
- Affected code (implementation, see `tasks.md`):
  - AI gateway: classify 429 → typed rate-limit error
  - `pipeline.activities.ts` / retry policy: surface the rate-limit error to the
    workflow instead of burning the 3 quick attempts
  - `transaction-pipeline.workflow.ts`: durable backoff loop around the AI steps
  - `constants.ts`: the fixed backoff schedule
- No API contract change; the output envelope is unchanged.
- Behavioural change: emails that previously failed under provider rate limiting
  will now stay "in flight" (a running workflow sleeping between retries) for up
  to ~27 hours before either succeeding or failing.

## Out of scope

- Changing retry behaviour for non-AI activities (Gmail, MongoDB).
- Global throttling / concurrency control of AI calls (the existing
  single-concurrency pipeline worker already serialises them).
- Surfacing "waiting on rate limit" as a distinct API status — the run remains a
  normal in-progress workflow, observable in the workflows API / Temporal UI.
