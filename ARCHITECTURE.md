# Scheduler Management App — Architecture & AWS Data Storage

## Overview

The Scheduler Management App is a full-stack internal tool for creating, managing, and monitoring HTTP API schedulers. Each scheduler fires an HTTP endpoint on a cron schedule with a configurable JSON payload that supports dynamic date variables. All execution history, audit events, and configuration are persisted in AWS.

---

## Architecture Diagram

```
  Browser (Admin / Developer / Viewer)
      │
      │  HTTPS
      ▼
  ┌──────────────────────┐
  │   Amazon CloudFront  │  CDN — caches and delivers the React UI globally
  │   (distribution)     │  Redirects HTTP → HTTPS
  └──────────┬───────────┘
             │  Origin request (S3)
             ▼
  ┌──────────────────────┐
  │   Amazon S3 Bucket   │  Stores compiled React/Vite static assets (HTML, JS, CSS)
  │   (private, OAC)     │  Not publicly accessible — only CloudFront can read it
  └──────────────────────┘

  Browser → API calls
      │
      │  HTTPS + Cognito JWT (Bearer token)
      ▼
  ┌──────────────────────┐
  │   Amazon Cognito     │  Authenticates users, issues JWTs, enforces group membership
  │   User Pool          │  Groups: admin | developer | viewer
  └──────────────────────┘
      │  JWT validated by
      ▼
  ┌──────────────────────┐
  │  Amazon API Gateway  │  REST API — routes all /schedulers/* requests
  │  (REST, Cognito auth)│  One exception: /async-callback/{runId} has no auth (token-based)
  └──────────┬───────────┘
             │  Invokes
             ▼
  ┌──────────────────────────────────────────────────────────────────┐
  │           Lambda: scheduler-api  (Node.js 20, 256MB, 30s)        │
  │                                                                  │
  │  CRUD  ──────────────────────────────────►  DynamoDB             │
  │  Toggle / Watermark / Manual Trigger                schedulers   │
  │  History / Audit queries            scheduler-history            │
  │                                   scheduler-audit-log            │
  │                                                                  │
  │  Create / Update / Delete rule  ──────────►  Amazon EventBridge  │
  └──────────────────────────────────────────────────────────────────┘

  Amazon EventBridge (cron rule fires)
      │
      │  Invokes on schedule
      ▼
  ┌──────────────────────────────────────────────────────────────────┐
  │         Lambda: scheduler-executor  (Node.js 20, 256MB, 30s)     │
  │                                                                  │
  │  1. Read scheduler config  ──────────────►  DynamoDB (schedulers)│
  │  2. Resolve {{WATERMARK}} / {{NOW}} / date vars in payload        │
  │  3. HTTP call to targetUrl  ─────────────►  External API         │
  │  4. Write execution result  ─────────────►  DynamoDB (history)   │
  │  5. Advance watermark (lastSuccessAt)  ──►  DynamoDB (schedulers)│
  │  6. Fire onSuccessUrl / onFailureUrl  ───►  External webhook      │
  └──────────────────────────────────────────────────────────────────┘

  External process (async jobs only)
      │
      │  POST /async-callback/{runId}?token=<HMAC>
      ▼
  Lambda: scheduler-api  →  updates history entry in DynamoDB
                         →  advances watermark on success
                         →  fires onFailureUrl if status=failed
```

---

## AWS Services Used

