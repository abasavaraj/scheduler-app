import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  DeleteCommand,
  ScanCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { v4 as uuidv4 } from 'uuid';

const isLocal = process.env.IS_LOCAL === 'true';

const client = new DynamoDBClient(
  isLocal
    ? {
        endpoint: process.env.DYNAMODB_ENDPOINT ?? 'http://localhost:8000',
        region: 'us-east-1',
        credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
      }
    : {}
);

const docClient = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
});

const SCHEDULERS_TABLE = process.env.SCHEDULERS_TABLE ?? 'schedulers';
const HISTORY_TABLE = process.env.HISTORY_TABLE ?? 'scheduler_history';
const AUDIT_LOG_TABLE = process.env.AUDIT_LOG_TABLE ?? 'scheduler_audit_log';

// ─── Scheduler Types ────────────────────────────────────────────────────────

export type AuthType =
  | 'none'
  | 'api_key'
  | 'bearer_token'
  | 'basic_auth'
  | 'oauth2_client_credentials';

export interface SchedulerAuth {
  type: AuthType;
  /** Secrets Manager ARN — populated after saveAuthSecret(); NEVER return to frontend */
  secretArn?: string;
  /** api_key: which header to inject the key into (default "X-API-Key") */
  headerName?: string;
  /** oauth2: token endpoint URL */
  tokenUrl?: string;
  /** oauth2: space-separated scopes */
  scope?: string;
  /** oauth2: client ID; basic_auth: treated as username */
  clientId?: string;
  /** basic_auth: username */
  username?: string;
}

export interface Scheduler {
  id: string;
  name: string;
  description?: string;
  cronExpression: string;
  targetUrl: string;
  httpMethod: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  payload?: string;
  /** Fire the HTTP call without awaiting the response */
  asyncExecution?: boolean;
  /** How long (minutes) to wait for an async callback before timing out the job.
   *  Falls back to MAX_ASYNC_DURATION_MS env var when not set. */
  maxAsyncDurationMinutes?: number;
  /** POST execution result here after a successful run */
  onSuccessUrl?: string;
  /** POST failure details here after any failed run */
  onFailureUrl?: string;
  /** Authentication credentials configuration for the target API */
  auth?: SchedulerAuth;
  status: 'active' | 'inactive';
  eventBridgeRule?: string;
  lastSuccessAt?: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;  // email of user who created
  updatedBy?: string;  // email of user who last modified
}

export interface HistoryEntry {
  id: string;
  schedulerId: string;
  triggeredAt: string;
  payload?: string;
  responseStatus?: number;
  responseBody?: string;
  success: boolean;
  durationMs?: number;
  errorMessage?: string;
  /** true when asyncExecution mode was used */
  async?: boolean;
  /** lifecycle status for async jobs that use the callback pattern */
  asyncStatus?: 'pending' | 'completed' | 'failed' | 'timed_out';
  /** ISO timestamp when the callback was received */
  callbackReceivedAt?: string;
  /** arbitrary data sent by the process in the callback body */
  callbackData?: Record<string, unknown>;
  /** 'scheduled' = EventBridge cron; 'manual' = admin-triggered ad-hoc run */
  triggerSource?: 'scheduled' | 'manual';
}

// ─── Audit Log Types ─────────────────────────────────────────────────────────

export type AuditAction = 'create' | 'update' | 'delete' | 'toggle';

export interface AuditChange {
  field: string;
  oldValue: unknown;
  newValue: unknown;
}

export interface AuditLogEntry {
  id: string;               // PK (UUID)
  schedulerId: string;      // GSI PK
  timestamp: string;        // GSI SK (ISO)
  action: AuditAction;
  user: string;             // email or 'system'
  schedulerName: string;    // snapshot of name at time of action
  changes?: AuditChange[];  // diff for update/toggle; all fields for create; snapshot for delete
}

// ─── Scheduler Operations ───────────────────────────────────────────────────

