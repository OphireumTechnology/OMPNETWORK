# OPHIREUM AI INNOVATION NETWORK 2.0 — Staging Release & Non-Destructive Rollback Procedure

## 1. Non-Destructive Deployment & Feature-Flag Protection
- All Innovation Network APIs are isolated under `/api/innovation/*` and gated by `INNOVATION_NETWORK_ENABLED`.
- `GET /api/innovation/status` remains always reachable so frontend applications and staging monitors can inspect `{ enabled, version, persistenceMode, liveAiProviderConfigured }` without failing health checks.
- Setting `INNOVATION_NETWORK_ENABLED=false` immediately disables all operational `/api/innovation/*` routes and all 18 Innovation AI Agents (`I01`–`I18` / `INN-A01`–`INN-A18`), returning HTTP `503` (`INNOVATION_NETWORK_DISABLED`) with **zero impact** on core OPHIREUM NETWORK public pages, Client Portal commerce/billing, payment processing, email, AI Receptionist, Admin Command Center core operations, or the 25 Enterprise Operations Agents (`A00`–`A24`).
- Production deployment MUST NOT occur until staging verification, migration dry-run, backup verification, and explicit executive authorization are completed.

## 2. Additive Database Migration Procedure (Staging First)
1. Take and verify a full PostgreSQL backup (snapshot + `pg_dump`) of the staging database prior to applying migrations.
2. Apply migrations in order using `node scripts/run-migrations.mjs` (or `psql` in a controlled maintenance window):
   - Existing core migrations `000`–`007` (UNMODIFIED).
   - Innovation Network 1.0 migration `008_ai_innovation_network.sql` (UNMODIFIED, 19 `public.innovation_*` tables).
   - Innovation Network 2.0 migration `009_ai_innovation_network_v2.sql` (strictly additive: 10 additional `public.innovation_*` tables + expanded 9-classification funding and 10-track research check constraints + evidence/receipt columns).
3. Verify all **29** additive `public.innovation_*` tables exist and verify **zero** permissive `USING (true)` RLS policies:
   ```sql
   SELECT table_name FROM information_schema.tables
   WHERE table_schema = 'public' AND table_name LIKE 'innovation_%'
   ORDER BY table_name;

   SELECT tablename, policyname FROM pg_policies
   WHERE schemaname = 'public' AND (qual = 'true' OR with_check = 'true');
   ```
4. Re-run `008_ai_innovation_network.sql` and `009_ai_innovation_network_v2.sql` to verify full idempotency (`IF NOT EXISTS` and `DO $$` constraint guards).

## 3. Primary Emergency Rollback: Non-Destructive Feature-Flag Disablement (Zero Data Loss)
1. Set `INNOVATION_NETWORK_ENABLED=false` in Railway / host environment variables and reload the application service.
2. Verify `GET /api/innovation/status` returns `{ "enabled": false }` and operational `/api/innovation/*` routes return HTTP `503`.
3. Verify existing core OPHIREUM NETWORK routes (`/`, `/api/health`, `/api/version`, `/portal/*`, `/admin`) continue operating normally.
4. **Preserve all `public.innovation_*` database tables and records** so zero audit logs, program applications, funding proposals, evidence documents, or certificates are lost during incident investigation.

## 4. Controlled Schema Rollback (Pre-Go-Live / Staging Only — Requires Verified Backup & Explicit Authorization)
Destructive schema removal is strictly prohibited in production or after live user data exists unless ALL THREE prerequisites are satisfied:
1. A verified, restorable database backup has been created and checksum-validated.
2. A written data-loss impact assessment covering all 29 `public.innovation_*` tables has been completed.
3. Explicit written executive authorization has been granted.

Only after meeting those three prerequisites in a pre-go-live staging environment may an operator drop the 10 isolated 2.0 tables (`009` rollback) or all 29 isolated `public.innovation_*` tables without affecting migrations `000`–`007`:
```sql
-- Rollback 009_ai_innovation_network_v2 ONLY (preserves 008 tables and 000–007 core tables)
BEGIN;
DROP TABLE IF EXISTS public.innovation_state_snapshots CASCADE;
DROP TABLE IF EXISTS public.innovation_agent_evaluations CASCADE;
DROP TABLE IF EXISTS public.innovation_evidence_documents CASCADE;
DROP TABLE IF EXISTS public.innovation_funding_eligibility_reviews CASCADE;
DROP TABLE IF EXISTS public.innovation_governance_reviews CASCADE;
DROP TABLE IF EXISTS public.innovation_community_volunteers CASCADE;
DROP TABLE IF EXISTS public.innovation_community_beneficiaries CASCADE;
DROP TABLE IF EXISTS public.innovation_academy_feedback CASCADE;
DROP TABLE IF EXISTS public.innovation_academy_instructors CASCADE;
DROP TABLE IF EXISTS public.innovation_businesses CASCADE;
DELETE FROM public.schema_migrations WHERE version = '009_ai_innovation_network_v2';
COMMIT;
```

## 5. Staging Validation Checklist Before Requesting Production Authorization
- [ ] All baseline OPHIREUM NETWORK tests pass without regression (`npm test`).
- [ ] All Innovation Network 1.0 (`tests/innovation-network.test.ts`) and 2.0 (`tests/innovation-network-v2.test.ts`) suites pass, including real PGlite PG 16 execution of `000`–`009`, idempotency re-runs, restart persistence verification, and all 18 Innovation AI Agents (`I01`–`I18` / `INN-A01`–`INN-A18`).
- [ ] `npm run typecheck`, `npm run lint`, and `npm run build:all` pass with zero errors and zero warnings.
- [ ] Live staging PostgreSQL migration dry-run + staging backup/restore drill completed.
- [ ] Live Playwright E2E browser run executed against staging deployment with Playwright Chromium installed.
- [ ] Live Gemini API key tested in staging if `live_ai_provider` mode is required (otherwise confirm `rule_based_fallback` mode is accepted).
- [ ] Malware scanning pipeline integrated before clearing any quarantined uploads in `innovation_evidence_documents`.
- [ ] Explicit written executive authorization received prior to production rollout.
