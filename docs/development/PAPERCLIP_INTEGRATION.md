# OMPNETWORK × Paperclip AI integration (phase 1)

This is a **non-executing, read-only setup integration**, not a claim that Paperclip is connected or running.

## Existing systems preserved

OMPNETWORK already contains its own 43-agent registry (A00–A24, I01–I18), persistent DAG workflow command center, scheduler, MFA-protected administrator console, approval gates, audit logs and emergency stop controls. These remain the system of record. Paperclip must be a separate service and must not bypass them.

New administrator panel: `/admin/paperclip` (or GitHub Pages hash route `#/admin/paperclip`). New protected endpoint: `GET /api/ai/integrations/paperclip/status`, requiring existing `ai.read` permission.

### Server-only configuration (optional)

```dotenv
PAPERCLIP_ENABLED=false
PAPERCLIP_BASE_URL=
PAPERCLIP_COMPANY_ID=
PAPERCLIP_API_TOKEN=
```

Never place secrets in `VITE_*` variables, frontend source, the repository, or browser storage. Server status returns booleans, not token values or hostnames. No outbound calls are performed by phase 1. The `configured` status means only that eligible configuration values are present; it **does not** mean a connection was verified.

## Next phase (not implemented)

1. Independently verify upstream Paperclip repository license, current API documentation, hosting and authentication requirements.
2. Deploy Paperclip separately on a restricted private backend host, not GitHub Pages or in the browser. Verify HTTPS, DNS resolution and egress controls before introducing outbound requests.
3. Add explicit per-company mapping and isolation between Paperclip companies and OMPNETWORK tenant scopes; do not transmit customer records by default.
4. Add a versioned read-only adapter to retrieve verified company, agent and task statuses; implement timeouts, DNS/IP checks, rate limits and bounded response parsing.
5. Add server-side reconciliation, idempotency, durable audit trail, model governance and dedicated human approval gates before any task creation or execution.
6. Test permission denials, MFA sessions, tenant isolation, outbound network failures, invalid configuration, concurrency, retries and safety rollback.
7. Obtain deployment approval separately after CI and security review.

## Verification

Run `npm ci && npm run typecheck && npm run lint && npm test && npm run build` in a supported Node 22 environment. Changes must be reviewed against existing PR #31 and current release gates before merge.

Disable immediately by setting `PAPERCLIP_ENABLED=false` (default). No database migration or production deployment is required for phase 1.
