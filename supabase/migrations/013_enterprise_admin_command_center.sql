-- =============================================================================
-- OPHIREUM NETWORK — MIGRATION 013: ENTERPRISE ADMIN COMMAND CENTER (23.0–35.0)
-- Strictly additive migration (preserves Migrations 000–012 verbatim).
-- Implements:
--   1.  public.admin_identity_credentials   — persistent scrypt credentials, MFA, lockouts
--   2.  public.admin_invitations            — hashed single-use admin onboarding invites
--   3.  public.admin_active_sessions        — active session registry & instant revocation
--   4.  public.admin_password_resets        — hashed single-use admin password recovery
--   5.  public.catalog_products             — database-driven Product/Service/Pricing PIM
--   6.  public.catalog_price_history        — append-only immutable price & catalog history
--   7.  public.cms_content_entries          — Corporate Website CMS with workflow & OCC
--   8.  public.cms_content_revisions        — append-only CMS revision history
--   9.  public.corporate_inbox_threads      — Corporate inbound email threads
--   10. public.corporate_inbox_messages     — Inbound/outbound email thread messages
--   11. public.admin_notifications          — Durable administrator notification center
--   12. public.financial_expenses           — Enterprise expense ledger (minor units)
--   13. public.financial_quotations         — Commercial quotations with immutable snapshots
--   14. public.staff_profiles               — Staff, departments, workload & offboarding
--   15. public.system_configuration_versions — Versioned DB-backed global settings
--   16. Strict Row-Level Security (zero USING (true) / WITH CHECK (true) policies)
-- =============================================================================

-- 1. Persistent Admin Identity Credentials, MFA & Lockouts
CREATE TABLE IF NOT EXISTS public.admin_identity_credentials (
  admin_id UUID PRIMARY KEY REFERENCES public.admin_users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  mfa_secret_encrypted TEXT,
  mfa_enrolled_at TIMESTAMPTZ,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_attempts >= 0),
  locked_until TIMESTAMPTZ,
  require_password_change BOOLEAN NOT NULL DEFAULT FALSE,
  password_changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ,
  last_login_ip TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_identity_credentials_email
  ON public.admin_identity_credentials (LOWER(email));

