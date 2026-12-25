import { Router, type Response } from 'express';
import type { AuthenticatedAdminRequest, AdminAuthService } from '../auth';
import type { PostgresPoolManager } from '../db/postgresPool';
import type { AiProviderGovernanceService } from '../ai/providerGovernance';
import { CANONICAL_43_AGENTS } from '../../shared/canonicalAgentRegistry';
import { canAssignPaperclipAgent, PaperclipClient, PAPERCLIP_UUID, readPaperclipConfig, type PaperclipConfig, type PaperclipDirectory, type PaperclipTransport } from '../ai/paperclipClient';
import { isPaperclipTemplate, PAPERCLIP_TEMPLATES, paperclipScope, PaperclipTaskStore, type TaskRow } from '../ai/paperclipTasks';

type Options = { pool?: PostgresPoolManager | null; governance?: AiProviderGovernanceService; transport?: PaperclipTransport };
const base = (req: AuthenticatedAdminRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!req.adminUser?.id || !req.adminMfaVerified) {
    res.status(403).json({ success: false, error: 'MFA-verified administrator required.' });
    return null;
  }
  return req.adminUser.id;
};
function failure(res: Response, status: number, error: string) {
  res.status(status).json({ success: false, error });
}
function publicTask(row: TaskRow, actor: string) {
  return { id: row.id, agentCode: row.agent_code, template: row.template_key, state: row.state,
    createdAt: row.created_at, reviewedAt: row.reviewed_at, updatedAt: row.updated_at,
    requestedByYou: row.requested_by === actor, remoteIssueId: row.remote_issue_id };
}
const validId = (value: unknown): value is string => typeof value === 'string' && PAPERCLIP_UUID.test(value);

