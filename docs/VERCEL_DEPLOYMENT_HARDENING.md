# Vercel deployment hardening plan

## Current deployment shape

- The frontend is a Vite application. The configured production build is `vite build`.
- `vercel.json` currently rewrites non-`/api` paths to `/index.html`, which supports client-side routes.
- The repository also contains a large Express application in the root `server.ts`. It defines authentication and media endpoints and starts its own HTTP listener.
- A Vite static build does not deploy that Express listener. No Vercel Function entrypoint was present in the repository at the time of this audit.
- The frontend media client calls `/api/media/*` directly. Those calls therefore need a deployed API implementation; the client-side authentication fallback does not provide a fallback for media upload/delete.

## What this change does

- Adds a GitHub Actions validation workflow using the repository's Bun lockfile.
- Runs the existing typecheck/i18n lint script and production Vite build on pull requests and pushes to main.
- Keeps this work on a separate branch. It does not alter the Vercel production project or custom-domain settings.

## Required backend migration before claiming full Vercel functionality

1. Refactor the Express application into an importable app factory. Do not start a listener as an import side effect.
2. Add a Vercel Function entrypoint for the existing API routes and verify route forwarding, request body handling, authentication, CORS/cookie behavior, and error responses.
3. Replace reliance on process-local memory/disk caches with a durable storage design. Existing Firestore media documents are durable, but `/tmp` and in-memory caches must remain optional performance caches only.
4. Review upload size limits against Vercel Function request/response limits. The current Express upload limit is 15 MB; this cannot be assumed to work unchanged through a Vercel Function. Prefer direct browser uploads to Firebase Storage using tightly scoped Firebase Storage Rules for larger files.
5. Configure and validate required production environment variables (including a stable `AUTH_TOKEN_SECRET` if the backend uses it, and `APP_URL`). Never generate a new token secret per serverless instance.
6. Add integration tests for login, account status, media upload, media retrieval, thumbnail retrieval, and media deletion against a non-production Firebase project.
7. Only after those tests pass, merge and promote the deployment. Verify `umwezi.com` and `www.umwezi.com` separately.

## Important safety notes

- Do not put service-account private keys or other server secrets in Vite `VITE_*` variables; those are bundled into browser code.
- Firebase browser configuration values such as the web API key are not equivalent to service-account credentials. Protect data with Firebase Authentication and correctly scoped Firestore/Storage Rules.
- Do not disable the existing Firestore rules or replace them with public access as a deployment workaround.
- The current media implementation stores file chunks in Firestore. Moving the binary payloads to Firebase Storage is recommended for scalability and request-size compatibility, but requires a coordinated data migration and client/API changes; it is not silently changed by this PR.

## Validation status

The GitHub Actions workflow added here will run the repository's own checks. A green frontend build alone does not prove the Express API is deployed or that Firebase integration works. Backend migration and end-to-end verification remain explicit release blockers.
