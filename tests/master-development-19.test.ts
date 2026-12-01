import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { createApp } from '../src/server/app';
import { PostgresPoolManager, PgQueryable } from '../src/server/db/postgresPool';
import { applyMigrationsWithQueryable } from '../scripts/run-migrations.mjs';

async function startServer(app: ReturnType<typeof createApp>['app']) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as AddressInfo).port;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

async function createMigratedPGlite() {
  const pg = new PGlite({ extensions: { uuid_ossp, pgcrypto } });
  const rawQueryable: PgQueryable & { exec: (sql: string) => Promise<unknown> } = {
    query: (sql, params) => pg.query(sql, params),
    exec: (sql) => pg.exec(sql),
  };
  await applyMigrationsWithQueryable(rawQueryable);
  return { pg, rawQueryable };
}

describe('MASTER DEVELOPMENT 19.0 — Reconciliation, Evidence-Driven AI, Orchestration & Enterprise CRM', () => {
  it('Phase 19.1: verifies GitHub Pages main-branch restriction, lazy-route E2E readiness, scoped WebKit budget & voice lifecycle guards', () => {
    const root = process.cwd();
    const deployPages = fs.readFileSync(path.join(root, '.github/workflows/deploy-pages.yml'), 'utf8');
    const ciYml = fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
    const navE2e = fs.readFileSync(path.join(root, 'e2e/header-navigation-recovery.spec.ts'), 'utf8');
    const publicAiE2e = fs.readFileSync(path.join(root, 'e2e/public-and-ai.spec.ts'), 'utf8');
    const voiceSvc = fs.readFileSync(path.join(root, 'src/services/aiVoiceService.ts'), 'utf8');

    assert.match(deployPages, /deploy:\s*\n\s*if:\s*github\.ref\s*==\s*'refs\/heads\/main'/);
    assert.ok(ciYml.includes("if: github.ref == 'refs/heads/main'"), 'CI must verify Pages branch restriction');
    assert.ok(
      navE2e.includes('await page.goto(route.path);\n      await expect(page.getByTestId(route.testId)).toBeVisible();'),
      'Zoom audit loop must wait for lazy-loaded header visibility'
    );
    assert.ok(
      publicAiE2e.includes("testInfo.project.name === 'webkit-desktop' || testInfo.project.name === 'tablet'") &&
        publicAiE2e.includes('test.setTimeout(60_000)'),
      'WebKit/tablet 60s budget must be scoped strictly to approved projects'
    );
    assert.ok(
      voiceSvc.includes('if (this.sessionAbortController === sessionController)'),
      'sessionAbortController cleanup must verify ownership'
    );
    assert.ok(
      voiceSvc.includes('if (this.speakAbortController === speakController)'),
      'speakAbortController cleanup must verify ownership'
    );
    assert.ok(
      voiceSvc.includes('if (this.isStaleSession(gen) || this.captureAudioContext !== ctx'),
      'AudioWorklet -> ScriptProcessorNode fallback must enforce stale-session and AudioContext identity guards'
    );
    assert.equal(
      fs.existsSync(path.join(root, 'public/assets/aistudio')),
      false,
      'Transient public/assets/aistudio directory must not exist'
    );
  });

  it('Phase 19.2: enforces strictly evidence-driven outputs for A06 (QA Reviewer) and A19 (Cybersecurity Analyst)', async () => {
    const { app, workforceService, close } = createApp();
    void app;
    try {
      // A06 without evidence MUST NOT return signOffReady: true
      const a06Missing = await workforceService.executeAgent({
        agentCode: 'A06',
        actor: 'qa@ophireum.test',
        actorRole: 'operations_manager',
        prompt: 'Review deliverable readiness for launch video.',
      });
      assert.ok(a06Missing.execution?.structuredOutput);
      const a06MissingData = a06Missing.execution.structuredOutput.structuredData as Record<string, any>;
      assert.equal(a06MissingData.signOffReady, false, 'A06 must NOT report signOffReady=true without inspection evidence');
      assert.ok(Array.isArray(a06MissingData.missingEvidence) && a06MissingData.missingEvidence.length >= 4);

      // A06 with failed gate + open revision MUST return signOffReady: false with blockingFindings
      const a06Failed = await workforceService.executeAgent({
        agentCode: 'A06',
        actor: 'qa@ophireum.test',
        actorRole: 'operations_manager',
        prompt: 'Inspect deliverable deliv-101.',
        context: {
          deliverableId: 'deliv-101',
          revisionCount: 3,
          revisionLimit: 2,
          openRevisions: 1,
          qaEvidence: {
            brandFidelity: true,
            exportSpec: false,
            copyLegalCheck: true,
            revisionAllowance: true,
          },
        },
      });
      const a06FailedData = a06Failed.execution!.structuredOutput!.structuredData as Record<string, any>;
      assert.equal(a06FailedData.signOffReady, false);
      assert.ok(a06FailedData.blockingFindings.length >= 3);

      // A06 with complete passing evidence returns signOffReady: true
      const a06Pass = await workforceService.executeAgent({
        agentCode: 'A06',
        actor: 'qa@ophireum.test',
        actorRole: 'operations_manager',
        prompt: 'Inspect deliverable deliv-102 after QA sign-off.',
        context: {
          deliverableId: 'deliv-102',
          revisionCount: 1,
          revisionLimit: 2,
          openRevisions: 0,
          qaEvidence: {
            brandFidelity: true,
            exportSpec: true,
            copyLegalCheck: true,
            revisionAllowance: true,
          },
        },
      });
      const a06PassData = a06Pass.execution!.structuredOutput!.structuredData as Record<string, any>;
      assert.equal(a06PassData.signOffReady, true);
      assert.equal(a06PassData.blockingFindings.length, 0);
      assert.equal(a06PassData.missingEvidence.length, 0);

      // A19 with zero audit events must report insufficient_audit_telemetry (never blindly claim 0 anomalies)
      const a19EmptyQueued = await workforceService.executeAgent({
        agentCode: 'A19',
        actor: 'sec@ophireum.test',
        actorRole: 'super_admin',
        prompt: 'Review security audit posture.',
      });
      assert.equal(a19EmptyQueued.execution?.status, 'pending_approval');
      const a19EmptyApproved = await workforceService.decideApproval(
        a19EmptyQueued.execution!.id,
        'approve',
        'sec@ophireum.test',
        'super_admin'
      );
      const a19EmptyData = a19EmptyApproved.execution!.structuredOutput!.structuredData as Record<string, any>;
      assert.equal(a19EmptyData.inspectionCoverage, 'insufficient_audit_telemetry');

      // A19 with real security failure events must extract anomalies with severity
      const a19AnomalyQueued = await workforceService.executeAgent({
        agentCode: 'A19',
        actor: 'sec@ophireum.test',
        actorRole: 'super_admin',
        prompt: 'Analyze recent security events for tampering or CSRF failures.',
        context: {
          auditEvents: [
            { action: 'admin_csrf_check_failed', actor: 'unknown', createdAt: new Date().toISOString() },
            { action: 'ai_approval_tamper_blocked:A08', actor: 'bad@actor.test', createdAt: new Date().toISOString() },
            { action: 'admin_login_succeeded', actor: 'ceo@ophireum.test', createdAt: new Date().toISOString() },
          ],
        },
      });
      const a19AnomalyApproved = await workforceService.decideApproval(
        a19AnomalyQueued.execution!.id,
        'approve',
        'sec@ophireum.test',
        'super_admin'
      );
      const a19AnomalyData = a19AnomalyApproved.execution!.structuredOutput!.structuredData as Record<string, any>;
      assert.equal(a19AnomalyData.inspectionCoverage, 'audit_trail_inspected');
      assert.equal(a19AnomalyData.anomaliesDetected.length, 2);
      assert.ok(a19AnomalyData.anomaliesDetected.every((a: any) => a.severity === 'high'));
    } finally {
      await close();
    }
  });

  it('Phase 19.3: verifies AI Workforce Orchestration Engine (idempotency, priority, dependencies, heartbeat, process, cancel & DLQ replay)', async () => {
    const prevEmail = process.env.ADMIN_BOOTSTRAP_EMAIL;
    const prevPass = process.env.ADMIN_BOOTSTRAP_PASSWORD;
    const prevMfa = process.env.ADMIN_REQUIRE_MFA;
    process.env.ADMIN_BOOTSTRAP_EMAIL = 'orch19@ophireum.test';
    process.env.ADMIN_BOOTSTRAP_PASSWORD = 'OrchPassword19!Strong';
    process.env.ADMIN_REQUIRE_MFA = 'false';

    const { app, workforceService, close } = createApp();
    const srv = await startServer(app);
    try {
      const loginRes = await fetch(`${srv.baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'orch19@ophireum.test', password: 'OrchPassword19!Strong' }),
      });
      assert.equal(loginRes.status, 200);
      const { token } = (await loginRes.json()) as { token: string };
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

      // 1. Enqueue low-priority job with idempotency key and verify deduplication
      const lowRes = await fetch(`${srv.baseUrl}/api/ai/jobs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          agentCode: 'A05',
          prompt: 'Check low priority delivery tracker status.',
          priority: 'low',
          idempotencyKey: 'idem-orch-19-low',
        }),
      });
      assert.equal(lowRes.status, 202);
      const lowData = (await lowRes.json()) as { job: { id: string; priority: string } };
      assert.equal(lowData.job.priority, 'low');

      const dupRes = await fetch(`${srv.baseUrl}/api/ai/jobs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          agentCode: 'A05',
          prompt: 'Check low priority delivery tracker status.',
          priority: 'low',
          idempotencyKey: 'idem-orch-19-low',
        }),
      });
      assert.equal(dupRes.status, 200);
      const dupData = (await dupRes.json()) as { deduplicated: boolean; job: { id: string } };
      assert.equal(dupData.deduplicated, true);
      assert.equal(dupData.job.id, lowData.job.id);

      // 2. Enqueue critical prerequisite job + dependent high-priority job
      const critRes = await fetch(`${srv.baseUrl}/api/ai/jobs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          agentCode: 'A00',
          prompt: 'Orchestrate enterprise multimedia onboarding plan.',
          priority: 'critical',
        }),
      });
      assert.equal(critRes.status, 202);
      const critData = (await critRes.json()) as { job: { id: string } };

      const depRes = await fetch(`${srv.baseUrl}/api/ai/jobs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          agentCode: 'A04',
          prompt: 'Generate kickoff checklist after A00 completes.',
          priority: 'critical',
          dependsOnJobIds: [critData.job.id],
        }),
      });
      assert.equal(depRes.status, 202);
      const depData = (await depRes.json()) as { job: { id: string } };

      // 3. First claim MUST select critical prerequisite (depJob is blocked until crit completes, low has lower priority)
      const claim1 = await fetch(`${srv.baseUrl}/api/ai/jobs/claim`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ workerId: 'worker-alpha', leaseSeconds: 30 }),
      });
      assert.equal(claim1.status, 200);
      const claim1Data = (await claim1.json()) as { job: { id: string; workerId: string } };
      assert.equal(claim1Data.job.id, critData.job.id);

      // 4. Heartbeat succeeds for owning worker and rejects wrong worker with 409
      const wrongHb = await fetch(`${srv.baseUrl}/api/ai/jobs/${critData.job.id}/heartbeat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ workerId: 'worker-rogue', leaseSeconds: 60 }),
      });
      assert.equal(wrongHb.status, 409);

      const okHb = await fetch(`${srv.baseUrl}/api/ai/jobs/${critData.job.id}/heartbeat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ workerId: 'worker-alpha', leaseSeconds: 90 }),
      });
      assert.equal(okHb.status, 200);
      const okHbData = (await okHb.json()) as { job: { heartbeatAt: string } };
      assert.ok(okHbData.job.heartbeatAt);

      // 5. Process critical job -> unlocks dependent job
      const proc1 = await fetch(`${srv.baseUrl}/api/ai/jobs/${critData.job.id}/process`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ workerId: 'worker-alpha' }),
      });
      assert.equal(proc1.status, 200);
      const proc1Data = (await proc1.json()) as { job: { executionState: string; resultExecutionId: string } };
      assert.ok(['SUCCEEDED', 'DEGRADED_FALLBACK'].includes(proc1Data.job.executionState));
      assert.ok(proc1Data.job.resultExecutionId);

      // 6. Next claim MUST now pick the unlocked critical dependent job (ahead of low-priority job)
      const claim2 = await fetch(`${srv.baseUrl}/api/ai/jobs/claim`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ workerId: 'worker-beta', leaseSeconds: 60 }),
      });
      const claim2Data = (await claim2.json()) as { job: { id: string } };
      assert.equal(claim2Data.job.id, depData.job.id);

      // 7. Cancel queued low-priority job
      const cancelRes = await fetch(`${srv.baseUrl}/api/ai/jobs/${lowData.job.id}/cancel`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ reason: 'Superseded by executive plan' }),
      });
      assert.equal(cancelRes.status, 200);
      const cancelData = (await cancelRes.json()) as { job: { executionState: string } };
      assert.equal(cancelData.job.executionState, 'CANCELLED');

      // 8. Force dead-letter and verify replay endpoint restores job to QUEUED
      const failJob = workforceService.enqueueJob({
        agentCode: 'A05',
        actor: 'orch19@ophireum.test',
        actorRole: 'super_admin',
        prompt: 'Test dead-letter replay.',
        maxAttempts: 1,
      });
      workforceService.claimNextJob('worker-dlq', 30);
      const failed = workforceService.failOrRetryJob(failJob.id, 'Simulated transient provider timeout');
      assert.ok(failed.deadLetter?.id);

      const replayRes = await fetch(`${srv.baseUrl}/api/ai/jobs/dead-letters/${failed.deadLetter!.id}/replay`, {
        method: 'POST',
        headers,
      });
      assert.equal(replayRes.status, 200);
      const replayData = (await replayRes.json()) as { job: { id: string; executionState: string; attemptCount: number } };
      assert.equal(replayData.job.id, failJob.id);
      assert.equal(replayData.job.executionState, 'QUEUED');
      assert.equal(replayData.job.attemptCount, 0);
    } finally {
      if (prevEmail === undefined) delete process.env.ADMIN_BOOTSTRAP_EMAIL;
      else process.env.ADMIN_BOOTSTRAP_EMAIL = prevEmail;
      if (prevPass === undefined) delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
      else process.env.ADMIN_BOOTSTRAP_PASSWORD = prevPass;
      if (prevMfa === undefined) delete process.env.ADMIN_REQUIRE_MFA;
      else process.env.ADMIN_REQUIRE_MFA = prevMfa;
      await srv.close();
      await close();
    }
  });

  it('Phase 19.4: validates PG16 Migration 011, Enterprise CRM 10-stage sales pipeline, append-only activities & BI analytics', async () => {
    const { pg, rawQueryable } = await createMigratedPGlite();
    const pool = new PostgresPoolManager({ queryable: rawQueryable });

    const prevEmail = process.env.ADMIN_BOOTSTRAP_EMAIL;
    const prevPass = process.env.ADMIN_BOOTSTRAP_PASSWORD;
    const prevMfa = process.env.ADMIN_REQUIRE_MFA;
    process.env.ADMIN_BOOTSTRAP_EMAIL = 'crm19@ophireum.test';
    process.env.ADMIN_BOOTSTRAP_PASSWORD = 'CrmPassword19!Strong';
    process.env.ADMIN_REQUIRE_MFA = 'false';

    const { app, close } = createApp({ postgresPool: pool });
    const srv = await startServer(app);
    try {
      // 1. Verify /api/version confirms complete Migrations 000-011
      const verRes = await fetch(`${srv.baseUrl}/api/version`);
      assert.equal(verRes.status, 200);
      const verBody = (await verRes.json()) as {
        migrationsComplete: boolean;
        migrationCompatibilityStatus: string;
      };
      assert.equal(verBody.migrationsComplete, true);
      assert.equal(verBody.migrationCompatibilityStatus, 'compatible_migrations_000_to_014');

      // 2. Unauthenticated CRM access rejected with 401
      const unauthCrm = await fetch(`${srv.baseUrl}/api/admin/crm/leads`);
      assert.equal(unauthCrm.status, 401);

      // 3. Login as Admin
      const loginRes = await fetch(`${srv.baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'crm19@ophireum.test', password: 'CrmPassword19!Strong' }),
      });
      assert.equal(loginRes.status, 200);
      const { token } = (await loginRes.json()) as { token: string };
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

      // 4. Create CRM lead -> persists in PostgreSQL crm_leads + crm_lead_activities
      const createRes = await fetch(`${srv.baseUrl}/api/admin/crm/leads`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fullName: 'Carlos Mendoza',
          email: 'carlos@manilatech.ph',
          phone: '+63 917 888 1900',
          organizationName: 'Manila Tech Holdings',
          source: 'ai_consultant',
          serviceDivision: 'Enterprise AI & Software Systems',
          estimatedValueUsdMinor: 1_250_000,
          assignedOwner: 'sales-lead@ophireum.test',
          notes: 'Requested full brand film + custom AI portal platform for Q1 launch.',
        }),
      });
      assert.equal(createRes.status, 201);
      const created = (await createRes.json()) as {
        lead: { id: string; leadReference: string; stage: string; qualificationScore: number };
        activity: { id: string };
      };
      assert.match(created.lead.leadReference, /^OPM-CRM-\d{4}-[A-F0-9]{6}$/);
      assert.equal(created.lead.stage, 'new_lead');
      assert.ok(created.lead.qualificationScore >= 85);

      // 5. Append-only trigger on crm_lead_activities must block UPDATE and DELETE
      await assert.rejects(
        async () => {
          await pg.query('UPDATE public.crm_lead_activities SET summary = $1 WHERE id = $2', [
            'Tampered summary',
            created.activity.id,
          ]);
        },
        /append-only/i
      );

      // 6. Invalid pipeline jump (new_lead -> won) rejected with 400
      const badJump = await fetch(`${srv.baseUrl}/api/admin/crm/leads/${created.lead.id}/stage`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ stage: 'won', note: 'Attempted unauthorized shortcut' }),
      });
      assert.equal(badJump.status, 400);

      // 7. Execute valid 10-stage sales pipeline progression through customer_onboarding
      for (const stage of [
        'qualified',
        'consultation_scheduled',
        'discovery_completed',
        'proposal_prepared',
        'proposal_submitted',
        'negotiation',
        'won',
        'customer_onboarding',
      ]) {
        const stepRes = await fetch(`${srv.baseUrl}/api/admin/crm/leads/${created.lead.id}/stage`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ stage, note: `Completed stage ${stage}` }),
        });
        assert.equal(stepRes.status, 200, `Expected 200 advancing to ${stage}`);
      }

      // 8. Log sales proposal activity & verify detail history
      const actRes = await fetch(`${srv.baseUrl}/api/admin/crm/leads/${created.lead.id}/activities`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          activityType: 'proposal_logged',
          summary: 'Signed enterprise SLA and kickoff schedule confirmed.',
        }),
      });
      assert.equal(actRes.status, 201);

      const detailRes = await fetch(`${srv.baseUrl}/api/admin/crm/leads/${created.lead.id}`, { headers });
      assert.equal(detailRes.status, 200);
      const detail = (await detailRes.json()) as { lead: { stage: string }; activities: Array<unknown> };
      assert.equal(detail.lead.stage, 'customer_onboarding');
      assert.ok(detail.activities.length >= 10);

      // 9. Verify pipeline summary & BI analytics include real CRM conversion KPIs & metricDefinitions
      const pipeRes = await fetch(`${srv.baseUrl}/api/admin/crm/pipeline/summary`, { headers });
      assert.equal(pipeRes.status, 200);
      const pipeData = (await pipeRes.json()) as {
        summary: { totalLeads: number; wonLeads: number; onboardingLeads: number; conversionRatePct: number };
      };
      assert.equal(pipeData.summary.totalLeads, 1);
      assert.equal(pipeData.summary.wonLeads, 1);
      assert.equal(pipeData.summary.onboardingLeads, 1);
      assert.equal(pipeData.summary.conversionRatePct, 100);

      const biRes = await fetch(`${srv.baseUrl}/api/admin/analytics/overview?category=brand`, { headers });
      assert.equal(biRes.status, 200);
      const biData = (await biRes.json()) as {
        analytics: {
          dataFreshnessAt: string;
          metricDefinitions: Record<string, string>;
          kpis: { crmTotalLeads: number; crmWonLeads: number; crmLeadConversionRatePct: number };
        };
      };
      assert.ok(biData.analytics.dataFreshnessAt);
      assert.ok(biData.analytics.metricDefinitions.crmLeadConversionRatePct);
      assert.equal(biData.analytics.kpis.crmTotalLeads, 1);
      assert.equal(biData.analytics.kpis.crmWonLeads, 1);
      assert.equal(biData.analytics.kpis.crmLeadConversionRatePct, 100);
    } finally {
      if (prevEmail === undefined) delete process.env.ADMIN_BOOTSTRAP_EMAIL;
      else process.env.ADMIN_BOOTSTRAP_EMAIL = prevEmail;
      if (prevPass === undefined) delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
      else process.env.ADMIN_BOOTSTRAP_PASSWORD = prevPass;
      if (prevMfa === undefined) delete process.env.ADMIN_REQUIRE_MFA;
      else process.env.ADMIN_REQUIRE_MFA = prevMfa;
      await srv.close();
      await close();
      await pg.close();
    }
  });
});
