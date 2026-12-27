# OpenSpec — MyWallet (Backend)

This directory is the **source of truth** for what the MyWallet backend does. It is paired with the matching directory at `../../mintly-app/openspec/` for the frontend.

**👉 Start here: [`GUIDE.md`](./GUIDE.md)** — the full operating manual.

## Quick links

- [`GUIDE.md`](./GUIDE.md) — end-to-end how-to (read this first)
- [`project.md`](./project.md) — tech context, conventions, shared-capability table
- [`AGENTS.md`](./AGENTS.md) — the rules every agent/human MUST follow
- [`specs/`](./specs/) — current behavior, one folder per capability
- [`changes/`](./changes/) — proposals in flight; `changes/archive/` for completed ones
- [`sibling.json`](./sibling.json) — path to the paired frontend repo

## How to use it

### 1. Install the CLI (one-time)

```bash
npm install -g @fission-ai/openspec
# verify
openspec --help
```

The CLI is optional — the whole workflow can be done by hand because everything is files. But the CLI gives you `openspec list`, `openspec validate`, and an interactive dashboard.

If you use Claude Code, the slash commands `/opsx:propose`, `/opsx:apply`, `/opsx:archive`, etc. drive the same flow.

### 2. Propose a change

```
openspec/changes/<change-id>/
├── proposal.md         # Why + scope + impacted capabilities
├── tasks.md            # Implementation checklist (- [ ] items)
├── design.md           # Optional — only when non-obvious decisions exist
└── specs/
    └── <capability>/
        └── spec.md     # Delta: ## ADDED / ## MODIFIED / ## REMOVED
```

Pick a kebab-case verb-first id (`add-recurring-transactions`, `replace-openai-with-litellm`, never `update-x`). One change folder per logically-coherent change.

### 3. Apply

Work through `tasks.md` ticking items off as you go. Code lives wherever it normally would — OpenSpec doesn't dictate file layout, only behavior.

### 4. Archive

When the implementation matches the deltas:

```bash
openspec validate          # sanity check the deltas
# manually or via /opsx:archive <change-id>:
#   1. Apply ADDED/MODIFIED/REMOVED into specs/<capability>/spec.md
#   2. Move the change folder to changes/archive/YYYY-MM-DD-<change-id>/
```

After archive, `specs/` reflects the new reality. The change folder is preserved in `archive/` for history.

## Capability catalog

Behavior is organized by capability, not by file or service. See `AGENTS.md` for the full list. Add a new capability only when behavior fits none of the existing ones.

## Cross-repo changes

When a change spans backend + frontend, open a change folder in both repos with the same id and cross-link them in their `proposal.md` files. Apply the backend first (or behind a flag) so the frontend can rely on the new contract when it ships.
