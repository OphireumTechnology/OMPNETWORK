/**
 * OPHIREUM NETWORK — Durable Multi-Replica AI Provider Reliability & Cost Governance
 * (Phase 58 + Master Recovery 17.0 Phase 11)
 *
 * Enforces:
 * - Explicit response origin classification:
 *     LIVE_PROVIDER_RESPONSE | DEVELOPMENT_SIMULATION | PROVIDER_UNAVAILABLE
 * - PostgreSQL-backed durable global, per-agent, and per-tenant limits, spend totals,
 *   atomic budget & concurrency reservations (using transactional advisory lock 7567010),
 *   actual usage reconciliation, expired reservation recovery, multi-replica kill-switch
 *   consistency, and append-only administrative limit audit logging (Migration 010).
 * - Strict numeric configuration validation rejecting NaN, Infinity, and negative/out-of-range caps.
 * - Fail-closed enforcement when configured governance storage is unavailable.
 * - Backward-compatible synchronous local API for isolated non-DB unit tests.
 */

import crypto from 'crypto';
import type { PgQueryable, PostgresPoolManager } from '../db/postgresPool';
import { logStructured } from '../logger';

export type AiProviderExecutionClassification =
  | 'LIVE_PROVIDER_RESPONSE'
  | 'DEVELOPMENT_SIMULATION'
  | 'PROVIDER_UNAVAILABLE';

export type AiGovernanceScopeType = 'global' | 'agent' | 'tenant';

export interface AiGovernanceLimitConfig {
  scopeKey: string;
  scopeType: AiGovernanceScopeType;
  maxTokensPerRequest: number;
  dailySpendCapUsd: number;
  monthlySpendCapUsd: number;
  maxConcurrentExecutions: number;
  emergencySuspended: boolean;
  suspensionReason?: string;
  updatedBy?: string;
  updatedAt: string;
}

export type AiGovernanceDenialCode =
  | 'AI_EMERGENCY_SUSPENDED'
  | 'AI_CONCURRENCY_EXCEEDED'
  | 'AI_TOKEN_LIMIT_EXCEEDED'
  | 'AI_BUDGET_EXCEEDED'
  | 'AI_GOVERNANCE_UNAVAILABLE';

export interface AiGovernanceCheckResult {
  allowed: boolean;
  code?: AiGovernanceDenialCode;
  reason?: string;
  effectiveLimit: AiGovernanceLimitConfig;
}

export interface AiGovernanceReservationResult {
  allowed: boolean;
  code?: AiGovernanceDenialCode;
  reason?: string;
  reservationId?: string;
  effectiveLimit?: AiGovernanceLimitConfig;
  reconcile: (actual: { actualCostUsd: number; actualTokens?: number }) => Promise<void>;
  release: (reason?: string) => Promise<void>;
}

export interface AiGovernanceLimitPatchInput {
  scopeType?: AiGovernanceScopeType;
  maxTokensPerRequest?: unknown;
  dailySpendCapUsd?: unknown;
  monthlySpendCapUsd?: unknown;
  maxConcurrentExecutions?: unknown;
  emergencySuspended?: unknown;
  suspensionReason?: string;
  updatedBy?: string;
}

export interface ValidatedGovernanceLimitPatch {
  scopeType?: AiGovernanceScopeType;
  maxTokensPerRequest?: number;
  dailySpendCapUsd?: number;
  monthlySpendCapUsd?: number;
  maxConcurrentExecutions?: number;
  emergencySuspended?: boolean;
  suspensionReason?: string;
  updatedBy?: string;
}

export interface AiProviderGovernanceOptions {
  postgresPool?: PostgresPoolManager | null;
  replicaId?: string;
  /** When true (default whenever postgresPool is configured), DB failures fail closed */
  strictStorage?: boolean;
}

const GOVERNANCE_ADVISORY_LOCK_KEY = 7567010;
const DEFAULT_RESERVATION_LEASE_MS = 60_000;
const SCOPE_KEY_PATTERN = /^[a-zA-Z0-9:._-]{1,64}$/;

export const SUPPORTED_GEMINI_MODELS = Object.freeze({
  textPrimary: process.env.GEMINI_TEXT_MODEL || 'gemini-4-hydrogen',
  textReasoning: process.env.GEMINI_REASONING_MODEL || 'gemini-4-neon',
  deepReasoning: process.env.GEMINI_DEEP_REASONING_MODEL || 'gemini-4-carbon',
  liveVoice: process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live',
  transcription: process.env.GEMINI_TRANSCRIBE_MODEL || 'gemini-3.5-transcribe',
  tts: process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-lite-tts',
  embedding: process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-2',
  imageGeneration: process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-lite-image',
  imageHighQuality: process.env.GEMINI_HQ_IMAGE_MODEL || 'gemini-nano-banana-2.1',
  videoGeneration: process.env.GEMINI_VIDEO_MODEL || 'gemini-omni-1.2-flash',
});

export type GeminiCapability =
  | 'text_generation'
  | 'structured_output'
  | 'tool_calling'
  | 'deep_reasoning'
  | 'live_voice'
  | 'speech_transcription'
  | 'speech_synthesis'
  | 'embeddings'
  | 'image_generation'
  | 'video_generation';

export interface GeminiCapabilitySpec {
  capability: GeminiCapability;
  primaryModel: string;
  fallbackModel: string | null;
  requiresPaidTier: boolean;
  apiSurface: 'models.generateContent' | 'live.connect' | 'models.embedContent' | 'interactions.create';
  deprecatedSamplingParamsForbidden: boolean;
}

