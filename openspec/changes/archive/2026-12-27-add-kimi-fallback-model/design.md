# Design — Kimi K2.7 Code Fallback

## Where the change lives

Fallback is a **LiteLLM router** concern, not an application concern. The
mywallet AI gateway sends a single model name (`groq/gpt-oss-120b`, from
`OPENAI_MODEL` / `litellmModel`, default in `di-container.ts`). LiteLLM's
`router_settings.fallbacks` maps that name to an ordered list of alternates and
retries the request against them on failure. So the entire change is config +
deploy; no TypeScript changes.

## Model entry

Kimi K2.7 Code is served by Cloudflare Workers AI. It speaks the OpenAI-
compatible API exposed at the account's `/ai/v1` base, identical to the existing
`cf/llama-3.1-8b-instruct-fp8` entry, so it reuses the same credentials.

```yaml
- model_name: cf/kimi-k2.7-code
  litellm_params:
    model: openai/@cf/moonshotai/kimi-k2.7-code
    api_key: os.environ/CLOUDFLARE_API_TOKEN
    api_base: os.environ/CLOUDFLARE_API_BASE
```

Fallback chain:

```yaml
fallbacks:
  - groq/gpt-oss-120b: ["gemini-2.5-flash-lite", "cf/kimi-k2.7-code"]
```

Order rationale: Groq stays primary (fastest/cheapest), Gemini stays first
fallback (already proven), Kimi/Cloudflare is the independent-quota last resort
that covers a simultaneous Groq+Gemini rate limit.

## Why no gateway code change

The gateway's `supportsStrictJsonObject()` omits `response_format:
json_object` whenever the requested model name contains `gpt-oss` — which the
primary (`groq/gpt-oss-120b`) does. So the request that LiteLLM forwards (and
re-forwards to any fallback, including Kimi) already carries **no** strict-JSON
constraint. Kimi returns JSON in the message content and the existing
`parseJsonContent` recovers it, exactly as for the current Groq and Gemini
paths. Nothing to special-case for `cf/kimi-k2.7-code`.

(Were Kimi ever made the *primary* model name the gateway sees, note that
`supportsStrictJsonObject` already returns `false` for any `cf/`-prefixed name,
so JSON handling stays consistent.)

## Deployment — do NOT run the bundled deploy script

`llm-platform/scripts/deploy-litellm.sh` re-applies `secret.yaml`, whose values
are `REPLACE-ME` placeholders (the real secret is created out-of-band). Running
it would overwrite the live secret and break every model. Deploy by applying
only the ConfigMap and restarting the pod:

```bash
kubectl apply -f apps/litellm/manifests/configmap.yaml          # namespace: llm
kubectl rollout restart deployment/litellm -n llm
kubectl rollout status  deployment/litellm -n llm --timeout=600s
```

The pod has long readiness delays (DB migrations on boot), hence the generous
timeout. `strategy: Recreate` means a brief LiteLLM outage during restart; the
pipeline tolerates it via Temporal activity retries.

## Verification

1. Port-forward the proxy and read the master key from the live secret.
2. Send a direct completion to `cf/kimi-k2.7-code` and confirm a 200 with JSON
   content — this proves the Cloudflare account has the model enabled and the
   entry is wired correctly.
3. (Optional, harder to force) Confirm fallback engages when the primary errors;
   in practice the direct-model check plus the documented chain is sufficient.

## Risks

- **Cloudflare must have Kimi K2.7 Code enabled** for the account. If not, the
  direct-model check returns an error and the entry is inert (the chain still
  falls back to Gemini only). Mitigation: the verification step catches this
  before relying on it.
- **Kimi latency.** It is a large model; a fallback request may be slower than
  Groq. The pipeline AI activity `startToCloseTimeout` is 1 hour, far above any
  expected latency, so this is not a correctness risk.
