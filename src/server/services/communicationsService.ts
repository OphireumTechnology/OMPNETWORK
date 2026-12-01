/**
 * OPHIREUM NETWORK — Enterprise Communications, Corporate Inbox & Admin Notification Service (Phase 26.0)
 *
 * Implements:
 * - Corporate Inbound Email Inbox (`corporate_inbox_threads` + `corporate_inbox_messages`)
 *   for receiving & managing emails sent to `contact@ophireummultimedia.com`.
 * - Auto-reply loop protection (suppresses bounce/auto-submitted/mailer-daemon loops).
 * - Attachment safety checks (rejects executable extensions).
 * - Durable Administrator Notification Center (`admin_notifications`).
 * - Truthful communication delivery state classification:
 *   QUEUED | DISPATCHING | PROVIDER_ACCEPTED | DELIVERED | DEFERRED | BOUNCED | FAILED | COMPLAINED
 */

import crypto from 'crypto';
import { PostgresPoolManager } from '../db/postgresPool';
import { sanitizeCmsString } from './cmsService';

export type TruthfulEmailDeliveryState =
  | 'QUEUED'
  | 'DISPATCHING'
  | 'PROVIDER_ACCEPTED'
  | 'DELIVERED'
  | 'DEFERRED'
  | 'BOUNCED'
  | 'FAILED'
  | 'COMPLAINED';

export function mapOutboxToTruthfulDeliveryState(rawStatus: string): TruthfulEmailDeliveryState {
  const s = (rawStatus || '').toLowerCase();
  if (s === 'delivered') return 'DELIVERED';
  if (s === 'sent') return 'PROVIDER_ACCEPTED';
  if (s === 'bounced') return 'BOUNCED';
  if (s === 'complained') return 'COMPLAINED';
  if (s === 'retry_scheduled') return 'DEFERRED';
  if (s === 'failed' || s === 'dead_letter' || s === 'unconfigured') return 'FAILED';
  if (s === 'dispatching') return 'DISPATCHING';
  return 'QUEUED';
}

export interface InboxInternalNote {
  id: string;
  author: string;
  body: string;
  createdAt: string;
}

export interface CorporateInboxThread {
  id: string;
  threadCode: string;
  subject: string;
  fromEmail: string;
  fromName: string;
  toEmail: string;
  status: 'open' | 'in_progress' | 'waiting_external' | 'resolved' | 'archived' | 'spam';
  priority: 'low' | 'normal' | 'high' | 'urgent';
  assignedTo: string;
  linkedClientId: string | null;
  linkedLeadId: string | null;
  internalNotes: InboxInternalNote[];
  messageCount: number;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface CorporateInboxMessage {
  id: string;
  threadId: string;
  direction: 'inbound' | 'outbound';
  senderEmail: string;
  recipientEmail: string;
  subject: string;
  textBody: string;
  sanitizedHtml: string;
  providerMessageId: string | null;
  inReplyTo: string | null;
  attachments: Array<{ filename: string; contentType: string; sizeBytes: number; safe: boolean; reason?: string }>;
  deliveryStatus: TruthfulEmailDeliveryState;
  loopSuppressed: boolean;
  createdBy: string;
  createdAt: string;
}

export interface AdminNotificationRecord {
  id: string;
  recipientAdminId: string | null;
  recipientRole: string | null;
  severity: 'info' | 'warning' | 'critical';
  category: string;
  title: string;
  message: string;
  actionRoute: string;
  entityType: string;
  entityId: string;
  readAt: string | null;
  createdAt: string;
}

const UNSAFE_ATTACHMENT_EXT = /\.(exe|bat|cmd|com|msi|scr|pif|vbs|vbe|js|jse|wsf|wsh|ps1|sh|dll|jar|hta)$/i;
const AUTO_REPLY_SENDER_RE = /^(mailer-daemon|postmaster|no-?reply|noreply|bounce|auto-?reply)@/i;

function isLoopRisk(senderEmail: string, headers: Record<string, string> = {}): boolean {
  if (AUTO_REPLY_SENDER_RE.test(senderEmail.trim())) return true;
  const autoSubmitted = (headers['auto-submitted'] || headers['Auto-Submitted'] || '').toLowerCase();
  if (autoSubmitted && autoSubmitted !== 'no') return true;
  const precedence = (headers['precedence'] || headers['Precedence'] || '').toLowerCase();
  if (['bulk', 'junk', 'list', 'auto_reply'].includes(precedence)) return true;
  if (headers['x-ophireum-outbound'] || headers['X-Ophireum-Outbound']) return true;
  return false;
}

function validateAttachments(
  raw: Array<{ filename?: string; contentType?: string; sizeBytes?: number }> = []
): CorporateInboxMessage['attachments'] {
  return raw.slice(0, 20).map((att) => {
    const filename = sanitizeCmsString(String(att.filename || 'attachment'), 180);
    const contentType = sanitizeCmsString(String(att.contentType || 'application/octet-stream'), 120);
    const sizeBytes = Number.isFinite(Number(att.sizeBytes)) ? Math.max(0, Math.floor(Number(att.sizeBytes))) : 0;
    if (UNSAFE_ATTACHMENT_EXT.test(filename)) {
      return { filename, contentType, sizeBytes, safe: false, reason: 'Blocked executable file extension' };
    }
    if (sizeBytes > 25 * 1024 * 1024) {
      return { filename, contentType, sizeBytes, safe: false, reason: 'Exceeds 25MB safety limit' };
    }
    return { filename, contentType, sizeBytes, safe: true };
  });
}

export class CommunicationsInboxService {
  private readonly pgPool: PostgresPoolManager | null;
  private readonly localThreads = new Map<string, CorporateInboxThread>();
  private readonly localMessages: CorporateInboxMessage[] = [];
  private readonly localNotifications: AdminNotificationRecord[] = [];

