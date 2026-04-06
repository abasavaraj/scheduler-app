/**
 * Seed script: drops + recreates DynamoDB Local tables, then inserts
 * Sweeter Sync–style sample data (Stripe → NetSuite integration jobs).
 * Run: npx ts-node src/local/seed.ts
 */

import {
  DynamoDBClient,
  CreateTableCommand,
  DeleteTableCommand,
  ListTablesCommand,
  type CreateTableCommandInput,
} from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';
import { v4 as uuidv4 } from 'uuid';

const client = new DynamoDBClient({
  endpoint: process.env.DYNAMODB_ENDPOINT ?? 'http://localhost:8000',
  region: 'us-east-1',
  credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
});

const docClient = DynamoDBDocumentClient.from(client);

const SCHEDULERS_TABLE  = process.env.SCHEDULERS_TABLE  ?? 'schedulers';
const HISTORY_TABLE     = process.env.HISTORY_TABLE     ?? 'scheduler_history';
const AUDIT_LOG_TABLE   = process.env.AUDIT_LOG_TABLE   ?? 'scheduler_audit_log';

// ─── Table management ────────────────────────────────────────────────────────

async function dropTable(tableName: string): Promise<void> {
  const existing = await client.send(new ListTablesCommand({}));
  if (!existing.TableNames?.includes(tableName)) return;
  await client.send(new DeleteTableCommand({ TableName: tableName }));
  console.log(`  🗑  Dropped table "${tableName}"`);
  // DynamoDB Local is synchronous, no need to wait
}

async function createTable(definition: CreateTableCommandInput): Promise<void> {
  await client.send(new CreateTableCommand(definition));
  console.log(`  ✓  Created table "${definition.TableName}"`);
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString();
}

function hoursAgo(n: number): string {
  return new Date(Date.now() - n * 60 * 60 * 1000).toISOString();
}

function minutesAgo(n: number): string {
  return new Date(Date.now() - n * 60 * 1000).toISOString();
}

// ─── Seed data ───────────────────────────────────────────────────────────────

const now = new Date().toISOString();

// Fixed IDs so we can reference them in history
const IDS = {
  ssInvoiceSync:       'sch-ss-inv-0001-0000-000000000001',
  ssPaymentSync:       'sch-ss-pay-0001-0000-000000000002',
  ssCreditMemoSync:    'sch-ss-crd-0001-0000-000000000003',
  ssDepositsSync:      'sch-ss-dep-0001-0000-000000000004',
  otpInvoiceSync:      'sch-otp-inv-001-0000-000000000005',
  unsyncedPayments:    'sch-poll-pay-001-0000-000000000006',
  refundProcessing:    'sch-refund-001-0000-000000000007',
  disputeSync:         'sch-dispute-01-0000-000000000008',
  subscriptionSync:    'sch-sub-sync-01-0000-000000000009',
  monthlyRecon:        'sch-monthly-r-01-000-000000000010',
  retryFailedJobs:     'sch-retry-001-0000-000000000011',
};