-- 2. Admin Invitations (Single-Use Expiring Hashed Tokens)
CREATE TABLE IF NOT EXISTS public.admin_invitations (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT 'Executive Operations',
  token_hash TEXT NOT NULL UNIQUE,
  invited_by TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_invitations_email
  ON public.admin_invitations (LOWER(email), created_at DESC);

-- 3. Active Admin Sessions Registry & Instant Revocation
CREATE TABLE IF NOT EXISTS public.admin_active_sessions (
  jti TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL,
  ip_address TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  mfa_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoked_by TEXT,
  revoke_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_admin_active_sessions_admin_active
  ON public.admin_active_sessions (admin_id, revoked_at, expires_at DESC);

-- 4. Admin Password Reset Tokens (Single-Use Hashed)
CREATE TABLE IF NOT EXISTS public.admin_password_resets (
  id UUID PRIMARY KEY,
  admin_id UUID NOT NULL REFERENCES public.admin_users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  requested_ip TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_password_resets_email
  ON public.admin_password_resets (LOWER(email), created_at DESC);

-- 5. Database-Driven Product, Service & Pricing Catalog (PIM)
CREATE TABLE IF NOT EXISTS public.catalog_products (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  sku TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  item_type TEXT NOT NULL DEFAULT 'service' CHECK (
    item_type IN ('product', 'service', 'package', 'subscription', 'digital_asset')
  ),
  category_id TEXT NOT NULL,
  category_label TEXT NOT NULL DEFAULT '',
  short_description TEXT NOT NULL DEFAULT '',
  full_description TEXT NOT NULL DEFAULT '',
  capabilities_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  deliverables_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'PHP')),
  base_price_minor INTEGER CHECK (base_price_minor IS NULL OR base_price_minor >= 0),
  promo_price_minor INTEGER CHECK (promo_price_minor IS NULL OR promo_price_minor >= 0),
  monthly_price_minor INTEGER CHECK (monthly_price_minor IS NULL OR monthly_price_minor >= 0),
  pricing_model TEXT NOT NULL DEFAULT 'fixed' CHECK (
    pricing_model IN ('fixed', 'monthly', 'custom_quote', 'credit_pack', 'tiered')
  ),
  pricing_label TEXT NOT NULL DEFAULT '',
  tax_mode TEXT NOT NULL DEFAULT 'exclusive' CHECK (tax_mode IN ('exclusive', 'inclusive', 'exempt')),
  promo_starts_at TIMESTAMPTZ,
  promo_ends_at TIMESTAMPTZ,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  public_price_visible BOOLEAN NOT NULL DEFAULT TRUE,
  client_only_pricing BOOLEAN NOT NULL DEFAULT FALSE,
  request_quote_mode BOOLEAN NOT NULL DEFAULT FALSE,
  direct_purchase_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  requires_registration BOOLEAN NOT NULL DEFAULT FALSE,
  requires_subscription BOOLEAN NOT NULL DEFAULT FALSE,
  availability_status TEXT NOT NULL DEFAULT 'available' CHECK (
    availability_status IN ('available', 'limited', 'coming_soon', 'paused', 'discontinued')
  ),
  featured BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 100,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  archived_at TIMESTAMPTZ,
  updated_by TEXT NOT NULL DEFAULT 'system_seed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_catalog_products_published_sort
  ON public.catalog_products (is_published, archived_at, sort_order ASC, title ASC);

-- 6. Append-Only Catalog Price & Version History
CREATE TABLE IF NOT EXISTS public.catalog_price_history (
  id UUID PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES public.catalog_products(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  previous_base_price_minor INTEGER,
  new_base_price_minor INTEGER,
  previous_promo_price_minor INTEGER,
  new_promo_price_minor INTEGER,
  previous_monthly_price_minor INTEGER,
  new_monthly_price_minor INTEGER,
  currency TEXT NOT NULL DEFAULT 'USD',
  change_reason TEXT NOT NULL DEFAULT '',
  snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  changed_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_catalog_price_history_product
  ON public.catalog_price_history (product_id, version DESC);

CREATE OR REPLACE FUNCTION public.prevent_catalog_price_history_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'catalog_price_history is append-only; UPDATE and DELETE are prohibited';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_catalog_price_history_mutation ON public.catalog_price_history;
CREATE TRIGGER trg_prevent_catalog_price_history_mutation
  BEFORE UPDATE OR DELETE ON public.catalog_price_history
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_catalog_price_history_mutation();

-- 7. Corporate Website CMS Entries
CREATE TABLE IF NOT EXISTS public.cms_content_entries (
  id UUID PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  section_key TEXT NOT NULL,
  title TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'page_section' CHECK (
    content_type IN ('page_section', 'announcement', 'faq', 'testimonial', 'case_study', 'legal_notice', 'navigation', 'seo_meta')
  ),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (
    status IN ('DRAFT', 'IN_REVIEW', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED')
  ),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  seo_title TEXT NOT NULL DEFAULT '',
  seo_description TEXT NOT NULL DEFAULT '',
  canonical_url TEXT NOT NULL DEFAULT '',
  scheduled_for TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  static_rebuild_status TEXT NOT NULL DEFAULT 'published_runtime' CHECK (
    static_rebuild_status IN ('published_runtime', 'pending_static_rebuild', 'not_applicable')
  ),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_by TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cms_content_entries_status_section
  ON public.cms_content_entries (status, section_key, updated_at DESC);

-- 8. Append-Only CMS Content Revisions
CREATE TABLE IF NOT EXISTS public.cms_content_revisions (
  id UUID PRIMARY KEY,
  entry_id UUID NOT NULL REFERENCES public.cms_content_entries(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  status TEXT NOT NULL,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  seo_title TEXT NOT NULL DEFAULT '',
  seo_description TEXT NOT NULL DEFAULT '',
  change_note TEXT NOT NULL DEFAULT '',
  changed_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (entry_id, version)
);

CREATE OR REPLACE FUNCTION public.prevent_cms_revision_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'cms_content_revisions is append-only; UPDATE and DELETE are prohibited';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_cms_revision_mutation ON public.cms_content_revisions;
CREATE TRIGGER trg_prevent_cms_revision_mutation
  BEFORE UPDATE OR DELETE ON public.cms_content_revisions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_cms_revision_mutation();

-- 9. Corporate Inbound Email Inbox Threads
CREATE TABLE IF NOT EXISTS public.corporate_inbox_threads (
  id UUID PRIMARY KEY,
  thread_code TEXT NOT NULL UNIQUE,
  subject TEXT NOT NULL,
  from_email TEXT NOT NULL,
  from_name TEXT NOT NULL DEFAULT '',
  to_email TEXT NOT NULL DEFAULT 'contact@ophireummultimedia.com',
  status TEXT NOT NULL DEFAULT 'open' CHECK (
    status IN ('open', 'in_progress', 'waiting_external', 'resolved', 'archived', 'spam')
  ),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  assigned_to TEXT DEFAULT '',
  linked_client_id TEXT,
  linked_lead_id TEXT,
  internal_notes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  message_count INTEGER NOT NULL DEFAULT 0 CHECK (message_count >= 0),
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_corporate_inbox_threads_status
  ON public.corporate_inbox_threads (status, last_message_at DESC);

-- 10. Corporate Inbox Messages
CREATE TABLE IF NOT EXISTS public.corporate_inbox_messages (
  id UUID PRIMARY KEY,
  thread_id UUID NOT NULL REFERENCES public.corporate_inbox_threads(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  sender_email TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  text_body TEXT NOT NULL DEFAULT '',
  sanitized_html TEXT NOT NULL DEFAULT '',
  provider_message_id TEXT,
  in_reply_to TEXT,
  attachments_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  delivery_status TEXT NOT NULL DEFAULT 'DELIVERED',
  loop_suppressed BOOLEAN NOT NULL DEFAULT FALSE,
  created_by TEXT NOT NULL DEFAULT 'inbound_webhook',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_corporate_inbox_messages_thread
  ON public.corporate_inbox_messages (thread_id, created_at ASC);

-- 11. Durable Administrator Notification Center
CREATE TABLE IF NOT EXISTS public.admin_notifications (
  id UUID PRIMARY KEY,
  recipient_admin_id TEXT,
  recipient_role TEXT,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
  category TEXT NOT NULL DEFAULT 'operations',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  action_route TEXT NOT NULL DEFAULT '/admin/dashboard',
  entity_type TEXT DEFAULT '',
  entity_id TEXT DEFAULT '',
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_notifications_created
  ON public.admin_notifications (read_at, created_at DESC);

-- 12. Enterprise Financial Expenses (Minor Integer Units)
CREATE TABLE IF NOT EXISTS public.financial_expenses (
  id UUID PRIMARY KEY,
  expense_reference TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  vendor_name TEXT NOT NULL,
  description TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'PHP')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  incurred_date DATE NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'recorded' CHECK (
    approval_status IN ('recorded', 'approved', 'rejected', 'reimbursed')
  ),
  approved_by TEXT,
  linked_project_id TEXT,
  receipt_reference TEXT DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_financial_expenses_date
  ON public.financial_expenses (incurred_date DESC, created_at DESC);

-- 13. Enterprise Commercial Quotations (Immutable Price Snapshots)
CREATE TABLE IF NOT EXISTS public.financial_quotations (
  id UUID PRIMARY KEY,
  quote_number TEXT NOT NULL UNIQUE,
  client_name TEXT NOT NULL,
  client_email TEXT NOT NULL,
  organization_name TEXT NOT NULL DEFAULT '',
  linked_client_id TEXT,
  linked_lead_id TEXT,
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'PHP')),
  line_items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal_minor INTEGER NOT NULL CHECK (subtotal_minor >= 0),
  discount_minor INTEGER NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
  tax_minor INTEGER NOT NULL DEFAULT 0 CHECK (tax_minor >= 0),
  total_minor INTEGER NOT NULL CHECK (total_minor >= 0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'sent', 'accepted', 'declined', 'expired', 'converted')
  ),
  notes TEXT DEFAULT '',
  valid_until DATE,
  accepted_at TIMESTAMPTZ,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_financial_quotations_status
  ON public.financial_quotations (status, created_at DESC);

-- 14. Staff & HR Administration Profiles
CREATE TABLE IF NOT EXISTS public.staff_profiles (
  id UUID PRIMARY KEY,
  staff_code TEXT NOT NULL UNIQUE,
  admin_user_id UUID REFERENCES public.admin_users(id) ON DELETE SET NULL,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT 'Production Operations',
  job_title TEXT NOT NULL DEFAULT 'Operations Specialist',
  role_code TEXT NOT NULL DEFAULT 'production_staff',
  employment_status TEXT NOT NULL DEFAULT 'active' CHECK (
    employment_status IN ('invited', 'active', 'on_leave', 'offboarding', 'offboarded')
  ),
  availability_status TEXT NOT NULL DEFAULT 'available' CHECK (
    availability_status IN ('available', 'busy', 'away', 'unavailable')
  ),
  weekly_capacity_hours INTEGER NOT NULL DEFAULT 40 CHECK (weekly_capacity_hours >= 0 AND weekly_capacity_hours <= 80),
  assigned_workload_hours INTEGER NOT NULL DEFAULT 0 CHECK (assigned_workload_hours >= 0 AND assigned_workload_hours <= 168),
  skills_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  training_records_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  hired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  offboarded_at TIMESTAMPTZ,
  offboarding_note TEXT DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_staff_profiles_dept_status
  ON public.staff_profiles (department, employment_status);

-- 15. Versioned Database-Backed Global System Configuration
CREATE TABLE IF NOT EXISTS public.system_configuration_versions (
  id UUID PRIMARY KEY,
  config_key TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  value_json JSONB NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  description TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (config_key, version)
);

CREATE INDEX IF NOT EXISTS idx_system_config_versions_key_ver
  ON public.system_configuration_versions (config_key, version DESC);

CREATE OR REPLACE FUNCTION public.prevent_system_config_version_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'system_configuration_versions is append-only; UPDATE and DELETE are prohibited';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_system_config_version_mutation ON public.system_configuration_versions;
CREATE TRIGGER trg_prevent_system_config_version_mutation
  BEFORE UPDATE OR DELETE ON public.system_configuration_versions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_system_config_version_mutation();

-- 16. Strict Row-Level Security on All Migration 013 Tables (Zero Permissive Policies)
ALTER TABLE public.admin_identity_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_active_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_password_resets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cms_content_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cms_content_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.corporate_inbox_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.corporate_inbox_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_configuration_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admin_identity_credentials_service_only ON public.admin_identity_credentials;
CREATE POLICY admin_identity_credentials_service_only ON public.admin_identity_credentials
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS admin_invitations_service_only ON public.admin_invitations;
CREATE POLICY admin_invitations_service_only ON public.admin_invitations
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS admin_active_sessions_service_only ON public.admin_active_sessions;
CREATE POLICY admin_active_sessions_service_only ON public.admin_active_sessions
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS admin_password_resets_service_only ON public.admin_password_resets;
CREATE POLICY admin_password_resets_service_only ON public.admin_password_resets
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS catalog_products_service_only ON public.catalog_products;
CREATE POLICY catalog_products_service_only ON public.catalog_products
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS catalog_price_history_service_only ON public.catalog_price_history;
CREATE POLICY catalog_price_history_service_only ON public.catalog_price_history
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS cms_content_entries_service_only ON public.cms_content_entries;
CREATE POLICY cms_content_entries_service_only ON public.cms_content_entries
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS cms_content_revisions_service_only ON public.cms_content_revisions;
CREATE POLICY cms_content_revisions_service_only ON public.cms_content_revisions
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS corporate_inbox_threads_service_only ON public.corporate_inbox_threads;
CREATE POLICY corporate_inbox_threads_service_only ON public.corporate_inbox_threads
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS corporate_inbox_messages_service_only ON public.corporate_inbox_messages;
CREATE POLICY corporate_inbox_messages_service_only ON public.corporate_inbox_messages
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS admin_notifications_service_only ON public.admin_notifications;
CREATE POLICY admin_notifications_service_only ON public.admin_notifications
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS financial_expenses_service_only ON public.financial_expenses;
CREATE POLICY financial_expenses_service_only ON public.financial_expenses
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS financial_quotations_service_only ON public.financial_quotations;
CREATE POLICY financial_quotations_service_only ON public.financial_quotations
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS staff_profiles_service_only ON public.staff_profiles;
CREATE POLICY staff_profiles_service_only ON public.staff_profiles
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS system_configuration_versions_service_only ON public.system_configuration_versions;
CREATE POLICY system_configuration_versions_service_only ON public.system_configuration_versions
  FOR ALL
  USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');
