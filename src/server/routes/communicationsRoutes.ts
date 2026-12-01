import { asyncRoute } from '../asyncRoute';
/**
 * OPHIREUM NETWORK — Unified Corporate Communications Center REST API (Master Development 24.0)
 *
 * Mounted at `/api/admin/communications` with strict AdminAuthService authentication,
 * granular RBAC permissions, and per-mailbox role isolation.
 */

import { Router, Response } from 'express';
import { AdminAuthService, AuthenticatedAdminRequest } from '../auth';
import {
  ActorContext,
  AiEmailActionType,
  CommunicationsError,
  EmailWorkflowState,
  UnifiedCommunicationsService,
} from '../services/unifiedCommunicationsService';
import { logStructured } from '../logger';

function getActor(req: AuthenticatedAdminRequest): ActorContext {
  return {
    email: req.adminUser?.email || 'unknown',
    role: req.adminUser?.role || 'auditor',
    fullName: req.adminUser?.fullName || req.adminUser?.email || 'Administrator',
    ipAddress: req.ip || '',
  };
}

function handleCommsError(res: Response, err: unknown, fallbackMessage: string): void {
  if (err instanceof CommunicationsError) {
    res.status(err.statusCode).json({
      success: false,
      code: err.code,
      error: err.message,
    });
    return;
  }
  const message = err instanceof Error ? err.message : fallbackMessage;
  logStructured('error', 'communications_route_error', { error: message });
  res.status(500).json({
    success: false,
    code: 'COMMUNICATIONS_INTERNAL_ERROR',
    error: fallbackMessage,
  });
}

const VALID_WORKFLOW_STATES = new Set<EmailWorkflowState>([
  'RECEIVED',
  'CLASSIFIED',
  'ASSIGNED',
  'UNDER_REVIEW',
  'DRAFT_PREPARED',
  'APPROVAL_REQUIRED',
  'APPROVED',
  'QUEUED',
  'PROVIDER_ACCEPTED',
  'DELIVERED',
  'FAILED',
  'RESOLVED',
  'ARCHIVED',
]);

const VALID_AI_ACTIONS = new Set<AiEmailActionType>([
  'summarize',
  'draft_reply',
  'classify',
  'improve_grammar',
  'make_formal',
  'make_concise',
  'translate',
  'extract_actions',
  'identify_deadlines',
  'suggest_service',
  'prepare_quote_draft',
  'detect_risk',
]);

