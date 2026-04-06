import {
  SecretsManagerClient,
  CreateSecretCommand,
  PutSecretValueCommand,
  GetSecretValueCommand,
  DeleteSecretCommand,
  ResourceNotFoundException,
} from '@aws-sdk/client-secrets-manager';
import type { SchedulerAuth } from './dynamodb.service';
import { logger } from '../utils/logger';

const isLocal = process.env.IS_LOCAL === 'true';
const STAGE  = process.env.STAGE  ?? 'dev';
const REGION = process.env.AWS_REGION ?? 'us-east-1';

const smClient = isLocal
  ? null
  : new SecretsManagerClient({ region: REGION });

/** Sensitive fields stored in Secrets Manager (one JSON blob per scheduler). */
interface SecretPayload {
  value?: string;        // api_key value or bearer token
  password?: string;     // basic_auth password
  clientSecret?: string; // oauth2_client_credentials client secret
}

/** Deterministic secret name for a scheduler. */
function secretName(schedulerId: string): string {
  return `scheduler-app/${STAGE}/scheduler-${schedulerId}/auth`;
}

/**
 * Create or update the auth secret for a scheduler in Secrets Manager.
 * Merges with the existing secret so only supplied (non-empty) fields are overwritten.
 * Returns the secret ARN.
 */
export async function saveAuthSecret(
  schedulerId: string,
  sensitive: SecretPayload
): Promise<string> {
  const name = secretName(schedulerId);

  if (isLocal) {
    logger.info(`[LOCAL] Would save auth secret: ${name}`);
    return `arn:aws:secretsmanager:${REGION}:000000000000:secret:${name}`;
  }

  // Read the existing secret so we can merge — avoids wiping fields not in this update
  let existing: SecretPayload = {};
  let secretExists = false;
  try {
    const current = await smClient!.send(new GetSecretValueCommand({ SecretId: name }));
    if (current.SecretString) existing = JSON.parse(current.SecretString) as SecretPayload;
    secretExists = true;
  } catch (e) {
    if (!(e instanceof ResourceNotFoundException)) throw e;
    // Secret does not exist yet — will be created below
  }

  // Merge: only overwrite fields with non-empty values from the caller
  const merged: SecretPayload = { ...existing };
  if (sensitive.value !== undefined && sensitive.value !== '')
    merged.value = sensitive.value;
  if (sensitive.password !== undefined && sensitive.password !== '')
    merged.password = sensitive.password;
  if (sensitive.clientSecret !== undefined && sensitive.clientSecret !== '')
    merged.clientSecret = sensitive.clientSecret;

  if (secretExists) {
    await smClient!.send(
      new PutSecretValueCommand({ SecretId: name, SecretString: JSON.stringify(merged) })
    );
    const { ARN } = await smClient!.send(new GetSecretValueCommand({ SecretId: name }));
    return ARN!;
  }

  const result = await smClient!.send(
    new CreateSecretCommand({
      Name: name,
      SecretString: JSON.stringify(merged),
      Description: `Auth credentials for scheduler-app scheduler ${schedulerId}`,
      Tags: [
        { Key: 'Project',     Value: 'scheduler-app' },
        { Key: 'Environment', Value: STAGE },
        { Key: 'ManagedBy',   Value: 'scheduler-app' },
        { Key: 'SchedulerId', Value: schedulerId },
      ],
    })
  );
  return result.ARN!;
}

/** Delete the auth secret when a scheduler is deleted. Swallows ResourceNotFoundException. */
export async function deleteAuthSecret(schedulerId: string): Promise<void> {
  if (isLocal) {
    logger.info(`[LOCAL] Would delete auth secret for scheduler ${schedulerId}`);
    return;
  }
  try {
    await smClient!.send(
      new DeleteSecretCommand({
        SecretId: secretName(schedulerId),
        ForceDeleteWithoutRecovery: true,
      })
    );
  } catch (e) {
    if (!(e instanceof ResourceNotFoundException)) {
      logger.warn('Failed to delete auth secret (non-fatal)', {
        schedulerId,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
}

/**
 * Resolve the auth configuration into HTTP headers ready to merge into the
 * outgoing HTTP request. Called by the executor at runtime before each call.
 */
export async function resolveAuthHeaders(
  auth: SchedulerAuth | undefined
): Promise<Record<string, string>> {
  if (!auth || auth.type === 'none') return {};

  if (isLocal) {
    logger.info('[LOCAL] Skipping Secrets Manager — returning empty auth headers');
    return {};
  }

  let secret: SecretPayload = {};
  if (auth.secretArn) {
    try {
      const result = await smClient!.send(
        new GetSecretValueCommand({ SecretId: auth.secretArn })
      );
      if (result.SecretString) secret = JSON.parse(result.SecretString) as SecretPayload;
    } catch (e) {
      logger.error('Failed to retrieve auth secret', {
        secretArn: auth.secretArn,
        error: e instanceof Error ? e.message : String(e),
      });
      return {};
    }
  }

  switch (auth.type) {
    case 'api_key': {
      if (!secret.value) return {};
      const headerName = auth.headerName ?? 'X-API-Key';
      return { [headerName]: secret.value };
    }

    case 'bearer_token': {
      if (!secret.value) return {};
      return { Authorization: `Bearer ${secret.value}` };
    }

    case 'basic_auth': {
      const username = auth.username ?? '';
      const password = secret.password ?? '';
      const encoded = Buffer.from(`${username}:${password}`).toString('base64');
      return { Authorization: `Basic ${encoded}` };
    }

    case 'oauth2_client_credentials': {
      if (!auth.tokenUrl || !auth.clientId || !secret.clientSecret) return {};
      try {
        const { default: axios } = await import('axios');
        const params = new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: auth.clientId,
          client_secret: secret.clientSecret,
          ...(auth.scope ? { scope: auth.scope } : {}),
        });
        const res = await axios.post<{ access_token: string }>(
          auth.tokenUrl,
          params.toString(),
          {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            timeout: 10_000,
          }
        );
        return { Authorization: `Bearer ${res.data.access_token}` };
      } catch (e) {
        logger.error('OAuth2 token fetch failed', {
          tokenUrl: auth.tokenUrl,
          clientId: auth.clientId,
          error: e instanceof Error ? e.message : String(e),
        });
        return {};
      }
    }

    default:
      return {};
  }
}

/**
 * Strip `secretArn` from SchedulerAuth before returning to the frontend.
 * Replaces it with `hasCredentials: boolean` so the UI can show a lock icon.
 */
export function maskSchedulerAuth(
  auth: SchedulerAuth | undefined
): (Omit<SchedulerAuth, 'secretArn'> & { hasCredentials: boolean }) | undefined {
  if (!auth) return undefined;
  const { secretArn, ...rest } = auth;
  return { ...rest, hasCredentials: !!secretArn };
}
