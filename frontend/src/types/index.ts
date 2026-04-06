export type AuthType =
  | 'none'
  | 'api_key'
  | 'bearer_token'
  | 'basic_auth'
  | 'oauth2_client_credentials';

/** Auth config returned by the API — secretArn is stripped, replaced with hasCredentials */
export interface SchedulerAuthResponse {
  type: AuthType;
  hasCredentials: boolean;
  headerName?: string;
  tokenUrl?: string;
  scope?: string;
  clientId?: string;
  username?: string;
}

/** Form state for the auth section */
export interface AuthFormData {
  type: AuthType;
  headerName: string;
  tokenUrl: string;
  scope: string;
  clientId: string;
  username: string;
  /** api_key value or bearer token */
  value: string;
  /** basic_auth password */
  password: string;
  /** oauth2 client secret */
  clientSecret: string;
  /** true when user clicked "Replace credentials" — unlocks the sensitive input fields */
  replaceCredentials: boolean;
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
  status: 'active' | 'inactive';
  /** Fire the HTTP call without awaiting the response */
  asyncExecution?: boolean;
  /** Max minutes to wait for async callback before auto-timing-out the job */
  maxAsyncDurationMinutes?: number;
  /** Optional URL to POST execution result to on success */
  onSuccessUrl?: string;
  /** Optional URL to POST failure details to on any failed run */
  onFailureUrl?: string;
  /** Authentication configuration for the target API */
  auth?: SchedulerAuthResponse;
  eventBridgeRule?: string;
  createdAt: string;
  updatedAt: string;
  lastSuccessAt?: string;
  createdBy?: string;
  updatedBy?: string;
}

export interface HistoryEntry {
  id: string;
  /** Short human-readable run ID (first 8 chars of UUID) */
  runId?: string;
  schedulerId: string;
  schedulerName?: string; // joined client-side for global history
  triggeredAt: string;
  payload?: string;
  responseStatus?: number;
  responseBody?: string;
  success: boolean;
  durationMs?: number;
  errorMessage?: string;
  /** true when asyncExecution was enabled */
  async?: boolean;
  /** lifecycle status for async jobs using the callback pattern */
  asyncStatus?: 'pending' | 'completed' | 'failed' | 'timed_out';
  /** ISO timestamp when the callback was received from the process */
  callbackReceivedAt?: string;
  /** arbitrary data sent by the process in the callback body */
  callbackData?: Record<string, unknown>;
  /** 'scheduled' = EventBridge cron trigger; 'manual' = admin ad-hoc run */
  triggerSource?: 'scheduled' | 'manual';
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type UserRole = 'admin' | 'developer' | 'viewer';

export interface AppUser {
  id: string;
  email: string;
  role: UserRole | 'no-role';
  status: 'active' | 'pending' | 'disabled';
  createdAt: string;
}

export type AuditAction = 'create' | 'update' | 'delete' | 'toggle';

export interface AuditChange {
  field: string;
  oldValue: unknown;
  newValue: unknown;
}

export interface AuditLogEntry {
  id: string;
  schedulerId: string;
  timestamp: string;
  action: AuditAction;
  user: string;
  schedulerName: string;
  changes?: AuditChange[];
}

export interface SchedulerFormData {
  name: string;
  description: string;
  cronExpression: string;
  targetUrl: string;
  httpMethod: HttpMethod;
  headers: { key: string; value: string }[];
  payload: string;
  status: 'active' | 'inactive';
  asyncExecution: boolean;
  /** Max minutes to wait for callback — empty string means use server default */
  maxAsyncDurationMinutes: string;
  onSuccessUrl: string;
  onFailureUrl: string;
  /** Optional initial watermark date (YYYY-MM-DD). Sent as lastSuccessAt on create/update. */
  initialWatermark: string;
  auth: AuthFormData;
}
