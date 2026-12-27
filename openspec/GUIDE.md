# OpenSpec Guide — MyWallet + Mintly App

This is the operating manual for spec-driven development across both repos. Read it once end-to-end; keep it open as a reference.

> **Applies to:** `mywallet` (backend) and `mintly-app` (frontend). The guide is identical in both repos.

---

## 1. What this system is

OpenSpec is a way to reach agreement on **what the system does** before changing **how it does it**.

Instead of editing code and writing docs after the fact, you:

1. Open a **change folder** describing the new behavior (proposal + delta specs + task list).
2. Implement the code against that contract.
3. **Archive** the change, which merges the deltas into the canonical specs.

The canonical specs (`openspec/specs/`) are the source of truth for current behavior. The active change folders (`openspec/changes/`) are proposed amendments. The archive (`openspec/changes/archive/`) is history.

This repo is paired with a sibling repo. Cross-repo changes are coordinated by `scripts/openspec-sync.mjs`.

---

## 2. When to use it — and when not to

**Use a change folder when:**
- Adding a feature
- Removing a feature
- Changing observable behavior (response shape, error code, UI state machine, etc.)
- Changing a cross-repo contract
- Renaming something users or downstream systems can see

**Do NOT use a change folder for:**
- Pure refactors that preserve behavior (the code can move, the spec stays)
- Bug fixes where the bug is the code diverging from the spec (the spec is already correct; just fix the code)
- Performance tweaks that don't alter outputs
- Internal dependency upgrades
- Comment changes, typos, lint fixes

If you're not sure: would a teammate notice the difference from outside the codebase? If yes, write a change. If no, just write the code.

---

## 3. The shape of the system

Each repo has the same layout:

```
openspec/
├── GUIDE.md            ← this file
├── README.md           ← quick orientation
├── AGENTS.md           ← rules every agent/human must follow
├── project.md          ← tech stack, conventions, shared-capability table
├── sibling.json        ← path to the paired repo
│
├── specs/              ← THE source of truth — current behavior
│   └── <capability>/spec.md
│
└── changes/
    ├── <change-id>/    ← active proposals
    │   ├── proposal.md
    │   ├── tasks.md
    │   ├── design.md             (optional)
    │   ├── openspec.link.json    (when paired across repos)
    │   └── specs/<capability>/spec.md   (delta: ADDED / MODIFIED / REMOVED)
    └── archive/
        └── YYYY-MM-DD-<change-id>/      (completed changes)

scripts/openspec-sync.mjs    ← cross-repo coordination
.github/workflows/openspec-check.yml   ← CI enforcement
```

### Capabilities (current)

The system is organized by **capability**, not by file or service.

**Backend (mywallet)** — `api-conventions`, `authentication`, `tenancy`, `email-ingestion-gmail`, `email-processing-workflow`, `transaction-pipeline`, `transactions-api`, `budgets`, `alerts`, `chat-assistant`, `pipeline-config`, `workflows-api`.

**Frontend (mintly-app)** — `app-bootstrap`, `authentication-client`, `onboarding`, `dashboard`, `transactions-list`, `budget-management`, `alerts-feed`, `chat-experience`, `gmail-linking`, `theming-and-layout`, `state-management`, `api-client`.

Add a new capability only when behavior fits none of the existing ones — prefer extending.

---

## 4. Spec format

Every `specs/<capability>/spec.md` follows this exact shape:

```markdown
# <Capability Name>

## Purpose
One paragraph explaining what observable behavior this capability provides.

## Requirements

### Requirement: <Short imperative title>
The system MUST/SHOULD/MAY ...

#### Scenario: <Given/when/then headline>
- **Given** <starting state>
- **When** <action>
- **Then** <observable outcome>
```

Rules:

- Use **RFC 2119** keywords (MUST, SHOULD, MAY, MUST NOT).
- Every `### Requirement:` MUST have at least one `#### Scenario:`.
- Describe **observable behavior**, never implementation. No file paths, class names, library names, or framework specifics — those belong in `design.md` and `tasks.md`.
- Phrase as "The system MUST reject…" not "The controller throws…"

### Delta format (inside change folders)

```markdown
# <Capability Name> — Delta

## ADDED Requirements
### Requirement: <new title>
#### Scenario: ...

## MODIFIED Requirements
### Requirement: <existing title>
<full replacement body, including scenarios>

## REMOVED Requirements
### Requirement: <existing title>
Reason: ...
```

On archive: ADDED is appended to the canonical spec, MODIFIED replaces the existing requirement with the same title, REMOVED deletes it.

---

## 5. The change lifecycle

### a. Propose

For a cross-repo change (most common):

```bash
node scripts/openspec-sync.mjs propose add-category-catalog-with-icons
```