| Service | Resource Name (per stage) | Purpose |
|---------|--------------------------|---------|
| **Cognito** | `scheduler-user-pool-{stage}` | User authentication, group-based RBAC |
| **API Gateway** | `scheduler-api-{stage}` | REST API, Cognito JWT authorizer |
| **Lambda** | `scheduler-api-{stage}` | CRUD handler, 13 routes |
| **Lambda** | `scheduler-executor-{stage}` | Cron execution engine |
| **DynamoDB** | `schedulers-{stage}` | Scheduler configuration storage |
| **DynamoDB** | `scheduler-history-{stage}` | Execution history log |
| **DynamoDB** | `scheduler-audit-log-{stage}` | User action audit trail |
| **EventBridge** | `scheduler-{uuid}` (one per scheduler) | Cron rules that invoke the executor |
| **S3** | `scheduler-frontend-{stage}-{accountId}` | React app static assets |
| **CloudFront** | Auto-generated distribution | HTTPS CDN for the frontend |
| **CloudWatch Logs** | `/aws/lambda/scheduler-api-{stage}` | API Lambda logs (30-day retention) |
| **CloudWatch Logs** | `/aws/lambda/scheduler-executor-{stage}` | Executor Lambda logs (30-day retention) |
| **SSM Parameter Store** | `/scheduler/{stage}/callback-secret` | HMAC secret for async callback tokens |

All resources are deployed per-stage (`dev`, `staging`, `prod`) as a single CloudFormation stack named `scheduler-app-{stage}`.

---

## Data Storage in AWS — DynamoDB Tables

### Table 1: `schedulers-{stage}`

**Purpose**: Stores all scheduler configurations. One item per scheduler.

**Key**: `id` (UUID, partition key only — no sort key)

**Billing**: On-demand (PAY_PER_REQUEST) — no provisioned capacity needed

| Attribute | Type | Description |
|-----------|------|-------------|
| `id` | String (PK) | UUID — primary key |
| `name` | String | Display name (max 200 chars) |
| `description` | String | Optional description (max 500 chars) |
| `cronExpression` | String | AWS EventBridge cron format, e.g. `cron(0 9 * * ? *)` |
| `targetUrl` | String | HTTP endpoint the scheduler calls |
| `httpMethod` | String | `GET \| POST \| PUT \| PATCH \| DELETE` |
| `headers` | Map | Optional custom HTTP headers (key-value pairs) |
| `payload` | String | JSON template string (up to 10,000 chars). May contain `{{WATERMARK}}`, `{{NOW}}`, etc. |
| `status` | String | `active \| inactive` |
| `asyncExecution` | Boolean | If true, the HTTP call is fire-and-forget; lifecycle tracked via callback |
| `maxAsyncDurationMinutes` | Number | Per-scheduler async timeout (minutes). Falls back to `MAX_ASYNC_DURATION_MS` env var |
| `onSuccessUrl` | String | URL to POST run result to after each successful execution |
| `onFailureUrl` | String | URL to POST error details to after any failed run (HTTP error, timeout, network failure) |
| `lastSuccessAt` | String | ISO timestamp of the last successful run — used as `{{WATERMARK}}` in the next run |
| `eventBridgeRule` | String | Name of the associated EventBridge rule (e.g. `scheduler-abc123`) |
| `createdAt` | String | ISO timestamp of creation |
| `updatedAt` | String | ISO timestamp of last modification |
| `createdBy` | String | Email of the user who created the scheduler |
| `updatedBy` | String | Email of the user who last modified the scheduler |

**No TTL** — scheduler records are kept indefinitely until explicitly deleted.

---

### Table 2: `scheduler-history-{stage}`

**Purpose**: Immutable log of every execution. One item per run.

**Key**: `id` (UUID, partition key only)

**GSI**: `schedulerId-index`
  - Partition key: `schedulerId`
  - Sort key: `triggeredAt`
  - Projection: ALL
  - Used for: "show me the last 50 runs for scheduler X" queries

**Billing**: On-demand (PAY_PER_REQUEST)

