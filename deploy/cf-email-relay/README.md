# WorkGrid Cloudflare Email Relay Worker (MIT)

Relays inbound emails from Cloudflare Email Routing to your self-hosted WorkGrid instance (`POST /api/inbound`) with zero open inbound firewall ports.

## Deploy
1. Edit `WORKGRID_URL` in `wrangler.toml` to match your WorkGrid `APP_URL`.
2. Set the shared HMAC secret (must match `INBOUND_WEBHOOK_SECRET` in WorkGrid's `.env`):
   ```bash
   npx wrangler secret put INBOUND_WEBHOOK_SECRET
   ```
3. Deploy the worker:
   ```bash
   npx wrangler deploy
   ```
4. In Cloudflare Dashboard → **Email → Email Routing → Routing Rules**, set your Catch-all (or custom address) action to **Send to a Worker → `workgrid-email-relay`**.
