# Add Kimi K2.7 Code as a Pipeline AI Fallback Provider

## Why

The transaction pipeline's AI steps call a single logical model
(`groq/gpt-oss-120b`) through the LiteLLM proxy. LiteLLM is configured to fall
back to Google Gemini (`gemini-2.5-flash-lite`) when Groq errors or is rate
limited. That gives exactly **one** alternate provider.

Both Groq and the Gemini free tier impose request-rate and token quotas. When
Groq is saturated *and* Gemini is also rate limited or out of daily tokens, the
whole fallback chain is exhausted, the AI activity fails, and the Temporal
pipeline workflow fails to turn the email into a transaction. With only one
backstop this happens more often than it should — exactly the failure mode the
companion change [add-ai-rate-limit-backoff] then has to absorb with long waits.

Adding a second, independent fallback provider materially reduces how often the
chain is fully exhausted, so emails keep getting processed instead of parking in
hours-long rate-limit backoff or failing.

## What changes

- Register **Kimi K2.7 Code on Cloudflare Workers AI**
  (`@cf/moonshotai/kimi-k2.7-code`) as a model in LiteLLM, on both the
  production config (`llm-platform`) and the local dev config (`mywallet`).
- Append it to the pipeline primary's fallback chain so routing becomes:

  `groq/gpt-oss-120b` → `gemini-2.5-flash-lite` → `cf/kimi-k2.7-code`

- It runs on **Cloudflare** quota — independent from Groq and Google — so a
  Groq+Gemini exhaustion no longer means the pipeline has nowhere to go.
- Reuse the **existing** Cloudflare credentials already in `litellm-secrets`
  (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_API_BASE`). No new secret.
- Deploy the updated ConfigMap and restart the LiteLLM pod.

No mywallet application code changes. The pipeline keeps requesting the single
primary model name; the fallback is resolved entirely inside LiteLLM and is
transparent to the workflow and the AI gateway.

## Impact

- Affected capability: `transaction-pipeline` (observable resilience of the AI
  steps).
- Affected infrastructure:
  - `llm-platform/apps/litellm/manifests/configmap.yaml` — model entry + fallback chain
  - `mywallet/litellm-config.yaml` — same, for local dev parity
  - LiteLLM deployment in the `llm` namespace — ConfigMap apply + pod restart
- No API contract change. No `pipeline_steps` change (the configured model name
  is unchanged; fallback is a routing concern).
- Complements [add-ai-rate-limit-backoff]: fallback handles "primary down, an
  alternate is up"; the backoff schedule handles "every provider exhausted".

## Out of scope

- Changing the primary model or the `pipeline_steps` model values.
- Making Kimi the primary, or reordering Groq/Gemini.
- Per-step model overrides or model selection in application code.
- Cost/spend governance for the new provider (LiteLLM spend logging already
  applies).
