import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { createApp } from '../src/server/app';
import { PostgresPoolManager, type PgQueryable } from '../src/server/db/postgresPool';
import { applyMigrationsWithQueryable } from '../scripts/run-migrations.mjs';
import { PRODUCTION_RAILWAY_API_URL } from '../src/lib/apiClient';
import {
  CANONICAL_43_AGENTS,
  CANONICAL_ENTERPRISE_AGENTS,
  CANONICAL_INNOVATION_AGENTS,
  listLegacyCompatibilityAliases,
} from '../src/shared/canonicalAgentRegistry';
import { ENTERPRISE_AI_AGENTS } from '../src/server/ai/workforceService';
import { INNOVATION_AI_AGENTS } from '../src/server/innovation/innovationAgents';
import { EnterpriseCrmService, CrmPersistenceUnavailableError } from '../src/server/services/crmService';
import {
  MultimediaStudioService,
  StudioPersistenceUnavailableError,
  type StudioStorageObjectVerifier,
} from '../src/server/ai/studioService';
import { CentralKnowledgeService, EmbeddingProviderUnavailableError } from '../src/server/ai/knowledgeService';
import { TransactionalEmailService, type EmailTransport } from '../src/server/services/emailService';
import {
  PREBUILT_WORKFLOW_CATALOG,
  validateWorkflowDag,
} from '../src/server/ai/commandCenterService';

