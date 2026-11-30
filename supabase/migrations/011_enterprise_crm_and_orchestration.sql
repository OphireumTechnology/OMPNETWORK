-- =============================================================================
-- OPHIREUM NETWORK — MIGRATION 011: ENTERPRISE CRM PIPELINE & AI JOB LEASES
-- Strictly additive migration (preserves Migrations 000-010 verbatim).
-- Implements:
--   1. public.crm_leads — 10-stage enterprise sales pipeline with CHECK constraints
--   2. public.crm_lead_activities — append-only contact & sales activity ledger
--   3. public.ai_workforce_job_leases — durable multi-replica AI job queue/leases
--   4. Strict Row-Level Security (zero permissive USING (true) policies)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.crm_leads (
  id UUID PRIMARY KEY,
  lead_reference TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT DEFAULT '',
  organization_name TEXT DEFAULT '',
  source TEXT NOT NULL DEFAULT 'website',
  service_division TEXT DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'new_lead' CHECK (
    stage IN (
      'new_lead',
      'qualified',
      'consultation_scheduled',
      'discovery_completed',
      'proposal_prepared',
      'proposal_submitted',
      'negotiation',
      'won',
      'lost',
      'customer_onboarding'
    )
  ),
  qualification_score INTEGER NOT NULL DEFAULT 0 CHECK (qualification_score >= 0 AND qualification_score <= 100),
  estimated_value_usd_minor BIGINT NOT NULL DEFAULT 0 CHECK (estimated_value_usd_minor >= 0),
  assigned_owner TEXT DEFAULT '',
  next_follow_up_at TIMESTAMPTZ,
  linked_inquiry_id TEXT,
  linked_customer_id TEXT,
  linked_order_id TEXT,
  notes TEXT DEFAULT '',
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crm_leads_stage_updated ON public.crm_leads (stage, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_leads_owner ON public.crm_leads (assigned_owner);
CREATE INDEX IF NOT EXISTS idx_crm_leads_email ON public.crm_leads (LOWER(email));

CREATE TABLE IF NOT EXISTS public.crm_lead_activities (
  id UUID PRIMARY KEY,
  lead_id UUID NOT NULL REFERENCES public.crm_leads(id) ON DELETE CASCADE,
  activity_type TEXT NOT NULL CHECK (
    activity_type IN (
      'lead_created',
      'stage_transition',
      'call_logged',
      'email_logged',
      'consultation_logged',
      'proposal_logged',
      'follow_up_scheduled',
      'note',
      'ai_agent_recommendation'
    )
  ),
  summary TEXT NOT NULL,
  actor TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crm_lead_activities_lead_created
  ON public.crm_lead_activities (lead_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_crm_activity_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'crm_lead_activities is append-only; UPDATE and DELETE are prohibited';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_crm_activity_update ON public.crm_lead_activities;
CREATE TRIGGER trg_prevent_crm_activity_update
  BEFORE UPDATE OR DELETE ON public.crm_lead_activities
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_crm_activity_mutation();

CREATE TABLE IF NOT EXISTS public.ai_workforce_job_leases (
  id UUID PRIMARY KEY,
  execution_id UUID NOT NULL,
  agent_code TEXT NOT NULL,
  tenant_scope TEXT NOT NULL DEFAULT 'ophireum_internal',
  actor TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  prompt TEXT NOT NULL,
  context_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  action_hash TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'critical')),
  idempotency_key TEXT UNIQUE,
  depends_on_job_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  execution_state TEXT NOT NULL DEFAULT 'QUEUED' CHECK (
    execution_state IN (
      'QUEUED',
      'RUNNING',
      'WAITING_FOR_APPROVAL',
      'APPROVED',
      'SUCCEEDED',
      'FAILED',
      'RETRY_SCHEDULED',
      'CANCELLED',
      'BLOCKED_EXTERNAL_DEPENDENCY',
      'DEGRADED_FALLBACK'
    )
  ),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts >= 1 AND max_attempts <= 10),
  worker_id TEXT,
  lease_expires_at TIMESTAMPTZ,
  heartbeat_at TIMESTAMPTZ,
  next_run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_error TEXT,
  result_execution_id UUID,
  cancelled_at TIMESTAMPTZ,
  cancelled_by TEXT,
  cancel_reason TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_workforce_job_leases_claimable
  ON public.ai_workforce_job_leases (execution_state, next_run_at ASC);

ALTER TABLE public.crm_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_lead_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_workforce_job_leases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_leads_service_only ON public.crm_leads;
CREATE POLICY crm_leads_service_only ON public.crm_leads
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS crm_lead_activities_service_only ON public.crm_lead_activities;
CREATE POLICY crm_lead_activities_service_only ON public.crm_lead_activities
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS ai_workforce_job_leases_service_only ON public.ai_workforce_job_leases;
CREATE POLICY ai_workforce_job_leases_service_only ON public.ai_workforce_job_leases
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');