const schedulers = [
  // ── 1. SS Invoice Sync ───────────────────────────────────────────────────
  {
    id: IDS.ssInvoiceSync,
    name: 'SS Invoice Sync',
    description:
      'Polls Stripe for finalized invoices missing a netsuite_invoice_id, then syncs them to NetSuite via Sweeter Sync API. Runs nightly at 1 AM PST.',
    cronExpression: 'cron(0 9 * * ? *)',   // 9 AM UTC = 1 AM PST
    targetUrl: 'https://httpbin.org/post',
    httpMethod: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Key': 'ss-api-key-local-dev',
    },
    payload: JSON.stringify({
      job: 'invoice_sync',
      source: 'stripe',
      destination: 'netsuite',
      since: '{{WATERMARK}}',
      until: '{{NOW}}',
      filters: { status: 'paid', missing_field: 'netsuite_invoice_id' },
    }, null, 2),
    status: 'active',
    asyncExecution: false,
    onSuccessUrl: 'https://httpbin.org/post',
    onFailureUrl: 'https://httpbin.org/post',
    lastSuccessAt: daysAgo(1),
    eventBridgeRule: `scheduler-${IDS.ssInvoiceSync}`,
    createdAt: daysAgo(30),
    updatedAt: daysAgo(1),
  },

  // ── 2. SS Payment Sync ──────────────────────────────────────────────────
  {
    id: IDS.ssPaymentSync,
    name: 'SS Payment Sync',
    description:
      'Syncs Stripe customer payments (charges) to NetSuite customer payment records. Runs nightly at 11 PM PST.',
    cronExpression: 'cron(30 7 * * ? *)',  // 7:30 AM UTC = 11:30 PM PST prior day
    targetUrl: 'https://httpbin.org/post',
    httpMethod: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Key': 'ss-api-key-local-dev',
    },
    payload: JSON.stringify({
      job: 'payment_sync',
      source: 'stripe',
      destination: 'netsuite',
      since: '{{WATERMARK}}',
      until: '{{NOW}}',
      filters: { object: 'charge', missing_field: 'netsuite_customer_payment_id' },
    }, null, 2),
    status: 'active',
    asyncExecution: false,
    onSuccessUrl: 'https://httpbin.org/post',
    onFailureUrl: 'https://httpbin.org/post',
    lastSuccessAt: daysAgo(1),
    eventBridgeRule: `scheduler-${IDS.ssPaymentSync}`,
    createdAt: daysAgo(30),
    updatedAt: daysAgo(1),
  },

  // ── 3. SS Credit Memo Sync ──────────────────────────────────────────────
  {
    id: IDS.ssCreditMemoSync,
    name: 'SS Credit Memo Sync',
    description:
      'Syncs Stripe credit notes to NetSuite credit memos. Runs nightly at 11 PM PST alongside payment sync.',
    cronExpression: 'cron(0 7 * * ? *)',   // 7 AM UTC = 11 PM PST
    targetUrl: 'https://httpbin.org/post',
    httpMethod: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Key': 'ss-api-key-local-dev',
    },
    payload: JSON.stringify({
      job: 'credit_memo_sync',
      source: 'stripe',
      destination: 'netsuite',
      since: '{{WATERMARK}}',
      until: '{{NOW}}',
      filters: { object: 'credit_note', status: 'issued' },
    }, null, 2),
    status: 'active',
    asyncExecution: false,
    onSuccessUrl: 'https://httpbin.org/post',
    onFailureUrl: 'https://httpbin.org/post',
    lastSuccessAt: daysAgo(1),
    eventBridgeRule: `scheduler-${IDS.ssCreditMemoSync}`,
    createdAt: daysAgo(28),
    updatedAt: daysAgo(1),
  },

  // ── 4. SS Deposits Sync ─────────────────────────────────────────────────
  {
    id: IDS.ssDepositsSync,
    name: 'SS Deposits Sync',
    description:
      'Syncs Stripe payout/deposit transactions to NetSuite bank deposits. Runs nightly at 11:30 PM PST.',
    cronExpression: 'cron(30 7 * * ? *)',
    targetUrl: 'https://httpbin.org/post',
    httpMethod: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Key': 'ss-api-key-local-dev',
    },
    payload: JSON.stringify({
      job: 'deposit_sync',
      source: 'stripe',
      destination: 'netsuite',
      since: '{{WATERMARK}}',
      until: '{{NOW}}',
      filters: { type: 'payout', status: 'paid' },
    }, null, 2),
    status: 'active',
    asyncExecution: false,
    onSuccessUrl: 'https://httpbin.org/post',
    onFailureUrl: 'https://httpbin.org/post',
    lastSuccessAt: daysAgo(1),
    eventBridgeRule: `scheduler-${IDS.ssDepositsSync}`,
    createdAt: daysAgo(25),
    updatedAt: daysAgo(2),
  },

  // ── 5. OTP Invoice Sync ─────────────────────────────────────────────────
  {
    id: IDS.otpInvoiceSync,
    name: 'OTP Invoice Sync',
    description:
      'Picks up Stripe invoices in pending state for more than 24 hours and forces a sync pass to NetSuite. Runs daily at 8 AM PST.',
    cronExpression: 'cron(0 16 * * ? *)',  // 4 PM UTC = 8 AM PST
    targetUrl: 'https://httpbin.org/post',
    httpMethod: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Key': 'ss-api-key-local-dev',
    },
    payload: JSON.stringify({
      job: 'otp_invoice_sync',
      source: 'stripe',
      destination: 'netsuite',
      since: '{{WATERMARK}}',
      until: '{{NOW}}',
      filters: { status: 'open', pending_hours: 24 },
    }, null, 2),
    status: 'active',
    asyncExecution: false,
    onSuccessUrl: 'https://httpbin.org/post',
    onFailureUrl: 'https://httpbin.org/post',
    lastSuccessAt: hoursAgo(8),
    eventBridgeRule: `scheduler-${IDS.otpInvoiceSync}`,
    createdAt: daysAgo(20),
    updatedAt: hoursAgo(8),
  },

  // ── 6. Unsynced Payments Poller ─────────────────────────────────────────
  {
    id: IDS.unsyncedPayments,
    name: 'Unsynced Payments Poller',
    description:
      'Polls every 10 minutes for Stripe charges that are missing a netsuite_customer_payment_id and queues them for sync. Fast catch-up for real-time transactions.',
    cronExpression: 'cron(0/10 * * * ? *)',
    targetUrl: 'https://httpbin.org/post',
    httpMethod: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Key': 'ss-api-key-local-dev',
    },
    payload: JSON.stringify({
      job: 'unsynced_payment_poll',
      source: 'stripe',
      destination: 'netsuite',
      lookback_minutes: 30,
      filters: { missing_field: 'netsuite_customer_payment_id' },
    }, null, 2),
    status: 'active',
    asyncExecution: false,
    onFailureUrl: 'https://httpbin.org/post',
    lastSuccessAt: minutesAgo(10),
    eventBridgeRule: `scheduler-${IDS.unsyncedPayments}`,
    createdAt: daysAgo(15),
    updatedAt: minutesAgo(10),
  },

  // ── 7. Refund Processing ────────────────────────────────────────────────
  {
    id: IDS.refundProcessing,
    name: 'Refund Processing',
    description:
      'Syncs Stripe refunds to NetSuite credit memos and customer refund records. Runs every 4 hours.',
    cronExpression: 'cron(0 0/4 * * ? *)',
    targetUrl: 'https://httpbin.org/post',
    httpMethod: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Key': 'ss-api-key-local-dev',
    },
    payload: JSON.stringify({
      job: 'refund_sync',
      source: 'stripe',
      destination: 'netsuite',
      since: '{{WATERMARK}}',
      until: '{{NOW}}',
      filters: { object: 'refund', status: 'succeeded' },
    }, null, 2),
    status: 'active',
    asyncExecution: false,
    onSuccessUrl: 'https://httpbin.org/post',
    onFailureUrl: 'https://httpbin.org/post',
    lastSuccessAt: hoursAgo(4),
    eventBridgeRule: `scheduler-${IDS.refundProcessing}`,
    createdAt: daysAgo(20),
    updatedAt: hoursAgo(4),
  },

  // ── 8. Dispute Sync ─────────────────────────────────────────────────────
  {
    id: IDS.disputeSync,
    name: 'Dispute Sync',
    description:
      'Syncs Stripe disputes (chargebacks) to NetSuite for tracking and write-off. Runs daily at 6 AM PST.',
    cronExpression: 'cron(0 14 * * ? *)',  // 2 PM UTC = 6 AM PST
    targetUrl: 'https://httpbin.org/post',
    httpMethod: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Key': 'ss-api-key-local-dev',
    },
    payload: JSON.stringify({
      job: 'dispute_sync',
      source: 'stripe',
      destination: 'netsuite',
      since: '{{WATERMARK}}',
      until: '{{NOW}}',
      filters: { object: 'dispute' },
    }, null, 2),
    status: 'active',
    asyncExecution: false,
    onFailureUrl: 'https://httpbin.org/post',
    lastSuccessAt: hoursAgo(22),
    eventBridgeRule: `scheduler-${IDS.disputeSync}`,
    createdAt: daysAgo(18),
    updatedAt: hoursAgo(22),
  },

  // ── 9. Subscription Sync ────────────────────────────────────────────────
  {
    id: IDS.subscriptionSync,
    name: 'Subscription Sync',
    description:
      'Syncs Stripe subscription status changes to NetSuite recurring billing schedule. Currently paused pending NetSuite schema update.',
    cronExpression: 'cron(0 10 * * ? *)',  // 10 AM UTC = 2 AM PST
    targetUrl: 'https://httpbin.org/post',
    httpMethod: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Key': 'ss-api-key-local-dev',
    },
    payload: JSON.stringify({
      job: 'subscription_sync',
      source: 'stripe',
      destination: 'netsuite',
      since: '{{WATERMARK}}',
      until: '{{NOW}}',
      filters: { object: 'subscription', changed_fields: ['status', 'plan_id', 'quantity'] },
    }, null, 2),
    status: 'inactive',
    asyncExecution: false,
    onFailureUrl: 'https://httpbin.org/post',
    lastSuccessAt: daysAgo(7),
    eventBridgeRule: `scheduler-${IDS.subscriptionSync}`,
    createdAt: daysAgo(14),
    updatedAt: daysAgo(7),
  },

  // ── 10. Monthly Revenue Reconciliation ──────────────────────────────────
  {
    id: IDS.monthlyRecon,
    name: 'Monthly Revenue Reconciliation',
    description:
      'Full-month reconciliation between Stripe and NetSuite. Runs on the 1st of each month at 8 AM PST and sends a Slack report on completion.',
    cronExpression: 'cron(0 16 1 * ? *)',  // 4 PM UTC on 1st = 8 AM PST
    targetUrl: 'https://httpbin.org/post',
    httpMethod: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Key': 'ss-api-key-local-dev',
    },
    payload: JSON.stringify({
      job: 'monthly_reconciliation',
      source: 'stripe',
      destination: 'netsuite',
      period_start: '{{START_OF_MONTH}}',
      period_end: '{{END_OF_MONTH}}',
      include: ['invoices', 'payments', 'refunds', 'disputes', 'payouts'],
    }, null, 2),
    status: 'active',
    asyncExecution: true,
    maxAsyncDurationMinutes: 30,
    onSuccessUrl: 'https://httpbin.org/post',
    onFailureUrl: 'https://httpbin.org/post',
    lastSuccessAt: daysAgo(27),
    eventBridgeRule: `scheduler-${IDS.monthlyRecon}`,
    createdAt: daysAgo(60),
    updatedAt: daysAgo(27),
  },

  // ── 11. Retry Failed Jobs ───────────────────────────────────────────────
  {
    id: IDS.retryFailedJobs,
    name: 'Retry Failed Sync Jobs',
    description:
      'Picks up records in "sync_failed" state across all entity types and retries them with exponential back-off. Uses async execution to avoid Lambda timeout on large backlogs.',
    cronExpression: 'cron(0/30 * * * ? *)',  // every 30 minutes
    targetUrl: 'https://httpbin.org/post',
    httpMethod: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Key': 'ss-api-key-local-dev',
    },
    payload: JSON.stringify({
      job: 'retry_failed',
      entity_types: ['invoice', 'payment', 'credit_memo', 'refund', 'dispute'],
      max_attempts: 5,
      batch_size: 50,
    }, null, 2),
    status: 'active',
    asyncExecution: true,
    maxAsyncDurationMinutes: 15,
    onFailureUrl: 'https://httpbin.org/post',
    lastSuccessAt: minutesAgo(30),
    eventBridgeRule: `scheduler-${IDS.retryFailedJobs}`,
    createdAt: daysAgo(10),
    updatedAt: minutesAgo(30),
  },
];

