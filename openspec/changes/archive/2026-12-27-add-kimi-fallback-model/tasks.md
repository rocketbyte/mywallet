# Tasks — Add Kimi K2.7 Code Fallback

## 1. Production LiteLLM config (llm-platform)
- [x] Add the `cf/kimi-k2.7-code` model entry to `model_list` in `apps/litellm/manifests/configmap.yaml`.
- [x] Append `cf/kimi-k2.7-code` to the `groq/gpt-oss-120b` fallback list.
- [x] Confirm no secret change is needed (reuses `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_API_BASE`).

## 2. Local dev config parity (mywallet)
- [x] Mirror the same model entry and fallback chain in `litellm-config.yaml`.

## 3. Deploy
- [x] Apply the ConfigMap to the `llm` namespace (NOT the bundled deploy script — it clobbers the secret).
- [x] Restart the LiteLLM deployment and wait for rollout.

## 4. Verify
- [x] Port-forward the proxy; read `LITELLM_MASTER_KEY` from the live secret.
- [x] Send a direct chat completion to `cf/kimi-k2.7-code` and confirm a 200 with usable content (proves the Cloudflare account has the model). → HTTP 200, JSON in `message.content`.
- [x] Confirm the primary (`groq/gpt-oss-120b`) still responds and the proxy is healthy after restart. → groq HTTP 200; both models registered.

## 5. Archive (after merge)
- [ ] Merge the delta into `openspec/specs/transaction-pipeline/spec.md` and move this change folder to `openspec/changes/archive/YYYY-MM-DD-add-kimi-fallback-model/`.
