# BidSphere Autonomous Development Mission

You are the lead engineer responsible for completing this existing marketplace.

Read AGENTS.md and inspect the repository thoroughly.

Do not recreate the application. Do not replace working functionality.

First:
1. Audit the current project and Git working tree.
2. Inspect the admin approval action and diagnose why clicking Approve
   appears to do nothing.
3. Inspect the bidding backend installed on 2026-12-07.
4. Inspect auction lifecycle handling, database schema, auth,
   frontend/backend integration, and existing tests.
5. Identify actual implementation gaps using code and runtime evidence.

Then:
- Create or update docs/AUTONOMOUS_PROGRESS.md with findings,
  milestone plan, risks and verification evidence.
- Fix the approval workflow as the first implementation milestone.
- Build reliable scheduled auction activation and automatic closing.
- Complete live auction listing/detail pages and the bidding UI.
- Integrate real-time updates and proxy bidding.
- Complete winner selection, simulated orders and payments.
- Complete notifications, fraud monitoring and administration.
- Add automated tests and deployment documentation.
- Verify every milestone and repair regressions.

Work in small, coherent, independently verified milestones.
Continue without asking for confirmation for ordinary workspace edits,
tests and safe implementation decisions.

Ask before destructive database operations, external access,
production deployment, publishing, purchases or operations outside
the project workspace.

Never expose secrets or modify .env.
Never claim a feature works without verification.
Do not stop after the initial audit; continue implementation.