export const GEMINI_CAPABILITY_MATRIX: Readonly<Record<GeminiCapability, GeminiCapabilitySpec>> = Object.freeze({
  text_generation: {
    capability: 'text_generation',
    primaryModel: SUPPORTED_GEMINI_MODELS.textPrimary,
    fallbackModel: SUPPORTED_GEMINI_MODELS.textReasoning,
    requiresPaidTier: false,
    apiSurface: 'models.generateContent',
    deprecatedSamplingParamsForbidden: true,
  },
  structured_output: {
    capability: 'structured_output',
    primaryModel: SUPPORTED_GEMINI_MODELS.textPrimary,
    fallbackModel: SUPPORTED_GEMINI_MODELS.textReasoning,
    requiresPaidTier: false,
    apiSurface: 'models.generateContent',
    deprecatedSamplingParamsForbidden: true,
  },
  tool_calling: {
    capability: 'tool_calling',
    primaryModel: SUPPORTED_GEMINI_MODELS.textPrimary,
    fallbackModel: SUPPORTED_GEMINI_MODELS.textReasoning,
    requiresPaidTier: false,
    apiSurface: 'models.generateContent',
    deprecatedSamplingParamsForbidden: true,
  },
  deep_reasoning: {
    capability: 'deep_reasoning',
    primaryModel: SUPPORTED_GEMINI_MODELS.textReasoning,
    fallbackModel: SUPPORTED_GEMINI_MODELS.textPrimary,
    requiresPaidTier: true,
    apiSurface: 'models.generateContent',
    deprecatedSamplingParamsForbidden: true,
  },
  live_voice: {
    capability: 'live_voice',
    primaryModel: SUPPORTED_GEMINI_MODELS.liveVoice,
    fallbackModel: null,
    requiresPaidTier: false,
    apiSurface: 'live.connect',
    deprecatedSamplingParamsForbidden: false,
  },
  speech_transcription: {
    capability: 'speech_transcription',
    primaryModel: SUPPORTED_GEMINI_MODELS.transcription,
    fallbackModel: SUPPORTED_GEMINI_MODELS.textPrimary,
    requiresPaidTier: false,
    apiSurface: 'models.generateContent',
    deprecatedSamplingParamsForbidden: false,
  },
  speech_synthesis: {
    capability: 'speech_synthesis',
    primaryModel: SUPPORTED_GEMINI_MODELS.tts,
    fallbackModel: null,
    requiresPaidTier: false,
    apiSurface: 'models.generateContent',
    deprecatedSamplingParamsForbidden: false,
  },
  embeddings: {
    capability: 'embeddings',
    primaryModel: SUPPORTED_GEMINI_MODELS.embedding,
    fallbackModel: null,
    requiresPaidTier: false,
    apiSurface: 'models.embedContent',
    deprecatedSamplingParamsForbidden: false,
  },
  image_generation: {
    capability: 'image_generation',
    primaryModel: SUPPORTED_GEMINI_MODELS.imageGeneration,
    fallbackModel: SUPPORTED_GEMINI_MODELS.imageHighQuality,
    requiresPaidTier: true,
    apiSurface: 'models.generateContent',
    deprecatedSamplingParamsForbidden: false,
  },
  video_generation: {
    capability: 'video_generation',
    primaryModel: SUPPORTED_GEMINI_MODELS.videoGeneration,
    fallbackModel: null,
    requiresPaidTier: true,
    apiSurface: 'interactions.create',
    deprecatedSamplingParamsForbidden: false,
  },
});

export function resolveModelForCapability(
  capability: GeminiCapability,
  options?: { preferFallback?: boolean }
): {
  capability: GeminiCapability;
  model: string;
  spec: GeminiCapabilitySpec;
} {
  const spec = GEMINI_CAPABILITY_MATRIX[capability];
  const model = options?.preferFallback && spec.fallbackModel ? spec.fallbackModel : spec.primaryModel;
  return { capability, model, spec };
}

function parseEnvNumber(
  raw: string | undefined,
  fallback: number,
  bounds: { min: number; max: number; integer?: boolean }
): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed)) return fallback;
  if (bounds.integer && !Number.isInteger(parsed)) return fallback;
  if (parsed < bounds.min || parsed > bounds.max) return fallback;
  return parsed;
}

function parseStrictFiniteNumber(value: unknown, fieldName: string): { ok: true; value: number } | { ok: false; error: string } {
  if (typeof value === 'boolean' || value === null || value === '') {
    return { ok: false, error: `${fieldName} must be a valid finite number.` };
  }
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) {
    return { ok: false, error: `${fieldName} must be a valid finite number (NaN/Infinity rejected).` };
  }
  return { ok: true, value: num };
}

export function validateGovernanceLimitPatch(
  scopeKey: string,
  raw: AiGovernanceLimitPatchInput
): { ok: true; scopeKey: string; patch: ValidatedGovernanceLimitPatch } | { ok: false; error: string } {
  const cleanScope = (scopeKey || '').trim();
  if (!cleanScope || !SCOPE_KEY_PATTERN.test(cleanScope)) {
    return {
      ok: false,
      error: 'scopeKey must be 1–64 characters using only letters, numbers, ":", ".", "_", or "-".',
    };
  }

  const patch: ValidatedGovernanceLimitPatch = {};

  if (raw.scopeType !== undefined) {
    if (!['global', 'agent', 'tenant'].includes(raw.scopeType)) {
      return { ok: false, error: 'scopeType must be "global", "agent", or "tenant".' };
    }
    patch.scopeType = raw.scopeType;
  }

  if (raw.maxTokensPerRequest !== undefined) {
    const res = parseStrictFiniteNumber(raw.maxTokensPerRequest, 'maxTokensPerRequest');
    if (res.ok === false) return { ok: false, error: res.error };
    if (!Number.isInteger(res.value) || res.value < 256 || res.value > 128_000) {
      return { ok: false, error: 'maxTokensPerRequest must be an integer between 256 and 128000.' };
    }
    patch.maxTokensPerRequest = res.value;
  }

  if (raw.dailySpendCapUsd !== undefined) {
    const res = parseStrictFiniteNumber(raw.dailySpendCapUsd, 'dailySpendCapUsd');
    if (res.ok === false) return { ok: false, error: res.error };
    if (res.value < 0 || res.value > 1_000_000) {
      return { ok: false, error: 'dailySpendCapUsd must be between 0 and 1000000.' };
    }
    patch.dailySpendCapUsd = Number(res.value.toFixed(6));
  }

  if (raw.monthlySpendCapUsd !== undefined) {
    const res = parseStrictFiniteNumber(raw.monthlySpendCapUsd, 'monthlySpendCapUsd');
    if (res.ok === false) return { ok: false, error: res.error };
    if (res.value < 0 || res.value > 10_000_000) {
      return { ok: false, error: 'monthlySpendCapUsd must be between 0 and 10000000.' };
    }
    patch.monthlySpendCapUsd = Number(res.value.toFixed(6));
  }

  if (
    patch.dailySpendCapUsd !== undefined &&
    patch.monthlySpendCapUsd !== undefined &&
    patch.monthlySpendCapUsd > 0 &&
    patch.dailySpendCapUsd > patch.monthlySpendCapUsd
  ) {
    return {
      ok: false,
      error: 'dailySpendCapUsd cannot exceed monthlySpendCapUsd.',
    };
  }

  if (raw.maxConcurrentExecutions !== undefined) {
    const res = parseStrictFiniteNumber(raw.maxConcurrentExecutions, 'maxConcurrentExecutions');
    if (res.ok === false) return { ok: false, error: res.error };
    if (!Number.isInteger(res.value) || res.value < 1 || res.value > 200) {
      return { ok: false, error: 'maxConcurrentExecutions must be an integer between 1 and 200.' };
    }
    patch.maxConcurrentExecutions = res.value;
  }

  if (raw.emergencySuspended !== undefined) {
    if (typeof raw.emergencySuspended !== 'boolean') {
      return { ok: false, error: 'emergencySuspended must be a boolean.' };
    }
    patch.emergencySuspended = raw.emergencySuspended;
  }

  if (raw.suspensionReason !== undefined) {
    patch.suspensionReason = String(raw.suspensionReason).trim().slice(0, 300);
  }
  if (raw.updatedBy !== undefined) {
    patch.updatedBy = String(raw.updatedBy).trim().slice(0, 160);
  }

  return { ok: true, scopeKey: cleanScope, patch };
}