export async function createScheduler(
  data: Omit<Scheduler, 'id' | 'createdAt' | 'updatedAt'>
): Promise<Scheduler> {
  const now = new Date().toISOString();
  const scheduler: Scheduler = { ...data, id: uuidv4(), createdAt: now, updatedAt: now };
  await docClient.send(new PutCommand({ TableName: SCHEDULERS_TABLE, Item: scheduler }));
  return scheduler;
}

export async function getScheduler(id: string): Promise<Scheduler | null> {
  const result = await docClient.send(
    new GetCommand({ TableName: SCHEDULERS_TABLE, Key: { id } })
  );
  return (result.Item as Scheduler) ?? null;
}

export async function listSchedulers(): Promise<Scheduler[]> {
  const result = await docClient.send(new ScanCommand({ TableName: SCHEDULERS_TABLE }));
  return (result.Items ?? []) as Scheduler[];
}

export async function updateScheduler(
  id: string,
  updates: Partial<Omit<Scheduler, 'id' | 'createdAt'>>
): Promise<Scheduler | null> {
  const existing = await getScheduler(id);
  if (!existing) return null;
  const now = new Date().toISOString();
  const updated: Scheduler = { ...existing, ...updates, updatedAt: now };
  await docClient.send(new PutCommand({ TableName: SCHEDULERS_TABLE, Item: updated }));
  return updated;
}

export async function deleteScheduler(id: string): Promise<void> {
  await docClient.send(new DeleteCommand({ TableName: SCHEDULERS_TABLE, Key: { id } }));
}

export async function toggleSchedulerStatus(
  id: string,
  user: string
): Promise<Scheduler | null> {
  const scheduler = await getScheduler(id);
  if (!scheduler) return null;
  return updateScheduler(id, {
    status: scheduler.status === 'active' ? 'inactive' : 'active',
    updatedBy: user,
  });
}

// ─── History Operations ─────────────────────────────────────────────────────

export async function writeHistory(
  entry: Omit<HistoryEntry, 'id'> & { id?: string }
): Promise<HistoryEntry> {
  const record: HistoryEntry = { ...entry, id: entry.id ?? uuidv4() };
  await docClient.send(new PutCommand({ TableName: HISTORY_TABLE, Item: record }));
  return record;
}

export async function getHistoryEntry(id: string): Promise<HistoryEntry | null> {
  const result = await docClient.send(
    new GetCommand({ TableName: HISTORY_TABLE, Key: { id } })
  );
  return (result.Item as HistoryEntry) ?? null;
}

export async function updateHistoryEntry(
  id: string,
  updates: Partial<Omit<HistoryEntry, 'id' | 'schedulerId' | 'triggeredAt'>>
): Promise<HistoryEntry | null> {
  const fields = Object.entries(updates).filter(([, v]) => v !== undefined);
  if (!fields.length) return getHistoryEntry(id);

  const ExpressionAttributeNames: Record<string, string> = {};
  const ExpressionAttributeValues: Record<string, unknown> = {};
  const setParts: string[] = [];

  fields.forEach(([key, value]) => {
    const nameKey = `#${key}`;
    const valKey = `:${key}`;
    ExpressionAttributeNames[nameKey] = key;
    ExpressionAttributeValues[valKey] = value;
    setParts.push(`${nameKey} = ${valKey}`);
  });

  const result = await docClient.send(
    new UpdateCommand({
      TableName: HISTORY_TABLE,
      Key: { id },
      UpdateExpression: `SET ${setParts.join(', ')}`,
      ExpressionAttributeNames,
      ExpressionAttributeValues,
      ReturnValues: 'ALL_NEW',
    })
  );
  return (result.Attributes as HistoryEntry) ?? null;
}

export async function getSchedulerHistory(
  schedulerId: string,
  limit = 50
): Promise<HistoryEntry[]> {
  const result = await docClient.send(
    new QueryCommand({
      TableName: HISTORY_TABLE,
      IndexName: 'schedulerId-triggeredAt-index',
      KeyConditionExpression: 'schedulerId = :sid',
      ExpressionAttributeValues: { ':sid': schedulerId },
      ScanIndexForward: false,
      Limit: limit,
    })
  );
  return (result.Items ?? []) as HistoryEntry[];
}

