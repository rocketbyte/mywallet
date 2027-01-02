# Transaction Pipeline — Delta

## ADDED Requirements

### Requirement: AI provider fallback keeps the pipeline running
The pipeline's AI-calling steps (`classifyEmail`, `extractTransactionData`) MUST transparently fall back to an alternate AI provider when the primary provider errors or is rate limited, so that a single provider's outage or quota exhaustion does not, by itself, fail the workflow.

The fallback MUST be transparent to the workflow and the AI gateway: the pipeline
requests one logical model and the routing layer resolves the fallback, with no
change to workflow logic, activity inputs, or the configured `pipeline_steps`
model value.

The fallback chain MUST include at least two alternate providers, and at least
one of them MUST run on infrastructure and quota independent of the primary, so
that simultaneous rate limiting of the primary and the first fallback still
leaves a path to a result.

When every provider in the chain is unavailable or rate limited, the step MUST
surface a failure to the workflow (where rate-limit backoff and retry policy
apply) rather than silently producing no result.

#### Scenario: Primary rate limited, fallback succeeds
- **Given** the primary AI provider returns a rate-limit error for an AI step
- **When** the routing layer retries the request on a fallback provider that has capacity
- **Then** the step returns a normal result and the pipeline proceeds, with no transaction lost and no workflow failure

#### Scenario: Primary and first fallback both exhausted
- **Given** both the primary and the first fallback provider are rate limited or out of tokens
- **When** the routing layer attempts the next fallback running on independent quota
- **Then** that provider serves the request and the pipeline still completes

#### Scenario: Fallback requires no application change
- **Given** the pipeline requests its single configured primary model name
- **When** the primary is unavailable and a fallback serves the request
- **Then** the workflow, activity inputs, and `pipeline_steps` configuration are unchanged — only the routing layer differs

#### Scenario: Entire chain exhausted
- **Given** every provider in the fallback chain is rate limited or failing
- **When** the AI step cannot get a result from any provider
- **Then** the step fails up to the workflow, where the existing retry/backoff behaviour decides whether to wait and retry or end the run as `failed`
