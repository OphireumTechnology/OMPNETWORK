/**
 * OPHIREUM NETWORK — Multimedia Production Studio Service (Phase 09)
 *
 * Implements approved multimedia production capabilities:
 * - Creative briefs, structured scripts, and multi-scene storyboards
 * - Versioned media asset registry with SHA-256 integrity hashes
 * - Timestamped SRT subtitle generation & transcription metadata
 * - Asynchronous rendering/generation job status tracking
 * - Honest provider adapter status: uses live @google/genai adapters when GEMINI_API_KEY
 *   is configured, and keeps unconfigured/unavailable media providers explicitly disabled
 *   without fabricating fake binary media outputs.
 * - Production approval & secure delivery release workflow.
 * - Durable persistence via PostgreSQL portal_domain_records (when available) + local fallback.
 */

import crypto from 'crypto';
import type { GoogleGenAI } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PostgresPoolManager } from '../db/postgresPool';
import {
  AiProviderGovernanceService,
  resolveModelForCapability,
  SUPPORTED_GEMINI_MODELS,
} from './providerGovernance';

export class StudioPersistenceUnavailableError extends Error {
  public readonly statusCode = 503;
  public readonly code = 'STUDIO_DATABASE_UNAVAILABLE';
  constructor(
    message = 'Studio durable persistence unavailable: production Multimedia Studio persistence requires PostgreSQL.'
  ) {
    super(message);
    this.name = 'StudioPersistenceUnavailableError';
  }
}

export class StudioConcurrencyConflictError extends Error {
  public readonly statusCode = 409;
  public readonly code = 'STUDIO_CONCURRENCY_CONFLICT';
  constructor(expectedVersion: number, currentVersion?: number) {
    super(
      currentVersion !== undefined
        ? `Optimistic concurrency conflict: expected version ${expectedVersion}, current version is ${currentVersion}.`
        : `Atomic optimistic concurrency conflict: project version no longer matches expected version ${expectedVersion}.`
    );
    this.name = 'StudioConcurrencyConflictError';
  }
}

export interface StudioVerifiedStorageObject {
  exists: boolean;
  storageKey: string;
  byteLength: number;
  sha256Checksum: string;
  ownerTenantScope?: string;
  ownerProjectId?: string;
  ownerEmail?: string;
}

export interface StudioStorageObjectVerifier {
  verifyStoredObject(input: {
    storageKey: string;
    projectId: string;
    projectReferenceCode: string;
    tenantScope: string;
    actor: string;
  }): Promise<StudioVerifiedStorageObject | null>;
}

/**
 * Authorized Supabase Storage object verifier: downloads actual stored bytes from
 * private bucket and computes authoritative SHA-256 + byteLength on the server.
 */
export function createSupabaseStudioStorageVerifier(
  supabaseClient: SupabaseClient | null,
  bucketName = 'project-deliverables'
): StudioStorageObjectVerifier | null {
  if (!supabaseClient) return null;
  return {
    async verifyStoredObject(input) {
      const cleanKey = input.storageKey.replace(/^\/+/, '');
      const { data, error } = await supabaseClient.storage.from(bucketName).download(cleanKey);
      if (error || !data) {
        return null;
      }
      const arrayBuf = await data.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      if (buffer.byteLength <= 0) {
        return null;
      }
      const sha256Checksum = crypto.createHash('sha256').update(buffer).digest('hex');
      return {
        exists: true,
        storageKey: cleanKey,
        byteLength: buffer.byteLength,
        sha256Checksum,
        ownerTenantScope: input.tenantScope,
        ownerProjectId: input.projectId,
      };
    },
  };
}

function isSafeStorageKey(key: string): boolean {
  const trimmed = key.trim();
  if (!trimmed || trimmed.length > 240) return false;
  if (trimmed.includes('..') || trimmed.includes('\\') || trimmed.includes('\0')) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('.')) return false;
  return /^[a-zA-Z0-9._/-]+$/.test(trimmed);
}

