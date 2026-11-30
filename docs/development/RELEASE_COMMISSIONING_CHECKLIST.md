# OPHIREUM NETWORK (`OMPNETWORK`) — Release Commissioning Checklist (Master Recovery 17.0)

**Release Candidate**: `ophireum-network@1.0.0-rc.2`  
**Owner Approval Authority**: Dhenze Languisan (Founder & CEO — OPHIREUM MULTIMEDIA PRODUCTION)  
**Production Commercial Safety Posture**: `live_payments_enabled = false` · PayMongo & GoTyme `deferred_merchant_onboarding`

---

## Gate 1 — Source, Build, Security & Local PostgreSQL 16 Readiness (Completed Locally)
- [x] Railway build recovery: permanently deleted `/bun.lock`, excluded `bun.lock`/`bun.lockb` in `.gitignore`/`.dockerignore`/CI, pinned `"packageManager": "npm@10.9.9"`, verified Railpack `railway.json` + `/Dockerfile.railway` fallback, and added malformed env variable diagnostics (`validateEnvironmentConfiguration()`)
- [x] Native Railway PostgreSQL (`DATABASE_URL` + `pg`) full-stack implementation + standalone advisory-locked migration runner (`scripts/run-migrations.mjs`) + Migrations `000`–`010`
- [x] `/api/version` & `/api/ready` complete migration verification across all 11 migrations (`000`–`010`) with zero false positives
- [x] Durable multi-replica PostgreSQL AI governance (Migration `010`, transactional advisory-lock reservations, multi-replica kill switch, restart-safe accounting, actual reconciliation, cancellation release, expired lease recovery, fail-closed storage outage protection, append-only audit log, strict HTTP 400 validation)
- [x] Unified active Gemini model registry (`SUPPORTED_GEMINI_MODELS`) across all 43 agents (25 Enterprise `A00`–`A24` + 18 Innovation `I01`–`I18`) with zero `gemini-1.5`/`2.0`/`2.5` defaults
- [x] Live Voice Gateway bounded connect timeout, monotonic `sessionGeneration`, late-connect cleanup, and governance admission check
- [x] `npm run security:sql`: 0 violations across all 12 SQL files under `supabase/`
- [x] `npm run typecheck` (`tsc --noEmit`): 0 errors
- [x] `npm run lint` (`eslint --max-warnings=0`): 0 errors, 0 warnings
- [x] `npm test`: **120 / 120 passing** (0 failures, 0 skipped), including real PG16 migrations `000`–`010`, native PG integration, durable AI governance, and logical Backup/Restore DR drill
- [x] Compiled production startup smoke check (`npm run smoke:prod`) + SBOM (`npm run sbom`)

## Gate 2 — GitHub Actions CI, Live PG16/PG18 Matrix & Multi-Browser E2E (Pending Remote Push)
- [ ] Reconcile PR `#22` and push verified commits with synchronized `package-lock.json` to `https://github.com/OphireumTechnology/OMPNETWORK`
- [ ] Verify `.github/workflows/ci.yml` `verify` job passes all gates (`npm ci`, `typecheck`, `lint`, `test`, `test:migrations`, `test:pg`, `build:all`, `smoke:prod`, `sbom`, `npm audit`, static hygiene + `bun.lock` guard)
- [ ] Verify `.github/workflows/ci.yml` `postgres-live-integration` passes on **BOTH** `pgvector/pgvector:pg16` and `postgres:18` (`npm run db:migrate` x2 + `npm run test:pg`)
- [ ] Verify `.github/workflows/ci.yml` `playwright-e2e` passes all 70 Playwright tests across 5 files (`chromium-desktop`, `firefox-desktop`, `webkit-desktop`, `tablet`, `mobile`) + 3 consecutive WebKit/tablet voice runs (`retries=0`)

## Gate 3 — Isolated Staging Environment Commissioning (Requires External Credentials)
- [ ] Audit Railway Variables and remove any malformed URL-shaped variable names (`https://...`)
- [ ] Provision isolated Railway PostgreSQL 16/18 staging instance and apply Migrations `000`–`010` via `npm run db:migrate`
- [ ] Provision Railway Staging service (>=2 replicas) using Railpack `railway.json` (or `Dockerfile.railway` fallback) and unique staging secrets
- [ ] Confirm `GET /api/version` returns `migrationCompatibilityStatus: "compatible_migrations_000_to_010"`, `migrationsComplete: true`, and `aiGovernanceStorage: "postgres_durable"`
- [ ] Confirm `GET /api/admin/system/readiness` reports `stagingReady: true`, `configDiagnostics.valid: true`, and `livePaymentsEnabled: false`
- [ ] Validate all live external providers in staging (`docs/development/LIVE_PROVIDER_ACCEPTANCE_MATRIX.md`): Railway PG 2-replica failover, Gemini Text/Live/Embeddings (`LIVE_PROVIDER_RESPONSE`), Resend + Svix webhook, Google Calendar, and Xendit/PayPal/Maya sandboxes
- [ ] Execute staging live backup/restore DR drill (`pg_dump` -> `pg_restore` into disposable staging DB)

## Gate 4 — Philippine Legal & Compliance Sign-Off (Owner & Counsel Required)
- [ ] Legal counsel reviews and approves all 10 policies in `/legal/*` (`pending_legal_review` -> `approved`) under RA 10173, RA 11967, and RA 7394
- [ ] Confirm Data Protection Officer (DPO) contact details and NPC breach-response SOP

## Gate 5 — Controlled Production Cutover (Explicit Written Owner Authorization Required)
- [ ] Obtain explicit written Owner authorization to apply migrations `000`–`010` to Production Railway PostgreSQL (after pre-migration backup snapshot)
- [ ] Deploy Railway Production (`https://api.ophireummultimedia.com/`) and merge to `main` for GitHub Pages (`https://ophireummultimedia.com/`)
- [ ] Verify live `https://ophireummultimedia.com` client registration succeeds against `https://api.ophireummultimedia.com` with zero CORS/network failure
- [ ] Keep `live_payments_enabled = false` until a separate Merchant & BIR Compliance Sign-Off authorizes live commercial billing