// ─── History entries ──────────────────────────────────────────────────────────

interface HistoryEntry {
  id: string;
  schedulerId: string;
  schedulerName: string;
  triggeredAt: string;
  payload?: string;
  responseStatus?: number;
  responseBody?: string;
  success: boolean;
  durationMs: number;
  errorMessage?: string;
  triggerSource: 'scheduled' | 'manual';
  async?: boolean;
  asyncStatus?: 'pending' | 'completed' | 'failed' | 'timed_out';
  callbackReceivedAt?: string;
  callbackData?: object;
}

function makeHistory(
  schedulerId: string,
  schedulerName: string,
  triggeredAt: string,
  opts: Partial<HistoryEntry> = {}
): HistoryEntry {
  const success = opts.success ?? true;
  return {
    id: uuidv4(),
    schedulerId,
    schedulerName,
    triggeredAt,
    payload: opts.payload,
    responseStatus: success ? 200 : (opts.responseStatus ?? 500),
    responseBody: success
      ? JSON.stringify({ args: {}, data: opts.payload ?? '', origin: '54.160.1.1', url: 'https://httpbin.org/post' })
      : opts.responseBody ?? '{"error":"Internal Server Error"}',
    success,
    durationMs: opts.durationMs ?? (Math.floor(Math.random() * 800) + 120),
    errorMessage: opts.errorMessage,
    triggerSource: opts.triggerSource ?? 'scheduled',
    async: opts.async,
    asyncStatus: opts.asyncStatus,
    callbackReceivedAt: opts.callbackReceivedAt,
    callbackData: opts.callbackData,
  };
}

