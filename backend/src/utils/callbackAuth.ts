import { createHmac, timingSafeEqual } from 'crypto';

function getSecret(): string {
  const secret = process.env.CALLBACK_SECRET;
  if (!secret) {
    console.warn('[callbackAuth] CALLBACK_SECRET not set — using insecure default');
  }
  return secret ?? 'local-dev-secret-change-in-prod';
}

/** Generates a 32-char hex token for a given runId using HMAC-SHA256. */
export function generateCallbackToken(runId: string): string {
  return createHmac('sha256', getSecret()).update(runId).digest('hex').slice(0, 32);
}

/** Constant-time comparison to prevent timing attacks. */
export function verifyCallbackToken(runId: string, provided: string): boolean {
  const expected = generateCallbackToken(runId);
  try {
    return timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(provided, 'utf8'));
  } catch {
    return false;
  }
}
