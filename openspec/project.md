# MyWallet — Project Context

## What this is

MyWallet is the backend financial-intelligence platform behind the **Mintly** product. It ingests bank transaction emails, extracts structured transaction data with AI, aggregates spending, evaluates budgets, generates alerts, and exposes everything through a multi-tenant REST API. It does **not** ship a UI — that is the responsibility of [mintly-app](../../mintly-app/) (mobile + web).

## Tech Stack

- **Language:** TypeScript (Node 20)
- **Workspace:** npm workspaces; three packages under `packages/`
  - `backend-apis` — Express REST + SSE + webhook surface (`/api/*`)
  - `temporal-workflows` — workflow + activity definitions, domain models, repository implementations
  - `temporal-worker` — Temporal worker process registering the workflows/activities
- **Workflow orchestration:** Temporal
- **Persistence:** MongoDB (Mongoose). Prisma + Postgres schema exists for an optional Supabase backend, toggled by `DB_PROVIDER`.
- **Auth:** Firebase Authentication (verified server-side via `firebase-admin`)
- **Email integration:** Gmail OAuth 2.0 + Gmail History API + Google Pub/Sub push subscription
- **AI gateway:** LiteLLM (`litellm-config.yaml`), with OpenAI / Ollama backends; prompts and model parameters live in the `pipeline_steps` Mongo collection
- **Deploy target:** Docker + Kubernetes (`k8s/`), with a Raspberry Pi k3s home cluster as the development environment

## Top-level layout

```
mywallet/
├── packages/
│   ├── backend-apis/         # Express API, controllers, routes, services, auth, chat
│   ├── temporal-workflows/   # workflows/, activities/, domain/, infrastructure/
│   └── temporal-worker/      # worker bootstrap
├── docker-compose.yml        # MongoDB + Temporal + LiteLLM stack for local dev
├── litellm-config.yaml       # AI gateway models and routing
├── k8s/                      # Kubernetes manifests
├── scripts/                  # seed-email-patterns, seed-pipeline-steps, etc.
└── openspec/                 # ← This system (specs, changes, archive)
```

## Non-Negotiable Conventions

These are encoded in code and tooling. Every change MUST respect them.

- **Tenant isolation.** Every query, every workflow input, every activity touching user data carries a `userId`. There is no implicit "current tenant"; the auth middleware resolves it from the Firebase ID token and surfaces it on `req.user`.
- **Provider-neutral identifiers.** Outside of `FirebaseAuthVerifier`, use `authUid`, not `firebaseUid`. The IDP must remain swappable.
- **camelCase DTOs.** Every JSON field crossing the API boundary is camelCase. Never `snake_case`.
- **Interface naming.** Suffix `Interface` (e.g., `AuthVerifierInterface`). Never prefix with `I`.
- **Behavior-first specs.** Specs describe what users/clients can observe. Implementation details belong in `design.md` and `tasks.md`.
- **No secrets in committed files.** `.env.example` uses placeholders; real credentials live only in `.env` (gitignored) or k8s secrets.

## Domain Model (canonical)

Persisted in MongoDB (Mongoose) — the Prisma schema in `packages/temporal-workflows/prisma/schema.prisma` mirrors these shapes.

- `User` — IDP identity (Firebase uid → internal user). Owns a primary `Tenant`.
- `Tenant` — multi-user workspace. Holds configuration, currency, timezone.
- `TenantMember` — join row binding a `User` to a `Tenant` with a role (`owner`, `admin`, `member`, `guest`).
- `Email` — raw inbox message keyed `(userId, providerMessageId)`.
- `EmailPattern` — matching rules + extraction prompt for a bank/format.
- `PipelineStep` — `stepKey` (classify | extract | store) → system prompt, user template, model, temperature.
- `Transaction` — extracted, normalized record. `transactionType ∈ {debit, credit}`.
- `Budget` — `(userId, year, month)` with per-category limits and rolling spent totals.
- `Alert` — generated notification (`kind ∈ {over, large, low, tip}`).
- `GmailAccount` — OAuth refresh token, current Pub/Sub watch state, current `historyId`, active workflow id.
- `ScheduleConfig` — cron-driven search jobs for polling instead of push.