| Attribute | Type | Description |
|-----------|------|-------------|
| `id` | String (PK) | UUID — the Run ID (shown as 8-char uppercase hex in the UI) |
| `schedulerId` | String (GSI PK) | Foreign key to `schedulers` table |
| `triggeredAt` | String (GSI SK) | ISO timestamp when the run was fired |
| `payload` | String | The actual resolved JSON sent to the target (after date variable substitution) |
| `responseStatus` | Number | HTTP status code from the target (sync runs only) |
| `responseBody` | String | Response body, truncated to 2,000 characters |
| `success` | Boolean | `true` if the HTTP response was 2xx |
| `durationMs` | Number | Total wall-clock time for the HTTP call in milliseconds |
| `errorMessage` | String | Error details if the run failed (network error, timeout, non-2xx) |
| `async` | Boolean | `true` if the run used async (fire-and-forget) execution mode |
| `asyncStatus` | String | `pending \| completed \| failed \| timed_out` — lifecycle status for async runs |
| `callbackReceivedAt` | String | ISO timestamp when the async callback was received from the external process |
| `callbackData` | Map | Arbitrary data the external process sent in its callback body |
| `triggerSource` | String | `scheduled` (EventBridge cron) or `manual` (admin ad-hoc trigger) |

**No TTL** — history is kept indefinitely. Consider adding a TTL policy in the future if storage becomes a concern.

---

### Table 3: `scheduler-audit-log-{stage}`

**Purpose**: Immutable audit trail of all user actions (who changed what and when).

**Key**: `id` (UUID, partition key only)

**GSI**: `schedulerId-index`
  - Partition key: `schedulerId`
  - Sort key: `timestamp`
  - Projection: ALL
  - Used for: "show me all changes made to scheduler X"

**Billing**: On-demand (PAY_PER_REQUEST)

**TTL**: Items are automatically deleted by DynamoDB 30 days after creation (the `ttl` attribute stores a Unix epoch expiry). No cost for TTL deletions.

| Attribute | Type | Description |
|-----------|------|-------------|
| `id` | String (PK) | UUID |
| `schedulerId` | String (GSI PK) | Scheduler this event relates to |
| `timestamp` | String (GSI SK) | ISO timestamp of the action |
| `action` | String | `create \| update \| delete \| toggle` |
| `user` | String | Email of the user who performed the action |
| `schedulerName` | String | Snapshot of the scheduler name at the time of the action |
| `changes` | List | Array of `{ field, oldValue, newValue }` objects — field-level diff |
| `ttl` | Number | Unix epoch timestamp (30 days from creation) — DynamoDB auto-deletes after this |

---

## Authentication & Authorization

### Cognito User Pool

Users authenticate via **Amazon Cognito** using email + password (SRP protocol). After login, Cognito issues a JWT that the React app attaches to every API call as `Authorization: Bearer <token>`. API Gateway validates the JWT before passing the request to Lambda.

### Role-Based Access Control

Users are assigned to one of three Cognito groups:

| Role | Create | Edit | Toggle | Delete | Manual Trigger | View History | View Audit |
|------|--------|------|--------|--------|----------------|--------------|------------|
| `admin` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `developer` | ✅ | ✅ | ✅ | ❌ | ❌ | ✅ | ✅ |
| `viewer` | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ |

The `cognito:groups` claim in the JWT is read by the Lambda handler on every request. No role = viewer-level access.

### Async Callback Authentication

The `/async-callback/{runId}` endpoint does **not** use Cognito. Instead it uses an HMAC-SHA256 token:
- Token is generated at trigger time: `HMAC-SHA256(secret, runId).slice(0, 32)`
- Secret is stored in **SSM Parameter Store** at `/scheduler/{stage}/callback-secret`
- Token is passed as `?token=<value>` in the callback URL
- Lambda verifies using constant-time comparison to prevent timing attacks

---

## Execution Engine

### Synchronous Execution (default)

```
EventBridge rule fires
    ↓
executor Lambda invoked
    ↓
Read scheduler from DynamoDB
    ↓
Resolve date variables in payload
    ↓
HTTP call to targetUrl (30s timeout)
    ↓
Write history entry to DynamoDB
    ↓
If success:
  - Update lastSuccessAt on scheduler (advances watermark)
  - POST to onSuccessUrl (if configured)
If failure:
  - POST to onFailureUrl (if configured)
```

### Asynchronous Execution (`asyncExecution: true`)

