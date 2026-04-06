import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { logger } from '../utils/logger';
import { isSafeUrl } from '../utils/urlSafety';
import { verifyCallbackToken } from '../utils/callbackAuth';
import { getAuthProvider } from '../services/auth-provider.service';
import { handler as executorHandler } from './executor';
import {
  createScheduler,
  getScheduler,
  listSchedulers,
  updateScheduler,
  deleteScheduler,
  toggleSchedulerStatus,
  getSchedulerHistory,
  getGlobalHistory,
  getHistoryEntry,
  updateHistoryEntry,
  writeAuditLog,
  getSchedulerAuditLog,
  computeSchedulerDiff,
} from '../services/dynamodb.service';
import {
  upsertEventBridgeRule,
  deleteEventBridgeRule,
  setRuleEnabled,
  buildRuleName,
} from '../services/eventbridge.service';
import {
  saveAuthSecret,
  deleteAuthSecret,
  maskSchedulerAuth,
} from '../services/secrets.service';
import type { SchedulerAuth } from '../services/dynamodb.service';

// ─── Helpers ────────────────────────────────────────────────────────────────

function response(
  statusCode: number,
  body: unknown,
  headers: Record<string, string> = {}
): APIGatewayProxyResult {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type,Authorization',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
      ...headers,
    },
    body: JSON.stringify(body),
  };
}

function ok(body: unknown): APIGatewayProxyResult {
  return response(200, body);
}

function created(body: unknown): APIGatewayProxyResult {
  return response(201, body);
}

function notFound(msg = 'Not found'): APIGatewayProxyResult {
  return response(404, { error: msg });
}

function badRequest(msg: string): APIGatewayProxyResult {
  return response(400, { error: msg });
}

function serverError(msg: string): APIGatewayProxyResult {
  return response(500, { error: msg });
}

function forbidden(msg = 'Forbidden'): APIGatewayProxyResult {
  return response(403, { error: msg });
}

/** Strip secretArn from the auth field before sending to the frontend. */
function safeScheduler(s: import('../services/dynamodb.service').Scheduler) {
  if (!s.auth) return s;
  return { ...s, auth: maskSchedulerAuth(s.auth) };
}

/** Validates an AWS EventBridge schedule expression (cron or rate format). */
function isValidScheduleExpression(expr: string): boolean {
  if (/^rate\(\d+ (minute|minutes|hour|hours|day|days)\)$/.test(expr)) return true;
  if (/^cron\(.+\)$/.test(expr)) {
    const inner = expr.slice(5, -1).trim();
    return inner.split(/\s+/).length === 6;
  }
  return false;
}

const ALLOWED_HTTP_METHODS = new Set(['GET', 'POST', 'PUT']);

/**
 * Validates fields shared by POST (create) and PUT (update):
 * - cron/rate expression format
 * - httpMethod whitelist
 * - payload must be valid JSON and ≤ 10,000 characters
 * Returns an error message string, or null if all valid.
 */
function validateSchedulerFields(data: Record<string, unknown>): string | null {
  if (data.cronExpression !== undefined &&
      !isValidScheduleExpression(String(data.cronExpression))) {
    return 'cronExpression must be a valid AWS schedule expression ' +
           '(e.g. cron(0 9 * * ? *) or rate(1 hour))';
  }
  if (data.httpMethod !== undefined &&
      !ALLOWED_HTTP_METHODS.has(String(data.httpMethod).toUpperCase())) {
    return `httpMethod must be one of: ${[...ALLOWED_HTTP_METHODS].join(', ')}`;
  }
  if (data.payload !== undefined && data.payload !== null && data.payload !== '') {
    const payloadStr = String(data.payload);
    if (payloadStr.length > 10_000) {
      return 'payload must not exceed 10,000 characters';
    }
    try {
      JSON.parse(payloadStr);
    } catch {
      return 'payload must be valid JSON';
    }
  }
  return null;
}

