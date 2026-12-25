import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPaperclipRosterPlan, verifyPaperclipRoster } from '../src/server/ai/paperclipCommissioning';
import type { PaperclipDirectory } from '../src/server/ai/paperclipClient';

const plan = buildPaperclipRosterPlan();
const company = { id: '10000000-0000-4000-8000-000000000001', name: 'Synthetic OMP staging' };
const directory: PaperclipDirectory = {
  company,
  agents: plan.map((entry, i) => ({
    id: '20000000-0000-4000-8000-' + String(i + 1).padStart(12, '0'),
    name: entry.remoteName,
    status: 'paused',
  })),
};
const explicit = Object.fromEntries(plan.map((entry, i) => [entry.code, directory.agents[i].id]));

test('activation draft retains all 43 canonical codes and starts unprovisioned with no schedules or providers', () => {
  assert.equal(plan.length, 43);
  assert.equal(new Set(plan.map(entry => entry.code)).size, 43);
  assert.equal(plan.filter(entry => entry.code.startsWith('A')).length, 25);
  assert.equal(plan.filter(entry => entry.code.startsWith('I')).length, 18);
  assert.ok(plan.every(entry => entry.remoteAgentId === null && entry.intendedState === 'paused' && !entry.scheduledHeartbeat && entry.provider === 'not_configured'));
  assert.ok(plan.filter(entry => ['high', 'critical'].includes(entry.riskTier)).every(entry => !entry.dispatchPilotRiskEligible));
});
test('exact company roster and 43 explicitly supplied unique IDs verifies without starting agents', () => {
  const result = verifyPaperclipRoster(directory, explicit);
  assert.equal(result.allMappingsVerified, true);
  assert.equal(result.verifiedCount, 43);
  assert.ok(result.findings.every(entry => entry.remoteStatus === 'paused'));
});
test('never infers a mapping by employee name alone; rejects missing, duplicated, foreign and mismatched IDs', () => {
  assert.equal(verifyPaperclipRoster(directory, {}).verifiedCount, 0);
  const result = verifyPaperclipRoster(directory, { ...explicit, A00: explicit.A01, A02: '30000000-0000-4000-8000-000000000001', A03: explicit.A04, A04: explicit.A03, X99: explicit.A05 });
  assert.equal(result.allMappingsVerified, false);
  assert.equal(result.findings.find(entry => entry.code === 'A00')?.mapping, 'duplicate_id');
  assert.equal(result.findings.find(entry => entry.code === 'A02')?.mapping, 'missing');
  assert.equal(result.findings.find(entry => entry.code === 'A03')?.mapping, 'name_mismatch');
  assert.deepEqual(result.unexpectedCodes, ['X99']);
});
test('duplicate remote names do not verify even with explicit UUIDs', () => {
  const duplicate: PaperclipDirectory = { ...directory, agents: [...directory.agents, { ...directory.agents[0], id: '30000000-0000-4000-8000-000000000001' }] };
  const result = verifyPaperclipRoster(duplicate, explicit);
  assert.equal(result.allMappingsVerified, false);
  assert.equal(result.findings[0].mapping, 'duplicate_name');
});
