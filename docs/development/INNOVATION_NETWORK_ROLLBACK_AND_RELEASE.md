# OPHIREUM AI INNOVATION NETWORK 1.0 — Staging Release & Rollback Procedure

## 1. Non-Destructive Deployment & Feature-Flag Protection
- All new APIs are isolated under `/api/innovation/*` and gated by the environment variable `INNOVATION_NETWORK_ENABLED`.
- Setting `INNOVATION_NETWORK_ENABLED=false` immediately disables all `/api/innovation/*` endpoints (returning HTTP 503 `INNOVATION_NETWORK_DISABLED`) with **zero impact** on existing OPHIREUM NETWORK public pages, Client Portal commerce/billing, Admin Command Center core operations, AI Receptionist, or the 25 Enterprise Operations Agents (`A00`–`A24`).
- Production deployment MUST NOT occur until staging verification, migration dry-run, and explicit executive authorization are completed.

## 2. Additive Database Migration Procedure (Staging First)
1. Back up the staging PostgreSQL database prior to applying migration `008_ai_innovation_network.sql`.
2. Apply `/supabase/migrations/008_ai_innovation_network.sql` using the existing migration runner (`node scripts/run-migrations.mjs`) or `psql`.
3. Verify all 19 additive tables (`public.innovation_*`) exist and verify zero permissive `USING (true)` policies:
   ```sql
   SELECT table_name FROM information_schema.tables
   WHERE table_schema = 'public' AND table_name LIKE 'innovation_%'
   ORDER BY table_name;

   SELECT tablename, policyname FROM pg_policies
   WHERE schemaname = 'public' AND qual = 'true';
   ```
4. Re-run `008_ai_innovation_network.sql` to verify full idempotency (`IF NOT EXISTS` guards).

## 3. Instant Runtime Rollback (Zero Data Loss)
1. Set `INNOVATION_NETWORK_ENABLED=false` in Railway / host environment variables and reload the service.
2. Core OPHIREUM NETWORK services continue operating normally without schema changes or downtime.

## 4. Full Schema Rollback (Staging / Pre-Go-Live Only)
Because Migration 008 is strictly additive and never modifies or drops any existing tables from migrations `000`–`007`, a clean pre-go-live rollback drops only the 19 isolated `public.innovation_*` tables:
```sql
BEGIN;
DROP TABLE IF EXISTS public.innovation_agent_executions CASCADE;
DROP TABLE IF EXISTS public.innovation_approval_records CASCADE;
DROP TABLE IF EXISTS public.innovation_impact_metrics CASCADE;
DROP TABLE IF EXISTS public.innovation_partnerships CASCADE;
DROP TABLE IF EXISTS public.innovation_funding_awards_budgets CASCADE;
DROP TABLE IF EXISTS public.innovation_funding_applications CASCADE;
DROP TABLE IF EXISTS public.innovation_funding_opportunities CASCADE;
DROP TABLE IF EXISTS public.innovation_ai_incidents CASCADE;
DROP TABLE IF EXISTS public.innovation_responsible_ai_systems CASCADE;
DROP TABLE IF EXISTS public.innovation_community_projects CASCADE;
DROP TABLE IF EXISTS public.innovation_workshop_registrations CASCADE;
DROP TABLE IF EXISTS public.innovation_workshops CASCADE;
DROP TABLE IF EXISTS public.innovation_academy_enrollments CASCADE;
DROP TABLE IF EXISTS public.innovation_academy_courses CASCADE;
DROP TABLE IF EXISTS public.innovation_research_projects CASCADE;
DROP TABLE IF EXISTS public.innovation_business_assessments CASCADE;
DROP TABLE IF EXISTS public.innovation_program_applications CASCADE;
DROP TABLE IF EXISTS public.innovation_programs CASCADE;
DROP TABLE IF EXISTS public.innovation_organizations CASCADE;
COMMIT;
```

## 5. Verification Evidence Checklist
- [ ] All 78 existing baseline tests pass without regression (`npm test`).
- [ ] All new `tests/innovation-network.test.ts` suites pass (including real PGlite PG 16 execution of `000`–`008`).
- [ ] `npm run build` (`vite build`) and `npm run lint` (`eslint`) succeed with zero errors.
- [ ] Public routes (`/innovation` and all 14 sub-pages), Client Portal (`/portal/innovation`), and Admin Console (`Innovation & Funding` tab) verified in staging before requesting production release authorization.
