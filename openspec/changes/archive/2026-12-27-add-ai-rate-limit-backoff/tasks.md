# Tasks — Add AI Rate-Limit Backoff

## 1. Typed rate-limit error
- [ ] Add an `AIRateLimitError` error class (stable `name = 'AIRateLimitError'`) in the temporal-workflows shared/error module.
- [ ] In `OpenAIGateway.extractStructuredData`, catch the OpenAI SDK error and, when it is a rate limit (`status === 429` / `OpenAI.RateLimitError`), rethrow as `AIRateLimitError`. Leave all other errors untouched.
- [ ] Mirror the same 429 → `AIRateLimitError` mapping in any other `AIGatewayInterface` implementation that can hit a remote provider (e.g. Ollama/LiteLLM path) where a 429 is possible.

## 2. Surface the error to the workflow
- [ ] Add `'AIRateLimitError'` to `nonRetryableErrorTypes` of `PIPELINE_RETRY_POLICY` in `constants.ts` so the activity stops consuming its 3 quick attempts on a rate limit and propagates immediately.
- [ ] Confirm non-429 errors still get the existing short retry behaviour.

## 3. Backoff schedule constant
- [ ] Add `AI_RATE_LIMIT_BACKOFF_MINUTES = [15, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300]` to `constants.ts` with a comment on total span (~26.75h, 11 waits).

## 4. Workflow backoff loop
- [ ] In `transaction-pipeline.workflow.ts`, add a helper (e.g. `runAiStepWithRateLimitBackoff`) that invokes an AI step activity and, on an `AIRateLimitError` cause, `await sleep(minutes)` through the schedule before retrying; rethrows on non-rate-limit causes and on schedule exhaustion.
- [ ] Wrap the `classifyEmail` call with the helper.
- [ ] Wrap the `extractTransactionData` call with the helper.
- [ ] Leave `storeTransaction` unchanged (no AI call).
- [ ] Verify a retry resumes from the failed step only (call-site wrapping already guarantees completed steps are not re-run).

## 5. Tests
- [ ] Unit-test the gateway maps a 429 to `AIRateLimitError` and leaves other errors as-is.
- [ ] Workflow test (Temporal test env, time-skipping): a rate-limited step retries after 15 min then succeeds.
- [ ] Workflow test: a non-429 error is NOT subject to the long schedule.
- [ ] Workflow test: full schedule exhausted while still 429 → pipeline result `status: "failed"`.
- [ ] Workflow test: backoff timers advance correctly across the full `[15…300]` sequence (assert total elapsed and attempt count).

## 6. Docs / ops
- [ ] Note in the relevant README/runbook that a rate-limited email becomes a long-running (~27h) workflow that sleeps between retries, and how to identify/terminate it via the workflows API or Temporal UI.

## 7. Archive (after merge)
- [ ] Merge the delta into `openspec/specs/transaction-pipeline/spec.md` and move this change folder to `openspec/changes/archive/YYYY-MM-DD-add-ai-rate-limit-backoff/`.
