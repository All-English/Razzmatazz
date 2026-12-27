# Razzmatazz Convex Backend Drop-In

This folder contains the Convex schema, functions, HTTP dispatcher snippet, and
daily trash-cleanup cron needed to run Razzmatazz in Cloud / Sync-Code mode.

All data is scoped by normalized Sync Code, and API keys (such as OpenAI or
Gemini keys) are intentionally **never** stored in Convex.

## Files

- `schema.snippet.ts` — `razzmatazzQuizzes`, `razzmatazzQuizBodies`,
  `razzmatazzFolders`, `razzmatazzResults`, `razzmatazzResultBodies`, and
  `razzmatazzSettings` tables and indexes. Splitting large JSON blobs into
  dedicated body tables keeps `getDashboard` reads tiny and well below Convex's
  16 MiB query read limit.
- `razzmatazz.ts` — 19 public queries/mutations plus the `purgeExpiredTrash`
  and `migrateInlineBodies` internal mutations.
- `http.snippet.ts` — explicit `if / else if` dispatcher branches for
  `POST /api/sync` in `convex/http.ts` (including `sync:createWorkspace`,
  `sync:verifyWorkspaceAuth`, plain-object `args` validation, and CORS notes).
- `crons.snippet.ts` — daily `03:00 UTC` cron invoking
  `internal.razzmatazz.purgeExpiredTrash`.
- `standalone/sync.example.ts` — hardened `convex/sync.ts` starter
  (`authorizeWorkspace`, `workspaces` + `workspaceAuthAttempts` table snippets,
  salted PBKDF2 PIN hashing with legacy SHA-256 fallback, rate-limited
  `verifyWorkspaceAuth` and `createWorkspace` mutations, plus `setWorkspacePin`
  and `deleteWorkspace` internal ops helpers) for fresh Convex projects.

---

## Option A: Drop Into an Existing Sync-Code Convex Backend

If you already operate a Convex backend that exports:

```ts
import { authorizeWorkspace } from "./sync"
// authorizeWorkspace(ctx, { syncCode, pin, origin }) =>
//   | { ok: true; normalizedCode: string; ws: Doc<"workspaces"> }
//   | { ok: false; errorCode: "FORBIDDEN_ORIGIN" | "INVALID_CODE" | "NOT_FOUND" | "INVALID_PIN"; message: string }
```

1. **Schema**: Copy the table definitions from `schema.snippet.ts` into your
   `convex/schema.ts` inside `defineSchema({ ... })`.
2. **Functions**: Copy `razzmatazz.ts` into `convex/razzmatazz.ts`.
3. **HTTP Sync Endpoint** *(optional, if your deployment proxies via `POST /api/sync`)*:
   Paste the explicit `if / else if` chain from `http.snippet.ts` into your
   `convex/http.ts` dispatcher. Make sure `origin` is read from
   `request.headers.get("origin") ?? undefined` and merged into the function
   arguments.
4. **Daily Trash Cleanup**: Copy the `crons.daily(...)` call from
   `crons.snippet.ts` into your `convex/crons.ts` (or copy the file directly if
   you do not have one yet).
5. **Deploy & Verify**:
   ```bash
   npx convex dev --once
   ```
   Confirm `schema.ts`, `razzmatazz.ts`, `crons.ts`, and `http.ts` push cleanly
   with zero validator or index warnings.

---

## Option B: Deploy Standalone on a Fresh Convex Project

1. Initialize a Convex project in a separate directory or backend repo:
   ```bash
   npm create convex@latest
   ```
2. Copy `standalone/sync.example.ts` to `convex/sync.ts`.
3. Add the `workspaces` table snippet from `standalone/sync.example.ts` and the
   tables from `schema.snippet.ts` to `convex/schema.ts`.
4. Copy `razzmatazz.ts` to `convex/razzmatazz.ts` and `crons.snippet.ts` to
   `convex/crons.ts`.
5. Configure your allowed browser origins (comma-separated, wildcards supported;
   defaults to `http://localhost:*` and `http://127.0.0.1:*` when unset):
   ```bash
   npx convex env set ALLOWED_ORIGINS "https://*.example.com,http://localhost:3000"
   ```
6. Push your backend:
   ```bash
   npx convex dev --once
   ```
   For production:
   ```bash
   npx convex deploy
   ```
7. Create a workspace using the Convex dashboard or CLI:
   ```bash
   npx convex run sync:createWorkspace '{"syncCode":"DEMO-2026","pin":"1234"}'
   ```
8. Point your Razzmatazz web app and socket server to your deployment URL:
   - `VITE_CONVEX_URL=https://<your-deployment>.convex.cloud`
   - `CONVEX_URL=https://<your-deployment>.convex.cloud`
   - Optional shared cookie name for SSO-style sync code sharing: `VITE_SYNC_COOKIE_NAME`

---

## Standalone Ops Helpers (`convex/sync.ts`)

`standalone/sync.example.ts` includes two `internalMutation` helpers intended
for admin CLI / Convex dashboard maintenance (never callable directly from
browser clients):

- **Rotate or clear a workspace PIN (`sync:setWorkspacePin`)**:
  ```bash
  # Set or rotate a 4-digit PIN
  npx convex run sync:setWorkspacePin '{"syncCode":"DEMO-2026","pin":"5678"}'

  # Clear the PIN (allow passwordless access with sync code only)
  npx convex run sync:setWorkspacePin '{"syncCode":"DEMO-2026","pin":null}'
  ```
- **Delete a workspace and cascade all Razzmatazz data (`sync:deleteWorkspace`)**:
  Deletes rows in `razzmatazzQuizzes`, `razzmatazzQuizBodies`,
  `razzmatazzFolders`, `razzmatazzResults`, `razzmatazzResultBodies`, and
  `razzmatazzSettings` in bounded indexed batches (automatically scheduling
  continuation runs when a table exceeds `batchSize`, default `100`, max `400`),
  clears any auth attempt record, then deletes the `workspaces` document once empty:
  ```bash
  npx convex run sync:deleteWorkspace '{"syncCode":"DEMO-2026"}'
  ```

---

## Body-Table Migration & Auth Hardening

- **Zero-downtime inline-body migration (`razzmatazz:migrateInlineBodies`)**:
  New writes store `questionsJson` and `resultJson` exclusively in
  `razzmatazzQuizBodies` and `razzmatazzResultBodies`, while reads fall back to
  legacy inline fields when present. After deploying the updated schema and
  functions to an existing project, run the batched internal migration once to
  move existing inline JSON blobs out of the metadata tables (it automatically
  schedules continuation batches until complete):
  ```bash
  npx convex run razzmatazz:migrateInlineBodies '{}'
  ```
- **PIN hashing & brute-force protection (`convex/sync.ts`)**:
  - New and rotated PINs are hashed with salted PBKDF2-HMAC-SHA-256 (100,000
    iterations, random 16-byte salt, stored as `pbkdf2$<salt>$<hash>`). Legacy
    unsalted SHA-256 hashes remain verifiable on read; rotate a workspace's PIN
    via `sync:setWorkspacePin` to upgrade its stored hash.
  - `sync:verifyWorkspaceAuth` enforces per-workspace exponential backoff via
    `workspaceAuthAttempts` and returns generic `INVALID_CREDENTIALS` without
    leaking whether a workspace exists. `sync:createWorkspace` enforces a
    sliding-window creation rate limit per origin.
