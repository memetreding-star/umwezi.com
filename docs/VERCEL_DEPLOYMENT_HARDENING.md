# Vercel deployment hardening plan

## Current deployment shape

- The public frontend is a Vite application built with `vite build` and served as static assets by Vercel.
- The repository contains a large Express application in `server.ts`, including account setup/login helpers and media upload, retrieval, thumbnail, and delete endpoints.
- A static Vite deployment does not start the Express listener. The frontend calls `/api/auth/*` and `/api/media/*`, so those routes need a serverless entrypoint.
- The existing media payloads are stored durably as Firestore documents/chunks. The `/tmp` and in-memory caches are only performance caches and must never be treated as durable storage.

## Phase 1 implemented on this branch

- Refactored `server.ts` to export `createApp()` and start a local Express listener only outside Vercel. Importing the module no longer starts a second listener on Vercel.
- Added `api/[...path].ts` as a Vercel Node.js Function entrypoint that initializes the Express app once per warm function instance and forwards API requests.
- Updated `vercel.json` so the API function includes `firebase-applet-config.json` in its deployment bundle. Existing non-API SPA rewrites remain in place.
- Disabled the Express static-file fallback inside Vercel Functions. Vercel continues to serve the Vite frontend as static output; the Function handles API requests only.
- Removed the per-instance random signing-secret fallback in Vercel. The account setup/invitation token flows require a stable `AUTH_TOKEN_SECRET`; without it they fail closed rather than issuing tokens that may fail verification on another serverless instance.
- No Firestore schema, existing media records, frontend UI, custom domains, or production deployment settings are changed by this branch.

## Required Vercel environment variables

Before enabling the deployed token-creation flows, add these in the Vercel project settings:

- `AUTH_TOKEN_SECRET`: a strong, randomly generated secret shared by Production and Preview environments. Generate locally with `openssl rand -hex 48`. Store it as a Sensitive/Encrypted environment variable; do not commit it or expose it to the browser.
- `APP_URL`: the canonical public origin, for example `https://umwezi.com`. This is used to construct password-reset continuation URLs.

The Firebase web configuration file contains client configuration, not a service-account private key. Continue protecting Firestore data with Firebase Authentication and Firestore Rules.

## Remaining release gates

1. Deploy this branch to a Vercel Preview and verify that `/api/auth/*` and `/api/media/*` reach the Function rather than the SPA fallback.
2. Configure the required environment variables in Preview before testing account setup and password-reset flows.
3. Test login, account status, invitation/setup token creation and verification, media upload, media retrieval, thumbnail retrieval, and media deletion against a non-production Firebase project. Do not run destructive test uploads/deletes against production data.
4. Review upload size and execution limits for Vercel Functions. The current Express upload limit is 15 MB and must not be assumed to work unchanged for every request. Prefer direct browser uploads to Firebase Storage with tightly scoped Firebase Storage Rules for larger files.
5. Migrate binary media payloads from Firestore chunks to Firebase Storage in a separate, coordinated change. Keep existing Firestore metadata/URLs compatible until a backfill and read-compatibility plan is tested.
6. Only after integration tests pass, merge and promote the deployment. Verify `umwezi.com` and `www.umwezi.com` separately.

## Important safety notes

- Do not put service-account private keys or other server secrets in `VITE_*` variables; those are bundled into browser code.
- Do not disable existing Firestore rules or replace them with public access as a deployment workaround.
- Do not rely on process-local memory or `/tmp` for persistent user uploads.
- A green frontend build alone does not prove that the API or Firebase integration works.

## Validation status

Phase 1 is code-complete on this branch. It still requires a Preview deployment, environment configuration, and end-to-end Firebase tests before it is safe to merge to production.
