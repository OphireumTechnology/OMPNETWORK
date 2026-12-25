# OMPNETWORK × Paperclip AI — Phase 2 (staging candidate)

The website admin console exposes `/admin/paperclip` (GitHub Pages: `#/admin/paperclip`). The direct website shortcut `/paperclip` resolves to the same protected admin module after deployment. Paperclip itself must run independently, not on the public website or inside the browser. OMP's 43-agent registry (A00–A24, I01–I18), workflow scheduler, RBAC and provider governance remain authoritative.

## 1. Hosted instance and API contract

Upstream [Paperclip](https://github.com/paperclipai/paperclip) is MIT-licensed. Use an authenticated deployment, company-scoped API credential with only required company/agent/issue permissions, HTTPS and an explicitly permitted egress destination. Do not use the default unauthenticated local-trusted mode on a network.

Verified **against published API documentation**, not against a real OMP instance:
- [API overview](https://docs.paperclip.ing/reference/api/overview/): `GET /api/companies/{companyId}`.
- [Agents](https://github.com/paperclipai/paperclip/blob/master/docs/api/agents.md): `GET /api/companies/{companyId}/agents`.
- [Issues](https://docs.paperclip.ing/reference/api/issues/): `POST /api/companies/{companyId}/issues`, `GET /api/issues/{issueId}`.
- [Authentication](https://github.com/paperclipai/paperclip/blob/master/docs/api/authentication.md): bearer auth.

The connector uses an operator-configured HTTPS origin (no path, username, query, non-default port or IP literal), pins a validated public IPv4 address to the TLS connection, requires JSON, rejects redirects and wrong company/issue IDs, times out after 7 seconds per API call and bounds each response at 1 MiB. No inbound URL or arbitrary API path is accepted. Network-level egress restrictions are still required. IPv6-only/private-only endpoints are intentionally unsupported by this pilot.

## 2. Server configuration

Use a separate staging backend with its own native PostgreSQL database. Set secrets in the backend hosting secret manager, never in VITE variables, source control, prompts or chat.

```dotenv
PAPERCLIP_ENABLED=false
PAPERCLIP_BASE_URL=
PAPERCLIP_COMPANY_ID=
PAPERCLIP_API_TOKEN=
PAPERCLIP_AGENT_MAP_JSON={}
PAPERCLIP_TASK_WRITES_ENABLED=false
```

Set `PAPERCLIP_BASE_URL` to the actual Paperclip HTTPS **origin**, e.g. `https://paperclip.your-domain.com`, not `https://ophireummultimedia.com/paperclip` or a public GitHub Pages route. Company ID must be a UUID. Start with `PAPERCLIP_TASK_WRITES_ENABLED=false`, then enable reads. From the OMP protected panel, verify company identity, directory and timestamp. 'Connected' is returned only when authenticated company and roster reads validate; it does not prove task-write permission. Name alone never matches employees.

Use the displayed remote directory IDs to populate the map for each approved canonical agent code. Format: JSON object with OMP code as key and actual Paperclip employee UUID as value. Only one-to-one mappings are allowed. Do not map different OMP organizations into this single company scope. For a different company use a separately configured backend and credential; multi-company/tenant self-service selection is not implemented.

## 3. Durable approval staging setup

Review and apply [paperclip-approval-schema.sql](./paperclip-approval-schema.sql) explicitly to the disposable/staging OMP PostgreSQL database (not to the Paperclip DB). This optional isolated schema is not automatically applied by the existing production migration runner. The OMP native PG runtime must own the table or have DBA-approved backend-only privileges and RLS policy; no browser access. If this schema or durable governance is unavailable, dispatch is denied. No startup DDL or in-memory fallback. The ledger records request ID, exact mapped remote employee, template, maker, reviewer, timing, state and verified issue ID; reconciliation also records the actor and timestamp. No production schema is changed by this PR.

Before enabling writes, configure Paperclip agent sandbox/tool permissions so pilot employees can produce advisory outputs only, disable publishing/payment/deployment tools and scheduled/unapproved work, and set hard per-agent/company provider budgets and limits. OMP checks its durable global spend/concurrency and global/agent emergency suspension immediately before dispatch. Paperclip model calls do not pass through OMP model billing: remote budget/tool controls must independently be enforced by Paperclip. OMP emergency stop prevents new dispatches but cannot cancel already queued or running Paperclip work. Pause remote employees/instance separately if necessary.

## 4. Task orchestration

- `ai.read`: verify connection, directory and catalog of 43 mappings; MFA required to view ledger/remote issue status.
- `ai.execute` + MFA: create a durable proposal for one of three fixed advisory templates (public site review, draft content plan, engineering improvement plan). Only verified active/idle, low/medium-risk canonical agents are eligible.
- `ai.approve` + MFA, **different administrator**: reject, or approve and dispatch the exact stored assignment once. Requests expire after 24 hours; at most 30 recent pending requests and 10 dispatched per rolling 24h/company, only one unresolved dispatch at a time.
- No arbitrary text, customer data, system credentials, unpublished files, payment, deployment or publishing actions are accepted by the connector.
- The receiver creates a `todo` Paperclip issue with the unique OMP UUID in its title, then verifies company and assignee in the response. Submission is not proof of remote completion; check the issue status separately.
- Submission uses a durable atomic claim; repeated or concurrent approval cannot send a second request. There is no automatic retry after a claim. Timeout/invalid result/crash can mean the remote task already exists. A separate reviewer can reconcile a matching issue UUID after 60 seconds. If absence cannot be conclusively established, leave the ledger blocked and investigate with the Paperclip operator; after documented incident review a DBA may close the unresolved record without redispatching it. Never reset an uncertain request to pending. Do not change the company mapping to circumvent a blocked ledger.

## 5. Acceptance gate (not yet complete)

- [ ] Existing authenticated Paperclip HTTPS origin and company UUID supplied.
- [ ] Scoped token stored in backend secrets; verify expected rejection with invalid token and foreign-company ID.
- [ ] Staging-only isolated schema applied; validate DB permissions and RLS.
- [ ] All 43 code-to-UUID mappings individually verified against the remote roster; unverified entries stay unmapped.
- [ ] Paperclip runtime policy, provider caps and stop procedures reviewed.
- [ ] Two independent MFA-verified OMP reviewers exercise proposal, self-approval denial, rejection, approval, concurrent duplicate prevention, remote status, lost response/reconciliation and emergency stop using one synthetic pilot task.
- [ ] Review full GitHub CI and staging acceptance before merge/deployment.

Run `npm ci && npm run typecheck && npm run lint && npm test && npm run build` on Node 22. The isolated client contract tests also support Node 24 strip-types with a temporary explicit TS import; these do not verify a running instance. The Express/PGlite integration test exercises the isolated SQL approval ledger and mock API.

Rollback: set `PAPERCLIP_TASK_WRITES_ENABLED=false` then `PAPERCLIP_ENABLED=false`, pause remote work if needed, keep the approval ledger for audit. Revert the feature branch rather than deleting audit records; existing OMP Command Center remains independent.
