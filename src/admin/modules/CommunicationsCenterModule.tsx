import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BarChart3,
  Bot,
  Clock,
  Download,
  FileText,
  Forward,
  Inbox,
  Link2,
  Mail,
  MailOpen,
  Paperclip,
  PenSquare,
  RefreshCw,
  Reply,
  ReplyAll,
  Search,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  Signature,
  Sparkles,
  Star,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { apiUrl } from '../../lib/apiClient';

export interface AdminFetchFn {
  (path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: any }>;
}

interface MailboxItem {
  id: string;
  slug: string;
  emailAddress: string;
  displayName: string;
  replyToAddress: string;
  purpose: string;
  autoReplyEnabled: boolean;
  permissions?: {
    canRead: boolean;
    canSend: boolean;
    canAssign: boolean;
    canManageTemplates: boolean;
    canApproveTemplates: boolean;
    canManageSettings: boolean;
  };
}

interface ThreadItem {
  id: string;
  threadCode: string;
  mailboxId: string;
  mailboxSlug?: string;
  mailboxEmail?: string;
  subject: string;
  primaryParticipantEmail: string;
  primaryParticipantName: string;
  folder: string;
  workflowState: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  unreadCount: number;
  messageCount: number;
  isStarred: boolean;
  isImportant: boolean;
  assignedTo: string;
  linkedClientId: string | null;
  linkedLeadId: string | null;
  linkedProjectId: string | null;
  linkedOrderId: string | null;
  linkedTicketId: string | null;
  aiClassification: string;
  aiSentiment: string;
  aiRiskLevel: string;
  aiSummary: string;
  lastMessagePreview: string;
  lastDeliveryStatus: string;
  lastMessageAt: string;
}

interface MessageItem {
  id: string;
  threadId: string;
  mailboxId: string;
  direction: 'inbound' | 'outbound';
  fromEmail: string;
  fromName: string;
  toRecipients: string[];
  ccRecipients: string[];
  subject: string;
  textBody: string;
  sanitizedHtml: string;
  brandedHtml: string;
  providerMessageId: string | null;
  deliveryStatus: string;
  isQuarantined: boolean;
  quarantineReason: string;
  retryCount: number;
  lastError: string;
  scheduledFor: string | null;
  createdBy: string;
  createdAt: string;
}

interface AttachmentItem {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  checksumSha256: string;
  scanStatus: string;
  quarantineReason: string;
}

interface InternalNoteItem {
  id: string;
  authorEmail: string;
  authorName: string;
  body: string;
  createdAt: string;
}

interface DeliveryEventItem {
  id: string;
  messageId: string | null;
  providerMessageId: string;
  eventType: string;
  mappedStatus: string;
  recipientEmail: string;
  reason: string;
  occurredAt: string;
}

interface DraftItem {
  id: string;
  mailboxId: string;
  threadId: string | null;
  replyMode: 'compose' | 'reply' | 'reply_all' | 'forward';
  toRecipients: string[];
  ccRecipients: string[];
  bccRecipients: string[];
  subject: string;
  bodyHtml: string;
  bodyText: string;
  templateKey: string;
  scheduledFor: string | null;
  updatedAt: string;
}

interface TemplateItem {
  id: string;
  templateKey: string;
  name: string;
  category: string;
  defaultMailboxSlug: string;
  subjectTemplate: string;
  headingTemplate: string;
  bodyHtmlTemplate: string;
  bodyTextTemplate: string;
  variables: string[];
  status: 'DRAFT' | 'APPROVED' | 'ARCHIVED';
  version: number;
  approvedBy: string | null;
  updatedAt: string;
}

type LeftView =
  | 'mailbox'
  | 'drafts'
  | 'templates'
  | 'signatures'
  | 'ai_assistant'
  | 'reports'
  | 'settings'
  | 'audit';

const WORKFLOW_STAGES = [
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
] as const;

const DELIVERY_STATUS_STYLE: Record<string, string> = {
  DELIVERED: 'text-emerald-700 bg-emerald-50 border-emerald-200',
  PROVIDER_ACCEPTED: 'text-cyan-800 bg-cyan-50 border-cyan-200',
  QUEUED: 'text-slate-700 bg-slate-100 border-slate-200',
  SCHEDULED: 'text-indigo-700 bg-indigo-50 border-indigo-200',
  DELAYED: 'text-amber-800 bg-amber-50 border-amber-200',
  FAILED: 'text-rose-700 bg-rose-50 border-rose-200',
  BOUNCED: 'text-rose-800 bg-rose-100 border-rose-300',
  COMPLAINED: 'text-rose-900 bg-rose-100 border-rose-300',
  SUPPRESSED: 'text-slate-700 bg-slate-200 border-slate-300',
};

function formatShortTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export const CommunicationsCenterModule: React.FC<{
  adminFetch: AdminFetchFn;
  adminProfile: { email: string; fullName: string; role: string };
  outboxOverview?: { summary: any; records: any[] };
  onRetryOutbox?: (outboxId: string) => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ adminFetch, adminProfile, outboxOverview, onRetryOutbox, onNotify }) => {
  // Navigation state
  const [leftView, setLeftView] = useState<LeftView>('mailbox');
  const [selectedMailbox, setSelectedMailbox] = useState<string>('all');
  const [selectedFolder, setSelectedFolder] = useState<string>('inbox');
  const [searchQuery, setSearchQuery] = useState('');
  const [workflowFilter, setWorkflowFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'unread_first' | 'priority'>('newest');

  // Core data
  const [mailboxes, setMailboxes] = useState<MailboxItem[]>([]);
  const [threads, setThreads] = useState<ThreadItem[]>([]);
  const [folderCounts, setFolderCounts] = useState<Record<string, number>>({});
  const [mailboxCounts, setMailboxCounts] = useState<Record<string, { total: number; unread: number }>>({});
  const [loadingList, setLoadingList] = useState(false);

  // Selected thread detail
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [threadDetail, setThreadDetail] = useState<{
    thread: ThreadItem;
    messages: MessageItem[];
    attachments: AttachmentItem[];
    internalNotes: InternalNoteItem[];
    deliveryEvents: DeliveryEventItem[];
    aiActions: any[];
  } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [viewPlainText, setViewPlainText] = useState(false);

  // Thread controls
  const [noteText, setNoteText] = useState('');
  const [assignEmail, setAssignEmail] = useState('');
  const [linkClientId, setLinkClientId] = useState('');
  const [linkProjectId, setLinkProjectId] = useState('');
  const [linkOrderId, setLinkOrderId] = useState('');
  const [showLinkForm, setShowLinkForm] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiPanelResult, setAiPanelResult] = useState<{ agent: string; mode: string; output: any } | null>(null);

  // Drafts, Templates, Signatures, Reports, Settings, Audit
  const [drafts, setDrafts] = useState<DraftItem[]>([]);
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [templateCategory, setTemplateCategory] = useState('all');
  const [templateSearch, setTemplateSearch] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateItem | null>(null);
  const [templatePreview, setTemplatePreview] = useState<{ subject: string; brandedHtml: string; plainText: string } | null>(null);
  const [templatePreviewTab, setTemplatePreviewTab] = useState<'html' | 'text'>('html');
  const [editingTemplate, setEditingTemplate] = useState<{ name: string; subject: string; bodyHtml: string; changeNote: string } | null>(null);

  const [signatures, setSignatures] = useState<any[]>([]);
  const [analyticsData, setAnalyticsData] = useState<any>(null);
  const [deliveryEvents, setDeliveryEvents] = useState<DeliveryEventItem[]>([]);
  const [settingsData, setSettingsData] = useState<any>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [suppressInput, setSuppressInput] = useState('');

  // Standalone AI Assistant view state
  const [aiToolAction, setAiToolAction] = useState<string>('draft_reply');
  const [aiToolSubject, setAiToolSubject] = useState('');
  const [aiToolContent, setAiToolContent] = useState('');
  const [aiToolTone, setAiToolTone] = useState('formal corporate');
  const [aiToolOutput, setAiToolOutput] = useState<any>(null);

  // Composer modal state
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerMode, setComposerMode] = useState<'compose' | 'reply' | 'reply_all' | 'forward'>('compose');
  const [composerDraftId, setComposerDraftId] = useState<string | null>(null);
  const [composerThreadId, setComposerThreadId] = useState<string | null>(null);
  const [composerMailbox, setComposerMailbox] = useState<string>('client-services');
  const [composerTo, setComposerTo] = useState('');
  const [composerCc, setComposerCc] = useState('');
  const [composerBcc, setComposerBcc] = useState('');
  const [composerSubject, setComposerSubject] = useState('');
  const [composerBodyHtml, setComposerBodyHtml] = useState('');
  const [composerScheduledFor, setComposerScheduledFor] = useState('');
  const [composerAttachments, setComposerAttachments] = useState<AttachmentItem[]>([]);
  const [composerPreviewMode, setComposerPreviewMode] = useState<'edit' | 'branded' | 'text'>('edit');
  const [composerConfirmBulk, setComposerConfirmBulk] = useState(false);
  const [composerSending, setComposerSending] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const bodyTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // ---------------------------------------------------------------------------
  // DATA LOADERS
  // ---------------------------------------------------------------------------

  const loadMailboxes = useCallback(async () => {
    const res = await adminFetch('/api/admin/communications/mailboxes');
    if (res.ok && Array.isArray(res.data?.mailboxes)) {
      setMailboxes(res.data.mailboxes);
      if (res.data.mailboxes.length > 0) {
        const sendable = res.data.mailboxes.find((m: MailboxItem) => m.permissions?.canSend) || res.data.mailboxes[0];
        setComposerMailbox((prev) =>
          res.data.mailboxes.some((m: MailboxItem) => m.slug === prev || m.emailAddress === prev || m.id === prev)
            ? prev
            : sendable.slug
        );
      }
    }
  }, [adminFetch]);

  const loadThreads = useCallback(async () => {
    setLoadingList(true);
    try {
      const qs = new URLSearchParams({
        mailbox: selectedMailbox,
        folder: selectedFolder,
        search: searchQuery,
        workflowState: workflowFilter,
        sortBy,
        limit: '50',
      });
      const res = await adminFetch(`/api/admin/communications/messages?${qs.toString()}`);
      if (res.ok) {
        setThreads(res.data.threads || []);
        setFolderCounts(res.data.folderCounts || {});
        setMailboxCounts(res.data.mailboxCounts || {});
      }
    } finally {
      setLoadingList(false);
    }
  }, [adminFetch, selectedMailbox, selectedFolder, searchQuery, workflowFilter, sortBy]);

  const loadThreadDetail = useCallback(
    async (threadId: string) => {
      setLoadingDetail(true);
      setAiPanelResult(null);
      try {
        const res = await adminFetch(`/api/admin/communications/threads/${encodeURIComponent(threadId)}`);
        if (res.ok) {
          setThreadDetail({
            thread: res.data.thread,
            messages: res.data.messages || [],
            attachments: res.data.attachments || [],
            internalNotes: res.data.internalNotes || [],
            deliveryEvents: res.data.deliveryEvents || [],
            aiActions: res.data.aiActions || [],
          });
          setAssignEmail(res.data.thread?.assignedTo || '');
          setLinkClientId(res.data.thread?.linkedClientId || '');
          setLinkProjectId(res.data.thread?.linkedProjectId || '');
          setLinkOrderId(res.data.thread?.linkedOrderId || '');
          if (res.data.thread?.unreadCount > 0) {
            await adminFetch(`/api/admin/communications/messages/${encodeURIComponent(threadId)}/read`, {
              method: 'POST',
              body: JSON.stringify({ unread: false }),
            });
            void loadThreads();
          }
        }
      } finally {
        setLoadingDetail(false);
      }
    },
    [adminFetch, loadThreads]
  );

  const loadDrafts = useCallback(async () => {
    const res = await adminFetch('/api/admin/communications/drafts');
    if (res.ok) setDrafts(res.data.drafts || []);
  }, [adminFetch]);

  const loadTemplates = useCallback(async () => {
    const res = await adminFetch('/api/admin/communications/templates');
    if (res.ok) setTemplates(res.data.templates || []);
  }, [adminFetch]);

  const loadSignatures = useCallback(async () => {
    const res = await adminFetch('/api/admin/communications/signatures');
    if (res.ok) setSignatures(res.data.signatures || []);
  }, [adminFetch]);

  const loadReports = useCallback(async () => {
    const [aRes, dRes] = await Promise.all([
      adminFetch('/api/admin/communications/analytics'),
      adminFetch('/api/admin/communications/delivery-events?limit=80'),
    ]);
    if (aRes.ok) setAnalyticsData(aRes.data.analytics);
    if (dRes.ok) setDeliveryEvents(dRes.data.events || []);
  }, [adminFetch]);

  const loadSettings = useCallback(async () => {
    const res = await adminFetch('/api/admin/communications/settings');
    if (res.ok) setSettingsData(res.data);
  }, [adminFetch]);

  const loadAuditLogs = useCallback(async () => {
    const res = await adminFetch('/api/admin/communications/audit-logs?limit=100');
    if (res.ok) setAuditLogs(res.data.logs || []);
  }, [adminFetch]);

  useEffect(() => {
    void loadMailboxes();
    void loadTemplates();
    void loadDrafts();
  }, [loadMailboxes, loadTemplates, loadDrafts]);

  useEffect(() => {
    if (leftView === 'mailbox') void loadThreads();
    else if (leftView === 'drafts') void loadDrafts();
    else if (leftView === 'templates') void loadTemplates();
    else if (leftView === 'signatures') void loadSignatures();
    else if (leftView === 'reports') void loadReports();
    else if (leftView === 'settings') void loadSettings();
    else if (leftView === 'audit') void loadAuditLogs();
  }, [leftView, loadThreads, loadDrafts, loadTemplates, loadSignatures, loadReports, loadSettings, loadAuditLogs]);

  // ---------------------------------------------------------------------------
  // COMPOSER HELPERS
  // ---------------------------------------------------------------------------

  const openComposer = (opts?: {
    mode?: 'compose' | 'reply' | 'reply_all' | 'forward';
    thread?: ThreadItem;
    messages?: MessageItem[];
    draft?: DraftItem;
    prefillSubject?: string;
    prefillHtml?: string;
    prefillMailbox?: string;
  }) => {
    setComposerError(null);
    setComposerConfirmBulk(false);
    setComposerPreviewMode('edit');
    setDraftSavedAt(null);
    setComposerAttachments([]);

    if (opts?.draft) {
      const mb = mailboxes.find((m) => m.id === opts.draft!.mailboxId);
      setComposerMode(opts.draft.replyMode);
      setComposerDraftId(opts.draft.id);
      setComposerThreadId(opts.draft.threadId);
      setComposerMailbox(mb?.slug || 'client-services');
      setComposerTo(opts.draft.toRecipients.join(', '));
      setComposerCc(opts.draft.ccRecipients.join(', '));
      setComposerBcc(opts.draft.bccRecipients.join(', '));
      setComposerSubject(opts.draft.subject);
      setComposerBodyHtml(opts.draft.bodyHtml || opts.draft.bodyText);
      setComposerScheduledFor(opts.draft.scheduledFor ? opts.draft.scheduledFor.slice(0, 16) : '');
      setComposerOpen(true);
      return;
    }

    const mode = opts?.mode || 'compose';
    setComposerMode(mode);
    setComposerDraftId(null);
    setComposerThreadId(opts?.thread?.id || null);
    setComposerScheduledFor('');

    if (opts?.thread) {
      setComposerMailbox(opts.thread.mailboxSlug || opts.thread.mailboxId);
      const lastInbound = [...(opts.messages || [])].reverse().find((m) => m.direction === 'inbound') || opts.messages?.[opts.messages.length - 1];
      if (mode === 'reply' || mode === 'reply_all') {
        setComposerTo(lastInbound?.fromEmail || opts.thread.primaryParticipantEmail);
        setComposerCc(mode === 'reply_all' && lastInbound?.ccRecipients ? lastInbound.ccRecipients.join(', ') : '');
        setComposerSubject(
          opts.prefillSubject ||
            (opts.thread.subject.toLowerCase().startsWith('re:') ? opts.thread.subject : `Re: ${opts.thread.subject}`)
        );
        setComposerBodyHtml(opts.prefillHtml || '<p>Dear Valued Client,</p><p></p>');
      } else if (mode === 'forward') {
        setComposerTo('');
        setComposerCc('');
        setComposerSubject(opts.thread.subject.toLowerCase().startsWith('fwd:') ? opts.thread.subject : `Fwd: ${opts.thread.subject}`);
        setComposerBodyHtml(opts.prefillHtml || '<p>Please review the forwarded correspondence below.</p>');
      }
      setComposerBcc('');
    } else {
      const defaultSendable = mailboxes.find((m) => m.permissions?.canSend) || mailboxes[0];
      setComposerMailbox(opts?.prefillMailbox || defaultSendable?.slug || 'client-services');
      setComposerTo('');
      setComposerCc('');
      setComposerBcc('');
      setComposerSubject(opts?.prefillSubject || '');
      setComposerBodyHtml(opts?.prefillHtml || '<p>Dear Valued Client,</p><p></p>');
    }
    setComposerOpen(true);
  };

  const insertFormatTag = (openTag: string, closeTag: string, fallbackText = 'text') => {
    const el = bodyTextareaRef.current;
    if (!el) {
      setComposerBodyHtml((prev) => `${prev}${openTag}${fallbackText}${closeTag}`);
      return;
    }
    const start = el.selectionStart ?? composerBodyHtml.length;
    const end = el.selectionEnd ?? composerBodyHtml.length;
    const selected = composerBodyHtml.slice(start, end) || fallbackText;
    const next = `${composerBodyHtml.slice(0, start)}${openTag}${selected}${closeTag}${composerBodyHtml.slice(end)}`;
    setComposerBodyHtml(next);
  };

  const handleSaveDraft = async () => {
    const endpoint = composerDraftId
      ? `/api/admin/communications/drafts/${encodeURIComponent(composerDraftId)}`
      : '/api/admin/communications/drafts';
    const res = await adminFetch(endpoint, {
      method: composerDraftId ? 'PATCH' : 'POST',
      body: JSON.stringify({
        mailbox: composerMailbox,
        threadId: composerThreadId,
        replyMode: composerMode,
        to: composerTo,
        cc: composerCc,
        bcc: composerBcc,
        subject: composerSubject,
        bodyHtml: composerBodyHtml,
        scheduledFor: composerScheduledFor ? new Date(composerScheduledFor).toISOString() : null,
      }),
    });
    if (res.ok && res.data?.draft) {
      setComposerDraftId(res.data.draft.id);
      setDraftSavedAt(new Date().toLocaleTimeString());
      void loadDrafts();
      onNotify('Draft saved to PostgreSQL.');
    } else {
      setComposerError(res.data?.error || 'Could not save draft.');
    }
  };

  const handleAttachmentFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setComposerError(null);
    const reader = new FileReader();
    reader.onload = async () => {
      const raw = String(reader.result || '');
      const base64 = raw.includes(',') ? raw.split(',')[1] : raw;
      const res = await adminFetch('/api/admin/communications/attachments', {
        method: 'POST',
        body: JSON.stringify({
          mailbox: composerMailbox,
          filename: file.name,
          contentType: file.type || 'application/octet-stream',
          contentBase64: base64,
          draftId: composerDraftId || undefined,
        }),
      });
      if (res.ok && res.data?.attachment) {
        setComposerAttachments((prev) => [...prev, res.data.attachment]);
        onNotify(`Attachment "${file.name}" validated (${res.data.attachment.scanStatus}).`);
      } else {
        setComposerError(res.data?.error || 'Attachment upload rejected.');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const composerRecipientCount = useMemo(() => {
    const all = `${composerTo},${composerCc},${composerBcc}`
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter((s) => s.includes('@'));
    return new Set(all.map((s) => s.toLowerCase())).size;
  }, [composerTo, composerCc, composerBcc]);

  const handleSendComposer = async (e: React.FormEvent) => {
    e.preventDefault();
    setComposerError(null);
    if (composerRecipientCount > 3 && !composerConfirmBulk) {
      setComposerError(`You are sending to ${composerRecipientCount} recipients. Please check the bulk-send confirmation box below.`);
      return;
    }
    setComposerSending(true);
    try {
      const endpoint =
        composerMode === 'reply' || composerMode === 'reply_all'
          ? '/api/admin/communications/reply'
          : composerMode === 'forward'
          ? '/api/admin/communications/forward'
          : '/api/admin/communications/send';
      const res = await adminFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          mailbox: composerMailbox,
          to: composerTo,
          cc: composerCc,
          bcc: composerBcc,
          subject: composerSubject,
          bodyHtml: composerBodyHtml,
          threadId: composerThreadId,
          replyAll: composerMode === 'reply_all',
          attachmentIds: composerAttachments.filter((a) => a.scanStatus === 'clean').map((a) => a.id),
          scheduledFor: composerScheduledFor ? new Date(composerScheduledFor).toISOString() : null,
          draftId: composerDraftId,
          confirmBulkSend: composerConfirmBulk,
        }),
      });
      if (!res.ok) {
        setComposerError(res.data?.error || 'Failed to dispatch corporate email.');
        return;
      }
      setComposerOpen(false);
      onNotify(
        res.data?.deliveryStatus === 'PROVIDER_ACCEPTED'
          ? `Corporate email accepted by mail provider (Ref: ${res.data?.providerReference || 'recorded'}).`
          : res.data?.deliveryStatus === 'SCHEDULED'
          ? 'Corporate email scheduled for dispatch.'
          : `Email recorded with status ${res.data?.deliveryStatus || 'FAILED'} (${res.data?.message?.lastError || 'check mail provider settings'}).`
      );
      await loadThreads();
      await loadDrafts();
      if (res.data?.thread?.id) {
        setSelectedThreadId(res.data.thread.id);
        await loadThreadDetail(res.data.thread.id);
      }
    } finally {
      setComposerSending(false);
    }
  };

  // ---------------------------------------------------------------------------
  // THREAD OPERATIONS
  // ---------------------------------------------------------------------------

  const runThreadFlag = async (threadId: string, action: 'read' | 'star' | 'archive' | 'trash', body: Record<string, unknown> = {}) => {
    const res = await adminFetch(`/api/admin/communications/messages/${encodeURIComponent(threadId)}/${action}`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    if (res.ok) {
      await loadThreads();
      if (selectedThreadId === threadId) await loadThreadDetail(threadId);
    } else {
      onNotify(res.data?.error || `Failed to update thread (${action}).`);
    }
  };

  const runAiOnThread = async (actionType: 'summarize' | 'draft_reply' | 'classify' | 'extract_actions' | 'detect_risk') => {
    if (!threadDetail) return;
    setAiBusy(true);
    try {
      const endpoint =
        actionType === 'summarize'
          ? '/api/admin/communications/ai/summarize'
          : actionType === 'classify' || actionType === 'detect_risk'
          ? '/api/admin/communications/ai/classify'
          : '/api/admin/communications/ai/draft';
      const res = await adminFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          actionType,
          threadId: threadDetail.thread.id,
          mailbox: threadDetail.thread.mailboxSlug,
        }),
      });
      if (res.ok) {
        setAiPanelResult({
          agent: `${res.data.agent?.code || 'A01'} — ${res.data.agent?.name || 'AI Assistant'}`,
          mode: res.data.executionMode || 'deterministic_fallback',
          output: res.data.result || {},
        });
        await loadThreadDetail(threadDetail.thread.id);
      } else {
        onNotify(res.data?.error || 'AI assistant request failed.');
      }
    } finally {
      setAiBusy(false);
    }
  };

  const handleAddInternalNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!threadDetail || !noteText.trim()) return;
    const res = await adminFetch(`/api/admin/communications/threads/${encodeURIComponent(threadDetail.thread.id)}/notes`, {
      method: 'POST',
      body: JSON.stringify({ body: noteText.trim() }),
    });
    if (res.ok) {
      setNoteText('');
      onNotify('Private internal note recorded.');
      await loadThreadDetail(threadDetail.thread.id);
    } else {
      onNotify(res.data?.error || 'Could not add internal note.');
    }
  };

  const handleCreateLead = async () => {
    if (!threadDetail) return;
    const res = await adminFetch(`/api/admin/communications/threads/${encodeURIComponent(threadDetail.thread.id)}/create-lead`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    if (res.ok) {
      onNotify(`CRM Lead created and linked (${res.data.lead?.leadReference || res.data.lead?.id}).`);
      await loadThreadDetail(threadDetail.thread.id);
    } else {
      onNotify(res.data?.error || 'Could not create CRM lead.');
    }
  };

  const handleCreateTicket = async () => {
    if (!threadDetail) return;
    const res = await adminFetch(`/api/admin/communications/threads/${encodeURIComponent(threadDetail.thread.id)}/create-ticket`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    if (res.ok) {
      onNotify(`Support Ticket linked (${res.data.ticketNumber}).`);
      await loadThreadDetail(threadDetail.thread.id);
    } else {
      onNotify(res.data?.error || 'Could not create support ticket.');
    }
  };

  const handleRetryMessage = async (messageId: string) => {
    const res = await adminFetch(`/api/admin/communications/delivery/${encodeURIComponent(messageId)}/retry`, {
      method: 'POST',
    });
    if (res.ok) {
      onNotify(`Delivery retry completed: ${res.data.deliveryStatus}`);
      if (selectedThreadId) await loadThreadDetail(selectedThreadId);
      if (leftView === 'reports') await loadReports();
    } else {
      onNotify(res.data?.error || 'Delivery retry failed.');
    }
  };

  // ---------------------------------------------------------------------------
  // TEMPLATE OPERATIONS
  // ---------------------------------------------------------------------------

  const handlePreviewTemplate = async (tpl: TemplateItem) => {
    setSelectedTemplate(tpl);
    setEditingTemplate(null);
    const sampleVars: Record<string, string> = {};
    for (const v of tpl.variables || []) {
      sampleVars[v] = `[${v}]`;
    }
    const res = await adminFetch(`/api/admin/communications/templates/${encodeURIComponent(tpl.id)}/preview`, {
      method: 'POST',
      body: JSON.stringify({ variables: sampleVars }),
    });
    if (res.ok) {
      setTemplatePreview({
        subject: res.data.subject,
        brandedHtml: res.data.brandedHtml,
        plainText: res.data.plainText,
      });
    }
  };

  const filteredTemplates = useMemo(() => {
    const q = templateSearch.trim().toLowerCase();
    return templates.filter((t) => {
      if (templateCategory !== 'all' && t.category !== templateCategory) return false;
      if (q && !t.name.toLowerCase().includes(q) && !t.templateKey.toLowerCase().includes(q) && !t.subjectTemplate.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [templates, templateCategory, templateSearch]);

  const templateCategories = useMemo(
    () => Array.from(new Set(templates.map((t) => t.category))).sort(),
    [templates]
  );

  // ---------------------------------------------------------------------------
  // RENDER
  // ---------------------------------------------------------------------------

  const canSendAny = mailboxes.some((m) => m.permissions?.canSend);
  const canManageSettings = mailboxes.some((m) => m.permissions?.canManageSettings);

  const folderNavItems: Array<{ key: string; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: 'inbox', label: 'Inbox', icon: Inbox },
    { key: 'unread', label: 'Unread', icon: Mail },
    { key: 'important', label: 'Important', icon: AlertTriangle },
    { key: 'starred', label: 'Starred', icon: Star },
    { key: 'sent', label: 'Sent', icon: Send },
    { key: 'scheduled', label: 'Scheduled', icon: Clock },
    { key: 'outbox', label: 'Outbox', icon: MailOpen },
    { key: 'failed', label: 'Failed Delivery', icon: ShieldAlert },
    { key: 'quarantine', label: 'Spam / Quarantine', icon: Shield },
    { key: 'archive', label: 'Archive', icon: Archive },
    { key: 'trash', label: 'Trash', icon: Trash2 },
  ];

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
      {/* Top Corporate Communications Bar */}
      <div className="bg-[#111827] text-white px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-[#00C2C7]/15 border border-[#00C2C7]/40 flex items-center justify-center">
            <Mail className="w-4 h-4 text-[#00C2C7]" />
          </div>
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-white">
              Unified Corporate Communications Center
            </h2>
            <p className="text-[11px] text-slate-400">
              OPHIREUM MULTIMEDIA PRODUCTION · Authorized Mailboxes ({mailboxes.length}) · Branded Corporate Gateway
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {canSendAny && (
            <button
              type="button"
              onClick={() => openComposer({ mode: 'compose' })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#00C2C7] hover:bg-[#00aeb3] text-[#111827] text-xs font-semibold transition-colors cursor-pointer"
            >
              <PenSquare className="w-3.5 h-3.5" />
              <span>Compose Email</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              void loadMailboxes();
              if (leftView === 'mailbox') void loadThreads();
              else if (leftView === 'reports') void loadReports();
              else if (leftView === 'templates') void loadTemplates();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </button>
        </div>
      </div>

      {/* Main 3-Pane Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-[235px_1fr] min-h-[700px]">
        {/* LEFT PANEL — Mailboxes, Folders & Governance Tools */}
        <aside className="bg-[#F3F4F6] border-b lg:border-b-0 lg:border-r border-slate-200 p-3 flex flex-col gap-4">
          {/* Mailboxes */}
          <div>
            <div className="px-2 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Authorized Mailboxes
            </div>
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setLeftView('mailbox');
                  setSelectedMailbox('all');
                  setSelectedFolder('inbox');
                }}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  leftView === 'mailbox' && selectedMailbox === 'all' && selectedFolder === 'inbox'
                    ? 'bg-[#111827] text-white'
                    : 'text-slate-700 hover:bg-slate-200/70'
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <Inbox className="w-3.5 h-3.5 shrink-0 text-[#00C2C7]" />
                  <span>Unified Inbox</span>
                </span>
                <span className="tabular-nums text-[11px] opacity-80">{folderCounts.inbox || 0}</span>
              </button>

              {mailboxes.map((mb) => {
                const counts = mailboxCounts[mb.slug] || { total: 0, unread: 0 };
                const active = leftView === 'mailbox' && selectedMailbox === mb.slug;
                return (
                  <button
                    key={mb.id}
                    type="button"
                    onClick={() => {
                      setLeftView('mailbox');
                      setSelectedMailbox(mb.slug);
                      setSelectedFolder('inbox');
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                      active ? 'bg-[#111827] text-white font-medium' : 'text-slate-700 hover:bg-slate-200/70'
                    }`}
                  >
                    <div className="text-left min-w-0">
                      <div className="truncate font-medium">
                        {mb.slug === 'corporate-admin' ? 'Administration Inbox' : 'Client Services Inbox'}
                      </div>
                      <div className={`text-[10px] truncate ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                        {mb.emailAddress}
                      </div>
                    </div>
                    {counts.unread > 0 && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#00C2C7] text-[#111827] text-[10px] font-bold tabular-nums">
                        {counts.unread}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Folders */}
          <div>
            <div className="px-2 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Mail Folders
            </div>
            <div className="space-y-0.5">
              {folderNavItems.map((item) => {
                const Icon = item.icon;
                const active = leftView === 'mailbox' && selectedFolder === item.key;
                const count = folderCounts[item.key] || 0;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setLeftView('mailbox');
                      setSelectedFolder(item.key);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                      active ? 'bg-slate-800 text-white font-medium' : 'text-slate-700 hover:bg-slate-200/70'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Icon className="w-3.5 h-3.5 shrink-0 opacity-80" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {count > 0 && <span className="tabular-nums text-[11px] opacity-75">{count}</span>}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setLeftView('drafts')}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                  leftView === 'drafts' ? 'bg-slate-800 text-white font-medium' : 'text-slate-700 hover:bg-slate-200/70'
                }`}
              >
                <span className="flex items-center gap-2">
                  <FileText className="w-3.5 h-3.5 shrink-0 opacity-80" />
                  <span>Drafts</span>
                </span>
                {drafts.length > 0 && <span className="tabular-nums text-[11px] opacity-75">{drafts.length}</span>}
              </button>
            </div>
          </div>

          {/* Enterprise Tools */}
          <div className="pt-2 border-t border-slate-200">
            <div className="px-2 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Enterprise Tools
            </div>
            <div className="space-y-0.5">
              {[
                { key: 'templates' as LeftView, label: `Templates (${templates.length})`, icon: FileText },
                { key: 'signatures' as LeftView, label: 'Corporate Signatures', icon: Signature },
                { key: 'ai_assistant' as LeftView, label: 'AI Email Assistant', icon: Bot },
                { key: 'reports' as LeftView, label: 'Delivery & Analytics', icon: BarChart3 },
                { key: 'settings' as LeftView, label: 'Mailbox Settings', icon: Settings },
                { key: 'audit' as LeftView, label: 'Communication Audit', icon: Shield },
              ].map((tool) => {
                const Icon = tool.icon;
                const active = leftView === tool.key;
                return (
                  <button
                    key={tool.key}
                    type="button"
                    onClick={() => setLeftView(tool.key)}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                      active ? 'bg-[#111827] text-white font-medium' : 'text-slate-700 hover:bg-slate-200/70'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0 text-[#00C2C7]" />
                    <span className="truncate">{tool.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* CENTER + RIGHT AREA */}
        <div className="min-w-0 bg-white flex flex-col">
          {/* VIEW 1: 3-PANE MAILBOX (MESSAGE LIST + READING PANEL) */}
          {leftView === 'mailbox' && (
            <div className="grid grid-cols-1 xl:grid-cols-[360px_1fr] flex-1 min-h-[700px]">
              {/* MIDDLE PANEL — Message Thread List */}
              <div className="border-b xl:border-b-0 xl:border-r border-slate-200 flex flex-col">
                <div className="p-3 border-b border-slate-200 space-y-2 bg-slate-50/60">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search subject, sender, code..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-[#00C2C7]"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={workflowFilter}
                      onChange={(e) => setWorkflowFilter(e.target.value)}
                      className="flex-1 text-[11px] px-2 py-1 bg-white border border-slate-200 rounded text-slate-700"
                    >
                      <option value="all">All Workflow Stages</option>
                      {WORKFLOW_STAGES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as any)}
                      className="text-[11px] px-2 py-1 bg-white border border-slate-200 rounded text-slate-700"
                    >
                      <option value="newest">Newest</option>
                      <option value="oldest">Oldest</option>
                      <option value="unread_first">Unread First</option>
                      <option value="priority">Priority</option>
                    </select>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                  {loadingList ? (
                    <div className="p-8 text-center text-xs text-slate-500">Loading correspondence...</div>
                  ) : threads.length === 0 ? (
                    <div className="p-8 text-center space-y-2">
                      <Mail className="w-7 h-7 text-slate-300 mx-auto" />
                      <div className="text-xs font-medium text-slate-700">No correspondence in this folder</div>
                      <p className="text-[11px] text-slate-500">
                        Inbound emails routed through the verified mail webhook and outbound corporate emails appear here.
                      </p>
                    </div>
                  ) : (
                    threads.map((t) => {
                      const active = selectedThreadId === t.id;
                      const isUnread = t.unreadCount > 0;
                      return (
                        <div
                          key={t.id}
                          onClick={() => {
                            setSelectedThreadId(t.id);
                            void loadThreadDetail(t.id);
                          }}
                          className={`p-3 cursor-pointer transition-colors ${
                            active ? 'bg-cyan-50/70 border-l-2 border-l-[#00C2C7]' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {isUnread && <span className="w-2 h-2 rounded-full bg-[#00C2C7] shrink-0" />}
                              <span className={`text-xs truncate ${isUnread ? 'font-bold text-slate-900' : 'font-medium text-slate-800'}`}>
                                {t.primaryParticipantName || t.primaryParticipantEmail}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void runThreadFlag(t.id, 'star', { starred: !t.isStarred });
                                }}
                                className="p-0.5 text-slate-400 hover:text-amber-500 cursor-pointer"
                                title="Toggle star"
                              >
                                <Star className={`w-3.5 h-3.5 ${t.isStarred ? 'fill-amber-400 text-amber-500' : ''}`} />
                              </button>
                              <span className="text-[10px] text-slate-400 tabular-nums">{formatShortTime(t.lastMessageAt)}</span>
                            </div>
                          </div>
                          <div className={`mt-0.5 text-xs truncate ${isUnread ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>
                            {t.subject}
                          </div>
                          <div className="mt-1 text-[11px] text-slate-500 line-clamp-2">{t.lastMessagePreview || 'No preview'}</div>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                              {t.mailboxSlug === 'corporate-admin' ? 'admin@' : 'contact@'}
                            </span>
                            <span className="px-1.5 py-0.5 rounded border border-slate-200 text-slate-600">
                              {t.workflowState}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded border ${
                                DELIVERY_STATUS_STYLE[t.lastDeliveryStatus] || 'text-slate-600 bg-slate-50 border-slate-200'
                              }`}
                            >
                              {t.lastDeliveryStatus}
                            </span>
                            {t.messageCount > 1 && <span className="text-slate-400 tabular-nums">{t.messageCount} msgs</span>}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* RIGHT PANEL — Reading, Workflow, Notes & AI Actions */}
              <div className="flex flex-col min-w-0 bg-white">
                {loadingDetail ? (
                  <div className="p-10 text-center text-xs text-slate-500">Loading thread conversation...</div>
                ) : !threadDetail ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-10 text-center text-slate-500">
                    <MailOpen className="w-10 h-10 text-slate-300 mb-3" />
                    <div className="text-sm font-semibold text-slate-700">Select a conversation to inspect</div>
                    <p className="text-xs text-slate-500 mt-1 max-w-sm">
                      View sanitized correspondence, full RFC thread history, attachments, delivery proofs, internal staff notes, and AI-assisted drafting tools.
                    </p>
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col overflow-y-auto">
                    {/* Thread Action Header */}
                    <div className="p-4 border-b border-slate-200 space-y-3 bg-slate-50/40">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-[11px] text-slate-500">
                            <span className="font-mono font-semibold text-slate-700">{threadDetail.thread.threadCode}</span>
                            <span>·</span>
                            <span>{threadDetail.thread.mailboxEmail}</span>
                            {threadDetail.thread.aiClassification && (
                              <>
                                <span>·</span>
                                <span className="text-[#0E7490] font-medium">{threadDetail.thread.aiClassification}</span>
                              </>
                            )}
                          </div>
                          <h3 className="text-base font-bold text-slate-900 mt-0.5 break-words">{threadDetail.thread.subject}</h3>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {canSendAny && (
                            <>
                              <button
                                type="button"
                                onClick={() => openComposer({ mode: 'reply', thread: threadDetail.thread, messages: threadDetail.messages })}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#111827] hover:bg-slate-800 text-white text-xs font-medium cursor-pointer"
                              >
                                <Reply className="w-3.5 h-3.5" /> Reply
                              </button>
                              <button
                                type="button"
                                onClick={() => openComposer({ mode: 'reply_all', thread: threadDetail.thread, messages: threadDetail.messages })}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-medium cursor-pointer"
                              >
                                <ReplyAll className="w-3.5 h-3.5" /> Reply All
                              </button>
                              <button
                                type="button"
                                onClick={() => openComposer({ mode: 'forward', thread: threadDetail.thread, messages: threadDetail.messages })}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-medium cursor-pointer"
                              >
                                <Forward className="w-3.5 h-3.5" /> Forward
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => void runThreadFlag(threadDetail.thread.id, 'read', { unread: true })}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                            title="Mark unread"
                          >
                            <Mail className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void runThreadFlag(threadDetail.thread.id, 'archive')}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                            title="Archive"
                          >
                            <Archive className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void runThreadFlag(threadDetail.thread.id, 'trash')}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 text-rose-600 cursor-pointer"
                            title="Move to Trash"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Workflow, Assignment & Business Entity Actions */}
                      <div className="flex flex-wrap items-center gap-2 text-xs pt-1">
                        <select
                          value={threadDetail.thread.workflowState}
                          onChange={async (e) => {
                            const res = await adminFetch(
                              `/api/admin/communications/threads/${encodeURIComponent(threadDetail.thread.id)}/workflow`,
                              { method: 'PATCH', body: JSON.stringify({ workflowState: e.target.value }) }
                            );
                            if (res.ok) {
                              onNotify(`Workflow updated to ${e.target.value}`);
                              await loadThreadDetail(threadDetail.thread.id);
                              await loadThreads();
                            }
                          }}
                          className="px-2 py-1 rounded border border-slate-200 bg-white text-xs text-slate-800"
                        >
                          {WORKFLOW_STAGES.map((st) => (
                            <option key={st} value={st}>
                              Stage: {st}
                            </option>
                          ))}
                        </select>

                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            value={assignEmail}
                            onChange={(e) => setAssignEmail(e.target.value)}
                            placeholder="Assign staff email..."
                            className="px-2 py-1 rounded border border-slate-200 text-xs w-44"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await adminFetch(
                                `/api/admin/communications/messages/${encodeURIComponent(threadDetail.thread.id)}/assign`,
                                { method: 'POST', body: JSON.stringify({ assignedTo: assignEmail }) }
                              );
                              if (res.ok) {
                                onNotify('Thread assigned.');
                                await loadThreadDetail(threadDetail.thread.id);
                              }
                            }}
                            className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                          >
                            Assign
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={handleCreateLead}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 text-xs text-slate-700 cursor-pointer"
                        >
                          <UserPlus className="w-3 h-3" /> {threadDetail.thread.linkedLeadId ? 'Lead Linked' : 'Create CRM Lead'}
                        </button>
                        <button
                          type="button"
                          onClick={handleCreateTicket}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 text-xs text-slate-700 cursor-pointer"
                        >
                          <FileText className="w-3 h-3" /> {threadDetail.thread.linkedTicketId ? 'Ticket Linked' : 'Create Support Ticket'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowLinkForm((v) => !v)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 text-xs text-slate-700 cursor-pointer"
                        >
                          <Link2 className="w-3 h-3" /> Link Record
                        </button>
                        <button
                          type="button"
                          onClick={() => setViewPlainText((v) => !v)}
                          className="ml-auto text-[11px] text-slate-500 hover:text-slate-800 underline cursor-pointer"
                        >
                          {viewPlainText ? 'Show Sanitized HTML' : 'Show Plain Text'}
                        </button>
                      </div>

                      {showLinkForm && (
                        <div className="p-3 bg-white border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
                          <input
                            value={linkClientId}
                            onChange={(e) => setLinkClientId(e.target.value)}
                            placeholder="Client ID"
                            className="px-2 py-1 border border-slate-200 rounded"
                          />
                          <input
                            value={linkProjectId}
                            onChange={(e) => setLinkProjectId(e.target.value)}
                            placeholder="Project ID"
                            className="px-2 py-1 border border-slate-200 rounded"
                          />
                          <input
                            value={linkOrderId}
                            onChange={(e) => setLinkOrderId(e.target.value)}
                            placeholder="Order ID"
                            className="px-2 py-1 border border-slate-200 rounded"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await adminFetch(
                                `/api/admin/communications/threads/${encodeURIComponent(threadDetail.thread.id)}/link`,
                                {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    linkedClientId: linkClientId || null,
                                    linkedProjectId: linkProjectId || null,
                                    linkedOrderId: linkOrderId || null,
                                  }),
                                }
                              );
                              if (res.ok) {
                                onNotify('Business entity links saved.');
                                setShowLinkForm(false);
                                await loadThreadDetail(threadDetail.thread.id);
                              }
                            }}
                            className="px-2.5 py-1 rounded bg-[#111827] text-white font-medium cursor-pointer"
                          >
                            Save Links
                          </button>
                        </div>
                      )}

                      {/* 43-Agent AI Assistant Toolbar */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/80">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 mr-1">
                          <Sparkles className="w-3.5 h-3.5 text-[#00C2C7]" /> AI Workforce:
                        </span>
                        {[
                          { key: 'summarize' as const, label: 'AI Summarize' },
                          { key: 'draft_reply' as const, label: 'AI Draft Reply' },
                          { key: 'classify' as const, label: 'Classify & Route' },
                          { key: 'extract_actions' as const, label: 'Extract Actions' },
                          { key: 'detect_risk' as const, label: 'Risk Check' },
                        ].map((btn) => (
                          <button
                            key={btn.key}
                            type="button"
                            disabled={aiBusy}
                            onClick={() => void runAiOnThread(btn.key)}
                            className="px-2.5 py-1 rounded border border-cyan-200 bg-cyan-50/70 hover:bg-cyan-100 text-[#0E7490] text-[11px] font-medium disabled:opacity-50 cursor-pointer"
                          >
                            {btn.label}
                          </button>
                        ))}
                      </div>

                      {aiPanelResult && (
                        <div className="p-3 rounded-lg bg-slate-900 text-slate-100 text-xs space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-[#00C2C7]">{aiPanelResult.agent}</span>
                            <span className="text-[10px] text-slate-400">
                              {aiPanelResult.mode} · Human Approval Required Before Dispatch
                            </span>
                          </div>
                          {aiPanelResult.output.summary && <p className="text-slate-200">{aiPanelResult.output.summary}</p>}
                          {aiPanelResult.output.classification && (
                            <div className="text-[11px] text-slate-300">
                              Classification: <strong>{aiPanelResult.output.classification}</strong> · Risk:{' '}
                              <strong>{aiPanelResult.output.riskLevel || 'low'}</strong>
                            </div>
                          )}
                          {Array.isArray(aiPanelResult.output.actionItems) && (
                            <ul className="list-disc pl-4 space-y-0.5 text-slate-200">
                              {aiPanelResult.output.actionItems.map((item: string, idx: number) => (
                                <li key={idx}>{item}</li>
                              ))}
                            </ul>
                          )}
                          {aiPanelResult.output.draftHtml && (
                            <div className="pt-2 border-t border-slate-700 flex items-center justify-between gap-2">
                              <span className="text-[11px] text-slate-300">Draft prepared — requires human review before sending.</span>
                              <button
                                type="button"
                                onClick={() =>
                                  openComposer({
                                    mode: 'reply',
                                    thread: threadDetail.thread,
                                    messages: threadDetail.messages,
                                    prefillSubject: aiPanelResult.output.draftSubject,
                                    prefillHtml: aiPanelResult.output.draftHtml,
                                  })
                                }
                                className="px-2.5 py-1 rounded bg-[#00C2C7] text-[#111827] font-semibold text-[11px] cursor-pointer"
                              >
                                Open in Reply Composer
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Chronological Conversation History */}
                    <div className="p-4 space-y-4">
                      {threadDetail.messages.map((msg) => (
                        <div
                          key={msg.id}
                          className={`border rounded-lg overflow-hidden ${
                            msg.isQuarantined
                              ? 'border-rose-300 bg-rose-50/40'
                              : msg.direction === 'outbound'
                              ? 'border-cyan-200/80 bg-cyan-50/20'
                              : 'border-slate-200 bg-white'
                          }`}
                        >
                          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div>
                              <span className="font-semibold text-slate-900">{msg.fromName || msg.fromEmail}</span>{' '}
                              <span className="text-slate-500">&lt;{msg.fromEmail}&gt;</span>
                              <div className="text-[11px] text-slate-500">
                                To: {msg.toRecipients.join(', ')}
                                {msg.ccRecipients.length > 0 && ` · CC: ${msg.ccRecipients.join(', ')}`}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                                  DELIVERY_STATUS_STYLE[msg.deliveryStatus] || 'bg-slate-100 text-slate-700 border-slate-200'
                                }`}
                              >
                                {msg.direction.toUpperCase()} · {msg.deliveryStatus}
                              </span>
                              <span className="text-[11px] text-slate-400 tabular-nums">{formatShortTime(msg.createdAt)}</span>
                              {msg.direction === 'outbound' && (msg.deliveryStatus === 'FAILED' || msg.deliveryStatus === 'BOUNCED') && (
                                <button
                                  type="button"
                                  onClick={() => void handleRetryMessage(msg.id)}
                                  className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-semibold cursor-pointer"
                                >
                                  Retry Delivery
                                </button>
                              )}
                            </div>
                          </div>

                          {msg.isQuarantined && (
                            <div className="px-4 py-2 bg-rose-100 text-rose-900 text-xs flex items-center gap-2">
                              <ShieldAlert className="w-4 h-4 shrink-0" />
                              <span>Quarantined: {msg.quarantineReason}</span>
                            </div>
                          )}

                          <div className="p-4 text-sm text-slate-800 leading-relaxed">
                            {viewPlainText || !msg.sanitizedHtml ? (
                              <pre className="whitespace-pre-wrap font-sans text-xs text-slate-800">{msg.textBody || '(Empty body)'}</pre>
                            ) : (
                              <div
                                className="prose prose-sm max-w-none text-slate-800"
                                dangerouslySetInnerHTML={{ __html: msg.sanitizedHtml }}
                              />
                            )}
                          </div>

                          {msg.lastError && (
                            <div className="px-4 py-2 bg-rose-50 border-t border-rose-200 text-[11px] text-rose-700">
                              Transport detail: {msg.lastError}
                            </div>
                          )}
                        </div>
                      ))}

                      {/* Attachments */}
                      {threadDetail.attachments.length > 0 && (
                        <div className="border border-slate-200 rounded-lg p-3 space-y-2">
                          <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                            <Paperclip className="w-3.5 h-3.5" /> Attachments ({threadDetail.attachments.length})
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {threadDetail.attachments.map((att) => (
                              <div key={att.id} className="flex items-center justify-between p-2 rounded border border-slate-200 text-xs">
                                <div className="min-w-0">
                                  <div className="font-medium text-slate-800 truncate">{att.filename}</div>
                                  <div className="text-[10px] text-slate-500">
                                    {(att.sizeBytes / 1024).toFixed(1)} KB · {att.scanStatus} · SHA256 {att.checksumSha256.slice(0, 10)}
                                  </div>
                                </div>
                                {att.scanStatus === 'clean' && (
                                  <a
                                    href={apiUrl(`/api/admin/communications/attachments/${encodeURIComponent(att.id)}/download`)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 text-slate-700 text-[11px]"
                                  >
                                    Download
                                  </a>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Private Internal Notes (Never Sent Externally) */}
                      <div className="border border-amber-200 bg-amber-50/40 rounded-lg p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-amber-900">
                            Private Internal Staff Notes ({threadDetail.internalNotes.length})
                          </span>
                          <span className="text-[10px] text-amber-800">Strictly internal — excluded from outbound emails</span>
                        </div>
                        {threadDetail.internalNotes.map((n) => (
                          <div key={n.id} className="p-2.5 rounded bg-white border border-amber-200/80 text-xs">
                            <div className="flex items-center justify-between text-[10px] text-slate-500 mb-1">
                              <span className="font-semibold text-slate-700">{n.authorName || n.authorEmail}</span>
                              <span>{formatShortTime(n.createdAt)}</span>
                            </div>
                            <p className="text-slate-800 whitespace-pre-wrap">{n.body}</p>
                          </div>
                        ))}
                        <form onSubmit={handleAddInternalNote} className="flex gap-2">
                          <input
                            type="text"
                            value={noteText}
                            onChange={(e) => setNoteText(e.target.value)}
                            placeholder="Add private internal note for team collaboration..."
                            className="flex-1 px-3 py-1.5 text-xs bg-white border border-amber-200 rounded-lg focus:outline-none focus:border-amber-400"
                          />
                          <button
                            type="submit"
                            className="px-3 py-1.5 rounded-lg bg-amber-800 hover:bg-amber-900 text-white text-xs font-medium cursor-pointer"
                          >
                            Save Note
                          </button>
                        </form>
                      </div>

                      {/* Delivery History */}
                      {threadDetail.deliveryEvents.length > 0 && (
                        <div className="border border-slate-200 rounded-lg p-3 space-y-2">
                          <div className="text-xs font-semibold text-slate-800">Provider Delivery History</div>
                          <div className="space-y-1">
                            {threadDetail.deliveryEvents.map((ev) => (
                              <div key={ev.id} className="flex items-center justify-between text-[11px] py-1 border-b border-slate-100 last:border-0">
                                <span className="font-mono text-slate-700">{ev.eventType}</span>
                                <span className="text-slate-500">{ev.recipientEmail}</span>
                                <span className="font-semibold text-slate-800">{ev.mappedStatus}</span>
                                <span className="text-slate-400 tabular-nums">{formatShortTime(ev.occurredAt)}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* VIEW 2: DRAFTS */}
          {leftView === 'drafts' && (
            <div className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Saved PostgreSQL Drafts ({drafts.length})</h3>
                  <p className="text-xs text-slate-500">Auto-saved and manually saved corporate drafts ready for review and dispatch.</p>
                </div>
                {canSendAny && (
                  <button
                    type="button"
                    onClick={() => openComposer({ mode: 'compose' })}
                    className="px-3 py-1.5 rounded-lg bg-[#111827] text-white text-xs font-semibold cursor-pointer"
                  >
                    New Draft
                  </button>
                )}
              </div>
              {drafts.length === 0 ? (
                <div className="p-8 border border-dashed border-slate-200 rounded-lg text-center text-xs text-slate-500">
                  No saved drafts. Click Compose Email and save a draft to store it in PostgreSQL.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                  {drafts.map((d) => (
                    <div key={d.id} className="p-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">{d.subject || '(No Subject)'}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          To: {d.toRecipients.join(', ') || '(No recipient)'} · Updated {formatShortTime(d.updatedAt)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openComposer({ draft: d })}
                          className="px-2.5 py-1 rounded bg-[#111827] text-white text-xs font-medium cursor-pointer"
                        >
                          Resume
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await adminFetch(`/api/admin/communications/drafts/${encodeURIComponent(d.id)}`, { method: 'DELETE' });
                            void loadDrafts();
                          }}
                          className="p-1.5 rounded border border-slate-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* VIEW 3: 37-TEMPLATE VERSION-CONTROLLED LIBRARY */}
          {leftView === 'templates' && (
            <div className="grid grid-cols-1 xl:grid-cols-[380px_1fr] flex-1 min-h-[700px]">
              <div className="border-r border-slate-200 p-4 space-y-3 overflow-y-auto">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Corporate Email Template Library ({templates.length})</h3>
                  <p className="text-[11px] text-slate-500">Version-controlled templates enforcing mandatory corporate branding.</p>
                </div>
                <div className="flex gap-2">
                  <input
                    value={templateSearch}
                    onChange={(e) => setTemplateSearch(e.target.value)}
                    placeholder="Filter templates..."
                    className="flex-1 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                  <select
                    value={templateCategory}
                    onChange={(e) => setTemplateCategory(e.target.value)}
                    className="px-2 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="all">All Categories</option>
                    {templateCategories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                  {filteredTemplates.map((tpl) => (
                    <div
                      key={tpl.id}
                      onClick={() => void handlePreviewTemplate(tpl)}
                      className={`p-3 cursor-pointer transition-colors ${
                        selectedTemplate?.id === tpl.id ? 'bg-cyan-50/80' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 truncate">{tpl.name}</span>
                        <span className="text-[10px] font-mono text-slate-500">v{tpl.version}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 truncate">{tpl.subjectTemplate}</div>
                      <div className="mt-1 flex items-center gap-1.5 text-[10px]">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{tpl.category}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded ${
                            tpl.status === 'APPROVED' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {tpl.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-5 overflow-y-auto space-y-4">
                {!selectedTemplate ? (
                  <div className="p-10 text-center text-xs text-slate-500">
                    Select any of the {templates.length} corporate templates to preview its branded HTML/plain-text output, edit revisions, or insert into the Composer.
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                      <div>
                        <div className="text-xs font-mono text-slate-500">{selectedTemplate.templateKey} · v{selectedTemplate.version}</div>
                        <h4 className="text-base font-bold text-slate-900">{selectedTemplate.name}</h4>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {canSendAny && (
                          <button
                            type="button"
                            onClick={() =>
                              openComposer({
                                mode: 'compose',
                                prefillMailbox: selectedTemplate.defaultMailboxSlug,
                                prefillSubject: selectedTemplate.subjectTemplate,
                                prefillHtml: selectedTemplate.bodyHtmlTemplate,
                              })
                            }
                            className="px-3 py-1.5 rounded-lg bg-[#00C2C7] text-[#111827] text-xs font-semibold cursor-pointer"
                          >
                            Use in Composer
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setEditingTemplate({
                              name: selectedTemplate.name,
                              subject: selectedTemplate.subjectTemplate,
                              bodyHtml: selectedTemplate.bodyHtmlTemplate,
                              changeNote: '',
                            })
                          }
                          className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 cursor-pointer"
                        >
                          Edit Revision
                        </button>
                        {selectedTemplate.status !== 'APPROVED' && (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await adminFetch(
                                `/api/admin/communications/templates/${encodeURIComponent(selectedTemplate.id)}/approve`,
                                { method: 'POST' }
                              );
                              if (res.ok) {
                                onNotify('Template approved.');
                                await loadTemplates();
                                await handlePreviewTemplate(res.data.template);
                              } else {
                                onNotify(res.data?.error || 'Template approval failed.');
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                          >
                            Approve Version
                          </button>
                        )}
                      </div>
                    </div>

                    {editingTemplate && (
                      <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 space-y-3 text-xs">
                        <div className="font-semibold text-slate-800">Edit Template (creates new Draft version)</div>
                        <input
                          value={editingTemplate.subject}
                          onChange={(e) => setEditingTemplate({ ...editingTemplate, subject: e.target.value })}
                          className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded"
                          placeholder="Subject template"
                        />
                        <textarea
                          rows={5}
                          value={editingTemplate.bodyHtml}
                          onChange={(e) => setEditingTemplate({ ...editingTemplate, bodyHtml: e.target.value })}
                          className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded font-mono text-[11px]"
                        />
                        <input
                          value={editingTemplate.changeNote}
                          onChange={(e) => setEditingTemplate({ ...editingTemplate, changeNote: e.target.value })}
                          className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded"
                          placeholder="Revision change note"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await adminFetch(
                                `/api/admin/communications/templates/${encodeURIComponent(selectedTemplate.id)}`,
                                {
                                  method: 'PATCH',
                                  body: JSON.stringify({
                                    name: editingTemplate.name,
                                    subjectTemplate: editingTemplate.subject,
                                    bodyHtmlTemplate: editingTemplate.bodyHtml,
                                    changeNote: editingTemplate.changeNote || 'Admin update',
                                  }),
                                }
                              );
                              if (res.ok) {
                                onNotify(`Saved version ${res.data.template.version} (Draft).`);
                                setEditingTemplate(null);
                                await loadTemplates();
                                await handlePreviewTemplate(res.data.template);
                              } else {
                                onNotify(res.data?.error || 'Could not update template.');
                              }
                            }}
                            className="px-3 py-1.5 rounded bg-[#111827] text-white font-semibold cursor-pointer"
                          >
                            Save New Revision
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTemplate(null)}
                            className="px-3 py-1.5 rounded border border-slate-200 text-slate-600 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {templatePreview && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="text-xs text-slate-600">
                            Rendered Subject: <strong className="text-slate-900">{templatePreview.subject}</strong>
                          </div>
                          <div className="flex gap-1">
                            <button
                              type="button"
                              onClick={() => setTemplatePreviewTab('html')}
                              className={`px-2.5 py-1 rounded text-xs cursor-pointer ${
                                templatePreviewTab === 'html' ? 'bg-[#111827] text-white' : 'border border-slate-200 text-slate-600'
                              }`}
                            >
                              Branded HTML
                            </button>
                            <button
                              type="button"
                              onClick={() => setTemplatePreviewTab('text')}
                              className={`px-2.5 py-1 rounded text-xs cursor-pointer ${
                                templatePreviewTab === 'text' ? 'bg-[#111827] text-white' : 'border border-slate-200 text-slate-600'
                              }`}
                            >
                              Plain Text
                            </button>
                          </div>
                        </div>
                        {templatePreviewTab === 'html' ? (
                          <iframe
                            title="Corporate Branded Email Preview"
                            sandbox=""
                            srcDoc={templatePreview.brandedHtml}
                            className="w-full h-[480px] border border-slate-200 rounded-lg bg-[#F3F4F6]"
                          />
                        ) : (
                          <pre className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs whitespace-pre-wrap font-mono text-slate-800">
                            {templatePreview.plainText}
                          </pre>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* VIEW 4: CORPORATE SIGNATURES */}
          {leftView === 'signatures' && (
            <div className="p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Authorized Mailbox Corporate Signatures</h3>
                <p className="text-xs text-slate-500">
                  Corporate logo header, DTI business registration, office address, and legal confidentiality footer remain locked by the centralized email gateway.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {signatures.map((sig) => (
                  <div key={sig.id} className="border border-slate-200 rounded-lg p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">{sig.mailboxEmail}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-600">Branding Locked</span>
                    </div>
                    <div className="text-xs text-slate-700 space-y-1">
                      <div>
                        <span className="text-slate-500">Sign-Off:</span> <strong>{sig.signOffName}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Department:</span> {sig.departmentTitle}
                      </div>
                    </div>
                    <pre className="p-2.5 rounded bg-slate-50 border border-slate-200 text-[11px] whitespace-pre-wrap text-slate-700">
                      {sig.signatureText}
                    </pre>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* VIEW 5: STANDALONE 43-AGENT AI EMAIL ASSISTANT */}
          {leftView === 'ai_assistant' && (
            <div className="p-5 space-y-4 max-w-3xl">
              <div>
                <h3 className="text-sm font-bold text-slate-900">AI Email Assistant (43-Agent Workforce Integration)</h3>
                <p className="text-xs text-slate-500">
                  Draft, refine, classify, translate, or risk-check corporate correspondence. AI never sends emails autonomously; human administrator review is strictly enforced.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Assistant Task</label>
                  <select
                    value={aiToolAction}
                    onChange={(e) => setAiToolAction(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="draft_reply">Draft Corporate Response</option>
                    <option value="improve_grammar">Improve Grammar & Clarity</option>
                    <option value="make_formal">Make Executive Formal</option>
                    <option value="make_concise">Make Concise</option>
                    <option value="prepare_quote_draft">Prepare Proposal / Quote Draft</option>
                    <option value="suggest_service">Suggest OPHIREUM Service</option>
                    <option value="classify">Classify & Route Inquiry</option>
                    <option value="detect_risk">Detect Security / Legal Risk</option>
                    <option value="extract_actions">Extract Action Items & Deadlines</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tone</label>
                  <input
                    value={aiToolTone}
                    onChange={(e) => setAiToolTone(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div className="text-xs">
                <label className="block font-semibold text-slate-700 mb-1">Subject / Context</label>
                <input
                  value={aiToolSubject}
                  onChange={(e) => setAiToolSubject(e.target.value)}
                  placeholder="e.g., Enterprise Video Production Proposal"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>
              <div className="text-xs">
                <label className="block font-semibold text-slate-700 mb-1">Source Message or Notes</label>
                <textarea
                  rows={5}
                  value={aiToolContent}
                  onChange={(e) => setAiToolContent(e.target.value)}
                  placeholder="Paste inbound client message or key bullet points..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>
              <button
                type="button"
                disabled={aiBusy}
                onClick={async () => {
                  setAiBusy(true);
                  try {
                    const res = await adminFetch('/api/admin/communications/ai/draft', {
                      method: 'POST',
                      body: JSON.stringify({
                        actionType: aiToolAction,
                        subject: aiToolSubject,
                        content: aiToolContent,
                        tone: aiToolTone,
                      }),
                    });
                    if (res.ok) setAiToolOutput(res.data);
                    else onNotify(res.data?.error || 'AI request failed.');
                  } finally {
                    setAiBusy(false);
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#111827] hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#00C2C7]" />
                <span>{aiBusy ? 'Running Workforce Agent...' : 'Run AI Communication Agent'}</span>
              </button>

              {aiToolOutput && (
                <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">
                      {aiToolOutput.agent?.code} — {aiToolOutput.agent?.name}
                    </span>
                    <span className="text-[11px] text-slate-500">{aiToolOutput.executionMode}</span>
                  </div>
                  <pre className="p-3 bg-white border border-slate-200 rounded text-[11px] whitespace-pre-wrap">
                    {JSON.stringify(aiToolOutput.result, null, 2)}
                  </pre>
                  {aiToolOutput.result?.draftHtml && canSendAny && (
                    <button
                      type="button"
                      onClick={() =>
                        openComposer({
                          mode: 'compose',
                          prefillSubject: aiToolOutput.result.draftSubject || aiToolSubject,
                          prefillHtml: aiToolOutput.result.draftHtml,
                        })
                      }
                      className="px-3 py-1.5 rounded bg-[#00C2C7] text-[#111827] font-semibold cursor-pointer"
                    >
                      Transfer to Branded Composer
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* VIEW 6: DELIVERY REPORTS & REAL-DATA ANALYTICS */}
          {leftView === 'reports' && (
            <div className="p-5 space-y-5 overflow-y-auto">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Communications Analytics & Delivery Reports</h3>
                  <p className="text-xs text-slate-500">Real database-backed delivery telemetry across authorized corporate mailboxes.</p>
                </div>
                <a
                  href={apiUrl('/api/admin/communications/analytics/export.csv')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111827] text-white text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5 text-[#00C2C7]" /> Export CSV
                </a>
              </div>

              {analyticsData && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      { label: 'Total Threads', value: analyticsData.totalThreads },
                      { label: 'Inbound / Outbound', value: `${analyticsData.inboundCount} / ${analyticsData.outboundCount}` },
                      { label: 'Delivery Success', value: `${analyticsData.deliveryMetrics?.deliverySuccessRatePct ?? 0}%` },
                      { label: 'Suppressed Addresses', value: analyticsData.suppressionCount },
                    ].map((card) => (
                      <div key={card.label} className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/60">
                        <div className="text-[11px] text-slate-500">{card.label}</div>
                        <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">{card.value}</div>
                      </div>
                    ))}
                  </div>

                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-800">
                      Mailbox Volume Summary
                    </div>
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50/70 text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-4 py-2">Mailbox</th>
                          <th className="px-4 py-2">Inbound</th>
                          <th className="px-4 py-2">Outbound</th>
                          <th className="px-4 py-2">Unread</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(analyticsData.byMailbox || []).map((mb: any) => (
                          <tr key={mb.emailAddress}>
                            <td className="px-4 py-2 font-medium text-slate-800">{mb.emailAddress}</td>
                            <td className="px-4 py-2 tabular-nums">{mb.inbound}</td>
                            <td className="px-4 py-2 tabular-nums">{mb.outbound}</td>
                            <td className="px-4 py-2 tabular-nums">{mb.unread}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-800">
                  Recent Provider Delivery Events ({deliveryEvents.length})
                </div>
                <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                  {deliveryEvents.length === 0 ? (
                    <div className="p-4 text-xs text-slate-500">No delivery events recorded yet.</div>
                  ) : (
                    deliveryEvents.map((ev) => (
                      <div key={ev.id} className="px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-mono text-slate-700">{ev.eventType}</span>
                        <span className="text-slate-600">{ev.recipientEmail || '—'}</span>
                        <span className="font-semibold text-slate-900">{ev.mappedStatus}</span>
                        <span className="text-slate-400 tabular-nums">{formatShortTime(ev.occurredAt)}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {outboxOverview?.records && outboxOverview.records.length > 0 && (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-800">
                    Transactional System Outbox ({outboxOverview.records.length})
                  </div>
                  <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
                    {outboxOverview.records.slice(0, 20).map((rec: any) => (
                      <div key={rec.id} className="px-4 py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium text-slate-800 truncate">{rec.subject}</div>
                          <div className="text-[11px] text-slate-500 truncate">{rec.recipientEmail} · {rec.status}</div>
                        </div>
                        {onRetryOutbox && (rec.status === 'failed' || rec.status === 'retry_scheduled' || rec.status === 'dead_letter') && (
                          <button
                            type="button"
                            onClick={() => void onRetryOutbox(rec.id)}
                            className="px-2.5 py-1 rounded bg-[#111827] text-white text-[11px] cursor-pointer"
                          >
                            Retry
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* VIEW 7: MAILBOX SETTINGS & SUPPRESSION LIST */}
          {leftView === 'settings' && (
            <div className="p-5 space-y-5 overflow-y-auto">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Mailbox Governance, Auto-Reply & Suppression Controls</h3>
                <p className="text-xs text-slate-500">
                  Automatic replies remain strictly disabled by default until explicitly authorized both at environment level and per mailbox.
                </p>
              </div>

              {settingsData && (
                <>
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <span className="text-slate-500 block">Mail Transport</span>
                      <strong>{settingsData.environmentFlags?.providerConfigured ? 'Configured' : 'Unconfigured'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Global Auto-Reply Gate</span>
                      <strong>{settingsData.environmentFlags?.globalAutoReplyEnvEnabled ? 'Enabled' : 'Disabled (Safe Default)'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Max Attachment Size</span>
                      <strong>{Math.round((settingsData.environmentFlags?.maxAttachmentBytes || 10485760) / (1024 * 1024))} MB</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Max Retry Attempts</span>
                      <strong>{settingsData.environmentFlags?.maxRetryAttempts ?? 5}</strong>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {(settingsData.mailboxes || []).map((mb: MailboxItem) => {
                      const rule = (settingsData.autoReplyRules || []).find((r: any) => r.mailboxId === mb.id);
                      return (
                        <div key={mb.id} className="p-4 border border-slate-200 rounded-lg space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="text-xs font-bold text-slate-900">{mb.displayName}</div>
                              <div className="text-[11px] text-slate-500">{mb.emailAddress}</div>
                            </div>
                            {canManageSettings && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await adminFetch('/api/admin/communications/settings', {
                                    method: 'PATCH',
                                    body: JSON.stringify({
                                      mailbox: mb.id,
                                      autoReplyEnabled: !mb.autoReplyEnabled,
                                    }),
                                  });
                                  if (res.ok) {
                                    onNotify(`Updated auto-reply setting for ${mb.emailAddress}.`);
                                    await loadSettings();
                                  } else {
                                    onNotify(res.data?.error || 'Could not update mailbox settings.');
                                  }
                                }}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                                  mb.autoReplyEnabled
                                    ? 'bg-emerald-700 text-white'
                                    : 'border border-slate-300 bg-white text-slate-700'
                                }`}
                              >
                                Auto-Reply: {mb.autoReplyEnabled ? 'Enabled' : 'Disabled'}
                              </button>
                            )}
                          </div>
                          {rule && (
                            <div className="text-[11px] text-slate-600">
                              Subject: <strong>{rule.subject}</strong> · Cooldown: {rule.cooldownMinutes} min · Loop & bounce protection active
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Suppression List */}
                  <div className="border border-slate-200 rounded-lg p-4 space-y-3">
                    <div className="text-xs font-bold text-slate-900">
                      Suppression List ({(settingsData.suppressions || []).length})
                    </div>
                    {canManageSettings && (
                      <div className="flex gap-2">
                        <input
                          value={suppressInput}
                          onChange={(e) => setSuppressInput(e.target.value)}
                          placeholder="Add recipient email to block list..."
                          className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            if (!suppressInput.trim()) return;
                            const res = await adminFetch('/api/admin/communications/settings', {
                              method: 'PATCH',
                              body: JSON.stringify({ suppressEmail: suppressInput.trim(), reason: 'manual_block' }),
                            });
                            if (res.ok) {
                              setSuppressInput('');
                              onNotify('Recipient added to suppression list.');
                              await loadSettings();
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#111827] text-white text-xs font-semibold cursor-pointer"
                        >
                          Suppress
                        </button>
                      </div>
                    )}
                    <div className="divide-y divide-slate-100 text-xs">
                      {(settingsData.suppressions || []).map((s: any) => (
                        <div key={s.id} className="py-1.5 flex items-center justify-between">
                          <span className="font-mono text-slate-800">{s.emailAddress}</span>
                          <span className="text-rose-700 font-medium">{s.reason}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* VIEW 8: APPEND-ONLY COMMUNICATION AUDIT LOGS */}
          {leftView === 'audit' && (
            <div className="p-5 space-y-4 overflow-y-auto">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Append-Only Communication Audit Logs ({auditLogs.length})</h3>
                <p className="text-xs text-slate-500">Immutable operational audit trail for sends, downloads, template approvals, settings changes, and AI invocations.</p>
              </div>
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2">Timestamp</th>
                      <th className="px-3 py-2">Actor</th>
                      <th className="px-3 py-2">Action</th>
                      <th className="px-3 py-2">Entity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="px-3 py-2 text-slate-500 tabular-nums">{formatShortTime(log.createdAt)}</td>
                        <td className="px-3 py-2 text-slate-800">
                          {log.actorEmail} <span className="text-slate-400">({log.actorRole})</span>
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-900">{log.action}</td>
                        <td className="px-3 py-2 text-slate-500 font-mono">{log.entityType}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* FULL RICH-TEXT CORPORATE EMAIL COMPOSER MODAL */}
      {composerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSendComposer}
            className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-3.5 bg-[#111827] text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">
                  {composerMode === 'reply'
                    ? 'Reply to Thread'
                    : composerMode === 'reply_all'
                    ? 'Reply All'
                    : composerMode === 'forward'
                    ? 'Forward Correspondence'
                    : 'Compose Branded Corporate Email'}
                </h3>
                <p className="text-[11px] text-slate-400">
                  Dispatched through centralized OPHIREUM corporate email gateway with mandatory logo & legal footer.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 overflow-y-auto flex-1 text-xs">
              {composerError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700">{composerError}</div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Authorized Sender Mailbox</label>
                  <select
                    value={composerMailbox}
                    onChange={(e) => setComposerMailbox(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-slate-900"
                  >
                    {mailboxes
                      .filter((m) => m.permissions?.canSend)
                      .map((mb) => (
                        <option key={mb.id} value={mb.slug}>
                          {mb.displayName} &lt;{mb.emailAddress}&gt;
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Insert Corporate Template</label>
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      const tpl = templates.find((t) => t.id === e.target.value);
                      if (tpl) {
                        if (!composerSubject) setComposerSubject(tpl.subjectTemplate);
                        setComposerBodyHtml(tpl.bodyHtmlTemplate);
                      }
                    }}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-slate-700"
                  >
                    <option value="">Select from {templates.length} templates...</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        [{t.category}] {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">To (comma-separated)</label>
                <input
                  required
                  value={composerTo}
                  onChange={(e) => setComposerTo(e.target.value)}
                  placeholder="client@company.com"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">CC</label>
                  <input
                    value={composerCc}
                    onChange={(e) => setComposerCc(e.target.value)}
                    placeholder="optional@company.com"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">BCC</label>
                  <input
                    value={composerBcc}
                    onChange={(e) => setComposerBcc(e.target.value)}
                    placeholder="optional-bcc@company.com"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Subject</label>
                <input
                  required
                  value={composerSubject}
                  onChange={(e) => setComposerSubject(e.target.value)}
                  placeholder="Official correspondence subject"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              {/* Formatting Toolbar + Preview Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1">
                  <button type="button" onClick={() => insertFormatTag('<strong>', '</strong>', 'bold')} className="px-2 py-1 border border-slate-200 rounded font-bold cursor-pointer">B</button>
                  <button type="button" onClick={() => insertFormatTag('<em>', '</em>', 'italic')} className="px-2 py-1 border border-slate-200 rounded italic cursor-pointer">I</button>
                  <button type="button" onClick={() => insertFormatTag('<u>', '</u>', 'underline')} className="px-2 py-1 border border-slate-200 rounded underline cursor-pointer">U</button>
                  <button type="button" onClick={() => insertFormatTag('<ul><li>', '</li></ul>', 'Item')} className="px-2 py-1 border border-slate-200 rounded cursor-pointer">• List</button>
                  <button type="button" onClick={() => insertFormatTag('<a href="https://ophireummultimedia.com/">', '</a>', 'Link')} className="px-2 py-1 border border-slate-200 rounded cursor-pointer">Link</button>
                  <label className="px-2 py-1 border border-slate-200 rounded cursor-pointer inline-flex items-center gap-1 hover:bg-slate-50">
                    <Paperclip className="w-3 h-3" /> Attach
                    <input type="file" onChange={handleAttachmentFileSelect} className="hidden" />
                  </label>
                </div>
                <div className="flex items-center gap-1">
                  {(['edit', 'branded', 'text'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setComposerPreviewMode(m)}
                      className={`px-2 py-1 rounded text-[11px] cursor-pointer ${
                        composerPreviewMode === m ? 'bg-[#111827] text-white' : 'border border-slate-200 text-slate-600'
                      }`}
                    >
                      {m === 'edit' ? 'Editor' : m === 'branded' ? 'Branded Preview' : 'Plain Text'}
                    </button>
                  ))}
                </div>
              </div>

              {composerPreviewMode === 'edit' && (
                <textarea
                  ref={bodyTextareaRef}
                  rows={8}
                  value={composerBodyHtml}
                  onChange={(e) => setComposerBodyHtml(e.target.value)}
                  placeholder="Write your official message body (HTML formatting supported; corporate header, signature & footer are applied automatically)..."
                  className="w-full p-3 border border-slate-200 rounded-lg font-mono text-xs"
                />
              )}

              {composerPreviewMode === 'branded' && (
                <div className="border border-slate-200 rounded-lg overflow-hidden bg-[#F3F4F6] p-4">
                  <div className="max-w-[580px] mx-auto bg-white border border-slate-200 rounded-lg overflow-hidden">
                    <div className="bg-[#111827] px-5 py-4 border-b-2 border-[#00C2C7] text-white">
                      <div className="text-sm font-bold">OPHIREUM MULTIMEDIA PRODUCTION</div>
                      <div className="text-[11px] text-[#00C2C7]">OPHIREUM NETWORK · Official Corporate Correspondence</div>
                    </div>
                    <div className="p-5 text-xs text-slate-800 space-y-2">
                      <div className="text-sm font-bold text-slate-900">{composerSubject || '(Subject)'}</div>
                      <div dangerouslySetInnerHTML={{ __html: composerBodyHtml }} />
                    </div>
                    <div className="bg-[#111827] px-5 py-3 text-[10px] text-slate-300">
                      OPHIREUM MULTIMEDIA PRODUCTION · Department of Trade and Industry, Republic of the Philippines · Official Confidentiality Notice &amp; Copyright applied automatically at gateway dispatch.
                    </div>
                  </div>
                </div>
              )}

              {composerPreviewMode === 'text' && (
                <pre className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs whitespace-pre-wrap">
                  {composerBodyHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}
                </pre>
              )}

              {composerAttachments.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {composerAttachments.map((att) => (
                    <span
                      key={att.id}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 border border-slate-200 text-[11px]"
                    >
                      <Paperclip className="w-3 h-3" /> {att.filename} ({att.scanStatus})
                    </span>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Optional Schedule Send (Local Time)</label>
                  <input
                    type="datetime-local"
                    value={composerScheduledFor}
                    onChange={(e) => setComposerScheduledFor(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="flex items-end justify-end text-[11px] text-slate-500">
                  {draftSavedAt ? `Draft saved at ${draftSavedAt}` : `Signed in as ${adminProfile.email}`}
                </div>
              </div>

              {composerRecipientCount > 3 && (
                <label className="flex items-center gap-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={composerConfirmBulk}
                    onChange={(e) => setComposerConfirmBulk(e.target.checked)}
                  />
                  <span>
                    I confirm dispatching this official corporate communication to <strong>{composerRecipientCount} recipients</strong>.
                  </span>
                </label>
              )}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void handleSaveDraft()}
                className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Save Draft
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setComposerOpen(false)}
                  className="px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={composerSending}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#111827] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5 text-[#00C2C7]" />
                  <span>{composerSending ? 'Dispatching...' : composerScheduledFor ? 'Schedule Email' : 'Send Branded Email'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
