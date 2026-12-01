import { asyncRoute } from '../asyncRoute';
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
import {
  MultimediaStudioService,
  StudioConcurrencyConflictError,
  StudioMediaKind,
  StudioProductionProject,
  StudioPersistenceUnavailableError,
} from '../ai/studioService';
import type {
  AiWorkforceCommandCenterService,
  WorkflowStepDefinition,
} from '../ai/commandCenterService';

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
  commandCenterService?: AiWorkforceCommandCenterService;
}): Router {
  const router = Router();
  const { authService, db, workforceService, knowledgeService, aiClient, aiGovernance, commandCenterService } = deps;
  const studioService = deps.studioService ?? new MultimediaStudioService(null, aiClient, aiGovernance ?? null);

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
  router.get('/knowledge/search/public', asyncRoute(async (req: Request, res: Response) => {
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
  }));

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

  router.post('/jobs', authService.requirePermission('ai.execute'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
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
  }));

  router.post('/jobs/claim', authService.requirePermission('ai.execute'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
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
  }));

  router.post('/jobs/:id/heartbeat', authService.requirePermission('ai.execute'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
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
  }));

  router.post('/jobs/:id/process', authService.requirePermission('ai.execute'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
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
  }));

  router.post('/jobs/:id/cancel', authService.requirePermission('ai.approve'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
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
  }));

  router.post('/jobs/dead-letters/:id/replay', authService.requirePermission('ai.approve'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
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
  }));

  router.post(
    '/agents/:code/execute',
    authService.requirePermission('ai.execute'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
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
    })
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
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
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
    })
  );

  router.post(
    '/approvals/:id/cancel',
    authService.requirePermission('ai.approve'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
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
    })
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
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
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
    })
  );

  router.post(
    '/knowledge/upload',
    express.json({ limit: '4mb' }),
    authService.requirePermission('ai.knowledge.write'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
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
    })
  );

  router.post(
    '/knowledge/documents/:id/approve',
    authService.requirePermission('ai.knowledge.write'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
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
    })
  );

  router.post(
    '/knowledge/documents/:id/reindex',
    authService.requirePermission('ai.knowledge.write'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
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
    })
  );

  router.post(
    '/knowledge/documents/:id/revoke',
    authService.requirePermission('ai.knowledge.write'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const doc = await knowledgeService.revokeDocumentAccess(sanitizePlainText(req.params.id, 80));
      if (!doc) {
        res.status(404).json({ success: false, error: 'Knowledge document not found.' });
        return;
      }
      await audit(req, 'kb_document_revoked', 'knowledge_document', doc.id);
      res.status(200).json({ success: true, document: doc });
    })
  );

  router.post(
    '/knowledge/documents/:id/quarantine',
    authService.requirePermission('ai.knowledge.write'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const admin = req.adminUser!;
      const reason = sanitizePlainText(req.body?.reason, 400) || 'Quarantined by administrator';
      const doc = await knowledgeService.quarantineDocument(sanitizePlainText(req.params.id, 80), reason, admin.email);
      if (!doc) {
        res.status(404).json({ success: false, error: 'Knowledge document not found.' });
        return;
      }
      await audit(req, 'kb_document_quarantined', 'knowledge_document', doc.id, { reason });
      res.status(200).json({ success: true, document: doc });
    })
  );

  router.delete(
    '/knowledge/documents/:id',
    authService.requirePermission('ai.knowledge.write'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const docId = sanitizePlainText(req.params.id, 80);
      const deleted = await knowledgeService.deleteDocument(docId);
      if (!deleted) {
        res.status(404).json({ success: false, error: 'Knowledge document not found.' });
        return;
      }
      await audit(req, 'kb_document_deleted', 'knowledge_document', docId);
      res.status(200).json({ success: true });
    })
  );

  router.get('/knowledge/search', authService.requirePermission('ai.read'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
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
  }));

  router.post('/studio/blueprint', asyncRoute(async (req: Request, res: Response) => {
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
  }));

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
    asyncRoute(async (_req: AuthenticatedAdminRequest, res: Response) => {
      const projects = await studioService.listProjects();
      res.status(200).json({
        success: true,
        total: projects.length,
        adapters: studioService.getProviderAdapterStatus(),
        projects,
      });
    })
  );

  router.post(
    '/studio/projects',
    authService.requirePermission('ai.execute'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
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
    })
  );

  router.get(
    '/studio/projects/:id',
    authService.requirePermission('ai.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const project = await studioService.getProject(sanitizePlainText(req.params.id, 80));
      if (!project) {
        res.status(404).json({ success: false, error: 'Studio production project not found.' });
        return;
      }
      res.status(200).json({ success: true, project });
    })
  );

  router.post(
    '/studio/projects/:id/assets',
    authService.requirePermission('ai.execute'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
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
        verifiedChecksumSha256: sanitizePlainText(req.body?.verifiedChecksumSha256, 80) || undefined,
        byteLength: typeof req.body?.byteLength === 'number' ? req.body.byteLength : undefined,
        expectedVersion: typeof req.body?.expectedVersion === 'number' ? req.body.expectedVersion : undefined,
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
        providerStatus: outcome.asset?.providerStatus,
      });
      res.status(201).json({
        success: true,
        project: outcome.project,
        asset: outcome.asset,
        job: outcome.job,
      });
    })
  );

  router.post(
    '/studio/projects/:id/subtitles',
    authService.requirePermission('ai.execute'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const projectId = sanitizePlainText(req.params.id, 80);
      const expectedVersion =
        typeof req.body?.expectedVersion === 'number' ? req.body.expectedVersion : undefined;
      const outcome = await studioService.generateSubtitles(projectId, req.adminUser!.email, expectedVersion);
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
    })
  );

  router.post(
    '/studio/projects/:id/approve',
    authService.requirePermission('ai.approve'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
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
        expectedVersion: typeof req.body?.expectedVersion === 'number' ? req.body.expectedVersion : undefined,
      });
      if (outcome.error || !outcome.project) {
        res.status(outcome.statusCode || 400).json({ success: false, error: outcome.error });
        return;
      }
      await audit(req, `studio_project_${rawDecision}`, 'studio_production_projects', projectId, {
        deliveryReady: outcome.project.deliveryReady,
      });
      res.status(200).json({ success: true, project: outcome.project });
    })
  );

  // =========================================================================
  // AUTONOMOUS AI WORKFORCE COMMAND CENTER 22.0 ROUTES (Phase 22)
  // =========================================================================
  const requireCommandCenter = (res: Response): AiWorkforceCommandCenterService | null => {
    if (!commandCenterService) {
      res.status(503).json({
        success: false,
        error: 'Autonomous AI Workforce Command Center service is not initialized.',
      });
      return null;
    }
    return commandCenterService;
  };

  router.get(
    '/command-center/overview',
    authService.requirePermission('ai.read'),
    asyncRoute(async (_req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const overview = await cc.getExecutiveOverview();
      res.status(200).json({ success: true, overview });
    })
  );

  router.get(
    '/command-center/agents',
    authService.requirePermission('ai.read'),
    asyncRoute(async (_req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const directory = await cc.listAgentDirectory();
      res.status(200).json({ success: true, ...directory });
    })
  );

  router.patch(
    '/command-center/agents/:code/config',
    authService.requirePermission('ai.approve'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const role = req.adminUser?.role;
      if (!role || !['super_admin', 'admin', 'operations_manager'].includes(role)) {
        res.status(403).json({
          success: false,
          error: 'Updating versioned AI agent configurations requires super_admin, admin, or operations_manager role.',
        });
        return;
      }
      const agentCode = sanitizePlainText(req.params.code, 16);
      const outcome = await cc.updateAgentConfig({
        agentCode,
        enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
        modelId: typeof req.body?.modelId === 'string' ? sanitizePlainText(req.body.modelId, 80) : undefined,
        promptVersion: typeof req.body?.promptVersion === 'string' ? sanitizePlainText(req.body.promptVersion, 32) : undefined,
        maxTokens: typeof req.body?.maxTokens === 'number' ? req.body.maxTokens : undefined,
        dailySpendCapUsd: typeof req.body?.dailySpendCapUsd === 'number' ? req.body.dailySpendCapUsd : undefined,
        requiresHumanApproval:
          typeof req.body?.requiresHumanApproval === 'boolean' ? req.body.requiresHumanApproval : undefined,
        allowedTools: Array.isArray(req.body?.allowedTools) ? req.body.allowedTools : undefined,
        notes: typeof req.body?.notes === 'string' ? sanitizePlainText(req.body.notes, 400) : undefined,
        updatedBy: req.adminUser!.email,
      });
      if (outcome.error || !outcome.config) {
        res.status(outcome.statusCode || 400).json({ success: false, error: outcome.error });
        return;
      }
      await audit(req, 'ai_agent_config_updated', 'ai_agent_config_versions', outcome.config.id, {
        agentCode: outcome.config.agentCode,
        version: outcome.config.version,
        enabled: outcome.config.enabled,
        modelId: outcome.config.modelId,
      });
      res.status(200).json({ success: true, config: outcome.config });
    })
  );

  router.get(
    '/command-center/workflows',
    authService.requirePermission('ai.read'),
    asyncRoute(async (_req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const workflows = await cc.listWorkflowDefinitions();
      res.status(200).json({ success: true, total: workflows.length, workflows });
    })
  );

  router.post(
    '/command-center/workflows',
    authService.requirePermission('ai.execute'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const workflowCode = sanitizePlainText(req.body?.workflowCode, 40);
      const name = sanitizePlainText(req.body?.name, 140);
      const steps = Array.isArray(req.body?.steps) ? (req.body.steps as WorkflowStepDefinition[]) : [];
      if (!workflowCode || !name || steps.length === 0) {
        res.status(400).json({
          success: false,
          error: 'workflowCode, name, and at least one DAG step are required.',
        });
        return;
      }
      const outcome = await cc.createWorkflowDefinition({
        workflowCode,
        name,
        description: sanitizePlainText(req.body?.description, 600),
        category: sanitizePlainText(req.body?.category, 60) || 'custom',
        triggerType: ['manual', 'schedule', 'event', 'api'].includes(req.body?.triggerType)
          ? req.body.triggerType
          : 'manual',
        steps,
        defaultBudgetUsd:
          typeof req.body?.defaultBudgetUsd === 'number' ? req.body.defaultBudgetUsd : 0.25,
        createdBy: req.adminUser!.email,
        publishImmediately: Boolean(req.body?.publishImmediately),
      });
      if (outcome.error || !outcome.workflow) {
        res.status(outcome.statusCode || 400).json({ success: false, error: outcome.error });
        return;
      }
      await audit(req, 'ai_workflow_created', 'ai_workflow_definitions', outcome.workflow.id, {
        workflowCode: outcome.workflow.workflowCode,
        stepCount: outcome.workflow.steps.length,
        status: outcome.workflow.status,
      });
      res.status(201).json({ success: true, workflow: outcome.workflow });
    })
  );

  router.patch(
    '/command-center/workflows/:code',
    authService.requirePermission('ai.approve'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const steps = Array.isArray(req.body?.steps) ? (req.body.steps as WorkflowStepDefinition[]) : [];
      if (steps.length === 0) {
        res.status(400).json({ success: false, error: 'At least one DAG step is required to publish a new workflow version.' });
        return;
      }
      const outcome = await cc.updateWorkflowDefinition({
        workflowCode: sanitizePlainText(req.params.code, 40),
        name: sanitizePlainText(req.body?.name, 140) || undefined,
        description:
          typeof req.body?.description === 'string' ? sanitizePlainText(req.body.description, 600) : undefined,
        category: sanitizePlainText(req.body?.category, 60) || undefined,
        triggerType: ['manual', 'schedule', 'event', 'api'].includes(req.body?.triggerType)
          ? req.body.triggerType
          : undefined,
        steps,
        defaultBudgetUsd:
          typeof req.body?.defaultBudgetUsd === 'number' ? req.body.defaultBudgetUsd : undefined,
        updatedBy: req.adminUser!.email,
        publishImmediately:
          typeof req.body?.publishImmediately === 'boolean' ? req.body.publishImmediately : true,
      });
      if (outcome.error || !outcome.workflow) {
        res.status(outcome.statusCode || 400).json({ success: false, error: outcome.error });
        return;
      }
      await audit(req, 'ai_workflow_version_updated', 'ai_workflow_definitions', outcome.workflow.id, {
        workflowCode: outcome.workflow.workflowCode,
        version: outcome.workflow.version,
        stepCount: outcome.workflow.steps.length,
      });
      res.status(200).json({ success: true, workflow: outcome.workflow });
    })
  );

  router.post(
    '/command-center/workflows/:code/publish',
    authService.requirePermission('ai.approve'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const outcome = await cc.publishWorkflowDefinition(
        sanitizePlainText(req.params.code, 40),
        req.adminUser!.email
      );
      if (outcome.error || !outcome.workflow) {
        res.status(outcome.statusCode || 400).json({ success: false, error: outcome.error });
        return;
      }
      await audit(req, 'ai_workflow_published', 'ai_workflow_definitions', outcome.workflow.id, {
        workflowCode: outcome.workflow.workflowCode,
        version: outcome.workflow.version,
      });
      res.status(200).json({ success: true, workflow: outcome.workflow });
    })
  );

  router.post(
    '/command-center/workflows/:code/execute',
    authService.requirePermission('ai.execute'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const workflowCode = sanitizePlainText(req.params.code, 40);
      const outcome = await cc.executeWorkflow({
        workflowCode,
        tenantScope: sanitizePlainText(req.body?.tenantScope, 64) || 'ophireum_internal',
        requestedBy: req.adminUser!.email,
        requestedByRole: req.adminUser!.role,
        inputJson:
          req.body?.input && typeof req.body.input === 'object'
            ? (req.body.input as Record<string, unknown>)
            : { brief: sanitizePlainText(req.body?.brief, 2000) || workflowCode },
      });
      if (outcome.error || !outcome.run) {
        res.status(outcome.statusCode || 400).json({ success: false, error: outcome.error });
        return;
      }
      await audit(req, 'ai_workflow_executed', 'ai_workflow_runs', outcome.run.id, {
        workflowCode: outcome.run.workflowCode,
        status: outcome.run.status,
        pendingApprovalStepId: outcome.run.pendingApprovalStepId,
      });
      res.status(201).json({ success: true, run: outcome.run });
    })
  );

  router.get(
    '/command-center/runs',
    authService.requirePermission('ai.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const limit = Number(req.query.limit || 50);
      const runs = await cc.listWorkflowRuns(Number.isFinite(limit) ? limit : 50);
      res.status(200).json({ success: true, total: runs.length, runs });
    })
  );

  router.get(
    '/command-center/runs/:runId',
    authService.requirePermission('ai.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const run = await cc.getWorkflowRun(sanitizePlainText(req.params.runId, 80));
      if (!run) {
        res.status(404).json({ success: false, error: 'Workflow run not found.' });
        return;
      }
      res.status(200).json({ success: true, run });
    })
  );

  router.post(
    '/command-center/runs/:runId/approve',
    authService.requirePermission('ai.approve'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const decision = sanitizePlainText(req.body?.decision, 20);
      if (decision !== 'approved' && decision !== 'rejected') {
        res.status(400).json({ success: false, error: 'decision must be "approved" or "rejected".' });
        return;
      }
      const outcome = await cc.decideWorkflowApproval({
        runId: sanitizePlainText(req.params.runId, 80),
        decision,
        approverEmail: req.adminUser!.email,
        approverRole: req.adminUser!.role,
        actionHash: sanitizePlainText(req.body?.actionHash, 128) || undefined,
        note: sanitizePlainText(req.body?.note, 500) || undefined,
      });
      if (outcome.error || !outcome.run) {
        res.status(outcome.statusCode || 400).json({ success: false, error: outcome.error });
        return;
      }
      await audit(req, `ai_workflow_run_${decision}`, 'ai_workflow_runs', outcome.run.id, {
        workflowCode: outcome.run.workflowCode,
        status: outcome.run.status,
      });
      res.status(200).json({ success: true, run: outcome.run });
    })
  );

  router.post(
    '/command-center/runs/:runId/cancel',
    authService.requirePermission('ai.execute'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const outcome = await cc.cancelWorkflowRun({
        runId: sanitizePlainText(req.params.runId, 80),
        actor: req.adminUser!.email,
        reason: sanitizePlainText(req.body?.reason, 300) || undefined,
      });
      if (outcome.error || !outcome.run) {
        res.status(outcome.statusCode || 400).json({ success: false, error: outcome.error });
        return;
      }
      await audit(req, 'ai_workflow_run_cancelled', 'ai_workflow_runs', outcome.run.id, {
        reason: outcome.run.cancelReason,
      });
      res.status(200).json({ success: true, run: outcome.run });
    })
  );

  router.get(
    '/command-center/schedules',
    authService.requirePermission('ai.read'),
    asyncRoute(async (_req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const schedules = await cc.listSchedules();
      res.status(200).json({ success: true, total: schedules.length, schedules });
    })
  );

  router.post(
    '/command-center/schedules',
    authService.requirePermission('ai.execute'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const name = sanitizePlainText(req.body?.name, 140);
      const workflowCode = sanitizePlainText(req.body?.workflowCode, 40);
      const cronExpression = sanitizePlainText(req.body?.cronExpression, 60);
      if (!name || !workflowCode || !cronExpression) {
        res.status(400).json({
          success: false,
          error: 'name, workflowCode, and 5-field cronExpression are required.',
        });
        return;
      }
      const outcome = await cc.createSchedule({
        name,
        workflowCode,
        tenantScope: sanitizePlainText(req.body?.tenantScope, 64) || 'ophireum_internal',
        cronExpression,
        timezone: sanitizePlainText(req.body?.timezone, 64) || 'Asia/Manila',
        maxOverlapping: typeof req.body?.maxOverlapping === 'number' ? req.body.maxOverlapping : 1,
        inputJson: req.body?.input && typeof req.body.input === 'object' ? req.body.input : {},
        nextRunAt: typeof req.body?.nextRunAt === 'string' ? sanitizePlainText(req.body.nextRunAt, 40) : undefined,
        createdBy: req.adminUser!.email,
      });
      if (outcome.error || !outcome.schedule) {
        res.status(outcome.statusCode || 400).json({ success: false, error: outcome.error });
        return;
      }
      await audit(req, 'ai_schedule_created', 'ai_scheduled_operations', outcome.schedule.id, {
        workflowCode: outcome.schedule.workflowCode,
        cronExpression: outcome.schedule.cronExpression,
      });
      res.status(201).json({ success: true, schedule: outcome.schedule });
    })
  );

  router.patch(
    '/command-center/schedules/:id/status',
    authService.requirePermission('ai.execute'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const status = sanitizePlainText(req.body?.status, 20);
      if (status !== 'active' && status !== 'paused' && status !== 'cancelled') {
        res.status(400).json({ success: false, error: 'status must be active, paused, or cancelled.' });
        return;
      }
      const outcome = await cc.updateScheduleStatus(sanitizePlainText(req.params.id, 80), status);
      if (outcome.error || !outcome.schedule) {
        res.status(outcome.statusCode || 400).json({ success: false, error: outcome.error });
        return;
      }
      await audit(req, 'ai_schedule_status_updated', 'ai_scheduled_operations', outcome.schedule.id, { status });
      res.status(200).json({ success: true, schedule: outcome.schedule });
    })
  );

  router.post(
    '/command-center/schedules/trigger-due',
    authService.requirePermission('ai.approve'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const outcome = await cc.triggerDueSchedules({
        actor: req.adminUser!.email,
        actorRole: req.adminUser!.role,
        nowIso: typeof req.body?.nowIso === 'string' ? sanitizePlainText(req.body.nowIso, 40) : undefined,
      });
      await audit(req, 'ai_schedules_triggered_due', 'ai_scheduled_operations', undefined, {
        triggeredCount: outcome.triggeredCount,
        skippedCount: outcome.skippedCount,
      });
      res.status(200).json({ success: true, ...outcome });
    })
  );

  router.get(
    '/command-center/scheduler/status',
    authService.requirePermission('ai.read'),
    asyncRoute(async (_req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      res.status(200).json({ success: true, scheduler: cc.getSchedulerStatus() });
    })
  );

  router.post(
    '/command-center/scheduler/recover',
    authService.requirePermission('ai.approve'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const staleAfterMs =
        typeof req.body?.staleAfterMs === 'number' && Number.isFinite(req.body.staleAfterMs)
          ? Math.max(0, Math.floor(req.body.staleAfterMs))
          : 60_000;
      const recovery = await cc.recoverInterruptedRunsOnStartup({ staleAfterMs });
      await audit(req, 'ai_scheduler_interrupted_runs_recovered', 'ai_workflow_runs', undefined, {
        scannedCount: recovery.scannedCount,
        recoveredCount: recovery.recoveredCount,
      });
      res.status(200).json({ success: true, ...recovery });
    })
  );

  router.get(
    '/command-center/evaluations',
    authService.requirePermission('ai.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const agentCode = sanitizePlainText(req.query.agentCode, 16) || undefined;
      const evaluations = await cc.listEvaluations(agentCode);
      res.status(200).json({ success: true, total: evaluations.length, evaluations });
    })
  );

  router.post(
    '/command-center/evaluations/run',
    authService.requirePermission('ai.execute'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const agentCode = sanitizePlainText(req.body?.agentCode, 16);
      if (!agentCode) {
        res.status(400).json({ success: false, error: 'agentCode is required.' });
        return;
      }
      const outcome = await cc.runAgentEvaluation({
        agentCode,
        datasetName: sanitizePlainText(req.body?.datasetName, 80) || undefined,
        executedBy: req.adminUser!.email,
        actorRole: req.adminUser!.role,
      });
      if (outcome.error || !outcome.evaluation) {
        res.status(outcome.statusCode || 400).json({ success: false, error: outcome.error });
        return;
      }
      await audit(req, 'ai_agent_evaluation_executed', 'ai_agent_evaluations', outcome.evaluation.id, {
        agentCode: outcome.evaluation.agentCode,
        overallStatus: outcome.evaluation.overallStatus,
      });
      res.status(201).json({ success: true, evaluation: outcome.evaluation });
    })
  );

  router.get(
    '/command-center/workspaces',
    authService.requirePermission('ai.read'),
    asyncRoute(async (_req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const workspaces = await cc.listClientWorkspaces();
      res.status(200).json({
        success: true,
        featureFlagEnabled: cc.isClientAiWorkspacesEnabled(),
        total: workspaces.length,
        workspaces,
      });
    })
  );

  router.post(
    '/command-center/workspaces',
    authService.requirePermission('ai.approve'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const tenantScope = sanitizePlainText(req.body?.tenantScope, 64);
      const organizationName = sanitizePlainText(req.body?.organizationName, 140);
      if (!tenantScope || !organizationName) {
        res.status(400).json({ success: false, error: 'tenantScope and organizationName are required.' });
        return;
      }
      const outcome = await cc.createClientWorkspace({
        tenantScope,
        organizationName,
        allowedAgentCodes: Array.isArray(req.body?.allowedAgentCodes) ? req.body.allowedAgentCodes : undefined,
        monthlyBudgetUsd: typeof req.body?.monthlyBudgetUsd === 'number' ? req.body.monthlyBudgetUsd : undefined,
        maxRequestsPerDay: typeof req.body?.maxRequestsPerDay === 'number' ? req.body.maxRequestsPerDay : undefined,
        assignedOwner: sanitizePlainText(req.body?.assignedOwner, 120),
        createdBy: req.adminUser!.email,
      });
      if (outcome.error || !outcome.workspace) {
        res.status(outcome.statusCode || 400).json({ success: false, error: outcome.error });
        return;
      }
      await audit(req, 'ai_client_workspace_created', 'ai_client_workspaces', outcome.workspace.id, {
        tenantScope: outcome.workspace.tenantScope,
      });
      res.status(201).json({ success: true, workspace: outcome.workspace });
    })
  );

  router.get(
    '/command-center/integrations',
    authService.requirePermission('ai.read'),
    asyncRoute(async (_req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const matrix = await cc.getIntegrationHealthMatrix();
      res.status(200).json({ success: true, ...matrix });
    })
  );

  router.get(
    '/command-center/incidents',
    authService.requirePermission('ai.read'),
    asyncRoute(async (_req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const incidents = await cc.listIncidents();
      res.status(200).json({ success: true, total: incidents.length, incidents });
    })
  );

  router.post(
    '/command-center/incidents',
    authService.requirePermission('ai.execute'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const severity = sanitizePlainText(req.body?.severity, 4);
      const title = sanitizePlainText(req.body?.title, 160);
      const description = sanitizePlainText(req.body?.description, 1500);
      if (!['P0', 'P1', 'P2', 'P3'].includes(severity) || !title || !description) {
        res.status(400).json({
          success: false,
          error: 'severity (P0-P3), title, and description are required.',
        });
        return;
      }
      const incident = await cc.createIncident({
        severity: severity as 'P0' | 'P1' | 'P2' | 'P3',
        category: sanitizePlainText(req.body?.category, 60) || 'ai_governance',
        title,
        description,
        affectedAgentCode: sanitizePlainText(req.body?.affectedAgentCode, 16) || undefined,
        activateKillSwitch: Boolean(req.body?.activateKillSwitch),
        createdBy: req.adminUser!.email,
      });
      await audit(req, 'ai_command_incident_created', 'ai_command_incidents', incident.id, {
        incidentCode: incident.incidentCode,
        severity: incident.severity,
        killSwitchActivated: incident.killSwitchActivated,
      });
      res.status(201).json({ success: true, incident });
    })
  );

  router.patch(
    '/command-center/incidents/:id',
    authService.requirePermission('ai.approve'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      const cc = requireCommandCenter(res);
      if (!cc) return;
      const status = sanitizePlainText(req.body?.status, 24);
      if (!['open', 'investigating', 'mitigated', 'resolved'].includes(status)) {
        res.status(400).json({ success: false, error: 'Invalid incident status.' });
        return;
      }
      const outcome = await cc.updateIncident({
        incidentId: sanitizePlainText(req.params.id, 80),
        status: status as 'open' | 'investigating' | 'mitigated' | 'resolved',
        resolutionNote: sanitizePlainText(req.body?.resolutionNote, 800) || undefined,
        actor: req.adminUser!.email,
      });
      if (outcome.error || !outcome.incident) {
        res.status(outcome.statusCode || 400).json({ success: false, error: outcome.error });
        return;
      }
      await audit(req, 'ai_command_incident_updated', 'ai_command_incidents', outcome.incident.id, { status });
      res.status(200).json({ success: true, incident: outcome.incident });
    })
  );

  // Express error guard for StudioPersistenceUnavailableError & StudioConcurrencyConflictError
  router.use((err: unknown, _req: Request, res: Response, next: express.NextFunction) => {
    if (err instanceof StudioPersistenceUnavailableError || err instanceof StudioConcurrencyConflictError) {
      res.status(err.statusCode).json({ success: false, code: err.code, error: err.message });
      return;
    }
    next(err);
  });

  return router;
}