function buildHistoryFor(id: string, name: string): HistoryEntry[] {
  const entries: HistoryEntry[] = [];

  switch (id) {
    // ── SS Invoice Sync: 7 days of nightly runs, one failure 3 days ago ──
    case IDS.ssInvoiceSync:
      for (let d = 6; d >= 1; d--) {
        entries.push(makeHistory(id, name, daysAgo(d), {
          success: d !== 3,
          responseStatus: d === 3 ? 502 : 200,
          responseBody: d === 3 ? '{"error":"Bad Gateway","upstream":"netsuite"}' : undefined,
          errorMessage: d === 3 ? 'NetSuite API returned 502 Bad Gateway' : undefined,
          durationMs: d === 3 ? 30_210 : Math.floor(Math.random() * 1200) + 300,
        }));
      }
      // Today's run — success
      entries.push(makeHistory(id, name, hoursAgo(2), { success: true, durationMs: 842 }));
      // Manual trigger yesterday afternoon
      entries.push(makeHistory(id, name, hoursAgo(30), {
        success: true,
        durationMs: 620,
        triggerSource: 'manual',
      }));
      break;

    // ── SS Payment Sync: 5 days, all successful ──────────────────────────
    case IDS.ssPaymentSync:
      for (let d = 5; d >= 0; d--) {
        entries.push(makeHistory(id, name, daysAgo(d), {
          success: true,
          durationMs: Math.floor(Math.random() * 900) + 200,
        }));
      }
      break;

    // ── SS Credit Memo Sync: 5 days, network error 2 days ago ────────────
    case IDS.ssCreditMemoSync:
      for (let d = 5; d >= 0; d--) {
        const failed = d === 2;
        entries.push(makeHistory(id, name, daysAgo(d), {
          success: !failed,
          responseStatus: failed ? undefined : 200,
          errorMessage: failed ? 'getaddrinfo ENOTFOUND api.netsuite.com — DNS resolution failed' : undefined,
          durationMs: failed ? 105 : Math.floor(Math.random() * 600) + 180,
        }));
      }
      break;

    // ── SS Deposits Sync: 4 days, all ok ────────────────────────────────
    case IDS.ssDepositsSync:
      for (let d = 4; d >= 0; d--) {
        entries.push(makeHistory(id, name, daysAgo(d), {
          success: true,
          durationMs: Math.floor(Math.random() * 700) + 150,
        }));
      }
      break;

    // ── OTP Invoice Sync: past 5 mornings ────────────────────────────────
    case IDS.otpInvoiceSync:
      for (let d = 5; d >= 0; d--) {
        entries.push(makeHistory(id, name, daysAgo(d), {
          success: true,
          durationMs: Math.floor(Math.random() * 500) + 100,
        }));
      }
      break;

    // ── Unsynced Payments Poller: every 10 min for last 2 hours ─────────
    case IDS.unsyncedPayments:
      for (let m = 120; m >= 0; m -= 10) {
        entries.push(makeHistory(id, name, minutesAgo(m), {
          success: true,
          durationMs: Math.floor(Math.random() * 300) + 60,
        }));
      }
      break;

    // ── Refund Processing: every 4 hrs for 2 days, one 500 ──────────────
    case IDS.refundProcessing:
      for (let h = 48; h >= 0; h -= 4) {
        const failed = h === 20;
        entries.push(makeHistory(id, name, hoursAgo(h), {
          success: !failed,
          responseStatus: failed ? 500 : 200,
          responseBody: failed ? '{"error":"timeout","code":"STRIPE_TIMEOUT"}' : undefined,
          durationMs: failed ? 30_000 : Math.floor(Math.random() * 800) + 200,
        }));
      }
      break;

    // ── Dispute Sync: 5 days, all successful ─────────────────────────────
    case IDS.disputeSync:
      for (let d = 5; d >= 0; d--) {
        entries.push(makeHistory(id, name, daysAgo(d), {
          success: true,
          durationMs: Math.floor(Math.random() * 400) + 80,
        }));
      }
      break;

    // ── Subscription Sync: last 7 runs before it was paused ─────────────
    case IDS.subscriptionSync:
      for (let d = 14; d >= 7; d--) {
        const failed = d === 8;
        entries.push(makeHistory(id, name, daysAgo(d), {
          success: !failed,
          responseStatus: failed ? 422 : 200,
          responseBody: failed
            ? '{"error":"Unprocessable Entity","detail":"netsuite schema mismatch: field recurring_amount not found"}'
            : undefined,
          errorMessage: failed ? 'NetSuite schema mismatch — field recurring_amount not found' : undefined,
          durationMs: failed ? 2_300 : Math.floor(Math.random() * 500) + 100,
        }));
      }
      break;

    // ── Monthly Recon: last 3 months, async ──────────────────────────────
    case IDS.monthlyRecon: {
      // 2 months ago — completed
      const runId2 = uuidv4();
      entries.push({
        id: runId2,
        schedulerId: id,
        schedulerName: name,
        triggeredAt: daysAgo(58),
        payload: schedulers.find(s => s.id === id)?.payload,
        success: true,
        durationMs: 0,
        triggerSource: 'scheduled',
        async: true,
        asyncStatus: 'completed',
        callbackReceivedAt: new Date(Date.now() - 58 * 24 * 60 * 60 * 1000 + 18 * 60 * 1000).toISOString(),
        callbackData: { status: 'completed', records_synced: 4821, duration_seconds: 1089 },
      });
      // Last month — completed
      const runId1 = uuidv4();
      entries.push({
        id: runId1,
        schedulerId: id,
        schedulerName: name,
        triggeredAt: daysAgo(27),
        payload: schedulers.find(s => s.id === id)?.payload,
        success: true,
        durationMs: 0,
        triggerSource: 'scheduled',
        async: true,
        asyncStatus: 'completed',
        callbackReceivedAt: new Date(Date.now() - 27 * 24 * 60 * 60 * 1000 + 22 * 60 * 1000).toISOString(),
        callbackData: { status: 'completed', records_synced: 5103, duration_seconds: 1340 },
      });
      // Manual trigger today — still pending
      entries.push({
        id: uuidv4(),
        schedulerId: id,
        schedulerName: name,
        triggeredAt: minutesAgo(12),
        payload: schedulers.find(s => s.id === id)?.payload,
        success: false,
        durationMs: 0,
        triggerSource: 'manual',
        async: true,
        asyncStatus: 'pending',
      });
      break;
    }

    // ── Retry Failed Jobs: every 30 min for 6 hours ──────────────────────
    case IDS.retryFailedJobs:
      for (let m = 360; m >= 0; m -= 30) {
        const isPending = m === 0;
        entries.push({
          id: uuidv4(),
          schedulerId: id,
          schedulerName: name,
          triggeredAt: minutesAgo(m),
          payload: schedulers.find(s => s.id === id)?.payload,
          success: isPending ? false : true,
          durationMs: 0,
          triggerSource: 'scheduled',
          async: true,
          asyncStatus: isPending ? 'pending' : 'completed',
          callbackReceivedAt: isPending
            ? undefined
            : new Date(Date.now() - m * 60 * 1000 + 7 * 60 * 1000).toISOString(),
          callbackData: isPending
            ? undefined
            : { status: 'completed', retried: Math.floor(Math.random() * 30), duration_seconds: 420 },
        } as HistoryEntry);
      }
      break;
  }

  return entries;
}

