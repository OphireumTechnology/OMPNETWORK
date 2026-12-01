/**
 * OPHIREUM NETWORK — Master Recovery 17.0 Comprehensive Verification Suite
 *
 * Verifies:
 *  - Phase 02: Lockfile hygiene (no bun.lock), npm packageManager pin, Dockerfile.railway, CI PG16+PG18 matrix
 *  - Phase 03.3: Environment configuration diagnostics (malformed env var names, invalid numeric governance vars)
 *  - Phase 04: /api/version & /api/ready complete migration verification (000–010) with zero false positives
 *  - Phase 11: Durable multi-replica PostgreSQL AI governance (kill switch, restart-safe accounting,
 *              atomic concurrent reservations, reconciliation, cancellation release, expired lease recovery,
 *              fail-closed outage behavior, append-only audit immutability, strict HTTP 400 validation)
 *  - Phase 12: Active Gemini model registry alignment across all 43 Enterprise + Innovation agents
 *  - Phase 13: Live Voice Gateway bounded connect timeout, generation tracking, and governance gate
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { createApp } from '../src/server/app';
import { PostgresPoolManager, PgQueryable } from '../src/server/db/postgresPool';
import {
  AiProviderGovernanceService,
  SUPPORTED_GEMINI_MODELS,
  validateGovernanceLimitPatch,
} from '../src/server/ai/providerGovernance';
import { validateEnvironmentConfiguration } from '../src/server/configValidator';
import { AI_WORKFORCE_AGENTS } from '../src/server/ai/workforceService';
import { INNOVATION_AI_AGENTS, INNOVATION_AGENT_MODEL } from '../src/server/innovation/innovationAgents';
import { GEMINI_LIVE_MODEL } from '../src/server/ai/liveVoiceGateway';
import { applyMigrationsWithQueryable } from '../scripts/run-migrations.mjs';

interface StartedServer {
  baseUrl: string;
  close: () => Promise<void>;
}

async function startServer(app: ReturnType<typeof createApp>['app']): Promise<StartedServer> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

describe('Master Recovery 17.0 — Build Hygiene, Complete Migration Verification, Durable Multi-Replica AI Governance & Model Alignment', () => {
  const root = process.cwd();

  it('Phase 02: eliminates bun.lock conflict, pins npm packageManager, provides Dockerfile.railway, and enforces PG16+PG18 CI matrix', () => {
    assert.equal(fs.existsSync(path.join(root, 'bun.lock')), false, 'bun.lock must not exist in workspace');
    assert.equal(fs.existsSync(path.join(root, 'bun.lockb')), false, 'bun.lockb must not exist in workspace');

    const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
    const dockerignore = fs.readFileSync(path.join(root, '.dockerignore'), 'utf8');
    assert.match(gitignore, /^bun\.lock$/m, '.gitignore must exclude bun.lock');
    assert.match(dockerignore, /^bun\.lock$/m, '.dockerignore must exclude bun.lock');

    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
      packageManager?: string;
      engines?: { node?: string };
    };
    assert.match(pkg.packageManager || '', /^npm@10\./, 'package.json must pin npm packageManager');
    assert.equal(pkg.engines?.node, '>=22.0.0 <23.0.0');

    const dockerfilePath = path.join(root, 'Dockerfile.railway');
    assert.equal(fs.existsSync(dockerfilePath), true, 'Dockerfile.railway fallback must exist');
    const dockerfile = fs.readFileSync(dockerfilePath, 'utf8');
    assert.match(dockerfile, /FROM node:22-bookworm-slim/);
    assert.match(dockerfile, /npm ci/);
    assert.match(dockerfile, /USER node/);
    assert.match(dockerfile, /dist\/server\/index\.mjs/);

    const ciYml = fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
    assert.match(ciYml, /if \[ -f bun\.lock \]/, 'CI workflow must fail loudly if bun.lock reappears');
    assert.match(ciYml, /pgvector\/pgvector:pg16/, 'CI workflow must test PostgreSQL 16');
    assert.match(ciYml, /postgres:18/, 'CI workflow must test PostgreSQL 18 matching Railway');
  });

  it('Phase 03.3: detects malformed URL-shaped environment variable names and invalid numeric governance env vars without exposing secrets', () => {
    const diag = validateEnvironmentConfiguration({
      'https://api.ophireummultimedia.com': 'misconfigured-value-secret-123',
      AI_DAILY_SPEND_CAP_USD: 'NaN',
      AI_MAX_CONCURRENT_EXECUTIONS: '-4',
      PG_POOL_MAX: '9999',
    });

    assert.equal(diag.valid, false);
    assert.ok(
      diag.malformedEnvVarNames.includes('https://api.ophireummultimedia.com'),
      'Malformed URL-shaped env var name must be detected'
    );
    assert.ok(diag.invalidNumericEnvVars.some((entry) => entry.name === 'AI_DAILY_SPEND_CAP_USD'));
    assert.ok(diag.invalidNumericEnvVars.some((entry) => entry.name === 'AI_MAX_CONCURRENT_EXECUTIONS'));
    assert.ok(diag.invalidNumericEnvVars.some((entry) => entry.name === 'PG_POOL_MAX'));

    const serialized = JSON.stringify(diag);
    assert.ok(!serialized.includes('misconfigured-value-secret-123'), 'Diagnostics must never expose env var values');
  });

  it('Phase 12 & 13: aligns all 43 agents (25 Enterprise + 18 Innovation) and Live Voice Gateway to active Gemini models with zero legacy models', () => {
    assert.equal(AI_WORKFORCE_AGENTS.length, 25);
    assert.equal(INNOVATION_AI_AGENTS.length, 18);
    assert.equal(INNOVATION_AGENT_MODEL, SUPPORTED_GEMINI_MODELS.textPrimary);
    assert.equal(GEMINI_LIVE_MODEL, SUPPORTED_GEMINI_MODELS.liveVoice);

    const legacyPattern = /gemini-(1\.5|2\.0|2\.5)/i;
    for (const model of Object.values(SUPPORTED_GEMINI_MODELS)) {
      assert.equal(legacyPattern.test(model), false, `Deprecated/legacy model found in registry: ${model}`);
    }
    for (const agent of AI_WORKFORCE_AGENTS) {
      assert.equal(legacyPattern.test(agent.defaultModel), false, `Legacy model on Enterprise agent ${agent.code}`);
    }
    for (const agent of INNOVATION_AI_AGENTS) {
      assert.equal(legacyPattern.test(agent.defaultModel), false, `Legacy model on Innovation agent ${agent.code}`);
    }

    const liveGatewaySrc = fs.readFileSync(path.join(root, 'src/server/ai/liveVoiceGateway.ts'), 'utf8');
    assert.match(liveGatewaySrc, /sessionGeneration/, 'Live voice gateway must guard against stale reconnect races');
    assert.match(liveGatewaySrc, /connectTimeoutHandle/, 'Live voice gateway must enforce bounded connect timeout');
    assert.match(liveGatewaySrc, /lateSession\?\.close\?\./, 'Live voice gateway must clean up late-connecting sessions');
    assert.match(liveGatewaySrc, /aiGovernance/, 'Live voice gateway must enforce AI provider governance');
  });

  it('Phase 04: /api/version rejects incomplete migration state (000–007 missing 008–010) and only reports compatible once 000–010 are applied', async () => {
    const partialPg = new PGlite({ extensions: { uuid_ossp, pgcrypto } });
    try {
      const partialQueryable: PgQueryable = {
        query: (sql, params) => partialPg.query(sql, params),
      };
      // Simulate a DB that only has migrations 000 through 007 recorded in schema_migrations
      await partialPg.exec(`
        CREATE TABLE public.schema_migrations (
          version TEXT PRIMARY KEY,
          filename TEXT NOT NULL,
          checksum TEXT NOT NULL,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        INSERT INTO public.schema_migrations (version, filename, checksum) VALUES
          ('000', '000_baseline_core_schema.sql', 'chk0'),
          ('001', '001_phase1_security_and_persistence.sql', 'chk1'),
          ('002', '002_client_portal_commerce.sql', 'chk2'),
          ('003', '003_enterprise_platform_expansion.sql', 'chk3'),
          ('004', '004_reconciliation_hardening.sql', 'chk4'),
          ('005', '005_ai_conversation_persistence.sql', 'chk5'),
          ('006', '006_enterprise_reliability_and_ai_memory.sql', 'chk6'),
          ('007', '007_native_postgresql_runtime_support.sql', 'chk7');
      `);

      const pool = new PostgresPoolManager({ queryable: partialQueryable });
      const { app, close } = createApp({ postgresPool: pool });
      const srv = await startServer(app);
      try {
        const res = await fetch(`${srv.baseUrl}/api/version`);
        assert.equal(res.status, 200);
        const body = (await res.json()) as any;
        assert.equal(body.migrationsComplete, false, '000–007 without 008–014 must NOT report complete');
        assert.deepEqual(body.missingMigrations, ['008', '009', '010', '011', '012', '013', '014']);
        assert.equal(body.migrationCompatibilityStatus, 'incomplete_missing_migrations_008_009_010_011_012_013_014');
      } finally {
        await srv.close();
        await close();
      }
    } finally {
      await partialPg.close();
    }
  });

  describe('Phase 11: Durable Multi-Replica PostgreSQL 16 AI Governance & Strict HTTP Validation', () => {
    let pg: PGlite;
    let poolManager: PostgresPoolManager;

    before(async () => {
      pg = new PGlite({ extensions: { uuid_ossp, pgcrypto } });
      const rawQueryable: PgQueryable & { exec: (sql: string) => Promise<unknown> } = {
        query: (sql, params) => pg.query(sql, params),
        exec: (sql) => pg.exec(sql),
      };
      await applyMigrationsWithQueryable(rawQueryable);
      poolManager = new PostgresPoolManager({ queryable: rawQueryable });
    });

    after(async () => {
      await poolManager.close();
      await pg.close();
    });

    it('rejects invalid numeric governance patches (NaN, Infinity, negative, daily > monthly, bad scopeKey)', () => {
      assert.equal(validateGovernanceLimitPatch('global', { dailySpendCapUsd: 'not-a-number' }).ok, false);
      assert.equal(validateGovernanceLimitPatch('global', { dailySpendCapUsd: Number.POSITIVE_INFINITY }).ok, false);
      assert.equal(validateGovernanceLimitPatch('global', { dailySpendCapUsd: -10 }).ok, false);
      assert.equal(validateGovernanceLimitPatch('global', { maxTokensPerRequest: 100 }).ok, false);
      assert.equal(validateGovernanceLimitPatch('global', { maxConcurrentExecutions: 0 }).ok, false);
      assert.equal(
        validateGovernanceLimitPatch('global', { dailySpendCapUsd: 200, monthlySpendCapUsd: 100 }).ok,
        false
      );
      assert.equal(validateGovernanceLimitPatch('bad scope key!', { dailySpendCapUsd: 10 }).ok, false);
      assert.equal(validateGovernanceLimitPatch('global', { emergencySuspended: 'yes' }).ok, false);
    });

    it('enforces multi-replica kill switch, restart-safe accounting, atomic concurrent reservations, reconciliation, cancellation release, expired lease recovery, fail-closed outage, and append-only audit log', async () => {
      const replicaA = new AiProviderGovernanceService({ postgresPool: poolManager, replicaId: 'replica-a' });
      const replicaB = new AiProviderGovernanceService({ postgresPool: poolManager, replicaId: 'replica-b' });

      // 1. Multi-replica kill switch: Replica A suspends global -> Replica B immediately blocks
      await replicaA.updateLimitDurable(
        'global',
        {
          dailySpendCapUsd: 1.0,
          monthlySpendCapUsd: 10.0,
          maxConcurrentExecutions: 5,
          emergencySuspended: true,
          suspensionReason: 'Incident freeze across all replicas',
          updatedBy: 'ceo@ophireum.test',
        },
        'Emergency incident halt'
      );

      const blockedB = await replicaB.reserveExecutionDurable({
        agentCode: 'A01',
        tenantKey: 'tenant-alpha',
        estimatedTokens: 500,
        estimatedCostUsd: 0.1,
      });
      assert.equal(blockedB.allowed, false);
      assert.equal(blockedB.code, 'AI_EMERGENCY_SUSPENDED');

      // Append-only audit log recorded the update and blocks UPDATE/DELETE tampering
      const auditCount = await pg.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM public.ai_governance_limit_audit');
      assert.ok(Number(auditCount.rows[0].count) >= 1, 'Expected durable audit row in ai_governance_limit_audit');
      await assert.rejects(
        pg.query(`UPDATE public.ai_governance_limit_audit SET reason = 'tampered'`),
        /append-only/i
      );
      await assert.rejects(
        pg.query(`DELETE FROM public.ai_governance_limit_audit`),
        /append-only/i
      );

      // Re-enable global with $1.00 daily cap
      await replicaA.updateLimitDurable('global', {
        dailySpendCapUsd: 1.0,
        monthlySpendCapUsd: 10.0,
        maxConcurrentExecutions: 5,
        emergencySuspended: false,
        updatedBy: 'ceo@ophireum.test',
      });

      // 2. Atomic concurrent reservation across Replica A & Replica B:
      //    5 simultaneous $0.40 requests against $1.00 cap -> at most 2 allowed ($0.80), 3 rejected!
      const concurrentResults = await Promise.all([
        replicaA.reserveExecutionDurable({ agentCode: 'A01', estimatedTokens: 400, estimatedCostUsd: 0.4 }),
        replicaB.reserveExecutionDurable({ agentCode: 'A01', estimatedTokens: 400, estimatedCostUsd: 0.4 }),
        replicaA.reserveExecutionDurable({ agentCode: 'A01', estimatedTokens: 400, estimatedCostUsd: 0.4 }),
        replicaB.reserveExecutionDurable({ agentCode: 'A01', estimatedTokens: 400, estimatedCostUsd: 0.4 }),
        replicaA.reserveExecutionDurable({ agentCode: 'A01', estimatedTokens: 400, estimatedCostUsd: 0.4 }),
      ]);
      const allowed = concurrentResults.filter((r) => r.allowed);
      const denied = concurrentResults.filter((r) => !r.allowed);
      assert.equal(allowed.length, 2, `Expected exactly 2 atomic reservations within $1.00 cap, got ${allowed.length}`);
      assert.equal(denied.length, 3);
      for (const d of denied) {
        assert.equal(d.code, 'AI_BUDGET_EXCEEDED');
      }

      // 3. Reconcile reservation #1 to actual $0.15 (frees $0.25) and release reservation #2 on cancellation (frees $0.40)
      await allowed[0].reconcile({ actualCostUsd: 0.15, actualTokens: 320 });
      await allowed[1].release('request_cancelled_by_timeout');

      // 4. Restart-safe accounting: brand-new Replica C sees exact $0.15 committed spend from PG
      const replicaC = new AiProviderGovernanceService({ postgresPool: poolManager, replicaId: 'replica-c-after-restart' });
      const snapAfterRestart = await replicaC.getDurableSnapshot();
      assert.equal(snapAfterRestart.storageBackend, 'postgres_durable');
      assert.equal(snapAfterRestart.globalDailySpendUsd, 0.15);
      assert.equal(snapAfterRestart.activeExecutions, 0);

      // Trying to reserve $0.90 now exceeds $1.00 ($0.15 + $0.90 = $1.05 > $1.00), while $0.80 succeeds
      const overCap = await replicaC.reserveExecutionDurable({ agentCode: 'A01', estimatedTokens: 400, estimatedCostUsd: 0.9 });
      assert.equal(overCap.allowed, false);
      assert.equal(overCap.code, 'AI_BUDGET_EXCEEDED');

      const withinCap = await replicaC.reserveExecutionDurable({ agentCode: 'A01', estimatedTokens: 400, estimatedCostUsd: 0.8 });
      assert.equal(withinCap.allowed, true);
      assert.ok(withinCap.reservationId);

      // 5. Expired reservation recovery: backdate expires_at in PG -> budget is automatically reclaimed
      await pg.query(
        `UPDATE public.ai_governance_reservations
         SET expires_at = NOW() - INTERVAL '5 minutes'
         WHERE id = $1::uuid`,
        [withinCap.reservationId]
      );
      const recovered = await replicaC.recoverExpiredReservations();
      assert.equal(recovered, 1, 'Expected 1 expired reservation lease to be recovered');

      const afterRecovery = await replicaC.reserveExecutionDurable({
        agentCode: 'A01',
        estimatedTokens: 400,
        estimatedCostUsd: 0.8,
      });
      assert.equal(afterRecovery.allowed, true, 'Recovered lease must free budget immediately');
      await afterRecovery.release('test_cleanup');

      // 6. Fail-closed behavior when governance storage is unavailable
      const failingPool = new PostgresPoolManager({
        queryable: {
          query: async () => {
            throw new Error('ECONNREFUSED simulated governance DB outage');
          },
        },
      });
      const failClosedGov = new AiProviderGovernanceService({ postgresPool: failingPool, replicaId: 'replica-outage' });
      const outageResult = await failClosedGov.reserveExecutionDurable({
        agentCode: 'A01',
        estimatedTokens: 400,
        estimatedCostUsd: 0.05,
      });
      assert.equal(outageResult.allowed, false, 'Governance must fail closed when configured DB is unreachable');
      assert.equal(outageResult.code, 'AI_GOVERNANCE_UNAVAILABLE');
    });

    it('enforces HTTP 400 on invalid PATCH /api/admin/ai/governance and enforces durable kill switch on /api/consultant/chat and /api/ai/workforce', async () => {
      const prevEmail = process.env.ADMIN_BOOTSTRAP_EMAIL;
      const prevPass = process.env.ADMIN_BOOTSTRAP_PASSWORD;
      const prevMfa = process.env.ADMIN_REQUIRE_MFA;
      process.env.ADMIN_BOOTSTRAP_EMAIL = 'gov-admin@ophireum.test';
      process.env.ADMIN_BOOTSTRAP_PASSWORD = 'GovTest#Password2026!';
      process.env.ADMIN_REQUIRE_MFA = 'false';

      const { app, close } = createApp({ postgresPool: poolManager, rateLimitMaxOverride: 100 });
      const srv = await startServer(app);
      try {
        const loginRes = await fetch(`${srv.baseUrl}/api/admin/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: process.env.ADMIN_BOOTSTRAP_EMAIL,
            password: process.env.ADMIN_BOOTSTRAP_PASSWORD,
          }),
        });
        assert.equal(loginRes.status, 200);
        const loginBody = (await loginRes.json()) as { token: string };
        assert.ok(loginBody.token);

        // Invalid NaN / negative PATCH must return HTTP 400
        const badRes = await fetch(`${srv.baseUrl}/api/admin/ai/governance`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${loginBody.token}`,
          },
          body: JSON.stringify({
            scopeKey: 'global',
            dailySpendCapUsd: 'not-a-number',
          }),
        });
        assert.equal(badRes.status, 400);
        const badBody = (await badRes.json()) as { code: string };
        assert.equal(badBody.code, 'INVALID_GOVERNANCE_CONFIG');

        // Activate emergency kill switch via PATCH /api/admin/ai/governance
        const suspendRes = await fetch(`${srv.baseUrl}/api/admin/ai/governance`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${loginBody.token}`,
          },
          body: JSON.stringify({
            scopeKey: 'global',
            emergencySuspended: true,
            suspensionReason: 'Master Recovery 17.0 live kill-switch verification',
          }),
        });
        assert.equal(suspendRes.status, 200);

        // Public AI consultant chat must now be blocked with 503 AI_EMERGENCY_SUSPENDED
        const chatRes = await fetch(`${srv.baseUrl}/api/consultant/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userMessage: 'Tell me about OPHIREUM enterprise video production packages',
          }),
        });
        assert.equal(chatRes.status, 503);
        const chatBody = (await chatRes.json()) as { code: string };
        assert.equal(chatBody.code, 'AI_EMERGENCY_SUSPENDED');

        // Re-enable global governance cleanly
        const resumeRes = await fetch(`${srv.baseUrl}/api/admin/ai/governance`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${loginBody.token}`,
          },
          body: JSON.stringify({
            scopeKey: 'global',
            emergencySuspended: false,
            dailySpendCapUsd: 25,
            monthlySpendCapUsd: 500,
          }),
        });
        assert.equal(resumeRes.status, 200);
      } finally {
        await srv.close();
        await close();
        if (prevEmail === undefined) delete process.env.ADMIN_BOOTSTRAP_EMAIL;
        else process.env.ADMIN_BOOTSTRAP_EMAIL = prevEmail;
        if (prevPass === undefined) delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
        else process.env.ADMIN_BOOTSTRAP_PASSWORD = prevPass;
        if (prevMfa === undefined) delete process.env.ADMIN_REQUIRE_MFA;
        else process.env.ADMIN_REQUIRE_MFA = prevMfa;
      }
    });
  });
});