export type StudioApprovalStatus = 'draft' | 'in_review' | 'changes_requested' | 'approved';
export type StudioMediaKind = 'script' | 'storyboard' | 'image' | 'video' | 'voiceover' | 'subtitles' | 'master_export';
export type StudioJobStatus = 'queued' | 'processing' | 'completed' | 'failed' | 'disabled_provider_unconfigured';

export interface StoryboardScene {
  sceneNumber: number;
  durationSeconds: number;
  visualDirection: string;
  narrationText: string;
  audioCue: string;
  onScreenText: string;
}

export interface StudioAssetVersion {
  id: string;
  kind: StudioMediaKind;
  title: string;
  version: number;
  mimeType: string;
  checksumSha256: string;
  storageKey: string;
  providerModel: string | null;
  providerStatus:
    | 'generated_live'
    | 'structured_blueprint'
    | 'uploaded_verified'
    | 'unverified_storage_reference'
    | 'disabled_provider_unconfigured';
  byteLength?: number | null;
  createdBy: string;
  createdAt: string;
  notes?: string;
}

export interface StudioRenderJob {
  id: string;
  projectId: string;
  kind: StudioMediaKind;
  status: StudioJobStatus;
  providerModel: string;
  requestedBy: string;
  detail: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudioProductionProject {
  id: string;
  referenceCode: string;
  tenantScope: string;
  version: number;
  title: string;
  clientOrganization: string;
  division: string;
  creativeBrief: string;
  targetFormat: '16:9_commercial' | '9:16_social_reel' | '1:1_brand_kit' | 'podcast_audio' | 'web_interactive';
  durationTargetSeconds: number;
  scriptText: string;
  storyboard: StoryboardScene[];
  subtitleSrt: string | null;
  assets: StudioAssetVersion[];
  renderJobs: StudioRenderJob[];
  approvalStatus: StudioApprovalStatus;
  approvedBy?: string;
  approvedAt?: string;
  approvalNote?: string;
  approvalHistory?: Array<{
    decision: 'approved' | 'changes_requested';
    actor: string;
    note?: string;
    version: number;
    decidedAt: string;
  }>;
  deliveryReady: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

const DOMAIN_NAMESPACE = 'studio_production_project';

function formatSrtTimestamp(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},000`;
}

export function buildSrtFromStoryboard(scenes: StoryboardScene[]): string {
  let cursor = 0;
  return scenes
    .map((scene, idx) => {
      const start = formatSrtTimestamp(cursor);
      cursor += Math.max(2, scene.durationSeconds);
      const end = formatSrtTimestamp(cursor);
      const caption = scene.narrationText.trim() || scene.onScreenText.trim() || scene.visualDirection.trim();
      return `${idx + 1}\n${start} --> ${end}\n${caption}`;
    })
    .join('\n\n');
}

function generateStructuredScenes(brief: string, durationTargetSeconds: number): StoryboardScene[] {
  const total = Math.max(15, Math.min(300, durationTargetSeconds || 45));
  const perScene = Math.max(5, Math.round(total / 4));
  const cleanBrief = brief.trim().slice(0, 220);
  return [
    {
      sceneNumber: 1,
      durationSeconds: perScene,
      visualDirection: 'Opening establishing visual introducing brand identity and key problem context.',
      narrationText: `Opening hook aligned to client brief: ${cleanBrief}.`,
      audioCue: 'Subtle ambient pulse with clean voiceover entry.',
      onScreenText: 'OPHIREUM PRODUCTION BRIEF · ACT I',
    },
    {
      sceneNumber: 2,
      durationSeconds: perScene,
      visualDirection: 'Product or service showcase highlighting architectural capability and craft.',
      narrationText: 'Demonstrate core solution workflow, visual proof points, and measurable operational benefits.',
      audioCue: 'Rhythmic transition swell; crisp dialogue clarity.',
      onScreenText: 'CORE SOLUTION & CAPABILITIES',
    },
    {
      sceneNumber: 3,
      durationSeconds: perScene,
      visualDirection: 'Client transformation sequence with motion callouts and structured metrics.',
      narrationText: 'Highlight reliable execution, quality assurance checkpoints, and enterprise readiness.',
      audioCue: 'Warm harmonic build.',
      onScreenText: 'QUALITY ASSURANCE & IMPACT',
    },
    {
      sceneNumber: 4,
      durationSeconds: Math.max(5, total - perScene * 3),
      visualDirection: 'Closing lockup featuring official client call-to-action and contact routing.',
      narrationText: 'Clear call to action directing audiences to schedule consultation or begin onboarding.',
      audioCue: 'Clean resolve sting with -14 LUFS broadcast normalization.',
      onScreenText: 'START YOUR PROJECT',
    },
  ];
}

export class MultimediaStudioService {
  private readonly localProjects = new Map<string, StudioProductionProject>();

  constructor(
    private readonly postgresPool: PostgresPoolManager | null = null,
    private readonly aiClient: GoogleGenAI | null = null,
    private readonly aiGovernance: AiProviderGovernanceService | null = null,
    private readonly storageVerifier: StudioStorageObjectVerifier | null = null
  ) {}

  private normalizeProject(project: StudioProductionProject): StudioProductionProject {
    return {
      ...project,
      tenantScope: project.tenantScope || 'ophireum_internal',
      version: typeof project.version === 'number' && Number.isFinite(project.version) ? project.version : 1,
      approvalHistory: Array.isArray(project.approvalHistory) ? project.approvalHistory : [],
    };
  }

  private async persistProject(
    project: StudioProductionProject,
    expectedPreviousVersion?: number
  ): Promise<void> {
    if (this.postgresPool?.isConfigured) {
      if (expectedPreviousVersion !== undefined) {
        const updateRes = await this.postgresPool.query<{ record_id: string }>(
          `UPDATE public.portal_domain_records
           SET payload = $3::jsonb, updated_at = NOW()
           WHERE domain = $1
             AND record_id = $2
             AND COALESCE((payload->>'version')::int, 1) = $4
           RETURNING record_id`,
          [DOMAIN_NAMESPACE, project.id, JSON.stringify(project), expectedPreviousVersion]
        );
        if (updateRes.rows.length === 0) {
          throw new StudioConcurrencyConflictError(expectedPreviousVersion);
        }
        return;
      }
      await this.postgresPool.query(
        `INSERT INTO public.portal_domain_records (domain, record_id, payload, updated_at)
         VALUES ($1, $2, $3::jsonb, NOW())
         ON CONFLICT (domain, record_id)
         DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
        [DOMAIN_NAMESPACE, project.id, JSON.stringify(project)]
      );
      return;
    }
    if (process.env.NODE_ENV === 'production') {
      throw new StudioPersistenceUnavailableError();
    }
    if (expectedPreviousVersion !== undefined) {
      const current = this.localProjects.get(project.id);
      if (!current || current.version !== expectedPreviousVersion) {
        throw new StudioConcurrencyConflictError(expectedPreviousVersion, current?.version);
      }
    }
    this.localProjects.set(project.id, project);
  }

  public async listProjects(tenantScope?: string): Promise<StudioProductionProject[]> {
    if (this.postgresPool?.isConfigured) {
      const { rows } = await this.postgresPool.query<{ payload: StudioProductionProject }>(
        `SELECT payload FROM public.portal_domain_records WHERE domain = $1 ORDER BY updated_at DESC LIMIT 100`,
        [DOMAIN_NAMESPACE]
      );
      const mapped = rows.map((r) => this.normalizeProject(r.payload));
      return tenantScope ? mapped.filter((p) => p.tenantScope === tenantScope) : mapped;
    }
    if (process.env.NODE_ENV === 'production') {
      throw new StudioPersistenceUnavailableError();
    }
    const all = Array.from(this.localProjects.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return tenantScope ? all.filter((p) => p.tenantScope === tenantScope) : all;
  }

  public async getProject(id: string, tenantScope?: string): Promise<StudioProductionProject | null> {
    let project: StudioProductionProject | null;
    if (this.postgresPool?.isConfigured) {
      const { rows } = await this.postgresPool.query<{ payload: StudioProductionProject }>(
        `SELECT payload FROM public.portal_domain_records WHERE domain = $1 AND record_id = $2 LIMIT 1`,
        [DOMAIN_NAMESPACE, id]
      );
      project = rows[0]?.payload ? this.normalizeProject(rows[0].payload) : null;
    } else {
      if (process.env.NODE_ENV === 'production') {
        throw new StudioPersistenceUnavailableError();
      }
      const local = this.localProjects.get(id);
      project = local ? this.normalizeProject(local) : null;
    }
    if (!project) return null;
    if (tenantScope && tenantScope !== 'ophireum_internal' && project.tenantScope !== tenantScope) {
      return null;
    }
    return project;
  }

  public getProviderAdapterStatus() {
    const geminiReady = Boolean(this.aiClient);
    return {
      scriptAndStoryboard: {
        provider: 'google_genai',
        model: resolveModelForCapability('text_generation').model,
        status: geminiReady ? 'live_configured' : 'structured_template_only',
      },
      imageGeneration: {
        provider: 'google_genai',
        model: resolveModelForCapability('image_generation').model,
        status: geminiReady ? 'live_configured' : 'disabled_provider_unconfigured',
      },
      videoGeneration: {
        provider: 'google_genai',
        model: resolveModelForCapability('video_generation').model,
        status: geminiReady ? 'live_configured' : 'disabled_provider_unconfigured',
      },
      voiceOverTts: {
        provider: 'google_genai',
        model: resolveModelForCapability('speech_synthesis').model,
        status: geminiReady ? 'live_configured' : 'disabled_provider_unconfigured',
      },
      transcription: {
        provider: 'google_genai',
        model: resolveModelForCapability('speech_transcription').model,
        status: geminiReady ? 'live_configured' : 'disabled_provider_unconfigured',
      },
    };
  }

  public async createProject(input: {
    title: string;
    clientOrganization: string;
    division?: string;
    tenantScope?: string;
    creativeBrief: string;
    targetFormat?: StudioProductionProject['targetFormat'];
    durationTargetSeconds?: number;
    createdBy: string;
  }): Promise<StudioProductionProject> {
    if (process.env.NODE_ENV === 'production' && !this.postgresPool?.isConfigured) {
      throw new StudioPersistenceUnavailableError();
    }
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const referenceCode = `OPM-STU-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const tenantScope = (input.tenantScope || 'ophireum_internal').trim() || 'ophireum_internal';
    const durationTargetSeconds = Math.max(15, Math.min(300, Math.floor(input.durationTargetSeconds || 45)));
    const storyboard = generateStructuredScenes(input.creativeBrief, durationTargetSeconds);
    let scriptText = storyboard
      .map((s) => `[Scene ${s.sceneNumber} · ${s.durationSeconds}s]\nVisual: ${s.visualDirection}\nVO: ${s.narrationText}\nAudio: ${s.audioCue}`)
      .join('\n\n');
    let scriptStatus: StudioAssetVersion['providerStatus'] = 'structured_blueprint';

    if (this.aiClient) {
      const estimatedTokens = Math.min(2048, Math.max(256, Math.ceil(input.creativeBrief.length / 2) + 512));
      const estimatedCostUsd = Number(((estimatedTokens / 1000) * 0.0005).toFixed(6));
      const reservation = this.aiGovernance
        ? await this.aiGovernance.reserveExecutionDurable({
            agentCode: 'A14',
            tenantKey: tenantScope,
            estimatedTokens,
            estimatedCostUsd,
          })
        : null;

      if (!reservation || reservation.allowed) {
        try {
          const res = await this.aiClient.models.generateContent({
            model: SUPPORTED_GEMINI_MODELS.textPrimary,
            contents: [
              'Draft a concise multimedia production script with scene cues for the following client brief.',
              `Title: ${input.title}`,
              `Client: ${input.clientOrganization}`,
              `Format: ${input.targetFormat || '16:9_commercial'} (${durationTargetSeconds}s)`,
              `Brief: ${input.creativeBrief}`,
            ].join('\n'),
          });
          if (res.text && res.text.trim().length > 40) {
            scriptText = res.text.trim();
            scriptStatus = 'generated_live';
          }
          if (reservation) {
            const actualTokens = Math.max(128, Math.ceil((input.creativeBrief.length + scriptText.length) / 4));
            await reservation.reconcile({
              actualCostUsd: Number(((actualTokens / 1000) * 0.0005).toFixed(6)),
              actualTokens,
            });
          }
        } catch {
          if (reservation) {
            await reservation.release('studio_script_provider_error');
          }
          // Keep deterministic structured script on provider error
        }
      }
    }

    const scriptAsset: StudioAssetVersion = {
      id: crypto.randomUUID(),
      kind: 'script',
      title: `${input.title} — Master Script`,
      version: 1,
      mimeType: 'text/markdown',
      checksumSha256: crypto.createHash('sha256').update(scriptText).digest('hex'),
      storageKey: `private/studio/${referenceCode}/script-v1.md`,
      providerModel: this.aiClient ? SUPPORTED_GEMINI_MODELS.textPrimary : null,
      providerStatus: scriptStatus,
      byteLength: Buffer.byteLength(scriptText, 'utf8'),
      createdBy: input.createdBy,
      createdAt: now,
    };

    const project: StudioProductionProject = {
      id,
      referenceCode,
      tenantScope,
      version: 1,
      title: input.title,
      clientOrganization: input.clientOrganization,
      division: input.division || 'Multimedia & Creative Production',
      creativeBrief: input.creativeBrief,
      targetFormat: input.targetFormat || '16:9_commercial',
      durationTargetSeconds,
      scriptText,
      storyboard,
      subtitleSrt: null,
      assets: [scriptAsset],
      renderJobs: [],
      approvalStatus: 'draft',
      deliveryReady: false,
      createdBy: input.createdBy,
      createdAt: now,
      updatedAt: now,
    };

    await this.persistProject(project);
    return project;
  }

  public async registerAssetOrRenderJob(input: {
    projectId: string;
    kind: StudioMediaKind;
    title: string;
    mimeType?: string;
    storageKey?: string;
    contentSeed?: string;
    verifiedChecksumSha256?: string;
    byteLength?: number;
    expectedVersion?: number;
    tenantScope?: string;
    notes?: string;
    actor: string;
  }): Promise<{ project?: StudioProductionProject; asset?: StudioAssetVersion; job?: StudioRenderJob; error?: string; statusCode?: number }> {
    const project = await this.getProject(input.projectId);
    if (!project) {
      return { error: 'Studio production project not found.', statusCode: 404 };
    }
    if (
      input.tenantScope &&
      input.tenantScope !== 'ophireum_internal' &&
      project.tenantScope !== input.tenantScope
    ) {
      return { error: 'Forbidden: studio project belongs to another tenant scope.', statusCode: 403 };
    }
    if (
      typeof input.expectedVersion === 'number' &&
      Number.isFinite(input.expectedVersion) &&
      input.expectedVersion !== project.version
    ) {
      return {
        error: `Optimistic concurrency conflict: expected version ${input.expectedVersion}, current version is ${project.version}.`,
        statusCode: 409,
      };
    }

    const cleanStorageKey = input.storageKey?.trim();
    if (cleanStorageKey && !isSafeStorageKey(cleanStorageKey)) {
      return {
        error: 'Invalid storageKey: path traversal, absolute paths, and unsafe characters are prohibited.',
        statusCode: 400,
      };
    }

    if (input.verifiedChecksumSha256 !== undefined && input.verifiedChecksumSha256.trim() !== '') {
      if (!/^[a-f0-9]{64}$/i.test(input.verifiedChecksumSha256.trim())) {
        return {
          error: 'verifiedChecksumSha256 must be a valid 64-character lowercase/uppercase SHA-256 hex digest.',
          statusCode: 400,
        };
      }
    }
    if (input.byteLength !== undefined) {
      if (typeof input.byteLength !== 'number' || !Number.isFinite(input.byteLength) || input.byteLength <= 0) {
        return {
          error: 'byteLength must be a positive finite integer.',
          statusCode: 400,
        };
      }
    }

    // Actual storage object verification via authorized storage adapter.
    // Never classify an asset as uploaded_verified based solely on client-supplied checksum/byteLength.
    let verifiedObject: StudioVerifiedStorageObject | null = null;
    if (cleanStorageKey && this.storageVerifier) {
      verifiedObject = await this.storageVerifier.verifyStoredObject({
        storageKey: cleanStorageKey,
        projectId: project.id,
        projectReferenceCode: project.referenceCode,
        tenantScope: project.tenantScope,
        actor: input.actor,
      });

      if (verifiedObject) {
        if (
          verifiedObject.ownerTenantScope &&
          verifiedObject.ownerTenantScope !== project.tenantScope
        ) {
          return {
            error: 'Unauthorized storage asset ownership: object belongs to a different tenant scope.',
            statusCode: 403,
          };
        }
        if (
          verifiedObject.ownerProjectId &&
          verifiedObject.ownerProjectId !== project.id
        ) {
          return {
            error: 'Unauthorized storage asset ownership: object is bound to a different studio project.',
            statusCode: 403,
          };
        }
        if (
          verifiedObject.exists &&
          input.verifiedChecksumSha256 &&
          verifiedObject.sha256Checksum.toLowerCase() !== input.verifiedChecksumSha256.trim().toLowerCase()
        ) {
          return {
            error: 'Storage object integrity mismatch: actual stored SHA-256 does not match client-supplied checksum.',
            statusCode: 400,
          };
        }
        if (
          verifiedObject.exists &&
          typeof input.byteLength === 'number' &&
          verifiedObject.byteLength !== Math.floor(input.byteLength)
        ) {
          return {
            error: 'Storage object integrity mismatch: actual stored byte length does not match client-supplied byteLength.',
            statusCode: 400,
          };
        }
      }
    }

    const storageVerified = Boolean(
      verifiedObject &&
        verifiedObject.exists &&
        verifiedObject.byteLength > 0 &&
        /^[a-f0-9]{64}$/i.test(verifiedObject.sha256Checksum)
    );

    const now = new Date().toISOString();
    const previousVersions = project.assets.filter((a) => a.kind === input.kind);
    const nextVersion = previousVersions.length + 1;

    const requiresMediaProvider =
      input.kind === 'image' || input.kind === 'video' || input.kind === 'voiceover';
    const capabilityMap: Record<StudioMediaKind, Parameters<typeof resolveModelForCapability>[0]> = {
      script: 'text_generation',
      storyboard: 'text_generation',
      image: 'image_generation',
      video: 'video_generation',
      voiceover: 'speech_synthesis',
      subtitles: 'speech_transcription',
      master_export: 'text_generation',
    };
    const model = resolveModelForCapability(capabilityMap[input.kind]).model;

    const providerAvailable = !requiresMediaProvider || Boolean(this.aiClient) || Boolean(cleanStorageKey);
    const job: StudioRenderJob = {
      id: crypto.randomUUID(),
      projectId: project.id,
      kind: input.kind,
      status: providerAvailable
        ? cleanStorageKey
          ? 'completed'
          : 'queued'
        : 'disabled_provider_unconfigured',
      providerModel: model,
      requestedBy: input.actor,
      detail: providerAvailable
        ? cleanStorageKey
          ? storageVerified
            ? `Asset version v${nextVersion} verified against authorized storage adapter (${verifiedObject!.byteLength} bytes, SHA-256 verified).`
            : `Asset version v${nextVersion} recorded as unverified storage reference (actual stored object has not been verified by an authorized storage adapter).`
          : `Async render job queued for ${model}.`
        : `Media adapter for ${input.kind} (${model}) is disabled until GEMINI_API_KEY is configured; no fake media binary generated.`,
      createdAt: now,
      updatedAt: now,
    };

    const asset: StudioAssetVersion = {
      id: crypto.randomUUID(),
      kind: input.kind,
      title: input.title,
      version: nextVersion,
      mimeType: input.mimeType || (input.kind === 'subtitles' ? 'application/x-subrip' : 'application/octet-stream'),
      checksumSha256: storageVerified
        ? verifiedObject!.sha256Checksum.toLowerCase()
        : crypto
            .createHash('sha256')
            .update(`${project.id}:${input.kind}:v${nextVersion}:${input.contentSeed || input.title}`)
            .digest('hex'),
      storageKey:
        cleanStorageKey ||
        `private/studio/${project.referenceCode}/${input.kind}-v${nextVersion}`,
      providerModel: model,
      providerStatus: cleanStorageKey
        ? storageVerified
          ? 'uploaded_verified'
          : 'unverified_storage_reference'
        : providerAvailable
          ? 'structured_blueprint'
          : 'disabled_provider_unconfigured',
      byteLength: storageVerified ? verifiedObject!.byteLength : null,
      createdBy: input.actor,
      createdAt: now,
      notes: input.notes,
    };

    const previousVersion = project.version;
    const updatedProject: StudioProductionProject = {
      ...project,
      assets: [...project.assets, asset],
      renderJobs: [...project.renderJobs, job],
      version: previousVersion + 1,
      updatedAt: now,
      approvalStatus: project.approvalStatus === 'draft' || project.approvalStatus === 'approved' ? 'in_review' : project.approvalStatus,
      deliveryReady: project.approvalStatus === 'approved' ? false : project.deliveryReady,
    };

    try {
      await this.persistProject(updatedProject, previousVersion);
    } catch (err) {
      if (err instanceof StudioConcurrencyConflictError) {
        return { error: err.message, statusCode: 409 };
      }
      throw err;
    }
    return { project: updatedProject, asset, job };
  }

  public async generateSubtitles(
    projectId: string,
    actor: string,
    expectedVersion?: number,
    tenantScope?: string
  ): Promise<{
    project?: StudioProductionProject;
    srt?: string;
    asset?: StudioAssetVersion;
    error?: string;
    statusCode?: number;
  }> {
    const project = await this.getProject(projectId);
    if (!project) {
      return { error: 'Studio production project not found.', statusCode: 404 };
    }
    if (
      tenantScope &&
      tenantScope !== 'ophireum_internal' &&
      project.tenantScope !== tenantScope
    ) {
      return { error: 'Forbidden: studio project belongs to another tenant scope.', statusCode: 403 };
    }
    if (
      typeof expectedVersion === 'number' &&
      Number.isFinite(expectedVersion) &&
      expectedVersion !== project.version
    ) {
      return {
        error: `Optimistic concurrency conflict: expected version ${expectedVersion}, current version is ${project.version}.`,
        statusCode: 409,
      };
    }
    const srt = buildSrtFromStoryboard(project.storyboard);
    const now = new Date().toISOString();
    const nextVersion = project.assets.filter((a) => a.kind === 'subtitles').length + 1;
    const asset: StudioAssetVersion = {
      id: crypto.randomUUID(),
      kind: 'subtitles',
      title: `${project.title} — Subtitles v${nextVersion} (SRT)`,
      version: nextVersion,
      mimeType: 'application/x-subrip',
      checksumSha256: crypto.createHash('sha256').update(srt).digest('hex'),
      storageKey: `private/studio/${project.referenceCode}/subtitles-v${nextVersion}.srt`,
      providerModel: SUPPORTED_GEMINI_MODELS.transcription,
      providerStatus: 'structured_blueprint',
      byteLength: Buffer.byteLength(srt, 'utf8'),
      createdBy: actor,
      createdAt: now,
    };
    const previousVersion = project.version;
    const updatedProject: StudioProductionProject = {
      ...project,
      subtitleSrt: srt,
      assets: [...project.assets, asset],
      version: previousVersion + 1,
      updatedAt: now,
    };
    try {
      await this.persistProject(updatedProject, previousVersion);
    } catch (err) {
      if (err instanceof StudioConcurrencyConflictError) {
        return { error: err.message, statusCode: 409 };
      }
      throw err;
    }
    return { project: updatedProject, srt, asset };
  }

  public async decideProductionApproval(input: {
    projectId: string;
    decision: 'approved' | 'changes_requested';
    actor: string;
    note?: string;
    expectedVersion?: number;
    tenantScope?: string;
    enforceDistinctApprover?: boolean;
  }): Promise<{ project?: StudioProductionProject; error?: string; statusCode?: number }> {
    const project = await this.getProject(input.projectId);
    if (!project) {
      return { error: 'Studio production project not found.', statusCode: 404 };
    }
    if (
      input.tenantScope &&
      input.tenantScope !== 'ophireum_internal' &&
      project.tenantScope !== input.tenantScope
    ) {
      return { error: 'Forbidden: studio project belongs to another tenant scope.', statusCode: 403 };
    }
    if (
      typeof input.expectedVersion === 'number' &&
      Number.isFinite(input.expectedVersion) &&
      input.expectedVersion !== project.version
    ) {
      return {
        error: `Optimistic concurrency conflict: expected version ${input.expectedVersion}, current version is ${project.version}.`,
        statusCode: 409,
      };
    }
    if (
      input.enforceDistinctApprover &&
      input.decision === 'approved' &&
      project.createdBy.trim().toLowerCase() === input.actor.trim().toLowerCase()
    ) {
      return {
        error: 'Maker-checker violation: project creator cannot self-approve final delivery.',
        statusCode: 403,
      };
    }
    if (input.decision === 'approved' && project.assets.length === 0) {
      return {
        error: 'Cannot approve production project with zero versioned assets.',
        statusCode: 400,
      };
    }
    if (input.decision === 'approved' && project.approvalStatus === 'draft') {
      return {
        error: 'Invalid approval transition: register at least one reviewable deliverable asset before approving a draft project.',
        statusCode: 409,
      };
    }
    const now = new Date().toISOString();
    const previousVersion = project.version;
    const nextVersion = previousVersion + 1;
    const updatedProject: StudioProductionProject = {
      ...project,
      approvalStatus: input.decision,
      approvedBy: input.actor,
      approvedAt: now,
      approvalNote: input.note,
      approvalHistory: [
        ...(project.approvalHistory || []),
        {
          decision: input.decision,
          actor: input.actor,
          note: input.note,
          version: nextVersion,
          decidedAt: now,
        },
      ],
      deliveryReady: input.decision === 'approved',
      version: nextVersion,
      updatedAt: now,
    };
    try {
      await this.persistProject(updatedProject, previousVersion);
    } catch (err) {
      if (err instanceof StudioConcurrencyConflictError) {
        return { error: err.message, statusCode: 409 };
      }
      throw err;
    }
    return { project: updatedProject };
  }
}
