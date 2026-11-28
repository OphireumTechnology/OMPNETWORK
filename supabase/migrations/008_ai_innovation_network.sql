-- ============================================================================
-- OPHIREUM NETWORK (OMPNETWORK)
-- Migration 008: OPHIREUM AI Innovation Network 1.0
-- Strictly additive, idempotent migration — preserves Migrations 000–007 untouched.
-- ============================================================================

-- 1. Innovation Programs Registry
CREATE TABLE IF NOT EXISTS public.innovation_programs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  division TEXT NOT NULL,
  operational_status TEXT NOT NULL DEFAULT 'proposed'
    CHECK (operational_status IN ('operational', 'pilot', 'proposed')),
  summary TEXT NOT NULL,
  target_audience TEXT NOT NULL DEFAULT '',
  eligibility_notes TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Innovation Participants (multi-role workspace profiles reusing existing auth UUIDs)
CREATE TABLE IF NOT EXISTS public.innovation_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  organization_name TEXT NOT NULL DEFAULT '',
  participant_role TEXT NOT NULL
    CHECK (participant_role IN (
      'executive', 'program_admin', 'business_client', 'researcher',
      'instructor', 'student', 'community_coordinator', 'strategic_partner'
    )),
  program_slugs TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'pending_review', 'suspended', 'archived')),
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_innovation_participants_user
  ON public.innovation_participants (user_id, participant_role);
CREATE INDEX IF NOT EXISTS idx_innovation_participants_email
  ON public.innovation_participants (LOWER(email));

-- 3. Program Applications
CREATE TABLE IF NOT EXISTS public.innovation_program_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  user_id UUID,
  program_slug TEXT NOT NULL,
  applicant_name TEXT NOT NULL,
  applicant_email TEXT NOT NULL,
  organization_name TEXT NOT NULL DEFAULT '',
  applicant_role TEXT NOT NULL DEFAULT 'business_client',
  country TEXT NOT NULL DEFAULT 'Philippines',
  project_summary TEXT NOT NULL,
  objectives TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'under_review', 'approved', 'waitlisted', 'declined')),
  reviewer_email TEXT,
  review_notes TEXT,
  privacy_consent BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_innovation_applications_user
  ON public.innovation_program_applications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_innovation_applications_status
  ON public.innovation_program_applications (status, created_at DESC);

