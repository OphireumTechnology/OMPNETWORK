# OPHIREUM NETWORK — RAILWAY DEPLOYMENT RUNBOOK (MASTER RECOVERY 18.0)

**Project:** OPHIREUM MULTIMEDIA PRODUCTION (`OMPNETWORK`)  
**DTI Registration:** No. 7567003 — Founder & CEO: Dhenze Languisan  
**Target Service:** Railway Project `brave-nature`, Service `OMPNETWORK`  
**Production Website:** `https://ophireummultimedia.com` (GitHub Pages)  
**Production API:** `https://api.ophireummultimedia.com` (Railway)  
**Release Candidate:** `1.0.0-rc.2`

---

## 1. Root Cause & Repair of Railway Build Failures (`secret https not found`, Bun Lockfile Conflict & `EBUSY`)

### Confirmed Root Causes Observed in Failed Deployments
1. **Competed Lockfile Conflict (`bun.lock` vs `package-lock.json`):** Railway Railpack detected a stale `bun.lock` file and switched to `Using bun package manager -> bun install --frozen-lockfile`.
2. **BuildKit Secret Mount Failure (`secret https not found`):** When a URL (e.g., `https://ophireummultimedia.com`) is mistakenly entered in a Railway Variable **NAME** field instead of a valid POSIX key (`FRONTEND_URL` / `PUBLIC_APP_URL` / `ALLOWED_ORIGINS`), Railpack's BuildKit frontend generates `--mount=type=secret,id=https://...`, which BuildKit splits on `:` and fails with `secret https not found`.
3. **Duplicate `npm ci` Cache Lock (`EBUSY /app/node_modules/.cache`):** Earlier NIXPACKS configs ran `npm ci` twice against persistent cache mounts.

### Verified Source Repairs Implemented (Master Recovery 17.0 + 18.0)
- **Permanently deleted `/bun.lock`** and regenerated **`package-lock.json`** using `npm@10.9.9` (`0` vulnerabilities in `npm audit --omit=dev`). Added `bun.lock` / `bun.lockb` to `.gitignore`, `.dockerignore`, and CI static guards.
- **Pinned single package manager in `package.json`:** `"packageManager": "npm@10.9.9"` and `"engines": { "node": ">=22.0.0 <23.0.0" }`.
- **Explicit Deterministic `DOCKERFILE` Builder in `railway.json`:**
  ```json
  {
    "$schema": "https://railway.com/railway.schema.json",
    "build": {
      "builder": "DOCKERFILE",
      "dockerfilePath": "Dockerfile.railway"
    },
    "deploy": {
      "startCommand": "node dist/server/index.mjs",
      "healthcheckPath": "/api/health",
      "healthcheckTimeout": 30,
      "restartPolicyType": "ON_FAILURE",
      "restartPolicyMaxRetries": 5
    }
  }
  ```
- **Reproducible Production Container (`/Dockerfile.railway`):** Multi-stage `node:22-bookworm-slim` build executing a single `npm ci --include=optional`, `npm run build:all`, running as non-root `USER node` with `/healthz` healthcheck and `CMD ["node", "dist/server/index.mjs"]`. Validated in CI via `docker-railway-build` job in `.github/workflows/ci.yml`.
- **Preflight Environment & Packaging Verifier (`npm run verify:railway-env`):** `scripts/verify-railway-env.mjs` scans environment keys for URL-shaped / non-POSIX names (`RAILWAY_SECRET_URL_KEY_DEFECT`), invalid numeric caps, `bun.lock` regressions, missing `package-lock.json`, and `railway.json` builder drift without ever printing secret values.
- **Single Canonical Production Backend Artifact:** `dist/server/index.mjs` (compiled from `server.ts` via `npm run build:server`), launched via `node dist/server/index.mjs`.

---

## 2. Railway PostgreSQL (16 / 18) & Service Topology