export function createPaperclipIntegrationRouter(authService: AdminAuthService, options: Options = {}): Router {
  const router = Router();
  const store = options.pool?.isConfigured ? new PaperclipTaskStore(options.pool) : null;
  let cached: { scope: string; at: number; directory: PaperclipDirectory } | null = null;
  let inFlight: { scope: string; promise: Promise<PaperclipDirectory> } | null = null;
  const client = (config: PaperclipConfig) => new PaperclipClient(config, options.transport);
  const directory = async (config: PaperclipConfig, fresh = false) => {
    if (fresh) return client(config).directory();
    const scope = paperclipScope(config);
    if (cached?.scope === scope && Date.now() - cached.at < 15000) return cached.directory;
    if (inFlight?.scope === scope) return inFlight.promise;
    const promise = client(config).directory();
    inFlight = { scope, promise };
    try {
      const result = await promise;
      cached = { scope, at: Date.now(), directory: result };
      return result;
    } finally { if (inFlight?.promise === promise) inFlight = null; }
  };
  const ready = (res: Response, write = false) => {
    const config = readPaperclipConfig(process.env);
    if (!config || !store || (write && !config.writesEnabled)) {
      failure(res, 503, 'Paperclip task operations are disabled or durable storage is unavailable.'); return null;
    }
    return { config, scope: paperclipScope(config), store };
  };
  const permitsDispatch = async (code: string) => {
    if (process.env.AI_EMERGENCY_SUSPENDED === 'true' || options.governance?.storageBackend !== 'postgres_durable') return false;
    const snapshot = await options.governance.getDurableSnapshot();
    const global = snapshot.limits.find(l => l.scopeKey === 'global');
    const agent = snapshot.limits.find(l => l.scopeKey === code);
    return Boolean(global && !global.emergencySuspended && !agent?.emergencySuspended &&
      snapshot.globalDailySpendUsd + snapshot.reservedSpendUsd < global.dailySpendCapUsd &&
      snapshot.globalMonthlySpendUsd + snapshot.reservedSpendUsd < global.monthlySpendCapUsd &&
      snapshot.activeExecutions < global.maxConcurrentExecutions);
  };
  router.get('/status', authService.requirePermission('ai.read'), async (_req: AuthenticatedAdminRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const enabled = process.env.PAPERCLIP_ENABLED === 'true';
    const config = readPaperclipConfig(process.env);
    const durableStorage = Boolean(config && store && await store.available());
    const common = { success: true, provider: 'paperclip',
      connectionMode: config?.writesEnabled ? 'approval_gated' : 'read_only',
      companyIdConfigured: Boolean(process.env.PAPERCLIP_COMPANY_ID?.trim()),
      authenticationConfigured: Boolean(process.env.PAPERCLIP_API_TOKEN?.trim()),
      durableStorage, writesEnabled: Boolean(config?.writesEnabled && durableStorage),
      templates: Object.entries(PAPERCLIP_TEMPLATES).map(([key, value]) => ({ key, ...value })),
    };
    if (!config) { res.json({ ...common, reachable: false, status: enabled ? 'unconfigured' : 'disabled', mappings: [] }); return; }
    try {
      const result = await directory(config);
      const mappings = CANONICAL_43_AGENTS.map(agent => {
        const remote = result.agents.find(a => a.id === config.agentIds[agent.code]);
        return { code: agent.code, name: agent.canonicalName, department: agent.department, riskTier: agent.riskTier,
          remoteId: remote?.id ?? null, remoteName: remote?.name ?? null, remoteStatus: remote?.status ?? null,
          mapping: remote ? 'verified' : config.agentIds[agent.code] ? 'missing' : 'unmapped',
          assignable: canAssignPaperclipAgent(remote) && ['low', 'medium'].includes(agent.riskTier) };
      });
      res.json({ ...common, reachable: true, status: 'connected', checkedAt: new Date(cached?.at ?? Date.now()).toISOString(), company: result.company,
        remoteEmployees: result.agents, mappings });
    } catch { res.json({ ...common, reachable: false, status: 'unreachable', mappings: [] }); }
  });
  router.get('/tasks', authService.requirePermission('ai.read'), async (req: AuthenticatedAdminRequest, res) => {
    const actor = base(req, res); if (!actor) return;
    const context = ready(res); if (!context) return;
    try { res.json({ success: true, tasks: (await context.store.list(context.scope)).map(row => publicTask(row, actor)) }); }
    catch { failure(res, 503, 'Paperclip task ledger unavailable.'); }
  });
  router.post('/tasks', authService.requirePermission('ai.execute'), async (req: AuthenticatedAdminRequest, res) => {
    const actor = base(req, res); if (!actor) return;
    const context = ready(res, true); if (!context) return;
    const { requestId, agentCode, template } = req.body || {};
    const agent = CANONICAL_43_AGENTS.find(a => a.code === agentCode);
    if (!validId(requestId) || !agent || !['low', 'medium'].includes(agent.riskTier) || !isPaperclipTemplate(template)) {
      failure(res, 400, 'Invalid request ID, pilot employee or task template.'); return;
    }
    try {
      const remote = (await directory(context.config, true)).agents.find(a => a.id === context.config.agentIds[agent.code]);
      if (!remote || !canAssignPaperclipAgent(remote)) { failure(res, 409, 'Employee mapping is not verified and assignable.'); return; }
      const row = await context.store.propose(context.scope, requestId, agent.code, remote.id, template, actor);
      if (!row) { failure(res, 409, 'Request conflict or pending request limit reached.'); return; }
      res.status(201).json({ success: true, task: publicTask(row, actor) });
    } catch { failure(res, 503, 'Could not create approval request.'); }
  });
  router.post('/tasks/:id/reject', authService.requirePermission('ai.approve'), async (req: AuthenticatedAdminRequest, res) => {
    const actor = base(req, res); if (!actor) return;
    const context = ready(res); if (!context) return;
    if (!validId(req.params.id)) { failure(res, 400, 'Invalid task ID.'); return; }
    try {
      const row = await context.store.reject(context.scope, req.params.id, actor);
      if (!row) { failure(res, 409, 'Request is not pending or cannot be reviewed by this administrator.'); return; }
      res.json({ success: true, task: publicTask(row, actor) });
    } catch { failure(res, 503, 'Could not reject request.'); }
  });
  router.post('/tasks/:id/approve', authService.requirePermission('ai.approve'), async (req: AuthenticatedAdminRequest, res) => {
    const actor = base(req, res); if (!actor) return;
    const context = ready(res, true); if (!context) return;
    const taskId = req.params.id;
    if (!validId(taskId)) { failure(res, 400, 'Invalid task ID.'); return; }
    let claimed = false;
    try {
      const row = await context.store.find(context.scope, taskId);
      if (!row || row.state !== 'pending' || row.requested_by === actor || !isPaperclipTemplate(row.template_key)) {
        failure(res, 409, 'Request is not pending or requires a different approver.'); return;
      }
      if (context.config.agentIds[row.agent_code] !== row.remote_agent_id ||
          !(await permitsDispatch(row.agent_code))) { failure(res, 409, 'Mapping or OMP governance prohibits dispatch.'); return; }
      const remote = (await directory(context.config, true)).agents.find(a => a.id === row.remote_agent_id);
      if (!canAssignPaperclipAgent(remote)) { failure(res, 409, 'Mapped employee is not ready.'); return; }
      const dispatch = await context.store.claim(context.scope, taskId, actor);
      if (!dispatch) { failure(res, 409, 'Request expired, already reviewed, daily limit reached or reconciliation required.'); return; }
      claimed = true;
      // No retry after a claim. Unknown outcomes are durably blocked for reconciliation.
      if (!(await permitsDispatch(row.agent_code))) throw new Error('Governance changed during approval');
      const template = PAPERCLIP_TEMPLATES[row.template_key];
      const issue = await client(context.config).createIssue(row.remote_agent_id, taskId, template.title, template.description);
      const done = await context.store.finish(context.scope, taskId, issue.id);
      if (!done) throw new Error('Could not record remote issue');
      res.json({ success: true, task: publicTask(done, actor) });
    } catch {
      if (claimed) {
        await context.store.uncertain(context.scope, taskId).catch(() => undefined);
        failure(res, 502, 'Dispatch outcome not confirmed. Do not retry. Reconcile using the Paperclip issue reference.');
      } else failure(res, 503, 'Approval unavailable; no dispatch was attempted.');
    }
  });
  router.get('/tasks/:id/remote', authService.requirePermission('ai.read'), async (req: AuthenticatedAdminRequest, res) => {
    const actor = base(req, res); if (!actor) return;
    const context = ready(res); if (!context) return;
    if (!validId(req.params.id)) { failure(res, 400, 'Invalid task ID.'); return; }
    try {
      const row = await context.store.find(context.scope, req.params.id);
      if (!row?.remote_issue_id) { failure(res, 404, 'No confirmed remote issue.'); return; }
      const issue = await client(context.config).issue(row.remote_issue_id);
      res.json({ success: true, remoteIssueId: issue.id, remoteStatus: issue.status });
    } catch { failure(res, 503, 'Remote task status unavailable.'); }
  });
  router.post('/tasks/:id/reconcile', authService.requirePermission('ai.approve'), async (req: AuthenticatedAdminRequest, res) => {
    const actor = base(req, res); if (!actor) return;
    const context = ready(res); if (!context) return;
    if (!validId(req.params.id) || !validId(req.body?.remoteIssueId)) { failure(res, 400, 'Invalid request or remote issue ID.'); return; }
    try {
      const row = await context.store.find(context.scope, req.params.id);
      if (!row || row.requested_by === actor || !['uncertain', 'submitting'].includes(row.state) ||
          Date.now() - new Date(row.updated_at).getTime() < 60000 || !isPaperclipTemplate(row.template_key)) {
        failure(res, 409, 'Request cannot be reconciled by this administrator yet.'); return;
      }
      const issue = await client(context.config).issue(req.body.remoteIssueId);
      if (issue.assigneeAgentId !== row.remote_agent_id || issue.title !== '[OMP ' + row.id + '] ' + PAPERCLIP_TEMPLATES[row.template_key].title) {
        failure(res, 409, 'Paperclip issue does not match the approved request.'); return;
      }
      const done = await context.store.finish(context.scope, row.id, issue.id, actor);
      if (!done) { failure(res, 409, 'Request was already reconciled.'); return; }
      res.json({ success: true, task: publicTask(done, actor) });
    } catch { failure(res, 503, 'Reconciliation unavailable. No new issue was created.'); }
  });
  return router;
}