This scaffolds matching change folders in **both** repos with reciprocal linkage. Run it from either repo — same effect.

For a repo-local change (rare — usually only pure-UI work or pure-internal-pipeline work):

```bash
node scripts/openspec-sync.mjs propose tighten-classification-confidence --no-pair
```

After scaffolding, edit:
- `proposal.md` — fill in **Why**, **What changes**, **Impacted capabilities**, **Out of scope**.
- `tasks.md` — write concrete `- [ ]` implementation steps.
- `specs/<capability>/spec.md` — write the deltas (ADDED / MODIFIED / REMOVED).
- `design.md` (optional) — add only if there's a non-obvious tradeoff worth recording.

### b. Apply

Implement the code against the deltas. Tick off `tasks.md` items as you go. Code lives wherever it normally does — OpenSpec doesn't dictate file layout.

While working:

```bash
npm run openspec:check   # validate linkage and reference stubs
node scripts/openspec-sync.mjs list   # see all in-flight changes
```

### c. Archive

When both sides are merged and behavior matches the deltas:

```bash
node scripts/openspec-sync.mjs archive add-category-catalog-with-icons
```

This moves the folder to `changes/archive/YYYY-MM-DD-<id>/` in **both** repos atomically. It refuses if `tasks.md` still has unchecked items (pass `--force` to override).

> **Important:** the script does **not** merge delta specs into `specs/<capability>/spec.md` automatically. That step is currently manual (or via the upstream `openspec apply` CLI). After archive, take the ADDED/MODIFIED/REMOVED sections from the change folder and merge them into the canonical capability spec.

---

## 6. Cross-repo coordination

Two complementary mechanisms.

### Mechanism A — Per-change linkage (`openspec.link.json`)

Every cross-repo change folder contains a small file declaring its partner:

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

`role` is `producer` on the side that owns the contract being introduced (almost always the backend) and `consumer` on the side that adapts to it. The partner repo MUST contain a reciprocal link back.

The sync script writes these automatically when you run `propose` or `pair`.

### Mechanism B — Shared-capability reference stubs

When a capability is genuinely a cross-repo contract (categories, alert kinds, SSE event vocabulary), it lives as a full spec in **one** repo (the owner) and as a thin reference stub in the other.

A reference stub starts its `spec.md` with this exact pattern:

```markdown
# <Capability Name>

> **Source of truth:** `../../../../mywallet/openspec/specs/<capability>/spec.md`
>
> This stub describes only what this repo additionally promises on top of the canonical contract. See the source for the contract itself.

## Purpose
What this repo's role is relative to the canonical contract.

## Requirements
<only requirements that are specific to this side; never duplicate or paraphrase the canonical ones>
```

`openspec-sync check` parses every spec for the `Source of truth:` line and verifies the target file exists.

The current shared capabilities are listed in `project.md` under "Shared Capabilities". Adding a new one requires an OpenSpec change that updates that table on both sides.

### What enforces this?

- **`openspec-sync check`** runs locally (`npm run openspec:check`) and in CI.
- **CI workflow** at `.github/workflows/openspec-check.yml` checks out the sibling repo and runs `check`. A PR with a paired change folder but no sibling fails the check.

---

## 7. The sync script — every command

Location: `scripts/openspec-sync.mjs` in both repos. Run via `node scripts/openspec-sync.mjs <cmd>` or the npm scripts (`npm run openspec:sync <cmd>`, `npm run openspec:check`).

### `propose <change-id> [--no-pair]`

Scaffolds a new change folder. With pairing (default), creates matching folders in both repos with reciprocal linkage. With `--no-pair`, only scaffolds locally.

```bash
node scripts/openspec-sync.mjs propose add-receipt-attachments
# ✓ Scaffolded openspec/changes/add-receipt-attachments
# ✓ Scaffolded mintly-app:openspec/changes/add-receipt-attachments
# › Next: edit proposal.md, tasks.md, and add delta specs.
```

Change ids MUST be kebab-case, verb-first (`add-foo`, `replace-foo-with-bar`). Never `update-foo` or `fix-foo`.

### `pair <change-id> [--role producer|consumer]`

Retroactively links an existing local change to its sibling. Writes `openspec.link.json` on both sides.

```bash
node scripts/openspec-sync.mjs pair add-receipt-attachments --role producer
```

Use when you started a change repo-locally and later realized it needs a sibling.

### `check`

Validates linkage and reference stubs. Exits non-zero on error. Safe to run in CI.

```bash
node scripts/openspec-sync.mjs check
# ✓ example-add-recurring-transactions ↔ mintly-app:example-add-recurring-transactions
# ✓ 1 OK
```

Errors it catches:

