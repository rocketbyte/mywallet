# OpenSpec Instructions for MyWallet (Backend)

These are the rules AI agents and humans MUST follow when proposing or applying changes to MyWallet via OpenSpec.

## Three-Stage Workflow

```
1. Propose  →  openspec/changes/<change-id>/   (proposal + delta specs + tasks + design)
2. Apply    →  implement tasks in code, ticking them off in tasks.md
3. Archive  →  merge delta specs into openspec/specs/, move change folder to openspec/changes/archive/YYYY-MM-DD-<change-id>/
```

Never write code that lacks a corresponding change folder. Never edit `openspec/specs/` directly — specs only change through the archive step.

## Directory Layout

```
openspec/
├── project.md          # Tech context, conventions, constraints
├── AGENTS.md           # This file
├── specs/              # Source of truth — current system behavior
│   └── <capability>/
│       └── spec.md     # Purpose + Requirements + Scenarios
└── changes/
    ├── <change-id>/    # Active proposals
    │   ├── proposal.md
    │   ├── tasks.md
    │   ├── design.md   # Optional — only when non-trivial decisions exist
    │   └── specs/
    │       └── <capability>/
    │           └── spec.md   # Delta: ADDED / MODIFIED / REMOVED sections
    └── archive/
        └── YYYY-MM-DD-<change-id>/   # Completed changes
```

## Capability Catalog (current)

Specs are organized by capability, not by file or service. The capabilities tracked here are:

- `authentication` — Firebase ID token verification, user/tenant provisioning
- `tenancy` — multi-tenant model, members, roles
- `email-ingestion-gmail` — OAuth, Gmail watch, Pub/Sub webhook, history sync
- `email-processing-workflow` — main Temporal workflow that fans out to the pipeline
- `sender-watchlist` — per-tenant watched bank senders gating which emails reach the AI
- `transaction-pipeline` — 3-step durable AI pipeline (classify → extract → store)
- `transactions-api` — REST surface for transactions and balance
- `recurring-transactions` — daily Temporal job that clones each tenant's recurrent transactions month-over-month
- `budgets` — budget CRUD and spending aggregation
- `alerts` — alert generation, listing, read state
- `chat-assistant` — SSE streaming chat with tool calls over user data
- `pipeline-config` — runtime-editable prompt/model configuration
- `workflows-api` — REST surface for inspecting/controlling Temporal workflows
- `api-conventions` — cross-cutting rules (auth header, error envelope, camelCase, pagination)

Add a new capability only when behavior does not fit any existing one. Prefer extending an existing capability over creating a new one.

## Spec File Format

Every `specs/<capability>/spec.md` MUST follow this structure:

```markdown
# <Capability Name>

## Purpose
One paragraph: what observable behavior does this capability provide?

## Requirements

### Requirement: <Short imperative title>
The system MUST/SHOULD/MAY ...

#### Scenario: <given/when/then headline>
- **Given** ...
- **When** ...
- **Then** ...
```

Rules:

- Use RFC 2119 keywords (MUST, SHOULD, MAY, MUST NOT).
- Every `### Requirement:` MUST have at least one `#### Scenario:`.
- Specs describe **observable behavior**, never file paths, class names, library choices, or implementation steps. (Those belong in `design.md` and `tasks.md`.)
- Keep tone behavior-first: "The system MUST reject…" not "The controller throws…"

## Delta Specs (in `changes/<id>/specs/<capability>/spec.md`)

Use exactly these section headers. Only include sections that apply.

```markdown
# <Capability Name> — Delta

## ADDED Requirements
### Requirement: ...
#### Scenario: ...

## MODIFIED Requirements
### Requirement: <existing title>
<full replacement body, including scenarios>

## REMOVED Requirements
### Requirement: <existing title>
Reason: ...
```

On archive, ADDED requirements are appended to the main capability spec, MODIFIED requirements replace the existing requirements with the same title, and REMOVED requirements are deleted.

## Change Folder Contents

Every active change MUST contain:

- `proposal.md` — **Why** the change is needed, **what** is in/out of scope, and **who** is impacted. One page max.
- `tasks.md` — Checklist of concrete implementation steps with `- [ ]` items. Tick them off as work progresses.
- `specs/<capability>/spec.md` — Delta spec(s) for every capability whose behavior shifts.

