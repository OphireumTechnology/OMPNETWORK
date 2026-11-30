-- ============================================================================
-- OPHIREUM NETWORK (OMPNETWORK)
-- Migration 010: Durable Multi-Replica AI Provider Governance & Cost Control
-- Append-only migration — preserves Migrations 000 through 009 untouched.
--
-- Replaces process-local in-memory AI budget/concurrency maps with PostgreSQL
-- transactional reservation, actual-usage reconciliation, expired-lease
-- recovery, multi-replica kill-switch enforcement, and append-only limit audit.
-- ============================================================================

-- 1. Durable Daily & Monthly Usage Totals (per scope_key: global, agent code, tenant:*)
CREATE TABLE IF NOT EXISTS public.ai_governance_usage_totals (
  scope_key TEXT NOT NULL,
  period_type TEXT NOT NULL CHECK (period_type IN ('daily', 'monthly')),
  period_key TEXT NOT NULL,
  spent_usd NUMERIC(14, 6) NOT NULL DEFAULT 0 CHECK (spent_usd >= 0),
  total_tokens BIGINT NOT NULL DEFAULT 0 CHECK (total_tokens >= 0),
  request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (scope_key, period_type, period_key)
);

CREATE INDEX IF NOT EXISTS idx_ai_gov_usage_period
  ON public.ai_governance_usage_totals (period_type, period_key);

-- 2. Atomic Multi-Replica Budget & Concurrency Reservation Ledger
CREATE TABLE IF NOT EXISTS public.ai_governance_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_keys TEXT[] NOT NULL,
  agent_code TEXT,
  tenant_key TEXT,
  replica_id TEXT NOT NULL DEFAULT 'default',
  estimated_tokens INTEGER NOT NULL DEFAULT 0 CHECK (estimated_tokens >= 0),
  reserved_usd NUMERIC(14, 6) NOT NULL DEFAULT 0 CHECK (reserved_usd >= 0),
  actual_usd NUMERIC(14, 6) CHECK (actual_usd IS NULL OR actual_usd >= 0),
  actual_tokens INTEGER CHECK (actual_tokens IS NULL OR actual_tokens >= 0),
  status TEXT NOT NULL DEFAULT 'reserved'
    CHECK (status IN ('reserved', 'committed', 'released', 'expired')),
  release_reason TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finalized_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ai_gov_reservations_active
  ON public.ai_governance_reservations (status, expires_at)
  WHERE status = 'reserved';

CREATE INDEX IF NOT EXISTS idx_ai_gov_reservations_created
  ON public.ai_governance_reservations (created_at DESC);

-- 3. Append-Only Administrative Governance Limit & Emergency-Suspension Audit Log
CREATE TABLE IF NOT EXISTS public.ai_governance_limit_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_key TEXT NOT NULL,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('global', 'agent', 'tenant')),
  previous_config JSONB,
  new_config JSONB NOT NULL,
  changed_by TEXT NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_gov_limit_audit_scope
  ON public.ai_governance_limit_audit (scope_key, created_at DESC);

-- Append-only immutability guard (blocks UPDATE and DELETE on governance audit rows)
CREATE OR REPLACE FUNCTION public.prevent_ai_governance_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'ai_governance_limit_audit is append-only; UPDATE and DELETE are prohibited.';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_ai_governance_audit_mutation() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_ai_governance_limit_audit_immutable ON public.ai_governance_limit_audit;
CREATE TRIGGER trg_ai_governance_limit_audit_immutable
  BEFORE UPDATE OR DELETE ON public.ai_governance_limit_audit
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_ai_governance_audit_mutation();

-- 4. Strict Row-Level Security (zero permissive wildcard policies)
ALTER TABLE public.ai_governance_usage_totals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_governance_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_governance_limit_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_gov_usage_admin_select ON public.ai_governance_usage_totals;
CREATE POLICY ai_gov_usage_admin_select
  ON public.ai_governance_usage_totals FOR SELECT
  USING (public.app_current_role() IN ('super_admin', 'admin', 'operations_manager', 'finance_officer', 'auditor'));

DROP POLICY IF EXISTS ai_gov_usage_admin_write ON public.ai_governance_usage_totals;
CREATE POLICY ai_gov_usage_admin_write
  ON public.ai_governance_usage_totals FOR INSERT
  WITH CHECK (public.app_current_role() IN ('super_admin', 'admin', 'operations_manager'));

DROP POLICY IF EXISTS ai_gov_usage_admin_update ON public.ai_governance_usage_totals;
CREATE POLICY ai_gov_usage_admin_update
  ON public.ai_governance_usage_totals FOR UPDATE
  USING (public.app_current_role() IN ('super_admin', 'admin', 'operations_manager'))
  WITH CHECK (public.app_current_role() IN ('super_admin', 'admin', 'operations_manager'));

DROP POLICY IF EXISTS ai_gov_reservations_admin_all ON public.ai_governance_reservations;
CREATE POLICY ai_gov_reservations_admin_all
  ON public.ai_governance_reservations FOR ALL
  USING (public.app_current_role() IN ('super_admin', 'admin', 'operations_manager', 'auditor'))
  WITH CHECK (public.app_current_role() IN ('super_admin', 'admin', 'operations_manager'));

DROP POLICY IF EXISTS ai_gov_limit_audit_admin_select ON public.ai_governance_limit_audit;
CREATE POLICY ai_gov_limit_audit_admin_select
  ON public.ai_governance_limit_audit FOR SELECT
  USING (public.app_current_role() IN ('super_admin', 'admin', 'operations_manager', 'auditor'));

DROP POLICY IF EXISTS ai_gov_limit_audit_admin_insert ON public.ai_governance_limit_audit;
CREATE POLICY ai_gov_limit_audit_admin_insert
  ON public.ai_governance_limit_audit FOR INSERT
  WITH CHECK (public.app_current_role() IN ('super_admin', 'admin', 'operations_manager'));
