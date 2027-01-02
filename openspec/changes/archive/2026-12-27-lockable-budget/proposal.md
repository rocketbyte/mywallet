# lockable-budget

## Why
Once a user has dialed in their monthly budget, they want to protect it from
accidental edits — a stray tap on a slider or the total field shouldn't silently
change a carefully set plan. For that lock to be meaningful it must persist
(across reloads and devices), which means it belongs on the budget itself, not in
ephemeral client state.

## What changes
- `budgets`: ADDED — a budget MUST carry a boolean `locked` flag (default
  `false`). It MUST be persisted, returned on every budget read, and accepted on
  create/upsert and patch so a client can toggle it. `locked` is a UI-protection
  flag: it does not change how totals, spend, or carry-forward are computed.

## Impacted capabilities
- `budgets` (ADDED)

## Cross-repo
Paired with `mintly-app/openspec/changes/lockable-budget/` (consumer), which adds
a lock switch to the Total Budget card that disables the cap field and category
sliders while locked. Producer ships first so the toggle persists. See
`openspec.link.json`.

## Out of scope
- Server-side enforcement that rejects writes while locked — the lock is a
  client-side edit guard; the flag itself is just stored and returned.
- Per-category locks (the lock is whole-budget).
