# AWS Student Studio — Multi-Service Cloud Console & Learning Lab

A production-ready full-stack web application built with **Node.js + TypeScript + Fastify** and **React + TypeScript + Vite** designed for students learning AWS services hands-on.

## Features

1. **AWS Credential Verification & Permission Matrix (`STS GetCallerIdentity` + Service Probes)**:
   - Accepts IAM `Access Key ID`, `Secret Access Key`, `Region`, optional `Session Token` (STS), optional `Default S3 Bucket`, and optional custom endpoint (LocalStack/MinIO).
   - Verifies identity via AWS STS and checks live access across **S3, Lambda, RDS, DynamoDB, EC2, SQS, SNS, CloudWatch Logs, and IAM**.
   - Stores credentials exclusively in backend server memory (never persisted in browser `localStorage`).

2. **Supported AWS Services**:
   - **Amazon S3**: Discover/create buckets, run a 4-step bucket permission test (`HeadBucket`, `ListBucket`, `PutObject`, `DeleteObject`), and manage website image storage (drag-and-drop upload, presigned URL preview gallery, copy URL / `s3://` URI, delete).
   - **AWS Lambda**: List functions, inspect runtime/memory/timeout/env keys, and invoke functions live with JSON test event presets + decoded CloudWatch Tail logs.
   - **Amazon RDS**: Inspect DB instances & clusters, Free Tier eligibility badges, copyable PostgreSQL/MySQL connection string templates, Start/Stop controls, and Free-Tier Lab DB launcher (`db.t3.micro`).
   - **Amazon DynamoDB**: List tables, create `PAY_PER_REQUEST` lab tables, scan items, put JSON items, and delete items.
   - **Amazon EC2**: Inspect instances (IPs, state, AZ, type) and Start/Stop/Reboot lab VMs.
   - **Amazon SQS & SNS**: Send/peek SQS messages and publish notifications to SNS topics.
   - **CloudWatch Logs & IAM**: Browse log groups and latest stream events, plus inspect caller identity & attached policies.
   - **Student Learning Labs & Guides**: Built-in contextual guides on every service with architecture concepts, hands-on lab steps, Free Tier cost guardrails, AWS CLI examples, and copyable least-privilege IAM policies.

## Running Locally

### 1. Backend (`http://localhost:4000`)

```powershell
cd backend
npm install
npm run dev
```

### 2. Frontend (`http://localhost:5173`)

```powershell
cd frontend
npm install
npm run dev
```

## Production Build & Tests

```powershell
# Backend typecheck, build & tests
cd backend
npm run typecheck
npm test

# Frontend typecheck & production bundle
cd frontend
npm run build
```

## Deploying Both Frontend & Backend on Vercel

### 1. Deploy Backend (`backend/`) on Vercel
1. Create a new Vercel project from `Sagarmohite76/Aws_Platform`.
2. Set **Root Directory** to `backend`.
3. Add Environment Variables:
   - `SESSION_SECRET` — any 32+ character random secret string (required so encrypted sessions persist across serverless cold starts).
   - `FRONTEND_ORIGIN` — `https://aws.sagarmohite.me` (or comma-separated origins).
4. Deploy — Vercel zero-config Fastify builds `src/server.ts` (`dist/server.js`) into a single Vercel Function covering `/` and `/api/*`.

### 2. Deploy Frontend (`frontend/`) on Vercel
1. Create/update the frontend Vercel project from `Sagarmohite76/Aws_Platform` (Root Directory `frontend` or `.`).
2. Add Environment Variable:
   - `VITE_API_URL` — your deployed Vercel backend URL (e.g. `https://your-backend.vercel.app`, without trailing slash).
3. Redeploy so Vite picks up `VITE_API_URL`.
