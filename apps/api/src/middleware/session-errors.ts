const EXPECTED_SESSION_REJECTIONS = new Set([
  'UNAUTHENTICATED',
  'INVALID_SESSION_TOKEN',
  'INVALID_SESSION_ALGORITHM',
  'INVALID_SESSION_SIGNATURE',
  'EXPIRED_OR_INVALID_SESSION_CLAIMS',
  'SESSION_REVOKED',
]);

/**
 * Only credential/token validation failures are client authentication errors.
 * Prisma, network, and unexpected runtime failures must remain server errors.
 */
export function isExpectedSessionRejection(error: unknown): boolean {
  if (error instanceof SyntaxError || error instanceof URIError) return true;
  if (!(error instanceof Error)) return false;
  return EXPECTED_SESSION_REJECTIONS.has(error.message);
}
