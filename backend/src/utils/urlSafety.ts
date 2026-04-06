/**
 * Blocks URLs that point to internal/private network addresses.
 * Prevents SSRF attacks (e.g. hitting the AWS metadata endpoint at 169.254.169.254).
 */

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  '0.0.0.0',
  '169.254.169.254', // AWS EC2 metadata service
  '169.254.170.2',   // AWS ECS metadata service
  'metadata.google.internal',
]);

const PRIVATE_IP_PATTERNS = [
  /^127\./,           // loopback
  /^10\./,            // RFC-1918
  /^192\.168\./,      // RFC-1918
  /^172\.(1[6-9]|2\d|3[01])\./, // RFC-1918
  /^169\.254\./,      // link-local (AWS metadata)
  /^fc00:/i,          // IPv6 ULA
  /^fe80:/i,          // IPv6 link-local
  /^::1$/,            // IPv6 loopback
];

export function isSafeUrl(raw: string): { safe: boolean; reason?: string } {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { safe: false, reason: 'Invalid URL' };
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { safe: false, reason: `Scheme "${parsed.protocol}" not allowed (only http/https)` };
  }

  const host = parsed.hostname.toLowerCase();

  if (BLOCKED_HOSTNAMES.has(host)) {
    return { safe: false, reason: `Host "${host}" is not allowed` };
  }

  for (const pattern of PRIVATE_IP_PATTERNS) {
    if (pattern.test(host)) {
      return { safe: false, reason: 'Requests to private/internal IP ranges are not allowed' };
    }
  }

  return { safe: true };
}