```
EventBridge rule fires
    ↓
executor Lambda invoked
    ↓
Concurrency guard: check for pending runs
  - If pending run exists AND within maxAsyncDurationMinutes → skip (return)
  - If pending run exists AND past timeout → mark timed_out, fire onFailureUrl
    ↓
Generate runId (UUID)
Build callback URL: {CALLBACK_BASE_URL}/async-callback/{runId}?token={HMAC}
    ↓
Fire HTTP call (no await) with X-Scheduler-Callback header
Write history entry as asyncStatus=pending
    ↓
Lambda exits immediately

[Later — external process calls back]
    ↓
POST /async-callback/{runId}?token=...
    { "status": "completed" | "failed", "details": {...} }
    ↓
Lambda verifies HMAC token
Updates history entry: asyncStatus=completed|failed, callbackData
If completed: advance lastSuccessAt watermark
If failed: fire onFailureUrl
```

---

## Dynamic Date Variables

Payload templates support token substitution at execution time. Tokens are resolved by the executor Lambda immediately before the HTTP call.

| Token | Resolves to | Example |
|-------|-------------|---------|
| `{{WATERMARK}}` | ISO datetime of the last successful run. Defaults to yesterday midnight UTC on first run. | `2026-02-27T14:30:00.000Z` |
| `{{WATERMARK_DATE}}` | Date-only version of watermark (UTC) | `2026-02-27` |
| `{{NOW}}` | ISO datetime of the current trigger | `2026-02-28T09:00:00.123Z` |
| `{{TODAY}}` | Current date | `2026-02-28` |
| `{{YESTERDAY}}` | Yesterday's date | `2026-02-27` |
| `{{START_OF_MONTH}}` | First day of current month | `2026-02-01` |
| `{{END_OF_MONTH}}` | Last day of current month | `2026-02-28` |
| `{{START_OF_WEEK}}` | Monday of current week | `2026-02-23` |
| `{{END_OF_WEEK}}` | Sunday of current week | `2026-03-01` |

**Gap-free incremental processing pattern:**
```json
{
  "since": "{{WATERMARK}}",
  "until": "{{NOW}}"
}
```
After each successful run, `lastSuccessAt` is set to `triggeredAt`. So the next run's `{{WATERMARK}}` equals the previous run's `{{NOW}}` — creating a perfectly contiguous, zero-gap, zero-overlap processing window.

---

## API Routes

All routes (except `/async-callback`) require a valid Cognito JWT.

| Method | Path | Auth required | Description |
|--------|------|---------------|-------------|
| GET | `/schedulers` | viewer+ | List all schedulers |
| POST | `/schedulers` | developer+ | Create scheduler + EventBridge rule |
| GET | `/schedulers/{id}` | viewer+ | Get single scheduler |
| PUT | `/schedulers/{id}` | developer+ | Update scheduler |
| DELETE | `/schedulers/{id}` | admin | Delete scheduler + EventBridge rule |
| POST | `/schedulers/{id}/toggle` | developer+ | Enable / disable |
| POST | `/schedulers/{id}/trigger` | admin | Manual ad-hoc execution (bypasses inactive check) |
| POST | `/schedulers/{id}/watermark` | developer+ | Override the watermark timestamp |
| GET | `/schedulers/{id}/history` | viewer+ | Execution history for one scheduler |
| GET | `/schedulers/{id}/audit` | viewer+ | Audit log for one scheduler |
| GET | `/history` | viewer+ | Global execution history (all schedulers) |
| GET | `/users` | admin | List users from Cognito |
| POST | `/async-callback/{runId}` | None (HMAC token) | Async job completion callback |

---

## Infrastructure as Code

Everything is defined in `template.yaml` (AWS SAM) and deployed via `sam deploy`. The stack name is `scheduler-app-{stage}`.

### Deployment stages

| Stage | Stack | Region | Change confirmation |
|-------|-------|--------|---------------------|
| `dev` | `scheduler-app-dev` | us-east-1 | Auto (no prompt) |
| `staging` | `scheduler-app-staging` | us-east-1 | Manual confirmation required |
| `prod` | `scheduler-app-prod` | us-east-1 | Manual confirmation required |

