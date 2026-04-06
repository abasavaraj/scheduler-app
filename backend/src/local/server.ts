/**
 * Local Express server that wraps the Lambda handler for local development.
 * Simulates API Gateway routes without needing AWS infrastructure.
 *
 * Run: npm run dev
 * Requires: docker-compose up (DynamoDB Local)
 */

import express, { Request, Response } from 'express';
import cors from 'cors';
import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { handler as schedulersHandler } from '../handlers/schedulers';
import { handler as executorHandler } from '../handlers/executor';

// ─── Environment ─────────────────────────────────────────────────────────────
process.env.IS_LOCAL = 'true';
process.env.DYNAMODB_ENDPOINT = process.env.DYNAMODB_ENDPOINT ?? 'http://localhost:8000';
process.env.SCHEDULERS_TABLE = process.env.SCHEDULERS_TABLE ?? 'schedulers';
process.env.HISTORY_TABLE = process.env.HISTORY_TABLE ?? 'scheduler_history';
process.env.AUDIT_LOG_TABLE = process.env.AUDIT_LOG_TABLE ?? 'scheduler_audit_log';
process.env.AWS_REGION = process.env.AWS_REGION ?? 'us-east-1';
process.env.CALLBACK_BASE_URL = process.env.CALLBACK_BASE_URL ?? `http://localhost:${parseInt(process.env.PORT ?? '3001', 10)}`;
// Max time (ms) to wait for an async callback before marking a job timed_out.
// Default 1 hour; can override via env for testing (e.g. MAX_ASYNC_DURATION_MS=60000).
process.env.MAX_ASYNC_DURATION_MS = process.env.MAX_ASYNC_DURATION_MS ?? String(60 * 60 * 1000);

const PORT = parseInt(process.env.PORT ?? '3001', 10);

const app = express();
app.use(cors({ origin: '*' }));
app.use(express.json());

// ─── Convert Express req → fake API Gateway event ────────────────────────────
function toApiGwEvent(req: Request): APIGatewayProxyEvent {
  return {
    httpMethod: req.method,
    path: req.path,
    pathParameters: extractPathParams(req.path),
    queryStringParameters: Object.keys(req.query).length
      ? (req.query as Record<string, string>)
      : null,
    headers: req.headers as Record<string, string>,
    body: req.body ? JSON.stringify(req.body) : null,
    isBase64Encoded: false,
    // API Gateway fields not needed for local routing
    multiValueHeaders: {},
    multiValueQueryStringParameters: null,
    stageVariables: null,
    // Inject mock admin claims so local dev bypasses all role checks
    requestContext: {
      authorizer: {
        claims: {
          email: 'local-dev@bizsys.com',
          sub: 'local-dev',
          'cognito:groups': 'admin',
          'cognito:username': 'local-dev',
        },
      },
    } as unknown as APIGatewayProxyEvent['requestContext'],
    resource: '',
  };
}

/**
 * Extract path params from patterns like /schedulers/:id/history
 */
function extractPathParams(
  path: string
): Record<string, string> | null {
  const segments = path.split('/').filter(Boolean);
  // /schedulers/{id} or /schedulers/{id}/history or /schedulers/{id}/toggle
  if (segments[0] === 'schedulers' && segments[1]) {
    return { id: segments[1] };
  }
  return null;
}

// ─── DEV ONLY: Mock user list (Cognito not available locally) ────────────────
// In production this comes from the real IdP (Cognito / Okta) via getAuthProvider().
const MOCK_USERS = [
  { id: 'local-1', email: 'alice@bizsys.com',   role: 'admin',     status: 'active',   createdAt: '2025-11-01T09:00:00.000Z' },
  { id: 'local-2', email: 'bob@bizsys.com',      role: 'developer', status: 'active',   createdAt: '2025-11-15T10:30:00.000Z' },
  { id: 'local-3', email: 'carol@bizsys.com',    role: 'developer', status: 'active',   createdAt: '2025-12-01T08:00:00.000Z' },
  { id: 'local-4', email: 'dave@bizsys.com',     role: 'viewer',    status: 'active',   createdAt: '2026-01-10T14:00:00.000Z' },
  { id: 'local-5', email: 'eve@bizsys.com',      role: 'viewer',    status: 'pending',  createdAt: '2026-02-20T11:00:00.000Z' },
  { id: 'local-6', email: 'frank@bizsys.com',    role: 'no-role',   status: 'disabled', createdAt: '2026-01-05T09:00:00.000Z' },
];

app.get('/users', (_req: Request, res: Response) => {
  res.json(MOCK_USERS);
});

// ─── DEV ONLY: Manually trigger executor for a scheduler ─────────────────────
// POST /test/run/:id  →  invokes the executor Lambda handler directly
app.post('/test/run/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  console.log(`[TEST] Manually triggering executor for scheduler: ${id}`);
  try {
    await executorHandler({ schedulerId: id });
    res.json({ ok: true, schedulerId: id });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

// ─── Forward all requests to the Lambda handler ──────────────────────────────
app.all('*', async (req: Request, res: Response) => {
  const event = toApiGwEvent(req);

  try {
    const result: APIGatewayProxyResult = await schedulersHandler(event);
    const headers = result.headers ?? {};
    Object.entries(headers).forEach(([k, v]) => res.setHeader(k, String(v)));
    res.status(result.statusCode).send(result.body);
  } catch (err) {
    console.error('Unhandled error in handler:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.listen(PORT, () => {
  console.log(`\n🚀 Scheduler API running at http://localhost:${PORT}`);
  console.log(`   DynamoDB Local endpoint: ${process.env.DYNAMODB_ENDPOINT}`);
  console.log(`   Tables: ${process.env.SCHEDULERS_TABLE}, ${process.env.HISTORY_TABLE}`);
  console.log('\nEndpoints:');
  console.log(`  GET    http://localhost:${PORT}/schedulers`);
  console.log(`  POST   http://localhost:${PORT}/schedulers`);
  console.log(`  GET    http://localhost:${PORT}/schedulers/:id`);
  console.log(`  PUT    http://localhost:${PORT}/schedulers/:id`);
  console.log(`  DELETE http://localhost:${PORT}/schedulers/:id`);
  console.log(`  POST   http://localhost:${PORT}/schedulers/:id/toggle`);
  console.log(`  POST   http://localhost:${PORT}/schedulers/:id/trigger`);
  console.log(`  GET    http://localhost:${PORT}/schedulers/:id/history`);
  console.log(`  GET    http://localhost:${PORT}/history`);
  console.log(`  POST   http://localhost:${PORT}/async-callback/:runId\n`);
});
