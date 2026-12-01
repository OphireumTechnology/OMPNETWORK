import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clapperboard,
  Clock,
  Download,
  FileText,
  Film,
  Layers,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Subtitles,
  Upload,
  XCircle,
} from 'lucide-react';
import type { AdminFetchHelper } from './CatalogWebsiteModules';

export type StudioTargetFormat =
  | '16:9_commercial'
  | '9:16_social_reel'
  | '1:1_brand_kit'
  | 'podcast_audio'
  | 'web_interactive';

export type StudioMediaKind =
  | 'script'
  | 'storyboard'
  | 'image'
  | 'video'
  | 'voiceover'
  | 'subtitles'
  | 'master_export';

export interface StudioProductionTemplate {
  id: string;
  label: string;
  badge: string;
  targetFormat: StudioTargetFormat;
  division: string;
  durationTargetSeconds: number;
  titlePrefix: string;
  creativeBrief: string;
}

export const STUDIO_PRODUCTION_TEMPLATES: readonly StudioProductionTemplate[] = [
  {
    id: 'corporate-brand-film',
    label: 'Corporate Brand Film',
    badge: '16:9 · 90s',
    targetFormat: '16:9_commercial',
    division: 'Corporate Brand & Cinema',
    durationTargetSeconds: 90,
    titlePrefix: 'Corporate Brand Film — ',
    creativeBrief:
      'Produce a flagship 90-second corporate brand film highlighting executive leadership, operational craftsmanship, client transformation outcomes, and clear enterprise consultation call-to-action with -14 LUFS broadcast audio mix.',
  },
  {
    id: 'commercial-spot',
    label: 'Commercial',
    badge: '16:9 · 30s',
    targetFormat: '16:9_commercial',
    division: 'Broadcast & Digital Commercial',
    durationTargetSeconds: 30,
    titlePrefix: 'Commercial Spot — ',
    creativeBrief:
      'Produce a high-impact 30-second broadcast and digital commercial spot opening with a 3-second visual hook, concise value proposition demonstration, on-screen proof callouts, and end-card conversion lockup.',
  },
  {
    id: 'documentary-feature',
    label: 'Documentary',
    badge: '16:9 · 180s',
    targetFormat: '16:9_commercial',
    division: 'Documentary & Editorial Production',
    durationTargetSeconds: 180,
    titlePrefix: 'Documentary Featurette — ',
    creativeBrief:
      'Produce a 3-minute narrative documentary featurette combining founder and stakeholder interviews, authentic facility B-roll, archival milestones, and human-impact storytelling with clean lower-thirds and closed captions.',
  },
  {
    id: 'product-explainer',
    label: 'Product Explainer',
    badge: 'Web · 60s',
    targetFormat: 'web_interactive',
    division: 'Product & Technical Motion Design',
    durationTargetSeconds: 60,
    titlePrefix: 'Product Explainer — ',
    creativeBrief:
      'Produce a 60-second product explainer walking through the customer problem, live workflow architecture, motion-graphic UI highlights, measurable ROI metrics, and onboarding next steps for web and sales decks.',
  },
  {
    id: 'social-media-campaign',
    label: 'Social Media Campaign',
    badge: '9:16 · 30s',
    targetFormat: '9:16_social_reel',
    division: 'Social & Performance Media',
    durationTargetSeconds: 30,
    titlePrefix: 'Social Media Reel — ',
    creativeBrief:
      'Produce a vertical 9:16 30-second social media campaign reel engineered for silent-first mobile viewing with bold kinetic captions, rapid 2-second visual cuts, creator-style narration, and strong swipe/link CTA.',
  },
];

const TARGET_FORMAT_OPTIONS: Array<{ value: StudioTargetFormat; label: string }> = [
  { value: '16:9_commercial', label: '16:9 Commercial / Film' },
  { value: '9:16_social_reel', label: '9:16 Social Reel' },
  { value: '1:1_brand_kit', label: '1:1 Brand Kit' },
  { value: 'podcast_audio', label: 'Podcast / Audio Master' },
  { value: 'web_interactive', label: 'Web Interactive / Explainer' },
];

const ASSET_KIND_OPTIONS: Array<{ value: StudioMediaKind; label: string; defaultMime: string }> = [
  { value: 'storyboard', label: 'Storyboard Frame Pack', defaultMime: 'application/pdf' },
  { value: 'script', label: 'Script Revision', defaultMime: 'text/markdown' },
  { value: 'image', label: 'Key Art / Still Frame', defaultMime: 'image/png' },
  { value: 'video', label: 'Video Cut / Edit', defaultMime: 'video/mp4' },
  { value: 'voiceover', label: 'Voiceover Master', defaultMime: 'audio/wav' },
  { value: 'subtitles', label: 'Subtitles (SRT)', defaultMime: 'application/x-subrip' },
  { value: 'master_export', label: 'Final Master Deliverable', defaultMime: 'video/mp4' },
];

const MIN_BRIEF_LENGTH = 10;
const MAX_BRIEF_LENGTH = 3000;

type LifecycleTab = 'brief_script' | 'storyboard' | 'assets' | 'subtitles' | 'review';

