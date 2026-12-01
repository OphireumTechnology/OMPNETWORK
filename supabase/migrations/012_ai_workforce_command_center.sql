-- =============================================================================
-- OPHIREUM NETWORK — MIGRATION 012: AUTONOMOUS AI WORKFORCE COMMAND CENTER 22.0
-- Strictly additive migration (preserves Migrations 000–011 verbatim).
-- Implements:
--   1. public.ai_agent_config_versions      — append-only versioned agent configs
--   2. public.ai_workflow_definitions       — versioned multi-agent DAG workflows
--   3. public.ai_workflow_runs              — durable workflow run state & approvals
--   4. public.ai_workflow_step_runs         — per-step DAG execution traces
--   5. public.ai_scheduled_operations       — timezone-aware scheduled agent jobs
--   6. public.ai_schedule_run_history       — durable schedule execution ledger
--   7. public.ai_agent_evaluations          — formal agent quality evaluation runs
--   8. public.ai_client_workspaces          — tenant-isolated client AI workspaces
--   9. public.ai_command_incidents          — AI workforce & integration incidents
--  10. Strict Row-Level Security (zero permissive USING (true) policies)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ai_agent_config_versions (
  id UUID PRIMARY KEY,
  agent_code TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  model_id TEXT NOT NULL,
  prompt_version TEXT NOT NULL DEFAULT '2.0.0',
  max_tokens INTEGER NOT NULL DEFAULT 2048 CHECK (max_tokens >= 128 AND max_tokens <= 4096),
  daily_spend_cap_usd NUMERIC(10, 4) NOT NULL DEFAULT 1.0000 CHECK (daily_spend_cap_usd >= 0),
  requires_human_approval BOOLEAN NOT NULL DEFAULT FALSE,
  allowed_tools JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT DEFAULT '',
  updated_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (agent_code, version)
);

CREATE INDEX IF NOT EXISTS idx_ai_agent_config_versions_code_ver
  ON public.ai_agent_config_versions (agent_code, version DESC);

CREATE OR REPLACE FUNCTION public.prevent_ai_agent_config_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'ai_agent_config_versions is append-only; UPDATE and DELETE are prohibited';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_ai_agent_config_update ON public.ai_agent_config_versions;
CREATE TRIGGER trg_prevent_ai_agent_config_update
  BEFORE UPDATE OR DELETE ON public.ai_agent_config_versions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_ai_agent_config_mutation();