## Temporal Topology

Three workflow types, each on its own task queue:

| Workflow                    | Trigger                             | Purpose                                                                 |
|-----------------------------|-------------------------------------|-------------------------------------------------------------------------|
| `gmailSubscriptionWorkflow` | One per linked Gmail account        | Owns the watch lifecycle: OAuth refresh, watch renewal, webhook fan-in. Long-running, uses `continueAsNew`. |
| `emailProcessingWorkflow`   | Started by sync workflow / manual   | Fetches emails (by id list or search), persists raw, dispatches pipeline child workflows. |
| `transactionPipelineWorkflow` | Child of email processing         | 3 durable steps: `classifyEmail` → `extractTransactionData` → `storeTransaction`. |

Signals: `incomingWebhook`, `stopSync`, `forceTokenRefresh`.

## API Surface (current top-level routes)

Mounted under `/api`:

- `GET /health`, `GET /health/deep`
- `GET /me`
- `POST /chat` (SSE)
- Workflows: `POST /workflows/email-processing`, `GET /workflows/:id`, `POST /workflows/:id/cancel`
- Emails: `GET /emails`, `GET /emails/search`, `GET /emails/:id`
- Gmail: `POST /gmail/webhook`, `POST /gmail/link`, `DELETE /gmail/unlink/:userId`, `GET /gmail/status/me`, `GET /gmail/status/:userId`
- Auth: `POST /auth/connect`, `GET /auth/:provider/callback`
- Pipeline: `GET /pipeline/steps`, `GET/PUT /pipeline/steps/:stepKey`, `POST /pipeline/run/:emailId`
- Transactions: `GET /transactions`, `POST /transactions`, `GET /transactions/balance`, `GET /transactions/categories`, `GET/PATCH/DELETE /transactions/:id`
- Budgets: `GET /budgets/current`, `POST /budgets`, `PATCH /budgets/:id`
- Alerts: `GET /alerts`, `POST /alerts`, `PATCH /alerts/:id/read`, `DELETE /alerts/:id`
- Tenants: `GET /tenants/me`, `PATCH /tenants/me`, `GET/POST /tenants/me/members`, `DELETE /tenants/me/members/:userId`

OpenAPI is generated from JSDoc comments in route files and served at `/api/docs`.

## Companion Repo

Frontend lives at `../mintly-app` (Expo Router; iOS, Android, Web). Cross-repo coordination is handled by `scripts/openspec-sync.mjs` and the `openspec.link.json` convention — see `AGENTS.md` for the workflow.

## Shared Capabilities

A shared capability is a cross-repo contract: this repo owns the canonical `spec.md`, and `mintly-app` carries a thin reference stub at the matching path. Reference stubs declare their source via `> **Source of truth:** ...` at the top of the stub spec. `openspec-sync check` verifies the link.

| Capability                    | Owner       | Notes |
|-------------------------------|-------------|-------|
| `api-conventions`             | mywallet    | HTTP envelope, auth header, camelCase, pagination — frontend stub describes how the client honors them |
| `tenancy`                     | mywallet    | Tenant model and member roles — frontend stub describes how role gates UI |
| `chat-assistant` ↔ `chat-experience` | shared contract: SSE event types | The SSE event vocabulary is the shared part; backend owns it. The frontend `chat-experience` spec stays repo-local for UI behavior. |
| `alerts` ↔ `alerts-feed`      | mywallet owns alert `kind` enum | Frontend stub references the kind list |
| `budgets` ↔ `budget-management` | mywallet owns budget shape and threshold rules | Frontend stub references the shape |

New shared capabilities are added via an OpenSpec change that updates this table on both sides.

## How to Coordinate Changes

```bash
# from this repo's root:
node scripts/openspec-sync.mjs propose <change-id>   # scaffolds both repos
node scripts/openspec-sync.mjs check                  # validates linkage
node scripts/openspec-sync.mjs archive <change-id>    # archives both
```

CI runs `openspec-sync check` on every PR touching `openspec/`. A PR that adds a paired change folder without a sibling MUST fail this check.