Include `design.md` only when the change involves non-obvious architectural decisions (e.g., introducing a new external dependency, breaking a public contract, choosing between two valid approaches).

## Naming

- Change id: kebab-case verb-first, e.g. `add-recurring-transactions`, `replace-openai-with-litellm`. Never `update-x` or `fix-y`.
- Capability name (folder): kebab-case noun, matches the catalog above.
- One change folder per logically-coherent change. Bundling unrelated work is forbidden.

## Workflow Commands (Claude Code / opsx)

If the project uses the OpenSpec CLI/slash commands, the common ones are:

- `/opsx:propose <change-id>` — scaffold a new change folder with proposal, tasks, deltas
- `/opsx:apply <change-id>` — work through `tasks.md` and implement
- `/opsx:verify <change-id>` — sanity-check implementation against deltas
- `/opsx:archive <change-id>` — merge deltas into `specs/`, move folder under `archive/`
- `openspec list` / `openspec show <id>` / `openspec validate` — CLI inspection

If those tools aren't installed, the same workflow can be executed by hand — the file layout is what matters.

## Cross-Repo Coordination (mywallet ↔ mintly-app)

This repo is paired with the frontend repo at `../mintly-app`. Coordination is enforced by a small script and a linkage convention — there is no shared filesystem.

### `scripts/openspec-sync.mjs`

```bash
# scaffold matching change folders in BOTH repos
node scripts/openspec-sync.mjs propose <change-id>

# link an existing local change to its sibling (when paired late)
node scripts/openspec-sync.mjs pair <change-id> [--role producer|consumer]

# validate every link and reference stub (runs in CI)
node scripts/openspec-sync.mjs check

# archive the change in BOTH repos atomically
node scripts/openspec-sync.mjs archive <change-id>

# inspect linkage status
node scripts/openspec-sync.mjs list
```

The sibling repo is located via `openspec/sibling.json`, with `OPENSPEC_SIBLING` env override for CI.

### `openspec.link.json` (per change folder)

A cross-repo change MUST have an `openspec.link.json` file in its folder declaring its partner:

```json
{
  "crossRepo": [
    {
      "repo": "../mintly-app",
      "name": "mintly-app",
      "changeId": "add-category-catalog-with-icons",
      "role": "producer"
    }
  ]
}
```

`role` is `producer` on the side that owns the contract being introduced (almost always the backend) and `consumer` on the side that adapts to it. The partner repo MUST contain a reciprocal link back. `openspec-sync check` enforces this.

### Shared Capabilities via Reference Stubs

When a capability is genuinely a cross-repo contract (categories, transaction shape, alert kinds), it MUST live in ONE repo (the owner) as a full spec, and in the OTHER repo as a thin **reference stub** that points back.

Reference stub format — a quote block at the top of `spec.md`, exactly this shape:

```markdown
# <Capability Name>

> **Source of truth:** `../../../../mywallet/openspec/specs/<capability>/spec.md`
>
> This stub describes only what this repo additionally promises on top of the canonical contract. See the source for the contract itself.

## Purpose
...
```

`openspec-sync check` parses every spec for the `Source of truth:` line and verifies the target file exists. Stubs MUST NOT duplicate or paraphrase the source's requirements — they MUST only state additional repo-local commitments (rendering rules, validation, etc.).

The current set of shared capabilities lives in `project.md` under "Shared Capabilities". Adding a new shared capability requires an OpenSpec change that updates that table.

## Mandatory Discipline

- **Behavior, not implementation.** If a requirement names a class, file, or library, it belongs in `design.md`, not `spec.md`.
- **One source of truth.** `openspec/specs/` is authoritative. Shared capabilities live in exactly one repo. `CLAUDE.md` references this system; `IMPLEMENTATION_STATUS.md` is historical.
- **No silent spec drift.** If code behavior changes, a change folder MUST exist for it. Refactors that preserve behavior do not need one; behavior changes always do.
- **No one-sided cross-repo merges.** If a change has `openspec.link.json`, both sides MUST land before either is archived. `openspec-sync check` MUST pass in CI before merge.
- **Multi-tenant first.** Every requirement that touches user-scoped data MUST say so explicitly. Tenant isolation is non-negotiable.
- **Temporal-orchestrated side effects.** Every requirement involving external I/O (Gmail, AI provider, OAuth, webhook) MUST be expressible as a Temporal activity or workflow.