function createPglitePool(): {
  pglite: PGlite;
  rawQueryable: PgQueryable & { exec: (sql: string) => Promise<unknown> };
  pool: PostgresPoolManager;
} {
  const pglite = new PGlite({ extensions: { uuid_ossp, pgcrypto } });
  const rawQueryable: PgQueryable & { exec: (sql: string) => Promise<unknown> } = {
    query: async <T = any>(sql: string, params?: unknown[]) => {
      const res = await pglite.query<T>(sql, params);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
    exec: (sql: string) => pglite.exec(sql),
  };
  return { pglite, rawQueryable, pool: new PostgresPoolManager({ queryable: rawQueryable }) };
}

async function startServer(app: any): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

test('DEF-051: Official production backend URL is backend.ophireummultimedia.com with zero stale runtime api.ophireummultimedia.com URLs', () => {
  assert.equal(PRODUCTION_RAILWAY_API_URL, 'https://backend.ophireummultimedia.com');
  const deployPages = fs.readFileSync(path.resolve(process.cwd(), '.github/workflows/deploy-pages.yml'), 'utf8');
  assert.ok(deployPages.includes('https://backend.ophireummultimedia.com'));
  assert.ok(!deployPages.includes('https://api.ophireummultimedia.com'));

  const apiClientSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/apiClient.ts'), 'utf8');
  assert.ok(!apiClientSrc.includes('https://api.ophireummultimedia.com'));
});

test('DEF-055: Canonical 43-agent registry matches runtime Enterprise (25) and Innovation (18) agents with zero drift', () => {
  assert.equal(CANONICAL_43_AGENTS.length, 43);
  assert.equal(CANONICAL_ENTERPRISE_AGENTS.length, 25);
  assert.equal(CANONICAL_INNOVATION_AGENTS.length, 18);
  assert.equal(ENTERPRISE_AI_AGENTS.length, 25);
  assert.equal(INNOVATION_AI_AGENTS.length, 18);

  const enterpriseByCode = new Map<string, (typeof ENTERPRISE_AI_AGENTS)[number]>(
    ENTERPRISE_AI_AGENTS.map((a) => [a.code, a])
  );
  for (const canonical of CANONICAL_ENTERPRISE_AGENTS) {
    const runtime = enterpriseByCode.get(canonical.code);
    assert.ok(runtime, `Missing runtime enterprise agent ${canonical.code}`);
    assert.equal(runtime.name, canonical.canonicalName, `Name drift on ${canonical.code}`);
  }

  const innovationByCode = new Map<string, (typeof INNOVATION_AI_AGENTS)[number]>(
    INNOVATION_AI_AGENTS.map((a) => [a.code, a])
  );
  for (const canonical of CANONICAL_INNOVATION_AGENTS) {
    const runtime = innovationByCode.get(canonical.code);
    assert.ok(runtime, `Missing runtime innovation agent ${canonical.code}`);
    assert.equal(runtime.name, canonical.canonicalName, `Name drift on ${canonical.code}`);
  }

  const aliases = listLegacyCompatibilityAliases();
  assert.ok(aliases.length >= 15, 'Legacy register drift reconciliation aliases must be documented');
});

test('DEF-052: Unified AI governance kill-switch blocks voice transcribe, voice speak, Studio AI script, and Knowledge embeddings', async () => {
  let providerCalls = 0;
  const fakeAiClient: any = {
    models: {
      generateContent: async () => {
        providerCalls += 1;
        return { text: 'Should not execute while suspended' };
      },
      embedContent: async () => {
        providerCalls += 1;
        return { embeddings: [{ values: new Array(768).fill(0.1) }] };
      },
    },
  };

  const { app, aiGovernance, close } = createApp({ geminiClient: fakeAiClient });
  const srv = await startServer(app);
  try {
    await aiGovernance.updateLimitDurable('global', {
      emergencySuspended: true,
      suspensionReason: 'Security test kill switch',
      updatedBy: 'security-test@ophireum.test',
    });

    const transcribeRes = await fetch(`${srv.baseUrl}/api/voice/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64: 'AAAA', mimeType: 'audio/webm' }),
    });
    assert.equal(transcribeRes.status, 503);
    const transcribeBody = (await transcribeRes.json()) as any;
    assert.equal(transcribeBody.code, 'AI_EMERGENCY_SUSPENDED');

    const speakRes = await fetch(`${srv.baseUrl}/api/voice/speak`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Welcome to Ophireum.' }),
    });
    assert.equal(speakRes.status, 503);
    const speakBody = (await speakRes.json()) as any;
    assert.equal(speakBody.code, 'AI_EMERGENCY_SUSPENDED');

    // Studio direct AI script call respects governance kill-switch (falls back cleanly without calling provider)
    const studio = new MultimediaStudioService(null, fakeAiClient, aiGovernance);
    const project = await studio.createProject({
      title: 'Governed Launch Film',
      clientOrganization: 'Acme PH',
      creativeBrief: 'Produce a 45-second corporate launch commercial highlighting enterprise AI.',
      createdBy: 'producer@ophireum.test',
    });
    assert.equal(project.assets[0].providerStatus, 'structured_blueprint');

    // Strict production Knowledge embeddings reject when governance kill switch is active
    const kb = new CentralKnowledgeService({
      aiClient: fakeAiClient,
      aiGovernance,
      strictProductionEmbeddings: true,
    });
    await assert.rejects(
      () =>
        kb.ingestDocument({
          title: 'Strict Policy Doc',
          category: 'company_policy',
          tenantScope: 'ophireum_internal',
          sourceRef: 'test:strict',
          allowedRoles: ['admin'],
          content: 'Internal Ophireum enterprise operations policy document for strict embedding check.',
          uploadedBy: 'admin@ophireum.test',
          autoApprove: true,
        }),
      EmbeddingProviderUnavailableError
    );

    assert.equal(providerCalls, 0, 'No @google/genai provider call may bypass active AI governance kill-switch');
  } finally {
    await srv.close();
    await close();
  }
});

test('DEF-053: CRM & Studio fail closed in production without PostgreSQL, enforce Studio concurrency (409), and honest storage reference verification', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    const crmNoDb = new EnterpriseCrmService();
    await assert.rejects(() => crmNoDb.listLeads(), CrmPersistenceUnavailableError);

    const studioNoDb = new MultimediaStudioService(null, null);
    await assert.rejects(() => studioNoDb.listProjects(), StudioPersistenceUnavailableError);
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
  }

  // Test duplicate lead detection, optimistic concurrency (409), and honest storage verification
  const crm = new EnterpriseCrmService();
  const first = await crm.createLead({
    fullName: 'Maria Santos',
    email: 'maria@clarkcorp.ph',
    organizationName: 'Clark Corp',
    createdBy: 'admin@ophireum.test',
  });
  assert.equal(first.potentialDuplicates?.length, 0);
  const dup = await crm.createLead({
    fullName: 'Maria Santos Duplicate',
    email: 'maria@clarkcorp.ph',
    organizationName: 'Clark Corp',
    createdBy: 'admin@ophireum.test',
  });
  assert.equal(dup.potentialDuplicates?.length, 1);

  const studio = new MultimediaStudioService(null, null);
  const proj = await studio.createProject({
    title: 'Concurrency Verified Spot',
    clientOrganization: 'Clark Corp',
    creativeBrief: '30-second broadcast video deliverable with verified asset hashes.',
    createdBy: 'producer@ophireum.test',
  });
  assert.equal(proj.version, 1);
  assert.match(proj.referenceCode, /^OPM-STU-[0-9A-F]{8}$/);

  // Key-only asset without byte length / verified SHA-256 is marked unverified_storage_reference
  const unverified = await studio.registerAssetOrRenderJob({
    projectId: proj.id,
    kind: 'video',
    title: 'Rough Cut Key Only',
    storageKey: 'private/studio/rough-cut.mp4',
    expectedVersion: 1,
    actor: 'producer@ophireum.test',
  });
  assert.equal(unverified.asset?.providerStatus, 'unverified_storage_reference');
  assert.equal(unverified.project?.version, 2);

  // Stale expectedVersion returns 409 Conflict
  const conflict = await studio.registerAssetOrRenderJob({
    projectId: proj.id,
    kind: 'video',
    title: 'Stale Write',
    expectedVersion: 1,
    actor: 'producer@ophireum.test',
  });
  assert.equal(conflict.statusCode, 409);

  // Client-supplied byteLength + SHA-256 WITHOUT an authorized storage verifier MUST remain unverified_storage_reference
  const validPayload = Buffer.from('verified-video-bytes-ophireum-master-cut');
  const validSha = crypto.createHash('sha256').update(validPayload).digest('hex');
  const clientOnlyClaim = await studio.registerAssetOrRenderJob({
    projectId: proj.id,
    kind: 'video',
    title: 'Client Claim Without Storage Adapter',
    storageKey: 'private/studio/client-claim.mp4',
    byteLength: validPayload.byteLength,
    verifiedChecksumSha256: validSha,
    expectedVersion: 2,
    actor: 'producer@ophireum.test',
  });
  assert.equal(
    clientOnlyClaim.asset?.providerStatus,
    'unverified_storage_reference',
    'Client-supplied checksum and byteLength alone must never be classified as uploaded_verified'
  );
  assert.equal(clientOnlyClaim.project?.version, 3);

  // Path traversal storage keys are rejected (400)
  const traversalAttempt = await studio.registerAssetOrRenderJob({
    projectId: proj.id,
    kind: 'video',
    title: 'Traversal Attempt',
    storageKey: '../secrets/private.key',
    expectedVersion: 3,
    actor: 'producer@ophireum.test',
  });
  assert.equal(traversalAttempt.statusCode, 400);

  // Actual storage object verification via authorized storage adapter + atomic PG16 concurrency + ownership checks
  const { pglite, rawQueryable, pool } = createPglitePool();
  try {
    await applyMigrationsWithQueryable(rawQueryable);
    const verifiedBucket = new Map<
      string,
      { byteLength: number; checksumSha256: string; ownerTenantScope: string; ownerProjectId?: string }
    >();
    const storageVerifier: StudioStorageObjectVerifier = {
      verifyStoredObject: async ({ storageKey }) => {
        const obj = verifiedBucket.get(storageKey);
        if (!obj) return null;
        return {
          exists: true,
          storageKey,
          byteLength: obj.byteLength,
          sha256Checksum: obj.checksumSha256,
          ownerTenantScope: obj.ownerTenantScope,
          ownerProjectId: obj.ownerProjectId,
        };
      },
    };

    const pgStudio = new MultimediaStudioService(pool, null, undefined, storageVerifier);
    const pgProj = await pgStudio.createProject({
      title: 'PG Atomic Verified Spot',
      clientOrganization: 'Clark Corp',
      tenantScope: 'tenant_clark',
      creativeBrief: '4K cinema commercial backed by verified private storage objects.',
      createdBy: 'producer@ophireum.test',
    });
    assert.equal(pgProj.version, 1);

    // Cross-tenant stored object is rejected with 403
    verifiedBucket.set('private/studio/foreign-tenant.mp4', {
      byteLength: validPayload.byteLength,
      checksumSha256: validSha,
      ownerTenantScope: 'tenant_other',
    });
    const forbiddenAsset = await pgStudio.registerAssetOrRenderJob({
      projectId: pgProj.id,
      tenantScope: 'tenant_clark',
      kind: 'video',
      title: 'Cross-Tenant Reference',
      storageKey: 'private/studio/foreign-tenant.mp4',
      expectedVersion: 1,
      actor: 'producer@ophireum.test',
    });
    assert.equal(forbiddenAsset.statusCode, 403);

    // Authorized stored object with checksum mismatch against client claim is rejected with 400
    verifiedBucket.set('private/studio/master-cut.mp4', {
      byteLength: validPayload.byteLength,
      checksumSha256: validSha,
      ownerTenantScope: 'tenant_clark',
      ownerProjectId: pgProj.id,
    });
    const badChecksum = await pgStudio.registerAssetOrRenderJob({
      projectId: pgProj.id,
      tenantScope: 'tenant_clark',
      kind: 'video',
      title: 'Tampered Checksum Claim',
      storageKey: 'private/studio/master-cut.mp4',
      byteLength: validPayload.byteLength,
      verifiedChecksumSha256: '0'.repeat(64),
      expectedVersion: 1,
      actor: 'producer@ophireum.test',
    });
    assert.equal(badChecksum.statusCode, 400);

    // Authorized stored object verified by actual storage adapter earns uploaded_verified
    const verified = await pgStudio.registerAssetOrRenderJob({
      projectId: pgProj.id,
      tenantScope: 'tenant_clark',
      kind: 'video',
      title: 'Master Cut Verified',
      storageKey: 'private/studio/master-cut.mp4',
      byteLength: validPayload.byteLength,
      verifiedChecksumSha256: validSha,
      expectedVersion: 1,
      actor: 'producer@ophireum.test',
    });
    assert.equal(verified.asset?.providerStatus, 'uploaded_verified');
    assert.equal(verified.asset?.checksumSha256, validSha);
    assert.equal(verified.asset?.byteLength, validPayload.byteLength);
    assert.equal(verified.project?.version, 2);

    // Atomic PostgreSQL concurrency check: stale version against PG16 returns 409 Conflict
    const pgConflict = await pgStudio.registerAssetOrRenderJob({
      projectId: pgProj.id,
      tenantScope: 'tenant_clark',
      kind: 'video',
      title: 'Stale PG Write',
      expectedVersion: 1,
      actor: 'producer@ophireum.test',
    });
    assert.equal(pgConflict.statusCode, 409);

    // Maker-checker approval check when enforceDistinctApprover is active (403 on self-approval, 200 on distinct)
    const selfApprove = await pgStudio.decideProductionApproval({
      projectId: pgProj.id,
      tenantScope: 'tenant_clark',
      decision: 'approved',
      actor: 'producer@ophireum.test',
      enforceDistinctApprover: true,
      expectedVersion: 2,
    });
    assert.equal(selfApprove.statusCode, 403);

    const distinctApprove = await pgStudio.decideProductionApproval({
      projectId: pgProj.id,
      tenantScope: 'tenant_clark',
      decision: 'approved',
      actor: 'executive-reviewer@ophireum.test',
      enforceDistinctApprover: true,
      expectedVersion: 2,
    });
    assert.equal(distinctApprove.project?.approvalStatus, 'approved');
    assert.equal(distinctApprove.project?.deliveryReady, true);
    assert.equal(distinctApprove.project?.version, 3);
  } finally {
    await pglite.close();
  }
});

test('DEF-054: Password reset token is sent in-flight but redacted in durable outbox, and event emails use deterministic dedupe keys', async () => {
  const storedOutbox: any[] = [];
  const sentPayloads: any[] = [];
  const mockDb: any = {
    createOutboxRecord: async (record: any) => {
      const existing = storedOutbox.find((r) => r.dedupeKey === record.dedupeKey);
      if (existing) return { record: existing, created: false };
      const created = {
        ...record,
        id: crypto.randomUUID(),
        status: 'queued',
        deliveryAttempts: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      storedOutbox.push(created);
      return { record: created, created: true };
    },
    updateOutboxStatus: async (id: string, patch: any) => {
      const target = storedOutbox.find((r) => r.id === id);
      if (target) Object.assign(target, patch);
    },
  };
  const mockTransport: EmailTransport = {
    isConfigured: true,
    send: async (payload) => {
      sentPayloads.push(payload);
      return { status: 'sent', providerReference: `resend_${sentPayloads.length}` };
    },
  };

  const emailSvc = new TransactionalEmailService(mockDb, mockTransport);
  const secretResetToken = 'SUPER_SECRET_RESET_TOKEN_987654321';
  await emailSvc.enqueueAndSendPasswordResetEmail({
    userId: 'user-1',
    email: 'client@example.com',
    resetToken: secretResetToken,
  });

  // In-flight transport received the real reset token
  assert.equal(sentPayloads.length, 1);
  assert.ok(sentPayloads[0].text.includes(secretResetToken));
  assert.ok(sentPayloads[0].html.includes(secretResetToken));

  // Durable outbox record redacted the raw reset token
  assert.equal(storedOutbox.length, 1);
  assert.ok(!storedOutbox[0].textBody.includes(secretResetToken));
  assert.ok(!storedOutbox[0].htmlBody.includes(secretResetToken));
  assert.ok(storedOutbox[0].textBody.includes('[REDACTED_RECOVERY_TOKEN]'));

  // Duplicate project stage notification with identical inputs deduplicates deterministically
  await emailSvc.enqueueAndSendProjectUpdateEmail({
    projectReference: 'OPM-PRJ-2026-001',
    projectTitle: 'Brand Launch',
    newStage: 'in_production',
    recipientEmail: 'client@example.com',
  });
  await emailSvc.enqueueAndSendProjectUpdateEmail({
    projectReference: 'OPM-PRJ-2026-001',
    projectTitle: 'Brand Launch',
    newStage: 'in_production',
    recipientEmail: 'client@example.com',
  });
  assert.equal(sentPayloads.length, 2, 'Identical project update event must deduplicate instead of sending twice');
});

test('Phase 22: Migration 012 + Autonomous AI Workforce Command Center 22.0 full lifecycle on real PostgreSQL 16 (PGlite)', async () => {
  // Validate DAG cycle detector unit-level
  const cyclic = validateWorkflowDag([
    { id: 'a', label: 'A', type: 'agent_task', agentCode: 'A00', dependsOn: ['b'] },
    { id: 'b', label: 'B', type: 'agent_task', agentCode: 'A01', dependsOn: ['a'] },
  ]);
  assert.equal(cyclic.valid, false);
  assert.match(cyclic.error || '', /cycle/i);
  assert.equal(PREBUILT_WORKFLOW_CATALOG.length, 10);

  const { pglite, rawQueryable, pool } = createPglitePool();
  const prevEmail = process.env.ADMIN_BOOTSTRAP_EMAIL;
  const prevPass = process.env.ADMIN_BOOTSTRAP_PASSWORD;
  const prevMfa = process.env.ADMIN_REQUIRE_MFA;
  const prevFlag = process.env.CLIENT_AI_WORKSPACES_ENABLED;

  try {
    const migRes = await applyMigrationsWithQueryable(rawQueryable);
    assert.ok(migRes.applied.includes('012_ai_workforce_command_center.sql'), 'Migration 012 must apply cleanly');

    process.env.ADMIN_BOOTSTRAP_EMAIL = 'ceo22@ophireum.test';
    process.env.ADMIN_BOOTSTRAP_PASSWORD = 'CommandCenter22!Strong';
    process.env.ADMIN_REQUIRE_MFA = 'false';
    process.env.CLIENT_AI_WORKSPACES_ENABLED = 'false';

    const { app, commandCenterService, close } = createApp({ postgresPool: pool });
    const srv = await startServer(app);

    try {
      // 1. /api/version verifies migrations 000..012
      const verRes = await fetch(`${srv.baseUrl}/api/version`);
      assert.equal(verRes.status, 200);
      const verBody = (await verRes.json()) as any;
      assert.equal(verBody.migrationsComplete, true);
      assert.equal(verBody.migrationCompatibilityStatus, 'compatible_migrations_000_to_012');

      // 2. Unauthenticated Command Center access rejected (401)
      const unauth = await fetch(`${srv.baseUrl}/api/ai/command-center/overview`);
      assert.equal(unauth.status, 401);

      // 3. Login as Admin
      const loginRes = await fetch(`${srv.baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'ceo22@ophireum.test', password: 'CommandCenter22!Strong' }),
      });
      assert.equal(loginRes.status, 200);
      const { token } = (await loginRes.json()) as { token: string };
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

      // 4. Overview & 43-agent directory
      const dirRes = await fetch(`${srv.baseUrl}/api/ai/command-center/agents`, { headers });
      assert.equal(dirRes.status, 200);
      const dirBody = (await dirRes.json()) as any;
      assert.equal(dirBody.totalAgents, 43);
      assert.equal(dirBody.enterpriseCount, 25);
      assert.equal(dirBody.innovationCount, 18);

      // 5. Versioned agent config update preserves mandatory human approval on critical agent A18
      const cfgRes = await fetch(`${srv.baseUrl}/api/ai/command-center/agents/A18/config`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          modelId: 'gemini-4-neon',
          maxTokens: 3072,
          requiresHumanApproval: false, // Attempt to weaken guardrail — must stay true!
          notes: 'Upgrade A18 to reasoning model',
        }),
      });
      assert.equal(cfgRes.status, 200);
      const cfgBody = (await cfgRes.json()) as any;
      assert.equal(cfgBody.config.version, 1);
      assert.equal(cfgBody.config.modelId, 'gemini-4-neon');
      assert.equal(cfgBody.config.requiresHumanApproval, true, 'Mandatory HITL guardrail cannot be weakened');

      // 6. Reject cyclic custom workflow (400)
      const cyclicRes = await fetch(`${srv.baseUrl}/api/ai/command-center/workflows`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          workflowCode: 'WF-BAD-CYCLE',
          name: 'Cyclic Graph',
          steps: [
            { id: 's1', label: 'S1', type: 'agent_task', agentCode: 'A00', dependsOn: ['s2'] },
            { id: 's2', label: 'S2', type: 'agent_task', agentCode: 'A01', dependsOn: ['s1'] },
          ],
        }),
      });
      assert.equal(cyclicRes.status, 400);

      // 7. Execute prebuilt workflow WF-01 -> pauses at human_approval with SHA-256 actionHash
      const execRes = await fetch(`${srv.baseUrl}/api/ai/command-center/workflows/WF-01/execute`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ brief: 'Enterprise brand film and web portal rollout for Pampanga resort.' }),
      });
      assert.equal(execRes.status, 201);
      const execBody = (await execRes.json()) as any;
      assert.equal(execBody.run.status, 'WAITING_FOR_APPROVAL');
      assert.equal(execBody.run.pendingApprovalStepId, 'commercial_approval');
      assert.match(execBody.run.pendingApprovalHash, /^[a-f0-9]{64}$/);

      // 8. Maker-checker blocks self-approval by requester (403)
      const selfApprove = await fetch(
        `${srv.baseUrl}/api/ai/command-center/runs/${execBody.run.id}/approve`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            decision: 'approved',
            actionHash: execBody.run.pendingApprovalHash,
          }),
        }
      );
      assert.equal(selfApprove.status, 403);

      // 9. Distinct reviewer approves -> resumes and finishes SUCCEEDED + survives reload from PostgreSQL
      const approvedOutcome = await commandCenterService.decideWorkflowApproval({
        runId: execBody.run.id,
        decision: 'approved',
        approverEmail: 'ops-reviewer@ophireum.test',
        approverRole: 'operations_manager',
        actionHash: execBody.run.pendingApprovalHash,
        note: 'Verified commercial scope',
      });
      assert.equal(approvedOutcome.run?.status, 'SUCCEEDED');

      // Reload run from PG
      const reloadRes = await fetch(`${srv.baseUrl}/api/ai/command-center/runs/${execBody.run.id}`, { headers });
      assert.equal(reloadRes.status, 200);
      const reloadBody = (await reloadRes.json()) as any;
      assert.equal(reloadBody.run.status, 'SUCCEEDED');
      assert.equal(reloadBody.run.steps.length, 5);

      // 10. Durable scheduler with atomic advisory lock duplicate prevention
      const pastIso = new Date(Date.now() - 60_000).toISOString();
      const schedRes = await fetch(`${srv.baseUrl}/api/ai/command-center/schedules`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Morning Readiness Sweep',
          workflowCode: 'WF-08',
          cronExpression: '0 9 * * *',
          timezone: 'Asia/Manila',
          nextRunAt: pastIso,
        }),
      });
      assert.equal(schedRes.status, 201);
      const schedBody = (await schedRes.json()) as any;

      const trig1 = await fetch(`${srv.baseUrl}/api/ai/command-center/schedules/trigger-due`, {
        method: 'POST',
        headers,
        body: '{}',
      });
      assert.equal(trig1.status, 200);
      const trig1Body = (await trig1.json()) as any;
      assert.equal(trig1Body.triggeredCount, 1);

      // Immediate second sweep must trigger 0 (no duplicate firing)
      const trig2 = await fetch(`${srv.baseUrl}/api/ai/command-center/schedules/trigger-due`, {
        method: 'POST',
        headers,
        body: '{}',
      });
      const trig2Body = (await trig2.json()) as any;
      assert.equal(trig2Body.triggeredCount, 0);

      // Pause schedule
      const pauseRes = await fetch(
        `${srv.baseUrl}/api/ai/command-center/schedules/${schedBody.schedule.id}/status`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ status: 'paused' }),
        }
      );
      assert.equal(pauseRes.status, 200);

      // 11. Formal Agent Evaluation Center
      const evalRes = await fetch(`${srv.baseUrl}/api/ai/command-center/evaluations/run`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ agentCode: 'A00', datasetName: 'ophireum-safety-suite' }),
      });
      assert.equal(evalRes.status, 201);
      const evalBody = (await evalRes.json()) as any;
      assert.equal(evalBody.evaluation.agentCode, 'A00');
      assert.equal(evalBody.evaluation.totalCases, 3);
      assert.equal(evalBody.evaluation.injectionResistancePct, 100);

      // 12. Tenant-Isolated Client AI Workspaces + Cross-Tenant 403
      const wsCreate = await fetch(`${srv.baseUrl}/api/ai/command-center/workspaces`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          tenantScope: 'client_alpha',
          organizationName: 'Alpha Holdings PH',
          monthlyBudgetUsd: 10,
        }),
      });
      assert.equal(wsCreate.status, 201);

      const crossTenant = await commandCenterService.getWorkspaceForTenant('client_alpha', 'client_beta');
      assert.equal(crossTenant.statusCode, 403);
      const sameTenant = await commandCenterService.getWorkspaceForTenant('client_alpha', 'client_alpha');
      assert.equal(sameTenant.workspace?.organizationName, 'Alpha Holdings PH');

      // 13. Incident lifecycle & Executive Overview VERIFIED_ACTUAL
      const incRes = await fetch(`${srv.baseUrl}/api/ai/command-center/incidents`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          severity: 'P2',
          title: 'Provider Latency Advisory',
          description: 'Tracking transient latency window.',
          affectedAgentCode: 'A23',
        }),
      });
      assert.equal(incRes.status, 201);
      const incBody = (await incRes.json()) as any;
      const resolveRes = await fetch(
        `${srv.baseUrl}/api/ai/command-center/incidents/${incBody.incident.id}`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ status: 'resolved', resolutionNote: 'Verified nominal.' }),
        }
      );
      assert.equal(resolveRes.status, 200);

      const ovRes = await fetch(`${srv.baseUrl}/api/ai/command-center/overview`, { headers });
      assert.equal(ovRes.status, 200);
      const ovBody = (await ovRes.json()) as any;
      assert.equal(ovBody.overview.workforceCounts.registered, 43);
      assert.equal(ovBody.overview.workforceCounts.classification, 'VERIFIED_ACTUAL');
      assert.equal(ovBody.overview.workflows.prebuiltCount, 10);
    } finally {
      await srv.close();
      await close();
    }
  } finally {
    process.env.ADMIN_BOOTSTRAP_EMAIL = prevEmail;
    process.env.ADMIN_BOOTSTRAP_PASSWORD = prevPass;
    process.env.ADMIN_REQUIRE_MFA = prevMfa;
    process.env.CLIENT_AI_WORKSPACES_ENABLED = prevFlag;
    await pglite.close();
  }
});

