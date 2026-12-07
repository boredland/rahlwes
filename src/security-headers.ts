/**
 * Response headers every page and endpoint carries.
 *
 * They are applied twice because Cloudflare serves the two kinds of response from two places:
 * prerendered pages come straight from Workers Assets, which reads `public/_headers` and never
 * runs the Worker, while the admin, the API and the media route are answered by the Worker, which
 * ignores `_headers`. `test/security-headers.test.ts` keeps the file and this list identical.
 *
 * Only headers that cannot break a page are here. Left out on purpose:
 * - an enforcing Content-Security-Policy: every page has 6 to 8 inline scripts and over 10
 *   inline `style` attributes, so `script-src 'self'` would break it and `'unsafe-inline'`
 *   would protect nothing;
 * - Cross-Origin-Opener-Policy: Keystatic's GitHub login opens a popup and needs the opener;
 * - HSTS `includeSubDomains` and `preload`: `preload` cannot be undone, and subdomains such as
 *   `send.` and `marketing.` are not served by this Worker.
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000',
}

/**
 * A copy of the response with the headers set. A response whose headers are immutable (one
 * returned by `fetch`, or `Response.redirect`) cannot be edited in place, so it is rebuilt around
 * the same body; a 101 upgrade is returned as it is because it carries a socket, not a body.
 */
export function withSecurityHeaders(response: Response): Response {
  if (response.status === 101) return response

  const secured = new Response(response.body, response)
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (!secured.headers.has(name)) secured.headers.set(name, value)
  }
  return secured
}