/** Extract the calling user's email from Cognito JWT claims injected by API Gateway. */
function extractUser(event: APIGatewayProxyEvent): string {
  const claims = event.requestContext?.authorizer?.claims as Record<string, string> | undefined;
  return claims?.email ?? claims?.['cognito:username'] ?? claims?.sub ?? 'system';
}

type UserRole = 'admin' | 'developer' | 'viewer';

/**
 * Read the user's Cognito group from JWT claims.
 * cognito:groups is a space-separated list when injected by API Gateway.
 * Falls back to 'viewer' — no accidental elevated access.
 */
function extractUserRole(event: APIGatewayProxyEvent): UserRole {
  const claims = event.requestContext?.authorizer?.claims as Record<string, string> | undefined;
  const groups = (claims?.['cognito:groups'] ?? '').toLowerCase();
  if (groups.includes('admin'))     return 'admin';
  if (groups.includes('developer')) return 'developer';
  return 'viewer';
}

function canWrite(role: UserRole): boolean {
  return role === 'admin' || role === 'developer';
}

function canDelete(role: UserRole): boolean {
  return role === 'admin';
}

function parseBody(body: string | null): { data: Record<string, unknown> } | { error: string } {
  if (!body) return { error: 'Request body required' };
  try {
    const data = JSON.parse(body);
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
      return { error: 'Request body must be a JSON object' };
    }
    return { data: data as Record<string, unknown> };
  } catch {
    return { error: 'Invalid JSON in request body' };
  }
}

// ─── Route Dispatcher ────────────────────────────────────────────────────────

