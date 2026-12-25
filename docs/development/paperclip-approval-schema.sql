-- Explicit staging provisioning only. Use a backend-only PostgreSQL role.
-- Not part of automatic OMP production migrations; run after review.
BEGIN;
CREATE SCHEMA IF NOT EXISTS omp_paperclip;
REVOKE ALL ON SCHEMA omp_paperclip FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS omp_paperclip.task_requests (
  id uuid PRIMARY KEY,
  scope_key text NOT NULL,
  agent_code text NOT NULL,
  remote_agent_id uuid NOT NULL,
  template_key text NOT NULL,
  requested_by text NOT NULL,
  reviewed_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','rejected','submitting','submitted','uncertain')),
  remote_issue_id uuid,
  reconciled_by text,
  reconciled_at timestamptz,
  CHECK (reviewed_by IS NULL OR reviewed_by <> requested_by),
  CHECK ((state = 'pending') = (reviewed_by IS NULL)),
  CHECK ((state = 'submitted') = (remote_issue_id IS NOT NULL)),
  UNIQUE (scope_key, remote_issue_id)
);
CREATE INDEX IF NOT EXISTS paperclip_requests_scope_created ON omp_paperclip.task_requests (scope_key, created_at DESC);
ALTER TABLE omp_paperclip.task_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON omp_paperclip.task_requests FROM PUBLIC, anon, authenticated;
-- Owner/backend privileged role only. If the runtime uses another trusted role,
-- DBA must explicitly grant schema USAGE and table SELECT, INSERT, UPDATE with
-- a role-specific RLS policy. Never grant browser roles access.
COMMIT;
