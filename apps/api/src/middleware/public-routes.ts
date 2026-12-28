/**
 * Exact public API allowlist.
 * Keep this method-aware: a public path must not make other HTTP methods public.
 * New /api/public/* routes remain protected until explicitly reviewed here.
 */
const PUBLIC_ROUTE_METHODS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  '/api/public/landing': ['GET'],
  '/api/public/seo': ['GET'],
  '/robots.txt': ['GET'],
  '/sitemap.xml': ['GET'],
  '/api/public/privacy/operator': ['GET'],
  '/api/weather': ['GET'],
  '/api/forum/topics': ['GET'],
  '/api/public/guest-chat/messages': ['GET'],
  '/api/public/calls/guest-access': ['POST'],
  '/api/public/ai/assistant': ['POST'],
  '/api/internal/mediamtx-auth': ['POST'],
  '/api/health': ['GET'],
  '/api/ready': ['GET'],
  '/health': ['GET'],
  '/ready': ['GET'],
  '/api/auth/login': ['POST'],
  '/api/auth/mfa/verify': ['POST'],
  '/api/auth/register': ['POST'],
  '/api/auth/verify-contact': ['POST'],
  '/api/auth/captcha': ['GET'],
  '/api/auth/logout': ['POST'],
  '/api/auth/esia/status': ['GET'],
  '/api/auth/esia/start': ['GET'],
  '/api/auth/esia/callback': ['GET'],
  '/api/integrations/max/webhook': ['POST'],
  '/api/webhooks/max': ['POST'],
  '/api/webhooks/whatsapp': ['GET', 'POST'],
  '/api/payments/provider/webhook': ['GET', 'POST'],
});

export function isPublicRoute(method: string, path: string): boolean {
  return PUBLIC_ROUTE_METHODS[path]?.includes(method.toUpperCase()) ?? false;
}

export function getPublicRouteAllowlist(): Readonly<Record<string, readonly string[]>> {
  return PUBLIC_ROUTE_METHODS;
}
