import assert from 'node:assert/strict';
import test from 'node:test';
import { readPaperclipConfig, isPublicPaperclipAddress, PaperclipClient, canAssignPaperclipAgent, type PaperclipTransport } from '../src/server/ai/paperclipClient';

const companyId = '11111111-1111-4111-8111-111111111111';
const agentId = '22222222-2222-4222-8222-222222222222';
const requestId = '33333333-3333-4333-8333-333333333333';
const issueId = '44444444-4444-4444-8444-444444444444';
const env = {
  PAPERCLIP_ENABLED: 'true', PAPERCLIP_BASE_URL: 'https://paperclip.example.org',
  PAPERCLIP_COMPANY_ID: companyId, PAPERCLIP_API_TOKEN: 'test-only-token',
  PAPERCLIP_AGENT_MAP_JSON: JSON.stringify({ A01: agentId }), PAPERCLIP_TASK_WRITES_ENABLED: 'true',
};

test('disabled and malformed configurations fail closed; only unique canonical mappings allowed', () => {
  assert.equal(readPaperclipConfig({ ...env, PAPERCLIP_ENABLED: 'false' }), null);
  for (const origin of ['http://paperclip.example.org', 'https://127.0.0.1', 'https://[::1]', 'https://169.254.169.254', 'https://service.internal', 'https://paperclip.example.org/path', 'https://user:secret@paperclip.example.org', 'https://paperclip.example.org?x=1', 'https://paperclip.example.org:8443']) {
    assert.equal(readPaperclipConfig({ ...env, PAPERCLIP_BASE_URL: origin }), null, origin);
  }
  assert.equal(readPaperclipConfig({ ...env, PAPERCLIP_COMPANY_ID: '../other' }), null);
  assert.equal(readPaperclipConfig({ ...env, PAPERCLIP_API_TOKEN: 'a b' }), null);
  for (const mapping of ['[]', '{', '{"A99":"bad"}', JSON.stringify({ A01: agentId, A02: agentId })]) {
    assert.equal(readPaperclipConfig({ ...env, PAPERCLIP_AGENT_MAP_JSON: mapping }), null);
  }
  assert.ok(readPaperclipConfig(env));
  assert.equal(readPaperclipConfig({ ...env, PAPERCLIP_TASK_WRITES_ENABLED: 'false' })?.writesEnabled, false);
});

test('DNS egress policy denies reserved, metadata, loopback, private, CGNAT and IPv6 IPs', () => {
  for (const address of ['0.0.0.0','127.0.0.1','10.0.0.1','192.168.1.1','172.16.0.1','169.254.169.254','100.64.0.1','192.0.2.1','198.18.0.1','224.0.0.1','255.255.255.255','::1','::ffff:8.8.8.8']) {
    assert.equal(isPublicPaperclipAddress(address), false, address);
  }
  assert.equal(isPublicPaperclipAddress('8.8.8.8'), true);
});

test('company and employee verification projects only expected fields; POST is scoped and approved assignment is explicit', async () => {
  const calls: { method: string; path: string; body?: object }[] = [];
  const transport: PaperclipTransport = async (_config, method, path, body) => {
    calls.push({ method, path, body });
    if (path.endsWith('/agents')) return [{ id: agentId, companyId, name: 'Pilot Employee', status: 'idle', adapterConfig: { secret: 'never-return' } }];
    if (method === 'POST') return { id: issueId, companyId, assigneeAgentId: agentId, status: 'todo', title: '[OMP ' + requestId + '] Review' };
    return { id: companyId, name: 'OMP', privateField: 'never-return' };
  };
  const client = new PaperclipClient(readPaperclipConfig(env)!, transport);
  const directory = await client.directory();
  assert.deepEqual(directory, { company: { id: companyId, name: 'OMP' }, agents: [{ id: agentId, name: 'Pilot Employee', status: 'idle' }] });
  assert.equal(canAssignPaperclipAgent(directory.agents[0]), true);
  for (const status of ['paused', 'terminated', 'error', 'running', 'pending_approval']) assert.equal(canAssignPaperclipAgent({ ...directory.agents[0], status }), false);
  assert.equal((await client.createIssue(agentId, requestId, 'Review', 'Advisory only')).id, issueId);
  assert.deepEqual(calls.map(c => [c.method,c.path]), [['GET','/api/companies/' + companyId], ['GET','/api/companies/' + companyId + '/agents'], ['POST','/api/companies/' + companyId + '/issues']]);
  assert.deepEqual(calls[2].body, { title: '[OMP ' + requestId + '] Review', description: 'Advisory only', assigneeAgentId: agentId, status: 'todo', priority: 'medium' });
});

test('foreign company, foreign agents, malformed response and disabled writes are rejected', async () => {
  const config = readPaperclipConfig(env)!;
  await assert.rejects(new PaperclipClient(config, async () => ({ id: issueId, name: 'Other' })).directory());
  await assert.rejects(new PaperclipClient(config, async (_c,_m,path) => path.endsWith('/agents') ? [{ id: agentId, companyId: issueId, name: 'Other', status: 'idle' }] : { id: companyId, name: 'OMP' }).directory());
  await assert.rejects(new PaperclipClient(config, async (_c,_m,path) => path.endsWith('/agents') ? { agents: [] } : { id: companyId, name: 'OMP' }).directory());
  let calls = 0;
  const off = new PaperclipClient({ ...config, writesEnabled: false }, async () => { calls++; return {}; });
  await assert.rejects(off.createIssue(agentId, requestId, 'Review', 'Advisory'));
  const on = new PaperclipClient(config, async () => { calls++; return {}; });
  await assert.rejects(on.createIssue(issueId, requestId, 'Review', 'Advisory'));
  assert.equal(calls, 0);
});

test('transport errors and foreign issue responses never become verified results', async () => {
  const config = readPaperclipConfig(env)!;
  await assert.rejects(new PaperclipClient(config, async () => { throw new Error('provider unavailable'); }).directory());
  await assert.rejects(new PaperclipClient(config, async () => ({ id: issueId, companyId: requestId, assigneeAgentId: agentId, status: 'todo', title: 'Review' })).createIssue(agentId, requestId, 'Review', 'Advisory'));
});