### Recommended Service Layout inside Railway Project `brave-nature`
1. **Railway PostgreSQL Database Service (PostgreSQL 16 or PostgreSQL 18):**
   - CI validates the full `000`–`010` migration chain and native integration suite against **both** `pgvector/pgvector:pg16` and `postgres:18` (matching Railway's PostgreSQL 18 template; Migration `005` conditionally enables `pgvector` only when installed).
   - Use private internal networking `${{Postgres.DATABASE_URL}}` (`*.railway.internal:5432`) for `OMPNETWORK` API replicas to avoid public egress latency and TLS mismatches.
   - `PostgresPoolManager` (`src/server/db/postgresPool.ts`) automatically disables unnecessary TLS on `*.railway.internal` and enables TLS on public endpoints (overrideable via `DATABASE_SSL=require|verify-full|false`).
2. **Backend API Service (`OMPNETWORK`):**
   - **Staging / Production Replicas:** Minimum `2` replicas recommended for zero-downtime rolling deploys and high availability.
   - All stateful data — including sessions, distributed rate-limit buckets, AI conversations, portal records, orders, webhooks, audit logs, Innovation Network data, and **Migration `010` durable AI governance limits/reservations/spend totals/audit** — is stored in PostgreSQL; no local disk or sticky sessions are required.

---

## 3. Required Railway Environment Variables & Malformed Name Hygiene

Configure via Railway Dashboard (`Variables`) or Railway CLI — **never commit real secrets to Git**.

> **CRITICAL HYGIENE RULE:** Audit Railway Variables and **delete any malformed variable name containing `://`, spaces, or URLs** (e.g., a variable accidentally named `https://...` instead of `PUBLIC_API_URL=https://...`). BuildKit treats malformed variable names as secret mount flags and fails with `secret https not found`. `src/server/configValidator.ts` (`validateEnvironmentConfiguration()`) detects malformed variable names and invalid numeric governance caps automatically without logging values.

| Variable | Required in Prod | Notes |
|---|---|---|
| `NODE_ENV` | Yes | `production` |
| `PORT` | Managed by Railway | Defaults to `3000` locally |
| `DATABASE_PROVIDER` | Yes | `postgres` (or `auto` with `DATABASE_URL`) |
| `DATABASE_URL` | Yes | `${{Postgres.DATABASE_URL}}` (private Railway URL) |
| `DATABASE_SSL` | Optional | `false` for `*.railway.internal`, `require` for external hosts |
| `ADMIN_SESSION_SECRET` | Yes | >= 32 random bytes (`openssl rand -hex 32`) |
| `MFA_ENCRYPTION_KEY` | Yes | >= 32 random bytes |
| `ALLOWED_ORIGINS` | Yes | `https://ophireummultimedia.com,https://www.ophireummultimedia.com` (baseline production origin is always preserved by union guard) |
| `PUBLIC_APP_URL` | Yes | `https://ophireummultimedia.com` |
| `PUBLIC_API_URL` | Yes | `https://api.ophireummultimedia.com` |
| `LIVE_PAYMENTS_ENABLED` | Yes | **MUST remain `false`** until staging acceptance, legal sign-off, and owner release authorization |
| `GEMINI_API_KEY` | When enabling live AI | Server-side only; never prefixed with `VITE_` |
| `RESEND_API_KEY` | When enabling live email | Verified domain `ophireummultimedia.com` |
| `EMAIL_FROM` | When enabling live email | `OPHIREUM Network <no-reply@ophireummultimedia.com>` |

---

## 4. Deployment & Verification Procedure

1. **Apply Database Migrations `000`–`010` (Prior to or During Release):**
   ```powershell
   $env:DATABASE_URL="postgresql://..."
   npm run db:migrate:dry-run
   npm run db:migrate
   ```
   `scripts/run-migrations.mjs` acquires PostgreSQL advisory lock `7567003`, verifies SHA-256 checksums in `public.schema_migrations`, and applies all 11 migrations (`000`–`010`) transactionally.
2. **Trigger Railway Deployment** from approved staging branch (never deploy unverified commits directly to production `main`).
3. **Verify Health, Readiness & Complete Migration Version Endpoints:**
   - `GET https://api.ophireummultimedia.com/healthz` -> HTTP 200 `{ ok: true, status: "alive" }`.
   - `GET https://api.ophireummultimedia.com/api/health` -> HTTP 200, `database.provider: "postgres"`, `database.healthy: true`, `portalStorage: "postgres"`, `aiConversationBackend: "postgres_native"`.
   - `GET https://api.ophireummultimedia.com/api/ready` -> HTTP 200 with `checks.database.connected: true`, `checks.migrations.complete: true`, `checks.aiGovernance.storageBackend: "postgres_durable"` (fails closed with HTTP 503 if DB ping fails or draining). Note: `railway.json` retains `/api/health` for container boot healthcheck while `/api/ready` is used as the post-DB commissioning readiness gate.
   - `GET https://api.ophireummultimedia.com/api/version` -> HTTP 200 with `migrationCompatibilityStatus: "compatible_migrations_000_to_010"`, `migrationsComplete: true`, `missingMigrations: []`, and `aiGovernanceStorage: "postgres_durable"`.
4. **Verify CORS & Client Registration:**
   - Send `OPTIONS /api/portal/auth/register` with `Origin: https://ophireummultimedia.com` -> must return HTTP 204 with `Access-Control-Allow-Origin: https://ophireummultimedia.com`.
5. **Graceful Shutdown & Rollback:**
   - `server.ts` handles `SIGTERM` and `SIGINT`, closing HTTP/WebSocket servers and draining `PostgresPoolManager.close()` cleanly before exit.
   - To roll back, redeploy the previous immutable Railway deployment snapshot (SQL migrations `000`–`010` are strictly additive/backward-compatible).