// ─── Audit log entries ───────────────────────────────────────────────────────

interface AuditEntry {
  id: string;
  schedulerId: string;
  timestamp: string;
  action: string;
  user: string;
  changes?: object;
}

function buildAuditFor(scheduler: typeof schedulers[0]): AuditEntry[] {
  const entries: AuditEntry[] = [];
  // Created
  entries.push({
    id: uuidv4(),
    schedulerId: scheduler.id,
    timestamp: scheduler.createdAt,
    action: 'created',
    user: 'admin@bizsys.com',
    changes: {
      name: scheduler.name,
      cronExpression: scheduler.cronExpression,
      targetUrl: scheduler.targetUrl,
      status: scheduler.status,
    },
  });
  // A few updates
  if (scheduler.updatedAt !== scheduler.createdAt) {
    entries.push({
      id: uuidv4(),
      schedulerId: scheduler.id,
      timestamp: scheduler.updatedAt,
      action: 'updated',
      user: 'dev@bizsys.com',
      changes: { updatedAt: scheduler.updatedAt },
    });
  }
  // Paused event for subscription sync
  if (scheduler.id === IDS.subscriptionSync) {
    entries.push({
      id: uuidv4(),
      schedulerId: scheduler.id,
      timestamp: daysAgo(7),
      action: 'toggled',
      user: 'admin@bizsys.com',
      changes: { status: { from: 'active', to: 'inactive' }, reason: 'Paused pending NetSuite schema update' },
    });
  }
  return entries;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log('⏳  Dropping existing tables...');
  await dropTable(HISTORY_TABLE);
  await dropTable(AUDIT_LOG_TABLE);
  await dropTable(SCHEDULERS_TABLE);

  console.log('\n📦  Creating tables...');

  await createTable({
    TableName: SCHEDULERS_TABLE,
    KeySchema: [{ AttributeName: 'id', KeyType: 'HASH' }],
    AttributeDefinitions: [{ AttributeName: 'id', AttributeType: 'S' }],
    BillingMode: 'PAY_PER_REQUEST',
  });

  await createTable({
    TableName: HISTORY_TABLE,
    KeySchema: [{ AttributeName: 'id', KeyType: 'HASH' }],
    AttributeDefinitions: [
      { AttributeName: 'id', AttributeType: 'S' },
      { AttributeName: 'schedulerId', AttributeType: 'S' },
      { AttributeName: 'triggeredAt', AttributeType: 'S' },
    ],
    GlobalSecondaryIndexes: [
      {
        IndexName: 'schedulerId-triggeredAt-index',
        KeySchema: [
          { AttributeName: 'schedulerId', KeyType: 'HASH' },
          { AttributeName: 'triggeredAt', KeyType: 'RANGE' },
        ],
        Projection: { ProjectionType: 'ALL' },
      },
    ],
    BillingMode: 'PAY_PER_REQUEST',
  });

  await createTable({
    TableName: AUDIT_LOG_TABLE,
    KeySchema: [{ AttributeName: 'id', KeyType: 'HASH' }],
    AttributeDefinitions: [
      { AttributeName: 'id', AttributeType: 'S' },
      { AttributeName: 'schedulerId', AttributeType: 'S' },
      { AttributeName: 'timestamp', AttributeType: 'S' },
    ],
    GlobalSecondaryIndexes: [
      {
        IndexName: 'schedulerId-timestamp-index',
        KeySchema: [
          { AttributeName: 'schedulerId', KeyType: 'HASH' },
          { AttributeName: 'timestamp', KeyType: 'RANGE' },
        ],
        Projection: { ProjectionType: 'ALL' },
      },
    ],
    BillingMode: 'PAY_PER_REQUEST',
  });

  console.log('\n🌱  Seeding schedulers...');

  for (const scheduler of schedulers) {
    await docClient.send(new PutCommand({ TableName: SCHEDULERS_TABLE, Item: scheduler }));

    const history = buildHistoryFor(scheduler.id, scheduler.name);
    for (const entry of history) {
      // Strip undefined values — DynamoDB rejects them
      const clean = Object.fromEntries(
        Object.entries(entry).filter(([, v]) => v !== undefined)
      );
      await docClient.send(new PutCommand({ TableName: HISTORY_TABLE, Item: clean }));
    }

    const audit = buildAuditFor(scheduler);
    for (const entry of audit) {
      await docClient.send(new PutCommand({ TableName: AUDIT_LOG_TABLE, Item: entry }));
    }

    const statusIcon = scheduler.status === 'active' ? '🟢' : '⚪️';
    console.log(
      `  ${statusIcon} ${scheduler.name.padEnd(32)} ${history.length} runs  ${audit.length} audit entries`
    );
  }

  console.log('\n✅  Seed complete!\n');
  console.log('Schedulers seeded:');
  schedulers.forEach(s => console.log(`  • ${s.name} [${s.status}]`));
  console.log(`\nStart the backend: npm run dev`);
  console.log(`Then open: http://localhost:5173\n`);
}

main().catch(console.error);