- Local change has `openspec.link.json` pointing at a sibling that doesn't exist.
- Sibling exists but doesn't link back.
- Reference stub points at a `Source of truth:` path that doesn't exist.

Warnings (not errors):

- Local change has no `openspec.link.json` — meaning it's repo-local. If it should be paired, run `pair`.

### `archive <change-id> [--force]`

Moves the change to `changes/archive/YYYY-MM-DD-<id>/` in **both** repos atomically. Refuses if either side has unchecked `tasks.md` items, unless `--force`.

```bash
node scripts/openspec-sync.mjs archive add-receipt-attachments
# ✓ Archived openspec/changes/archive/2026-05-26-add-receipt-attachments
# ✓ Archived mintly-app:openspec/changes/archive/2026-05-26-add-receipt-attachments
# ! Reminder: delta specs were NOT merged into specs/ automatically.
```

### `list`

Shows in-flight changes with linkage status.

```bash
node scripts/openspec-sync.mjs list
# › example-add-recurring-transactions  ↔  mintly-app:example-add-recurring-transactions  [OK]
# › add-receipt-attachments              ↔  mintly-app:add-receipt-attachments              [MISSING]
```

---

## 8. Configuration

### `openspec/sibling.json`

Declares the path to the paired repo, relative to this repo's root.

```json
{
  "name": "mintly-app",
  "repo": "../mintly-app"
}
```

Override at runtime with the `OPENSPEC_SIBLING` environment variable (used by CI to point at a sibling checkout in a different location).

### `.github/workflows/openspec-check.yml`

GitHub Actions workflow that checks out both repos and runs `openspec-sync check` on every PR that touches `openspec/` or the sync script.

> **One TODO before CI is live:** replace `<ORG>` in the `repository:` field of the workflow file with the real GitHub owner of the sibling repo.

---

## 9. Recipes — common workflows

### Recipe: Add a feature that touches both repos

```bash
# 1. Scaffold both sides
node scripts/openspec-sync.mjs propose add-category-catalog-with-icons

# 2. Backend: edit
#    mywallet/openspec/changes/.../proposal.md
#    mywallet/openspec/changes/.../tasks.md
#    mywallet/openspec/changes/.../specs/categories/spec.md          (new capability)
#    mywallet/openspec/changes/.../specs/transactions-api/spec.md    (MODIFIED)

# 3. Frontend: edit
#    mintly-app/openspec/changes/.../proposal.md
#    mintly-app/openspec/changes/.../tasks.md
#    mintly-app/openspec/changes/.../specs/transactions-list/spec.md (MODIFIED)
#    mintly-app/openspec/changes/.../specs/dashboard/spec.md         (MODIFIED)

# 4. Implement code on both sides, ticking tasks.md items off

# 5. Validate at any point
npm run openspec:check

# 6. After deploy/merge on both sides
node scripts/openspec-sync.mjs archive add-category-catalog-with-icons

# 7. Manually merge the deltas into specs/<capability>/spec.md on each side
#    (until we adopt the upstream `openspec apply` CLI for this step)
```

### Recipe: Backend-only change

```bash
# Pure pipeline tuning, no API contract changes:
node scripts/openspec-sync.mjs propose tune-classify-confidence-threshold --no-pair
# … edit proposal/tasks/deltas …
# … implement …
node scripts/openspec-sync.mjs archive tune-classify-confidence-threshold
```

### Recipe: Frontend-only change

```bash
# Pure UI work, no API change:
# (run from mintly-app)
node scripts/openspec-sync.mjs propose redesign-budget-setup --no-pair
```

### Recipe: I started repo-locally, now I realize I need both sides

```bash
# 1. From the OTHER repo, scaffold a matching folder without re-pairing:
node scripts/openspec-sync.mjs propose <change-id> --no-pair

# 2. From either repo, link them:
node scripts/openspec-sync.mjs pair <change-id> --role producer
```

### Recipe: Adding a new shared capability

Shared capabilities (cross-repo contracts) live as a full spec in the owner repo and as a reference stub in the other. To add one:

1. Open a change in both repos via `propose`.
2. In the owner repo's change, add the full new capability spec (`changes/<id>/specs/<new-cap>/spec.md`).
3. In the other repo's change, add a reference stub spec with the `Source of truth:` line pointing at the owner's path.
4. Update the **Shared Capabilities** table in both repos' `project.md` (also as a delta if you treat `project.md` as load-bearing, otherwise inline).
5. Archive both.

### Recipe: Bug fix where the code diverged from the spec

No change folder needed. The spec is already correct. Fix the code, write a regression test, ship.

If the bug reveals that the spec was wrong (the spec described behavior nobody wants), open a change to fix the spec instead.

### Recipe: CI is failing on openspec-check

Read the error.