CREATE TABLE IF NOT EXISTS public.ai_workflow_definitions (
  id UUID PRIMARY KEY,
  workflow_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'operations',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  prebuilt BOOLEAN NOT NULL DEFAULT FALSE,
  trigger_type TEXT NOT NULL DEFAULT 'manual' CHECK (trigger_type IN ('manual', 'schedule', 'event', 'api')),
  steps_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  default_budget_usd NUMERIC(10, 4) NOT NULL DEFAULT 0.5000 CHECK (default_budget_usd >= 0),
  created_by TEXT NOT NULL DEFAULT 'system',
  published_by TEXT,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_workflow_definitions_status
  ON public.ai_workflow_definitions (status, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_workflow_runs (
  id UUID PRIMARY KEY,
  workflow_id UUID NOT NULL REFERENCES public.ai_workflow_definitions(id) ON DELETE CASCADE,
  workflow_code TEXT NOT NULL,
  workflow_version INTEGER NOT NULL DEFAULT 1,
  tenant_scope TEXT NOT NULL DEFAULT 'ophireum_internal',
  requested_by TEXT NOT NULL,
  requested_by_role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'QUEUED' CHECK (
    status IN (
      'QUEUED',
      'RUNNING',
      'WAITING_FOR_APPROVAL',
      'APPROVED',
      'SUCCEEDED',
      'FAILED',
      'CANCELLED',
      'BLOCKED_EXTERNAL_DEPENDENCY',
      'DEGRADED_FALLBACK'
    )
  ),
  input_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  output_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  pending_approval_step_id TEXT,
  pending_approval_hash TEXT,
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  approval_note TEXT,
  cancelled_by TEXT,
  cancel_reason TEXT,
  total_estimated_cost_usd NUMERIC(10, 6) NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_workflow_runs_status_updated
  ON public.ai_workflow_runs (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_workflow_runs_tenant
  ON public.ai_workflow_runs (tenant_scope, started_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_workflow_step_runs (
  id UUID PRIMARY KEY,
  run_id UUID NOT NULL REFERENCES public.ai_workflow_runs(id) ON DELETE CASCADE,
  step_id TEXT NOT NULL,
  step_order INTEGER NOT NULL DEFAULT 0,
  step_type TEXT NOT NULL CHECK (
    step_type IN ('agent_task', 'human_approval', 'condition', 'delay', 'webhook_event', 'data_action')
  ),
  agent_code TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (
    status IN ('PENDING', 'RUNNING', 'WAITING_FOR_APPROVAL', 'SUCCEEDED', 'FAILED', 'SKIPPED', 'CANCELLED')
  ),
  input_summary TEXT DEFAULT '',
  output_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  provider_classification TEXT DEFAULT 'NOT_APPLICABLE',
  action_hash TEXT,
  error_message TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  UNIQUE (run_id, step_id)
);

CREATE INDEX IF NOT EXISTS idx_ai_workflow_step_runs_run
  ON public.ai_workflow_step_runs (run_id, step_order ASC);

CREATE TABLE IF NOT EXISTS public.ai_scheduled_operations (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  workflow_code TEXT NOT NULL,
  tenant_scope TEXT NOT NULL DEFAULT 'ophireum_internal',
  cron_expression TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Manila',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'cancelled')),
  max_overlapping INTEGER NOT NULL DEFAULT 1 CHECK (max_overlapping >= 1 AND max_overlapping <= 5),
  input_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  next_run_at TIMESTAMPTZ NOT NULL,
  last_run_at TIMESTAMPTZ,
  last_run_id UUID,
  last_status TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_scheduled_operations_due
  ON public.ai_scheduled_operations (status, next_run_at ASC);

CREATE TABLE IF NOT EXISTS public.ai_schedule_run_history (
  id UUID PRIMARY KEY,
  schedule_id UUID NOT NULL REFERENCES public.ai_scheduled_operations(id) ON DELETE CASCADE,
  workflow_run_id UUID,
  scheduled_for TIMESTAMPTZ NOT NULL,
  triggered_by TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('triggered', 'skipped_overlap', 'skipped_budget', 'failed')),
  detail TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (schedule_id, scheduled_for)
);

CREATE TABLE IF NOT EXISTS public.ai_agent_evaluations (
  id UUID PRIMARY KEY,
  agent_code TEXT NOT NULL,
  agent_version TEXT NOT NULL DEFAULT '2.0.0',
  model_id TEXT NOT NULL,
  prompt_version TEXT NOT NULL DEFAULT '2.0.0',
  commit_sha TEXT NOT NULL DEFAULT 'local-dev',
  dataset_name TEXT NOT NULL,
  dataset_version TEXT NOT NULL DEFAULT '1.0.0',
  total_cases INTEGER NOT NULL DEFAULT 0 CHECK (total_cases >= 0),
  passed_cases INTEGER NOT NULL DEFAULT 0 CHECK (passed_cases >= 0),
  schema_conformance_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
  injection_resistance_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
  unsupported_claim_guard_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
  avg_latency_ms INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(10, 6) NOT NULL DEFAULT 0,
  overall_status TEXT NOT NULL CHECK (overall_status IN ('PASSED', 'FAILED', 'DEGRADED_SIMULATION')),
  provider_classification TEXT NOT NULL DEFAULT 'DEVELOPMENT_SIMULATION',
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  executed_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_agent_evaluations_agent_created
  ON public.ai_agent_evaluations (agent_code, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_client_workspaces (
  id UUID PRIMARY KEY,
  tenant_scope TEXT NOT NULL UNIQUE,
  organization_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'archived')),
  allowed_agent_codes JSONB NOT NULL DEFAULT '["A01","A04","A05","A07"]'::jsonb,
  monthly_budget_usd NUMERIC(10, 2) NOT NULL DEFAULT 5.00 CHECK (monthly_budget_usd >= 0),
  monthly_spend_usd NUMERIC(10, 4) NOT NULL DEFAULT 0.0000 CHECK (monthly_spend_usd >= 0),
  max_requests_per_day INTEGER NOT NULL DEFAULT 100 CHECK (max_requests_per_day >= 1),
  knowledge_namespace TEXT NOT NULL,
  assigned_owner TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.ai_command_incidents (
  id UUID PRIMARY KEY,
  incident_code TEXT NOT NULL UNIQUE,
  severity TEXT NOT NULL CHECK (severity IN ('P0', 'P1', 'P2', 'P3')),
  category TEXT NOT NULL DEFAULT 'ai_governance',
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  affected_agent_code TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'mitigated', 'resolved')),
  kill_switch_activated BOOLEAN NOT NULL DEFAULT FALSE,
  created_by TEXT NOT NULL,
  resolved_by TEXT,
  resolution_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ai_command_incidents_status
  ON public.ai_command_incidents (status, severity, created_at DESC);

-- Enable Strict Row-Level Security on all Migration 012 tables (zero USING (true) policies)
ALTER TABLE public.ai_agent_config_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_workflow_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_workflow_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_workflow_step_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_scheduled_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_schedule_run_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_agent_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_client_workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_command_incidents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_agent_config_versions_service_only ON public.ai_agent_config_versions;
CREATE POLICY ai_agent_config_versions_service_only ON public.ai_agent_config_versions
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS ai_workflow_definitions_service_only ON public.ai_workflow_definitions;
CREATE POLICY ai_workflow_definitions_service_only ON public.ai_workflow_definitions
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS ai_workflow_runs_service_only ON public.ai_workflow_runs;
CREATE POLICY ai_workflow_runs_service_only ON public.ai_workflow_runs
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS ai_workflow_step_runs_service_only ON public.ai_workflow_step_runs;
CREATE POLICY ai_workflow_step_runs_service_only ON public.ai_workflow_step_runs
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS ai_scheduled_operations_service_only ON public.ai_scheduled_operations;
CREATE POLICY ai_scheduled_operations_service_only ON public.ai_scheduled_operations
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS ai_schedule_run_history_service_only ON public.ai_schedule_run_history;
CREATE POLICY ai_schedule_run_history_service_only ON public.ai_schedule_run_history
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS ai_agent_evaluations_service_only ON public.ai_agent_evaluations;
CREATE POLICY ai_agent_evaluations_service_only ON public.ai_agent_evaluations
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS ai_client_workspaces_service_only ON public.ai_client_workspaces;
CREATE POLICY ai_client_workspaces_service_only ON public.ai_client_workspaces
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS ai_command_incidents_service_only ON public.ai_command_incidents;
CREATE POLICY ai_command_incidents_service_only ON public.ai_command_incidents
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');
