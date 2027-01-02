# dedupe-users-by-verified-email

## Why
A person can hold more than one IdP identity for the same email address — e.g.
a Firebase email/password account and a Google sign-in, or two Firebase UIDs
for one address when "one account per email" is disabled. Today the user
resolver upserts strictly by `authUid` (the IdP subject), so each new subject
creates a **separate** `User` row even when the verified email already belongs
to an existing user. This splits one human into two accounts with two tenants
and two data sets.

It broke wallet sharing concretely: an owner invited `someone@example.com`
(matched to account A by email), but that person signed into the web app with a
second account B for the same email — and B has no membership, so the shared
wallet never appears. Invites resolve by email; logins resolve by subject; when
those land on different rows, sharing silently fails.

## What changes
- `authentication`: MODIFIED — just-in-time provisioning MUST, before creating a
  new `User`, check whether the IdP-asserted **verified** email already belongs
  to an existing user. If so, it MUST link the new `(provider, subject)` to that
  existing user (appended to `identities[]`) and return it, rather than creating
  a duplicate. Linking MUST require `emailVerified === true` on the incoming
  token (an unverified email MUST NOT attach to an existing account — that would
  be an account-takeover vector). When no verified-email match exists, behaviour
  is unchanged (create a new user).

## Impacted capabilities
- `authentication` (MODIFIED)

## One-off data migration (not a spec'd behaviour)
A migration script merges already-split duplicate accounts: it folds the
duplicate's identities, tenant memberships, and tenant-owned data into the
surviving user, repoints shares, and deletes the empty duplicate user + tenant.
Tracked in `tasks.md`; run once against existing data.

## Out of scope
- Merging accounts with **different** emails (no automatic cross-email linking).
- A user-facing "link accounts" flow or unlinking UI.
- Changing the Firebase project's "one account per email" setting — recommended
  separately as defence-in-depth, but it's a console setting, not code.