function inferScopeType(scopeKey: string, explicit?: AiGovernanceScopeType): AiGovernanceScopeType {
  if (explicit) return explicit;
  if (scopeKey === 'global') return 'global';
  if (/^(A\d{2}|I\d{2}|INN-A\d{2})$/i.test(scopeKey)) return 'agent';
  return 'tenant';
}

function mapLimitRow(row: Record<string, any>): AiGovernanceLimitConfig {
  return {
    scopeKey: String(row.scope_key),
    scopeType: (row.scope_type as AiGovernanceScopeType) || inferScopeType(String(row.scope_key)),
    maxTokensPerRequest: Number(row.max_tokens_per_request),
    dailySpendCapUsd: Number(row.daily_spend_cap_usd),
    monthlySpendCapUsd: Number(row.monthly_spend_cap_usd),
    maxConcurrentExecutions: Number(row.max_concurrent_executions),
    emergencySuspended: Boolean(row.emergency_suspended),
    suspensionReason: row.suspension_reason ? String(row.suspension_reason) : undefined,
    updatedBy: row.updated_by ? String(row.updated_by) : undefined,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

export class AiProviderGovernanceService {
  private readonly limits = new Map<string, AiGovernanceLimitConfig>();
  private readonly dailySpendByScope = new Map<string, { day: string; usd: number }>();
  private readonly monthlySpendByScope = new Map<string, { month: string; usd: number }>();
  private readonly localReservations = new Map<
    string,
    {
      scopeKeys: string[];
      reservedUsd: number;
      expiresAtMs: number;
      status: 'reserved' | 'committed' | 'released' | 'expired';
    }
  >();
  private activeExecutions = 0;
  private readonly postgresPool: PostgresPoolManager | null;
  private readonly replicaId: string;
  private readonly strictStorage: boolean;

  constructor(options: AiProviderGovernanceOptions = {}) {
    this.postgresPool = options.postgresPool && options.postgresPool.isConfigured ? options.postgresPool : null;
    this.replicaId = options.replicaId || process.env.RAILWAY_REPLICA_ID || `replica-${process.pid}`;
    this.strictStorage = options.strictStorage ?? Boolean(this.postgresPool);

    const now = new Date().toISOString();
    this.limits.set('global', {
      scopeKey: 'global',
      scopeType: 'global',
      maxTokensPerRequest: parseEnvNumber(process.env.AI_MAX_TOKENS_PER_REQUEST, 8192, {
        min: 256,
        max: 128_000,
        integer: true,
      }),
      dailySpendCapUsd: parseEnvNumber(process.env.AI_DAILY_SPEND_CAP_USD, 25, {
        min: 0,
        max: 1_000_000,
      }),
      monthlySpendCapUsd: parseEnvNumber(process.env.AI_MONTHLY_SPEND_CAP_USD, 500, {
        min: 0,
        max: 10_000_000,
      }),
      maxConcurrentExecutions: parseEnvNumber(process.env.AI_MAX_CONCURRENT_EXECUTIONS, 10, {
        min: 1,
        max: 200,
        integer: true,
      }),
      emergencySuspended: process.env.AI_EMERGENCY_SUSPENDED === 'true',
      suspensionReason:
        process.env.AI_EMERGENCY_SUSPENDED === 'true' ? 'Environment emergency kill switch active' : undefined,
      updatedAt: now,
    });
  }

  get storageBackend(): 'postgres_durable' | 'memory_local' {
    return this.postgresPool ? 'postgres_durable' : 'memory_local';
  }

  private getScopeKeys(input: { agentCode?: string; tenantKey?: string }): string[] {
    const keys = ['global'];
    if (input.agentCode) keys.push(input.agentCode);
    if (input.tenantKey) {
      keys.push(input.tenantKey.startsWith('tenant:') ? input.tenantKey : `tenant:${input.tenantKey}`);
    }
    return Array.from(new Set(keys));
  }

  private buildNextLimit(scopeKey: string, patch: ValidatedGovernanceLimitPatch): AiGovernanceLimitConfig {
    const existing = this.limits.get(scopeKey) || {
      ...this.limits.get('global')!,
      scopeKey,
      scopeType: inferScopeType(scopeKey, patch.scopeType),
    };

    const nextDaily =
      patch.dailySpendCapUsd !== undefined ? Math.max(0, Number(patch.dailySpendCapUsd)) : existing.dailySpendCapUsd;
    const nextMonthly =
      patch.monthlySpendCapUsd !== undefined
        ? Math.max(0, Number(patch.monthlySpendCapUsd))
        : existing.monthlySpendCapUsd;

    return {
      ...existing,
      scopeType: patch.scopeType || existing.scopeType,
      maxTokensPerRequest:
        patch.maxTokensPerRequest !== undefined
          ? Math.max(256, Math.min(128_000, Math.round(patch.maxTokensPerRequest)))
          : existing.maxTokensPerRequest,
      dailySpendCapUsd: nextDaily,
      monthlySpendCapUsd: nextMonthly,
      maxConcurrentExecutions:
        patch.maxConcurrentExecutions !== undefined
          ? Math.max(1, Math.min(200, Math.round(patch.maxConcurrentExecutions)))
          : existing.maxConcurrentExecutions,
      emergencySuspended:
        patch.emergencySuspended !== undefined ? Boolean(patch.emergencySuspended) : existing.emergencySuspended,
      suspensionReason:
        patch.emergencySuspended === false
          ? undefined
          : patch.suspensionReason !== undefined
            ? patch.suspensionReason
            : existing.suspensionReason,
      updatedBy: patch.updatedBy || existing.updatedBy,
      updatedAt: new Date().toISOString(),
    };
  }

  // ---------------------------------------------------------------------------
  // Synchronous local methods (preserved for backward compatibility)
  // ---------------------------------------------------------------------------
  getLimit(scopeKey = 'global'): AiGovernanceLimitConfig {
    return this.limits.get(scopeKey) || this.limits.get('global')!;
  }

  listLimits(): AiGovernanceLimitConfig[] {
    return Array.from(this.limits.values());
  }

  updateLimit(
    scopeKey: string,
    patch: Partial<Omit<AiGovernanceLimitConfig, 'scopeKey' | 'updatedAt'>> & {
      scopeType?: AiGovernanceScopeType;
    }
  ): AiGovernanceLimitConfig {
    const validation = validateGovernanceLimitPatch(scopeKey, patch);
    if (validation.ok === false) {
      throw new Error(validation.error);
    }
    const next = this.buildNextLimit(validation.scopeKey, validation.patch);
    this.limits.set(validation.scopeKey, next);
    return next;
  }

  private expireLocalReservations(nowMs = Date.now()): number {
    let expired = 0;
    for (const entry of this.localReservations.values()) {
      if (entry.status === 'reserved' && entry.expiresAtMs <= nowMs) {
        entry.status = 'expired';
        expired += 1;
      }
    }
    return expired;
  }

  private getLocalActiveReservedForScope(scopeKey: string): { count: number; reservedUsd: number } {
    this.expireLocalReservations();
    let count = 0;
    let reservedUsd = 0;
    for (const entry of this.localReservations.values()) {
      if (entry.status === 'reserved' && entry.scopeKeys.includes(scopeKey)) {
        count += 1;
        reservedUsd += entry.reservedUsd;
      }
    }
    return { count, reservedUsd };
  }

  evaluateExecution(input: {
    agentCode?: string;
    tenantKey?: string;
    estimatedTokens?: number;
    estimatedCostUsd?: number;
  }): AiGovernanceCheckResult {
    this.expireLocalReservations();
    const globalCfg = this.getLimit('global');
    const agentCfg = input.agentCode ? this.limits.get(input.agentCode) : undefined;
    const tenantScopeKey = input.tenantKey
      ? input.tenantKey.startsWith('tenant:')
        ? input.tenantKey
        : `tenant:${input.tenantKey}`
      : undefined;
    const tenantCfg = tenantScopeKey ? this.limits.get(tenantScopeKey) : undefined;
    const estCost =
      input.estimatedCostUsd && Number.isFinite(input.estimatedCostUsd) && input.estimatedCostUsd > 0
        ? input.estimatedCostUsd
        : 0;

    for (const cfg of [globalCfg, agentCfg, tenantCfg].filter(Boolean) as AiGovernanceLimitConfig[]) {
      if (cfg.emergencySuspended) {
        return {
          allowed: false,
          code: 'AI_EMERGENCY_SUSPENDED',
          reason: cfg.suspensionReason || `AI execution suspended for scope ${cfg.scopeKey}.`,
          effectiveLimit: cfg,
        };
      }
      const localActive = this.getLocalActiveReservedForScope(cfg.scopeKey);
      const effectiveActive = this.activeExecutions + localActive.count;
      if (effectiveActive >= cfg.maxConcurrentExecutions) {
        return {
          allowed: false,
          code: 'AI_CONCURRENCY_EXCEEDED',
          reason: `Concurrent AI execution limit (${cfg.maxConcurrentExecutions}) reached for ${cfg.scopeKey}.`,
          effectiveLimit: cfg,
        };
      }
      if (input.estimatedTokens && input.estimatedTokens > cfg.maxTokensPerRequest) {
        return {
          allowed: false,
          code: 'AI_TOKEN_LIMIT_EXCEEDED',
          reason: `Estimated token usage (${input.estimatedTokens}) exceeds configured cap (${cfg.maxTokensPerRequest}) for ${cfg.scopeKey}.`,
          effectiveLimit: cfg,
        };
      }

      const today = new Date().toISOString().slice(0, 10);
      const month = today.slice(0, 7);
      const daily = this.dailySpendByScope.get(cfg.scopeKey);
      const monthly = this.monthlySpendByScope.get(cfg.scopeKey);
      const dailyUsed = (daily && daily.day === today ? daily.usd : 0) + localActive.reservedUsd;
      const monthlyUsed = (monthly && monthly.month === month ? monthly.usd : 0) + localActive.reservedUsd;

      if (cfg.dailySpendCapUsd > 0 && dailyUsed + estCost > cfg.dailySpendCapUsd + 1e-9) {
        return {
          allowed: false,
          code: 'AI_BUDGET_EXCEEDED',
          reason: `Daily AI spending cap ($${cfg.dailySpendCapUsd.toFixed(2)}) reached for ${cfg.scopeKey}.`,
          effectiveLimit: cfg,
        };
      }
      if (cfg.dailySpendCapUsd > 0 && dailyUsed >= cfg.dailySpendCapUsd) {
        return {
          allowed: false,
          code: 'AI_BUDGET_EXCEEDED',
          reason: `Daily AI spending cap ($${cfg.dailySpendCapUsd.toFixed(2)}) reached for ${cfg.scopeKey}.`,
          effectiveLimit: cfg,
        };
      }
      if (cfg.monthlySpendCapUsd > 0 && monthlyUsed + estCost > cfg.monthlySpendCapUsd + 1e-9) {
        return {
          allowed: false,
          code: 'AI_BUDGET_EXCEEDED',
          reason: `Monthly AI spending cap ($${cfg.monthlySpendCapUsd.toFixed(2)}) reached for ${cfg.scopeKey}.`,
          effectiveLimit: cfg,
        };
      }
      if (cfg.monthlySpendCapUsd > 0 && monthlyUsed >= cfg.monthlySpendCapUsd) {
        return {
          allowed: false,
          code: 'AI_BUDGET_EXCEEDED',
          reason: `Monthly AI spending cap ($${cfg.monthlySpendCapUsd.toFixed(2)}) reached for ${cfg.scopeKey}.`,
          effectiveLimit: cfg,
        };
      }
    }

    return { allowed: true, effectiveLimit: agentCfg || tenantCfg || globalCfg };
  }

  beginExecution(): () => void {
    this.activeExecutions += 1;
    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.activeExecutions = Math.max(0, this.activeExecutions - 1);
      }
    };
  }

  recordUsageCost(scopeKeys: string[], costUsd: number): void {
    if (!Number.isFinite(costUsd) || costUsd <= 0) return;
    const today = new Date().toISOString().slice(0, 10);
    const month = today.slice(0, 7);
    for (const key of new Set(['global', ...scopeKeys])) {
      const prevD = this.dailySpendByScope.get(key);
      this.dailySpendByScope.set(key, {
        day: today,
        usd: (prevD && prevD.day === today ? prevD.usd : 0) + costUsd,
      });
      const prevM = this.monthlySpendByScope.get(key);
      this.monthlySpendByScope.set(key, {
        month,
        usd: (prevM && prevM.month === month ? prevM.usd : 0) + costUsd,
      });
    }
  }

  getSnapshot() {
    this.expireLocalReservations();
    const today = new Date().toISOString().slice(0, 10);
    const month = today.slice(0, 7);
    const gDaily = this.dailySpendByScope.get('global');
    const gMonthly = this.monthlySpendByScope.get('global');
    const localGlobalActive = this.getLocalActiveReservedForScope('global');
    return {
      storageBackend: this.storageBackend,
      replicaId: this.replicaId,
      models: SUPPORTED_GEMINI_MODELS,
      activeExecutions: this.activeExecutions + localGlobalActive.count,
      reservedSpendUsd: Number(localGlobalActive.reservedUsd.toFixed(6)),
      globalDailySpendUsd: Number((gDaily && gDaily.day === today ? gDaily.usd : 0).toFixed(6)),
      globalMonthlySpendUsd: Number((gMonthly && gMonthly.month === month ? gMonthly.usd : 0).toFixed(6)),
      limits: this.listLimits(),
    };
  }

  // ---------------------------------------------------------------------------
  // Durable PostgreSQL Multi-Replica Governance Methods (Migration 007 + 010)
  // ---------------------------------------------------------------------------
  async hydrateFromPostgres(): Promise<void> {
    if (!this.postgresPool) return;
    try {
      const res = await this.postgresPool.query(
        `SELECT scope_key, scope_type, max_tokens_per_request, daily_spend_cap_usd,
                monthly_spend_cap_usd, max_concurrent_executions, emergency_suspended,
                suspension_reason, updated_by, updated_at
         FROM public.ai_usage_governance_limits
         ORDER BY scope_key ASC`
      );
      for (const row of res.rows) {
        const mapped = mapLimitRow(row);
        this.limits.set(mapped.scopeKey, mapped);
      }
    } catch (err: any) {
      logStructured('warn', 'ai_governance_hydrate_failed', {
        replicaId: this.replicaId,
        error: err?.message || String(err),
      });
    }
  }

  async updateLimitDurable(
    scopeKey: string,
    patch: AiGovernanceLimitPatchInput,
    auditReason?: string
  ): Promise<AiGovernanceLimitConfig> {
    const validation = validateGovernanceLimitPatch(scopeKey, patch);
    if (validation.ok === false) {
      throw new Error(validation.error);
    }

    if (!this.postgresPool) {
      return this.updateLimit(validation.scopeKey, validation.patch);
    }

    const updated = await this.postgresPool.withTransaction(
      async (tx) => {
        await tx.query('SELECT pg_advisory_xact_lock($1)', [GOVERNANCE_ADVISORY_LOCK_KEY]);
        const prevRes = await tx.query(
          `SELECT scope_key, scope_type, max_tokens_per_request, daily_spend_cap_usd,
                  monthly_spend_cap_usd, max_concurrent_executions, emergency_suspended,
                  suspension_reason, updated_by, updated_at
           FROM public.ai_usage_governance_limits
           WHERE scope_key = $1`,
          [validation.scopeKey]
        );
        const prevCfg = prevRes.rows[0] ? mapLimitRow(prevRes.rows[0]) : null;
        if (prevCfg) {
          this.limits.set(prevCfg.scopeKey, prevCfg);
        }

        const next = this.buildNextLimit(validation.scopeKey, validation.patch);
        await tx.query(
          `INSERT INTO public.ai_usage_governance_limits
             (scope_key, scope_type, max_tokens_per_request, daily_spend_cap_usd,
              monthly_spend_cap_usd, max_concurrent_executions, emergency_suspended,
              suspension_reason, updated_by, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
           ON CONFLICT (scope_key) DO UPDATE SET
             scope_type = EXCLUDED.scope_type,
             max_tokens_per_request = EXCLUDED.max_tokens_per_request,
             daily_spend_cap_usd = EXCLUDED.daily_spend_cap_usd,
             monthly_spend_cap_usd = EXCLUDED.monthly_spend_cap_usd,
             max_concurrent_executions = EXCLUDED.max_concurrent_executions,
             emergency_suspended = EXCLUDED.emergency_suspended,
             suspension_reason = EXCLUDED.suspension_reason,
             updated_by = EXCLUDED.updated_by,
             updated_at = NOW()`,
          [
            next.scopeKey,
            next.scopeType,
            next.maxTokensPerRequest,
            next.dailySpendCapUsd,
            next.monthlySpendCapUsd,
            next.maxConcurrentExecutions,
            next.emergencySuspended,
            next.suspensionReason ?? null,
            next.updatedBy ?? 'system',
          ]
        );

        // Append-only governance limit audit row (Migration 010)
        await tx.query(
          `INSERT INTO public.ai_governance_limit_audit
             (scope_key, scope_type, previous_config, new_config, changed_by, reason)
           VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6)`,
          [
            next.scopeKey,
            next.scopeType,
            prevCfg ? JSON.stringify(prevCfg) : null,
            JSON.stringify(next),
            next.updatedBy ?? 'system',
            auditReason || next.suspensionReason || 'Administrative governance update',
          ]
        );

        return next;
      },
      { role: 'super_admin' }
    );

    this.limits.set(updated.scopeKey, updated);
    return updated;
  }

  async recoverExpiredReservations(): Promise<number> {
    if (!this.postgresPool) {
      return this.expireLocalReservations();
    }
    const res = await this.postgresPool.withTransaction(
      async (tx) => {
        const updated = await tx.query<{ id: string }>(
          `UPDATE public.ai_governance_reservations
           SET status = 'expired',
               release_reason = COALESCE(release_reason, 'lease_expired_recovered'),
               finalized_at = NOW()
           WHERE status = 'reserved' AND expires_at <= NOW()
           RETURNING id`
        );
        return updated.rows.length;
      },
      { role: 'super_admin' }
    );
    return res;
  }

  private async loadEffectiveLimitsTx(
    tx: PgQueryable,
    scopeKeys: string[]
  ): Promise<AiGovernanceLimitConfig[]> {
    const res = await tx.query(
      `SELECT scope_key, scope_type, max_tokens_per_request, daily_spend_cap_usd,
              monthly_spend_cap_usd, max_concurrent_executions, emergency_suspended,
              suspension_reason, updated_by, updated_at
       FROM public.ai_usage_governance_limits
       WHERE scope_key = ANY($1::text[])`,
      [scopeKeys]
    );
    const byKey = new Map<string, AiGovernanceLimitConfig>();
    for (const row of res.rows) {
      const mapped = mapLimitRow(row);
      byKey.set(mapped.scopeKey, mapped);
      this.limits.set(mapped.scopeKey, mapped);
    }
    if (!byKey.has('global')) {
      byKey.set('global', this.getLimit('global'));
    }
    return scopeKeys.map((k) => byKey.get(k)).filter(Boolean) as AiGovernanceLimitConfig[];
  }

  async reserveExecutionDurable(input: {
    agentCode?: string;
    tenantKey?: string;
    estimatedTokens?: number;
    estimatedCostUsd?: number;
    leaseTtlMs?: number;
  }): Promise<AiGovernanceReservationResult> {
    const scopeKeys = this.getScopeKeys(input);
    const estTokens = Math.max(0, Math.round(Number(input.estimatedTokens || 0)));
    const estCost =
      input.estimatedCostUsd !== undefined && Number.isFinite(input.estimatedCostUsd) && input.estimatedCostUsd > 0
        ? Number(input.estimatedCostUsd.toFixed(6))
        : 0;
    const leaseTtlMs = Math.max(1_000, Math.min(300_000, Math.round(input.leaseTtlMs || DEFAULT_RESERVATION_LEASE_MS)));

    // Non-PG local path (tests / local dev without DATABASE_URL)
    if (!this.postgresPool) {
      const check = this.evaluateExecution({
        agentCode: input.agentCode,
        tenantKey: input.tenantKey,
        estimatedTokens: estTokens,
        estimatedCostUsd: estCost,
      });
      if (!check.allowed) {
        return {
          allowed: false,
          code: check.code,
          reason: check.reason,
          effectiveLimit: check.effectiveLimit,
          reconcile: async () => undefined,
          release: async () => undefined,
        };
      }
      const reservationId = crypto.randomUUID();
      this.localReservations.set(reservationId, {
        scopeKeys,
        reservedUsd: estCost,
        expiresAtMs: Date.now() + leaseTtlMs,
        status: 'reserved',
      });
      return {
        allowed: true,
        reservationId,
        effectiveLimit: check.effectiveLimit,
        reconcile: async (actual) => {
          await this.reconcileReservationDurable(reservationId, actual);
        },
        release: async (reason) => {
          await this.releaseReservationDurable(reservationId, reason);
        },
      };
    }

    // Durable PostgreSQL atomic reservation path
    try {
      const result = await this.postgresPool.withTransaction(
        async (tx) => {
          // Serialize reservation admission atomically across all Railway replicas
          await tx.query('SELECT pg_advisory_xact_lock($1)', [GOVERNANCE_ADVISORY_LOCK_KEY]);

          // 1. Recover any expired reservations before evaluating caps & concurrency
          await tx.query(
            `UPDATE public.ai_governance_reservations
             SET status = 'expired',
                 release_reason = COALESCE(release_reason, 'lease_expired_recovered'),
                 finalized_at = NOW()
             WHERE status = 'reserved' AND expires_at <= NOW()`
          );

          // 2. Load latest limits from PostgreSQL (guarantees cross-replica kill-switch consistency)
          const effectiveLimits = await this.loadEffectiveLimitsTx(tx, scopeKeys);
          const today = new Date().toISOString().slice(0, 10);
          const month = today.slice(0, 7);

          // 3. Load committed daily & monthly spend totals
          const totalsRes = await tx.query<{
            scope_key: string;
            period_type: string;
            spent_usd: string;
          }>(
            `SELECT scope_key, period_type, spent_usd::text AS spent_usd
             FROM public.ai_governance_usage_totals
             WHERE scope_key = ANY($1::text[])
               AND ((period_type = 'daily' AND period_key = $2)
                 OR (period_type = 'monthly' AND period_key = $3))`,
            [scopeKeys, today, month]
          );

          const dailyCommitted = new Map<string, number>();
          const monthlyCommitted = new Map<string, number>();
          for (const r of totalsRes.rows) {
            if (r.period_type === 'daily') dailyCommitted.set(r.scope_key, Number(r.spent_usd || 0));
            if (r.period_type === 'monthly') monthlyCommitted.set(r.scope_key, Number(r.spent_usd || 0));
          }

          // 4. Load currently active in-flight reservations across ALL replicas
          const activeRes = await tx.query<{
            scope_keys: string[];
            reserved_usd: string;
          }>(
            `SELECT scope_keys, reserved_usd::text AS reserved_usd
             FROM public.ai_governance_reservations
             WHERE status = 'reserved' AND expires_at > NOW()`
          );

          for (const cfg of effectiveLimits) {
            if (cfg.emergencySuspended) {
              return {
                allowed: false as const,
                code: 'AI_EMERGENCY_SUSPENDED' as const,
                reason: cfg.suspensionReason || `AI execution suspended for scope ${cfg.scopeKey}.`,
                effectiveLimit: cfg,
              };
            }

            if (estTokens > 0 && estTokens > cfg.maxTokensPerRequest) {
              return {
                allowed: false as const,
                code: 'AI_TOKEN_LIMIT_EXCEEDED' as const,
                reason: `Estimated token usage (${estTokens}) exceeds configured cap (${cfg.maxTokensPerRequest}) for ${cfg.scopeKey}.`,
                effectiveLimit: cfg,
              };
            }

            let activeCountForScope = 0;
            let activeReservedUsdForScope = 0;
            for (const row of activeRes.rows) {
              if (Array.isArray(row.scope_keys) && row.scope_keys.includes(cfg.scopeKey)) {
                activeCountForScope += 1;
                activeReservedUsdForScope += Number(row.reserved_usd || 0);
              }
            }

            if (activeCountForScope >= cfg.maxConcurrentExecutions) {
              return {
                allowed: false as const,
                code: 'AI_CONCURRENCY_EXCEEDED' as const,
                reason: `Concurrent AI execution limit (${cfg.maxConcurrentExecutions}) reached across replicas for ${cfg.scopeKey}.`,
                effectiveLimit: cfg,
              };
            }

            const projectedDaily = (dailyCommitted.get(cfg.scopeKey) || 0) + activeReservedUsdForScope + estCost;
            const currentDaily = (dailyCommitted.get(cfg.scopeKey) || 0) + activeReservedUsdForScope;
            if (
              cfg.dailySpendCapUsd > 0 &&
              (currentDaily >= cfg.dailySpendCapUsd || projectedDaily > cfg.dailySpendCapUsd + 1e-9)
            ) {
              return {
                allowed: false as const,
                code: 'AI_BUDGET_EXCEEDED' as const,
                reason: `Daily AI spending cap ($${cfg.dailySpendCapUsd.toFixed(2)}) reached for ${cfg.scopeKey}.`,
                effectiveLimit: cfg,
              };
            }

            const projectedMonthly = (monthlyCommitted.get(cfg.scopeKey) || 0) + activeReservedUsdForScope + estCost;
            const currentMonthly = (monthlyCommitted.get(cfg.scopeKey) || 0) + activeReservedUsdForScope;
            if (
              cfg.monthlySpendCapUsd > 0 &&
              (currentMonthly >= cfg.monthlySpendCapUsd || projectedMonthly > cfg.monthlySpendCapUsd + 1e-9)
            ) {
              return {
                allowed: false as const,
                code: 'AI_BUDGET_EXCEEDED' as const,
                reason: `Monthly AI spending cap ($${cfg.monthlySpendCapUsd.toFixed(2)}) reached for ${cfg.scopeKey}.`,
                effectiveLimit: cfg,
              };
            }
          }

          // 5. Atomically insert reservation row
          const expiresAt = new Date(Date.now() + leaseTtlMs).toISOString();
          const insertRes = await tx.query<{ id: string }>(
            `INSERT INTO public.ai_governance_reservations
               (scope_keys, agent_code, tenant_key, replica_id, estimated_tokens, reserved_usd, status, expires_at)
             VALUES ($1::text[], $2, $3, $4, $5, $6, 'reserved', $7::timestamptz)
             RETURNING id`,
            [
              scopeKeys,
              input.agentCode ?? null,
              input.tenantKey ?? null,
              this.replicaId,
              estTokens,
              estCost,
              expiresAt,
            ]
          );

          return {
            allowed: true as const,
            reservationId: insertRes.rows[0].id,
            effectiveLimit: effectiveLimits[effectiveLimits.length - 1] || this.getLimit('global'),
          };
        },
        { role: 'super_admin' }
      );

      if (!result.allowed) {
        return {
          allowed: false,
          code: result.code,
          reason: result.reason,
          effectiveLimit: result.effectiveLimit,
          reconcile: async () => undefined,
          release: async () => undefined,
        };
      }

      const reservationId = result.reservationId;
      let settled = false;
      return {
        allowed: true,
        reservationId,
        effectiveLimit: result.effectiveLimit,
        reconcile: async (actual) => {
          if (settled) return;
          settled = true;
          await this.reconcileReservationDurable(reservationId, actual);
        },
        release: async (reason) => {
          if (settled) return;
          settled = true;
          await this.releaseReservationDurable(reservationId, reason);
        },
      };
    } catch (err: any) {
      logStructured('error', 'ai_governance_storage_unavailable', {
        replicaId: this.replicaId,
        error: err?.message || String(err),
      });
      if (this.strictStorage) {
        return {
          allowed: false,
          code: 'AI_GOVERNANCE_UNAVAILABLE',
          reason:
            'Durable AI governance storage is temporarily unavailable; AI execution is restricted fail-closed until storage recovers.',
          effectiveLimit: this.getLimit('global'),
          reconcile: async () => undefined,
          release: async () => undefined,
        };
      }
      // Non-strict fallback only if explicitly opted out
      return {
        allowed: true,
        effectiveLimit: this.getLimit('global'),
        reconcile: async () => undefined,
        release: async () => undefined,
      };
    }
  }

  async reconcileReservationDurable(
    reservationId: string,
    actual: { actualCostUsd: number; actualTokens?: number }
  ): Promise<void> {
    const cleanCost =
      Number.isFinite(actual.actualCostUsd) && actual.actualCostUsd > 0
        ? Number(actual.actualCostUsd.toFixed(6))
        : 0;
    const cleanTokens =
      actual.actualTokens !== undefined && Number.isFinite(actual.actualTokens) && actual.actualTokens > 0
        ? Math.round(actual.actualTokens)
        : 0;

    if (!this.postgresPool) {
      const entry = this.localReservations.get(reservationId);
      if (!entry || entry.status !== 'reserved') return;
      entry.status = 'committed';
      if (cleanCost > 0) {
        this.recordUsageCost(entry.scopeKeys, cleanCost);
      }
      return;
    }

    await this.postgresPool.withTransaction(
      async (tx) => {
        await tx.query('SELECT pg_advisory_xact_lock($1)', [GOVERNANCE_ADVISORY_LOCK_KEY]);
        const updated = await tx.query<{ scope_keys: string[] }>(
          `UPDATE public.ai_governance_reservations
           SET status = 'committed',
               actual_usd = $2,
               actual_tokens = $3,
               finalized_at = NOW()
           WHERE id = $1::uuid AND status = 'reserved'
           RETURNING scope_keys`,
          [reservationId, cleanCost, cleanTokens]
        );
        if (updated.rows.length === 0) return;

        const scopeKeys = Array.from(new Set(['global', ...(updated.rows[0].scope_keys || [])]));
        const today = new Date().toISOString().slice(0, 10);
        const month = today.slice(0, 7);

        for (const scopeKey of scopeKeys) {
          await tx.query(
            `INSERT INTO public.ai_governance_usage_totals
               (scope_key, period_type, period_key, spent_usd, total_tokens, request_count, updated_at)
             VALUES ($1, 'daily', $2, $3, $4, 1, NOW())
             ON CONFLICT (scope_key, period_type, period_key) DO UPDATE SET
               spent_usd = public.ai_governance_usage_totals.spent_usd + EXCLUDED.spent_usd,
               total_tokens = public.ai_governance_usage_totals.total_tokens + EXCLUDED.total_tokens,
               request_count = public.ai_governance_usage_totals.request_count + 1,
               updated_at = NOW()`,
            [scopeKey, today, cleanCost, cleanTokens]
          );
          await tx.query(
            `INSERT INTO public.ai_governance_usage_totals
               (scope_key, period_type, period_key, spent_usd, total_tokens, request_count, updated_at)
             VALUES ($1, 'monthly', $2, $3, $4, 1, NOW())
             ON CONFLICT (scope_key, period_type, period_key) DO UPDATE SET
               spent_usd = public.ai_governance_usage_totals.spent_usd + EXCLUDED.spent_usd,
               total_tokens = public.ai_governance_usage_totals.total_tokens + EXCLUDED.total_tokens,
               request_count = public.ai_governance_usage_totals.request_count + 1,
               updated_at = NOW()`,
            [scopeKey, month, cleanCost, cleanTokens]
          );
        }
      },
      { role: 'super_admin' }
    );
  }

  async releaseReservationDurable(reservationId: string, reason = 'released'): Promise<void> {
    if (!this.postgresPool) {
      const entry = this.localReservations.get(reservationId);
      if (entry && entry.status === 'reserved') {
        entry.status = 'released';
      }
      return;
    }

    await this.postgresPool
      .withTransaction(
        async (tx) => {
          await tx.query(
            `UPDATE public.ai_governance_reservations
             SET status = 'released',
                 release_reason = $2,
                 finalized_at = NOW()
             WHERE id = $1::uuid AND status = 'reserved'`,
            [reservationId, reason.slice(0, 200)]
          );
        },
        { role: 'super_admin' }
      )
      .catch((err: any) => {
        logStructured('warn', 'ai_governance_release_failed', {
          reservationId,
          error: err?.message || String(err),
        });
      });
  }

  async getDurableSnapshot() {
    if (!this.postgresPool) {
      return this.getSnapshot();
    }

    const today = new Date().toISOString().slice(0, 10);
    const month = today.slice(0, 7);

    return this.postgresPool.withTransaction(
      async (tx) => {
        await tx.query(
          `UPDATE public.ai_governance_reservations
           SET status = 'expired',
               release_reason = COALESCE(release_reason, 'lease_expired_recovered'),
               finalized_at = NOW()
           WHERE status = 'reserved' AND expires_at <= NOW()`
        );

        const limitsRes = await tx.query(
          `SELECT scope_key, scope_type, max_tokens_per_request, daily_spend_cap_usd,
                  monthly_spend_cap_usd, max_concurrent_executions, emergency_suspended,
                  suspension_reason, updated_by, updated_at
           FROM public.ai_usage_governance_limits
           ORDER BY scope_key ASC`
        );
        const limits = limitsRes.rows.map(mapLimitRow);
        for (const l of limits) {
          this.limits.set(l.scopeKey, l);
        }

        const totalsRes = await tx.query<{
          scope_key: string;
          period_type: string;
          spent_usd: string;
          total_tokens: string;
          request_count: number;
        }>(
          `SELECT scope_key, period_type, spent_usd::text AS spent_usd, total_tokens::text AS total_tokens, request_count
           FROM public.ai_governance_usage_totals
           WHERE (period_type = 'daily' AND period_key = $1)
              OR (period_type = 'monthly' AND period_key = $2)`,
          [today, month]
        );

        const activeRes = await tx.query<{ cnt: string; reserved_usd: string }>(
          `SELECT COUNT(*)::text AS cnt, COALESCE(SUM(reserved_usd), 0)::text AS reserved_usd
           FROM public.ai_governance_reservations
           WHERE status = 'reserved' AND expires_at > NOW()`
        );

        const globalDaily = totalsRes.rows.find((r) => r.scope_key === 'global' && r.period_type === 'daily');
        const globalMonthly = totalsRes.rows.find((r) => r.scope_key === 'global' && r.period_type === 'monthly');

        return {
          storageBackend: this.storageBackend,
          replicaId: this.replicaId,
          models: SUPPORTED_GEMINI_MODELS,
          activeExecutions: Number(activeRes.rows[0]?.cnt || 0),
          reservedSpendUsd: Number(Number(activeRes.rows[0]?.reserved_usd || 0).toFixed(6)),
          globalDailySpendUsd: Number(Number(globalDaily?.spent_usd || 0).toFixed(6)),
          globalMonthlySpendUsd: Number(Number(globalMonthly?.spent_usd || 0).toFixed(6)),
          usageByScope: totalsRes.rows.map((r) => ({
            scopeKey: r.scope_key,
            periodType: r.period_type,
            spentUsd: Number(Number(r.spent_usd || 0).toFixed(6)),
            totalTokens: Number(r.total_tokens || 0),
            requestCount: Number(r.request_count || 0),
          })),
          limits: limits.length > 0 ? limits : this.listLimits(),
        };
      },
      { role: 'super_admin' }
    );
  }
}

export function classifyAiExecutionOrigin(options: {
  geminiConfigured: boolean;
  liveSucceeded: boolean;
  providerFailed?: boolean;
}): AiProviderExecutionClassification {
  if (options.liveSucceeded) return 'LIVE_PROVIDER_RESPONSE';
  if (options.providerFailed || (options.geminiConfigured && !options.liveSucceeded)) {
    return 'PROVIDER_UNAVAILABLE';
  }
  return 'DEVELOPMENT_SIMULATION';
}