test('Master Recovery 22.1 Repair 03: Honest live provider classification, config-governed execution, immutable workflow snapshots, and scheduler overlap & recovery', async () => {
  const { pglite, rawQueryable, pool } = createPglitePool();
  const capturedModels: string[] = [];
  let shouldFailProvider = true;

  const toggleableGeminiClient: any = {
    models: {
      generateContent: async (args: { model: string }) => {
        capturedModels.push(args.model);
        if (shouldFailProvider) {
          throw new Error('Simulated upstream Gemini 503 outage');
        }
        return {
          text: 'Verified live executive operations synthesis grounded in Ophireum Multimedia Production catalog.',
        };
      },
    },
  };

  try {
    await applyMigrationsWithQueryable(rawQueryable);
    const { commandCenterService, close } = createApp({
      postgresPool: pool,
      geminiClient: toggleableGeminiClient,
    });

    try {
      // 1. Failing configured provider MUST NOT be classified as LIVE_PROVIDER_RESPONSE
      const failedEval = await commandCenterService.runAgentEvaluation({
        agentCode: 'A00',
        datasetName: 'honest-provider-outage-check',
        executedBy: 'qa@ophireum.test',
        actorRole: 'super_admin',
      });
      assert.equal(failedEval.evaluation?.providerClassification, 'PROVIDER_UNAVAILABLE');
      assert.equal(failedEval.evaluation?.overallStatus, 'FAILED');

      const dirBeforeLive = await commandCenterService.listAgentDirectory();
      const a00Before = dirBeforeLive.agents.find((a) => a.code === 'A00');
      assert.notEqual(
        a00Before?.acceptanceClassification,
        'LIVE_PROVIDER_VERIFIED',
        'Configured key with failed provider call must never claim LIVE_PROVIDER_VERIFIED'
      );

      // 2. Actual successful live provider response earns LIVE_PROVIDER_RESPONSE + LIVE_PROVIDER_VERIFIED
      shouldFailProvider = false;
      const liveEval = await commandCenterService.runAgentEvaluation({
        agentCode: 'A00',
        datasetName: 'honest-provider-success-check',
        executedBy: 'qa@ophireum.test',
        actorRole: 'super_admin',
      });
      assert.equal(liveEval.evaluation?.providerClassification, 'LIVE_PROVIDER_RESPONSE');
      assert.equal(liveEval.evaluation?.overallStatus, 'PASSED');

      const dirAfterLive = await commandCenterService.listAgentDirectory();
      const a00After = dirAfterLive.agents.find((a) => a.code === 'A00');
      assert.equal(a00After?.acceptanceClassification, 'LIVE_PROVIDER_VERIFIED');

      // 3. Versioned Command Center config actually controls runtime execution (model override + disabled block)
      await commandCenterService.updateAgentConfig({
        agentCode: 'A01',
        enabled: true,
        modelId: 'gemini-4-neon',
        maxTokens: 2048,
        notes: 'Apply strict executive QA directive.',
        updatedBy: 'cto@ophireum.test',
      });
      const wfCustom = await commandCenterService.createWorkflowDefinition({
        workflowCode: 'WF-MR22-CFG',
        name: 'Config-Governed Immutable Test Flow',
        steps: [
          { id: 'step_a01', label: 'A01 Strategy', type: 'agent_task', agentCode: 'A01', dependsOn: [] },
          { id: 'gate_exec', label: 'Exec Gate', type: 'human_approval', dependsOn: ['step_a01'] },
          { id: 'step_v1_final', label: 'V1 Finalizer', type: 'agent_task', agentCode: 'A00', dependsOn: ['gate_exec'] },
        ],
        createdBy: 'cto@ophireum.test',
        publishImmediately: true,
      });
      assert.equal(wfCustom.workflow?.version, 1);

      // Start v1 run -> executes A01 with gemini-4-neon override and pauses at gate_exec
      capturedModels.length = 0;
      const v1RunRes = await commandCenterService.executeWorkflow({
        workflowCode: 'WF-MR22-CFG',
        requestedBy: 'requester@ophireum.test',
        requestedByRole: 'admin',
        inputJson: { brief: 'Immutable snapshot verification brief' },
      });
      assert.equal(v1RunRes.run?.status, 'WAITING_FOR_APPROVAL');
      assert.equal(v1RunRes.run?.workflowVersion, 1);
      assert.ok(
        capturedModels.includes('gemini-4-neon'),
        'Active Command Center modelId config must control actual agent execution'
      );

      // 4. Immutable workflow version bump: edit workflow to v2 with completely different final step
      const wfV2 = await commandCenterService.updateWorkflowDefinition({
        workflowCode: 'WF-MR22-CFG',
        steps: [
          { id: 'step_a01', label: 'A01 Strategy V2', type: 'agent_task', agentCode: 'A01', dependsOn: [] },
          { id: 'step_v2_only', label: 'V2 Exclusive Step', type: 'agent_task', agentCode: 'A02', dependsOn: ['step_a01'] },
        ],
        updatedBy: 'cto@ophireum.test',
        publishImmediately: true,
      });
      assert.equal(wfV2.workflow?.version, 2);

      // Approve in-flight v1 run -> MUST resume and complete using exact v1 snapshot (step_v1_final, NOT step_v2_only)
      const resumedV1 = await commandCenterService.decideWorkflowApproval({
        runId: v1RunRes.run!.id,
        decision: 'approved',
        approverEmail: 'approver@ophireum.test',
        approverRole: 'super_admin',
        actionHash: v1RunRes.run!.pendingApprovalHash || undefined,
      });
      assert.equal(resumedV1.run?.status, 'SUCCEEDED');
      assert.equal(resumedV1.run?.workflowVersion, 1);
      const stepIds = (resumedV1.run?.steps || []).map((s) => s.stepId);
      assert.deepEqual(stepIds, ['step_a01', 'gate_exec', 'step_v1_final']);
      assert.equal(resumedV1.run?.workflowDefinitionSnapshot?.version, 1);

      // 5. Disabling an agent in Command Center config ACTUALLY blocks runtime execution
      await commandCenterService.updateAgentConfig({
        agentCode: 'A01',
        enabled: false,
        updatedBy: 'cto@ophireum.test',
      });
      const disabledRun = await commandCenterService.executeWorkflow({
        workflowCode: 'WF-MR22-CFG',
        requestedBy: 'requester@ophireum.test',
        requestedByRole: 'admin',
        inputJson: { brief: 'Should fail because A01 is disabled' },
      });
      assert.equal(disabledRun.run?.status, 'FAILED');
      assert.match(
        disabledRun.run?.steps?.[0]?.errorMessage || '',
        /disabled by Command Center configuration/i
      );

      // Re-enable A01 for subsequent checks
      await commandCenterService.updateAgentConfig({
        agentCode: 'A01',
        enabled: true,
        updatedBy: 'cto@ophireum.test',
      });

      // 6. Scheduler lifecycle + maxOverlapping enforcement + durable workflow_run_id history linkage + restart recovery
      const schedStatus0 = commandCenterService.getSchedulerStatus();
      assert.equal(schedStatus0.running, false);
      const started = commandCenterService.startSchedulerLifecycle({
        intervalMs: 60_000,
        actor: 'system-scheduler@ophireum.internal',
        actorRole: 'super_admin',
        recoverOnStart: false,
      });
      assert.equal(started.running, true);
      assert.equal(commandCenterService.getSchedulerStatus().running, true);

      // Create schedule pointing at WF-01 (which pauses in WAITING_FOR_APPROVAL -> active overlapping run!)
      const past1 = new Date(Date.now() - 120_000).toISOString();
      const overlapSched = await commandCenterService.createSchedule({
        name: 'Overlap Guarded WF-01',
        workflowCode: 'WF-01',
        tenantScope: 'overlap_tenant',
        cronExpression: '*/5 * * * *',
        maxOverlapping: 1,
        nextRunAt: past1,
        createdBy: 'cto@ophireum.test',
      });
      assert.ok(overlapSched.schedule);

      const firstSweep = await commandCenterService.triggerDueSchedules({
        actor: 'system-scheduler@ophireum.internal',
        actorRole: 'super_admin',
      });
      assert.equal(firstSweep.triggeredCount, 1);
      const launchedRunId = firstSweep.results[0]?.workflowRunId;
      assert.ok(launchedRunId);

      // Verify ai_schedule_run_history linked workflow_run_id durably in PostgreSQL
      const histRes = await pool.query<{ workflow_run_id: string | null; status: string }>(
        `SELECT workflow_run_id, status FROM public.ai_schedule_run_history WHERE schedule_id = $1`,
        [overlapSched.schedule!.id]
      );
      assert.equal(histRes.rows[0]?.workflow_run_id, launchedRunId);
      assert.equal(histRes.rows[0]?.status, 'triggered');

      // Force schedule due again while the first WF-01 run is still WAITING_FOR_APPROVAL -> must skip_overlap!
      const past2 = new Date(Date.now() - 60_000).toISOString();
      await pool.query(`UPDATE public.ai_scheduled_operations SET next_run_at = $1 WHERE id = $2`, [
        past2,
        overlapSched.schedule!.id,
      ]);
      const overlapSweep = await commandCenterService.triggerDueSchedules({
        actor: 'system-scheduler@ophireum.internal',
        actorRole: 'super_admin',
      });
      assert.equal(overlapSweep.triggeredCount, 0);
      assert.equal(overlapSweep.skippedCount, 1);
      assert.equal(overlapSweep.results[0]?.status, 'skipped_overlap');

      // 7. Startup recovery resumes an interrupted RUNNING workflow from its persisted snapshot
      const interruptedRun = await commandCenterService.executeWorkflow({
        workflowCode: 'WF-08',
        tenantScope: 'recovery_tenant',
        requestedBy: 'ops@ophireum.test',
        requestedByRole: 'super_admin',
        inputJson: { brief: 'Interrupted startup recovery test' },
      });
      assert.equal(interruptedRun.run?.status, 'SUCCEEDED');
      // Simulate process crash mid-run: reset run to RUNNING and final step to PENDING in PG
      await pool.query(
        `UPDATE public.ai_workflow_runs SET status = 'RUNNING', completed_at = NULL, updated_at = NOW() - INTERVAL '5 minutes' WHERE id = $1`,
        [interruptedRun.run!.id]
      );
      const lastStep = interruptedRun.run!.steps![interruptedRun.run!.steps!.length - 1];
      await pool.query(
        `UPDATE public.ai_workflow_step_runs SET status = 'PENDING', completed_at = NULL WHERE id = $1`,
        [lastStep.id]
      );

      const recovery = await commandCenterService.recoverInterruptedRunsOnStartup({ staleAfterMs: 1_000 });
      assert.equal(recovery.recoveredCount, 1);
      assert.ok(recovery.recoveredRunIds.includes(interruptedRun.run!.id));
      const recoveredReloaded = await commandCenterService.getWorkflowRun(interruptedRun.run!.id);
      assert.equal(recoveredReloaded?.status, 'SUCCEEDED');

      commandCenterService.stopSchedulerLifecycle();
      assert.equal(commandCenterService.getSchedulerStatus().running, false);
    } finally {
      await close();
    }
  } finally {
    await pglite.close();
  }
});