export function createCommunicationsRouter(deps: {
  adminAuth: AdminAuthService;
  service: UnifiedCommunicationsService;
}): Router {
  const router = Router();
  const { adminAuth, service } = deps;

  // All Communications Center API routes require verified admin session
  router.use(adminAuth.requireAdmin);

  // ---------------------------------------------------------------------------
  // 1. Authorized Mailboxes
  // ---------------------------------------------------------------------------
  router.get(
    '/mailboxes',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const mailboxes = await service.listMailboxesForRole(req.adminUser!.role);
        res.json({ success: true, mailboxes });
      } catch (err) {
        handleCommsError(res, err, 'Failed to load authorized mailboxes.');
      }
    })
  );

  // ---------------------------------------------------------------------------
  // 2. Messages & Conversation Threads
  // ---------------------------------------------------------------------------
  router.get(
    '/messages',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const result = await service.listThreads(getActor(req), {
          mailbox: typeof req.query.mailbox === 'string' ? req.query.mailbox : 'all',
          folder: typeof req.query.folder === 'string' ? req.query.folder : 'inbox',
          search: typeof req.query.search === 'string' ? req.query.search : '',
          workflowState: typeof req.query.workflowState === 'string' ? req.query.workflowState : 'all',
          assignedTo: typeof req.query.assignedTo === 'string' ? req.query.assignedTo : 'all',
          priority: typeof req.query.priority === 'string' ? req.query.priority : 'all',
          sortBy: (typeof req.query.sortBy === 'string' ? req.query.sortBy : 'newest') as any,
          limit: req.query.limit ? Number(req.query.limit) : 50,
          offset: req.query.offset ? Number(req.query.offset) : 0,
        });
        res.json({ success: true, ...result });
      } catch (err) {
        handleCommsError(res, err, 'Failed to list communications threads.');
      }
    })
  );

  router.get(
    '/messages/:id',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const data = await service.getMessageById(getActor(req), String(req.params.id));
        res.json({ success: true, ...data });
      } catch (err) {
        handleCommsError(res, err, 'Failed to fetch email message.');
      }
    })
  );

  router.get(
    '/threads/:id',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const data = await service.getThreadDetail(getActor(req), String(req.params.id));
        res.json({ success: true, ...data });
      } catch (err) {
        handleCommsError(res, err, 'Failed to fetch conversation thread.');
      }
    })
  );

  // ---------------------------------------------------------------------------
  // 3. Outbound Dispatch (Send / Reply / Reply All / Forward)
  // ---------------------------------------------------------------------------
  router.post(
    '/send',
    adminAuth.requirePermission('communications.send'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const b = req.body || {};
        const result = await service.sendCorporateEmail(getActor(req), {
          mailbox: String(b.mailbox || b.from || ''),
          to: b.to,
          cc: b.cc,
          bcc: b.bcc,
          subject: String(b.subject || ''),
          heading: typeof b.heading === 'string' ? b.heading : undefined,
          bodyHtml: String(b.bodyHtml || b.html || ''),
          bodyText: typeof b.bodyText === 'string' ? b.bodyText : typeof b.text === 'string' ? b.text : undefined,
          cta: b.cta || null,
          threadId: b.threadId || null,
          replyMode: 'compose',
          attachmentIds: Array.isArray(b.attachmentIds) ? b.attachmentIds : [],
          scheduledFor: b.scheduledFor || null,
          draftId: b.draftId || null,
          confirmBulkSend: Boolean(b.confirmBulkSend),
          confirmSensitiveSend: Boolean(b.confirmSensitiveSend),
          priority: b.priority,
        });
        res.status(201).json({ success: true, ...result });
      } catch (err) {
        handleCommsError(res, err, 'Failed to send corporate email.');
      }
    })
  );

  router.post(
    '/reply',
    adminAuth.requirePermission('communications.send'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const b = req.body || {};
        if (!b.threadId) {
          res.status(400).json({ success: false, code: 'THREAD_ID_REQUIRED', error: 'threadId is required to reply.' });
          return;
        }
        const detail = await service.getThreadDetail(getActor(req), String(b.threadId));
        const replyAll = Boolean(b.replyAll);
        const lastInbound = [...detail.messages].reverse().find((m) => m.direction === 'inbound') || detail.messages[detail.messages.length - 1];
        const defaultTo = b.to || (lastInbound?.replyTo || lastInbound?.fromEmail || detail.thread.primaryParticipantEmail);
        const defaultCc = b.cc !== undefined ? b.cc : replyAll ? lastInbound?.ccRecipients || [] : [];
        const replySubject =
          String(b.subject || '').trim() ||
          (detail.thread.subject.toLowerCase().startsWith('re:') ? detail.thread.subject : `Re: ${detail.thread.subject}`);

        const result = await service.sendCorporateEmail(getActor(req), {
          mailbox: String(b.mailbox || detail.thread.mailboxId),
          to: defaultTo,
          cc: defaultCc,
          bcc: b.bcc,
          subject: replySubject,
          bodyHtml: String(b.bodyHtml || b.html || ''),
          bodyText: typeof b.bodyText === 'string' ? b.bodyText : undefined,
          threadId: detail.thread.id,
          replyMode: replyAll ? 'reply_all' : 'reply',
          attachmentIds: Array.isArray(b.attachmentIds) ? b.attachmentIds : [],
          draftId: b.draftId || null,
          confirmBulkSend: Boolean(b.confirmBulkSend),
        });
        res.status(201).json({ success: true, ...result });
      } catch (err) {
        handleCommsError(res, err, 'Failed to send reply.');
      }
    })
  );

  router.post(
    '/forward',
    adminAuth.requirePermission('communications.send'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const b = req.body || {};
        if (!b.threadId) {
          res.status(400).json({ success: false, code: 'THREAD_ID_REQUIRED', error: 'threadId is required to forward.' });
          return;
        }
        const detail = await service.getThreadDetail(getActor(req), String(b.threadId));
        const latest = detail.messages[detail.messages.length - 1];
        const forwardSubject =
          String(b.subject || '').trim() ||
          (detail.thread.subject.toLowerCase().startsWith('fwd:') ? detail.thread.subject : `Fwd: ${detail.thread.subject}`);
        const quotedHtml = latest
          ? `${String(b.bodyHtml || '')}<hr /><p><strong>Forwarded message</strong><br />From: ${latest.fromEmail}<br />Subject: ${latest.subject}</p><blockquote>${latest.sanitizedHtml || latest.textBody}</blockquote>`
          : String(b.bodyHtml || '');

        const result = await service.sendCorporateEmail(getActor(req), {
          mailbox: String(b.mailbox || detail.thread.mailboxId),
          to: b.to,
          cc: b.cc,
          bcc: b.bcc,
          subject: forwardSubject,
          bodyHtml: quotedHtml,
          threadId: null, // Forwarded correspondence creates its own thread with the new recipient
          replyMode: 'forward',
          attachmentIds: Array.isArray(b.attachmentIds) ? b.attachmentIds : [],
          confirmBulkSend: Boolean(b.confirmBulkSend),
        });
        res.status(201).json({ success: true, ...result });
      } catch (err) {
        handleCommsError(res, err, 'Failed to forward email.');
      }
    })
  );

  // ---------------------------------------------------------------------------
  // 4. Drafts (Auto-Save Persistence)
  // ---------------------------------------------------------------------------
  router.get(
    '/drafts',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const drafts = await service.listDrafts(
          getActor(req),
          typeof req.query.mailbox === 'string' ? req.query.mailbox : 'all'
        );
        res.json({ success: true, drafts });
      } catch (err) {
        handleCommsError(res, err, 'Failed to load drafts.');
      }
    })
  );

  router.post(
    '/drafts',
    adminAuth.requirePermission('communications.draft'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const b = req.body || {};
        const draft = await service.saveDraft(getActor(req), {
          id: typeof b.id === 'string' ? b.id : undefined,
          mailbox: String(b.mailbox || 'client-services'),
          threadId: b.threadId || null,
          replyMode: b.replyMode || 'compose',
          to: b.to,
          cc: b.cc,
          bcc: b.bcc,
          subject: b.subject,
          bodyHtml: b.bodyHtml,
          bodyText: b.bodyText,
          templateKey: b.templateKey,
          attachmentIds: b.attachmentIds,
          scheduledFor: b.scheduledFor,
          aiAssisted: b.aiAssisted,
          aiAgentCode: b.aiAgentCode,
        });
        res.status(201).json({ success: true, draft });
      } catch (err) {
        handleCommsError(res, err, 'Failed to save draft.');
      }
    })
  );

  router.patch(
    '/drafts/:id',
    adminAuth.requirePermission('communications.draft'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const b = req.body || {};
        const draft = await service.saveDraft(getActor(req), {
          id: String(req.params.id),
          mailbox: String(b.mailbox || 'client-services'),
          threadId: b.threadId || null,
          replyMode: b.replyMode || 'compose',
          to: b.to,
          cc: b.cc,
          bcc: b.bcc,
          subject: b.subject,
          bodyHtml: b.bodyHtml,
          bodyText: b.bodyText,
          templateKey: b.templateKey,
          attachmentIds: b.attachmentIds,
          scheduledFor: b.scheduledFor,
          aiAssisted: b.aiAssisted,
          aiAgentCode: b.aiAgentCode,
        });
        res.json({ success: true, draft });
      } catch (err) {
        handleCommsError(res, err, 'Failed to update draft.');
      }
    })
  );

  router.delete(
    '/drafts/:id',
    adminAuth.requirePermission('communications.draft'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        await service.deleteDraft(getActor(req), String(req.params.id));
        res.json({ success: true });
      } catch (err) {
        handleCommsError(res, err, 'Failed to delete draft.');
      }
    })
  );

  // ---------------------------------------------------------------------------
  // 5. Message & Thread State Actions
  // ---------------------------------------------------------------------------
  router.post(
    '/messages/:id/read',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const unread = req.body?.unread === true;
        const thread = await service.updateMessageOrThreadFlag(getActor(req), String(req.params.id), unread ? 'unread' : 'read');
        res.json({ success: true, thread });
      } catch (err) {
        handleCommsError(res, err, 'Failed to update read status.');
      }
    })
  );

  router.post(
    '/messages/:id/star',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const starred = req.body?.starred !== false;
        const thread = await service.updateMessageOrThreadFlag(getActor(req), String(req.params.id), starred ? 'star' : 'unstar');
        res.json({ success: true, thread });
      } catch (err) {
        handleCommsError(res, err, 'Failed to update star status.');
      }
    })
  );

  router.post(
    '/messages/:id/archive',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const restore = req.body?.restore === true;
        const thread = await service.updateMessageOrThreadFlag(getActor(req), String(req.params.id), restore ? 'restore_inbox' : 'archive');
        res.json({ success: true, thread });
      } catch (err) {
        handleCommsError(res, err, 'Failed to archive thread.');
      }
    })
  );

  router.post(
    '/messages/:id/trash',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const restore = req.body?.restore === true;
        const thread = await service.updateMessageOrThreadFlag(getActor(req), String(req.params.id), restore ? 'restore_inbox' : 'trash');
        res.json({ success: true, thread });
      } catch (err) {
        handleCommsError(res, err, 'Failed to move thread to trash.');
      }
    })
  );

  router.post(
    '/messages/:id/assign',
    adminAuth.requirePermission('communications.assign'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const b = req.body || {};
        const thread = await service.assignThread(getActor(req), String(req.params.id), {
          assignedTo: String(b.assignedTo || ''),
          priority: b.priority,
          responseDueAt: b.responseDueAt,
        });
        res.json({ success: true, thread });
      } catch (err) {
        handleCommsError(res, err, 'Failed to assign thread.');
      }
    })
  );

  router.patch(
    '/threads/:id/workflow',
    adminAuth.requirePermission('communications.assign'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const state = String(req.body?.workflowState || '').toUpperCase() as EmailWorkflowState;
        if (!VALID_WORKFLOW_STATES.has(state)) {
          res.status(400).json({ success: false, code: 'INVALID_WORKFLOW_STATE', error: 'Invalid workflowState value.' });
          return;
        }
        const thread = await service.updateThreadWorkflowState(getActor(req), String(req.params.id), state);
        res.json({ success: true, thread });
      } catch (err) {
        handleCommsError(res, err, 'Failed to update thread workflow state.');
      }
    })
  );

  router.post(
    '/threads/:id/notes',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const note = await service.addInternalNote(getActor(req), String(req.params.id), String(req.body?.body || ''));
        res.status(201).json({ success: true, note });
      } catch (err) {
        handleCommsError(res, err, 'Failed to add internal note.');
      }
    })
  );

  router.post(
    '/threads/:id/link',
    adminAuth.requirePermission('communications.assign'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const thread = await service.linkThreadToEntities(getActor(req), String(req.params.id), req.body || {});
        res.json({ success: true, thread });
      } catch (err) {
        handleCommsError(res, err, 'Failed to link business entities.');
      }
    })
  );

  router.post(
    '/threads/:id/create-lead',
    adminAuth.requirePermission('communications.assign'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const result = await service.createCrmLeadFromThread(getActor(req), String(req.params.id), req.body || {});
        res.status(201).json({ success: true, ...result });
      } catch (err) {
        handleCommsError(res, err, 'Failed to create CRM lead from thread.');
      }
    })
  );

  router.post(
    '/threads/:id/create-ticket',
    adminAuth.requirePermission('communications.assign'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const result = await service.createSupportTicketFromThread(getActor(req), String(req.params.id), req.body || {});
        res.status(201).json({ success: true, ...result });
      } catch (err) {
        handleCommsError(res, err, 'Failed to create support ticket from thread.');
      }
    })
  );

  // ---------------------------------------------------------------------------
  // 6. Attachments (Private Upload & Authorized Download)
  // ---------------------------------------------------------------------------
  router.post(
    '/attachments',
    adminAuth.requirePermission('communications.send'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const b = req.body || {};
        const attachment = await service.uploadAttachment(getActor(req), {
          mailbox: String(b.mailbox || 'client-services'),
          filename: String(b.filename || ''),
          contentType: String(b.contentType || 'application/octet-stream'),
          contentBase64: String(b.contentBase64 || ''),
          draftId: b.draftId,
        });
        res.status(201).json({ success: true, attachment });
      } catch (err) {
        handleCommsError(res, err, 'Failed to upload attachment.');
      }
    })
  );

  router.get(
    '/attachments/:id/download',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const file = await service.downloadAttachment(getActor(req), String(req.params.id));
        res.setHeader('Content-Type', file.contentType || 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${file.filename.replace(/"/g, '')}"`);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Checksum-SHA256', file.checksumSha256);
        res.send(file.buffer);
      } catch (err) {
        handleCommsError(res, err, 'Failed to download attachment.');
      }
    })
  );

  // ---------------------------------------------------------------------------
  // 7. 37-Template Version-Controlled Library & Signatures
  // ---------------------------------------------------------------------------
  router.get(
    '/templates',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const templates = await service.listTemplates(
          typeof req.query.category === 'string' ? req.query.category : undefined,
          typeof req.query.status === 'string' ? req.query.status : undefined
        );
        res.json({ success: true, templates, count: templates.length });
      } catch (err) {
        handleCommsError(res, err, 'Failed to load email templates.');
      }
    })
  );

  router.get(
    '/templates/:id',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const data = await service.getTemplateByIdOrKey(String(req.params.id));
        res.json({ success: true, ...data });
      } catch (err) {
        handleCommsError(res, err, 'Failed to load template details.');
      }
    })
  );

  router.post(
    '/templates',
    adminAuth.requirePermission('communications.templates.write'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const template = await service.createTemplate(getActor(req), req.body || {});
        res.status(201).json({ success: true, template });
      } catch (err) {
        handleCommsError(res, err, 'Failed to create email template.');
      }
    })
  );

  router.patch(
    '/templates/:id',
    adminAuth.requirePermission('communications.templates.write'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const template = await service.updateTemplate(getActor(req), String(req.params.id), req.body || {});
        res.json({ success: true, template });
      } catch (err) {
        handleCommsError(res, err, 'Failed to update email template.');
      }
    })
  );

  router.post(
    '/templates/:id/approve',
    adminAuth.requirePermission('communications.templates.approve'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const template = await service.approveTemplate(getActor(req), String(req.params.id));
        res.json({ success: true, template });
      } catch (err) {
        handleCommsError(res, err, 'Failed to approve email template.');
      }
    })
  );

  router.post(
    '/templates/:id/rollback',
    adminAuth.requirePermission('communications.templates.write'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const targetVersion = Number(req.body?.version);
        if (!Number.isFinite(targetVersion) || targetVersion < 1) {
          res.status(400).json({ success: false, code: 'INVALID_VERSION', error: 'A valid target version number is required.' });
          return;
        }
        const template = await service.rollbackTemplate(getActor(req), String(req.params.id), targetVersion);
        res.json({ success: true, template });
      } catch (err) {
        handleCommsError(res, err, 'Failed to roll back email template.');
      }
    })
  );

  router.post(
    '/templates/:id/preview',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const preview = await service.previewTemplate(
          String(req.params.id),
          req.body?.variables || {},
          typeof req.body?.mailbox === 'string' ? req.body.mailbox : undefined
        );
        res.json({ success: true, ...preview });
      } catch (err) {
        handleCommsError(res, err, 'Failed to preview email template.');
      }
    })
  );

  router.get(
    '/signatures',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const signatures = await service.listSignatures(getActor(req));
        res.json({ success: true, signatures });
      } catch (err) {
        handleCommsError(res, err, 'Failed to load corporate signatures.');
      }
    })
  );

  router.patch(
    '/signatures/:mailboxId',
    adminAuth.requirePermission('communications.settings.write'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const signature = await service.updateSignature(getActor(req), String(req.params.mailboxId), req.body || {});
        res.json({ success: true, signature });
      } catch (err) {
        handleCommsError(res, err, 'Failed to update corporate signature.');
      }
    })
  );

  // ---------------------------------------------------------------------------
  // 8. Delivery Events, Safe Retry, Settings, Analytics, CSV & Audit Logs
  // ---------------------------------------------------------------------------
  router.get(
    '/delivery-events',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const events = await service.listDeliveryEvents(getActor(req), req.query.limit ? Number(req.query.limit) : 100);
        res.json({ success: true, events });
      } catch (err) {
        handleCommsError(res, err, 'Failed to fetch delivery events.');
      }
    })
  );

  router.post(
    '/delivery/:id/retry',
    adminAuth.requirePermission('communications.retry'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const result = await service.retryDelivery(getActor(req), String(req.params.id));
        res.json({ success: true, ...result });
      } catch (err) {
        handleCommsError(res, err, 'Failed to retry email delivery.');
      }
    })
  );

  router.get(
    '/settings',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const settings = await service.getSettings(getActor(req));
        res.json({ success: true, ...settings });
      } catch (err) {
        handleCommsError(res, err, 'Failed to load communications settings.');
      }
    })
  );

  router.patch(
    '/settings',
    adminAuth.requirePermission('communications.settings.write'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const b = req.body || {};
        if (b.suppressEmail) {
          const suppression = await service.addSuppressionRecord({
            emailAddress: String(b.suppressEmail),
            reason: b.reason || 'manual_block',
            notes: String(b.notes || ''),
            createdBy: req.adminUser!.email,
          });
          res.json({ success: true, suppression });
          return;
        }
        const updated = await service.updateMailboxSettings(getActor(req), {
          mailbox: String(b.mailbox || ''),
          autoReplyEnabled: b.autoReplyEnabled,
          autoReplySubject: b.autoReplySubject,
          autoReplyBodyText: b.autoReplyBodyText,
          businessHoursOnly: b.businessHoursOnly,
          cooldownMinutes: b.cooldownMinutes,
        });
        res.json({ success: true, ...updated });
      } catch (err) {
        handleCommsError(res, err, 'Failed to update communications settings.');
      }
    })
  );

  router.get(
    '/analytics',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const analytics = await service.getAnalytics(getActor(req));
        res.json({ success: true, analytics });
      } catch (err) {
        handleCommsError(res, err, 'Failed to compute communications analytics.');
      }
    })
  );

  router.get(
    '/analytics/export.csv',
    adminAuth.requirePermission('communications.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const csv = await service.exportAnalyticsCsv(getActor(req));
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="ophireum-communications-analytics.csv"');
        res.send(csv);
      } catch (err) {
        handleCommsError(res, err, 'Failed to export communications analytics CSV.');
      }
    })
  );

  router.get(
    '/audit-logs',
    adminAuth.requirePermission('communications.audit.read'),
    asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const logs = await service.listAuditLogs(getActor(req), req.query.limit ? Number(req.query.limit) : 100);
        res.json({ success: true, logs });
      } catch (err) {
        handleCommsError(res, err, 'Failed to load communications audit logs.');
      }
    })
  );

  // ---------------------------------------------------------------------------
  // 9. 43-Agent AI Communication Workforce Assistant
  // ---------------------------------------------------------------------------
  const handleAiEndpoint = (defaultAction: AiEmailActionType) => async (req: AuthenticatedAdminRequest, res: Response) => {
    try {
      const b = req.body || {};
      const requested = String(b.actionType || defaultAction) as AiEmailActionType;
      const actionType = VALID_AI_ACTIONS.has(requested) ? requested : defaultAction;
      const data = await service.runAiCommunicationAction(getActor(req), {
        actionType,
        threadId: b.threadId || null,
        mailbox: typeof b.mailbox === 'string' ? b.mailbox : undefined,
        subject: typeof b.subject === 'string' ? b.subject : undefined,
        content: typeof b.content === 'string' ? b.content : undefined,
        targetLanguage: typeof b.targetLanguage === 'string' ? b.targetLanguage : undefined,
        tone: typeof b.tone === 'string' ? b.tone : undefined,
      });
      res.json({ success: true, ...data });
    } catch (err) {
      handleCommsError(res, err, 'Failed to execute AI communication assistant.');
    }
  };

  router.post('/ai/draft', adminAuth.requirePermission('communications.draft'), handleAiEndpoint('draft_reply'));
  router.post('/ai/summarize', adminAuth.requirePermission('communications.read'), handleAiEndpoint('summarize'));
  router.post('/ai/classify', adminAuth.requirePermission('communications.read'), handleAiEndpoint('classify'));

  return router;
}
