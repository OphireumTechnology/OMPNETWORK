import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { createPaperclipIntegrationRouter } from '../src/server/routes/paperclipIntegrationRoutes';
import { PostgresPoolManager } from '../src/server/db/postgresPool';

const companyId = '11111111-1111-4111-8111-111111111111';
const agentId = '22222222-2222-4222-8222-222222222222';
const taskId = '33333333-3333-4333-8333-333333333333';
const issueId = '44444444-4444-4444-8444-444444444444';

test('Paperclip denies unauthenticated access without calls', async () => {
  const app = express();
  app.use('/paperclip', createPaperclipIntegrationRouter({
    requirePermission: () => (_req: any, res: any) => res.status(403).json({ error: 'Forbidden' }),
  } as any));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    assert.equal((await fetch('http://127.0.0.1:' + addr.port + '/paperclip/status')).status, 403);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

test('durable proposal, separate MFA approver, concurrent approval, remote error and reconciliation', async () => {
  const values = {
    PAPERCLIP_ENABLED: 'true', PAPERCLIP_BASE_URL: 'https://paperclip.example.org',
    PAPERCLIP_COMPANY_ID: companyId, PAPERCLIP_API_TOKEN: 'test-only-token',
    PAPERCLIP_AGENT_MAP_JSON: JSON.stringify({ A00: agentId }),
    PAPERCLIP_TASK_WRITES_ENABLED: 'true', AI_EMERGENCY_SUSPENDED: 'false',
  };
  const previous = Object.fromEntries(Object.keys(values).map(k => [k, process.env[k]]));
  Object.assign(process.env, values);
  const pg = new PGlite();
  let server: ReturnType<express.Express['listen']> | undefined;
  try {
    await pg.exec('CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;');
    await pg.exec(readFileSync('docs/development/paperclip-approval-schema.sql', 'utf8'));
    const pool = new PostgresPoolManager({ queryable: { query: (sql: string, params?: unknown[]) => pg.query(sql, params as any) } as any });
    let dispatched = 0; let fail = false; let stopped = false; let currentIssue: Record<string, unknown> = {};
    const app = express();
    app.use(express.json());
    app.use('/paperclip', createPaperclipIntegrationRouter({
      requirePermission: (permission: string) => (req: any, res: any, next: any) => {
        const actor = req.headers['x-test-actor'];
        if (!actor || (permission === 'ai.approve' && actor === 'viewer')) return res.status(403).json({ error: 'Forbidden' });
        req.adminUser = { id: actor };
        req.adminMfaVerified = req.headers['x-test-mfa'] === 'yes';
        return next();
      },
    } as any, { pool,
      governance: { storageBackend: 'postgres_durable', getDurableSnapshot: async () => ({
        limits: [{ scopeKey: 'global', emergencySuspended: stopped, dailySpendCapUsd: 10, monthlySpendCapUsd: 100, maxConcurrentExecutions: 2 }],
        globalDailySpendUsd: 0, globalMonthlySpendUsd: 0, reservedSpendUsd: 0, activeExecutions: 0,
      }) } as any,
      transport: async (_config, method, route, body) => {
        if (method === 'POST') {
          dispatched++;
          if (fail) throw new Error('simulated lost response');
          currentIssue = { id: issueId, companyId, ...(body as object) };
          return currentIssue;
        }
        if (route.endsWith('/agents')) return [{ id: agentId, companyId, name: 'Supervisor', status: 'idle' }];
        if (route.includes('/issues/')) return currentIssue;
        return { id: companyId, name: 'OMP' };
      },
    }));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const api = (path: string, actor = 'maker', body?: object, mfa = true) => fetch('http://127.0.0.1:' + addr.port + '/paperclip' + path, {
      method: body ? 'POST' : 'GET', headers: { 'x-test-actor': actor, 'x-test-mfa': mfa ? 'yes' : 'no', 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const status = await (await api('/status')).json();
    assert.equal(status.reachable, true); assert.equal(status.mappings.length, 43);
    assert.equal(status.mappings.filter((m: any) => m.mapping === 'verified').length, 1);
    assert.ok(!JSON.stringify(status).includes('test-only-token'));
    const proposal = { requestId: taskId, agentCode: 'A00', template: 'public_site_review' };
    assert.equal((await api('/tasks', 'maker', proposal, false)).status, 403);
    process.env.PAPERCLIP_TASK_WRITES_ENABLED = 'false';
    assert.equal((await api('/tasks', 'maker', proposal)).status, 503);
    process.env.PAPERCLIP_TASK_WRITES_ENABLED = 'true';
    assert.equal((await api('/tasks', 'maker', proposal)).status, 201);
    assert.equal((await api('/tasks', 'maker', proposal)).status, 201);
    assert.equal(dispatched, 0);
    assert.equal((await api('/tasks/' + taskId + '/approve', 'maker', {})).status, 409);
    assert.equal((await api('/tasks/' + taskId + '/approve', 'checker', {}, false)).status, 403);
    stopped = true;
    assert.equal((await api('/tasks/' + taskId + '/approve', 'checker', {})).status, 409);
    stopped = false;
    const results = await Promise.all([api('/tasks/' + taskId + '/approve', 'checker', {}), api('/tasks/' + taskId + '/approve', 'checker2', {})]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    assert.equal(dispatched, 1);
    assert.equal((await (await api('/tasks/' + taskId + '/remote')).json()).remoteStatus, 'todo');
    const second = '55555555-5555-4555-8555-555555555555';
    assert.equal((await api('/tasks', 'maker', { ...proposal, requestId: second })).status, 201);
    fail = true;
    assert.equal((await api('/tasks/' + second + '/approve', 'checker', {})).status, 502);
    assert.equal((await api('/tasks/' + second + '/approve', 'checker', {})).status, 409);
    assert.equal(dispatched, 2);
    await pg.query("UPDATE omp_paperclip.task_requests SET updated_at=now()-interval '2 minutes' WHERE id=$1", [second]);
    assert.equal((await api('/tasks/' + second + '/reconcile', 'checker', { remoteIssueId: issueId })).status, 409);
    const newIssue = '66666666-6666-4666-8666-666666666666';
    currentIssue = { id: newIssue, companyId, assigneeAgentId: agentId, title: '[OMP ' + second + '] Review OMP public website', status: 'todo' };
    assert.equal((await api('/tasks/' + second + '/reconcile', 'checker', { remoteIssueId: newIssue })).status, 200);
    assert.equal(dispatched, 2);
  } finally {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    await pg.close();
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