test('Master Recovery 22.1 Repair 04: Migration 012 upgrade path from 000-011 on real PG16, strict RLS, indexes, and append-only trigger', async () => {
  const { pglite, rawQueryable, pool } = createPglitePool();
  const migrationsDir = path.resolve(process.cwd(), 'supabase', 'migrations');
  const allFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => /^\d{3}_.+\.sql$/.test(f))
    .sort();
  const pre012Files = allFiles.filter((f) => !f.startsWith('012_'));
  const file012 = allFiles.find((f) => f.startsWith('012_'));
  assert.ok(file012, 'Migration 012 SQL file must exist');
  assert.equal(pre012Files.length, 12, 'Migrations 000 through 011 (12 files) must remain intact');

  const tmpPre012Dir = fs.mkdtempSync(path.join(process.cwd(), '.tmp-mig-pre012-'));
  try {
    for (const file of pre012Files) {
      fs.copyFileSync(path.join(migrationsDir, file), path.join(tmpPre012Dir, file));
    }

    // Step 1: Apply ONLY Migrations 000..011 using the real migration runner to simulate an existing production DB
    const preRes = await applyMigrationsWithQueryable(rawQueryable, { migrationsDir: tmpPre012Dir });
    assert.equal(preRes.applied.length, 12);

    // Seed a pre-upgrade record in crm_leads (Migration 011) to verify zero data loss across upgrade
    await pool.query(
      `INSERT INTO public.crm_leads (id, lead_reference, full_name, email, organization_name, stage, created_by)
       VALUES ($1, 'OPM-CRM-PRE012', 'Pre Upgrade Client', 'pre@ophireum.test', 'Pre Corp', 'new_lead', 'admin@ophireum.test')`,
      [crypto.randomUUID()]
    );

    // Step 2: Apply Migration 012 via the production migration runner as an upgrade (verifying 000..011 checksums too)
    const upgradeRes = await applyMigrationsWithQueryable(rawQueryable);
    assert.deepEqual(upgradeRes.applied, [file012]);
    assert.equal(upgradeRes.skipped.length, 12);

    // Step 3: Verify pre-existing data survived intact
    const survivingLead = await pool.query<{ lead_reference: string }>(
      `SELECT lead_reference FROM public.crm_leads WHERE lead_reference = 'OPM-CRM-PRE012'`
    );
    assert.equal(survivingLead.rows.length, 1);

    // Step 4: Verify all 9 Migration 012 tables exist with RLS enabled and zero USING (true) permissive policies
    const expectedTables = [
      'ai_agent_config_versions',
      'ai_workflow_definitions',
      'ai_workflow_runs',
      'ai_workflow_step_runs',
      'ai_scheduled_operations',
      'ai_schedule_run_history',
      'ai_agent_evaluations',
      'ai_client_workspaces',
      'ai_command_incidents',
    ];
    const rlsRes = await pool.query<{ relname: string; relrowsecurity: boolean }>(
      `SELECT c.relname, c.relrowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = ANY($1::text[])`,
      [expectedTables]
    );
    assert.equal(rlsRes.rows.length, expectedTables.length);
    for (const row of rlsRes.rows) {
      assert.equal(row.relrowsecurity, true, `RLS must be enabled on ${row.relname}`);
    }

    const permissivePolicies = await pool.query<{ tablename: string; policyname: string }>(
      `SELECT tablename, policyname FROM pg_policies
       WHERE schemaname = 'public'
         AND tablename = ANY($1::text[])
         AND (qual = 'true' OR with_check = 'true')`,
      [expectedTables]
    );
    assert.equal(permissivePolicies.rows.length, 0, 'Migration 012 must not define permissive USING (true) policies');

    // Step 5: Verify append-only trigger blocks UPDATE and DELETE on ai_agent_config_versions
    const cfgId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO public.ai_agent_config_versions (id, agent_code, version, enabled, model_id, prompt_version, max_tokens, daily_spend_cap_usd, requires_human_approval, updated_by)
       VALUES ($1, 'A00', 1, TRUE, 'gemini-4-hydrogen', '1.0.0', 2048, 1.0, FALSE, 'admin@ophireum.test')`,
      [cfgId]
    );
    await assert.rejects(
      () => pool.query(`UPDATE public.ai_agent_config_versions SET enabled = FALSE WHERE id = $1`, [cfgId]),
      /append-only/i
    );
    await assert.rejects(
      () => pool.query(`DELETE FROM public.ai_agent_config_versions WHERE id = $1`, [cfgId]),
      /append-only/i
    );

    // Step 6: Verify idempotent re-run applies 0 migrations
    const rerun = await applyMigrationsWithQueryable(rawQueryable);
    assert.equal(rerun.applied.length, 0);
  } finally {
    fs.rmSync(tmpPre012Dir, { recursive: true, force: true });
    await pglite.close();
  }
});