  constructor(options: { pgPool?: PostgresPoolManager | null } = {}) {
    this.pgPool = options.pgPool ?? null;
  }

  private get usePg(): boolean {
    return Boolean(this.pgPool && this.pgPool.isConfigured);
  }

  private mapThread(r: Record<string, any>): CorporateInboxThread {
    return {
      id: String(r.id),
      threadCode: String(r.thread_code),
      subject: String(r.subject),
      fromEmail: String(r.from_email),
      fromName: String(r.from_name || ''),
      toEmail: String(r.to_email || 'contact@ophireummultimedia.com'),
      status: r.status as CorporateInboxThread['status'],
      priority: r.priority as CorporateInboxThread['priority'],
      assignedTo: String(r.assigned_to || ''),
      linkedClientId: r.linked_client_id || null,
      linkedLeadId: r.linked_lead_id || null,
      internalNotes: Array.isArray(r.internal_notes_json) ? r.internal_notes_json : [],
      messageCount: Number(r.message_count || 0),
      lastMessageAt: new Date(r.last_message_at).toISOString(),
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  private mapMessage(r: Record<string, any>): CorporateInboxMessage {
    return {
      id: String(r.id),
      threadId: String(r.thread_id),
      direction: r.direction as 'inbound' | 'outbound',
      senderEmail: String(r.sender_email),
      recipientEmail: String(r.recipient_email),
      subject: String(r.subject),
      textBody: String(r.text_body || ''),
      sanitizedHtml: String(r.sanitized_html || ''),
      providerMessageId: r.provider_message_id || null,
      inReplyTo: r.in_reply_to || null,
      attachments: Array.isArray(r.attachments_json) ? r.attachments_json : [],
      deliveryStatus: (r.delivery_status || 'DELIVERED') as TruthfulEmailDeliveryState,
      loopSuppressed: Boolean(r.loop_suppressed),
      createdBy: String(r.created_by || 'inbound_webhook'),
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async ingestInboundEmail(input: {
    fromEmail: string;
    fromName?: string;
    toEmail?: string;
    subject: string;
    textBody?: string;
    htmlBody?: string;
    providerMessageId?: string;
    inReplyTo?: string;
    headers?: Record<string, string>;
    attachments?: Array<{ filename?: string; contentType?: string; sizeBytes?: number }>;
  }): Promise<{ thread: CorporateInboxThread; message: CorporateInboxMessage; loopSuppressed: boolean }> {
    const fromEmail = sanitizeCmsString(input.fromEmail, 254).toLowerCase();
    const fromName = sanitizeCmsString(input.fromName || '', 120);
    const toEmail = sanitizeCmsString(input.toEmail || 'contact@ophireummultimedia.com', 254).toLowerCase();
    const subject = sanitizeCmsString(input.subject || '(No Subject)', 240);
    const textBody = sanitizeCmsString(input.textBody || '', 12000);
    const sanitizedHtml = sanitizeCmsString(input.htmlBody || '', 12000);
    const loopSuppressed = isLoopRisk(fromEmail, input.headers || {});
    const attachments = validateAttachments(input.attachments || []);
    const now = new Date().toISOString();

    const normalizedSubject = subject.replace(/^(re|fwd):\s*/i, '').trim().toLowerCase();
    const allThreads = await this.listThreads();
    const existingThread =
      allThreads.find(
        (t) =>
          t.fromEmail.toLowerCase() === fromEmail &&
          t.subject.replace(/^(re|fwd):\s*/i, '').trim().toLowerCase() === normalizedSubject &&
          t.status !== 'archived'
      ) || null;

    let thread: CorporateInboxThread;
    if (existingThread) {
      thread = {
        ...existingThread,
        status: existingThread.status === 'resolved' ? 'open' : existingThread.status,
        messageCount: existingThread.messageCount + 1,
        lastMessageAt: now,
        updatedAt: now,
      };
      if (this.usePg) {
        await this.pgPool!.query(
          `UPDATE public.corporate_inbox_threads
           SET status = $1, message_count = message_count + 1, last_message_at = NOW(), updated_at = NOW()
           WHERE id = $2`,
          [thread.status, thread.id]
        );
      } else {
        this.localThreads.set(thread.id, thread);
      }
    } else {
      const id = crypto.randomUUID();
      const threadCode = `INB-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      thread = {
        id,
        threadCode,
        subject,
        fromEmail,
        fromName,
        toEmail,
        status: loopSuppressed ? 'archived' : 'open',
        priority: 'normal',
        assignedTo: '',
        linkedClientId: null,
        linkedLeadId: null,
        internalNotes: [],
        messageCount: 1,
        lastMessageAt: now,
        createdAt: now,
        updatedAt: now,
      };
      if (this.usePg) {
        await this.pgPool!.query(
          `INSERT INTO public.corporate_inbox_threads
            (id, thread_code, subject, from_email, from_name, to_email, status, priority, message_count, last_message_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,1,NOW())`,
          [thread.id, thread.threadCode, thread.subject, thread.fromEmail, thread.fromName, thread.toEmail, thread.status, thread.priority]
        );
      } else {
        this.localThreads.set(thread.id, thread);
      }
    }

    const message: CorporateInboxMessage = {
      id: crypto.randomUUID(),
      threadId: thread.id,
      direction: 'inbound',
      senderEmail: fromEmail,
      recipientEmail: toEmail,
      subject,
      textBody,
      sanitizedHtml,
      providerMessageId: input.providerMessageId || null,
      inReplyTo: input.inReplyTo || null,
      attachments,
      deliveryStatus: 'DELIVERED',
      loopSuppressed,
      createdBy: 'inbound_webhook',
      createdAt: now,
    };

    if (this.usePg) {
      await this.pgPool!.query(
        `INSERT INTO public.corporate_inbox_messages
          (id, thread_id, direction, sender_email, recipient_email, subject, text_body, sanitized_html, provider_message_id, in_reply_to, attachments_json, delivery_status, loop_suppressed, created_by)
         VALUES ($1,$2,'inbound',$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13)`,
        [
          message.id, message.threadId, message.senderEmail, message.recipientEmail, message.subject,
          message.textBody, message.sanitizedHtml, message.providerMessageId, message.inReplyTo,
          JSON.stringify(message.attachments), message.deliveryStatus, message.loopSuppressed, message.createdBy,
        ]
      );
    } else {
      this.localMessages.push(message);
    }

    if (!loopSuppressed) {
      await this.createNotification({
        severity: 'info',
        category: 'communications',
        title: `Inbound Email: ${thread.subject.slice(0, 80)}`,
        message: `New corporate inbox message from ${fromName ? `${fromName} <${fromEmail}>` : fromEmail}`,
        actionRoute: '/admin/communications',
        entityType: 'corporate_inbox_threads',
        entityId: thread.id,
      });
    }

    return { thread, message, loopSuppressed };
  }

  async listThreads(status?: string): Promise<CorporateInboxThread[]> {
    let threads: CorporateInboxThread[];
    if (this.usePg) {
      try {
        const res = await this.pgPool!.query(
          `SELECT * FROM public.corporate_inbox_threads ORDER BY last_message_at DESC LIMIT 200`
        );
        threads = res.rows.map((r) => this.mapThread(r));
      } catch {
        threads = Array.from(this.localThreads.values());
      }
    } else {
      threads = Array.from(this.localThreads.values());
    }
    return status ? threads.filter((t) => t.status === status) : threads;
  }

  async getThreadWithMessages(
    threadId: string
  ): Promise<{ thread: CorporateInboxThread; messages: CorporateInboxMessage[] } | null> {
    const threads = await this.listThreads();
    const thread = threads.find((t) => t.id === threadId);
    if (!thread) return null;
    let messages: CorporateInboxMessage[];
    if (this.usePg) {
      const res = await this.pgPool!.query(
        `SELECT * FROM public.corporate_inbox_messages WHERE thread_id = $1 ORDER BY created_at ASC`,
        [threadId]
      );
      messages = res.rows.map((r) => this.mapMessage(r));
    } else {
      messages = this.localMessages.filter((m) => m.threadId === threadId);
    }
    return { thread, messages };
  }

  async updateThread(
    threadId: string,
    patch: {
      status?: CorporateInboxThread['status'];
      priority?: CorporateInboxThread['priority'];
      assignedTo?: string;
      linkedClientId?: string | null;
      linkedLeadId?: string | null;
      addInternalNote?: { author: string; body: string };
    }
  ): Promise<CorporateInboxThread | null> {
    const found = await this.getThreadWithMessages(threadId);
    if (!found) return null;
    const notes = [...found.thread.internalNotes];
    if (patch.addInternalNote && patch.addInternalNote.body.trim()) {
      notes.push({
        id: crypto.randomUUID(),
        author: patch.addInternalNote.author,
        body: sanitizeCmsString(patch.addInternalNote.body, 2000),
        createdAt: new Date().toISOString(),
      });
    }
    const updated: CorporateInboxThread = {
      ...found.thread,
      status: patch.status ?? found.thread.status,
      priority: patch.priority ?? found.thread.priority,
      assignedTo: patch.assignedTo !== undefined ? sanitizeCmsString(patch.assignedTo, 120) : found.thread.assignedTo,
      linkedClientId: patch.linkedClientId !== undefined ? patch.linkedClientId : found.thread.linkedClientId,
      linkedLeadId: patch.linkedLeadId !== undefined ? patch.linkedLeadId : found.thread.linkedLeadId,
      internalNotes: notes,
      updatedAt: new Date().toISOString(),
    };
    if (this.usePg) {
      await this.pgPool!.query(
        `UPDATE public.corporate_inbox_threads
         SET status = $1, priority = $2, assigned_to = $3, linked_client_id = $4, linked_lead_id = $5,
             internal_notes_json = $6::jsonb, updated_at = NOW()
         WHERE id = $7`,
        [
          updated.status, updated.priority, updated.assignedTo, updated.linkedClientId,
          updated.linkedLeadId, JSON.stringify(updated.internalNotes), updated.id,
        ]
      );
    } else {
      this.localThreads.set(updated.id, updated);
    }
    return updated;
  }

  async recordOutboundReply(input: {
    threadId: string;
    senderEmail: string;
    recipientEmail: string;
    subject: string;
    textBody: string;
    deliveryStatus: TruthfulEmailDeliveryState;
    providerMessageId?: string | null;
    actorEmail: string;
  }): Promise<CorporateInboxMessage> {
    const now = new Date().toISOString();
    const message: CorporateInboxMessage = {
      id: crypto.randomUUID(),
      threadId: input.threadId,
      direction: 'outbound',
      senderEmail: input.senderEmail,
      recipientEmail: input.recipientEmail,
      subject: sanitizeCmsString(input.subject, 240),
      textBody: sanitizeCmsString(input.textBody, 12000),
      sanitizedHtml: '',
      providerMessageId: input.providerMessageId || null,
      inReplyTo: null,
      attachments: [],
      deliveryStatus: input.deliveryStatus,
      loopSuppressed: false,
      createdBy: input.actorEmail,
      createdAt: now,
    };
    if (this.usePg) {
      await this.pgPool!.query(
        `INSERT INTO public.corporate_inbox_messages
          (id, thread_id, direction, sender_email, recipient_email, subject, text_body, sanitized_html, provider_message_id, attachments_json, delivery_status, loop_suppressed, created_by)
         VALUES ($1,$2,'outbound',$3,$4,$5,$6,'',$7,'[]'::jsonb,$8,FALSE,$9)`,
        [
          message.id, message.threadId, message.senderEmail, message.recipientEmail,
          message.subject, message.textBody, message.providerMessageId, message.deliveryStatus, message.createdBy,
        ]
      );
      await this.pgPool!.query(
        `UPDATE public.corporate_inbox_threads SET message_count = message_count + 1, status = 'waiting_external', last_message_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [input.threadId]
      );
    } else {
      this.localMessages.push(message);
      const t = this.localThreads.get(input.threadId);
      if (t) {
        t.messageCount += 1;
        t.status = 'waiting_external';
        t.lastMessageAt = now;
        t.updatedAt = now;
      }
    }
    return message;
  }

  async createNotification(input: {
    recipientAdminId?: string | null;
    recipientRole?: string | null;
    severity: 'info' | 'warning' | 'critical';
    category: string;
    title: string;
    message: string;
    actionRoute?: string;
    entityType?: string;
    entityId?: string;
  }): Promise<AdminNotificationRecord> {
    const rec: AdminNotificationRecord = {
      id: crypto.randomUUID(),
      recipientAdminId: input.recipientAdminId ?? null,
      recipientRole: input.recipientRole ?? null,
      severity: input.severity,
      category: sanitizeCmsString(input.category, 64),
      title: sanitizeCmsString(input.title, 160),
      message: sanitizeCmsString(input.message, 600),
      actionRoute: input.actionRoute || '/admin/dashboard',
      entityType: input.entityType || '',
      entityId: input.entityId || '',
      readAt: null,
      createdAt: new Date().toISOString(),
    };
    if (this.usePg) {
      try {
        await this.pgPool!.query(
          `INSERT INTO public.admin_notifications
            (id, recipient_admin_id, recipient_role, severity, category, title, message, action_route, entity_type, entity_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            rec.id, rec.recipientAdminId, rec.recipientRole, rec.severity, rec.category,
            rec.title, rec.message, rec.actionRoute, rec.entityType, rec.entityId,
          ]
        );
      } catch {
        // fallback if table absent
      }
    }
    this.localNotifications.unshift(rec);
    if (this.localNotifications.length > 200) this.localNotifications.length = 200;
    return rec;
  }

  async listNotifications(options: { unreadOnly?: boolean; limit?: number } = {}): Promise<AdminNotificationRecord[]> {
    const limit = Math.min(100, Math.max(1, options.limit ?? 50));
    if (this.usePg) {
      try {
        const res = await this.pgPool!.query(
          options.unreadOnly
            ? `SELECT * FROM public.admin_notifications WHERE read_at IS NULL ORDER BY created_at DESC LIMIT $1`
            : `SELECT * FROM public.admin_notifications ORDER BY created_at DESC LIMIT $1`,
          [limit]
        );
        return res.rows.map((r) => ({
          id: String(r.id),
          recipientAdminId: r.recipient_admin_id || null,
          recipientRole: r.recipient_role || null,
          severity: r.severity as 'info' | 'warning' | 'critical',
          category: String(r.category),
          title: String(r.title),
          message: String(r.message),
          actionRoute: String(r.action_route || '/admin/dashboard'),
          entityType: String(r.entity_type || ''),
          entityId: String(r.entity_id || ''),
          readAt: r.read_at ? new Date(r.read_at).toISOString() : null,
          createdAt: new Date(r.created_at).toISOString(),
        }));
      } catch {
        // fallback
      }
    }
    return this.localNotifications
      .filter((n) => !options.unreadOnly || !n.readAt)
      .slice(0, limit);
  }

  async markNotificationRead(id: string): Promise<boolean> {
    const now = new Date().toISOString();
    const local = this.localNotifications.find((n) => n.id === id);
    if (local) local.readAt = now;
    if (this.usePg) {
      try {
        const res = await this.pgPool!.query(
          `UPDATE public.admin_notifications SET read_at = NOW() WHERE id = $1`,
          [id]
        );
        return (res.rowCount || 0) > 0;
      } catch {
        return Boolean(local);
      }
    }
    return Boolean(local);
  }
}
