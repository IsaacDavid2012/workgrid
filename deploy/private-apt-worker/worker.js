/**
 * Cloudflare Worker: Private Locked APT Repository Proxy (R2-backed)
 *
 * Deploy to `apt.yourdomain.com` with:
 *   - R2 bucket binding: APT_BUCKET (containing `Packages`, `Packages.gz`, `Release`, `pool/main/*.deb`)
 *   - Secret: ALLOWED_TOKENS (comma-separated list of private / customer license tokens)
 *
 * Buyers configure `/etc/apt/auth.conf.d/workgrid.conf` with `login workgrid` + `password <token>`.
 * Anyone without a valid token receives HTTP 401 Unauthorized.
 */
export default {
  async fetch(request, env) {
    const auth = request.headers.get("Authorization") || "";
    if (!auth.startsWith("Basic ")) {
      return unauthorized();
    }

    let decoded = "";
    try {
      decoded = atob(auth.slice(6).trim());
    } catch {
      return unauthorized();
    }

    const idx = decoded.indexOf(":");
    if (idx === -1) return unauthorized();
    const user = decoded.slice(0, idx);
    const token = decoded.slice(idx + 1);

    const allowed = String(env.ALLOWED_TOKENS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    if (user !== "workgrid" || !allowed.includes(token)) {
      return unauthorized();
    }

    const url = new URL(request.url);
    const key = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    if (!key || key.includes("..") || key.startsWith(".")) {
      return new Response("Forbidden", { status: 403 });
    }

    const obj = await env.APT_BUCKET.get(key);
    if (!obj) {
      return new Response("Not Found", { status: 404 });
    }

    const headers = new Headers();
    obj.writeHttpMetadata(headers);
    headers.set("etag", obj.httpEtag);
    return new Response(obj.body, { headers });
  },
};

function unauthorized() {
  return new Response("401 Unauthorized: Valid WorkGrid APT license token required.\n", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="WorkGrid Private APT"' },
  });
}
