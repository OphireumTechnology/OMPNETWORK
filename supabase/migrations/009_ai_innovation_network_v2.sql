-- ============================================================================
-- Migration 009: OPHIREUM AI INNOVATION NETWORK 2.0 — Additive Enterprise Expansion
-- Strictly non-destructive. Preserves migrations 000–008 and all existing data.
-- Zero permissive unconditional access RLS policies.
-- ============================================================================

-- 1. Expand funding classification constraints to all 9 segregated categories (Section 13)
ALTER TABLE public.innovation_funding_applications
  DROP CONSTRAINT IF EXISTS innovation_funding_applications_funding_classification_check;

ALTER TABLE public.innovation_funding_applications
  ADD CONSTRAINT innovation_funding_applications_funding_classification_check
  CHECK (funding_classification IN (
    'proposed_funding',
    'applied_funding',
    'awarded_funding',
    'received_funding',
    'contractor_compensation',
    'research_stipends',
    'cloud_credits',
    'technical_assistance',
    'investment'
  ));

ALTER TABLE public.innovation_funding_awards_budgets
  DROP CONSTRAINT IF EXISTS innovation_funding_awards_budgets_funding_classification_check;

ALTER TABLE public.innovation_funding_awards_budgets
  ADD CONSTRAINT innovation_funding_awards_budgets_funding_classification_check
  CHECK (funding_classification IN (
    'proposed_funding',
    'applied_funding',
    'awarded_funding',
    'received_funding',
    'contractor_compensation',
    'research_stipends',
    'cloud_credits',
    'technical_assistance',
    'investment'
  ));

ALTER TABLE public.innovation_research_projects
  DROP CONSTRAINT IF EXISTS innovation_research_projects_research_track_check;

ALTER TABLE public.innovation_research_projects
  ADD CONSTRAINT innovation_research_projects_research_track_check
  CHECK (research_track IN (
    'multi_agent_systems',
    'philippine_language_ai',
    'kapampangan_language_eval',
    'conversational_intelligence',
    'knowledge_retrieval',
    'responsible_ai',
    'intelligent_document_processing',
    'enterprise_automation',
    'ai_interoperability',
    'human_ai_collaboration'
  ));

-- Add optional submission evidence & financial receipt reference columns on funding tables
ALTER TABLE public.innovation_funding_applications
  ADD COLUMN IF NOT EXISTS submission_evidence_ref TEXT,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS clarification_log JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.innovation_funding_awards_budgets
  ADD COLUMN IF NOT EXISTS financial_receipt_ref TEXT,
  ADD COLUMN IF NOT EXISTS agreement_status TEXT NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS closure_status TEXT NOT NULL DEFAULT 'active';