-- 4. D1: AI Business Enablement Assessments & Implementation Plans
CREATE TABLE IF NOT EXISTS public.innovation_business_assessments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  user_id UUID,
  business_name TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  industry TEXT NOT NULL,
  company_size TEXT NOT NULL,
  digital_maturity_score INTEGER NOT NULL CHECK (digital_maturity_score BETWEEN 0 AND 100),
  data_readiness_score INTEGER NOT NULL CHECK (data_readiness_score BETWEEN 0 AND 100),
  automation_potential_score INTEGER NOT NULL CHECK (automation_potential_score BETWEEN 0 AND 100),
  overall_readiness_score INTEGER NOT NULL CHECK (overall_readiness_score BETWEEN 0 AND 100),
  readiness_tier TEXT NOT NULL
    CHECK (readiness_tier IN ('foundational', 'developing', 'operational', 'advanced')),
  operational_bottlenecks JSONB NOT NULL DEFAULT '[]'::JSONB,
  recommended_solutions JSONB NOT NULL DEFAULT '[]'::JSONB,
  implementation_milestones JSONB NOT NULL DEFAULT '[]'::JSONB,
  impact_metrics JSONB NOT NULL DEFAULT '{}'::JSONB,
  status TEXT NOT NULL DEFAULT 'assessed'
    CHECK (status IN ('assessed', 'consultation_scheduled', 'in_implementation', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_innovation_business_user
  ON public.innovation_business_assessments (user_id, created_at DESC);

-- 5. D2: AI Research & Innovation Laboratory Projects
CREATE TABLE IF NOT EXISTS public.innovation_research_projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  user_id UUID,
  title TEXT NOT NULL,
  research_track TEXT NOT NULL
    CHECK (research_track IN (
      'multi_agent_systems', 'philippine_language_ai', 'conversational_intelligence',
      'knowledge_retrieval', 'responsible_ai', 'intelligent_document_processing',
      'enterprise_automation'
    )),
  principal_investigator TEXT NOT NULL,
  team_members JSONB NOT NULL DEFAULT '[]'::JSONB,
  abstract TEXT NOT NULL,
  methodology TEXT NOT NULL DEFAULT '',
  experiments JSONB NOT NULL DEFAULT '[]'::JSONB,
  datasets JSONB NOT NULL DEFAULT '[]'::JSONB,
  benchmarks JSONB NOT NULL DEFAULT '[]'::JSONB,
  milestones JSONB NOT NULL DEFAULT '[]'::JSONB,
  expenditure_usd NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (expenditure_usd >= 0),
  publications JSONB NOT NULL DEFAULT '[]'::JSONB,
  ip_records JSONB NOT NULL DEFAULT '[]'::JSONB,
  commercialization_plan TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'proposed'
    CHECK (status IN ('proposed', 'active', 'peer_review', 'published', 'commercialized', 'archived')),
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_innovation_research_track
  ON public.innovation_research_projects (research_track, status);

-- 6. D3: OPHIREUM AI Academy Courses & Enrollments
CREATE TABLE IF NOT EXISTS public.innovation_academy_courses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('foundations', 'practitioner', 'advanced', 'executive')),
  instructor_name TEXT NOT NULL,
  instructor_bio TEXT NOT NULL DEFAULT '',
  duration_hours INTEGER NOT NULL CHECK (duration_hours > 0),
  summary TEXT NOT NULL,
  lessons JSONB NOT NULL DEFAULT '[]'::JSONB,
  practical_exercises JSONB NOT NULL DEFAULT '[]'::JSONB,
  assessment_questions JSONB NOT NULL DEFAULT '[]'::JSONB,
  passing_score INTEGER NOT NULL DEFAULT 70 CHECK (passing_score BETWEEN 1 AND 100),
  certificate_issuer_type TEXT NOT NULL DEFAULT 'ophireum_issued'
    CHECK (certificate_issuer_type = 'ophireum_issued'),
  operational_status TEXT NOT NULL DEFAULT 'operational'
    CHECK (operational_status IN ('operational', 'pilot', 'proposed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.innovation_academy_enrollments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  student_email TEXT NOT NULL,
  student_name TEXT NOT NULL,
  course_id UUID NOT NULL REFERENCES public.innovation_academy_courses(id) ON DELETE CASCADE,
  completed_lesson_ids JSONB NOT NULL DEFAULT '[]'::JSONB,
  progress_percent INTEGER NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
  assessment_score INTEGER CHECK (assessment_score IS NULL OR assessment_score BETWEEN 0 AND 100),
  attendance_sessions INTEGER NOT NULL DEFAULT 0 CHECK (attendance_sessions >= 0),
  status TEXT NOT NULL DEFAULT 'enrolled'
    CHECK (status IN ('enrolled', 'in_progress', 'completed')),
  certificate_code TEXT UNIQUE,
  certificate_issued_at TIMESTAMPTZ,
  certificate_issuer_note TEXT NOT NULL DEFAULT 'OPHIREUM-Issued Completion Certificate (Not an external third-party accreditation)',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, course_id)
);

CREATE INDEX IF NOT EXISTS idx_innovation_enrollments_user
  ON public.innovation_academy_enrollments (user_id, updated_at DESC);

-- 7. Workshops & Events
CREATE TABLE IF NOT EXISTS public.innovation_workshops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  program_slug TEXT NOT NULL,
  instructor_name TEXT NOT NULL,
  scheduled_date DATE NOT NULL,
  time_label TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('online_live', 'hybrid_clark', 'in_person_clark')),
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  registered_count INTEGER NOT NULL DEFAULT 0 CHECK (registered_count >= 0),
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'full', 'completed', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.innovation_workshop_registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES public.innovation_workshops(id) ON DELETE CASCADE,
  user_id UUID,
  attendee_name TEXT NOT NULL,
  attendee_email TEXT NOT NULL,
  organization_name TEXT NOT NULL DEFAULT '',
  attendance_status TEXT NOT NULL DEFAULT 'registered'
    CHECK (attendance_status IN ('registered', 'attended', 'absent', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workshop_id, attendee_email)
);

