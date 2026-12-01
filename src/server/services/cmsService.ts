/**
 * OPHIREUM NETWORK — Corporate Website Content Management System (Phase 27.0)
 *
 * Manages editable corporate website content blocks, announcements, FAQs, testimonials,
 * legal notices, navigation menus, and SEO metadata with:
 * - Workflow states: DRAFT -> IN_REVIEW -> APPROVED -> SCHEDULED -> PUBLISHED -> ARCHIVED
 * - Optimistic concurrency control (`expectedVersion` -> HTTP 409)
 * - Append-only revision history & rollback
 * - Strict XSS sanitization (strips executable scripts, inline event handlers, javascript: URLs)
 * - Honest static SEO rebuild classification for GitHub Pages static deployments
 */

import crypto from 'crypto';
import { PostgresPoolManager } from '../db/postgresPool';

export type CmsContentType =
  | 'page_section'
  | 'announcement'
  | 'faq'
  | 'testimonial'
  | 'case_study'
  | 'legal_notice'
  | 'navigation'
  | 'seo_meta';

export type CmsWorkflowStatus =
  | 'DRAFT'
  | 'IN_REVIEW'
  | 'APPROVED'
  | 'SCHEDULED'
  | 'PUBLISHED'
  | 'ARCHIVED';

export interface CmsContentEntry {
  id: string;
  slug: string;
  sectionKey: string;
  title: string;
  contentType: CmsContentType;
  status: CmsWorkflowStatus;
  payload: Record<string, unknown>;
  seoTitle: string;
  seoDescription: string;
  canonicalUrl: string;
  scheduledFor: string | null;
  publishedAt: string | null;
  staticRebuildStatus: 'published_runtime' | 'pending_static_rebuild' | 'not_applicable';
  version: number;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CmsRevisionRecord {
  id: string;
  entryId: string;
  version: number;
  status: CmsWorkflowStatus;
  payload: Record<string, unknown>;
  seoTitle: string;
  seoDescription: string;
  changeNote: string;
  changedBy: string;
  createdAt: string;
}

export class CmsVersionConflictError extends Error {
  public readonly statusCode = 409;
  public readonly code = 'CMS_VERSION_CONFLICT';
  constructor(expected: number, actual: number) {
    super(`CMS optimistic concurrency conflict: expected version ${expected}, current version is ${actual}.`);
    this.name = 'CmsVersionConflictError';
  }
}

export function sanitizeCmsString(input: string, maxLen = 8000): string {
  return input
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
    .replace(/<object\b[^<]*(?:(?!<\/object>)<[^<]*)*<\/object>/gi, '')
    .replace(/<embed\b[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/data\s*:\s*text\/html/gi, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function sanitizeCmsPayload(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const walk = (val: unknown, depth = 0): unknown => {
    if (depth > 6) return null;
    if (typeof val === 'string') return sanitizeCmsString(val);
    if (typeof val === 'number' || typeof val === 'boolean' || val === null) return val;
    if (Array.isArray(val)) return val.slice(0, 100).map((item) => walk(item, depth + 1));
    if (typeof val === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>).slice(0, 80)) {
        const cleanKey = k.replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 64);
        if (cleanKey) out[cleanKey] = walk(v, depth + 1);
      }
      return out;
    }
    return null;
  };
  return walk(raw, 0) as Record<string, unknown>;
}

const DEFAULT_CMS_ENTRIES: Array<Omit<CmsContentEntry, 'id' | 'createdAt' | 'updatedAt'>> = [
  {
    slug: 'home-hero',
    sectionKey: 'hero',
    title: 'Homepage Hero Section',
    contentType: 'page_section',
    status: 'PUBLISHED',
    payload: {
      eyebrow: 'OPHIREUM MULTIMEDIA PRODUCTION',
      headline: 'Enterprise Multimedia, AI Engineering & Global Digital Production',
      subheadline: 'End-to-end commercial production, autonomous AI workflows, and enterprise engineering delivered on one unified network.',
      primaryCtaLabel: 'Explore Solutions',
      secondaryCtaLabel: 'Book Consultation',
    },
    seoTitle: 'OPHIREUM MULTIMEDIA PRODUCTION — Global Multimedia & Enterprise Technology',
    seoDescription: 'Enterprise multimedia production, software engineering, and autonomous AI operations by Ophireum Network.',
    canonicalUrl: 'https://ophireummultimedia.com/',
    scheduledFor: null,
    publishedAt: new Date().toISOString(),
    staticRebuildStatus: 'published_runtime',
    version: 1,
    updatedBy: 'system_seed',
  },
  {
    slug: 'corporate-contact',
    sectionKey: 'contact',
    title: 'Corporate Contact & Inquiries',
    contentType: 'page_section',
    status: 'PUBLISHED',
    payload: {
      officialEmail: 'contact@ophireummultimedia.com',
      websiteUrl: 'https://ophireummultimedia.com/',
      operatingTimezone: 'Asia/Manila',
      responseSlaHours: 24,
    },
    seoTitle: 'Contact Ophireum Multimedia Production',
    seoDescription: 'Connect with Ophireum Multimedia Production for enterprise projects and consultations.',
    canonicalUrl: 'https://ophireummultimedia.com/#contact',
    scheduledFor: null,
    publishedAt: new Date().toISOString(),
    staticRebuildStatus: 'published_runtime',
    version: 1,
    updatedBy: 'system_seed',
  },
];

export class CmsService {
  private readonly pgPool: PostgresPoolManager | null;
  private readonly localEntries = new Map<string, CmsContentEntry>();
  private readonly localRevisions: CmsRevisionRecord[] = [];
  private seeded = false;

