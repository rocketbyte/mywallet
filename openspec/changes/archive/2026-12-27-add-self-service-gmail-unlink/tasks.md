# Tasks — Self-service Gmail unlink

## 1. Controller
- [x] 1.1 Add `unlinkMe(req, res)` to `gmail-webhook.controller.ts`, deriving the
      user via `getUserId` (not `getDataOwnerId`) and calling
      `provider.unlinkAccount`.
- [x] 1.2 Map a missing account to `404`; other errors to `500`.

## 2. Route
- [x] 2.1 Register `DELETE /gmail/unlink/me` (authed, no admin key) **before** the
      `:userId` param route.

## 2b. Robust/idempotent unlink
- [x] 2b.1 `provider.unlinkAccount` MUST set `isActive: false` authoritatively.
- [x] 2b.2 Swallow "workflow execution already completed"/NotFound from the
      `stopSync` signal (sync already stopped); re-throw other signal errors.

## 3. Verify
- [x] 3.1 `npx tsc --noEmit` (backend-apis) passes.
- [x] 3.2 `openspec validate add-self-service-gmail-unlink` passes.
