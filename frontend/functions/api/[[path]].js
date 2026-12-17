/**
 * Same-origin proxy: /api/* on Pages -> the backend host (env BACKEND_ORIGIN), /api prefix stripped,
 * like nginx.conf does in Compose. Streams the body both ways, so SSE and uploads pass through.
 * PROXY_SECRET (a Pages secret) is sent as X-Kitzur-Proxy; the VM's Caddy rejects requests without it.
 */
const MISCONFIGURED = 500;

export async function onRequest({ request, env }) {
  if (!env.BACKEND_ORIGIN) {
    return new Response("BACKEND_ORIGIN is not set", { status: MISCONFIGURED });
  }
  const incoming = new URL(request.url);
  // Only the path and query come from the request. A path such as //other.host/x then stays a
  // path on BACKEND_ORIGIN, so no request can send the secret header to another host.
  const target = new URL(env.BACKEND_ORIGIN);
  target.pathname = incoming.pathname.replace(/^\/api/, "") || "/";
  target.search = incoming.search;
  const upstream = new Request(target, request);
  upstream.headers.set("X-Forwarded-Host", incoming.host);
  if (env.PROXY_SECRET) upstream.headers.set("X-Kitzur-Proxy", env.PROXY_SECRET);
  return fetch(upstream);
}
