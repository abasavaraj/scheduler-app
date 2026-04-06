# Contributing to Scheduler App

Thank you for your interest in contributing! This guide will help you get up and running.

## Prerequisites

- **Node.js 20+** — [nodejs.org](https://nodejs.org)
- **Docker** — for DynamoDB Local ([docker.com](https://www.docker.com))
- **AWS CLI** — for deployments ([installation guide](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html))
- **AWS SAM CLI** — for deployments ([installation guide](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html))

## Local Development

### 1. Clone and start

```bash
git clone https://github.com/YOUR_ORG/scheduler-app.git
cd scheduler-app
./dev.sh
```

`dev.sh` will:
- Start DynamoDB Local + Admin UI via Docker
- Install all dependencies
- Create tables and seed sample data
- Start the backend on `:3001` and frontend on `:5173`

Open **http://localhost:5173** — you'll be auto-logged in as an admin (no Cognito needed).

### 2. Environment files

The `.env.local` files are already committed and work out of the box for local dev.
See `backend/.env.example` and `frontend/.env.example` for documentation of all variables.

### 3. Manual start (if you prefer)

```bash
# Terminal 1 — DynamoDB Local
docker compose up

# Terminal 2 — Backend
cd backend && npm install && npm run seed && npm run dev

# Terminal 3 — Frontend
cd frontend && npm install && npm run dev
```

## Code Quality

Run lint before submitting a PR:

```bash
# Backend
cd backend && npm run lint

# Frontend
cd frontend && npm run lint
```

The project uses **TypeScript strict mode** and **ESLint**. PRs with type errors or lint failures will not be merged.

## Pull Request Workflow

1. Fork the repo and create a branch: `git checkout -b feat/my-feature`
2. Make your changes and ensure lint passes
3. Open a PR against `main`
4. Describe what you changed and why

### Branch naming

| Type | Pattern | Example |
|------|---------|---------|
| Feature | `feat/description` | `feat/add-retry-logic` |
| Bug fix | `fix/description` | `fix/history-pagination` |
| Docs | `docs/description` | `docs/update-readme` |

## Project Structure

```
scheduler-app/
├── frontend/          # React 18 + TypeScript + Vite SPA
├── backend/           # Node.js Lambda handlers + local Express server
├── terraform/         # Infrastructure as Code (dev bootstrap)
├── template.yaml      # AWS SAM — API Gateway, Lambda, DynamoDB, Cognito
├── samconfig.toml     # SAM deployment configs per stage
├── docker-compose.yml # DynamoDB Local for development
├── dev.sh             # One-command local dev launcher
└── deploy.sh          # AWS deployment script
```

## Reporting Security Issues

Please do **not** open a public issue for security vulnerabilities. See [SECURITY.md](SECURITY.md).
