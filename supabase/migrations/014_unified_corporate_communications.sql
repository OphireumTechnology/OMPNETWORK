-- =============================================================================
-- OPHIREUM NETWORK — MIGRATION 014: UNIFIED CORPORATE COMMUNICATIONS CENTER (24.0)
-- Strictly additive migration (preserves Migrations 000–013 verbatim).
-- Implements:
--   1.  public.email_mailboxes              — Authorized corporate mailbox registry
--   2.  public.email_mailbox_permissions    — Role-to-mailbox RBAC isolation
--   3.  public.email_threads                — Persistent multi-mailbox conversation threads
--   4.  public.email_messages               — Inbound & outbound email messages
--   5.  public.email_attachments            — Private checksummed attachments & quarantine
--   6.  public.email_drafts                 — Auto-saved PostgreSQL drafts & approvals
--   7.  public.email_templates              — 37-template version-controlled corporate library
--   8.  public.email_template_versions      — Append-only template revision history
--   9.  public.email_signatures             — Authorized mailbox corporate signatures
--   10. public.email_delivery_events        — Provider-backed Resend delivery timeline
--   11. public.email_webhook_events         — Durable deduplicated Resend webhook ledger
--   12. public.email_auto_reply_rules       — Mailbox acknowledgment rules (disabled by default)
--   13. public.email_auto_reply_history     — Cooldown & loop-prevention ledger
--   14. public.email_internal_notes         — Private staff notes (never exposed externally)
--   15. public.email_ai_actions             — Auditable 43-agent AI communication actions
--   16. public.email_suppression_records    — Permanent bounce/complaint suppression list
--   17. public.email_audit_logs             — Append-only communications audit trail
--   18. Strict Row-Level Security (zero USING (true) / WITH CHECK (true) policies)
-- =============================================================================

