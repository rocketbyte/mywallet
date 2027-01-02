# Tasks — dedupe-users-by-verified-email

## Prevention (code)
- [x] `MongoUserResolver.upsert`: resolve existing user by `(provider, subject)` / legacy `authUid` first; if none AND `emailVerified`, by normalized email; link the new identity instead of creating a duplicate. Unverified email never links.
- [x] `normalizeEmail()` helper; `User.email` stored normalized (trim + lowercase) and matched on the same key.
- [x] Tests: first-sight create; second verified identity links (no dup); linked UID resolves back; case-insensitive email; unverified does NOT link; different emails never link. (6/6)
- [x] `tsc --noEmit` clean.

## One-off data merge (migration)
- [x] `scripts/merge-duplicate-user.cjs` — backup-first, dry-run by default; reassigns MOVE collections (skipping unique-key dup rows), drops regenerable/singleton rows (analyses, gmail_account), repoints memberships, merges identities, deletes loser user+tenant. Deletes loser BEFORE linking its identity (global unique index on identities).
- [x] Ran for the one duplicated user, after a backup.
- [x] Verified: one user remains, both UIDs linked, and it sees its own wallet and the shared one (`canSwitch=true`).

## Follow-up (not code)
- [ ] Firebase console: enable "one account per email address" (Authentication → Settings) as defence-in-depth so the IdP itself stops minting a second UID per email.
- [ ] Deploy backend (resolver change) so future logins link instead of duplicating.

## Cross-repo
- [ ] None — backend-only.
