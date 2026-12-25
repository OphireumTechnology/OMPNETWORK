# Ophireum Paperclip AI Company Activation 3.0 — staging runbook

Status: **PREPARED / NOT DEPLOYED**. This file does not authorize Railway charges, DNS changes, provider spend, production changes, or agent execution. PR #32 remains a draft. All 43 employees in [the generated plan](./paperclip-roster-plan.json) are unprovisioned and paused by intent; no remote IDs have been invented.

## 1. Decision and cost gates
- Obtain explicit approval for the correct Ophireum Railway workspace and a new isolated staging project. The currently connected Railway accounts exposed only an Antonio Luna workspace; do not use that workspace without explicit authorization.
- Proposed staging authorization: up to USD 40/month combined infrastructure and USD 5 **total** for an approved, single-model synthetic pilot. Do not subscribe, provision, or activate provider billing until approved.
- Illustrative monthly estimate (not a quote): Paperclip app + DB USD 12–22; separate OMP staging app + DB USD 10–18; combined USD 22–40. Actual billed RAM, CPU, disk, egress, plan minimum and region/currency/tax determine cost. Paperclip estimate assumes about 1–1.6 GB average RAM, 0.08–0.2 average vCPU, 4–8 GB volumes and 1–5 GB egress. If an isolated OMP staging backend already exists, reuse only after review.
- Railway listed usage rates: RAM USD 10/GB-month, CPU USD 20/vCPU-month, storage USD 0.15/GB-month, egress USD 0.05/GB; plan minima USD 5 Hobby / USD 20 Pro, applied to usage. [Pricing](https://docs.railway.com/pricing). Workspace hard limits can suspend **all** services; never change an unrelated shared-workspace limit. Review [Cost Control](https://docs.railway.com/pricing/cost-control), configure suitable alerts/resource limits within approved isolated scope, and stop if actual spend approaches the authorized ceiling. Provider charges are independent; a soft budget is not a hard cap.
- Production authorization is a separate decision after staging evidence and an updated usage-based cost estimate. Neither PR merge nor deployment is authorized by staging approval.

## 2. Proposed staging topology
Use four separately configured services (or an already isolated approved OMP staging backend):
1. Paperclip from the verified upstream pinned release/image. Candidate: [v2026.1221.0](https://github.com/paperclipai/paperclip/releases/tag/v2026.1221.0) / `ghcr.io/paperclipai/paperclip:2026.1221.0`. Verify image publisher, digest, tag compatibility, release notes, vulnerabilities and dependencies before deployment; pin digest. Do not use an unreviewed community template or wrapper, especially one that prints a CEO invite or adds undocumented proxy code.
2. Paperclip's separate private PostgreSQL with backup/restore test and persistent storage.
3. OMP staging backend from the reviewed PR #32 head, disabled connector writes by default.
4. OMP's independent native PostgreSQL with staging migrations and explicit approval schema review. Private network only; no production data or shared Paperclip DB.

Paperclip service: mount persistent application storage per upstream instructions. Configure via private Railway service variables, not committed secrets. Confirm variable names against the pinned release's docs/config before launch:

```dotenv
PAPERCLIP_DEPLOYMENT_MODE=authenticated
PAPERCLIP_DEPLOYMENT_EXPOSURE=public
PAPERCLIP_PUBLIC_URL=https://<approved-generated-staging-origin>
HOST=0.0.0.0
PORT=3100
NODE_ENV=production
SERVE_UI=true
PAPERCLIP_HOME=/paperclip
PAPERCLIP_INSTANCE_ID=default
PAPERCLIP_CONFIG=/paperclip/instances/default/config.json
PAPERCLIP_MIGRATION_AUTO_APPLY=true
HEARTBEAT_SCHEDULER_ENABLED=false
DATABASE_URL=${{PaperclipPostgres.DATABASE_URL}}
BETTER_AUTH_SECRET=<generated-stable-secret-in-Railway>
```

Use unique stable auth/signing/encryption secrets supported by the pinned release and backup encryption keys securely. Reference the real private service name/URL instead of copying the example. No AI provider key at initial boot. Keep ingress restricted until secure admin bootstrap; do not publish a private-exposure first-user-claim instance. Per [official Docker docs](https://github.com/paperclipai/paperclip/blob/master/doc/DOCKER.md), authenticated/public uses a high-entropy one-time CLI invite. Confirm pinned image CLI availability; if unavailable, use a reviewed, pinned upstream package with the private DB and config, delivering the invite privately to the named owner, not a deployment log or chat. Complete admin enrollment and secure signup before opening authenticated ingress. Verify expected anonymous denial, login, company-scoped API access, health and persistence. Disable unrestricted signup after admin creation. See [upstream environment reference](https://github.com/paperclipai/paperclip-docs/blob/main/docs/reference/deploy/environment-variables.md).

For staging use approved generated HTTPS origin. Final hostname `paperclip.ophireummultimedia.com` is reserved as the intended production origin. Do not change public DNS until production approval. After approval create the exact Railway-provided DNS record at the verified authoritative DNS service, verify TLS certificate and host routing, update Paperclip canonical URL/auth settings and OMP backend origin, check rollback, and monitor. Do not assume the existing /paperclip website path is Paperclip's API. Keep website frontend and API separate.

## 3. Company and the 43-employee roster
- Create staging company `Ophireum Multimedia Production — Staging` within the authenticated, isolated instance only after staging approval. Verify company UUID and identity. Do not attach another tenant's agents.
- Generate plan: `node --import tsx scripts/paperclip-activation.ts plan`. The authoritative canonical OMP registry supplies all 25 enterprise codes A00–A24 and 18 innovation codes I01–I18, department, role, risk and human approval. Naming convention: code, vertical bar, canonical name. This is a suggested name convention, not an automatic hire operation.
- Register agents using the plan only with provider execution disabled, paused status, no schedules and minimum tool permissions. Do not authorize 43 simultaneous processes, auto-hiring, autonomous publishing, purchases, deployment or sensitive data access. Validate all 43 entries against actual IDs; treat CEO/admin identity and governance roles distinctly. Set an explicit nonzero approved cap only for pilot agent/provider, after reviewing cap semantics.
- With a verified company-scoped token and actual explicit UUIDs, use OMP backend secrets:

```dotenv
PAPERCLIP_ENABLED=true
PAPERCLIP_BASE_URL=https://<verified-staging-origin>
PAPERCLIP_COMPANY_ID=<actual-company-uuid>
PAPERCLIP_API_TOKEN=<restricted-token-in-Railway-secret-manager>
PAPERCLIP_AGENT_MAP_JSON={}
PAPERCLIP_TASK_WRITES_ENABLED=false
```

Populate JSON with actual unique canonical-code-to-UUID mappings. Keep config server-side. Never infer mapping solely from name. Verify all exact names and UUIDs using `node --import tsx scripts/paperclip-activation.ts verify` in the configured backend environment. Nonzero exit indicates incomplete/ambiguous roster or inaccessible API. A successful report is read-only identity evidence, not permission or execution proof. Separately verify statuses, disabled schedules, tool limits and billing.

## 4. AI providers and governance
Proposed initial pilot: one approved low-cost provider/model and one low/medium-risk canonical advisory agent. Confirm adapter availability, authorized provider account, exact model ID, price, input/output token limits, timeout, tool restrictions, retention and independent provider usage cap. Existing OMP provider keys are not automatically authorized for Paperclip. Provider keys go only in the relevant backend secret store. No live key or provider call has been made. Do not use any default model name without provider validation. Introduce additional providers only on explicit authorization, never automatic failover to an unapproved paid model.
- Apply [approval schema](./paperclip-approval-schema.sql) to isolated OMP DB after DBA review. Confirm RLS, least privilege, durability and fail-closed behavior.
- Review [Phase 2 integration](./PAPERCLIP_INTEGRATION.md) for two distinct MFA admins, fixed advisory-only templates, durable atomic claims, reconciliation, explicit approval and dispatch caps.
- Heartbeat scheduler disable is not a universal stop: maintain agent-level pause, denied tools, manual wake permissions, provider limits and operator emergency stop on both systems. OMP stop does not cancel already running remote work.

## 5. Evidence gates — check only on actual verification
- [x] Roster plan reflects the 43 source registry entries, no invented IDs.
- [x] Four focused synthetic roster verification tests passed locally using Node 24 and temporary explicit TS imports.
- [x] Prior CI browser-server crash diagnosed; error handling and database-enabled full browser job repaired in source. Full hosted rerun required.
- [ ] Correct authorized Railway workspace, isolated budget and resource controls.
- [ ] Verify pinned artifact, deploy securely, test login, unauthenticated denial, restart, DB persistence and restored backup.
- [ ] OMP draft head green on hosted CI (including browser suite) and staged with private DB; verified schema privileges.
- [ ] Actual company identity, authenticated API, invalid-token and foreign-company rejection; 43/43 exact explicit roster mappings.
- [ ] All remote employees initially paused, no schedule or provider key; independently confirm caps and stop behavior.
- [ ] Approved provider/test budget and sandbox; test one synthetic advisory task via maker/checker, denial of self-approval, rejection, replay/concurrent approval, dispatch exactly once and remote issue verification.
- [ ] Test timeout/uncertain dispatch, reconciliation, emergency pause, evidence logs redacted, no side effects or unintended spend. No live external customer actions.
- [ ] Confirm actual pilot resource consumption, production cost estimate, security review, and separate explicit production go/no-go.
- [ ] Only then configure final DNS/TLS, merge/deploy production and monitor (separate authority).

Rollback staging: disable OMP writes, disable connector, pause remote agents and revoke staged pilot credential as authorized, retain audit evidence, back up staging DBs, stop staging workloads. Do not delete production or unrelated Railway services. Escalate uncertainty rather than replay a remote task.