-- 1. Authorized Corporate Mailbox Registry
CREATE TABLE IF NOT EXISTS public.email_mailboxes (
  id UUID PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  email_address TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  reply_to_address TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_authorized_sender BOOLEAN NOT NULL DEFAULT TRUE,
  auto_reply_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  business_hours_json JSONB NOT NULL DEFAULT '{"timezone":"Asia/Manila","days":[1,2,3,4,5],"startHour":9,"endHour":18}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Role-to-Mailbox Access Matrix
CREATE TABLE IF NOT EXISTS public.email_mailbox_permissions (
  id UUID PRIMARY KEY,
  mailbox_id UUID NOT NULL REFERENCES public.email_mailboxes(id) ON DELETE CASCADE,
  role_code TEXT NOT NULL,
  can_read BOOLEAN NOT NULL DEFAULT FALSE,
  can_send BOOLEAN NOT NULL DEFAULT FALSE,
  can_assign BOOLEAN NOT NULL DEFAULT FALSE,
  can_manage_templates BOOLEAN NOT NULL DEFAULT FALSE,
  can_approve_templates BOOLEAN NOT NULL DEFAULT FALSE,
  can_manage_settings BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (mailbox_id, role_code)
);

-- 3. Persistent Email Conversation Threads
CREATE TABLE IF NOT EXISTS public.email_threads (
  id UUID PRIMARY KEY,
  thread_code TEXT NOT NULL UNIQUE,
  mailbox_id UUID NOT NULL REFERENCES public.email_mailboxes(id) ON DELETE RESTRICT,
  subject TEXT NOT NULL,
  normalized_subject TEXT NOT NULL,
  root_message_id TEXT,
  primary_participant_email TEXT NOT NULL,
  primary_participant_name TEXT NOT NULL DEFAULT '',
  folder TEXT NOT NULL DEFAULT 'inbox' CHECK (
    folder IN ('inbox', 'sent', 'drafts', 'scheduled', 'outbox', 'failed', 'quarantine', 'archive', 'trash')
  ),
  workflow_state TEXT NOT NULL DEFAULT 'RECEIVED' CHECK (
    workflow_state IN (
      'RECEIVED', 'CLASSIFIED', 'ASSIGNED', 'UNDER_REVIEW', 'DRAFT_PREPARED',
      'APPROVAL_REQUIRED', 'APPROVED', 'QUEUED', 'PROVIDER_ACCEPTED',
      'DELIVERED', 'FAILED', 'RESOLVED', 'ARCHIVED'
    )
  ),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  unread_count INTEGER NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  message_count INTEGER NOT NULL DEFAULT 0 CHECK (message_count >= 0),
  is_starred BOOLEAN NOT NULL DEFAULT FALSE,
  is_important BOOLEAN NOT NULL DEFAULT FALSE,
  assigned_to TEXT NOT NULL DEFAULT '',
  response_due_at TIMESTAMPTZ,
  linked_client_id TEXT,
  linked_lead_id TEXT,
  linked_project_id TEXT,
  linked_order_id TEXT,
  linked_quote_id TEXT,
  linked_invoice_id TEXT,
  linked_ticket_id TEXT,
  linked_appointment_id TEXT,
  ai_classification TEXT NOT NULL DEFAULT '',
  ai_sentiment TEXT NOT NULL DEFAULT '',
  ai_risk_level TEXT NOT NULL DEFAULT 'low' CHECK (ai_risk_level IN ('low', 'medium', 'high', 'critical')),
  ai_summary TEXT NOT NULL DEFAULT '',
  last_message_preview TEXT NOT NULL DEFAULT '',
  last_delivery_status TEXT NOT NULL DEFAULT 'DELIVERED',
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_threads_mailbox_folder
  ON public.email_threads (mailbox_id, folder, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_threads_root_msg
  ON public.email_threads (mailbox_id, root_message_id);

CREATE INDEX IF NOT EXISTS idx_email_threads_participant_subject
  ON public.email_threads (mailbox_id, LOWER(primary_participant_email), normalized_subject);

-- 4. Email Messages (Inbound & Outbound)
CREATE TABLE IF NOT EXISTS public.email_messages (
  id UUID PRIMARY KEY,
  thread_id UUID NOT NULL REFERENCES public.email_threads(id) ON DELETE CASCADE,
  mailbox_id UUID NOT NULL REFERENCES public.email_mailboxes(id) ON DELETE RESTRICT,
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  folder TEXT NOT NULL DEFAULT 'inbox' CHECK (
    folder IN ('inbox', 'sent', 'drafts', 'scheduled', 'outbox', 'failed', 'quarantine', 'archive', 'trash')
  ),
  from_email TEXT NOT NULL,
  from_name TEXT NOT NULL DEFAULT '',
  to_recipients_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  cc_recipients_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  bcc_recipients_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  reply_to TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  text_body TEXT NOT NULL DEFAULT '',
  sanitized_html TEXT NOT NULL DEFAULT '',
  branded_html TEXT NOT NULL DEFAULT '',
  message_id_header TEXT,
  in_reply_to_header TEXT,
  references_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  provider_message_id TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'DELIVERED' CHECK (
    delivery_status IN (
      'QUEUED', 'SENDING', 'PROVIDER_ACCEPTED', 'DELIVERED',
      'DELAYED', 'FAILED', 'BOUNCED', 'COMPLAINED', 'SUPPRESSED', 'SCHEDULED'
    )
  ),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  is_starred BOOLEAN NOT NULL DEFAULT FALSE,
  is_important BOOLEAN NOT NULL DEFAULT FALSE,
  is_quarantined BOOLEAN NOT NULL DEFAULT FALSE,
  quarantine_reason TEXT NOT NULL DEFAULT '',
  loop_suppressed BOOLEAN NOT NULL DEFAULT FALSE,
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  last_error TEXT NOT NULL DEFAULT '',
  scheduled_for TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  created_by TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_messages_thread
  ON public.email_messages (thread_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_email_messages_provider
  ON public.email_messages (provider_message_id);

CREATE INDEX IF NOT EXISTS idx_email_messages_message_id
  ON public.email_messages (message_id_header);

-- 5. Secure Private Email Attachments
CREATE TABLE IF NOT EXISTS public.email_attachments (
  id UUID PRIMARY KEY,
  mailbox_id UUID NOT NULL REFERENCES public.email_mailboxes(id) ON DELETE RESTRICT,
  thread_id UUID REFERENCES public.email_threads(id) ON DELETE SET NULL,
  message_id UUID REFERENCES public.email_messages(id) ON DELETE SET NULL,
  draft_id UUID,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  detected_mime TEXT NOT NULL DEFAULT '',
  extension TEXT NOT NULL DEFAULT '',
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  checksum_sha256 TEXT NOT NULL,
  scan_status TEXT NOT NULL DEFAULT 'clean' CHECK (scan_status IN ('pending', 'clean', 'quarantined', 'blocked')),
  quarantine_reason TEXT NOT NULL DEFAULT '',
  content_base64 TEXT NOT NULL DEFAULT '',
  uploaded_by TEXT NOT NULL DEFAULT 'system',
  download_count INTEGER NOT NULL DEFAULT 0 CHECK (download_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_attachments_message
  ON public.email_attachments (message_id, created_at DESC);

-- 6. Auto-Saved PostgreSQL Drafts
CREATE TABLE IF NOT EXISTS public.email_drafts (
  id UUID PRIMARY KEY,
  mailbox_id UUID NOT NULL REFERENCES public.email_mailboxes(id) ON DELETE RESTRICT,
  thread_id UUID REFERENCES public.email_threads(id) ON DELETE SET NULL,
  reply_mode TEXT NOT NULL DEFAULT 'compose' CHECK (reply_mode IN ('compose', 'reply', 'reply_all', 'forward')),
  to_recipients_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  cc_recipients_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  bcc_recipients_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  subject TEXT NOT NULL DEFAULT '',
  body_html TEXT NOT NULL DEFAULT '',
  body_text TEXT NOT NULL DEFAULT '',
  template_key TEXT NOT NULL DEFAULT '',
  attachment_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  scheduled_for TIMESTAMPTZ,
  ai_assisted BOOLEAN NOT NULL DEFAULT FALSE,
  ai_agent_code TEXT NOT NULL DEFAULT '',
  approval_status TEXT NOT NULL DEFAULT 'not_required' CHECK (
    approval_status IN ('not_required', 'pending_approval', 'approved', 'rejected')
  ),
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_drafts_mailbox
  ON public.email_drafts (mailbox_id, updated_at DESC);

-- 7. Corporate Email Template Library (37+ Version-Controlled Templates)
CREATE TABLE IF NOT EXISTS public.email_templates (
  id UUID PRIMARY KEY,
  template_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'corporate',
  default_mailbox_slug TEXT NOT NULL DEFAULT 'client-services',
  subject_template TEXT NOT NULL,
  heading_template TEXT NOT NULL DEFAULT '',
  body_html_template TEXT NOT NULL,
  body_text_template TEXT NOT NULL,
  variables_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  cta_label TEXT NOT NULL DEFAULT '',
  cta_url_template TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'APPROVED' CHECK (status IN ('DRAFT', 'APPROVED', 'ARCHIVED')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  updated_by TEXT NOT NULL DEFAULT 'system_seed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Append-Only Email Template Revision History
CREATE TABLE IF NOT EXISTS public.email_template_versions (
  id UUID PRIMARY KEY,
  template_id UUID NOT NULL REFERENCES public.email_templates(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  subject_template TEXT NOT NULL,
  heading_template TEXT NOT NULL DEFAULT '',
  body_html_template TEXT NOT NULL,
  body_text_template TEXT NOT NULL,
  variables_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL,
  change_note TEXT NOT NULL DEFAULT '',
  changed_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (template_id, version)
);

CREATE OR REPLACE FUNCTION public.prevent_email_template_version_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'email_template_versions is append-only; UPDATE and DELETE are prohibited';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_email_template_version_mutation ON public.email_template_versions;
CREATE TRIGGER trg_prevent_email_template_version_mutation
  BEFORE UPDATE OR DELETE ON public.email_template_versions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_email_template_version_mutation();

-- 9. Authorized Corporate Mailbox Signatures
CREATE TABLE IF NOT EXISTS public.email_signatures (
  id UUID PRIMARY KEY,
  mailbox_id UUID NOT NULL UNIQUE REFERENCES public.email_mailboxes(id) ON DELETE CASCADE,
  sign_off_name TEXT NOT NULL,
  department_title TEXT NOT NULL,
  signature_html TEXT NOT NULL,
  signature_text TEXT NOT NULL,
  is_locked_branding BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by TEXT NOT NULL DEFAULT 'system_seed',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Provider-Backed Delivery Events Timeline
CREATE TABLE IF NOT EXISTS public.email_delivery_events (
  id UUID PRIMARY KEY,
  message_id UUID REFERENCES public.email_messages(id) ON DELETE SET NULL,
  provider_message_id TEXT NOT NULL DEFAULT '',
  provider_event_id TEXT UNIQUE,
  event_type TEXT NOT NULL,
  mapped_status TEXT NOT NULL CHECK (
    mapped_status IN ('QUEUED', 'SENDING', 'PROVIDER_ACCEPTED', 'DELIVERED', 'DELAYED', 'FAILED', 'BOUNCED', 'COMPLAINED', 'SUPPRESSED')
  ),
  recipient_email TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  payload_summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_delivery_events_msg
  ON public.email_delivery_events (message_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_delivery_events_provider_msg
  ON public.email_delivery_events (provider_message_id, occurred_at DESC);

-- 11. Durable Deduplicated Webhook Events Ledger
CREATE TABLE IF NOT EXISTS public.email_webhook_events (
  id UUID PRIMARY KEY,
  event_dedupe_key TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  provider_message_id TEXT NOT NULL DEFAULT '',
  signature_verified BOOLEAN NOT NULL DEFAULT TRUE,
  processing_status TEXT NOT NULL DEFAULT 'processed' CHECK (processing_status IN ('received', 'processed', 'duplicate', 'failed')),
  error_message TEXT NOT NULL DEFAULT '',
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

-- 12. Mailbox Automatic Acknowledgment Rules (Disabled by Default)
CREATE TABLE IF NOT EXISTS public.email_auto_reply_rules (
  id UUID PRIMARY KEY,
  mailbox_id UUID NOT NULL UNIQUE REFERENCES public.email_mailboxes(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  subject TEXT NOT NULL,
  body_text TEXT NOT NULL,
  business_hours_only BOOLEAN NOT NULL DEFAULT FALSE,
  after_hours_message TEXT NOT NULL DEFAULT '',
  weekend_holiday_message TEXT NOT NULL DEFAULT '',
  cooldown_minutes INTEGER NOT NULL DEFAULT 1440 CHECK (cooldown_minutes >= 5 AND cooldown_minutes <= 43200),
  exclude_mailing_lists BOOLEAN NOT NULL DEFAULT TRUE,
  exclude_bounces BOOLEAN NOT NULL DEFAULT TRUE,
  exclude_spam BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by TEXT NOT NULL DEFAULT 'system_seed',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. Auto-Reply Cooldown & Loop Prevention History
CREATE TABLE IF NOT EXISTS public.email_auto_reply_history (
  id UUID PRIMARY KEY,
  mailbox_id UUID NOT NULL REFERENCES public.email_mailboxes(id) ON DELETE CASCADE,
  recipient_email TEXT NOT NULL,
  thread_id UUID REFERENCES public.email_threads(id) ON DELETE SET NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_auto_reply_history_lookup
  ON public.email_auto_reply_history (mailbox_id, LOWER(recipient_email), sent_at DESC);

-- 14. Strictly Internal Staff Notes (Never Exposed Externally)
CREATE TABLE IF NOT EXISTS public.email_internal_notes (
  id UUID PRIMARY KEY,
  thread_id UUID NOT NULL REFERENCES public.email_threads(id) ON DELETE CASCADE,
  author_email TEXT NOT NULL,
  author_name TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_internal_notes_thread
  ON public.email_internal_notes (thread_id, created_at ASC);

-- 15. Auditable AI Communication Actions (43-Agent Workforce Integration)
CREATE TABLE IF NOT EXISTS public.email_ai_actions (
  id UUID PRIMARY KEY,
  thread_id UUID REFERENCES public.email_threads(id) ON DELETE SET NULL,
  message_id UUID REFERENCES public.email_messages(id) ON DELETE SET NULL,
  mailbox_id UUID REFERENCES public.email_mailboxes(id) ON DELETE SET NULL,
  agent_code TEXT NOT NULL,
  action_type TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  model_used TEXT NOT NULL DEFAULT '',
  governance_reservation_id TEXT NOT NULL DEFAULT '',
  estimated_tokens INTEGER NOT NULL DEFAULT 0 CHECK (estimated_tokens >= 0),
  requires_human_approval BOOLEAN NOT NULL DEFAULT TRUE,
  approval_status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (
    approval_status IN ('not_required', 'pending_approval', 'approved', 'rejected')
  ),
  output_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_ai_actions_thread
  ON public.email_ai_actions (thread_id, created_at DESC);

-- 16. Permanent Bounce / Complaint Suppression Records
CREATE TABLE IF NOT EXISTS public.email_suppression_records (
  id UUID PRIMARY KEY,
  email_address TEXT NOT NULL UNIQUE,
  reason TEXT NOT NULL CHECK (reason IN ('hard_bounce', 'spam_complaint', 'manual_block', 'unsubscribed')),
  source_event_id TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. Append-Only Communications Audit Logs
CREATE TABLE IF NOT EXISTS public.email_audit_logs (
  id UUID PRIMARY KEY,
  mailbox_id UUID REFERENCES public.email_mailboxes(id) ON DELETE SET NULL,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL DEFAULT 'unknown',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_audit_logs_created
  ON public.email_audit_logs (created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_email_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'email_audit_logs is append-only; UPDATE and DELETE are prohibited';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_email_audit_log_mutation ON public.email_audit_logs;
CREATE TRIGGER trg_prevent_email_audit_log_mutation
  BEFORE UPDATE OR DELETE ON public.email_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_email_audit_log_mutation();

-- 18. Strict Row-Level Security on All Migration 014 Tables (Zero Permissive Policies)
ALTER TABLE public.email_mailboxes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_mailbox_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_template_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_signatures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_delivery_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_auto_reply_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_auto_reply_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_internal_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_ai_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_suppression_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS email_mailboxes_service_only ON public.email_mailboxes;
CREATE POLICY email_mailboxes_service_only ON public.email_mailboxes
  FOR ALL USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS email_mailbox_permissions_service_only ON public.email_mailbox_permissions;
CREATE POLICY email_mailbox_permissions_service_only ON public.email_mailbox_permissions
  FOR ALL USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS email_threads_service_only ON public.email_threads;
CREATE POLICY email_threads_service_only ON public.email_threads
  FOR ALL USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS email_messages_service_only ON public.email_messages;
CREATE POLICY email_messages_service_only ON public.email_messages
  FOR ALL USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS email_attachments_service_only ON public.email_attachments;
CREATE POLICY email_attachments_service_only ON public.email_attachments
  FOR ALL USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS email_drafts_service_only ON public.email_drafts;
CREATE POLICY email_drafts_service_only ON public.email_drafts
  FOR ALL USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS email_templates_service_only ON public.email_templates;
CREATE POLICY email_templates_service_only ON public.email_templates
  FOR ALL USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS email_template_versions_service_only ON public.email_template_versions;
CREATE POLICY email_template_versions_service_only ON public.email_template_versions
  FOR ALL USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS email_signatures_service_only ON public.email_signatures;
CREATE POLICY email_signatures_service_only ON public.email_signatures
  FOR ALL USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS email_delivery_events_service_only ON public.email_delivery_events;
CREATE POLICY email_delivery_events_service_only ON public.email_delivery_events
  FOR ALL USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS email_webhook_events_service_only ON public.email_webhook_events;
CREATE POLICY email_webhook_events_service_only ON public.email_webhook_events
  FOR ALL USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS email_auto_reply_rules_service_only ON public.email_auto_reply_rules;
CREATE POLICY email_auto_reply_rules_service_only ON public.email_auto_reply_rules
  FOR ALL USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS email_auto_reply_history_service_only ON public.email_auto_reply_history;
CREATE POLICY email_auto_reply_history_service_only ON public.email_auto_reply_history
  FOR ALL USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS email_internal_notes_service_only ON public.email_internal_notes;
CREATE POLICY email_internal_notes_service_only ON public.email_internal_notes
  FOR ALL USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS email_ai_actions_service_only ON public.email_ai_actions;
CREATE POLICY email_ai_actions_service_only ON public.email_ai_actions
  FOR ALL USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS email_suppression_records_service_only ON public.email_suppression_records;
CREATE POLICY email_suppression_records_service_only ON public.email_suppression_records
  FOR ALL USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');

DROP POLICY IF EXISTS email_audit_logs_service_only ON public.email_audit_logs;
CREATE POLICY email_audit_logs_service_only ON public.email_audit_logs
  FOR ALL USING (current_setting('request.jwt.claim.role', true) = 'service_role')
  WITH CHECK (current_setting('request.jwt.claim.role', true) = 'service_role');
