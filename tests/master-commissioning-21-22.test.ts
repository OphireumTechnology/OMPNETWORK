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
import { MultimediaStudioService, StudioPersistenceUnavailableError } from '../src/server/ai/studioService';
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

  // Client-provided length and checksum alone cannot establish stored-byte integrity
  const validSha = crypto.createHash('sha256').update('verified-video-bytes').digest('hex');
  const verified = await studio.registerAssetOrRenderJob({
    projectId: proj.id,
    kind: 'video',
    title: 'Master Cut Verified',
    storageKey: 'private/studio/master-cut.mp4',
    byteLength: 4_194_304,
    verifiedChecksumSha256: validSha,
    expectedVersion: 2,
    actor: 'producer@ophireum.test',
  });
  assert.equal(verified.asset?.providerStatus, 'unverified_storage_reference');
  assert.notEqual(verified.asset?.checksumSha256, validSha);
  assert.equal(verified.project?.version, 3);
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
