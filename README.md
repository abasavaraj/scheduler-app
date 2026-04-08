# Scheduler App

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![CI](https://github.com/abasavaraj/scheduler-app/actions/workflows/ci.yml/badge.svg)](https://github.com/abasavaraj/scheduler-app/actions/workflows/ci.yml)

A full-stack app to create, manage, and monitor HTTP API schedulers. Each scheduler fires an HTTP endpoint on a cron schedule with a configurable JSON payload supporting dynamic date variables.

## Architecture

```
User → CloudFront → S3 (React UI)
         ↓
    Cognito Auth
         ↓
    API Gateway → Lambda (schedulerApi) → DynamoDB
                                        ↓
                               EventBridge Rules
                                        ↓
                       Lambda (schedulerExecutor) → Target API
                                        ↓
                               DynamoDB (history)
```

## Tech Stack

| Layer    | Technology                          |
|----------|-------------------------------------|
| Frontend | React 18 + TypeScript + Vite        |
| Styling  | Tailwind CSS                        |
| API      | React Query + Axios                 |
| Editor   | Monaco Editor (JSON payload)        |
| Backend  | Node.js Lambda (TypeScript)         |
| Infra    | AWS SAM (API GW + Lambda + DynamoDB)|
| Scheduler| AWS EventBridge                     |
| Hosting  | S3 + CloudFront                     |

---

## Local Development

### Prerequisites

- **Node.js 20+**
- **Docker** (for DynamoDB Local)
- npm

### Quick Start (single command)

```bash
git clone https://github.com/abasavaraj/scheduler-app.git
cd scheduler-app
./dev.sh
```

This will:
1. Start DynamoDB Local + Admin UI via Docker
2. Install dependencies (if needed)
3. Create DynamoDB tables and seed sample data
4. Start the Express backend API on `:3001`
5. Start the Vite frontend on `:5173`

**Open http://localhost:5173** — you'll be auto-logged in as an admin (no AWS account needed for local dev).

| Service       | URL                    |
|---------------|------------------------|
| Frontend      | http://localhost:5173  |
| Backend API   | http://localhost:3001  |
| DynamoDB      | http://localhost:8000  |
| DynamoDB UI   | http://localhost:8001  |

### Manual Start

```bash
# Terminal 1 — DynamoDB Local
docker compose up

# Terminal 2 — Backend API
cd backend
npm install
npm run seed    # create tables + seed data (first time)
npm run dev     # starts on :3001

# Terminal 3 — Frontend
cd frontend
npm install
npm run dev     # starts on :5173 (proxies /api → :3001)
```

### Environment Config Files

| File | Purpose |
|------|---------|
| `backend/.env.local` | Backend config for local dev (DynamoDB Local endpoint) |
| `frontend/.env.local` | Frontend config for local dev (auth bypass, no API URL) |
| `backend/.env.example` | Documentation of all backend variables |
| `frontend/.env.example` | Documentation of all frontend variables |

---

## Dynamic Date Variables

Use these tokens in your JSON payload templates. They are resolved at execution time:

| Token | Example Value |
|-------|---------------|
| `{{TODAY}}` | `2026-02-26` |
| `{{YESTERDAY}}` | `2026-02-25` |
| `{{START_OF_MONTH}}` | `2026-02-01` |
| `{{END_OF_MONTH}}` | `2026-02-28` |
| `{{START_OF_WEEK}}` | `2026-02-23` (Monday) |
| `{{END_OF_WEEK}}` | `2026-03-01` (Sunday) |
| `{{WATERMARK}}` | Last successful run timestamp |

**Example payload:**
```json
{
  "start_date": "{{START_OF_MONTH}}",
  "end_date": "{{TODAY}}",
  "report_type": "monthly"
}
```

---

## Deployment

### Prerequisites

- [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) configured with appropriate permissions
- [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html)

### Deploy to dev

```bash
./deploy.sh dev
```

### Deploy to staging / prod

```bash
./deploy.sh staging
./deploy.sh prod
```

The deploy script:
1. Verifies AWS credentials are configured
2. Builds the TypeScript backend
3. Runs `sam build` + `sam deploy --config-env <stage>`
4. Reads stack outputs (API URL, Cognito IDs, S3 bucket)
5. Writes `frontend/.env.<stage>` with live values
6. Builds the frontend with `npm run build:<stage>`
7. Syncs to S3 + invalidates CloudFront

Set `AWS_DEFAULT_REGION` to override the default region (`us-east-1`).

### CI/CD with GitHub Actions

The included `.github/workflows/ci.yml` workflow:
- Lints and builds on every push and pull request
- Deploys to `dev` automatically on pushes to `main`
- Deploys to `prod` after manual approval (configure a `prod` [GitHub Environment](https://docs.github.com/en/actions/deployment/targeting-different-environments/using-environments-for-deployment) with required reviewers)

**Required repository secrets:**

| Secret | Description |
|--------|-------------|
| `AWS_ACCESS_KEY_ID` | IAM user access key |
| `AWS_SECRET_ACCESS_KEY` | IAM user secret key |
| `AWS_REGION` | Target region (defaults to `us-east-1`) |

### Environment Config Summary

| Stage    | Frontend env file        | Backend env vars      | SAM config-env |
|----------|--------------------------|-----------------------|----------------|
| `local`  | `frontend/.env.local`    | `backend/.env.local`  | n/a            |
| `dev`    | `frontend/.env.dev`      | SAM template.yaml     | `dev`          |
| `staging`| `frontend/.env.staging`  | SAM template.yaml     | `staging`      |
| `prod`   | `frontend/.env.prod`     | SAM template.yaml     | `prod`         |

---

## Project Structure

```
scheduler-app/
├── frontend/
│   ├── src/
│   │   ├── components/      # Layout, tables, form, payload editor
│   │   ├── pages/           # Dashboard, Schedulers, Detail, History
│   │   ├── api/client.ts    # Axios + React Query hooks
│   │   └── types/index.ts
│   ├── .env.local           # Local dev (no secrets)
│   ├── .env.example         # Variable documentation
│   └── vite.config.ts
│
├── backend/
│   ├── src/
│   │   ├── handlers/
│   │   │   ├── schedulers.ts   # CRUD Lambda (API Gateway)
│   │   │   └── executor.ts     # EventBridge-triggered Lambda
│   │   ├── services/
│   │   │   ├── dynamodb.service.ts
│   │   │   └── eventbridge.service.ts
│   │   ├── utils/
│   │   │   └── dateSubstitution.ts
│   │   └── local/
│   │       ├── server.ts    # Express wrapper for local dev
│   │       └── seed.ts      # Table creation + sample data
│   ├── .env.local           # Local dev config
│   └── .env.example         # Variable documentation
│
├── terraform/               # Infrastructure as Code (optional, dev bootstrap)
├── .github/workflows/       # GitHub Actions CI/CD
├── template.yaml            # AWS SAM infrastructure
├── samconfig.toml           # SAM configs for dev/staging/prod
├── docker-compose.yml       # DynamoDB Local + Admin UI
├── dev.sh                   # One-command local dev launcher
└── deploy.sh                # AWS deployment script
```

---

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/schedulers` | List all schedulers |
| POST | `/schedulers` | Create scheduler + EventBridge rule |
| GET | `/schedulers/:id` | Get scheduler |
| PUT | `/schedulers/:id` | Update scheduler |
| DELETE | `/schedulers/:id` | Delete scheduler + rule |
| POST | `/schedulers/:id/toggle` | Enable/disable |
| GET | `/schedulers/:id/history` | Execution history |
| GET | `/history` | Global history |

See [ARCHITECTURE.md](ARCHITECTURE.md) for full API documentation including authentication and request/response schemas.

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for local dev setup, code style, and PR guidelines.

## Security

Please report security vulnerabilities privately. See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
