# Tasks — persist-theme-preference

## Implementation
- [x] Add optional `theme` field (`'light' | 'dark'`) to the User model and the `MeDTO` type
- [x] Accept `theme` in `PATCH /me` (`AuthController.updateMe`) alongside `language`; validate against the accepted set and reject anything else with 400 and no write
- [x] Return `theme` from `GET /me` / `PATCH /me` responses (omit when unset)
- [x] Update the OpenAPI annotations on `me.routes.ts` for the new field

## Tests
- [x] `PATCH /me` with `theme: "dark"` persists and is returned by `GET /me`
- [x] `PATCH /me` with an invalid theme value returns 400 and leaves the document unchanged
- [x] `PATCH /me` with only `language` still works (theme untouched), and vice versa
- [x] `GET /me` omits `theme` when unset

## Cross-repo handoff
- [ ] Ensure the sibling change is deployable (or feature-flagged) before merging this side.
- [ ] Archive both change folders the same day.
