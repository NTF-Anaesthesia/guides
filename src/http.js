// Small HTTP helpers: the headers of every answer, escaping, the page shell.

export const SESSION_COOKIE = '__Secure-ntf_sid';
export const KIT = 'https://design.anantf.com/v1/app.css';
// The owner's core, pinned (never a moving address): app-ui's router and app-wiki's screens and styles. public/app.js
// imports the same two addresses; test/shell.test.mjs keeps them, and CORE_WIKI and the app-wiki in package.json, in step.
export const CORE = 'https://core.anawj.com';
export const CORE_UI = `${CORE}/ui/1.0.0-rc.154/`;
export const CORE_WIKI = `${CORE}/wiki/0.1.0/`;

// The core host is the one script and style source besides this site (the router and the wiki's screens).
export const CSP = `default-src 'none'; script-src 'self' ${CORE}; style-src 'self' https://design.anantf.com ${CORE}; ` +
  "font-src https://design.anantf.com; img-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; " +
  "form-action 'self' https://id.anantf.com; frame-ancestors 'none'; base-uri 'none'";

export function hasSessionCookie(header) {
  return String(header || '').split(';').some((p) => p.trim().startsWith(`${SESSION_COOKIE}=`) && p.trim().length > SESSION_COOKIE.length + 1);
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

// Every answer depends on who asked: never stored anywhere.
export function headers({ type = 'text/html; charset=utf-8', cookies = [] } = {}) {
  const h = new Headers({
    'Content-Type': type,
    // no-transform: Cloudflare then injects no Web Analytics beacon (which the CSP would block, a console error).
    'Cache-Control': 'private, no-store, no-transform',
    'X-Robots-Tag': 'noindex',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': CSP,
    // Pages differ by whether they went out compressed (see gzipped()).
    Vary: 'Accept-Encoding',
  });
  for (const c of cookies) {
    if (!c) continue;
    try { h.append('Set-Cookie', c); } catch { /* a value Headers refuses (never expected from ntf-id): skip it */ }
  }
  return h;
}

export function html(body, { status = 200, cookies = [] } = {}) {
  return new Response(body, { status, headers: headers({ cookies }) });
}

export function redirect(location, status = 302) {
  return new Response(null, { status, headers: { Location: location, 'Cache-Control': 'private, no-store, no-transform' } });
}

// Pages go out compressed. no-transform (above) stops Cloudflare compressing them on the way, so the Worker says
// "gzip" itself and the runtime compresses the body as it sends it. Only for HTML with a body, and only when the
// browser said it takes gzip.
export function gzipped(request, res) {
  const accepts = /\bgzip\b/i.test(request.headers.get('Accept-Encoding') || '');
  const type = res.headers.get('Content-Type') || '';
  if (!accepts || !type.startsWith('text/html') || res.status === 204 || res.status === 304 || res.status < 200) return res;
  if (res.status >= 300 && res.status < 400) return res;
  if (res.headers.has('Content-Encoding')) return res;
  res.headers.set('Content-Encoding', 'gzip');
  return res;
}
