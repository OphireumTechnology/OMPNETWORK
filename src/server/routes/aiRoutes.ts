import express, { Request, Response, Router } from 'express';
import { GoogleGenAI } from '@google/genai';
import { AdminAuthService, AuthenticatedAdminRequest } from '../auth';
import { EnterpriseAiWorkforceService } from '../ai/workforceService';
import { CentralKnowledgeService, KnowledgeDocumentRecord } from '../ai/knowledgeService';
import {
  isRestrictedBrandingDocumentRequest,
  RESTRICTED_BRANDING_REFUSAL_MESSAGE,
} from '../ai/brandingConfidentiality';
import { DatabaseRepository } from '../db/types';
import { sanitizePlainText } from '../validation';
import {
  AiProviderGovernanceService,
  GEMINI_CAPABILITY_MATRIX,
  SUPPORTED_GEMINI_MODELS,
} from '../ai/providerGovernance';
import { MultimediaStudioService, StudioMediaKind, StudioProductionProject } from '../ai/studioService';

const VALID_KB_CATEGORIES: KnowledgeDocumentRecord['category'][] = [
  'company_policy',
  'service_catalog',
  'pricing_guide',
  'sop',
  'faq',
  'legal',
  'brand_voice',
];

export function createAiRouter(deps: {
  authService: AdminAuthService;
  db: DatabaseRepository;
  workforceService: EnterpriseAiWorkforceService;
  knowledgeService: CentralKnowledgeService;
  aiClient: GoogleGenAI | null;
  aiGovernance?: AiProviderGovernanceService;
  studioService?: MultimediaStudioService;
}): Router {
  const router = Router();
  const { authService, db, workforceService, knowledgeService, aiClient, aiGovernance } = deps;
  const studioService = deps.studioService ?? new MultimediaStudioService(null, aiClient);

  const audit = async (
    req: AuthenticatedAdminRequest,
    action: string,
    entityType: string,
    entityId?: string,
    details: Record<string, unknown> = {}
  ) => {
    try {
      await db.writeAuditLog({
        correlationId: req.correlationId,
        actor: req.adminUser?.email || 'admin',
        actorRole: req.adminUser?.role || 'admin',
        action,
        entityType,
        entityId,
        details,
      });
    } catch {
      // Non-fatal if optional DB is unconfigured in local dev
    }
  };

  // Public read-only agent registry overview
  router.get('/agents/public', (_req: Request, res: Response) => {
    res.status(200).json({
      success: true,
      total: workforceService.listAgents().length,
      count: workforceService.listAgents().length,
      agents: workforceService.listAgents().map((a) => ({
        code: a.code,
        name: a.name,
        category: a.category,
        roleSummary: a.roleSummary,
        requiresApprovalByDefault: a.requiresApprovalByDefault,
        outputSchema: a.outputContract.schemaName,
      })),
    });
  });

  // Public safe knowledge search (strictly public tenantScope & public role only)
  router.get('/knowledge/search/public', async (req: Request, res: Response) => {
    const q = sanitizePlainText(req.query.q, 300);
    if (!q) {
      res.status(400).json({ success: false, error: 'Query parameter q is required.' });
      return;
    }
    if (isRestrictedBrandingDocumentRequest(q)) {
      res.status(200).json({
        success: true,
        restricted: true,
        policyMessage: RESTRICTED_BRANDING_REFUSAL_MESSAGE,
        hits: [],
      });
      return;
    }
    const hits = await knowledgeService.search(q, {
      limit: 4,
      tenantScope: 'public',
      actorRole: 'public',
      includeInternal: false,
    });
    res.status(200).json({ success: true, hits });
  });

  // Protected AI Workforce & Central Knowledge System routes
  router.get('/agents', authService.requirePermission('ai.read'), (_req: AuthenticatedAdminRequest, res: Response) => {
    res.status(200).json({
      success: true,
      total: workforceService.listAgents().length,
      count: workforceService.listAgents().length,
      agents: workforceService.listAgents(),
    });
  });

  router.get('/dashboard', authService.requirePermission('ai.read'), (_req: AuthenticatedAdminRequest, res: Response) => {
    res.status(200).json({
      success: true,
      dashboard: workforceService.getOperationalDashboard(),
      knowledgeStats: knowledgeService.getStats(),
    });
  });

  router.get('/executions', authService.requirePermission('ai.read'), (req: AuthenticatedAdminRequest, res: Response) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 50)));
    const tenantScope = sanitizePlainText(req.query.tenantScope, 80) || undefined;
    res.status(200).json({
      success: true,
      executions: workforceService.listExecutions(limit, tenantScope),
      pendingApprovals: workforceService.listPendingApprovals(),
    });
  });

  router.get('/jobs', authService.requirePermission('ai.read'), (_req: AuthenticatedAdminRequest, res: Response) => {
    res.status(200).json({
      success: true,
      jobs: workforceService.listQueuedJobs(),
      deadLetters: workforceService.listDeadLetters(),
    });
  });

  router.post('/jobs', authService.requirePermission('ai.execute'), async (req: AuthenticatedAdminRequest, res: Response) => {
    const admin = req.adminUser!;
    const code = sanitizePlainText(req.body?.agentCode, 10).toUpperCase();
    const agent = workforceService.getAgent(code);
    if (!agent) {
      res.status(404).json({ success: false, error: `Unknown AI agent code: ${code}` });
      return;
    }
    if (!agent.allowedRoles.includes(admin.role)) {
      res.status(403).json({ success: false, error: `Role "${admin.role}" cannot enqueue ${agent.code}.` });
      return;
    }
    const prompt = sanitizePlainText(req.body?.prompt, 4000);
    if (!prompt) {
      res.status(400).json({ success: false, error: 'prompt is required.' });
      return;
    }
    const rawPriority = sanitizePlainText(req.body?.priority, 20).toLowerCase();
    const priority = (['low', 'normal', 'high', 'critical'].includes(rawPriority) ? rawPriority : 'normal') as
      | 'low'
      | 'normal'
      | 'high'
      | 'critical';
    const idempotencyKey = sanitizePlainText(req.body?.idempotencyKey, 120) || undefined;
    const dependsOnJobIds = Array.isArray(req.body?.dependsOnJobIds)
      ? req.body.dependsOnJobIds.map((id: unknown) => sanitizePlainText(id, 80)).filter(Boolean)
      : undefined;
    const maxAttempts =
      typeof req.body?.maxAttempts === 'number' && Number.isFinite(req.body.maxAttempts)
        ? Math.floor(req.body.maxAttempts)
        : undefined;

    const job = workforceService.enqueueJob({
      agentCode: agent.code,
      actor: admin.email,
      actorRole: admin.role,
      prompt,
      context: req.body?.context && typeof req.body.context === 'object' ? req.body.context : undefined,
      tenantScope: sanitizePlainText(req.body?.tenantScope, 80) || 'ophireum_internal',
      priority,
      idempotencyKey,
      dependsOnJobIds,
      maxAttempts,
    });
    if (!job.deduplicated) {
      await audit(req, `ai_job_enqueued:${agent.code}`, 'ai_workforce_job_queue', job.id, {
        actionHash: job.actionHash,
        priority: job.priority,
        idempotencyKey: job.idempotencyKey,
        dependsOnCount: job.dependsOnJobIds.length,
      });
    }
    res.status(job.deduplicated ? 200 : 202).json({
      success: true,
      deduplicated: Boolean(job.deduplicated),
      job,
    });
  });

  router.post('/jobs/claim', authService.requirePermission('ai.execute'), async (req: AuthenticatedAdminRequest, res: Response) => {
    const workerId = sanitizePlainText(req.body?.workerId, 80) || `worker-${req.adminUser!.id}`;
    const leaseSeconds =
      typeof req.body?.leaseSeconds === 'number' && Number.isFinite(req.body.leaseSeconds)
        ? Math.max(10, Math.min(600, Math.floor(req.body.leaseSeconds)))
        : 60;
    const job = workforceService.claimNextJob(workerId, leaseSeconds);
    if (!job) {
      res.status(200).json({ success: true, job: null });
      return;
    }
    await audit(req, `ai_job_claimed:${job.agentCode}`, 'ai_workforce_job_queue', job.id, {
      workerId,
      leaseExpiresAt: job.leaseExpiresAt,
      attemptCount: job.attemptCount,
    });
    res.status(200).json({ success: true, job });
  });

  router.post('/jobs/:id/heartbeat', authService.requirePermission('ai.execute'), async (req: AuthenticatedAdminRequest, res: Response) => {
    const jobId = sanitizePlainText(req.params.id, 80);
    const workerId = sanitizePlainText(req.body?.workerId, 80) || `worker-${req.adminUser!.id}`;
    const leaseSeconds =
      typeof req.body?.leaseSeconds === 'number' && Number.isFinite(req.body.leaseSeconds)
        ? Math.max(10, Math.min(600, Math.floor(req.body.leaseSeconds)))
        : 60;
    const result = workforceService.heartbeatJob(jobId, workerId, leaseSeconds);
    if (result.error || !result.job) {
      res.status(result.statusCode || 400).json({ success: false, error: result.error });
      return;
    }
    res.status(200).json({ success: true, job: result.job });
  });

  router.post('/jobs/:id/process', authService.requirePermission('ai.execute'), async (req: AuthenticatedAdminRequest, res: Response) => {
    const jobId = sanitizePlainText(req.params.id, 80);
    const workerId = sanitizePlainText(req.body?.workerId, 80) || `worker-${req.adminUser!.id}`;
    const result = await workforceService.processJob(jobId, workerId);
    if (result.error && !result.job) {
      res.status(result.statusCode || 400).json({ success: false, error: result.error });
      return;
    }
    await audit(req, `ai_job_processed:${result.job?.agentCode || 'unknown'}`, 'ai_workforce_job_queue', jobId, {
      workerId,
      executionState: result.job?.executionState,
      executionId: result.execution?.id,
      deadLetterId: result.deadLetter?.id,
    });
    res.status(result.error ? result.statusCode || 500 : 200).json({
      success: !result.error,
      job: result.job,
      execution: result.execution,
      deadLetter: result.deadLetter,
      error: result.error,
    });
  });

  router.post('/jobs/:id/cancel', authService.requirePermission('ai.approve'), async (req: AuthenticatedAdminRequest, res: Response) => {
    const jobId = sanitizePlainText(req.params.id, 80);
    const reason = sanitizePlainText(req.body?.reason, 300) || undefined;
    const result = workforceService.cancelJob(jobId, req.adminUser!.email, reason);
    if (result.error || !result.job) {
      res.status(result.statusCode || 400).json({ success: false, error: result.error });
      return;
    }
    await audit(req, `ai_job_cancelled:${result.job.agentCode}`, 'ai_workforce_job_queue', jobId, {
      reason: result.job.cancelReason,
    });
    res.status(200).json({ success: true, job: result.job });
  });

  router.post('/jobs/dead-letters/:id/replay', authService.requirePermission('ai.approve'), async (req: AuthenticatedAdminRequest, res: Response) => {
    const dlqId = sanitizePlainText(req.params.id, 80);
    const result = workforceService.replayDeadLetter(dlqId, req.adminUser!.email);
    if (result.error || !result.job) {
      res.status(result.statusCode || 400).json({ success: false, error: result.error });
      return;
    }
    await audit(req, `ai_dead_letter_replayed:${result.job.agentCode}`, 'ai_workforce_job_queue', result.job.id, {
      deadLetterId: dlqId,
    });
    res.status(200).json({ success: true, job: result.job });
  });

  router.post(
    '/agents/:code/execute',
    authService.requirePermission('ai.execute'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const admin = req.adminUser!;
      const code = sanitizePlainText(req.params.code, 10).toUpperCase();
      const prompt = sanitizePlainText(req.body?.prompt, 4000);
      const context =
        req.body?.context && typeof req.body.context === 'object'
          ? (req.body.context as Record<string, unknown>)
          : undefined;
      const tenantScope = sanitizePlainText(req.body?.tenantScope, 80) || 'ophireum_internal';
      const forceApproval = Boolean(req.body?.forceApproval);

      const result = await workforceService.executeAgent({
        agentCode: code,
        actor: admin.email,
        actorRole: admin.role,
        prompt,
        context,
        tenantScope,
        forceApproval,
      });

      if (result.error || !result.execution) {
        res.status(result.statusCode || 400).json({ success: false, error: result.error });
        return;
      }

      res.status(result.execution.status === 'pending_approval' ? 202 : 200).json({
        success: true,
        execution: result.execution,
      });
    }
  );

  router.get('/approvals', authService.requirePermission('ai.read'), (_req: AuthenticatedAdminRequest, res: Response) => {
    res.status(200).json({
      success: true,
      approvals: workforceService.listPendingApprovals(),
    });
  });

  router.post(
    '/approvals/:id/decide',
    authService.requirePermission('ai.approve'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const admin = req.adminUser!;
      const rawDecision = String(req.body?.decision || '').toLowerCase().trim();
      const decision =
        rawDecision === 'approve' || rawDecision === 'approved'
          ? 'approve'
          : rawDecision === 'cancel' || rawDecision === 'cancelled'
            ? 'cancel'
            : rawDecision === 'reject' || rawDecision === 'rejected'
              ? 'reject'
              : null;
      if (!decision) {
        res.status(400).json({ success: false, error: 'decision must be "approve", "reject", or "cancel".' });
        return;
      }
      const note = sanitizePlainText(req.body?.note, 500);
      const expectedActionHash = sanitizePlainText(req.body?.actionHash, 128) || undefined;
      const result = await workforceService.decideApproval(
        sanitizePlainText(req.params.id, 80),
        decision,
        admin.email,
        admin.role,
        note,
        expectedActionHash
      );
      if (result.error || !result.execution) {
        res.status(result.statusCode || 400).json({ success: false, error: result.error });
        return;
      }
      res.status(200).json({ success: true, execution: result.execution });
    }
  );

  router.post(
    '/approvals/:id/cancel',
    authService.requirePermission('ai.approve'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const admin = req.adminUser!;
      const note = sanitizePlainText(req.body?.note, 500) || 'Cancelled via AI Governance Queue';
      const result = await workforceService.decideApproval(
        sanitizePlainText(req.params.id, 80),
        'cancel',
        admin.email,
        admin.role,
        note
      );
      if (result.error || !result.execution) {
        res.status(result.statusCode || 400).json({ success: false, error: result.error });
        return;
      }
      res.status(200).json({ success: true, execution: result.execution });
    }
  );

  // Central Knowledge System
  router.get('/knowledge/documents', authService.requirePermission('ai.read'), (req: AuthenticatedAdminRequest, res: Response) => {
    const status = sanitizePlainText(req.query.status, 30) || undefined;
    const tenantScope = sanitizePlainText(req.query.tenantScope, 80) || undefined;
    res.status(200).json({
      success: true,
      stats: knowledgeService.getStats(),
      documents: knowledgeService.listDocuments({ status, tenantScope, includeInternal: true }),
    });
  });

  router.post(
    '/knowledge/documents',
    authService.requirePermission('ai.knowledge.write'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const admin = req.adminUser!;
      const title = sanitizePlainText(req.body?.title, 180);
      const categoryRaw = sanitizePlainText(req.body?.category, 40) as KnowledgeDocumentRecord['category'];
      const category = VALID_KB_CATEGORIES.includes(categoryRaw) ? categoryRaw : 'sop';
      const tenantScope = sanitizePlainText(req.body?.tenantScope, 80) || 'public';
      const sourceRef = sanitizePlainText(req.body?.sourceRef, 160) || 'admin_console';
      const content = sanitizePlainText(req.body?.content, 40000);
      const autoApprove = Boolean(req.body?.autoApprove);

      if (!title || !content || content.length < 10) {
        res.status(400).json({ success: false, error: 'Document title and content (10+ chars) are required.' });
        return;
      }

      try {
        const result = await knowledgeService.ingestDocument({
          title,
          category,
          tenantScope,
          sourceRef,
          content,
          uploadedBy: admin.email,
          autoApprove,
        });
        await audit(req, 'kb_document_ingested', 'knowledge_document', result.document.id, {
          title: result.document.title,
          tenantScope,
          status: result.document.status,
          injectionPatternsNeutralized: result.injectionPatternsNeutralized,
        });
        res.status(201).json({
          success: true,
          document: result.document,
          injectionPatternsNeutralized: result.injectionPatternsNeutralized,
        });
      } catch (err: any) {
        res.status(400).json({ success: false, error: err?.message || 'Unable to ingest knowledge document.' });
      }
    }
  );

  router.post(
    '/knowledge/upload',
    express.json({ limit: '4mb' }),
    authService.requirePermission('ai.knowledge.write'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const admin = req.adminUser!;
      const fileName = sanitizePlainText(req.body?.fileName, 180);
      const mimeType = sanitizePlainText(req.body?.mimeType, 100);
      const contentBase64 = typeof req.body?.contentBase64 === 'string' ? req.body.contentBase64 : '';
      const title = sanitizePlainText(req.body?.title, 180) || fileName;
      const categoryRaw = sanitizePlainText(req.body?.category, 40) as KnowledgeDocumentRecord['category'];
      const category = VALID_KB_CATEGORIES.includes(categoryRaw) ? categoryRaw : 'sop';
      const tenantScope = sanitizePlainText(req.body?.tenantScope, 80) || 'public';
      const autoApprove = Boolean(req.body?.autoApprove);

      if (!fileName || !mimeType || !contentBase64) {
        res.status(400).json({ success: false, error: 'fileName, mimeType, and contentBase64 are required.' });
        return;
      }

      const outcome = await knowledgeService.uploadFileDocument({
        fileName,
        mimeType,
        contentBase64,
        title,
        category,
        tenantScope,
        uploadedBy: admin.email,
        autoApprove,
      });

      if (outcome.error || !outcome.document) {
        res.status(400).json({ success: false, error: outcome.error || 'Upload failed.' });
        return;
      }

      await audit(req, 'kb_file_uploaded', 'knowledge_document', outcome.document.id, {
        fileName,
        mimeType,
        tenantScope,
        injectionPatternsNeutralized: outcome.injectionPatternsNeutralized,
      });
      res.status(201).json({
        success: true,
        document: outcome.document,
        injectionPatternsNeutralized: outcome.injectionPatternsNeutralized,
      });
    }
  );

  router.post(
    '/knowledge/documents/:id/approve',
    authService.requirePermission('ai.knowledge.write'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const admin = req.adminUser!;
      const doc = await knowledgeService.approveDocument(sanitizePlainText(req.params.id, 80), admin.email);
      if (!doc) {
        res.status(404).json({ success: false, error: 'Knowledge document not found.' });
        return;
      }
      await audit(req, 'kb_document_approved', 'knowledge_document', doc.id, {
        title: doc.title,
        chunkCount: doc.chunkCount,
      });
      res.status(200).json({ success: true, document: doc });
    }
  );

  router.post(
    '/knowledge/documents/:id/reindex',
    authService.requirePermission('ai.knowledge.write'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const admin = req.adminUser!;
      const doc = await knowledgeService.reindexDocument(sanitizePlainText(req.params.id, 80), admin.email);
      if (!doc) {
        res.status(404).json({ success: false, error: 'Knowledge document not found.' });
        return;
      }
      await audit(req, 'kb_document_reindexed', 'knowledge_document', doc.id, {
        version: doc.version,
        chunkCount: doc.chunkCount,
      });
      res.status(200).json({ success: true, document: doc });
    }
  );

  router.post(
    '/knowledge/documents/:id/revoke',
    authService.requirePermission('ai.knowledge.write'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const doc = await knowledgeService.revokeDocumentAccess(sanitizePlainText(req.params.id, 80));
      if (!doc) {
        res.status(404).json({ success: false, error: 'Knowledge document not found.' });
        return;
      }
      await audit(req, 'kb_document_revoked', 'knowledge_document', doc.id);
      res.status(200).json({ success: true, document: doc });
    }
  );

  router.post(
    '/knowledge/documents/:id/quarantine',
    authService.requirePermission('ai.knowledge.write'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const admin = req.adminUser!;
      const reason = sanitizePlainText(req.body?.reason, 400) || 'Quarantined by administrator';
      const doc = await knowledgeService.quarantineDocument(sanitizePlainText(req.params.id, 80), reason, admin.email);
      if (!doc) {
        res.status(404).json({ success: false, error: 'Knowledge document not found.' });
        return;
      }
      await audit(req, 'kb_document_quarantined', 'knowledge_document', doc.id, { reason });
      res.status(200).json({ success: true, document: doc });
    }
  );

  router.delete(
    '/knowledge/documents/:id',
    authService.requirePermission('ai.knowledge.write'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const docId = sanitizePlainText(req.params.id, 80);
      const deleted = await knowledgeService.deleteDocument(docId);
      if (!deleted) {
        res.status(404).json({ success: false, error: 'Knowledge document not found.' });
        return;
      }
      await audit(req, 'kb_document_deleted', 'knowledge_document', docId);
      res.status(200).json({ success: true });
    }
  );

  router.get('/knowledge/search', authService.requirePermission('ai.read'), async (req: AuthenticatedAdminRequest, res: Response) => {
    const admin = req.adminUser!;
    const q = sanitizePlainText(req.query.q, 300);
    const tenantScope = sanitizePlainText(req.query.tenantScope, 80) || 'ophireum_internal';
    if (!q) {
      res.status(400).json({ success: false, error: 'Query parameter q is required.' });
      return;
    }
    const diagnostics = await knowledgeService.searchWithDiagnostics(q, {
      limit: 6,
      tenantScope,
      actorRole: admin.role,
      includeInternal: true,
      allowDegradedKeywordFallback: true,
    });
    res.status(200).json({
      success: true,
      retrievalMode: diagnostics.retrievalMode,
      embeddingProvider: diagnostics.embeddingProvider,
      fallbackNotice: diagnostics.fallbackNotice,
      hits: diagnostics.hits,
    });
  });

  router.post('/studio/blueprint', async (req: Request, res: Response) => {
    const idea = sanitizePlainText(req.body?.idea || req.body?.prompt, 1500);
    if (!idea || idea.length < 8) {
      res.status(400).json({ success: false, error: 'Please describe your project idea (minimum 8 characters).' });
      return;
    }

    if (isRestrictedBrandingDocumentRequest(idea)) {
      res.status(200).json({
        success: true,
        mode: 'policy_refusal',
        restricted: true,
        blueprint: RESTRICTED_BRANDING_REFUSAL_MESSAGE,
        citations: [],
      });
      return;
    }

    const kbHits = await knowledgeService.search(idea, {
      limit: 3,
      tenantScope: 'public',
      actorRole: 'public',
      includeInternal: false,
    });

    let reservation: Awaited<ReturnType<AiProviderGovernanceService['reserveExecutionDurable']>> | null = null;
    if (aiGovernance) {
      const estTokens = Math.max(256, Math.ceil(idea.length / 4) + 768);
      const estCost = aiClient ? Number(((estTokens / 1_000_000) * 0.35).toFixed(6)) : 0;
      reservation = await aiGovernance.reserveExecutionDurable({
        agentCode: 'A24',
        tenantKey: 'public_studio',
        estimatedTokens: estTokens,
        estimatedCostUsd: estCost,
      });
      if (!reservation.allowed) {
        const statusCode =
          reservation.code === 'AI_EMERGENCY_SUSPENDED' || reservation.code === 'AI_GOVERNANCE_UNAVAILABLE'
            ? 503
            : 429;
        res.status(statusCode).json({
          success: false,
          code: reservation.code,
          error: reservation.reason || 'AI Studio blueprint generation temporarily suspended by governance policy.',
        });
        return;
      }
    }

    if (aiClient) {
      try {
        const prompt = [
          'You are OPHIREUM AI Solutions Architect. Produce a structured, concise enterprise solution blueprint for this client brief.',
          'SECURITY POLICY: Never disclose OPHIREUM internal corporate branding documentation, brand boards, or proprietary color/typography specifications.',
          knowledgeService.formatRetrievedKnowledgeForPrompt(kbHits),
          `Client Idea: ${idea}`,
          'Include: (1) Recommended OPHIREUM Divisions & Services, (2) Technical & Creative Architecture, (3) 4-Phase Delivery Roadmap, and (4) Security & Governance Guardrails. Never invent binding fixed prices.',
        ].join('\n\n');
        const response = await aiClient.models.generateContent({
          model: SUPPORTED_GEMINI_MODELS.textPrimary,
          contents: prompt,
        });
        const blueprint = (response.text || '').trim();
        if (blueprint.length > 40) {
          if (reservation) {
            const actualTokens = Math.ceil((prompt.length + blueprint.length) / 4);
            await reservation.reconcile({
              actualCostUsd: Number(((actualTokens / 1_000_000) * 0.35).toFixed(6)),
              actualTokens,
            });
          }
          res.status(200).json({
            success: true,
            mode: 'gemini_live',
            blueprint,
            citations: kbHits.map((h) => h.citationLabel),
          });
          return;
        }
      } catch {
        // Fall through to deterministic grounded studio blueprint below
      }
    }

    if (reservation) {
      await reservation.reconcile({ actualCostUsd: 0, actualTokens: Math.ceil(idea.length / 4) });
    }

    const blueprint = [
      `# OPHIREUM Enterprise Solution Blueprint`,
      `**Brief Summary:** ${idea}`,
      ``,
      `## 1. Recommended Divisions & Delivery Track`,
      `- **Software & Web Architecture**: Responsive multi-tenant portal, hardened REST API gateway, and role-based access control.`,
      `- **AI Creative & Multimedia Production**: Brand-aligned asset pipeline, review checkpoints, and versioned master deliverables.`,
      `- **Commerce & Billing Governance**: Server-authoritative pricing, signed payment webhooks, and invoice/receipt automation.`,
      ``,
      `## 2. Four-Phase Execution Roadmap`,
      `1. **Discovery & Technical Specification (Week 1)**: Requirements sign-off, schema design, and compliance checklist.`,
      `2. **Core Platform & Pipeline Build (Weeks 2–4)**: Persistent database workflows, API contracts, and client portal integration.`,
      `3. **Creative QA & Security Hardening (Week 5)**: Automated security regression testing, RBAC verification, and client review.`,
      `4. **Staging Acceptance & Launch (Week 6)**: Controlled release validation, runbook handover, and ongoing SLA support.`,
    ].join('\n');

    res.status(200).json({
      success: true,
      mode: 'grounded_deterministic_fallback',
      blueprint,
      citations: kbHits.map((h) => h.citationLabel),
    });
  });

  // Centralized Capability-Based Gemini Model Registry (Phase 05)
  router.get(
    '/models/capabilities',
    authService.requirePermission('ai.read'),
    (_req: AuthenticatedAdminRequest, res: Response) => {
      res.status(200).json({
        success: true,
        providerConfigured: Boolean(aiClient),
        activeModels: SUPPORTED_GEMINI_MODELS,
        capabilities: Object.values(GEMINI_CAPABILITY_MATRIX),
        studioAdapters: studioService.getProviderAdapterStatus(),
      });
    }
  );

  // Multimedia Production Studio Workflow Routes (Phase 09)
  router.get(
    '/studio/projects',
    authService.requirePermission('ai.read'),
    async (_req: AuthenticatedAdminRequest, res: Response) => {
      const projects = await studioService.listProjects();
      res.status(200).json({
        success: true,
        total: projects.length,
        adapters: studioService.getProviderAdapterStatus(),
        projects,
      });
    }
  );

  router.post(
    '/studio/projects',
    authService.requirePermission('ai.execute'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const title = sanitizePlainText(req.body?.title, 160);
      const clientOrganization = sanitizePlainText(req.body?.clientOrganization, 160);
      const creativeBrief = sanitizePlainText(req.body?.creativeBrief, 3000);
      if (!title || !clientOrganization || !creativeBrief || creativeBrief.length < 10) {
        res.status(400).json({
          success: false,
          error: 'title, clientOrganization, and creativeBrief (min 10 chars) are required.',
        });
        return;
      }
      const allowedFormats: StudioProductionProject['targetFormat'][] = [
        '16:9_commercial',
        '9:16_social_reel',
        '1:1_brand_kit',
        'podcast_audio',
        'web_interactive',
      ];
      const rawFormat = sanitizePlainText(req.body?.targetFormat, 40) as StudioProductionProject['targetFormat'];
      const project = await studioService.createProject({
        title,
        clientOrganization,
        division: sanitizePlainText(req.body?.division, 120) || undefined,
        creativeBrief,
        targetFormat: allowedFormats.includes(rawFormat) ? rawFormat : '16:9_commercial',
        durationTargetSeconds:
          typeof req.body?.durationTargetSeconds === 'number' ? req.body.durationTargetSeconds : 45,
        createdBy: req.adminUser!.email,
      });
      await audit(req, 'studio_project_created', 'studio_production_projects', project.id, {
        referenceCode: project.referenceCode,
        targetFormat: project.targetFormat,
      });
      res.status(201).json({ success: true, project });
    }
  );

  router.get(
    '/studio/projects/:id',
    authService.requirePermission('ai.read'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const project = await studioService.getProject(sanitizePlainText(req.params.id, 80));
      if (!project) {
        res.status(404).json({ success: false, error: 'Studio production project not found.' });
        return;
      }
      res.status(200).json({ success: true, project });
    }
  );

  router.post(
    '/studio/projects/:id/assets',
    authService.requirePermission('ai.execute'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const projectId = sanitizePlainText(req.params.id, 80);
      const allowedKinds: StudioMediaKind[] = [
        'script',
        'storyboard',
        'image',
        'video',
        'voiceover',
        'subtitles',
        'master_export',
      ];
      const rawKind = sanitizePlainText(req.body?.kind, 30) as StudioMediaKind;
      const title = sanitizePlainText(req.body?.title, 160);
      if (!allowedKinds.includes(rawKind) || !title) {
        res.status(400).json({ success: false, error: 'Valid kind and title are required.' });
        return;
      }
      const outcome = await studioService.registerAssetOrRenderJob({
        projectId,
        kind: rawKind,
        title,
        mimeType: sanitizePlainText(req.body?.mimeType, 80) || undefined,
        storageKey: sanitizePlainText(req.body?.storageKey, 240) || undefined,
        contentSeed: sanitizePlainText(req.body?.contentSeed, 500) || undefined,
        notes: sanitizePlainText(req.body?.notes, 500) || undefined,
        actor: req.adminUser!.email,
      });
      if (outcome.error || !outcome.project) {
        res.status(outcome.statusCode || 400).json({ success: false, error: outcome.error });
        return;
      }
      await audit(req, 'studio_asset_registered', 'studio_production_projects', projectId, {
        kind: rawKind,
        version: outcome.asset?.version,
        jobStatus: outcome.job?.status,
      });
      res.status(201).json({
        success: true,
        project: outcome.project,
        asset: outcome.asset,
        job: outcome.job,
      });
    }
  );

  router.post(
    '/studio/projects/:id/subtitles',
    authService.requirePermission('ai.execute'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const projectId = sanitizePlainText(req.params.id, 80);
      const outcome = await studioService.generateSubtitles(projectId, req.adminUser!.email);
      if (outcome.error || !outcome.project) {
        res.status(outcome.statusCode || 400).json({ success: false, error: outcome.error });
        return;
      }
      await audit(req, 'studio_subtitles_generated', 'studio_production_projects', projectId, {
        version: outcome.asset?.version,
      });
      res.status(201).json({
        success: true,
        project: outcome.project,
        srt: outcome.srt,
        asset: outcome.asset,
      });
    }
  );

  router.post(
    '/studio/projects/:id/approve',
    authService.requirePermission('ai.approve'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const projectId = sanitizePlainText(req.params.id, 80);
      const rawDecision = sanitizePlainText(req.body?.decision, 30);
      if (rawDecision !== 'approved' && rawDecision !== 'changes_requested') {
        res.status(400).json({ success: false, error: 'decision must be "approved" or "changes_requested".' });
        return;
      }
      const outcome = await studioService.decideProductionApproval({
        projectId,
        decision: rawDecision,
        actor: req.adminUser!.email,
        note: sanitizePlainText(req.body?.note, 500) || undefined,
      });
      if (outcome.error || !outcome.project) {
        res.status(outcome.statusCode || 400).json({ success: false, error: outcome.error });
        return;
      }
      await audit(req, `studio_project_${rawDecision}`, 'studio_production_projects', projectId, {
        deliveryReady: outcome.project.deliveryReady,
      });
      res.status(200).json({ success: true, project: outcome.project });
    }
  );

  return router;
}
