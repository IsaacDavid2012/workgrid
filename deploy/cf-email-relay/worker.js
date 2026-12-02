/**
 * WorkGrid Companion Cloudflare Email Routing Worker (MIT License)
 *
 * Receives inbound emails via Cloudflare Email Routing, signs them with
 * HMAC-SHA256(INBOUND_WEBHOOK_SECRET), relays raw MIME to POST /api/inbound,
 * and enforces store / forward / reject decisions at the edge.
 */

const MAX_SIZE_BYTES = 25 * 1024 * 1024; // 25 MiB

async function signPayload(secret, timestamp, fromAddr, toAddr, rawBytes) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const prefix = enc.encode(`v1\n${timestamp}\n${fromAddr}\n${toAddr}\n`);
  const combined = new Uint8Array(prefix.byteLength + rawBytes.byteLength);
  combined.set(prefix, 0);
  combined.set(rawBytes, prefix.byteLength);

  const sigBuf = await crypto.subtle.sign("HMAC", key, combined);
  return Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export default {
  async email(message, env, _ctx) {
    if (message.rawSize > MAX_SIZE_BYTES) {
      message.setReject("Message exceeds 25 MiB limit");
      return;
    }

    const rawBytes = new Uint8Array(await new Response(message.raw).arrayBuffer());
    const timestamp = String(Math.floor(Date.now() / 1000));
    const fromAddr = message.from || "";
    const toAddr = message.to || "";

    const signature = await signPayload(
      env.INBOUND_WEBHOOK_SECRET,
      timestamp,
      fromAddr,
      toAddr,
      rawBytes,
    );

    const targetUrl = `${env.WORKGRID_URL.replace(/\/+$/, "")}/api/inbound`;
    const res = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "message/rfc822",
        "x-workgrid-timestamp": timestamp,
        "x-workgrid-from": fromAddr,
        "x-workgrid-to": toAddr,
        "x-workgrid-signature": `sha256=${signature}`,
      },
      body: rawBytes,
    });

    if (!res.ok) {
      throw new Error(`WorkGrid relay returned HTTP ${res.status}`);
    }

    const data = await res.json();
    if (data.decision === "reject") {
      message.setReject(data.reason || "Recipient rejected");
      return;
    }

    if (data.decision === "forward" && data.forwardTo) {
      await message.forward(data.forwardTo);
    }
  },
};