/**
 * Returns the most recent history entry with asyncStatus === 'pending' for
 * a given scheduler, or null if none exists.
 * Used by the executor to detect overlapping / stuck async runs.
 */
export async function getLatestPendingHistoryEntry(
  schedulerId: string
): Promise<HistoryEntry | null> {
  // Fetch the most recent entries and find the first still-pending one
  const entries = await getSchedulerHistory(schedulerId, 10);
  return entries.find((e) => e.asyncStatus === 'pending') ?? null;
}

export async function getGlobalHistory(
  limit = 100,
  schedulerId?: string
): Promise<HistoryEntry[]> {
  // When a schedulerId filter is provided, use the GSI for an efficient targeted query
  if (schedulerId) {
    const result = await docClient.send(
      new QueryCommand({
        TableName: HISTORY_TABLE,
        IndexName: 'schedulerId-triggeredAt-index',
        KeyConditionExpression: 'schedulerId = :sid',
        ExpressionAttributeValues: { ':sid': schedulerId },
        ScanIndexForward: false,
        Limit: limit,
      })
    );
    return (result.Items ?? []) as HistoryEntry[];
  }

  // Full global scan — sorted in application code (no global sort key on history table)
  const result = await docClient.send(
    new ScanCommand({ TableName: HISTORY_TABLE, Limit: limit * 3 })
  );
  const items = (result.Items ?? []) as HistoryEntry[];
  return items
    .sort(
      (a, b) =>
        new Date(b.triggeredAt).getTime() - new Date(a.triggeredAt).getTime()
    )
    .slice(0, limit);
}

// ─── Audit Log Operations ────────────────────────────────────────────────────

const TTL_30_DAYS_SECONDS = 30 * 24 * 60 * 60;

export async function writeAuditLog(
  entry: Omit<AuditLogEntry, 'id' | 'timestamp'>
): Promise<AuditLogEntry> {
  const record: AuditLogEntry = {
    ...entry,
    id: uuidv4(),
    timestamp: new Date().toISOString(),
  };
  const ttl = Math.floor(Date.now() / 1000) + TTL_30_DAYS_SECONDS;
  await docClient.send(new PutCommand({ TableName: AUDIT_LOG_TABLE, Item: { ...record, ttl } }));
  return record;
}

export async function getSchedulerAuditLog(
  schedulerId: string,
  limit = 100
): Promise<AuditLogEntry[]> {
  const result = await docClient.send(
    new QueryCommand({
      TableName: AUDIT_LOG_TABLE,
      IndexName: 'schedulerId-timestamp-index',
      KeyConditionExpression: 'schedulerId = :sid',
      ExpressionAttributeValues: { ':sid': schedulerId },
      ScanIndexForward: false,
      Limit: limit,
    })
  );
  return (result.Items ?? []) as AuditLogEntry[];
}

// ─── Audit Helpers ───────────────────────────────────────────────────────────

/** Fields to exclude from diff (internal, not user-meaningful) */
const SKIP_DIFF_FIELDS = new Set(['updatedAt', 'createdAt', 'updatedBy', 'createdBy', 'eventBridgeRule', 'id']);

/**
 * Returns an array of field changes between two scheduler snapshots.
 * Only includes fields the user intentionally changed.
 */
export function computeSchedulerDiff(
  before: Scheduler,
  after: Scheduler
): AuditChange[] {
  const allKeys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changes: AuditChange[] = [];
  for (const key of allKeys) {
    if (SKIP_DIFF_FIELDS.has(key)) continue;
    const oldVal = (before as unknown as Record<string, unknown>)[key];
    const newVal = (after as unknown as Record<string, unknown>)[key];
    // Compare by JSON serialisation to handle objects/arrays
    if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
      changes.push({ field: key, oldValue: oldVal, newValue: newVal });
    }
  }
  return changes;
}
