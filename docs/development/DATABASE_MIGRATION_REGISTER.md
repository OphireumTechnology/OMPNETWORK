# OPHIREUM NETWORK (`OMPNETWORK`) — Database Migration Register (000–012)

**Schema Policy**: Strictly append-only, idempotent SQL migrations. Historical migrations `000`–`011` are never rewritten; Master Development 19.0 Enterprise CRM 10-stage pipeline & AI orchestration leases live in Migration `011`, and Master Commissioning 21.0 / Autonomous AI Workforce Command Center 22.0 tables live cleanly in additive Migration `012`.

## Clean-Room & Upgrade Execution Order

Execute migrations sequentially via `npm run db:migrate` (`scripts/run-migrations.mjs`, advisory lock `7567003`, SHA-256 checksum verification) against PostgreSQL 16+ or PostgreSQL 18 (native Railway PostgreSQL 18.7 primary):

1. `supabase/migrations/000_baseline_core_schema.sql` — Idempotent clean-room baseline tables (`client_profiles`, `ai_conversation_sessions`, `project_requirements`, `project_briefs`, `consultation_appointments`, `notification_records`, `consent_records`, `audit_logs`); zero `USING (true)`.
2. `supabase/migrations/001_phase1_security_and_persistence.sql` — Phase 1 stabilization (`solution_requests`, `admin_users`, appointment slot locking, `email_outbox`).
3. `supabase/migrations/002_client_portal_commerce.sql` — Client Portal commercial tables (`profiles`, `orders`, `invoices`, `payments`, `payment_webhook_events`, `credit_wallets`, `subscriptions`, `client_projects`, `support_tickets`, `portal_files`, `portal_notifications`).
4. `supabase/migrations/003_enterprise_platform_expansion.sql` — 9-role RBAC expansion, UUID-only admin helpers, append-only `audit_logs` trigger (`trg_audit_logs_immutable`), atomic `allocate_ophireum_payment_ref()`, 25 AI workforce/knowledge tables, `background_jobs`, `system_configurations` (`live_payments_enabled = false`), and 6 private Supabase Storage buckets (`public = false`).
5. `supabase/migrations/004_reconciliation_hardening.sql` — Idempotent reconciliation hardening, `revoked_session_tokens`, `distributed_rate_limit_buckets` + `check_and_increment_rate_limit()` RPC, `mfa_credentials`, `mfa_recovery_codes`, `SECURITY DEFINER` `SET search_path = public, pg_temp` lock.
6. `supabase/migrations/005_ai_conversation_persistence.sql` — Durable cross-replica AI conversation tables (`ai_conversation_sessions`, `ai_conversation_messages`, `ai_voice_sessions`, `ai_session_events`, `ai_session_usage`, `ai_session_checkpoints`), atomic `append_ai_conversation_message()` RPC (optimistic concurrency + deduplication), zero raw audio `CHECK` constraints, append-only `ai_session_events` trigger, and `ai_knowledge_chunks` 768-dim vector/metadata columns + conditional `pgvector` HNSW index (safely skipped if `vector` extension is absent on stock PostgreSQL 18).
7. `supabase/migrations/006_enterprise_reliability_and_ai_memory.sql` — 17 enterprise tables & hardened `claim_ai_workforce_job()` RPC: AI memory/privacy, append-only `auth_security_events`, maker-checker `financial_maker_checker_approvals` DB constraint, knowledge quarantine, workforce job queue/DLQ, and RA 10173/RA 11967 `legal_policy_acceptances`.
8. `supabase/migrations/007_native_postgresql_runtime_support.sql` — Standalone native PostgreSQL runtime support (`schema_migrations`, `portal_auth_users`, `portal_auth_sessions`, `portal_carts`, `portal_custom_inquiries`, `portal_attachments`, `portal_activity_logs`, `portal_domain_records`, `ai_usage_governance_limits`) with strict RLS and zero permissive policies.
9. `supabase/migrations/008_ai_innovation_network.sql` — OPHIREUM AI Innovation Network 1.0 schema (`innovation_programs`, `innovation_funding_opportunities`, `innovation_academy_courses`, `innovation_research_projects`, `innovation_agent_executions`, `innovation_ai_systems`, etc.).
10. `supabase/migrations/009_ai_innovation_network_v2.sql` — OPHIREUM AI Innovation Network 2.0 schema (`innovation_businesses`, `innovation_governance_reviews`, `innovation_evidence_documents`, `innovation_agent_evaluations`, 9-classification funding ledger constraints).
11. `supabase/migrations/010_durable_ai_governance.sql` — Master Recovery 17.0 durable multi-replica AI cost & concurrency governance:
    - `public.ai_governance_usage_totals` (durable per-scope daily & monthly committed USD spend and token totals).
    - `public.ai_governance_reservations` (atomic concurrency & budget leases with `expires_at` recovery and actual usage reconciliation).
    - `public.ai_governance_limit_audit` (append-only administrative limit & kill-switch change ledger protected by `SECURITY DEFINER` `SET search_path = public, pg_temp` trigger blocking `UPDATE`/`DELETE`).
    - Strict RLS enabled on all 3 tables with zero `USING (true)` or `WITH CHECK (true)` policies.