### Deploy command

```bash
./deploy.sh dev       # build + sam deploy + frontend build + S3 sync + CF invalidation
./deploy.sh staging
./deploy.sh prod
```

The script:
1. Refreshes AWS credentials
2. Compiles TypeScript backend (`npm run build`)
3. Runs `sam build` (bundles with esbuild)
4. Runs `sam deploy` — creates/updates the CloudFormation stack
5. Reads stack outputs (API URL, Cognito IDs, S3 bucket)
6. Writes `frontend/.env.{stage}` with live values
7. Builds the React frontend (`npm run build:{stage}`)
8. Syncs `dist/` to S3 (static assets with long-lived cache, `index.html` with no-cache)
9. Invalidates the CloudFront cache

### IAM Permissions (least-privilege)

**scheduler-api Lambda:**
- DynamoDB: Full CRUD on all 3 tables
- EventBridge: `PutRule`, `PutTargets`, `DeleteRule`, `RemoveTargets`, `EnableRule`, `DisableRule` on `scheduler-*` rules only
- Lambda: `AddPermission` on the executor function (to grant EventBridge invoke rights)
- Cognito: `ListUsers`, `AdminListGroupsForUser` (read-only, for `/users` endpoint)

**scheduler-executor Lambda:**
- DynamoDB: `GetItem` on schedulers table (read-only — cannot modify scheduler config)
- DynamoDB: Full CRUD on history table (write execution results)

---

## Local Development

For local development, all AWS dependencies are replaced with local equivalents:

| AWS Service | Local replacement |
|-------------|------------------|
| DynamoDB | DynamoDB Local running in Docker (`localhost:8000`) |
| API Gateway | Express.js server (`localhost:3001`) |
| Cognito | Bypassed — mock admin claims injected into every request |
| EventBridge | Test endpoint `POST /test/run/:id` to manually fire the executor |
| S3 / CloudFront | Vite dev server (`localhost:5173`) |
| SSM | Hardcoded default `local-dev-secret-change-in-prod` |

```bash
# One-command start:
./dev.sh

# Or manually:
docker compose up -d          # DynamoDB Local + Admin UI (localhost:8001)
cd backend && npm run seed    # Create tables + sample data
cd backend && npm run dev     # API server on :3001
cd frontend && npm run dev    # React app on :5173
```

---

## Failure Notification Webhooks

Both `onSuccessUrl` and `onFailureUrl` are optional per-scheduler URLs. When configured, the executor POSTs a JSON payload to them after each run.

**Success payload** (sent to `onSuccessUrl`):
```json
{
  "schedulerId": "abc-123",
  "schedulerName": "Daily Invoice Sync",
  "runId": "f63aa384-...",
  "triggeredAt": "2026-02-28T09:00:00.000Z",
  "durationMs": 412,
  "responseStatus": 200,
  "triggerSource": "scheduled"
}
```

**Failure payload** (sent to `onFailureUrl`):
```json
{
  "schedulerId": "abc-123",
  "schedulerName": "Daily Invoice Sync",
  "runId": "f63aa384-...",
  "triggeredAt": "2026-02-28T09:00:00.000Z",
  "durationMs": 30012,
  "responseStatus": 500,
  "errorMessage": "HTTP 500 — non-2xx response",
  "triggerSource": "scheduled"
}
```

`onFailureUrl` fires for all failure modes:
- Non-2xx HTTP response from the target
- Network error / DNS failure / connection timeout
- Payload template parse error
- Async job timeout (`timed_out` — no callback received within `maxAsyncDurationMinutes`)
- Async job reports `status: "failed"` via callback

Both callbacks have a 10-second timeout and are non-fatal — a failure to deliver the webhook is logged as a warning but does not affect the history record.

Typical use cases: **Slack incoming webhooks**, **PagerDuty Events API**, **custom alerting endpoints**.