  constructor(options: { pgPool?: PostgresPoolManager | null } = {}) {
    this.pgPool = options.pgPool ?? null;
  }

  private get usePg(): boolean {
    return Boolean(this.pgPool && this.pgPool.isConfigured);
  }

  private mapRow(r: Record<string, any>): CmsContentEntry {
    return {
      id: String(r.id),
      slug: String(r.slug),
      sectionKey: String(r.section_key),
      title: String(r.title),
      contentType: r.content_type as CmsContentType,
      status: r.status as CmsWorkflowStatus,
      payload: (r.payload_json || {}) as Record<string, unknown>,
      seoTitle: String(r.seo_title || ''),
      seoDescription: String(r.seo_description || ''),
      canonicalUrl: String(r.canonical_url || ''),
      scheduledFor: r.scheduled_for ? new Date(r.scheduled_for).toISOString() : null,
      publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
      staticRebuildStatus: (r.static_rebuild_status || 'published_runtime') as CmsContentEntry['staticRebuildStatus'],
      version: Number(r.version || 1),
      updatedBy: String(r.updated_by || 'system'),
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  async ensureSeeded(): Promise<void> {
    if (this.seeded) return;
    const now = new Date().toISOString();
    if (this.usePg) {
      try {
        const count = await this.pgPool!.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM public.cms_content_entries`);
        if (Number(count.rows[0]?.cnt || 0) === 0) {
          for (const seed of DEFAULT_CMS_ENTRIES) {
            const id = crypto.randomUUID();
            await this.pgPool!.query(
              `INSERT INTO public.cms_content_entries
                (id, slug, section_key, title, content_type, status, payload_json, seo_title, seo_description, canonical_url, published_at, static_rebuild_status, version, updated_by)
               VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13,$14)
               ON CONFLICT (slug) DO NOTHING`,
              [
                id, seed.slug, seed.sectionKey, seed.title, seed.contentType, seed.status,
                JSON.stringify(seed.payload), seed.seoTitle, seed.seoDescription, seed.canonicalUrl,
                seed.publishedAt, seed.staticRebuildStatus, seed.version, seed.updatedBy,
              ]
            );
          }
        }
        this.seeded = true;
        return;
      } catch {
        // Fallback to local
      }
    }
    if (this.localEntries.size === 0) {
      for (const seed of DEFAULT_CMS_ENTRIES) {
        const id = crypto.randomUUID();
        this.localEntries.set(id, { ...seed, id, createdAt: now, updatedAt: now });
      }
    }
    this.seeded = true;
  }

  async listEntries(options: { status?: CmsWorkflowStatus; sectionKey?: string } = {}): Promise<CmsContentEntry[]> {
    await this.ensureSeeded();
    let list: CmsContentEntry[];
    if (this.usePg) {
      try {
        const res = await this.pgPool!.query(`SELECT * FROM public.cms_content_entries ORDER BY updated_at DESC`);
        list = res.rows.map((r) => this.mapRow(r));
      } catch {
        list = Array.from(this.localEntries.values());
      }
    } else {
      list = Array.from(this.localEntries.values());
    }
    return list.filter((e) => {
      if (options.status && e.status !== options.status) return false;
      if (options.sectionKey && e.sectionKey !== options.sectionKey) return false;
      return true;
    });
  }

  async getPublishedContent(): Promise<Record<string, CmsContentEntry>> {
    const entries = await this.listEntries({ status: 'PUBLISHED' });
    const bySlug: Record<string, CmsContentEntry> = {};
    for (const entry of entries) {
      bySlug[entry.slug] = entry;
    }
    return bySlug;
  }

  async getEntryById(id: string): Promise<CmsContentEntry | null> {
    await this.ensureSeeded();
    if (this.usePg) {
      try {
        const res = await this.pgPool!.query(`SELECT * FROM public.cms_content_entries WHERE id = $1 LIMIT 1`, [id]);
        if (res.rows.length > 0) return this.mapRow(res.rows[0]);
      } catch {
        // fallback
      }
    }
    return this.localEntries.get(id) || null;
  }

  async createEntry(
    input: {
      slug: string;
      sectionKey: string;
      title: string;
      contentType?: CmsContentType;
      status?: CmsWorkflowStatus;
      payload?: Record<string, unknown>;
      seoTitle?: string;
      seoDescription?: string;
      canonicalUrl?: string;
      scheduledFor?: string | null;
    },
    actorEmail: string
  ): Promise<CmsContentEntry> {
    await this.ensureSeeded();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const status: CmsWorkflowStatus = input.status || 'DRAFT';
    const entry: CmsContentEntry = {
      id,
      slug: sanitizeCmsString(input.slug, 100).toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
      sectionKey: sanitizeCmsString(input.sectionKey, 64),
      title: sanitizeCmsString(input.title, 200),
      contentType: input.contentType || 'page_section',
      status,
      payload: sanitizeCmsPayload(input.payload || {}),
      seoTitle: sanitizeCmsString(input.seoTitle || '', 160),
      seoDescription: sanitizeCmsString(input.seoDescription || '', 320),
      canonicalUrl: sanitizeCmsString(input.canonicalUrl || '', 300),
      scheduledFor: input.scheduledFor || null,
      publishedAt: status === 'PUBLISHED' ? now : null,
      staticRebuildStatus:
        input.contentType === 'seo_meta' && status === 'PUBLISHED' ? 'pending_static_rebuild' : 'published_runtime',
      version: 1,
      updatedBy: actorEmail,
      createdAt: now,
      updatedAt: now,
    };

    if (this.usePg) {
      await this.pgPool!.query(
        `INSERT INTO public.cms_content_entries
          (id, slug, section_key, title, content_type, status, payload_json, seo_title, seo_description, canonical_url, scheduled_for, published_at, static_rebuild_status, version, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          entry.id, entry.slug, entry.sectionKey, entry.title, entry.contentType, entry.status,
          JSON.stringify(entry.payload), entry.seoTitle, entry.seoDescription, entry.canonicalUrl,
          entry.scheduledFor, entry.publishedAt, entry.staticRebuildStatus, entry.version, entry.updatedBy,
        ]
      );
    } else {
      this.localEntries.set(entry.id, entry);
    }
    await this.recordRevision(entry, 'Initial draft created', actorEmail);
    return entry;
  }

  async updateEntry(
    entryId: string,
    patch: {
      title?: string;
      status?: CmsWorkflowStatus;
      payload?: Record<string, unknown>;
      seoTitle?: string;
      seoDescription?: string;
      canonicalUrl?: string;
      scheduledFor?: string | null;
      expectedVersion?: number;
      changeNote?: string;
    },
    actorEmail: string
  ): Promise<CmsContentEntry | null> {
    const existing = await this.getEntryById(entryId);
    if (!existing) return null;

    if (typeof patch.expectedVersion === 'number' && patch.expectedVersion !== existing.version) {
      throw new CmsVersionConflictError(patch.expectedVersion, existing.version);
    }

    const now = new Date().toISOString();
    const nextStatus = patch.status ?? existing.status;
    const nextVersion = existing.version + 1;
    const nextEntry: CmsContentEntry = {
      ...existing,
      title: patch.title !== undefined ? sanitizeCmsString(patch.title, 200) : existing.title,
      status: nextStatus,
      payload: patch.payload !== undefined ? sanitizeCmsPayload(patch.payload) : existing.payload,
      seoTitle: patch.seoTitle !== undefined ? sanitizeCmsString(patch.seoTitle, 160) : existing.seoTitle,
      seoDescription:
        patch.seoDescription !== undefined ? sanitizeCmsString(patch.seoDescription, 320) : existing.seoDescription,
      canonicalUrl:
        patch.canonicalUrl !== undefined ? sanitizeCmsString(patch.canonicalUrl, 300) : existing.canonicalUrl,
      scheduledFor: patch.scheduledFor !== undefined ? patch.scheduledFor : existing.scheduledFor,
      publishedAt: nextStatus === 'PUBLISHED' ? now : existing.publishedAt,
      staticRebuildStatus:
        nextStatus === 'PUBLISHED' && (patch.seoTitle !== undefined || patch.seoDescription !== undefined)
          ? 'pending_static_rebuild'
          : 'published_runtime',
      version: nextVersion,
      updatedBy: actorEmail,
      updatedAt: now,
    };

    if (this.usePg) {
      const res = await this.pgPool!.query(
        `UPDATE public.cms_content_entries SET
          title = $1, status = $2, payload_json = $3::jsonb, seo_title = $4, seo_description = $5,
          canonical_url = $6, scheduled_for = $7, published_at = $8, static_rebuild_status = $9,
          version = $10, updated_by = $11, updated_at = NOW()
         WHERE id = $12 AND version = $13`,
        [
          nextEntry.title, nextEntry.status, JSON.stringify(nextEntry.payload), nextEntry.seoTitle,
          nextEntry.seoDescription, nextEntry.canonicalUrl, nextEntry.scheduledFor, nextEntry.publishedAt,
          nextEntry.staticRebuildStatus, nextEntry.version, nextEntry.updatedBy, existing.id, existing.version,
        ]
      );
      if ((res.rowCount || 0) === 0) {
        throw new CmsVersionConflictError(existing.version, existing.version + 1);
      }
    } else {
      this.localEntries.set(existing.id, nextEntry);
    }

    await this.recordRevision(nextEntry, patch.changeNote || `Updated to ${nextStatus}`, actorEmail);
    return nextEntry;
  }

  private async recordRevision(entry: CmsContentEntry, changeNote: string, actorEmail: string): Promise<void> {
    const rev: CmsRevisionRecord = {
      id: crypto.randomUUID(),
      entryId: entry.id,
      version: entry.version,
      status: entry.status,
      payload: entry.payload,
      seoTitle: entry.seoTitle,
      seoDescription: entry.seoDescription,
      changeNote,
      changedBy: actorEmail,
      createdAt: new Date().toISOString(),
    };
    if (this.usePg) {
      await this.pgPool!.query(
        `INSERT INTO public.cms_content_revisions
          (id, entry_id, version, status, payload_json, seo_title, seo_description, change_note, changed_by)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9)`,
        [
          rev.id, rev.entryId, rev.version, rev.status, JSON.stringify(rev.payload),
          rev.seoTitle, rev.seoDescription, rev.changeNote, rev.changedBy,
        ]
      );
      return;
    }
    this.localRevisions.unshift(rev);
  }

  async listRevisions(entryId: string): Promise<CmsRevisionRecord[]> {
    if (this.usePg) {
      const res = await this.pgPool!.query(
        `SELECT * FROM public.cms_content_revisions WHERE entry_id = $1 ORDER BY version DESC LIMIT 50`,
        [entryId]
      );
      return res.rows.map((r) => ({
        id: String(r.id),
        entryId: String(r.entry_id),
        version: Number(r.version),
        status: r.status as CmsWorkflowStatus,
        payload: (r.payload_json || {}) as Record<string, unknown>,
        seoTitle: String(r.seo_title || ''),
        seoDescription: String(r.seo_description || ''),
        changeNote: String(r.change_note || ''),
        changedBy: String(r.changed_by),
        createdAt: new Date(r.created_at).toISOString(),
      }));
    }
    return this.localRevisions.filter((r) => r.entryId === entryId);
  }

  async rollbackEntry(entryId: string, targetVersion: number, actorEmail: string): Promise<CmsContentEntry | null> {
    const revisions = await this.listRevisions(entryId);
    const target = revisions.find((r) => r.version === targetVersion);
    if (!target) return null;
    return this.updateEntry(
      entryId,
      {
        payload: target.payload,
        seoTitle: target.seoTitle,
        seoDescription: target.seoDescription,
        status: target.status,
        changeNote: `Rollback to revision v${targetVersion}`,
      },
      actorEmail
    );
  }
}
