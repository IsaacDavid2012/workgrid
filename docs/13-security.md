# 13 — Security Architecture & Threat Model

Security is a core selling point for a self-hosted workspace exposed to the internet. Every module must satisfy the controls below before v1 release.

## 1. Threat Model (Top Risks for a Self-Hosted Mail + RSS + Files App)
| Threat | Attack Surface | Mandatory Mitigation |
| --- | --- | --- |
| **Stored XSS via Email or RSS HTML** | Untrusted HTML in inbound emails & RSS articles | Server-side strict allowlist sanitization + sandboxed `<iframe sandbox="allow-popups allow-popups-to-escape-sandbox">` + strict CSP (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`) |
| **SSRF via RSS Feeds & Webhooks** | User-supplied feed URLs, full-text reader fetches, outbound webhooks | DNS-first private IP blocker (blocks RFC1918, loopback, link-local, metadata `169.254.169.254`, IPv6 ULA, Tailscale `100.64.0.0/10`) enforced on every redirect hop; only ports 80/443; 10s timeout; 5 MB cap |
| **Path Traversal via Mounted Host Folder / Blobs** | File upload/download, `MOUNTED_DIR` | Canonicalize with `fs.realpathSync` + verify prefix inside root; reject `..`, null bytes, and symlinks escaping root |
| **Account Takeover** | Internet-facing login page | Argon2id password hashing, Passkeys (WebAuthn), TOTP 2FA + single-use recovery codes, per-IP + per-account rate limiting, `TRUST_PROXY` explicit opt-in |
| **CSRF on Session Cookies** | State-changing endpoints | `HttpOnly; Secure; SameSite=Lax` cookies + strict `Origin` header verification against `APP_URL` on all `POST`/`PUT`/`PATCH`/`DELETE` |
| **Forged Inbound Email Webhook** | `POST /api/inbound` | Constant-time `HMAC-SHA256` signature verification over timestamp + envelope + raw body; reject timestamps >5 min old |
| **XML Bomb / MIME DoS** | Malicious `.eml`, `.ics`, or RSS XML | Bounded line lengths, max attachment count/size, max recursion depth, disabled XML DTD/XXE expansion |
| **Database / Backup Exposure** | Stolen `.db` or backup archive | Encrypt sensitive secrets at rest (`totp_secret_enc`, `dkim_private_key_enc`, provider keys) with `AES-256-GCM` using `ENCRYPTION_KEY`; store only SHA-256 hashes of sessions & API keys |

## 2. Authentication & Session Security
- **Passwords:** Argon2id (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 1`). Minimum 10 characters.
- **Sessions:** 256-bit cryptographically random token; only SHA-256 hash stored in `sessions` table. Password change or 2FA change revokes all other sessions and API keys.
- **Step-up Authentication:** Sensitive actions (changing password, adding/removing passkeys/2FA, creating `admin` API keys, configuring forwarding rules, restoring backups) require fresh password/passkey confirmation within the last 5 minutes.
- **Audit Logging:** Immutable `audit_logs` entries for logins, failed logins, API key creation/revocation, permission changes, domain/DNS edits, and permanent deletions.

## 3. Container & Runtime Hardening
- Multi-stage Docker image built on `node:22-bookworm-slim`, running as non-root `node` user (`USER 1000`).
- Read-only root filesystem compatible (only `/data` and `/tmp` need write access).
- Security headers on every response: `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`.
- Automated dependency auditing (`npm audit`, Dependabot/Renovate) and static analysis (ESLint security rules + CodeQL) in CI before every tagged release.

## 4. Backup & Disaster Recovery
- Daily automated backup to `/data/backups/` (SQLite online `.backup()` API for consistent snapshots without locking + optional blob manifest; optional off-site S3/B2 upload).
- One-click restore verification tested in CI against a clean container on every release.
