# BidSphere public Windows installer

This repository addition builds a public `BidSphere-Setup.exe` using GitHub Actions and Inno Setup.

## Distribution model

- The EXE contains the installer bootstrap only; it downloads the public `main` source archive during installation.
- The user's PostgreSQL database backup and uploaded images are **not** included in the public EXE or repository.
- During setup, the installer optionally asks the user to select a private `.backup`/`.dump` file and a private uploads ZIP. Cancel either dialog to skip that private import.
- With no private database backup selected, it runs Prisma migrations to initialize a fresh database.
- With a private database backup selected, it restores that backup and skips migrations.
- The installer creates a fresh local `.env`, role, and JWT secrets. It never uses the developer's `.env`.

## Build the EXE

1. Add the files in this package to the repository at the same paths.
2. Commit and push to `main`.
3. On GitHub, open **Actions** → **Build BidSphere Windows Installer** → **Run workflow**.
4. Download the `BidSphere-Windows-Setup` artifact from the successful run. It contains `BidSphere-Setup.exe`.
5. To build on a version tag, push a tag such as `installer-v1.0.0`.

## Recipient requirements

- Windows 10/11
- Node.js and npm installed and on PATH
- PostgreSQL running locally on `127.0.0.1:5432`
- PostgreSQL Command Line Tools (`psql`, `createdb`, `pg_restore`)
- Internet access to GitHub and npm
- A PostgreSQL administrator account/password

## Recipient steps

1. Download `BidSphere-Setup.exe` from the GitHub Actions artifact or a GitHub Release.
2. Run it. It asks for the local PostgreSQL administrator credentials.
3. If the owner supplied a private backup, select it in the file picker; otherwise cancel for a clean database.
4. If the owner supplied a private uploads ZIP, select it; otherwise cancel.
5. Setup downloads source, configures the local database, installs dependencies, creates a desktop shortcut and opens the web app.

## Important limitations

- The installer is a bootstrapper, not a fully offline bundle. It downloads source and npm dependencies during installation.
- It assumes PostgreSQL is listening on port 5432 and refuses to overwrite an existing `bidsphere` database or role.
- It does not install Node.js or PostgreSQL.
- This package has not yet been run through a successful GitHub Actions build or tested on a clean recipient PC. Validate the first run before distributing widely.
- The app is a local development launch (`npm run dev`), not a hardened production deployment.
- Existing user data must be transferred privately and only with the data owner's authorization.
