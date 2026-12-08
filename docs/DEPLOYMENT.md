# BidSphere deployment notes

## Runtime components

- PostgreSQL stores marketplace state. Preserve the configured database and use the existing Prisma migrations.
- `apps/api` runs the Express API, Socket.IO rooms, Server-Sent Events (SSE), and the auction lifecycle worker.
- `apps/web` runs the Next.js application. Set `NEXT_PUBLIC_API_URL` to the browser-reachable API origin.

## Required configuration

Provide these variables through the deployment secret manager or process environment. Do not commit local values:

- `DATABASE_URL`
- `JWT_ACCESS_SECRET` (at least 32 characters)
- `JWT_REFRESH_SECRET` (at least 32 characters)
- `WEB_ORIGIN` (the browser origin, including scheme)
- `API_PORT` (optional; defaults to 4000)
- `NODE_ENV=production`
- `NEXT_PUBLIC_API_URL` for the web build/runtime

The API currently reads the workspace root `.env` for local development. Production should inject environment variables directly and must not package a developer `.env` file.

## Build and start

```sh
npm ci
npx prisma generate --schema prisma/schema.prisma
npx prisma migrate deploy --schema prisma/schema.prisma
npm run typecheck
npm run test --workspace @bidsphere/api
npm run build --workspace @bidsphere/api
npm run build --workspace @bidsphere/web
npm run start --workspace @bidsphere/api
npm run start --workspace @bidsphere/web
```

Run API and web as separate long-lived services. Keep `apps/api/uploads` on persistent storage or move uploads to a shared object store before running multiple API replicas. No real payment provider is configured: checkout only changes an internal simulated payment record and never requests card details.

For local development, `npm run dev` starts the web app and an API process that compiles TypeScript in watch mode and restarts Node when emitted files change. This avoids the `tsx` watcher issue observed with Node 26 in this workspace.

## Isolated integration tests

The API test command always runs pure policy tests. It also runs the authenticated marketplace integration journey when `TEST_DATABASE_URL` is set. Point that variable only at a disposable PostgreSQL database or cluster; the test runner copies it to `DATABASE_URL` for its process and applies the project's existing migrations there.

PowerShell example:

```powershell
$env:TEST_DATABASE_URL = "postgresql://postgres@127.0.0.1:55432/bidsphere_test?schema=public"
npm run test --workspace @bidsphere/api
Remove-Item Env:TEST_DATABASE_URL
```

The test creates test accounts, listings, bids, messages and orders in that database. It removes uploaded image fixtures it creates. Never point `TEST_DATABASE_URL` at a shared, staging or production database.

## Auction processing and scaling

The API starts an idempotent lifecycle worker which activates scheduled listings and closes expired live auctions every five seconds. Transitions use conditional database updates and a PostgreSQL row lock; each API replica may run the worker safely. Closing selects the highest eligible non-suspended bidder only when the reserve is met, then creates one order and one pending simulated payment inside the same transaction.

SSE and Socket.IO events are process-local. A single API instance broadcasts immediately. For multiple replicas, add a shared Socket.IO adapter and a shared event pub/sub channel, or route a given auction's bid requests and event stream to the same instance. Database transitions remain safe across replicas, but cross-instance instant event delivery is not provided by the in-memory SSE emitter.

## Health and monitoring

- `GET /api/health` checks API process responsiveness.
- `GET /api/health/database` performs a read-only database connectivity query.
- `GET /api/docs` exposes the API's Swagger UI.

Monitor API logs for lifecycle processing failures and database transaction errors. Provide an administrator queue for open reports and fraud alerts; listings with unresolved concerns are rejected by the approval endpoint until reviewed.

## Production readiness

The repository is buildable, but this is not a production deployment package yet. Production requires provisioned secrets, TLS/domain and CORS configuration, persistent/shared upload storage, shared pub/sub for real-time events when running multiple API replicas, backup/restore procedures, rate limiting and an external security review. Payments are intentionally simulated. No production service has been deployed or configured from this workspace.

## Verification performed in this workspace

See [AUTONOMOUS_PROGRESS.md](./AUTONOMOUS_PROGRESS.md) for passing build, policy and isolated PostgreSQL integration evidence. The configured application database was not used for fixtures.
