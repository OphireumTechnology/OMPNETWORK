import { CANONICAL_43_AGENTS } from '../../shared/canonicalAgentRegistry';
import { PAPERCLIP_UUID, type PaperclipDirectory } from './paperclipClient';

/** Draft only: does not authorize a hire, provider spend, heartbeat, or task dispatch. */
export function buildPaperclipRosterPlan() {
  const codes = CANONICAL_43_AGENTS.map(agent => agent.code);
  if (codes.length !== 43 || new Set(codes).size !== 43) {
    throw new Error('Unexpected canonical workforce registry');
  }
  return CANONICAL_43_AGENTS.map(agent => ({
    code: agent.code,
    canonicalName: agent.canonicalName,
    department: agent.department,
    roleDescription: agent.description,
    remoteName: agent.code + ' | ' + agent.canonicalName,
    riskTier: agent.riskTier,
    canonicalApprovalRequired: agent.requiresHumanApproval,
    dispatchPilotRiskEligible: ['low', 'medium'].includes(agent.riskTier),
    remoteAgentId: null,
    intendedState: 'paused',
    scheduledHeartbeat: false,
    provider: 'not_configured',
    budgetStatus: 'not_authorized',
  }));
}

export type PaperclipMappingFinding = {
  code: string;
  expectedName: string;
  mapping: 'verified' | 'unmapped' | 'invalid_id' | 'duplicate_id' | 'missing' | 'name_mismatch' | 'duplicate_name';
  specifiedId: string | null;
  remoteStatus: string | null;
};

/** Verify explicit operator-supplied UUIDs against a live, company-scoped directory.
 * Names alone never create a mapping. This function has no mutation side effects.
 */
export function verifyPaperclipRoster(
  directory: PaperclipDirectory,
  configuredIds: Readonly<Record<string, string>>,
) {
  const plan = buildPaperclipRosterPlan();
  const knownCodes = new Set(plan.map(agent => agent.code));
  const unexpectedCodes = Object.keys(configuredIds).filter(code => !knownCodes.has(code));
  const counts = new Map<string, number>();
  for (const value of Object.values(configuredIds)) {
    if (typeof value === 'string') {
      const id = value.toLowerCase();
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  const findings: PaperclipMappingFinding[] = plan.map(agent => {
    const supplied = configuredIds[agent.code];
    const specifiedId = typeof supplied === 'string' && supplied.length > 0 ? supplied.toLowerCase() : null;
    const remote = directory.agents.find(employee => employee.id.toLowerCase() === specifiedId);
    let mapping: PaperclipMappingFinding['mapping'] = 'verified';
    if (!specifiedId) mapping = 'unmapped';
    else if (!PAPERCLIP_UUID.test(specifiedId)) mapping = 'invalid_id';
    else if ((counts.get(specifiedId) ?? 0) > 1) mapping = 'duplicate_id';
    else if (!remote) mapping = 'missing';
    else if (remote.name !== agent.remoteName) mapping = 'name_mismatch';
    else if (directory.agents.filter(employee => employee.name === agent.remoteName).length !== 1) mapping = 'duplicate_name';
    return { code: agent.code, expectedName: agent.remoteName, mapping, specifiedId, remoteStatus: remote?.status ?? null };
  });
  const verifiedCount = findings.filter(finding => finding.mapping === 'verified').length;
  return {
    companyId: directory.company.id,
    companyName: directory.company.name,
    verifiedCount,
    expectedCount: plan.length,
    unexpectedCodes,
    allMappingsVerified: verifiedCount === plan.length && unexpectedCodes.length === 0,
    findings,
  };
}
