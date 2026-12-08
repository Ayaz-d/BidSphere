# BidSphere

BidSphere is an auction marketplace monorepo with a Next.js frontend, Express/Prisma API, and shared TypeScript package.

## Local development

1. Create a local `.env` from `.env.example` and supply a PostgreSQL database URL, access and refresh signing secrets, and the web origin. Never commit `.env`.
2. Install dependencies and prepare Prisma:

```sh
npm ci
npx prisma generate --schema prisma/schema.prisma
npx prisma migrate deploy --schema prisma/schema.prisma
```

3. Run both applications with `npm run dev`, or run `npm run dev:api` and `npm run dev:web` in separate terminals. The API development command compiles TypeScript in watch mode and restarts Node on changes.
4. The web app defaults to `http://localhost:3000`; the API defaults to `http://localhost:4000`.

## Useful checks

```sh
npm run typecheck
npm run test --workspace @bidsphere/api
npm run build --workspace @bidsphere/api
npm run build --workspace @bidsphere/web
```

The test suite always runs pure policy tests. For the HTTP/database journey, set `TEST_DATABASE_URL` to a dedicated disposable PostgreSQL database before running the API test command. The runner applies existing migrations and creates test-only accounts and marketplace records there. Never point it at a shared or production database, and never reset or truncate a database containing user data. See [deployment notes](docs/DEPLOYMENT.md) for the PowerShell example and coverage.

Production setup, required environment variables, migrations, health checks and remaining deployment requirements are documented in [deployment notes](docs/DEPLOYMENT.md). The repository is not production-ready until the listed infrastructure and security requirements are met.

## Documentation

- [Deployment notes](docs/DEPLOYMENT.md)
- [Autonomous implementation progress and verification](docs/AUTONOMOUS_PROGRESS.md)
