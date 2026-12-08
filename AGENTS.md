# BidSphere - Codex Project Instructions

## Mission
Complete the existing BidSphere auction marketplace. Work directly in this
repository, preserving working functionality and existing project decisions.

## First actions
1. Read package.json, README/docs if present, existing audit reports,
   Prisma schema, API routes, frontend pages, and existing tests.
2. Inspect git status and existing backups.
3. Audit the complete application before making changes.
4. Identify broken functionality, security risks, incomplete features,
   and the highest-priority implementation milestones.
5. Write an evidence-based implementation plan and begin with the
   highest-priority safe milestone.

## Existing architecture
- Monorepo: apps/web, apps/api, packages/shared.
- Frontend: Next.js, React, TypeScript, Tailwind.
- Backend: Express, TypeScript, Prisma.
- Database: PostgreSQL 18.
- Real-time: Socket.IO.
- Authentication: JWT access tokens and refresh sessions.
- Currency: integer paise.
- Existing seller, admin, auction, image upload, analytics,
  moderation and bidding functionality must be preserved.

Inspect the actual repository. These notes are not permission to assume
that every listed feature is complete or correct.

## Working method
- Work independently through implementation milestones.
- Prefer complete, coherent changes over disconnected partial changes.
- Inspect relevant code before editing.
- Make backups before risky modifications.
- Follow existing naming, architecture and formatting conventions.
- Run relevant tests, API typecheck, API build and frontend production build.
- Diagnose failures and fix issues introduced by your changes.
- Verify behavior instead of claiming success from code inspection alone.
- Keep a progress log with completed work, test evidence and remaining tasks.
- Continue to the next safe milestone when the current one passes verification.

## Critical protections
- Never read, print, copy into reports, or expose .env secrets,
  passwords, JWTs, cookies, private keys or credentials.
- Never overwrite or delete .env.
- Never drop, reset, truncate or destructively migrate the database.
- Never delete user data or existing backups.
- Never use destructive Git commands such as reset --hard or clean -fd.
- Do not change PostgreSQL credentials or database configuration
  without explicit approval.
- Do not commit, push, deploy, publish, purchase or create external
  accounts without explicit approval.
- Do not enable unrestricted filesystem access.
- Ask before destructive operations, production changes, or actions
  outside the workspace.

## Marketplace business rules
- The server is authoritative for bidding and auction state.
- Protect concurrent bids with database transactions and locking.
- Enforce minimum increments and anti-sniping rules.
- Never expose proxy maximum bids publicly.
- Sellers cannot bid on their own auctions.
- Suspicious listings and fraud cases require safe handling.
- Payments remain simulated; never collect real card details.
- Do not silently approve suspicious listings.
- Preserve role-based access and secure authentication.

## Definition of done
A milestone is complete only when:
1. Implementation is present.
2. Relevant tests or reproducible verification pass.
3. Typecheck/build pass where applicable.
4. Existing functionality has not regressed.
5. Changed files and remaining risks are documented.

Start with a read-only audit, then implement and verify safe milestones.
Do not stop after merely writing a plan if safe implementation work remains.