- "partner missing" → the sibling repo doesn't have a matching change folder. Either scaffold it on the other side (`propose <id> --no-pair` from there, then `pair` from either side) or remove the link file if this is genuinely repo-local.
- "partner does not link back" → the sibling has the folder but its `openspec.link.json` doesn't reference back. Run `pair` to fix the reciprocal link.
- "source-of-truth path missing" → a reference stub points at a spec that doesn't exist. Either fix the path or the target spec hasn't been created yet.

---

## 10. Conventions and rules

### Naming

- Change id: kebab-case, verb-first: `add-recurring-transactions`, `replace-openai-with-litellm`. **Never** `update-x`, `fix-y`, `improve-z`.
- Capability folder: kebab-case noun (`transactions-api`, `email-ingestion-gmail`).
- One change folder per logically-coherent change. Bundling unrelated work is forbidden.

### Specs

- **Behavior, not implementation.** A requirement that names a class, file, or library belongs in `design.md`.
- **RFC 2119.** MUST, SHOULD, MAY, MUST NOT — pick deliberately. MUST is enforceable; SHOULD is recommended; MAY is permitted.
- **One scenario minimum per requirement.** No exceptions.
- **Multi-tenant first.** Every requirement that touches user-scoped data MUST say so. Tenant isolation is non-negotiable.

### Editing canonical specs

- **Never** edit `openspec/specs/` directly. Specs only change through the archive step.
- The only exception: typo or formatting fixes that don't change semantics.

### Cross-repo

- A paired change MUST land both sides before either is archived.
- Backend ships first (or behind a flag) so the frontend can rely on the new contract when it ships.
- `openspec-sync check` MUST pass in CI before merge.

---

## 11. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `Missing openspec/sibling.json` | Config file deleted or running from wrong cwd | Restore the file or `cd` to the repo root |
| `Sibling repo at <path> has no openspec/ directory` | Sibling cloned to a different path | Set `OPENSPEC_SIBLING=<correct path>` or update `sibling.json` |
| `propose` says "Sibling change folder already exists" | Someone else already paired this change | Run `pair <id>` to take ownership of the link, or pick a different change id |
| `archive` refuses with "unchecked items" | `tasks.md` still has `- [ ]` lines | Tick them or pass `--force` if intentional |
| `check` warns "no openspec.link.json" | Change is repo-local; that's fine if intentional | Either ignore the warning or `pair <id>` if it should be coordinated |
| Code shipped but spec not updated | Forgot to merge deltas after archive | Find the archived folder, copy ADDED/MODIFIED/REMOVED sections into `specs/<capability>/spec.md` |

---

## 12. Quick reference card

```bash
# Start a paired change
node scripts/openspec-sync.mjs propose <change-id>

# Start a repo-local change
node scripts/openspec-sync.mjs propose <change-id> --no-pair

# Link an existing change to its sibling
node scripts/openspec-sync.mjs pair <change-id> [--role producer|consumer]

# See what's in flight
node scripts/openspec-sync.mjs list

# Validate everything (CI-safe)
node scripts/openspec-sync.mjs check
npm run openspec:check

# Archive (both sides)
node scripts/openspec-sync.mjs archive <change-id>

# Force-archive (skip unchecked tasks check)
node scripts/openspec-sync.mjs archive <change-id> --force
```

### Important files

- `openspec/specs/<capability>/spec.md` — current behavior (never edit directly)
- `openspec/changes/<id>/` — active proposal
- `openspec/changes/<id>/openspec.link.json` — cross-repo linkage
- `openspec/changes/archive/YYYY-MM-DD-<id>/` — completed changes
- `openspec/sibling.json` — sibling repo path
- `scripts/openspec-sync.mjs` — coordination script
- `.github/workflows/openspec-check.yml` — CI enforcement

### Important reading order for newcomers

1. This guide
2. `openspec/project.md` (this repo's tech context + shared-capability table)
3. `openspec/AGENTS.md` (the rules)
4. `openspec/specs/` (current behavior)
5. `openspec/changes/example-add-recurring-transactions/` (worked example)

---

## 13. What this does NOT give you

To set expectations honestly:

- **Not real-time sync.** Editing a spec on one side does not magically rewrite the other side. Coordination is per-change, not per-keystroke.
- **Not automatic delta merging.** `archive` moves the folder; merging ADDED/MODIFIED/REMOVED into `specs/` is currently manual.
- **Not version control.** Git is still your version control. OpenSpec is a discipline layered on top.
- **Not enforcement of code↔spec alignment.** The system trusts you to write code that matches the spec; tests are your enforcement layer for that. OpenSpec only enforces that the spec exists and is consistent across repos.

The value is **alignment before implementation** and **drift-free coordination between repos**. The rest is still on you.