export const handler = async (
  event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> => {
  const { httpMethod, path, pathParameters, queryStringParameters, body } =
    event;

  // CORS preflight
  if (httpMethod === 'OPTIONS') {
    return response(204, '');
  }

  try {
    // GET /users  — admin only, read-only list from IdP
    if (httpMethod === 'GET' && path === '/users') {
      if (extractUserRole(event) !== 'admin') return forbidden('Only admin can view user list');
      const users = await getAuthProvider().listUsers();
      return ok(users);
    }

    // GET /history  (must be before /{id} routes)
    if (httpMethod === 'GET' && path === '/history') {
      const limit = parseInt(
        queryStringParameters?.limit ?? '100',
        10
      );
      const schedulerIdFilter = queryStringParameters?.schedulerId;
      const items = await getGlobalHistory(limit, schedulerIdFilter);
      return ok(items);
    }

    // GET /schedulers
    if (httpMethod === 'GET' && path === '/schedulers') {
      const schedulers = await listSchedulers();
      return ok(schedulers.map(safeScheduler));
    }

    // POST /schedulers
    if (httpMethod === 'POST' && path === '/schedulers') {
      if (!canWrite(extractUserRole(event))) return forbidden('Only admin or developer can create schedulers');
      const parsed = parseBody(body);
      if ('error' in parsed) return badRequest(parsed.error);
      const data = parsed.data;

      if (!data.name || !data.cronExpression || !data.targetUrl) {
        return badRequest('name, cronExpression and targetUrl are required');
      }

      const postFieldError = validateSchedulerFields(data);
      if (postFieldError) return badRequest(postFieldError);

      const targetCheck = isSafeUrl(String(data.targetUrl));
      if (!targetCheck.safe) return badRequest(`targetUrl: ${targetCheck.reason}`);

      if (data.onSuccessUrl) {
        const cbCheck = isSafeUrl(String(data.onSuccessUrl));
        if (!cbCheck.safe) return badRequest(`onSuccessUrl: ${cbCheck.reason}`);
      }
      if (data.onFailureUrl) {
        const cbCheck = isSafeUrl(String(data.onFailureUrl));
        if (!cbCheck.safe) return badRequest(`onFailureUrl: ${cbCheck.reason}`);
      }

      const callerEmail = extractUser(event);
      const scheduler = await createScheduler({
        name: String(data.name).slice(0, 200),
        description: data.description ? String(data.description).slice(0, 500) : undefined,
        cronExpression: String(data.cronExpression),
        targetUrl: String(data.targetUrl),
        httpMethod: (data.httpMethod as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE') ?? 'POST',
        headers: data.headers as Record<string, string> | undefined,
        payload: data.payload ? String(data.payload).slice(0, 10_000) : undefined,
        status: (data.status as 'active' | 'inactive') ?? 'active',
        asyncExecution: Boolean(data.asyncExecution) ?? false,
        maxAsyncDurationMinutes: data.maxAsyncDurationMinutes
          ? Number(data.maxAsyncDurationMinutes)
          : undefined,
        onSuccessUrl: data.onSuccessUrl ? String(data.onSuccessUrl) : undefined,
        onFailureUrl: data.onFailureUrl ? String(data.onFailureUrl) : undefined,
        lastSuccessAt: data.lastSuccessAt ? String(data.lastSuccessAt) : undefined,
        createdBy: callerEmail,
        updatedBy: callerEmail,
      });

      // Persist auth credentials to Secrets Manager if provided
      if (data.auth) {
        const authData = data.auth as Record<string, unknown>;
        const authType = String(authData.type ?? 'none') as SchedulerAuth['type'];
        if (authType !== 'none') {
          const sensitive = {
            value:        authData.value        ? String(authData.value)        : undefined,
            password:     authData.password     ? String(authData.password)     : undefined,
            clientSecret: authData.clientSecret ? String(authData.clientSecret) : undefined,
          };
          const hasSensitive = Object.values(sensitive).some(Boolean);
          const authRecord: SchedulerAuth = {
            type: authType,
            headerName: authData.headerName ? String(authData.headerName) : undefined,
            tokenUrl:   authData.tokenUrl   ? String(authData.tokenUrl)   : undefined,
            scope:      authData.scope      ? String(authData.scope)      : undefined,
            clientId:   authData.clientId   ? String(authData.clientId)   : undefined,
            username:   authData.username   ? String(authData.username)   : undefined,
          };
          if (hasSensitive) {
            authRecord.secretArn = await saveAuthSecret(scheduler.id, sensitive);
          }
          await updateScheduler(scheduler.id, { auth: authRecord });
          scheduler.auth = authRecord;
        }
      }

      const ruleName = buildRuleName(scheduler.id);
      await upsertEventBridgeRule(
        scheduler.id,
        scheduler.name,
        ruleName,
        scheduler.cronExpression,
        scheduler.status === 'active'
      );
      await updateScheduler(scheduler.id, { eventBridgeRule: ruleName });

      await writeAuditLog({
        schedulerId: scheduler.id,
        action: 'create',
        user: callerEmail,
        schedulerName: scheduler.name,
        changes: Object.entries(scheduler)
          .filter(([k]) => !['id', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'eventBridgeRule'].includes(k))
          .map(([field, newValue]) => ({ field, oldValue: undefined, newValue })),
      });
      logger.info('Scheduler created', { schedulerId: scheduler.id, name: scheduler.name, user: callerEmail });
      return created(safeScheduler({ ...scheduler, eventBridgeRule: ruleName }));
    }

    const id = pathParameters?.id;

    // GET /schedulers/{id}
    if (httpMethod === 'GET' && id && path === `/schedulers/${id}`) {
      const scheduler = await getScheduler(id);
      if (!scheduler) return notFound();
      return ok(safeScheduler(scheduler));
    }

    // PUT /schedulers/{id}
    if (httpMethod === 'PUT' && id) {
      if (!canWrite(extractUserRole(event))) return forbidden('Only admin or developer can update schedulers');
      const parsed = parseBody(body);
      if ('error' in parsed) return badRequest(parsed.error);
      const data = parsed.data;

      if (data.targetUrl) {
        const check = isSafeUrl(String(data.targetUrl));
        if (!check.safe) return badRequest(`targetUrl: ${check.reason}`);
      }
      if (data.onSuccessUrl) {
        const check = isSafeUrl(String(data.onSuccessUrl));
        if (!check.safe) return badRequest(`onSuccessUrl: ${check.reason}`);
      }
      if (data.onFailureUrl) {
        const check = isSafeUrl(String(data.onFailureUrl));
        if (!check.safe) return badRequest(`onFailureUrl: ${check.reason}`);
      }

      const putFieldError = validateSchedulerFields(data);
      if (putFieldError) return badRequest(putFieldError);

      const existing = await getScheduler(id);
      if (!existing) return notFound();

      const callerEmail = extractUser(event);

      // Handle auth update: extract sensitive fields, persist to Secrets Manager
      let authForUpdate: SchedulerAuth | undefined = existing.auth;
      if (data.auth !== undefined) {
        const authData = data.auth as Record<string, unknown>;
        const authType = String(authData.type ?? 'none') as SchedulerAuth['type'];

        if (authType === 'none') {
          // User cleared auth — delete secret if it existed
          if (existing.auth?.secretArn) {
            await deleteAuthSecret(id);
          }
          authForUpdate = { type: 'none' };
        } else {
          const sensitive = {
            value:        authData.value        ? String(authData.value)        : undefined,
            password:     authData.password     ? String(authData.password)     : undefined,
            clientSecret: authData.clientSecret ? String(authData.clientSecret) : undefined,
          };
          const hasSensitive = Object.values(sensitive).some(Boolean);
          authForUpdate = {
            type: authType,
            headerName: authData.headerName ? String(authData.headerName) : undefined,
            tokenUrl:   authData.tokenUrl   ? String(authData.tokenUrl)   : undefined,
            scope:      authData.scope      ? String(authData.scope)      : undefined,
            clientId:   authData.clientId   ? String(authData.clientId)   : undefined,
            username:   authData.username   ? String(authData.username)   : undefined,
            // Preserve existing secretArn unless we are updating sensitive fields
            secretArn: existing.auth?.secretArn,
          };
          if (hasSensitive) {
            authForUpdate.secretArn = await saveAuthSecret(id, sensitive);
          }
        }
      }

      // Remove the raw auth (with sensitive fields) from the data passed to updateScheduler
      const { auth: _authFromBody, ...dataWithoutAuth } = data as Record<string, unknown>;
      const updated = await updateScheduler(id, {
        ...dataWithoutAuth,
        ...(data.auth !== undefined ? { auth: authForUpdate } : {}),
        updatedBy: callerEmail,
      });

      // Sync EventBridge rule if cron or status changed
      if (data.cronExpression || data.status) {
        const ruleName = existing.eventBridgeRule ?? buildRuleName(id);
        await upsertEventBridgeRule(
          id,
          updated!.name,
          ruleName,
          updated!.cronExpression,
          updated!.status === 'active'
        );
      }

      const diff = computeSchedulerDiff(existing, updated!);
      if (diff.length > 0) {
        await writeAuditLog({
          schedulerId: id,
          action: 'update',
          user: callerEmail,
          schedulerName: updated!.name,
          changes: diff,
        });
      }
      logger.info('Scheduler updated', { schedulerId: id, user: callerEmail, fields: Object.keys(data) });
      return ok(safeScheduler(updated!));
    }

    // DELETE /schedulers/{id}
    if (httpMethod === 'DELETE' && id) {
      if (!canDelete(extractUserRole(event))) return forbidden('Only admin can delete schedulers');
      const existing = await getScheduler(id);
      if (!existing) return notFound();

      const delUser = extractUser(event);
      if (existing.eventBridgeRule) {
        await deleteEventBridgeRule(existing.eventBridgeRule);
      }
      // Delete auth secret from Secrets Manager if configured
      if (existing.auth?.secretArn) {
        await deleteAuthSecret(id);
      }
      await deleteScheduler(id);

      await writeAuditLog({
        schedulerId: id,
        action: 'delete',
        user: delUser,
        schedulerName: existing.name,
        // Store full config snapshot so deleted schedulers are auditable
        changes: Object.entries(existing)
          .filter(([k]) => !['createdAt', 'updatedAt', 'createdBy', 'updatedBy'].includes(k))
          .map(([field, oldValue]) => ({ field, oldValue, newValue: undefined })),
      });
      logger.info('Scheduler deleted', { schedulerId: id, name: existing.name, user: delUser });
      return ok({ message: 'Deleted' });
    }

    // POST /schedulers/{id}/toggle
    if (
      httpMethod === 'POST' &&
      id &&
      path === `/schedulers/${id}/toggle`
    ) {
      if (!canWrite(extractUserRole(event))) return forbidden('Only admin or developer can toggle schedulers');
      const scheduler = await getScheduler(id);
      if (!scheduler) return notFound();

      const toggleUser = extractUser(event);
      const updated = await toggleSchedulerStatus(id, toggleUser);

      if (updated?.eventBridgeRule) {
        await setRuleEnabled(
          updated.eventBridgeRule,
          updated.status === 'active'
        );
      }

      await writeAuditLog({
        schedulerId: id,
        action: 'toggle',
        user: toggleUser,
        schedulerName: scheduler.name,
        changes: [{ field: 'status', oldValue: scheduler.status, newValue: updated?.status }],
      });
      logger.info('Scheduler toggled', { schedulerId: id, newStatus: updated?.status, user: toggleUser });
      return ok(updated ? safeScheduler(updated) : updated);
    }

    // POST /schedulers/{id}/watermark  — manually set or clear the watermark date
    // Body: { date: "YYYY-MM-DD" }  or  { date: null } to clear
    if (
      httpMethod === 'POST' &&
      id &&
      path === `/schedulers/${id}/watermark`
    ) {
      if (!canWrite(extractUserRole(event))) return forbidden('Only admin or developer can set the watermark');
      const parsed = parseBody(body);
      if ('error' in parsed) return badRequest(parsed.error);

      const scheduler = await getScheduler(id);
      if (!scheduler) return notFound();

      const { date } = parsed.data as { date?: string | null };

      // Validate: accept YYYY-MM-DD or any parseable ISO datetime string
      if (date !== null && date !== undefined) {
        const parsed = new Date(String(date));
        if (isNaN(parsed.getTime())) {
          return badRequest('date must be a valid date or datetime (e.g. 2026-02-27 or 2026-02-27T14:30:00Z), or null to clear');
        }
      }

      const newLastSuccessAt = date ? new Date(String(date)).toISOString() : undefined;
      const updated = await updateScheduler(id, {
        lastSuccessAt: newLastSuccessAt,
        updatedBy: extractUser(event),
      });

      const user = extractUser(event);
      await writeAuditLog({
        schedulerId: id,
        action: 'update',
        user,
        schedulerName: scheduler.name,
        changes: [{ field: 'watermark (lastSuccessAt)', oldValue: scheduler.lastSuccessAt ?? null, newValue: newLastSuccessAt ?? null }],
      });

      logger.info('Watermark updated', { schedulerId: id, date: newLastSuccessAt ?? 'cleared', user });
      return ok(updated);
    }

    // POST /schedulers/{id}/trigger — admin-only ad-hoc execution
    if (
      httpMethod === 'POST' &&
      id &&
      path === `/schedulers/${id}/trigger`
    ) {
      if (extractUserRole(event) !== 'admin') return forbidden('Only admin can manually trigger schedulers');
      const scheduler = await getScheduler(id);
      if (!scheduler) return notFound();

      const triggerUser = extractUser(event);

      // Optional payload override from request body
      let payloadOverride: string | undefined;
      if (body) {
        const parsed = parseBody(body);
        if ('data' in parsed && parsed.data.payload) {
          const override = String(parsed.data.payload);
          try {
            JSON.parse(override); // must be valid JSON
            payloadOverride = override;
          } catch {
            return badRequest('payload override must be valid JSON');
          }
        }
      }

      logger.info('Manual trigger initiated', { schedulerId: id, user: triggerUser, payloadOverride: !!payloadOverride });
      await executorHandler({ schedulerId: id, manualTrigger: true, payloadOverride });

      // Return the freshest history entry (the one just written by the executor)
      const history = await getSchedulerHistory(id, 1);
      return ok({ message: 'Triggered successfully', run: history[0] ?? null });
    }

    // GET /schedulers/{id}/history
    if (
      httpMethod === 'GET' &&
      id &&
      path === `/schedulers/${id}/history`
    ) {
      const limit = parseInt(
        queryStringParameters?.limit ?? '50',
        10
      );
      const history = await getSchedulerHistory(id, limit);
      return ok(history);
    }

    // GET /schedulers/{id}/audit
    if (
      httpMethod === 'GET' &&
      id &&
      path === `/schedulers/${id}/audit`
    ) {
      const limit = parseInt(queryStringParameters?.limit ?? '100', 10);
      const entries = await getSchedulerAuditLog(id, limit);
      return ok(entries);
    }

    // POST /async-callback/{runId}
    // Called by the long-running process when it finishes (or fails).
    // No Cognito auth required — the runId UUID acts as the bearer token.
    if (httpMethod === 'POST' && path.startsWith('/async-callback/')) {
      const runId = path.split('/').pop();
      if (!runId) return badRequest('Missing runId');

      // Verify HMAC token passed as ?token= query param
      const token = queryStringParameters?.token;
      if (!token || !verifyCallbackToken(runId, token)) {
        logger.warn('Async callback rejected — invalid token', { runId });
        return response(401, { error: 'Invalid or missing callback token' });
      }

      const parsed = parseBody(body);
      if ('error' in parsed) return badRequest(parsed.error);
      const data = parsed.data;

      const { status, errorMessage, details } = data as {
        status: string;
        errorMessage?: string;
        details?: Record<string, unknown>;
      };

      if (status !== 'completed' && status !== 'failed') {
        return badRequest('status must be "completed" or "failed"');
      }

      const entry = await getHistoryEntry(runId);
      if (!entry) return notFound('History entry not found');

      const callbackReceivedAt = new Date().toISOString();

      const updated = await updateHistoryEntry(runId, {
        asyncStatus: status as 'completed' | 'failed',
        success: status === 'completed',
        errorMessage: status === 'failed' ? (errorMessage ?? 'Process reported failure') : undefined,
        callbackReceivedAt,
        callbackData: details,
      });

      // Advance the watermark on success — so next run's {{WATERMARK}} starts here
      if (status === 'completed') {
        await updateScheduler(entry.schedulerId, {
          lastSuccessAt: entry.triggeredAt,
        });
      }

      // Fire onFailureUrl if the process reported failure
      if (status === 'failed') {
        const scheduler = await getScheduler(entry.schedulerId);
        if (scheduler?.onFailureUrl) {
          try {
            await (await import('axios')).default.post(
              scheduler.onFailureUrl,
              {
                schedulerId: entry.schedulerId,
                schedulerName: scheduler.name,
                runId,
                triggeredAt: entry.triggeredAt,
                errorMessage: errorMessage ?? 'Process reported failure',
                triggerSource: entry.triggerSource,
              },
              { timeout: 10_000 }
            );
            logger.info('Failure callback sent (async)', { schedulerId: entry.schedulerId, onFailureUrl: scheduler.onFailureUrl });
          } catch (cbErr) {
            logger.warn('Failure callback failed (non-fatal)', {
              schedulerId: entry.schedulerId,
              error: cbErr instanceof Error ? cbErr.message : String(cbErr),
            });
          }
        }
      }

      logger.info('Async callback received', {
        runId,
        status,
        schedulerId: entry.schedulerId,
      });

      return ok({ message: 'Job status updated', runId, status });
    }

    return response(404, { error: 'Route not found' });
  } catch (err) {
    logger.error('Unhandled handler error', {
      method: event.httpMethod,
      path: event.path,
      error: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
    });
    // Never expose internal error details to the client
    return serverError('Internal server error');
  }
};
