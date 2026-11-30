import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { createApp } from '../src/server/app';
import { PostgresPoolManager, PgQueryable } from '../src/server/db/postgresPool';
import { SUPPORTED_GEMINI_MODELS } from '../src/server/ai/providerGovernance';
import { PaymentGatewayRegistry } from '../src/server/portal/payments/paymentAdapters';
import { applyMigrationsWithQueryable } from '../scripts/run-migrations.mjs';

async function createMigratedPglitePool(): Promise<{ pg: PGlite; pool: PostgresPoolManager }> {
  const pg = new PGlite({ extensions: { uuid_ossp, pgcrypto } });
  const rawQueryable: PgQueryable & { exec: (sql: string) => Promise<unknown> } = {
    query: (sql, params) => pg.query(sql, params),
    exec: (sql) => pg.exec(sql),
  };
  await applyMigrationsWithQueryable(rawQueryable);
  const pool = new PostgresPoolManager({ queryable: rawQueryable });
  return { pg, pool };
}

async function startServer(app: ReturnType<typeof createApp>['app']) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

describe('MASTER RECOVERY 18.0 — Lockfile, Railway Preflight, Model Audit, Multi-Replica AI & Full Commerce/Production Lifecycle', () => {
  it('Phase 18.1: validates package-lock.json, railway.json DOCKERFILE builder, and verify-railway-env secret-https detection', async () => {
    const root = process.cwd();
    assert.equal(fs.existsSync(path.join(root, 'bun.lock')), false, 'bun.lock must be removed');
    assert.equal(fs.existsSync(path.join(root, 'bun.lockb')), false, 'bun.lockb must be removed');

    const lockPath = path.join(root, 'package-lock.json');
    assert.equal(fs.existsSync(lockPath), true, 'package-lock.json must exist');
    const lockJson = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    assert.ok(Number(lockJson.lockfileVersion) >= 3, 'package-lock.json must use lockfileVersion >= 3');

    const railwayCfg = JSON.parse(fs.readFileSync(path.join(root, 'railway.json'), 'utf8'));
    assert.equal(railwayCfg.build.builder, 'DOCKERFILE');
    assert.equal(railwayCfg.build.dockerfilePath, 'Dockerfile.railway');
    assert.equal(railwayCfg.deploy.healthcheckPath, '/api/health');

    const verifierModulePath = path.join(root, 'scripts/verify-railway-env.mjs');
    const verifier = (await import(verifierModulePath)) as {
      auditRailwayEnvironment: (envMap: Record<string, string | undefined>, rootDir?: string) => {
        ok: boolean;
        malformedEnvKeys: Array<{ name: string; code: string }>;
        invalidNumericVars: Array<{ name: string; code: string }>;
        issues: Array<{ code: string }>;
      };
    };

    // Reproduce exact Railway "secret https not found" failure mode
    const broken = verifier.auditRailwayEnvironment(
      {
        NODE_ENV: 'production',
        'https://ophireummultimedia.com': '',
        AI_MAX_CONCURRENT_EXECUTIONS: 'NaN',
      },
      root
    );
    assert.equal(broken.ok, false);
    assert.ok(
      broken.malformedEnvKeys.some((item) => item.code === 'RAILWAY_SECRET_URL_KEY_DEFECT'),
      'Must flag URL-shaped Railway variable key causing secret https not found'
    );
    assert.ok(
      broken.invalidNumericVars.some((item) => item.name === 'AI_MAX_CONCURRENT_EXECUTIONS'),
      'Must flag invalid numeric governance env var'
    );

    const clean = verifier.auditRailwayEnvironment(
      {
        NODE_ENV: 'production',
        FRONTEND_URL: 'https://ophireummultimedia.com',
        AI_MAX_CONCURRENT_EXECUTIONS: '25',
      },
      root
    );
    assert.equal(clean.ok, true, `Clean env audit should pass, got: ${JSON.stringify(clean)}`);
  });

  it('Phase 18.2: verifies Gemini model catalog alignment and zero deprecated Gemini 4 sampling parameters', () => {
    assert.equal(SUPPORTED_GEMINI_MODELS.textPrimary, 'gemini-4-hydrogen');
    assert.equal(SUPPORTED_GEMINI_MODELS.textReasoning, 'gemini-4-neon');
    assert.equal(SUPPORTED_GEMINI_MODELS.liveVoice, 'gemini-3.8-live');
    assert.equal(SUPPORTED_GEMINI_MODELS.transcription, 'gemini-3.5-transcribe');
    assert.equal(SUPPORTED_GEMINI_MODELS.tts, 'gemini-3.8-flash-lite-tts');
    assert.equal(SUPPORTED_GEMINI_MODELS.embedding, 'gemini-embedding-2');

    const filesToAudit = [
      'src/server/ai/workforceService.ts',
      'src/server/innovation/innovationAgents.ts',
      'src/server/routes/aiRoutes.ts',
      'src/server/app.ts',
      'src/server/ai/knowledgeService.ts',
    ];
    for (const rel of filesToAudit) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      assert.doesNotMatch(
        content,
        /\b(temperature|topP|topK|candidateCount|thinkingBudget)\s*:/,
        `${rel} must not pass deprecated Gemini 4 sampling or thinkingBudget parameters`
      );
      assert.doesNotMatch(
        content,
        /gemini-(1\.5|2\.0|2\.5)-/,
        `${rel} must not reference legacy Gemini 1.5/2.0/2.5 models`
      );
    }
  });

  it('Phase 18.3: enforces durable AI governance across two independent Express app replicas sharing PostgreSQL', async () => {
    const { pg, pool } = await createMigratedPglitePool();
    const prevEmail = process.env.ADMIN_BOOTSTRAP_EMAIL;
    const prevPass = process.env.ADMIN_BOOTSTRAP_PASSWORD;
    const prevMfa = process.env.ADMIN_REQUIRE_MFA;
    const adminEmail = 'recovery18-admin@ophireum.test';
    const adminPassword = 'Recovery18!AdminPass';
    process.env.ADMIN_BOOTSTRAP_EMAIL = adminEmail;
    process.env.ADMIN_BOOTSTRAP_PASSWORD = adminPassword;
    process.env.ADMIN_REQUIRE_MFA = 'false';

    const sharedSecret = 'master-recovery-18-multi-replica-secret-32chars!';
    const replicaA = createApp({
      postgresPool: pool,
      sessionSecret: sharedSecret,
      rateLimitMaxOverride: 200,
    });
    const replicaB = createApp({
      postgresPool: pool,
      sessionSecret: sharedSecret,
      rateLimitMaxOverride: 200,
    });

    const srvA = await startServer(replicaA.app);
    const srvB = await startServer(replicaB.app);

    try {
      // Authenticate admin on Replica A
      const loginRes = await fetch(`${srvA.baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: adminEmail, password: adminPassword }),
      });
      assert.equal(loginRes.status, 200);
      const { token } = (await loginRes.json()) as { token: string };

      // 1. Replica A activates global emergency kill-switch -> Replica B immediately blocks chat (503)
      const suspendRes = await fetch(`${srvA.baseUrl}/api/admin/ai/governance`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          scopeKey: 'global',
          emergencySuspended: true,
          suspensionReason: 'Multi-replica Recovery 18 kill-switch drill',
        }),
      });
      assert.equal(suspendRes.status, 200);

      const chatBlockedOnB = await fetch(`${srvB.baseUrl}/api/consultant/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userMessage: 'Hello from Replica B during kill-switch' }),
      });
      assert.equal(chatBlockedOnB.status, 503);
      const blockedBody = (await chatBlockedOnB.json()) as { code?: string };
      assert.equal(blockedBody.code, 'AI_EMERGENCY_SUSPENDED');

      // 2. Replica A lifts kill-switch and sets maxConcurrentExecutions = 2 and dailySpendCapUsd = 1.00
      const resumeRes = await fetch(`${srvA.baseUrl}/api/admin/ai/governance`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          scopeKey: 'global',
          emergencySuspended: false,
          maxConcurrentExecutions: 2,
          dailySpendCapUsd: 1.0,
          monthlySpendCapUsd: 10.0,
        }),
      });
      assert.equal(resumeRes.status, 200);

      // 3. Concurrent reservations split across Replica A & Replica B respect global concurrency=2
      const [r1, r2, r3, r4] = await Promise.all([
        replicaA.aiGovernance.reserveExecutionDurable({ agentCode: 'A01', estimatedCostUsd: 0.1, estimatedTokens: 200 }),
        replicaB.aiGovernance.reserveExecutionDurable({ agentCode: 'A01', estimatedCostUsd: 0.1, estimatedTokens: 200 }),
        replicaA.aiGovernance.reserveExecutionDurable({ agentCode: 'A01', estimatedCostUsd: 0.1, estimatedTokens: 200 }),
        replicaB.aiGovernance.reserveExecutionDurable({ agentCode: 'A01', estimatedCostUsd: 0.1, estimatedTokens: 200 }),
      ]);
      const admitted = [r1, r2, r3, r4].filter((r) => r.allowed);
      const rejected = [r1, r2, r3, r4].filter((r) => !r.allowed);
      assert.equal(admitted.length, 2, 'Across two replicas, exactly 2 concurrent reservations should be admitted');
      assert.equal(rejected.length, 2, 'Remaining 2 concurrent reservations should be blocked');

      // Reconcile Replica A's reservation with $0.95 spend -> Replica B must immediately see spend cap reached
      await admitted[0].reconcile({ actualCostUsd: 0.95, actualTokens: 500 });
      await admitted[1].release('completed');

      const spendBlockedOnB = await replicaB.aiGovernance.reserveExecutionDurable({
        agentCode: 'A01',
        estimatedCostUsd: 0.2,
        estimatedTokens: 300,
      });
      assert.equal(spendBlockedOnB.allowed, false, 'Replica B must enforce dailySpendCapUsd updated by Replica A');

      // 4. Insert expired lease from Replica A -> Replica B automatically recovers it
      await pg.query(
        `INSERT INTO public.ai_governance_reservations
           (id, scope_keys, agent_code, replica_id, estimated_tokens, reserved_usd, status, expires_at)
         VALUES ($1, ARRAY['global', 'A01'], 'A01', 'replica-a-crashed', 50, 0.01, 'reserved', now() - interval '5 minutes')`,
        [crypto.randomUUID()]
      );
      const recoveredCount = await replicaB.aiGovernance.recoverExpiredReservations();
      assert.ok(recoveredCount >= 1, 'Replica B must recover expired reservation leases left by crashed Replica A');
    } finally {
      if (prevEmail === undefined) delete process.env.ADMIN_BOOTSTRAP_EMAIL;
      else process.env.ADMIN_BOOTSTRAP_EMAIL = prevEmail;
      if (prevPass === undefined) delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
      else process.env.ADMIN_BOOTSTRAP_PASSWORD = prevPass;
      if (prevMfa === undefined) delete process.env.ADMIN_REQUIRE_MFA;
      else process.env.ADMIN_REQUIRE_MFA = prevMfa;
      await srvA.close();
      await srvB.close();
      await replicaA.close();
      await replicaB.close();
      await pool.close();
      await pg.close();
    }
  });

  it('Phase 18.4: verifies full commerce, transactional email outbox, production assignment, QA stage, revision resolution, deliverable approval & RBAC/security guards', async () => {
    const { pg, pool } = await createMigratedPglitePool();
    const prevEmail = process.env.ADMIN_BOOTSTRAP_EMAIL;
    const prevPass = process.env.ADMIN_BOOTSTRAP_PASSWORD;
    const prevMfa = process.env.ADMIN_REQUIRE_MFA;
    const prevXenditToken = process.env.XENDIT_WEBHOOK_SECRET;

    const adminEmail = 'commerce18-admin@ophireum.test';
    const adminPassword = 'Recovery18!AdminPass';
    const webhookSecret = 'xendit_recovery18_test_webhook_secret';
    process.env.ADMIN_BOOTSTRAP_EMAIL = adminEmail;
    process.env.ADMIN_BOOTSTRAP_PASSWORD = adminPassword;
    process.env.ADMIN_REQUIRE_MFA = 'false';
    process.env.XENDIT_WEBHOOK_SECRET = webhookSecret;

    const { app, close } = createApp({
      postgresPool: pool,
      sessionSecret: 'master-recovery-18-commerce-session-secret-32!',
      rateLimitMaxOverride: 200,
    });
    const srv = await startServer(app);

    try {
      // 1. Register portal customer -> triggers registration verification email outbox
      const regRes = await fetch(`${srv.baseUrl}/api/portal/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'client18@ophireum-test.com',
          password: 'Client18!Password',
          firstName: 'Elena',
          lastName: 'Reyes',
          companyName: 'Reyes Creative Co.',
          phone: '+63 917 555 0180',
        }),
      });
      assert.equal(regRes.status, 201);
      const regData = (await regRes.json()) as { token: string; user: { id: string } };
      const clientHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regData.token}`,
      };

      // 2. Trigger forgot-password -> enqueues password reset email outbox
      const forgotRes = await fetch(`${srv.baseUrl}/api/portal/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'client18@ophireum-test.com' }),
      });
      assert.equal(forgotRes.status, 200);

      // 3. Browse catalog, add to cart, checkout -> enqueues order confirmation email
      const catRes = await fetch(`${srv.baseUrl}/api/portal/catalog`, { headers: clientHeaders });
      assert.equal(catRes.status, 200);
      const catData = (await catRes.json()) as {
        products: Array<{ id: string; packages: Array<{ id: string; billingType: string }> }>;
      };
      const product =
        catData.products.find((p) => p.packages.some((k) => k.billingType === 'one_time')) || catData.products[0];
      const pkg = product.packages.find((k) => k.billingType === 'one_time') || product.packages[0];
      assert.equal(pkg.billingType, 'one_time');

      const addCartRes = await fetch(`${srv.baseUrl}/api/portal/cart/items`, {
        method: 'POST',
        headers: clientHeaders,
        body: JSON.stringify({ productId: product.id, packageId: pkg.id, quantity: 1 }),
      });
      assert.equal(addCartRes.status, 200);

      const checkoutRes = await fetch(`${srv.baseUrl}/api/portal/checkout`, {
        method: 'POST',
        headers: clientHeaders,
        body: JSON.stringify({
          paymentProvider: 'xendit',
          idempotencyKey: 'recovery18-order-idem-001',
          billingDetails: {
            fullName: 'Elena Reyes',
            email: 'client18@ophireum-test.com',
            phone: '+63 917 555 0180',
            companyName: 'Reyes Creative Co.',
            taxId: 'TIN-180-001',
            address: 'BGC, Taguig City',
          },
          projectRequirements: {
            title: 'Master Recovery 18 Brand Film',
            instructions: 'Full 4K commercial launch suite',
            deliveryExpectation: '14 business days',
          },
        }),
      });
      assert.equal(checkoutRes.status, 201);
      const checkoutData = (await checkoutRes.json()) as {
        order: { id: string; orderNumber: string; totalMinor: number; currency: string };
      };

      // 4. Verified Xendit raw-body webhook confirms payment -> allocates payment reference, creates project, enqueues receipt email
      const registry = new PaymentGatewayRegistry();
      assert.equal(registry.getAdapter('paymongo')?.getConfig().integrationStatus, 'deferred_merchant_onboarding');
      assert.equal(registry.getAdapter('gotyme')?.getConfig().integrationStatus, 'deferred_merchant_onboarding');

      const webhookPayload = JSON.stringify({
        id: 'xen_evt_recovery18_001',
        external_id: checkoutData.order.id,
        status: 'PAID',
        amount: checkoutData.order.totalMinor / 100,
        currency: checkoutData.order.currency,
        created: new Date().toISOString(),
      });
      const whRes = await fetch(`${srv.baseUrl}/api/portal/webhooks/xendit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-callback-token': webhookSecret,
        },
        body: webhookPayload,
      });
      assert.equal(whRes.status, 200);
      const whData = (await whRes.json()) as { ophireumPaymentReference: string; projectReference: string };
      assert.match(whData.ophireumPaymentReference, /^\d{12}(AM|PM)\d{3}$/);
      assert.ok(whData.projectReference);

      // 5. Login as Admin, assign production team, update stage, upload deliverable
      const adminLogin = await fetch(`${srv.baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: adminEmail, password: adminPassword }),
      });
      assert.equal(adminLogin.status, 200);
      const { token: adminToken } = (await adminLogin.json()) as { token: string };
      const adminHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      };

      const projectsRes = await fetch(`${srv.baseUrl}/api/admin/projects`, { headers: adminHeaders });
      const projectsData = (await projectsRes.json()) as { records: Array<{ id: string }> };
      const projectId = projectsData.records[0].id;

      const assignRes = await fetch(`${srv.baseUrl}/api/admin/projects/${projectId}/assignment`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({
          assignedCoordinator: 'Marco Santos',
          assignedTeam: 'Cinema & VFX Pod Alpha',
          note: 'Assigned lead producer and senior colorist',
        }),
      });
      assert.equal(assignRes.status, 200);
      const assignData = (await assignRes.json()) as {
        project: { assignedCoordinator: string; assignedTeam: string };
      };
      assert.equal(assignData.project.assignedCoordinator, 'Marco Santos');
      assert.equal(assignData.project.assignedTeam, 'Cinema & VFX Pod Alpha');

      const stageRes = await fetch(`${srv.baseUrl}/api/admin/projects/${projectId}/stage`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({
          stage: 'quality_assurance',
          note: 'Master cut passed internal color & audio QC',
        }),
      });
      assert.equal(stageRes.status, 200);

      const delivRes = await fetch(`${srv.baseUrl}/api/admin/projects/${projectId}/deliverables`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          title: 'Launch Film Master Cut v1',
          description: '4K ProRes + H.264 social masters',
          fileId: 'file-master-cut-v1',
        }),
      });
      assert.equal(delivRes.status, 201);
      const delivData = (await delivRes.json()) as { deliverable: { id: string } };

      // 6. Customer submits revision -> Admin inspects detail & resolves revision -> Customer approves deliverable
      const revCreate = await fetch(`${srv.baseUrl}/api/portal/projects/${projectId}/revisions`, {
        method: 'POST',
        headers: clientHeaders,
        body: JSON.stringify({
          deliverableId: delivData.deliverable.id,
          description: 'Please tighten end-slate logo timing by 0.5 seconds.',
        }),
      });
      assert.equal(revCreate.status, 201);
      const revData = (await revCreate.json()) as { revision: { id: string } };

      const adminDetailRes = await fetch(`${srv.baseUrl}/api/admin/projects/${projectId}`, {
        headers: adminHeaders,
      });
      assert.equal(adminDetailRes.status, 200);
      const adminDetail = (await adminDetailRes.json()) as {
        revisions: Array<{ id: string }>;
        deliverables: Array<{ id: string }>;
      };
      assert.equal(adminDetail.revisions.length, 1);
      assert.equal(adminDetail.deliverables.length, 1);

      const revResolve = await fetch(
        `${srv.baseUrl}/api/admin/projects/${projectId}/revisions/${revData.revision.id}`,
        {
          method: 'PATCH',
          headers: adminHeaders,
          body: JSON.stringify({
            status: 'completed',
            teamResponse: 'End-slate tightened by 0.5s and re-verified in QA.',
          }),
        }
      );
      assert.equal(revResolve.status, 200);
      const revResolvedData = (await revResolve.json()) as { revision: { status: string; teamResponse: string } };
      assert.equal(revResolvedData.revision.status, 'completed');

      const approveDeliv = await fetch(
        `${srv.baseUrl}/api/portal/projects/${projectId}/deliverables/${delivData.deliverable.id}/approve`,
        {
          method: 'POST',
          headers: clientHeaders,
          body: JSON.stringify({ note: 'Approved for launch!' }),
        }
      );
      assert.equal(approveDeliv.status, 200);

      // 7. Customer creates support ticket -> Admin replies -> triggers support reply email outbox
      const ticketRes = await fetch(`${srv.baseUrl}/api/portal/support/tickets`, {
        method: 'POST',
        headers: clientHeaders,
        body: JSON.stringify({
          category: 'Project Status',
          subject: 'Confirm broadcast aspect ratios',
          body: 'Are 16:9 and 9:16 exports both included?',
        }),
      });
      assert.equal(ticketRes.status, 201);
      const ticketData = (await ticketRes.json()) as { ticket: { id: string } };

      const replyRes = await fetch(`${srv.baseUrl}/api/admin/tickets/${ticketData.ticket.id}/reply`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          body: 'Yes, both 16:9 UHD and 9:16 vertical deliverables are ready.',
          status: 'resolved',
        }),
      });
      assert.equal(replyRes.status, 200);

      // 8. Verify all 7 transactional email lifecycle types were persisted in PostgreSQL notification_records outbox
      const outboxRows = await pg.query<{ dedupe_key: string }>('SELECT dedupe_key FROM public.notification_records');
      const dedupeKeys = outboxRows.rows.map((row) => row.dedupe_key);
      assert.ok(dedupeKeys.some((k) => k.startsWith('reg-verify-')), 'Registration verification email must be queued');
      assert.ok(dedupeKeys.some((k) => k.startsWith('pwd-reset-')), 'Password reset email must be queued');
      assert.ok(dedupeKeys.some((k) => k.startsWith('ord-conf-')), 'Order confirmation email must be queued');
      assert.ok(dedupeKeys.some((k) => k.startsWith('pay-rcpt-')), 'Payment receipt email must be queued');
      assert.ok(dedupeKeys.some((k) => k.startsWith('proj-upd-')), 'Project update email must be queued');
      assert.ok(dedupeKeys.some((k) => k.startsWith('deliv-ready-')), 'Deliverable ready email must be queued');
      assert.ok(dedupeKeys.some((k) => k.startsWith('ticket-reply-')), 'Support ticket reply email must be queued');

      // 9. Security-negative checks: unauthenticated project assignment (401) & live_payments_enabled lock (403)
      const unauthAssign = await fetch(`${srv.baseUrl}/api/admin/projects/${projectId}/assignment`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignedCoordinator: 'Attacker', assignedTeam: 'None' }),
      });
      assert.equal(unauthAssign.status, 401);

      const livePayFlip = await fetch(`${srv.baseUrl}/api/admin/config`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ key: 'live_payments_enabled', value: true }),
      });
      assert.equal(livePayFlip.status, 403, 'live_payments_enabled=false safety lock must reject activation with 403');
    } finally {
      if (prevEmail === undefined) delete process.env.ADMIN_BOOTSTRAP_EMAIL;
      else process.env.ADMIN_BOOTSTRAP_EMAIL = prevEmail;
      if (prevPass === undefined) delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
      else process.env.ADMIN_BOOTSTRAP_PASSWORD = prevPass;
      if (prevMfa === undefined) delete process.env.ADMIN_REQUIRE_MFA;
      else process.env.ADMIN_REQUIRE_MFA = prevMfa;
      if (prevXenditToken === undefined) delete process.env.XENDIT_WEBHOOK_SECRET;
      else process.env.XENDIT_WEBHOOK_SECRET = prevXenditToken;
      await srv.close();
      await close();
      await pool.close();
      await pg.close();
    }
  });

  it('Phase 18.5: verifies reduced-motion CSS and voice lifecycle/termination/reconnect safeguards in source', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);

    const voiceSvc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/aiVoiceService.ts'), 'utf8');
    assert.match(voiceSvc, /resumeAudioContextSafely/);
    assert.match(voiceSvc, /cleanupAudioContextNodesOnly/);
    assert.match(voiceSvc, /connectLiveWebSocket/);
    assert.match(voiceSvc, /stopPushToTalkCapture/);

    const widget = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/consultant/AIConsultantWidget.tsx'),
      'utf8'
    );
    assert.match(widget, /voice-disclosure-panel/i);
  });
});
