# Tasks — add-user-language-preference

## Implementation
- [x] `User` model: add optional `language` field with `enum: ['en','es']` (`packages/temporal-workflows/src/models/user.model.ts`); rebuild temporal-workflows so backend-apis sees the new type.
- [x] `auth.types.ts`: `SUPPORTED_LANGUAGES`/`Language`/`isLanguage`; add `language?: Language` to `MeDTO`.
- [x] `AuthController.getMe`: serialize `language` via a shared `toMeDTO` helper.
- [x] `AuthController.updateMe` + `PATCH /me` route: validate `language` against the supported set, persist with `findByIdAndUpdate`, return the updated `MeDTO`; reject unknown/missing values with `400`.
- [x] Swagger: document `PATCH /me`; add the `BadRequestError` response component.

## Tests
- [x] `auth-controller-language.test.ts` (in-memory Mongo): `GET /me` omits language when unset and round-trips a stored value; `PATCH /me` persists a supported language and returns the updated user; rejects an unsupported value (`400`, prior value intact); rejects a body with no `language` (`400`).

## Cross-repo handoff
- Consumed by mintly-app `add-app-localization` (`Me.language`, `updateMe` → `PATCH /me`). Field is optional/absent-tolerant, so client and server can ship in any order.