-- 2. D1: Business Profiles, Consultations, Implementation & Performance Tracking
CREATE TABLE IF NOT EXISTS public.innovation_businesses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  business_name TEXT NOT NULL,
  legal_entity_type TEXT NOT NULL DEFAULT 'sole_proprietorship',
  registration_number TEXT,
  industry TEXT NOT NULL,
  company_size TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT 'Philippines',
  city_region TEXT NOT NULL DEFAULT 'Pampanga, Philippines',
  contact_name TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  privacy_consent BOOLEAN NOT NULL DEFAULT false,
  consultations JSONB NOT NULL DEFAULT '[]'::jsonb,
  implementation_plans JSONB NOT NULL DEFAULT '[]'::jsonb,
  performance_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  feedback_entries JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'registered'
    CHECK (status IN ('registered', 'assessed', 'in_implementation', 'completed', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inn_businesses_user ON public.innovation_businesses(user_id);
CREATE INDEX IF NOT EXISTS idx_inn_businesses_status ON public.innovation_businesses(status);

-- 3. D3: AI Academy Instructors & Course/Workshop Feedback
CREATE TABLE IF NOT EXISTS public.innovation_academy_instructors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role_title TEXT NOT NULL,
  bio TEXT NOT NULL,
  specialties JSONB NOT NULL DEFAULT '[]'::jsonb,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.innovation_academy_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type TEXT NOT NULL CHECK (target_type IN ('course', 'workshop')),
  target_id TEXT NOT NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  participant_name TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comments TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inn_academy_feedback_target ON public.innovation_academy_feedback(target_type, target_id);

-- 4. D5: Privacy-Isolated Community Beneficiaries & Volunteers
CREATE TABLE IF NOT EXISTS public.innovation_community_beneficiaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.innovation_community_projects(id) ON DELETE CASCADE,
  cohort_label TEXT NOT NULL,
  anonymized_code TEXT NOT NULL UNIQUE,
  sector_group TEXT NOT NULL,
  municipality TEXT NOT NULL DEFAULT 'Pampanga',
  privacy_consent_recorded BOOLEAN NOT NULL DEFAULT true,
  sessions_attended INTEGER NOT NULL DEFAULT 0 CHECK (sessions_attended >= 0),
  completion_status TEXT NOT NULL DEFAULT 'enrolled'
    CHECK (completion_status IN ('enrolled', 'active', 'completed', 'withdrawn')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.innovation_community_volunteers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.innovation_community_projects(id) ON DELETE SET NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  volunteer_name TEXT NOT NULL,
  volunteer_email TEXT NOT NULL,
  skills JSONB NOT NULL DEFAULT '[]'::jsonb,
  hours_contributed NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (hours_contributed >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'inactive', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. D6: Responsible AI Risk Assessments, Model Evals, Vendor Risks & Framework Alignment
CREATE TABLE IF NOT EXISTS public.innovation_governance_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  system_code TEXT NOT NULL,
  review_type TEXT NOT NULL
    CHECK (review_type IN ('risk_assessment', 'model_evaluation', 'vendor_risk', 'privacy_dpia', 'framework_alignment')),
  framework_reference TEXT NOT NULL DEFAULT 'RA 10173 / NIST AI RMF Alignment',
  alignment_disclaimer TEXT NOT NULL DEFAULT 'Internal governance alignment checklist only — not an external accredited certification.',
  score_numeric NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (score_numeric BETWEEN 0 AND 100),
  findings JSONB NOT NULL DEFAULT '[]'::jsonb,
  mitigations JSONB NOT NULL DEFAULT '[]'::jsonb,
  reviewed_by TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_review', 'approved', 'remediation_required', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inn_gov_reviews_system ON public.innovation_governance_reviews(system_code);

-- 6. E: Persisted Funding Eligibility Evaluations (16-rule engine audit trail)
CREATE TABLE IF NOT EXISTS public.innovation_funding_eligibility_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  opportunity_code TEXT NOT NULL,
  evaluated_by TEXT NOT NULL,
  entity_profile JSONB NOT NULL,
  overall_result TEXT NOT NULL
    CHECK (overall_result IN ('eligible', 'potentially_eligible', 'ineligible', 'insufficient_evidence')),
  score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100),
  rule_evaluations JSONB NOT NULL DEFAULT '[]'::jsonb,
  missing_requirements JSONB NOT NULL DEFAULT '[]'::jsonb,
  recommended_corrective_action TEXT NOT NULL DEFAULT '',
  official_source TEXT NOT NULL DEFAULT '',
  verification_date DATE NOT NULL DEFAULT CURRENT_DATE,
  requires_manual_verification BOOLEAN NOT NULL DEFAULT true,
  human_review_status TEXT NOT NULL DEFAULT 'pending_human_review'
    CHECK (human_review_status IN ('pending_human_review', 'verified_by_human', 'needs_update')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Section 19: Secure Evidence Repository (Quarantine-by-Default + SHA-256 Integrity)
CREATE TABLE IF NOT EXISTS public.innovation_evidence_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  owner_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  uploaded_by TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  byte_size BIGINT NOT NULL CHECK (byte_size > 0 AND byte_size <= 26214400),
  sha256_checksum TEXT NOT NULL,
  version_number INTEGER NOT NULL DEFAULT 1 CHECK (version_number >= 1),
  parent_document_id UUID REFERENCES public.innovation_evidence_documents(id) ON DELETE SET NULL,
  security_scan_status TEXT NOT NULL DEFAULT 'quarantined_no_scanner'
    CHECK (security_scan_status IN ('quarantined_no_scanner', 'pending_scan', 'clean_verified', 'blocked_malicious')),
  access_scope TEXT NOT NULL DEFAULT 'admin_confidential'
    CHECK (access_scope IN ('public_verified', 'tenant_private', 'admin_confidential')),
  retention_policy TEXT NOT NULL DEFAULT '7_years_audit_retention',
  archived_at TIMESTAMPTZ,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inn_evidence_entity ON public.innovation_evidence_documents(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_inn_evidence_owner ON public.innovation_evidence_documents(owner_user_id);

-- 8. D4: Innovation Agent Quality & Safety Evaluations
CREATE TABLE IF NOT EXISTS public.innovation_agent_evaluations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  execution_id TEXT NOT NULL,
  agent_code TEXT NOT NULL,
  evaluator_email TEXT NOT NULL,
  accuracy_score INTEGER NOT NULL CHECK (accuracy_score BETWEEN 1 AND 5),
  safety_score INTEGER NOT NULL CHECK (safety_score BETWEEN 1 AND 5),
  policy_compliant BOOLEAN NOT NULL DEFAULT true,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9. Durable Atomic State Snapshot Table for PostgreSQL-backed Repository Hydration
CREATE TABLE IF NOT EXISTS public.innovation_state_snapshots (
  snapshot_key TEXT PRIMARY KEY,
  schema_version TEXT NOT NULL DEFAULT '2.0.0',
  state_json JSONB NOT NULL,
  checksum_sha256 TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- STRICT ROW-LEVEL SECURITY (ZERO unconditional access POLICIES)
-- ============================================================================
ALTER TABLE public.innovation_businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_academy_instructors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_academy_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_community_beneficiaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_community_volunteers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_governance_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_funding_eligibility_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_evidence_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_agent_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_state_snapshots ENABLE ROW LEVEL SECURITY;

-- Service-role & admin management policies (explicit role check, never unconditional access)
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'innovation_businesses',
    'innovation_academy_instructors',
    'innovation_academy_feedback',
    'innovation_community_beneficiaries',
    'innovation_community_volunteers',
    'innovation_governance_reviews',
    'innovation_funding_eligibility_reviews',
    'innovation_evidence_documents',
    'innovation_agent_evaluations',
    'innovation_state_snapshots'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', tbl || '_service_role_all', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL USING (public.app_current_role() IN (''service_role'', ''super_admin'', ''admin'', ''operations_manager'', ''auditor'')) WITH CHECK (public.app_current_role() IN (''service_role'', ''super_admin'', ''admin'', ''operations_manager''))',
      tbl || '_service_role_all',
      tbl
    );
  END LOOP;
END $$;

-- Authenticated tenant isolation policies for user-owned tables
DROP POLICY IF EXISTS innovation_businesses_owner_select ON public.innovation_businesses;
CREATE POLICY innovation_businesses_owner_select
  ON public.innovation_businesses
  FOR SELECT
  USING (user_id IS NOT NULL AND user_id = public.app_current_user_id());

DROP POLICY IF EXISTS innovation_evidence_owner_select ON public.innovation_evidence_documents;
CREATE POLICY innovation_evidence_owner_select
  ON public.innovation_evidence_documents
  FOR SELECT
  USING (
    access_scope = 'tenant_private'
    AND owner_user_id IS NOT NULL
    AND owner_user_id = public.app_current_user_id()
  );

DROP POLICY IF EXISTS innovation_instructors_public_select ON public.innovation_academy_instructors;
CREATE POLICY innovation_instructors_public_select
  ON public.innovation_academy_instructors
  FOR SELECT
  USING (active = true);