function approvalBadgeClass(status: string | undefined): string {
  switch (status) {
    case 'approved':
      return 'border-emerald-700/70 bg-emerald-950/60 text-emerald-300';
    case 'in_review':
      return 'border-cyan-700/70 bg-cyan-950/60 text-cyan-300';
    case 'changes_requested':
      return 'border-amber-700/70 bg-amber-950/60 text-amber-300';
    default:
      return 'border-slate-700 bg-slate-900 text-slate-300';
  }
}

export const StudioProjectsModule: React.FC<{
  studioProjects: any[];
  studioAdapters?: Record<string, { provider: string; model: string; status: string }> | null;
  adminFetch: AdminFetchHelper;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ studioProjects, studioAdapters, adminFetch, onRefresh, onNotify }) => {
  // Project creation form state (all preserved on failure)
  const [title, setTitle] = useState('');
  const [clientOrganization, setClientOrganization] = useState('');
  const [targetFormat, setTargetFormat] = useState<StudioTargetFormat>('16:9_commercial');
  const [division, setDivision] = useState('Multimedia & Creative Production');
  const [durationTargetSeconds, setDurationTargetSeconds] = useState('45');
  const [creativeBrief, setCreativeBrief] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formFeedback, setFormFeedback] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    title?: string;
    clientOrganization?: string;
    creativeBrief?: string;
    durationTargetSeconds?: string;
  }>({});

  // Project listing & lifecycle inspector state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [activeProject, setActiveProject] = useState<any | null>(null);
  const [loadingProject, setLoadingProject] = useState(false);
  const [lifecycleTab, setLifecycleTab] = useState<LifecycleTab>('brief_script');
  const [lifecycleFeedback, setLifecycleFeedback] = useState<{ kind: 'success' | 'error'; message: string } | null>(
    null
  );

  // Asset registration form state (preserved on failure)
  const [assetKind, setAssetKind] = useState<StudioMediaKind>('storyboard');
  const [assetTitle, setAssetTitle] = useState('');
  const [assetMimeType, setAssetMimeType] = useState('application/pdf');
  const [assetStorageKey, setAssetStorageKey] = useState('');
  const [assetNotes, setAssetNotes] = useState('');
  const [registeringAsset, setRegisteringAsset] = useState(false);

  // Subtitles & Approval action states
  const [generatingSubtitles, setGeneratingSubtitles] = useState(false);
  const [approvalNote, setApprovalNote] = useState('');
  const [decidingApproval, setDecidingApproval] = useState(false);

  const trimmedBriefLength = creativeBrief.trim().length;
  const briefMeetsMinimum = trimmedBriefLength >= MIN_BRIEF_LENGTH;

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return studioProjects.filter((p) => {
      if (statusFilter !== 'all' && (p.approvalStatus || 'draft') !== statusFilter) return false;
      if (!q) return true;
      return (
        String(p.title || '').toLowerCase().includes(q) ||
        String(p.clientOrganization || '').toLowerCase().includes(q) ||
        String(p.referenceCode || '').toLowerCase().includes(q) ||
        String(p.division || '').toLowerCase().includes(q)
      );
    });
  }, [studioProjects, searchQuery, statusFilter]);

  // Keep activeProject synchronized with latest studioProjects list
  useEffect(() => {
    if (!selectedProjectId && studioProjects.length > 0) {
      setSelectedProjectId(studioProjects[0].id);
      setActiveProject(studioProjects[0]);
      return;
    }
    if (selectedProjectId) {
      const updated = studioProjects.find((p) => p.id === selectedProjectId);
      if (updated) {
        setActiveProject(updated);
      }
    }
  }, [studioProjects, selectedProjectId]);

  const handleSelectProject = async (projectId: string) => {
    setSelectedProjectId(projectId);
    setLifecycleFeedback(null);
    const localMatch = studioProjects.find((p) => p.id === projectId);
    if (localMatch) setActiveProject(localMatch);
    setLoadingProject(true);
    try {
      const res = await adminFetch(`/api/ai/studio/projects/${encodeURIComponent(projectId)}`);
      if (res.ok && res.data?.project) {
        setActiveProject(res.data.project);
      }
    } finally {
      setLoadingProject(false);
    }
  };

  const handleApplyTemplate = (tpl: StudioProductionTemplate) => {
    setSelectedTemplateId(tpl.id);
    setTargetFormat(tpl.targetFormat);
    setDivision(tpl.division);
    setDurationTargetSeconds(String(tpl.durationTargetSeconds));
    if (!title.trim() || STUDIO_PRODUCTION_TEMPLATES.some((t) => title.startsWith(t.titlePrefix))) {
      setTitle(tpl.titlePrefix);
    }
    setCreativeBrief(tpl.creativeBrief);
    setFieldErrors((prev) => ({ ...prev, creativeBrief: undefined, durationTargetSeconds: undefined }));
    setFormFeedback({
      kind: 'success',
      message: `Applied "${tpl.label}" production template (${tpl.badge}). Customize the title, client organization, and creative brief before creating.`,
    });
  };

  const validateCreationForm = (): boolean => {
    const errors: typeof fieldErrors = {};
    if (!title.trim()) {
      errors.title = 'Production title is required.';
    } else if (title.trim().length > 160) {
      errors.title = 'Production title must be 160 characters or fewer.';
    }

    if (!clientOrganization.trim()) {
      errors.clientOrganization = 'Client organization or brand is required.';
    } else if (clientOrganization.trim().length > 160) {
      errors.clientOrganization = 'Client organization must be 160 characters or fewer.';
    }

    if (creativeBrief.trim().length < MIN_BRIEF_LENGTH) {
      errors.creativeBrief = `Creative brief must be at least ${MIN_BRIEF_LENGTH} characters (currently ${creativeBrief.trim().length}).`;
    } else if (creativeBrief.trim().length > MAX_BRIEF_LENGTH) {
      errors.creativeBrief = `Creative brief cannot exceed ${MAX_BRIEF_LENGTH} characters.`;
    }

    const dur = Number(durationTargetSeconds);
    if (!Number.isFinite(dur) || dur < 15 || dur > 300) {
      errors.durationTargetSeconds = 'Duration target must be between 15 and 300 seconds.';
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      const firstError = Object.values(errors)[0];
      setFormFeedback({ kind: 'error', message: firstError || 'Please complete all required fields.' });
      return false;
    }
    return true;
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormFeedback(null);
    if (!validateCreationForm()) return;

    setSubmitting(true);
    try {
      const parsedDuration = Math.max(15, Math.min(300, Math.round(Number(durationTargetSeconds) || 45)));
      const res = await adminFetch('/api/ai/studio/projects', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          clientOrganization: clientOrganization.trim(),
          creativeBrief: creativeBrief.trim(),
          targetFormat,
          division: division.trim() || 'Multimedia & Creative Production',
          durationTargetSeconds: parsedDuration,
        }),
      });

      if (res.ok && res.data?.project) {
        const created = res.data.project;
        const msg = `Created studio project ${created.referenceCode} ("${created.title}") for ${created.clientOrganization} — master script & ${Array.isArray(created.storyboard) ? created.storyboard.length : 0}-scene storyboard persisted.`;
        // Only clear form inputs on confirmed success
        setTitle('');
        setClientOrganization('');
        setCreativeBrief('');
        setSelectedTemplateId(null);
        setFieldErrors({});
        setFormFeedback({ kind: 'success', message: msg });
        onNotify(msg);
        setSelectedProjectId(created.id);
        setActiveProject(created);
        setLifecycleTab('brief_script');
        await onRefresh();
      } else {
        // Preserve ALL entered form inputs on failure
        const errMsg = res.data?.error || `Studio project creation failed (HTTP ${res.status}).`;
        setFormFeedback({ kind: 'error', message: errMsg });
        onNotify(errMsg);
      }
    } catch {
      const errMsg = 'Network error while creating studio production project. Your form input has been preserved.';
      setFormFeedback({ kind: 'error', message: errMsg });
      onNotify(errMsg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;
    setLifecycleFeedback(null);
    if (!assetTitle.trim()) {
      setLifecycleFeedback({ kind: 'error', message: 'Asset title is required before registering.' });
      return;
    }

    setRegisteringAsset(true);
    try {
      const res = await adminFetch(`/api/ai/studio/projects/${encodeURIComponent(activeProject.id)}/assets`, {
        method: 'POST',
        body: JSON.stringify({
          kind: assetKind,
          title: assetTitle.trim(),
          mimeType: assetMimeType.trim() || undefined,
          storageKey: assetStorageKey.trim() || undefined,
          notes: assetNotes.trim() || undefined,
          expectedVersion: activeProject.version,
        }),
      });

      if (res.ok && res.data?.project) {
        const updated = res.data.project;
        const asset = res.data.asset;
        const msg = `Registered ${asset?.kind || assetKind} asset v${asset?.version ?? 1} ("${asset?.title || assetTitle.trim()}") — status: ${asset?.providerStatus || 'recorded'}. Project is now v${updated.version} (${updated.approvalStatus}).`;
        setActiveProject(updated);
        setAssetTitle('');
        setAssetStorageKey('');
        setAssetNotes('');
        setLifecycleFeedback({ kind: 'success', message: msg });
        onNotify(msg);
        await onRefresh();
      } else {
        const errMsg = res.data?.error || `Asset registration failed (HTTP ${res.status}).`;
        setLifecycleFeedback({ kind: 'error', message: errMsg });
        onNotify(errMsg);
      }
    } catch {
      setLifecycleFeedback({
        kind: 'error',
        message: 'Network error while registering studio asset. Entered details were preserved.',
      });
    } finally {
      setRegisteringAsset(false);
    }
  };

  const handleGenerateSubtitles = async () => {
    if (!activeProject) return;
    setLifecycleFeedback(null);
    setGeneratingSubtitles(true);
    try {
      const res = await adminFetch(`/api/ai/studio/projects/${encodeURIComponent(activeProject.id)}/subtitles`, {
        method: 'POST',
        body: JSON.stringify({ expectedVersion: activeProject.version }),
      });
      if (res.ok && res.data?.project) {
        const updated = res.data.project;
        const msg = `Generated timestamped SRT subtitles v${res.data.asset?.version ?? 1} for ${updated.referenceCode} (project v${updated.version}).`;
        setActiveProject(updated);
        setLifecycleFeedback({ kind: 'success', message: msg });
        onNotify(msg);
        await onRefresh();
      } else {
        const errMsg = res.data?.error || `Subtitle generation failed (HTTP ${res.status}).`;
        setLifecycleFeedback({ kind: 'error', message: errMsg });
        onNotify(errMsg);
      }
    } finally {
      setGeneratingSubtitles(false);
    }
  };

  const handleDownloadSrt = () => {
    if (!activeProject?.subtitleSrt) return;
    const blob = new Blob([activeProject.subtitleSrt], { type: 'application/x-subrip;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeProject.referenceCode || 'studio'}-subtitles.srt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleApprovalDecision = async (decision: 'approved' | 'changes_requested') => {
    if (!activeProject) return;
    setLifecycleFeedback(null);
    setDecidingApproval(true);
    try {
      const res = await adminFetch(`/api/ai/studio/projects/${encodeURIComponent(activeProject.id)}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          note: approvalNote.trim() || undefined,
          expectedVersion: activeProject.version,
        }),
      });
      if (res.ok && res.data?.project) {
        const updated = res.data.project;
        const msg =
          decision === 'approved'
            ? `Approved ${updated.referenceCode} for final delivery (v${updated.version}, deliveryReady = true).`
            : `Marked ${updated.referenceCode} as changes_requested (v${updated.version}).`;
        setActiveProject(updated);
        setApprovalNote('');
        setLifecycleFeedback({ kind: 'success', message: msg });
        onNotify(msg);
        await onRefresh();
      } else {
        const errMsg = res.data?.error || `Approval decision failed (HTTP ${res.status}).`;
        setLifecycleFeedback({ kind: 'error', message: errMsg });
        onNotify(errMsg);
      }
    } finally {
      setDecidingApproval(false);
    }
  };

  const adapterEntries = studioAdapters ? Object.entries(studioAdapters) : [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
            <Film className="h-5 w-5 text-[#00C2C7]" /> Multimedia Production Studio Pipeline
          </h2>
          <p className="text-xs text-slate-400">
            PostgreSQL-persisted creative briefs, master scripts, multi-scene storyboards, optimistic-concurrency asset versioning, SRT subtitles, and delivery approvals.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
          <span className="rounded border border-slate-800 bg-slate-950 px-2.5 py-1 text-slate-300 tabular-nums">
            Projects: <strong className="text-[#00C2C7]">{studioProjects.length}</strong>
          </span>
          <span className="rounded border border-slate-800 bg-slate-950 px-2.5 py-1 text-slate-300 tabular-nums">
            Delivery Ready:{' '}
            <strong className="text-emerald-400">{studioProjects.filter((p) => p.deliveryReady).length}</strong>
          </span>
        </div>
      </div>

      {/* Reusable Production Templates */}
      <div className="rounded border border-slate-800 bg-slate-900/40 p-4">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
            <Sparkles className="h-3.5 w-3.5 text-[#00C2C7]" /> Reusable Production Templates
          </div>
          <span className="text-[11px] text-slate-500">
            Click a template to prefill target format, runtime, division, and starter creative brief
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {STUDIO_PRODUCTION_TEMPLATES.map((tpl) => {
            const selected = selectedTemplateId === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleApplyTemplate(tpl)}
                className={`rounded border p-2.5 text-left transition-colors ${
                  selected
                    ? 'border-[#00C2C7] bg-[#00C2C7]/10 text-white'
                    : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-[#00C2C7]/60 hover:text-white'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold">{tpl.label}</span>
                  <span className="font-mono text-[10px] text-[#00C2C7]">{tpl.badge}</span>
                </div>
                <div className="mt-1 line-clamp-2 text-[11px] text-slate-400">{tpl.division}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Project Creation Form */}
      <form
        onSubmit={handleCreateProject}
        noValidate
        className="space-y-4 rounded border border-slate-800 bg-slate-900/50 p-4"
        aria-label="Create Multimedia Studio Project"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            New Production Project
          </div>
          <span className="text-[11px] text-slate-400">
            All required fields validated before dispatch · Inputs preserved if submission fails
          </span>
        </div>

        {formFeedback && (
          <div
            role={formFeedback.kind === 'error' ? 'alert' : 'status'}
            className={`flex items-start gap-2 rounded border px-3 py-2 text-xs ${
              formFeedback.kind === 'error'
                ? 'border-rose-800/80 bg-rose-950/60 text-rose-200'
                : 'border-emerald-800/80 bg-emerald-950/60 text-emerald-200'
            }`}
          >
            {formFeedback.kind === 'error' ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            )}
            <span>{formFeedback.message}</span>
          </div>
        )}

        {/* Row 1: Production Metadata Fields */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="studio-title" className="mb-1 block text-[11px] font-medium text-slate-300">
              Production Title <span className="text-rose-400">*</span>
            </label>
            <input
              id="studio-title"
              name="title"
              required
              maxLength={160}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (fieldErrors.title) setFieldErrors((prev) => ({ ...prev, title: undefined }));
              }}
              placeholder="e.g., Q4 Enterprise Brand Film"
              className={`w-full rounded border bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none ${
                fieldErrors.title ? 'border-rose-600 focus:border-rose-500' : 'border-slate-700 focus:border-[#00C2C7]'
              }`}
            />
            {fieldErrors.title && <p className="mt-1 text-[11px] text-rose-400">{fieldErrors.title}</p>}
          </div>

          <div>
            <label htmlFor="studio-client-org" className="mb-1 block text-[11px] font-medium text-slate-300">
              Client Organization <span className="text-rose-400">*</span>
            </label>
            <input
              id="studio-client-org"
              name="clientOrganization"
              required
              maxLength={160}
              value={clientOrganization}
              onChange={(e) => {
                setClientOrganization(e.target.value);
                if (fieldErrors.clientOrganization) {
                  setFieldErrors((prev) => ({ ...prev, clientOrganization: undefined }));
                }
              }}
              placeholder="e.g., Clark Freeport Holdings"
              className={`w-full rounded border bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none ${
                fieldErrors.clientOrganization
                  ? 'border-rose-600 focus:border-rose-500'
                  : 'border-slate-700 focus:border-[#00C2C7]'
              }`}
            />
            {fieldErrors.clientOrganization && (
              <p className="mt-1 text-[11px] text-rose-400">{fieldErrors.clientOrganization}</p>
            )}
          </div>

          <div>
            <label htmlFor="studio-target-format" className="mb-1 block text-[11px] font-medium text-slate-300">
              Target Format
            </label>
            <select
              id="studio-target-format"
              name="targetFormat"
              value={targetFormat}
              onChange={(e) => setTargetFormat(e.target.value as StudioTargetFormat)}
              className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-[#00C2C7] focus:outline-none"
            >
              {TARGET_FORMAT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="studio-division" className="mb-1 block text-[11px] font-medium text-slate-300">
              Production Division
            </label>
            <input
              id="studio-division"
              name="division"
              maxLength={120}
              value={division}
              onChange={(e) => setDivision(e.target.value)}
              placeholder="Multimedia & Creative Production"
              className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#00C2C7] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="studio-duration" className="mb-1 block text-[11px] font-medium text-slate-300">
              Target Runtime (sec)
            </label>
            <input
              id="studio-duration"
              name="durationTargetSeconds"
              type="number"
              min={15}
              max={300}
              value={durationTargetSeconds}
              onChange={(e) => {
                setDurationTargetSeconds(e.target.value);
                if (fieldErrors.durationTargetSeconds) {
                  setFieldErrors((prev) => ({ ...prev, durationTargetSeconds: undefined }));
                }
              }}
              className={`w-full rounded border bg-slate-950 px-3 py-2 text-xs tabular-nums text-white focus:outline-none ${
                fieldErrors.durationTargetSeconds
                  ? 'border-rose-600 focus:border-rose-500'
                  : 'border-slate-700 focus:border-[#00C2C7]'
              }`}
            />
            {fieldErrors.durationTargetSeconds && (
              <p className="mt-1 text-[11px] text-rose-400">{fieldErrors.durationTargetSeconds}</p>
            )}
          </div>
        </div>

        {/* Row 2: Full-Width Creative Brief Textarea */}
        <div>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="studio-creative-brief" className="text-[11px] font-medium text-slate-300">
              Creative Brief <span className="text-rose-400">*</span>{' '}
              <span className="text-slate-500">(minimum {MIN_BRIEF_LENGTH} characters)</span>
            </label>
            <span
              data-testid="studio-brief-counter"
              className={`font-mono text-[11px] tabular-nums ${
                briefMeetsMinimum ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {trimmedBriefLength} / {MAX_BRIEF_LENGTH} chars{' '}
              {briefMeetsMinimum
                ? '· Ready'
                : `· ${MIN_BRIEF_LENGTH - trimmedBriefLength} more required`}
            </span>
          </div>
          <textarea
            id="studio-creative-brief"
            name="creativeBrief"
            required
            rows={4}
            minLength={MIN_BRIEF_LENGTH}
            maxLength={MAX_BRIEF_LENGTH}
            value={creativeBrief}
            onChange={(e) => {
              setCreativeBrief(e.target.value);
              if (fieldErrors.creativeBrief) {
                setFieldErrors((prev) => ({ ...prev, creativeBrief: undefined }));
              }
            }}
            placeholder="Describe the campaign objectives, target audience, visual style, key narrative beats, mandatory brand elements, and call-to-action..."
            className={`w-full rounded border bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none ${
              fieldErrors.creativeBrief
                ? 'border-rose-600 focus:border-rose-500'
                : 'border-slate-700 focus:border-[#00C2C7]'
            }`}
          />
          {fieldErrors.creativeBrief && (
            <p className="mt-1 text-[11px] text-rose-400">{fieldErrors.creativeBrief}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-[11px] text-slate-500">
            Creates a persisted PostgreSQL project, generates the master script, and builds a 4-act storyboard automatically.
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded bg-[#00C2C7] px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-[#00d6db] disabled:opacity-60"
          >
            {submitting ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            {submitting ? 'Creating Studio Project...' : 'Create Studio Project'}
          </button>
        </div>
      </form>

      {/* Main Workspace: Project List + Complete Lifecycle Inspector */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Persisted Studio Projects List */}
        <div className="space-y-3 rounded border border-slate-800 bg-slate-950 p-3 lg:col-span-4">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Production Projects ({filteredProjects.length})
            </div>
            <select
              aria-label="Filter projects by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200"
            >
              <option value="all">All Statuses</option>
              <option value="draft">Draft</option>
              <option value="in_review">In Review</option>
              <option value="changes_requested">Changes Requested</option>
              <option value="approved">Approved</option>
            </select>
          </div>
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search reference, title, client..."
            className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-[#00C2C7] focus:outline-none"
          />

          <div className="max-h-[540px] space-y-2 overflow-y-auto pr-0.5">
            {filteredProjects.length === 0 ? (
              <div className="rounded border border-slate-800/80 bg-slate-900/40 p-6 text-center text-xs text-slate-500">
                {studioProjects.length === 0
                  ? 'No studio productions persisted yet. Select a template or enter a creative brief above.'
                  : 'No studio projects match your search filter.'}
              </div>
            ) : (
              filteredProjects.map((sp) => {
                const isSelected = activeProject?.id === sp.id;
                return (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => void handleSelectProject(sp.id)}
                    className={`w-full rounded border p-3 text-left text-xs transition-colors ${
                      isSelected
                        ? 'border-[#00C2C7] bg-slate-900'
                        : 'border-slate-800 bg-slate-950 hover:border-slate-700 hover:bg-slate-900/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-[#00C2C7]">{sp.referenceCode}</span>
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${approvalBadgeClass(
                          sp.approvalStatus
                        )}`}
                      >
                        {sp.approvalStatus || 'draft'}
                      </span>
                    </div>
                    <div className="mt-1 font-semibold text-white">{sp.title}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">
                      {sp.clientOrganization} · {sp.targetFormat} · {sp.durationTargetSeconds}s
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-slate-500">
                      <span>
                        v{sp.version ?? 1} · {Array.isArray(sp.assets) ? sp.assets.length : 0} asset(s)
                      </span>
                      <span>{sp.deliveryReady ? 'DELIVERY READY' : 'IN PIPELINE'}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Complete Production Lifecycle Inspector */}
        <div className="rounded border border-slate-800 bg-slate-950 p-4 lg:col-span-8">
          {!activeProject ? (
            <div className="flex h-full min-h-[340px] flex-col items-center justify-center text-center text-xs text-slate-500">
              <Clapperboard className="mb-2 h-8 w-8 text-slate-700" />
              <p>Select a production project to inspect its script, storyboard, assets, subtitles, and approvals.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Project Summary Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#00C2C7]">
                      {activeProject.referenceCode}
                    </span>
                    <h3 className="text-base font-semibold text-white">{activeProject.title}</h3>
                    <span
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] uppercase ${approvalBadgeClass(
                        activeProject.approvalStatus
                      )}`}
                    >
                      {activeProject.approvalStatus}
                    </span>
                    {activeProject.deliveryReady && (
                      <span className="rounded border border-emerald-700 bg-emerald-950/70 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                        DELIVERY READY
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                    <span>Client: <strong className="text-slate-200">{activeProject.clientOrganization}</strong></span>
                    <span>Division: {activeProject.division}</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" /> {activeProject.durationTargetSeconds}s ({activeProject.targetFormat})
                    </span>
                    <span className="font-mono text-slate-300">Version v{activeProject.version ?? 1}</span>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={loadingProject}
                  onClick={() => void handleSelectProject(activeProject.id)}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:border-[#00C2C7] hover:text-white"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingProject ? 'animate-spin' : ''}`} /> Reload
                </button>
              </div>

              {lifecycleFeedback && (
                <div
                  role={lifecycleFeedback.kind === 'error' ? 'alert' : 'status'}
                  className={`flex items-start gap-2 rounded border px-3 py-2 text-xs ${
                    lifecycleFeedback.kind === 'error'
                      ? 'border-rose-800/80 bg-rose-950/60 text-rose-200'
                      : 'border-emerald-800/80 bg-emerald-950/60 text-emerald-200'
                  }`}
                >
                  {lifecycleFeedback.kind === 'error' ? (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  )}
                  <span>{lifecycleFeedback.message}</span>
                </div>
              )}

              {/* Lifecycle Stage Tabs */}
              <div className="flex flex-wrap gap-1.5 border-b border-slate-800 pb-3 text-xs">
                {[
                  { id: 'brief_script' as LifecycleTab, label: 'Brief & Script', icon: FileText },
                  {
                    id: 'storyboard' as LifecycleTab,
                    label: `Storyboard (${Array.isArray(activeProject.storyboard) ? activeProject.storyboard.length : 0})`,
                    icon: Clapperboard,
                  },
                  {
                    id: 'assets' as LifecycleTab,
                    label: `Assets & Jobs (${Array.isArray(activeProject.assets) ? activeProject.assets.length : 0})`,
                    icon: Layers,
                  },
                  { id: 'subtitles' as LifecycleTab, label: 'Subtitles (SRT)', icon: Subtitles },
                  { id: 'review' as LifecycleTab, label: 'Review & Approval', icon: ShieldCheck },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = lifecycleTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setLifecycleTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'border-[#00C2C7] bg-[#00C2C7]/15 text-[#00C2C7]'
                          : 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700 hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" /> {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Tab 1: Brief & Master Script */}
              {lifecycleTab === 'brief_script' && (
                <div className="space-y-4 text-xs">
                  <div className="rounded border border-slate-800 bg-slate-900/50 p-3">
                    <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Persisted Creative Brief
                    </div>
                    <p className="whitespace-pre-wrap text-slate-200">{activeProject.creativeBrief}</p>
                  </div>
                  <div className="rounded border border-slate-800 bg-slate-900/50 p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Master Production Script
                      </span>
                      <span className="font-mono text-[10px] text-[#00C2C7]">
                        {activeProject.assets?.find((a: any) => a.kind === 'script')?.providerStatus || 'structured_blueprint'}
                      </span>
                    </div>
                    <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-slate-200">
                      {activeProject.scriptText || 'No master script available.'}
                    </pre>
                  </div>
                </div>
              )}

              {/* Tab 2: Multi-Scene Storyboard */}
              {lifecycleTab === 'storyboard' && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {(activeProject.storyboard || []).map((scene: any) => (
                    <div
                      key={scene.sceneNumber}
                      className="space-y-1.5 rounded border border-slate-800 bg-slate-900/50 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold text-[#00C2C7]">Scene {scene.sceneNumber}</span>
                        <span className="font-mono text-[11px] text-slate-400">{scene.durationSeconds}s</span>
                      </div>
                      <div className="font-semibold text-white">{scene.onScreenText}</div>
                      <div className="text-slate-300">
                        <span className="text-slate-500">Visual:</span> {scene.visualDirection}
                      </div>
                      <div className="text-slate-300">
                        <span className="text-slate-500">Narration:</span> {scene.narrationText}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        <span className="text-slate-500">Audio Cue:</span> {scene.audioCue}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Tab 3: Assets & Render Jobs */}
              {lifecycleTab === 'assets' && (
                <div className="space-y-4">
                  <form
                    onSubmit={handleRegisterAsset}
                    className="space-y-3 rounded border border-slate-800 bg-slate-900/50 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold uppercase tracking-wider text-slate-300">
                        Register Versioned Asset / Queue Render Job
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">
                        expectedVersion: v{activeProject.version ?? 1}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                      <select
                        aria-label="Asset type"
                        value={assetKind}
                        onChange={(e) => {
                          const next = e.target.value as StudioMediaKind;
                          setAssetKind(next);
                          const match = ASSET_KIND_OPTIONS.find((o) => o.value === next);
                          if (match) setAssetMimeType(match.defaultMime);
                        }}
                        className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                      >
                        {ASSET_KIND_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <input
                        required
                        id="studio-asset-title"
                        value={assetTitle}
                        onChange={(e) => setAssetTitle(e.target.value)}
                        placeholder="Asset / Deliverable Title"
                        className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white md:col-span-2"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                      <input
                        value={assetMimeType}
                        onChange={(e) => setAssetMimeType(e.target.value)}
                        placeholder="MIME Type (e.g., video/mp4)"
                        className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                      />
                      <input
                        id="studio-asset-storage"
                        value={assetStorageKey}
                        onChange={(e) => setAssetStorageKey(e.target.value)}
                        placeholder="Optional Private Storage Key (e.g., studio/cut-v1.mp4)"
                        className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white md:col-span-2"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={assetNotes}
                        onChange={(e) => setAssetNotes(e.target.value)}
                        placeholder="Production or QA notes (optional)"
                        className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                      />
                      <button
                        type="submit"
                        disabled={registeringAsset}
                        className="inline-flex items-center gap-1.5 rounded bg-[#00C2C7] px-3 py-1.5 font-semibold text-slate-950 disabled:opacity-60"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {registeringAsset ? 'Registering...' : 'Register Asset'}
                      </button>
                    </div>
                  </form>

                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Versioned Deliverables & Assets ({(activeProject.assets || []).length})
                    </div>
                    {(activeProject.assets || []).map((a: any) => (
                      <div
                        key={a.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-900/40 p-2.5 text-xs"
                      >
                        <div>
                          <span className="font-mono text-[#00C2C7]">
                            {a.kind} · v{a.version}
                          </span>{' '}
                          <strong className="text-white">{a.title}</strong>
                          <div className="font-mono text-[10px] text-slate-500">
                            {a.storageKey} · SHA-256 {String(a.checksumSha256 || '').slice(0, 14)}…
                            {a.byteLength ? ` · ${a.byteLength} bytes` : ''}
                          </div>
                          {a.notes && <div className="mt-0.5 text-[11px] text-slate-400">{a.notes}</div>}
                        </div>
                        <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                          {a.providerStatus}
                        </span>
                      </div>
                    ))}
                  </div>

                  {Array.isArray(activeProject.renderJobs) && activeProject.renderJobs.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Render & Verification Jobs ({activeProject.renderJobs.length})
                      </div>
                      {activeProject.renderJobs.map((j: any) => (
                        <div
                          key={j.id}
                          className="rounded border border-slate-800 bg-slate-900/40 p-2 text-[11px]"
                        >
                          <div className="flex items-center justify-between font-mono">
                            <span className="text-slate-200">
                              {j.kind} · {j.providerModel}
                            </span>
                            <span className="text-[#00C2C7]">{j.status}</span>
                          </div>
                          <div className="mt-0.5 text-slate-400">{j.detail}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Tab 4: Timestamped SRT Subtitles */}
              {lifecycleTab === 'subtitles' && (
                <div className="space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-slate-400">
                      Generate broadcast-compliant timestamped SRT captions directly from the project storyboard.
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={generatingSubtitles}
                        onClick={() => void handleGenerateSubtitles()}
                        className="inline-flex items-center gap-1.5 rounded bg-[#00C2C7] px-3 py-1.5 font-semibold text-slate-950 disabled:opacity-60"
                      >
                        <Subtitles className="h-3.5 w-3.5" />
                        {generatingSubtitles ? 'Generating SRT...' : 'Generate SRT Subtitles'}
                      </button>
                      {activeProject.subtitleSrt && (
                        <button
                          type="button"
                          onClick={handleDownloadSrt}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 px-3 py-1.5 text-slate-200 hover:border-[#00C2C7]"
                        >
                          <Download className="h-3.5 w-3.5" /> Download .SRT
                        </button>
                      )}
                    </div>
                  </div>
                  {activeProject.subtitleSrt ? (
                    <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded border border-slate-800 bg-slate-900/60 p-3 font-mono text-[11px] text-slate-200">
                      {activeProject.subtitleSrt}
                    </pre>
                  ) : (
                    <div className="rounded border border-slate-800 bg-slate-900/40 p-6 text-center text-slate-500">
                      No SRT subtitle track generated yet for this project.
                    </div>
                  )}
                </div>
              )}

              {/* Tab 5: Review, Approval & Deliverable Release */}
              {lifecycleTab === 'review' && (
                <div className="space-y-4 text-xs">
                  <div className="rounded border border-slate-800 bg-slate-900/50 p-3">
                    <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Approval Gate & Delivery Readiness
                    </div>
                    <p className="text-slate-300">
                      Current Status:{' '}
                      <strong className="font-mono uppercase text-[#00C2C7]">{activeProject.approvalStatus}</strong> ·
                      Delivery Ready:{' '}
                      <strong className={activeProject.deliveryReady ? 'text-emerald-400' : 'text-amber-400'}>
                        {activeProject.deliveryReady ? 'YES' : 'NO'}
                      </strong>
                    </p>
                    {activeProject.approvalStatus === 'draft' && (
                      <p className="mt-1 text-[11px] text-amber-300">
                        Note: Register at least one reviewable asset in the Assets tab to transition this draft project into in_review before approving final delivery.
                      </p>
                    )}
                    <div className="mt-3 space-y-2">
                      <textarea
                        rows={2}
                        id="studio-approval-note"
                        value={approvalNote}
                        onChange={(e) => setApprovalNote(e.target.value)}
                        placeholder="Add QA sign-off note or requested revision details..."
                        className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#00C2C7] focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={decidingApproval}
                          onClick={() => void handleApprovalDecision('approved')}
                          className="inline-flex items-center gap-1.5 rounded bg-emerald-500 px-3 py-1.5 font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Approve for Delivery
                        </button>
                        <button
                          type="button"
                          disabled={decidingApproval}
                          onClick={() => void handleApprovalDecision('changes_requested')}
                          className="inline-flex items-center gap-1.5 rounded border border-amber-700/80 px-3 py-1.5 font-semibold text-amber-300 hover:bg-amber-950/60 disabled:opacity-60"
                        >
                          <AlertCircle className="h-3.5 w-3.5" /> Request Changes
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="rounded border border-slate-800 bg-slate-900/40 p-3">
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Approval & Review History ({(activeProject.approvalHistory || []).length})
                    </div>
                    {!Array.isArray(activeProject.approvalHistory) || activeProject.approvalHistory.length === 0 ? (
                      <p className="text-slate-500">No review decisions recorded yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {activeProject.approvalHistory.map((h: any, idx: number) => (
                          <div
                            key={`${h.decidedAt}-${idx}`}
                            className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/70 pb-2"
                          >
                            <div>
                              <span className="font-mono uppercase text-[#00C2C7]">{h.decision}</span> · by{' '}
                              <span className="text-slate-200">{h.actor}</span> (v{h.version})
                              {h.note && <div className="text-slate-400">{h.note}</div>}
                            </div>
                            <span className="font-mono text-[10px] text-slate-500">{h.decidedAt}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Honest Provider Adapter Status Strip */}
      {adapterEntries.length > 0 && (
        <div className="rounded border border-slate-800 bg-slate-950 p-3">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Studio Media Adapter Readiness (Honest Runtime State)
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {adapterEntries.map(([key, info]) => (
              <div key={key} className="rounded border border-slate-800/90 bg-slate-900/40 p-2 text-[11px]">
                <div className="font-medium text-slate-200">{key}</div>
                <div className="font-mono text-[10px] text-slate-400">{info.model}</div>
                <div
                  className={`mt-1 font-mono text-[10px] ${
                    info.status === 'live_configured' ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {info.status}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
