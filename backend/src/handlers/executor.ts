import axios from 'axios';
import { v4 as uuidv4 } from 'uuid';
import {
  getScheduler,
  writeHistory,
  updateScheduler,
  getLatestPendingHistoryEntry,
  updateHistoryEntry,
} from '../services/dynamodb.service';
import { resolveDateVariables } from '../utils/dateSubstitution';
import { logger } from '../utils/logger';
import { generateCallbackToken } from '../utils/callbackAuth';
import { resolveAuthHeaders } from '../services/secrets.service';

export interface ExecutorEvent {
  schedulerId: string;
  /** When true (manual trigger), bypasses the inactive-scheduler guard */
  manualTrigger?: boolean;
  /** Optional payload JSON string to use instead of the scheduler's stored template */
  payloadOverride?: string;
}

// Keep backward compat alias for EventBridge event shape
type EventBridgeSchedulerEvent = ExecutorEvent;

export const handler = async (
  event: EventBridgeSchedulerEvent
): Promise<void> => {
  const { schedulerId, manualTrigger = false, payloadOverride } = event;
  const triggerSource: 'manual' | 'scheduled' = manualTrigger ? 'manual' : 'scheduled';
  logger.info('Executor triggered', { schedulerId, triggerSource, payloadOverride: !!payloadOverride });

  const scheduler = await getScheduler(schedulerId);
  if (!scheduler) {
    logger.error('Scheduler not found', { schedulerId });
    return;
  }

  if (scheduler.status !== 'active' && !manualTrigger) {
    logger.info('Scheduler inactive — skipping', { schedulerId });
    return;
  }
  if (scheduler.status !== 'active' && manualTrigger) {
    logger.info('Scheduler inactive but manual trigger — proceeding', { schedulerId });
  }

  const triggeredAt = new Date().toISOString();

  // Resolve date variables in payload template.
  // payloadOverride (from manual trigger) replaces the stored template entirely.
  // Pass lastSuccessAt as watermark so {{WATERMARK}} resolves to the last checkpoint.
  let resolvedPayload: string | undefined;
  let parsedPayload: unknown;
  const rawPayload = payloadOverride ?? scheduler.payload;
  try {
    if (rawPayload) {
      resolvedPayload = resolveDateVariables(rawPayload, {
        lastSuccessAt: scheduler.lastSuccessAt,
        triggeredAt,  // {{NOW}} resolves to this — pairs with {{WATERMARK}} for gap-free windows
      });
      parsedPayload = JSON.parse(resolvedPayload);
    }
  } catch (e) {
    const errorMessage = `Payload parse error: ${e instanceof Error ? e.message : String(e)}`;
    logger.error('Failed to resolve/parse payload', { schedulerId, errorMessage });
    const failEntry = await writeHistory({
      schedulerId,
      triggeredAt,
      payload: resolvedPayload,
      success: false,
      errorMessage,
      triggerSource,
    });
    await fireFailureCallback(scheduler.onFailureUrl, {
      schedulerId,
      schedulerName: scheduler.name,
      runId: failEntry.id,
      triggeredAt,
      errorMessage,
      triggerSource,
    });
    return;
  }

  // ─── Async execution (fire-and-forget) ────────────────────────────────────
  if (scheduler.asyncExecution) {
    // ── Concurrency guard ─────────────────────────────────────────────────
    // If a previous run is still "pending", either skip (if within max duration)
    // or mark it as timed_out and proceed (if it has been stuck too long).
    // Per-scheduler setting takes priority; fall back to global env var (default 1 hour)
    const maxDurationMs = scheduler.maxAsyncDurationMinutes
      ? scheduler.maxAsyncDurationMinutes * 60_000
      : parseInt(process.env.MAX_ASYNC_DURATION_MS ?? String(60 * 60 * 1000));

    const pendingRun = await getLatestPendingHistoryEntry(schedulerId);
    if (pendingRun) {
      const ageMs = Date.now() - new Date(pendingRun.triggeredAt).getTime();
      const ageMinutes = Math.floor(ageMs / 60_000);

      if (ageMs < maxDurationMs) {
        // Previous run is still within its allowed window — skip this trigger
        logger.warn('Skipping execution — previous async run still pending', {
          schedulerId,
          pendingRunId: pendingRun.id,
          pendingAgeMinutes: ageMinutes,
          maxDurationMinutes: maxDurationMs / 60_000,
        });
        return;
      }

      // Previous run has exceeded its max duration — mark it as timed_out
      logger.warn('Marking stale async run as timed_out, proceeding with new run', {
        schedulerId,
        timedOutRunId: pendingRun.id,
        pendingAgeMinutes: ageMinutes,
      });
      const timeoutMsg = `Job timed out — no callback received after ${ageMinutes} minutes (max allowed: ${maxDurationMs / 60_000}m)`;
      await updateHistoryEntry(pendingRun.id, {
        asyncStatus: 'timed_out',
        success: false,
        errorMessage: timeoutMsg,
      });
      await fireFailureCallback(scheduler.onFailureUrl, {
        schedulerId,
        schedulerName: scheduler.name,
        runId: pendingRun.id,
        triggeredAt: pendingRun.triggeredAt,
        errorMessage: timeoutMsg,
        triggerSource: pendingRun.triggerSource,
      });
    }

    const startMs = Date.now();
    const runId = uuidv4();

    // Build callback URL if CALLBACK_BASE_URL is configured
    const callbackBaseUrl = process.env.CALLBACK_BASE_URL;
    const callbackUrl = callbackBaseUrl
      ? `${callbackBaseUrl}/async-callback/${runId}?token=${generateCallbackToken(runId)}`
      : undefined;

    // Resolve auth headers (fetches secret from Secrets Manager if configured)
    const authHeaders = await resolveAuthHeaders(scheduler.auth);

    // Fire without awaiting; include callback URL header so the process knows where to report back
    axios({
      method: scheduler.httpMethod,
      url: scheduler.targetUrl,
      headers: {
        ...(scheduler.headers ?? {}),
        ...authHeaders,
        ...(callbackUrl ? { 'X-Scheduler-Callback': callbackUrl } : {}),
      },
      data:
        ['POST', 'PUT', 'PATCH'].includes(scheduler.httpMethod) && parsedPayload
          ? parsedPayload
          : undefined,
      params:
        scheduler.httpMethod === 'GET' && parsedPayload
          ? parsedPayload
          : undefined,
      timeout: 30_000,
    }).catch((err: Error) => {
      logger.warn('Async call error (ignored)', { schedulerId, runId, error: err.message });
    });

    // If callback is configured → record as pending (lifecycle tracked via callback)
    // If no callback configured → record as success (old fire-and-forget behaviour)
    await writeHistory({
      id: runId,
      schedulerId,
      triggeredAt,
      payload: resolvedPayload,
      success: !callbackUrl,
      durationMs: Date.now() - startMs,
      async: true,
      asyncStatus: callbackUrl ? 'pending' : undefined,
      triggerSource,
    });

    logger.info('Async call fired', { schedulerId, runId, callbackUrl: callbackUrl ?? 'none' });
    return;
  }

  // ─── Synchronous execution ────────────────────────────────────────────────
  const startMs = Date.now();
  let responseStatus: number | undefined;
  let responseBody: string | undefined;
  let success = false;
  let errorMessage: string | undefined;

  // Resolve auth headers (fetches secret from Secrets Manager if configured)
  const syncAuthHeaders = await resolveAuthHeaders(scheduler.auth);

  try {
    const res = await axios({
      method: scheduler.httpMethod,
      url: scheduler.targetUrl,
      headers: { ...(scheduler.headers ?? {}), ...syncAuthHeaders },
      data:
        ['POST', 'PUT', 'PATCH'].includes(scheduler.httpMethod) && parsedPayload
          ? parsedPayload
          : undefined,
      params:
        scheduler.httpMethod === 'GET' && parsedPayload
          ? parsedPayload
          : undefined,
      timeout: 30_000,
      validateStatus: () => true, // capture non-2xx without throwing
    });

    responseStatus = res.status;
    responseBody = JSON.stringify(res.data).slice(0, 2000);
    success = res.status >= 200 && res.status < 300;
    logger.info('HTTP call completed', {
      schedulerId,
      method: scheduler.httpMethod,
      targetUrl: scheduler.targetUrl,
      responseStatus,
      success,
    });
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : String(err);
    logger.error('HTTP call failed', { schedulerId, targetUrl: scheduler.targetUrl, error: errorMessage });
  }

  const durationMs = Date.now() - startMs;

  const historyEntry = await writeHistory({
    schedulerId,
    triggeredAt,
    payload: resolvedPayload,
    responseStatus,
    responseBody,
    success,
    durationMs,
    errorMessage,
    async: false,
    triggerSource,
  });

  // ─── Update lastSuccessAt on the scheduler ────────────────────────────────
  if (success) {
    await updateScheduler(schedulerId, { lastSuccessAt: triggeredAt });
  }

  // ─── On-success callback ──────────────────────────────────────────────────
  if (success && scheduler.onSuccessUrl) {
    try {
      await axios.post(
        scheduler.onSuccessUrl,
        {
          schedulerId,
          schedulerName: scheduler.name,
          runId: historyEntry.id,
          triggeredAt,
          durationMs,
          responseStatus,
          triggerSource,
        },
        { timeout: 10_000 }
      );
      logger.info('Success callback sent', { schedulerId, onSuccessUrl: scheduler.onSuccessUrl });
    } catch (cbErr) {
      logger.warn('Success callback failed (non-fatal)', {
        schedulerId,
        onSuccessUrl: scheduler.onSuccessUrl,
        error: cbErr instanceof Error ? cbErr.message : String(cbErr),
      });
    }
  }

  // ─── On-failure callback ──────────────────────────────────────────────────
  if (!success) {
    await fireFailureCallback(scheduler.onFailureUrl, {
      schedulerId,
      schedulerName: scheduler.name,
      runId: historyEntry.id,
      triggeredAt,
      durationMs,
      responseStatus,
      errorMessage: errorMessage ?? `HTTP ${responseStatus} — non-2xx response`,
      triggerSource,
    });
  }

  logger.info('Executor done', { schedulerId, success, durationMs });
};

// ─── Shared failure callback helper ──────────────────────────────────────────

async function fireFailureCallback(
  onFailureUrl: string | undefined,
  payload: {
    schedulerId: string;
    schedulerName: string;
    runId: string;
    triggeredAt: string;
    errorMessage: string;
    durationMs?: number;
    responseStatus?: number;
    triggerSource?: 'scheduled' | 'manual';
  }
): Promise<void> {
  if (!onFailureUrl) return;
  try {
    await axios.post(onFailureUrl, payload, { timeout: 10_000 });
    logger.info('Failure callback sent', { schedulerId: payload.schedulerId, onFailureUrl });
  } catch (cbErr) {
    logger.warn('Failure callback failed (non-fatal)', {
      schedulerId: payload.schedulerId,
      onFailureUrl,
      error: cbErr instanceof Error ? cbErr.message : String(cbErr),
    });
  }
}
