# 14 — Deployment & Self-Hosting Guide

## 1. One-Command Self-Hosting (`docker-compose.yml`)
Anyone can self-host the entire product in **one Docker container**:

```yaml
services:
  workgrid:
    image: ghcr.io/<your-org>/workgrid:latest
    container_name: workgrid
    restart: unless-stopped
    ports:
      - "127.0.0.1:3000:3000"   # Web UI, PWA, API, WebSocket
      # - "25:25"               # Uncomment only if receiving direct SMTP on port 25
    env_file: .env
    volumes:
      - ./data:/data            # SQLite DB, blobs, backups, branding
      # - /jarvis/WORK:/data/mounted:ro   # Optional read-only host folder for zero-copy email attachments
```

## 2. Minimal `.env`
```bash
APP_URL=https://mail.yourdomain.com
TRUST_PROXY=1
ENCRYPTION_KEY=<openssl rand -hex 32>

# Inbound: either port 25 (SMTP_INBOUND_PORT=25) OR Cloudflare Email Relay (SMTP_INBOUND_PORT=0)
SMTP_INBOUND_PORT=0
INBOUND_WEBHOOK_SECRET=<openssl rand -hex 32>

# Outbound: any SMTP relay (Resend, SES, Postmark, Postfix)
SMTP_URL=smtps://resend:<RESEND_API_KEY>@smtp.resend.com:465

# Optional white-label defaults (also editable in Admin -> Branding)
BRAND_NAME="WorkGrid"
BRAND_ACCENT_COLOR="#2563eb"

# Optional scale-out (leave unset to use built-in SQLite + local /data/blobs)
# DATABASE_URL=postgres://user:pass@db:5432/workgrid
# S3_BUCKET=...
```

## 3. First-Run Wizard (`/setup`)
1. Container starts → automatically applies forward-only DB migrations + generates VAPID Web Push keys if missing.
2. Open `https://mail.yourdomain.com/setup`:
   - Set your **Brand Name, Logo, and Accent Color**.
   - Create your **Admin account** (with optional Passkey/2FA right away).
   - Add your **Domain**, verify DNS (`MX`, `SPF`, `DKIM`, `DMARC`) using the built-in DNS checker, and create your first mailbox.

## 4. Networking Options
- **Behind Cloudflare Tunnel (`cloudflared`):** Point `mail.yourdomain.com` → `http://localhost:3000`, set `TRUST_PROXY=1`, deploy the companion `deploy/cf-email-relay` Worker for inbound mail (zero open firewall ports!).
- **Behind Nginx / Caddy / Traefik:** Reverse proxy HTTPS to `127.0.0.1:3000` with WebSocket upgrade headers for `/api/ws`, set `TRUST_PROXY=1`.

## 5. Upgrades & Backups
- Every container startup runs an automatic pre-migration SQLite backup to `/data/backups/` before applying new SQL migrations.
- Upgrade command: `docker compose pull && docker compose up -d`.
- CI publishes multi-arch images (`linux/amd64` and `linux/arm64`) to GHCR on every git tag.