12. `supabase/migrations/011_enterprise_crm_and_orchestration.sql` — Master Development 19.0 Enterprise CRM 10-Stage Sales Pipeline & Durable AI Orchestration Support:
    - `public.crm_leads` (exact 10-stage CHECK constraint: `new_lead`, `qualified`, `consultation_scheduled`, `discovery_completed`, `proposal_prepared`, `proposal_submitted`, `negotiation`, `won`, `lost`, `customer_onboarding`; qualification score `0`–`100`, owner assignment, follow-up scheduling, estimated budget PHP, division targeting, conversion linkage).
    - `public.crm_lead_activities` (append-only CRM activity & transition audit ledger protected by `SECURITY DEFINER` `SET search_path = public, pg_temp` trigger `trg_prevent_crm_activity_update` blocking `UPDATE`/`DELETE`).
    - `public.ai_workforce_job_leases` (priority, idempotency deduplication key, dependency tracking, worker heartbeat, lease expiry, cancellation & DLQ replay metadata).
    - Strict RLS enabled on all 3 tables (`service_role` policy only, zero `USING (true)` or `WITH CHECK (true)` policies).
13. `supabase/migrations/012_ai_workforce_command_center.sql` — Master Commissioning 21.0 & Autonomous AI Workforce Command Center 22.0:
    - `public.ai_agent_config_versions` (immutable versioned agent directives, model allow-lists, token caps, HITL flags, and rollback history protected by `SECURITY DEFINER` `SET search_path = public, pg_temp` append-only trigger).
    - `public.ai_workflow_definitions` (versioned visual DAG definitions with step edges, conditional branches, retry policies, and approval gates).
    - `public.ai_workflow_runs` & `public.ai_workflow_step_runs` (durable multi-agent DAG execution traces, `WAITING_FOR_APPROVAL` pauses, SHA-256 `action_hash` verification, maker-checker self-approval enforcement, cancellation, and restart recovery).
    - `public.ai_scheduled_operations` & `public.ai_schedule_run_history` (durable timezone-aware scheduler with PostgreSQL advisory lock `7567012` single-leader execution).
    - `public.ai_agent_evaluations` (formal agent schema, safety, grounding, and HITL regression scorecards).
    - `public.ai_client_workspaces` (feature-flag-gated, tenant-isolated Client AI Workspace policies and token/budget caps).
    - `public.ai_command_incidents` (containment ledger linked to global AI kill-switch toggles and incident resolution trails).
    - Strict RLS enabled on all 9 tables (`current_setting('request.jwt.claim.role', true) = 'service_role'` only; zero `USING (true)` or `WITH CHECK (true)` policies).

## Verification Status
- **Real PostgreSQL 16 (PGlite) Migration Chain `000`–`012`, Idempotency (`004`–`012`), RLS, `SECURITY DEFINER`, Maker-Checker DB Constraint, Durable AI Governance, Append-Only CRM Activity Ledger, Command Center 22.0 Tables & Logical DR Restore Drill**: `COMPLETE_VERIFIED` (`tests/postgres-migrations.test.ts`, `tests/native-postgres-integration.test.ts`, `tests/master-recovery-17.test.ts`, `tests/master-development-19.test.ts`, `tests/master-commissioning-21-22.test.ts`).
- **Complete Runtime Migration Detection (`/api/version` & `/api/ready`)**: Verifies all 13 required versions (`000`–`012`) and reports `compatible_migrations_000_to_012` when complete or `incomplete_missing_migrations_*` if any version is absent.
- **CI Live TCP PostgreSQL 16 + PostgreSQL 18 Matrix**: Configured in `.github/workflows/ci.yml` and `.github/workflows/deploy-pages.yml` (`pgvector/pgvector:pg16` + `postgres:18`); awaiting remote GitHub Actions execution.
- **Live Staging / Production Database Apply**: `BLOCKED_EXTERNAL_DEPENDENCY` / `OWNER_APPROVAL_REQUIRED` (requires live Railway PostgreSQL 18.7 access and explicit Founder & CEO release sign-off).