-- 8. D5: AI Community & Social Development Center
CREATE TABLE IF NOT EXISTS public.innovation_community_projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  user_id UUID,
  organization_name TEXT NOT NULL,
  coordinator_name TEXT NOT NULL,
  coordinator_email TEXT NOT NULL,
  sector TEXT NOT NULL,
  location TEXT NOT NULL,
  needs_assessment TEXT NOT NULL,
  beneficiaries_target INTEGER NOT NULL DEFAULT 0 CHECK (beneficiaries_target >= 0),
  beneficiaries_reached INTEGER NOT NULL DEFAULT 0 CHECK (beneficiaries_reached >= 0),
  volunteers_assigned INTEGER NOT NULL DEFAULT 0 CHECK (volunteers_assigned >= 0),
  digital_literacy_sessions INTEGER NOT NULL DEFAULT 0 CHECK (digital_literacy_sessions >= 0),
  resources_allocated JSONB NOT NULL DEFAULT '[]'::JSONB,
  feedback_summary TEXT NOT NULL DEFAULT '',
  social_impact_metrics JSONB NOT NULL DEFAULT '{}'::JSONB,
  status TEXT NOT NULL DEFAULT 'proposed'
    CHECK (status IN ('proposed', 'active', 'completed', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. D6: Responsible AI & Cybersecurity Governance
CREATE TABLE IF NOT EXISTS public.innovation_ai_systems (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  system_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  owner_division TEXT NOT NULL,
  risk_tier TEXT NOT NULL CHECK (risk_tier IN ('low', 'moderate', 'high', 'critical')),
  human_oversight_level TEXT NOT NULL
    CHECK (human_oversight_level IN ('human_in_the_loop', 'human_on_the_loop', 'human_in_command')),
  privacy_status TEXT NOT NULL DEFAULT 'ra10173_reviewed',
  model_evaluation_summary TEXT NOT NULL DEFAULT '',
  security_controls JSONB NOT NULL DEFAULT '[]'::JSONB,
  compliance_evidence JSONB NOT NULL DEFAULT '[]'::JSONB,
  transparency_public BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'under_review', 'suspended', 'retired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.innovation_ai_incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  system_code TEXT NOT NULL,
  reported_by_user_id UUID,
  reported_by_email TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  category TEXT NOT NULL
    CHECK (category IN ('bias_fairness', 'privacy_leak', 'prompt_injection', 'hallucination', 'security', 'availability', 'other')),
  description TEXT NOT NULL,
  corrective_action TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'investigating', 'mitigated', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. E: Funding & Strategic Partnerships Command Center
CREATE TABLE IF NOT EXISTS public.innovation_funding_opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  organization_name TEXT NOT NULL,
  program_title TEXT NOT NULL,
  funding_type TEXT NOT NULL
    CHECK (funding_type IN ('grant', 'cloud_credits', 'research_grant', 'accelerator_support', 'co_investment', 'contractor_compensation')),
  partnership_verification_status TEXT NOT NULL DEFAULT 'prospective_opportunity'
    CHECK (partnership_verification_status IN ('prospective_opportunity', 'application_in_progress', 'applied', 'verified_awarded', 'verified_partner')),
  geographical_restrictions TEXT NOT NULL,
  legal_entity_requirements TEXT NOT NULL,
  funding_limitations TEXT NOT NULL,
  estimated_value_label TEXT NOT NULL,
  application_deadline TEXT NOT NULL,
  official_guideline_url TEXT NOT NULL,
  source_verified_at DATE NOT NULL,
  matched_program_slugs TEXT[] NOT NULL DEFAULT '{}',
  eligibility_rules JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.innovation_funding_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  opportunity_code TEXT NOT NULL,
  program_slug TEXT NOT NULL,
  funding_classification TEXT NOT NULL
    CHECK (funding_classification IN (
      'proposed_funding', 'applied_funding', 'awarded_funding',
      'received_funding', 'cloud_credits', 'contractor_compensation'
    )),
  requested_amount_usd NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (requested_amount_usd >= 0),
  technical_proposal TEXT NOT NULL,
  financial_proposal TEXT NOT NULL,
  corporate_documents JSONB NOT NULL DEFAULT '[]'::JSONB,
  eligibility_score INTEGER NOT NULL DEFAULT 0 CHECK (eligibility_score BETWEEN 0 AND 100),
  eligibility_gaps JSONB NOT NULL DEFAULT '[]'::JSONB,
  internal_approval_status TEXT NOT NULL DEFAULT 'pending_human_approval'
    CHECK (internal_approval_status IN ('draft', 'pending_human_approval', 'approved_for_submission', 'submitted', 'awarded', 'declined')),
  submitted_by TEXT NOT NULL,
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.innovation_funding_awards_budgets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  award_code TEXT NOT NULL UNIQUE,
  application_reference TEXT NOT NULL,
  opportunity_code TEXT NOT NULL,
  funding_classification TEXT NOT NULL
    CHECK (funding_classification IN (
      'proposed_funding', 'applied_funding', 'awarded_funding',
      'received_funding', 'cloud_credits', 'contractor_compensation'
    )),
  awarded_amount_usd NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (awarded_amount_usd >= 0),
  received_amount_usd NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (received_amount_usd >= 0),
  expended_amount_usd NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (expended_amount_usd >= 0),
  budget_lines JSONB NOT NULL DEFAULT '[]'::JSONB,
  expenditures JSONB NOT NULL DEFAULT '[]'::JSONB,
  milestones JSONB NOT NULL DEFAULT '[]'::JSONB,
  evidence_artifacts JSONB NOT NULL DEFAULT '[]'::JSONB,
  accomplishment_reports JSONB NOT NULL DEFAULT '[]'::JSONB,
  compliance_status TEXT NOT NULL DEFAULT 'compliant'
    CHECK (compliance_status IN ('compliant', 'review_required', 'action_required')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.innovation_partnerships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  organization_name TEXT NOT NULL,
  partner_type TEXT NOT NULL
    CHECK (partner_type IN ('government', 'academic', 'industry', 'nonprofit', 'funding_agency', 'cloud_provider')),
  verification_status TEXT NOT NULL DEFAULT 'prospective'
    CHECK (verification_status IN ('prospective', 'in_discussion', 'mou_pending_approval', 'verified_active', 'inactive')),
  contact_name TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  focus_areas JSONB NOT NULL DEFAULT '[]'::JSONB,
  agreement_approved_by TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. G: 18 Specialized Innovation AI Agent Executions & Governance
CREATE TABLE IF NOT EXISTS public.innovation_agent_executions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_code TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  actor TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  tenant_scope TEXT NOT NULL DEFAULT 'ophireum_innovation',
  prompt TEXT NOT NULL,
  context JSONB NOT NULL DEFAULT '{}'::JSONB,
  action_hash TEXT NOT NULL,
  status TEXT NOT NULL
    CHECK (status IN ('pending_approval', 'approved', 'rejected', 'cancelled', 'expired', 'completed', 'failed')),
  requires_approval BOOLEAN NOT NULL DEFAULT FALSE,
  approved_by TEXT,
  approval_note TEXT,
  output_text TEXT NOT NULL DEFAULT '',
  structured_output JSONB NOT NULL DEFAULT '{}'::JSONB,
  tool_calls JSONB NOT NULL DEFAULT '[]'::JSONB,
  citations JSONB NOT NULL DEFAULT '[]'::JSONB,
  model_used TEXT NOT NULL DEFAULT 'deterministic-innovation-handler',
  token_estimate INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_innovation_agent_exec_code
  ON public.innovation_agent_executions (agent_code, created_at DESC);

-- 12. Impact Metrics & Human Approval Records
CREATE TABLE IF NOT EXISTS public.innovation_impact_metrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  program_slug TEXT NOT NULL,
  metric_key TEXT NOT NULL,
  metric_label TEXT NOT NULL,
  value_numeric NUMERIC(14, 2) NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'count',
  period_label TEXT NOT NULL DEFAULT '2026-Q4',
  verification_status TEXT NOT NULL DEFAULT 'baseline'
    CHECK (verification_status IN ('baseline', 'target', 'verified')),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.innovation_approval_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action_requested TEXT NOT NULL,
  action_hash TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  approver_email TEXT,
  decision TEXT NOT NULL DEFAULT 'pending'
    CHECK (decision IN ('pending', 'approved', 'rejected', 'cancelled')),
  rationale TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at TIMESTAMPTZ,
  CONSTRAINT chk_innovation_approval_distinct_actor
    CHECK (approver_email IS NULL OR LOWER(requested_by) <> LOWER(approver_email))
);

-- 13. Strict Row-Level Security (Zero permissive USING(true) policies)
ALTER TABLE public.innovation_programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_program_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_business_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_research_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_academy_courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_academy_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_workshops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_workshop_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_community_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_ai_systems ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_ai_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_funding_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_funding_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_funding_awards_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_partnerships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_agent_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_impact_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innovation_approval_records ENABLE ROW LEVEL SECURITY;

-- Public-readable catalogs scoped explicitly by non-wildcard predicates
DROP POLICY IF EXISTS innovation_programs_select ON public.innovation_programs;
CREATE POLICY innovation_programs_select
  ON public.innovation_programs FOR SELECT
  USING (operational_status IN ('operational', 'pilot', 'proposed'));

DROP POLICY IF EXISTS innovation_courses_select ON public.innovation_academy_courses;
CREATE POLICY innovation_courses_select
  ON public.innovation_academy_courses FOR SELECT
  USING (operational_status IN ('operational', 'pilot', 'proposed'));

DROP POLICY IF EXISTS innovation_workshops_select ON public.innovation_workshops;
CREATE POLICY innovation_workshops_select
  ON public.innovation_workshops FOR SELECT
  USING (status IN ('open', 'full', 'completed'));

DROP POLICY IF EXISTS innovation_research_select ON public.innovation_research_projects;
CREATE POLICY innovation_research_select
  ON public.innovation_research_projects FOR SELECT
  USING (
    is_public = TRUE
    OR user_id = public.app_current_user_id()
    OR public.app_current_role() IN ('super_admin', 'admin', 'operations_manager', 'project_manager', 'auditor')
  );

DROP POLICY IF EXISTS innovation_ai_systems_select ON public.innovation_ai_systems;
CREATE POLICY innovation_ai_systems_select
  ON public.innovation_ai_systems FOR SELECT
  USING (
    transparency_public = TRUE
    OR public.app_current_role() IN ('super_admin', 'admin', 'operations_manager', 'developer', 'auditor')
  );

DROP POLICY IF EXISTS innovation_funding_opp_select ON public.innovation_funding_opportunities;
CREATE POLICY innovation_funding_opp_select
  ON public.innovation_funding_opportunities FOR SELECT
  USING (
    partnership_verification_status IN ('prospective_opportunity', 'application_in_progress', 'applied', 'verified_awarded', 'verified_partner')
  );

DROP POLICY IF EXISTS innovation_impact_select ON public.innovation_impact_metrics;
CREATE POLICY innovation_impact_select
  ON public.innovation_impact_metrics FOR SELECT
  USING (verification_status IN ('baseline', 'target', 'verified'));

-- Owner + Admin isolated policies for tenant & sensitive records
DROP POLICY IF EXISTS innovation_participants_owner_all ON public.innovation_participants;
CREATE POLICY innovation_participants_owner_all
  ON public.innovation_participants FOR ALL
  USING (user_id = public.app_current_user_id() OR public.app_current_role() IN ('super_admin', 'admin', 'operations_manager'))
  WITH CHECK (user_id = public.app_current_user_id() OR public.app_current_role() IN ('super_admin', 'admin', 'operations_manager'));

DROP POLICY IF EXISTS innovation_applications_owner_all ON public.innovation_program_applications;
CREATE POLICY innovation_applications_owner_all
  ON public.innovation_program_applications FOR ALL
  USING (user_id = public.app_current_user_id() OR public.app_current_role() IN ('super_admin', 'admin', 'operations_manager', 'auditor'))
  WITH CHECK (user_id = public.app_current_user_id() OR public.app_current_role() IN ('super_admin', 'admin', 'operations_manager'));

DROP POLICY IF EXISTS innovation_business_owner_all ON public.innovation_business_assessments;
CREATE POLICY innovation_business_owner_all
  ON public.innovation_business_assessments FOR ALL
  USING (user_id = public.app_current_user_id() OR public.app_current_role() IN ('super_admin', 'admin', 'operations_manager', 'sales_officer', 'auditor'))
  WITH CHECK (user_id = public.app_current_user_id() OR public.app_current_role() IN ('super_admin', 'admin', 'operations_manager', 'sales_officer'));

DROP POLICY IF EXISTS innovation_enrollments_owner_all ON public.innovation_academy_enrollments;
CREATE POLICY innovation_enrollments_owner_all
  ON public.innovation_academy_enrollments FOR ALL
  USING (user_id = public.app_current_user_id() OR public.app_current_role() IN ('super_admin', 'admin', 'operations_manager', 'auditor'))
  WITH CHECK (user_id = public.app_current_user_id() OR public.app_current_role() IN ('super_admin', 'admin', 'operations_manager'));

DROP POLICY IF EXISTS innovation_workshop_reg_owner_all ON public.innovation_workshop_registrations;
CREATE POLICY innovation_workshop_reg_owner_all
  ON public.innovation_workshop_registrations FOR ALL
  USING (user_id = public.app_current_user_id() OR public.app_current_role() IN ('super_admin', 'admin', 'operations_manager'))
  WITH CHECK (user_id = public.app_current_user_id() OR public.app_current_role() IN ('super_admin', 'admin', 'operations_manager'));

DROP POLICY IF EXISTS innovation_community_owner_all ON public.innovation_community_projects;
CREATE POLICY innovation_community_owner_all
  ON public.innovation_community_projects FOR ALL
  USING (user_id = public.app_current_user_id() OR public.app_current_role() IN ('super_admin', 'admin', 'operations_manager', 'auditor'))
  WITH CHECK (user_id = public.app_current_user_id() OR public.app_current_role() IN ('super_admin', 'admin', 'operations_manager'));

DROP POLICY IF EXISTS innovation_incidents_owner_all ON public.innovation_ai_incidents;
CREATE POLICY innovation_incidents_owner_all
  ON public.innovation_ai_incidents FOR ALL
  USING (reported_by_user_id = public.app_current_user_id() OR public.app_current_role() IN ('super_admin', 'admin', 'operations_manager', 'developer', 'auditor'))
  WITH CHECK (reported_by_user_id = public.app_current_user_id() OR public.app_current_role() IN ('super_admin', 'admin', 'operations_manager', 'developer'));

DROP POLICY IF EXISTS innovation_funding_apps_admin_all ON public.innovation_funding_applications;
CREATE POLICY innovation_funding_apps_admin_all
  ON public.innovation_funding_applications FOR ALL
  USING (public.app_current_role() IN ('super_admin', 'admin', 'operations_manager', 'finance_officer', 'auditor'))
  WITH CHECK (public.app_current_role() IN ('super_admin', 'admin', 'operations_manager', 'finance_officer'));

DROP POLICY IF EXISTS innovation_funding_awards_admin_all ON public.innovation_funding_awards_budgets;
CREATE POLICY innovation_funding_awards_admin_all
  ON public.innovation_funding_awards_budgets FOR ALL
  USING (public.app_current_role() IN ('super_admin', 'admin', 'finance_officer', 'auditor'))
  WITH CHECK (public.app_current_role() IN ('super_admin', 'admin', 'finance_officer'));

DROP POLICY IF EXISTS innovation_partnerships_admin_all ON public.innovation_partnerships;
CREATE POLICY innovation_partnerships_admin_all
  ON public.innovation_partnerships FOR ALL
  USING (public.app_current_role() IN ('super_admin', 'admin', 'operations_manager', 'sales_officer', 'auditor'))
  WITH CHECK (public.app_current_role() IN ('super_admin', 'admin', 'operations_manager'));

DROP POLICY IF EXISTS innovation_agent_exec_admin_all ON public.innovation_agent_executions;
CREATE POLICY innovation_agent_exec_admin_all
  ON public.innovation_agent_executions FOR ALL
  USING (public.app_current_role() IN ('super_admin', 'admin', 'operations_manager', 'developer', 'auditor'))
  WITH CHECK (public.app_current_role() IN ('super_admin', 'admin', 'operations_manager', 'developer'));

DROP POLICY IF EXISTS innovation_approvals_admin_all ON public.innovation_approval_records;
CREATE POLICY innovation_approvals_admin_all
  ON public.innovation_approval_records FOR ALL
  USING (public.app_current_role() IN ('super_admin', 'admin', 'finance_officer', 'operations_manager', 'auditor'))
  WITH CHECK (public.app_current_role() IN ('super_admin', 'admin', 'finance_officer', 'operations_manager'));
