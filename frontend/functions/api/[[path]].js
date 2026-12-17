/**
 * Same-origin proxy: /api/* on Pages -> the backend host (env BACKEND_ORIGIN), /api prefix stripped,
 * like nginx.conf does in Compose. Streams the body both ways, so SSE and uploads pass through.
 * PROXY_SECRET (a Pages secret) is sent as X-Kitzur-Proxy; the VM's Caddy rejects requests without it.
 */
export async function onRequest({ request, env }) {
  const incoming = new URL(request.url);
  const target = new URL(
    incoming.pathname.replace(/^\/api/, "") + incoming.search,
    env.BACKEND_ORIGIN,
  );
  const upstream = new Request(target, request);
  upstream.headers.set("X-Forwarded-Host", incoming.host);
  if (env.PROXY_SECRET) upstream.headers.set("X-Kitzur-Proxy", env.PROXY_SECRET);
  return fetch(upstream);
}
