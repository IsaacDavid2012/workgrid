# Prompt 00 — Foundation, Auth, Branding & Single-Container Scaffold

Copy and paste into your coding agent:

```text
You are building **WorkGrid**, a 100% original, self-hosted, single-container workspace app (Web + Phone PWA) in `/jarvis/ccsecosys/gsystem`.
Do NOT copy any source code from other repositories. Read these specs first:
- docs/01-product-requirements.md
- docs/02-architecture.md
- docs/03-data-model.md
- docs/10-web-ui.md
- docs/13-security.md
- docs/14-deployment.md

Implement Phase 0 (Foundation, Auth, White-Label Branding, Single Container):
1. Initialize a TypeScript 5 (strict) + Next.js App Router project with a custom `server.ts` entrypoint that runs HTTP, REST API (`/api/v1`), WebSocket (`/api/ws`), and an in-process DB-backed background job runner + scheduler in ONE Node 22 process.
2. Configure Drizzle ORM with SQLite (`better-sqlite3`, WAL mode, foreign keys ON, busy_timeout 5000) in `DATA_DIR/workgrid.db`, with automatic pre-migration backup and forward-only migrations on startup.
3. Create core tables from docs/03-data-model.md: `users`, `sessions`, `passkeys`, `api_keys`, `branding_settings`, `audit_logs`, `background_jobs`.
4. Implement hardened Authentication:
   - Argon2id password hashing (min 10 chars), `HttpOnly; Secure; SameSite=Lax` sessions (SHA-256 hashed in DB), CSRF `Origin` validation on all mutating routes.
   - Passkeys (`@simplewebauthn/server` & browser) + TOTP 2FA with single-use recovery codes + step-up auth for sensitive actions.
   - Scoped Bearer API keys (`wg_...`, SHA-256 hashed at rest).
   - Explicit `TRUST_PROXY` handling and per-IP/per-account rate limiting on auth endpoints.
5. Implement White-Label Branding (`Admin -> Branding` + `/manifest.webmanifest` dynamic PWA manifest):
   - Configurable App Name, Tagline, Accent Color (with contrast validation), Light/Dark Logo, and App Icon (generating PWA icon sizes). Zero license gates.
6. Build the responsive App Shell (desktop icon rail + mobile bottom tab bar + `Cmd/Ctrl+K` command palette + Light/Dark theme) and `/setup` first-run wizard.
7. Add a multi-stage non-root `Dockerfile` (`node:22-bookworm-slim`), `docker-compose.yml`, `.env.example`, and automated tests covering auth, CSRF, rate limiting, and `/setup`.

Verify by building the Docker image, running `docker compose up -d`, and confirming healthcheck + unit/integration tests pass.
```
