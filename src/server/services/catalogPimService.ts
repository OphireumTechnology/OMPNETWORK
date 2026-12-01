/**
 * OPHIREUM NETWORK — Database-Driven Product, Service & Pricing Management Service (Phase 24.0)
 *
 * Replaces static-only catalog responses with a full database-driven PIM:
 * - Idempotently seeds from the 78 canonical SERVICE_CATALOG entries without overwriting admin edits.
 * - Supports CRUD, duplicate, archive/restore, publish/unpublish, version history, and price rollback.
 * - Uses exact integer minor units (cents/centavos) for all monetary calculations.
 * - Enforces visibility & price-hiding rules strictly at the API boundary so hidden prices or
 *   unpublished products are NEVER leaked in public catalog responses.
 */

import crypto from 'crypto';
import { CATALOG_CATEGORIES, SERVICE_CATALOG } from '../../data/serviceCatalog';
import type { CatalogService } from '../../types';
import { PostgresPoolManager } from '../db/postgresPool';

export type CatalogItemType = 'product' | 'service' | 'package' | 'subscription' | 'digital_asset';
export type CatalogPricingModel = 'fixed' | 'monthly' | 'custom_quote' | 'credit_pack' | 'tiered';
export type CatalogAvailabilityStatus = 'available' | 'limited' | 'coming_soon' | 'paused' | 'discontinued';
export type CatalogTaxMode = 'exclusive' | 'inclusive' | 'exempt';

export interface CatalogProductRecord {
  id: string;
  slug: string;
  sku: string;
  title: string;
  itemType: CatalogItemType;
  categoryId: string;
  categoryLabel: string;
  shortDescription: string;
  fullDescription: string;
  capabilities: string[];
  deliverables: string[];
  currency: 'USD' | 'PHP';
  basePriceMinor: number | null;
  promoPriceMinor: number | null;
  monthlyPriceMinor: number | null;
  pricingModel: CatalogPricingModel;
  pricingLabel: string;
  taxMode: CatalogTaxMode;
  promoStartsAt: string | null;
  promoEndsAt: string | null;
  isPublished: boolean;
  publicPriceVisible: boolean;
  clientOnlyPricing: boolean;
  requestQuoteMode: boolean;
  directPurchaseEnabled: boolean;
  requiresRegistration: boolean;
  requiresSubscription: boolean;
  availabilityStatus: CatalogAvailabilityStatus;
  featured: boolean;
  sortOrder: number;
  version: number;
  archivedAt: string | null;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CatalogPriceHistoryRecord {
  id: string;
  productId: string;
  version: number;
  previousBasePriceMinor: number | null;
  newBasePriceMinor: number | null;
  previousPromoPriceMinor: number | null;
  newPromoPriceMinor: number | null;
  previousMonthlyPriceMinor: number | null;
  newMonthlyPriceMinor: number | null;
  currency: string;
  changeReason: string;
  snapshot: Record<string, unknown>;
  changedBy: string;
  createdAt: string;
}

export interface PublicCatalogProductView {
  id: string;
  slug: string;
  sku: string;
  title: string;
  itemType: CatalogItemType;
  categoryId: string;
  categoryLabel: string;
  shortDescription: string;
  fullDescription: string;
  capabilities: string[];
  deliverables: string[];
  currency: 'USD' | 'PHP';
  pricingModel: CatalogPricingModel;
  pricingVisible: boolean;
  requestQuoteMode: boolean;
  directPurchaseEnabled: boolean;
  requiresRegistration: boolean;
  requiresSubscription: boolean;
  availabilityStatus: CatalogAvailabilityStatus;
  featured: boolean;
  /** Redacted to null whenever publicPriceVisible is false or clientOnlyPricing requires authentication */
  effectivePriceMinor: number | null;
  basePriceMinor: number | null;
  promoPriceMinor: number | null;
  monthlyPriceMinor: number | null;
  pricingLabel: string;
  /** Legacy compatibility shape for existing frontend ServicesSection */
  pricing: {
    model: 'one_time' | 'monthly' | 'setup_plus_monthly' | 'custom';
    startingUsd?: number;
    monthlyUsd?: number;
    monthly?: boolean;
    custom?: boolean;
    label: string;
    hidden?: boolean;
  };
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
}

function buildSeedRecord(item: CatalogService, idx: number): CatalogProductRecord {
  const cat = CATALOG_CATEGORIES.find((c) => c.id === item.categoryId);
  const now = new Date().toISOString();
  const pricingModelRaw = String(item.pricing?.model || 'one_time');
  const isCustom = pricingModelRaw === 'custom' || item.pricing?.startingUsd === undefined;
  const isMonthly = pricingModelRaw === 'monthly' || pricingModelRaw === 'setup_plus_monthly';
  const baseMinor =
    typeof item.pricing?.startingUsd === 'number' && Number.isFinite(item.pricing.startingUsd)
      ? Math.round(item.pricing.startingUsd * 100)
      : null;
  const monthlyMinor =
    typeof item.pricing?.monthlyUsd === 'number' && Number.isFinite(item.pricing.monthlyUsd)
      ? Math.round(item.pricing.monthlyUsd * 100)
      : isMonthly
        ? baseMinor
        : null;

  const rec: CatalogProductRecord = {
    id: item.id,
    slug: slugify(item.id || item.title),
    sku: `OMP-${String(idx + 1).padStart(3, '0')}`,
    title: item.title,
    itemType: isMonthly ? 'subscription' : 'service',
    categoryId: item.categoryId,
    categoryLabel: cat?.label || item.categoryId,
    shortDescription: item.shortDescription,
    fullDescription: item.fullDescription || item.shortDescription,
    capabilities: [...(item.capabilities || [])],
    deliverables: [...(item.includedScope || item.capabilities || [])],
    currency: 'USD',
    basePriceMinor: isMonthly ? null : baseMinor,
    promoPriceMinor: null,
    monthlyPriceMinor: monthlyMinor,
    pricingModel: isCustom ? 'custom_quote' : isMonthly ? 'monthly' : 'fixed',
    pricingLabel: '',
    taxMode: 'exclusive',
    promoStartsAt: null,
    promoEndsAt: null,
    isPublished: true,
    publicPriceVisible: !isCustom,
    clientOnlyPricing: false,
    requestQuoteMode: isCustom,
    directPurchaseEnabled: !isCustom,
    requiresRegistration: false,
    requiresSubscription: false,
    availabilityStatus: 'available',
    featured: idx < 6,
    sortOrder: idx + 1,
    version: 1,
    archivedAt: null,
    updatedBy: 'canonical_catalog_seed',
    createdAt: now,
    updatedAt: now,
  };
  rec.pricingLabel = formatPriceLabel(rec, isMonthly ? monthlyMinor : baseMinor, rec.publicPriceVisible);
  return rec;
}

function formatPriceLabel(rec: CatalogProductRecord, effectiveMinor: number | null, visible: boolean): string {
  if (!visible) {
    return rec.clientOnlyPricing ? 'Sign in to view pricing' : 'Request Quote';
  }
  if (rec.requestQuoteMode || effectiveMinor === null) {
    return 'Custom Enterprise Proposal';
  }
  const symbol = rec.currency === 'PHP' ? '₱' : '$';
  const major = (effectiveMinor / 100).toLocaleString('en-US', {
    minimumFractionDigits: effectiveMinor % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return rec.pricingModel === 'monthly' ? `From ${symbol}${major}/mo` : `Starting at ${symbol}${major}`;
}

export class CatalogPimService {
  private readonly pgPool: PostgresPoolManager | null;
  private readonly localProducts = new Map<string, CatalogProductRecord>();
  private readonly localHistory: CatalogPriceHistoryRecord[] = [];
  private seeded = false;

  constructor(options: { pgPool?: PostgresPoolManager | null } = {}) {
    this.pgPool = options.pgPool ?? null;
  }

  private get usePg(): boolean {
    return Boolean(this.pgPool && this.pgPool.isConfigured);
  }

  private mapRow(r: Record<string, any>): CatalogProductRecord {
    return {
      id: String(r.id),
      slug: String(r.slug),
      sku: String(r.sku),
      title: String(r.title),
      itemType: r.item_type as CatalogItemType,
      categoryId: String(r.category_id),
      categoryLabel: String(r.category_label || ''),
      shortDescription: String(r.short_description || ''),
      fullDescription: String(r.full_description || ''),
      capabilities: Array.isArray(r.capabilities_json) ? r.capabilities_json : [],
      deliverables: Array.isArray(r.deliverables_json) ? r.deliverables_json : [],
      currency: r.currency === 'PHP' ? 'PHP' : 'USD',
      basePriceMinor: r.base_price_minor === null || r.base_price_minor === undefined ? null : Number(r.base_price_minor),
      promoPriceMinor: r.promo_price_minor === null || r.promo_price_minor === undefined ? null : Number(r.promo_price_minor),
      monthlyPriceMinor: r.monthly_price_minor === null || r.monthly_price_minor === undefined ? null : Number(r.monthly_price_minor),
      pricingModel: r.pricing_model as CatalogPricingModel,
      pricingLabel: String(r.pricing_label || ''),
      taxMode: (r.tax_mode || 'exclusive') as CatalogTaxMode,
      promoStartsAt: r.promo_starts_at ? new Date(r.promo_starts_at).toISOString() : null,
      promoEndsAt: r.promo_ends_at ? new Date(r.promo_ends_at).toISOString() : null,
      isPublished: Boolean(r.is_published),
      publicPriceVisible: Boolean(r.public_price_visible),
      clientOnlyPricing: Boolean(r.client_only_pricing),
      requestQuoteMode: Boolean(r.request_quote_mode),
      directPurchaseEnabled: Boolean(r.direct_purchase_enabled),
      requiresRegistration: Boolean(r.requires_registration),
      requiresSubscription: Boolean(r.requires_subscription),
      availabilityStatus: (r.availability_status || 'available') as CatalogAvailabilityStatus,
      featured: Boolean(r.featured),
      sortOrder: Number(r.sort_order ?? 100),
      version: Number(r.version ?? 1),
      archivedAt: r.archived_at ? new Date(r.archived_at).toISOString() : null,
      updatedBy: String(r.updated_by || 'system'),
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  async ensureSeeded(): Promise<void> {
    if (this.seeded) return;
    if (this.usePg) {
      try {
        const countRes = await this.pgPool!.query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt FROM public.catalog_products`
        );
        if (Number(countRes.rows[0]?.cnt || 0) === 0) {
          for (let i = 0; i < SERVICE_CATALOG.length; i++) {
            const rec = buildSeedRecord(SERVICE_CATALOG[i], i);
            await this.pgPool!.query(
              `INSERT INTO public.catalog_products (
                id, slug, sku, title, item_type, category_id, category_label, short_description, full_description,
                capabilities_json, deliverables_json, currency, base_price_minor, promo_price_minor, monthly_price_minor,
                pricing_model, pricing_label, tax_mode, is_published, public_price_visible, client_only_pricing,
                request_quote_mode, direct_purchase_enabled, requires_registration, requires_subscription,
                availability_status, featured, sort_order, version, updated_by
              ) VALUES (
                $1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30
              ) ON CONFLICT (id) DO NOTHING`,
              [
                rec.id, rec.slug, rec.sku, rec.title, rec.itemType, rec.categoryId, rec.categoryLabel,
                rec.shortDescription, rec.fullDescription, JSON.stringify(rec.capabilities), JSON.stringify(rec.deliverables),
                rec.currency, rec.basePriceMinor, rec.promoPriceMinor, rec.monthlyPriceMinor, rec.pricingModel,
                rec.pricingLabel, rec.taxMode, rec.isPublished, rec.publicPriceVisible, rec.clientOnlyPricing,
                rec.requestQuoteMode, rec.directPurchaseEnabled, rec.requiresRegistration, rec.requiresSubscription,
                rec.availabilityStatus, rec.featured, rec.sortOrder, rec.version, rec.updatedBy,
              ]
            );
          }
        }
        this.seeded = true;
        return;
      } catch {
        // Fall through to local seed if migration 013 isn't loaded yet
      }
    }
    if (this.localProducts.size === 0) {
      SERVICE_CATALOG.forEach((item, idx) => {
        const rec = buildSeedRecord(item, idx);
        this.localProducts.set(rec.id, rec);
      });
    }
    this.seeded = true;
  }

  async listAdminProducts(options: {
    includeArchived?: boolean;
    categoryId?: string;
    itemType?: string;
    search?: string;
  } = {}): Promise<CatalogProductRecord[]> {
    await this.ensureSeeded();
    let items: CatalogProductRecord[];
    if (this.usePg) {
      try {
        const res = await this.pgPool!.query(
          `SELECT * FROM public.catalog_products ORDER BY sort_order ASC, title ASC`
        );
        items = res.rows.map((r) => this.mapRow(r));
      } catch {
        items = Array.from(this.localProducts.values());
      }
    } else {
      items = Array.from(this.localProducts.values());
    }

    return items.filter((item) => {
      if (!options.includeArchived && item.archivedAt) return false;
      if (options.categoryId && item.categoryId !== options.categoryId) return false;
      if (options.itemType && item.itemType !== options.itemType) return false;
      if (options.search) {
        const q = options.search.toLowerCase();
        const hit =
          item.title.toLowerCase().includes(q) ||
          item.sku.toLowerCase().includes(q) ||
          item.slug.toLowerCase().includes(q) ||
          item.categoryLabel.toLowerCase().includes(q) ||
          item.shortDescription.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }

  async getProductById(id: string): Promise<CatalogProductRecord | null> {
    await this.ensureSeeded();
    if (this.usePg) {
      try {
        const res = await this.pgPool!.query(`SELECT * FROM public.catalog_products WHERE id = $1 LIMIT 1`, [id]);
        if (res.rows.length > 0) return this.mapRow(res.rows[0]);
      } catch {
        // fallback
      }
    }
    return this.localProducts.get(id) || null;
  }

  private resolveEffectivePriceMinor(rec: CatalogProductRecord, nowMs = Date.now()): number | null {
    const promoActive =
      rec.promoPriceMinor !== null &&
      (!rec.promoStartsAt || new Date(rec.promoStartsAt).getTime() <= nowMs) &&
      (!rec.promoEndsAt || new Date(rec.promoEndsAt).getTime() >= nowMs);
    if (promoActive) return rec.promoPriceMinor;
    if (rec.pricingModel === 'monthly') return rec.monthlyPriceMinor ?? rec.basePriceMinor;
    return rec.basePriceMinor ?? rec.monthlyPriceMinor;
  }

  toPublicView(rec: CatalogProductRecord, options: { isAuthenticatedClient?: boolean } = {}): PublicCatalogProductView {
    const canSeePrice =
      rec.publicPriceVisible &&
      !rec.requestQuoteMode &&
      (!rec.clientOnlyPricing || Boolean(options.isAuthenticatedClient));

    const effective = canSeePrice ? this.resolveEffectivePriceMinor(rec) : null;
    const label = formatPriceLabel(rec, effective, canSeePrice);

    return {
      id: rec.id,
      slug: rec.slug,
      sku: rec.sku,
      title: rec.title,
      itemType: rec.itemType,
      categoryId: rec.categoryId,
      categoryLabel: rec.categoryLabel,
      shortDescription: rec.shortDescription,
      fullDescription: rec.fullDescription,
      capabilities: rec.capabilities,
      deliverables: rec.deliverables,
      currency: rec.currency,
      pricingModel: rec.pricingModel,
      pricingVisible: canSeePrice,
      requestQuoteMode: rec.requestQuoteMode || !canSeePrice,
      directPurchaseEnabled: rec.directPurchaseEnabled && canSeePrice && !rec.requestQuoteMode,
      requiresRegistration: rec.requiresRegistration || rec.clientOnlyPricing,
      requiresSubscription: rec.requiresSubscription,
      availabilityStatus: rec.availabilityStatus,
      featured: rec.featured,
      effectivePriceMinor: canSeePrice ? effective : null,
      basePriceMinor: canSeePrice ? rec.basePriceMinor : null,
      promoPriceMinor: canSeePrice ? rec.promoPriceMinor : null,
      monthlyPriceMinor: canSeePrice ? rec.monthlyPriceMinor : null,
      pricingLabel: label,
      pricing: canSeePrice
        ? {
            model: rec.pricingModel === 'monthly' ? 'monthly' : rec.requestQuoteMode ? 'custom' : 'one_time',
            ...(effective !== null ? { startingUsd: Number((effective / 100).toFixed(2)) } : {}),
            ...(rec.monthlyPriceMinor !== null ? { monthlyUsd: Number((rec.monthlyPriceMinor / 100).toFixed(2)) } : {}),
            ...(rec.pricingModel === 'monthly' ? { monthly: true } : {}),
            ...(rec.requestQuoteMode ? { custom: true } : {}),
            label,
          }
        : {
            model: 'custom',
            custom: true,
            hidden: true,
            label,
          },
    };
  }

  async getPublicCatalog(options: { isAuthenticatedClient?: boolean; categoryId?: string } = {}): Promise<{
    categories: typeof CATALOG_CATEGORIES;
    services: PublicCatalogProductView[];
    totalServices: number;
  }> {
    const all = await this.listAdminProducts({ includeArchived: false, categoryId: options.categoryId });
    const published = all.filter((item) => item.isPublished && !item.archivedAt && item.availabilityStatus !== 'discontinued');
    const services = published.map((rec) => this.toPublicView(rec, options));
    return {
      categories: CATALOG_CATEGORIES,
      services,
      totalServices: services.length,
    };
  }

  async createProduct(
    input: Partial<CatalogProductRecord> & { title: string; categoryId: string },
    actorEmail: string
  ): Promise<CatalogProductRecord> {
    await this.ensureSeeded();
    const now = new Date().toISOString();
    const id = input.id?.trim() || `prod-${slugify(input.title)}-${crypto.randomBytes(3).toString('hex')}`;
    const slug = input.slug?.trim() || `${slugify(input.title)}-${crypto.randomBytes(2).toString('hex')}`;
    const sku = input.sku?.trim() || `OMP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const cat = CATALOG_CATEGORIES.find((c) => c.id === input.categoryId);

    const record: CatalogProductRecord = {
      id,
      slug,
      sku,
      title: input.title.trim(),
      itemType: input.itemType || 'service',
      categoryId: input.categoryId,
      categoryLabel: input.categoryLabel || cat?.label || input.categoryId,
      shortDescription: input.shortDescription || '',
      fullDescription: input.fullDescription || input.shortDescription || '',
      capabilities: Array.isArray(input.capabilities) ? input.capabilities : [],
      deliverables: Array.isArray(input.deliverables) ? input.deliverables : [],
      currency: input.currency === 'PHP' ? 'PHP' : 'USD',
      basePriceMinor: typeof input.basePriceMinor === 'number' ? Math.round(input.basePriceMinor) : null,
      promoPriceMinor: typeof input.promoPriceMinor === 'number' ? Math.round(input.promoPriceMinor) : null,
      monthlyPriceMinor: typeof input.monthlyPriceMinor === 'number' ? Math.round(input.monthlyPriceMinor) : null,
      pricingModel: input.pricingModel || 'fixed',
      pricingLabel: input.pricingLabel || '',
      taxMode: input.taxMode || 'exclusive',
      promoStartsAt: input.promoStartsAt || null,
      promoEndsAt: input.promoEndsAt || null,
      isPublished: input.isPublished ?? false,
      publicPriceVisible: input.publicPriceVisible ?? true,
      clientOnlyPricing: input.clientOnlyPricing ?? false,
      requestQuoteMode: input.requestQuoteMode ?? false,
      directPurchaseEnabled: input.directPurchaseEnabled ?? true,
      requiresRegistration: input.requiresRegistration ?? false,
      requiresSubscription: input.requiresSubscription ?? false,
      availabilityStatus: input.availabilityStatus || 'available',
      featured: Boolean(input.featured),
      sortOrder: typeof input.sortOrder === 'number' ? input.sortOrder : 200,
      version: 1,
      archivedAt: null,
      updatedBy: actorEmail,
      createdAt: now,
      updatedAt: now,
    };
    record.pricingLabel = record.pricingLabel || formatPriceLabel(record, this.resolveEffectivePriceMinor(record), record.publicPriceVisible);

    if (this.usePg) {
      await this.pgPool!.query(
        `INSERT INTO public.catalog_products (
          id, slug, sku, title, item_type, category_id, category_label, short_description, full_description,
          capabilities_json, deliverables_json, currency, base_price_minor, promo_price_minor, monthly_price_minor,
          pricing_model, pricing_label, tax_mode, promo_starts_at, promo_ends_at, is_published,
          public_price_visible, client_only_pricing, request_quote_mode, direct_purchase_enabled,
          requires_registration, requires_subscription, availability_status, featured, sort_order, version, updated_by
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32
        )`,
        [
          record.id, record.slug, record.sku, record.title, record.itemType, record.categoryId, record.categoryLabel,
          record.shortDescription, record.fullDescription, JSON.stringify(record.capabilities), JSON.stringify(record.deliverables),
          record.currency, record.basePriceMinor, record.promoPriceMinor, record.monthlyPriceMinor, record.pricingModel,
          record.pricingLabel, record.taxMode, record.promoStartsAt, record.promoEndsAt, record.isPublished,
          record.publicPriceVisible, record.clientOnlyPricing, record.requestQuoteMode, record.directPurchaseEnabled,
          record.requiresRegistration, record.requiresSubscription, record.availabilityStatus, record.featured,
          record.sortOrder, record.version, record.updatedBy,
        ]
      );
      await this.recordPriceHistory(record, null, 'Initial product creation', actorEmail);
    } else {
      this.localProducts.set(record.id, record);
      await this.recordPriceHistory(record, null, 'Initial product creation', actorEmail);
    }
    return record;
  }

  async updateProduct(
    productId: string,
    patch: Partial<CatalogProductRecord> & { changeReason?: string },
    actorEmail: string
  ): Promise<CatalogProductRecord | null> {
    const existing = await this.getProductById(productId);
    if (!existing) return null;

    const nextVersion = existing.version + 1;
    const now = new Date().toISOString();
    const updated: CatalogProductRecord = {
      ...existing,
      ...patch,
      id: existing.id,
      version: nextVersion,
      updatedBy: actorEmail,
      updatedAt: now,
    };
    updated.pricingLabel =
      patch.pricingLabel ||
      formatPriceLabel(updated, this.resolveEffectivePriceMinor(updated), updated.publicPriceVisible);

    if (this.usePg) {
      await this.pgPool!.query(
        `UPDATE public.catalog_products SET
          slug = $1, sku = $2, title = $3, item_type = $4, category_id = $5, category_label = $6,
          short_description = $7, full_description = $8, capabilities_json = $9::jsonb, deliverables_json = $10::jsonb,
          currency = $11, base_price_minor = $12, promo_price_minor = $13, monthly_price_minor = $14,
          pricing_model = $15, pricing_label = $16, tax_mode = $17, promo_starts_at = $18, promo_ends_at = $19,
          is_published = $20, public_price_visible = $21, client_only_pricing = $22, request_quote_mode = $23,
          direct_purchase_enabled = $24, requires_registration = $25, requires_subscription = $26,
          availability_status = $27, featured = $28, sort_order = $29, version = $30, archived_at = $31,
          updated_by = $32, updated_at = NOW()
        WHERE id = $33`,
        [
          updated.slug, updated.sku, updated.title, updated.itemType, updated.categoryId, updated.categoryLabel,
          updated.shortDescription, updated.fullDescription, JSON.stringify(updated.capabilities), JSON.stringify(updated.deliverables),
          updated.currency, updated.basePriceMinor, updated.promoPriceMinor, updated.monthlyPriceMinor,
          updated.pricingModel, updated.pricingLabel, updated.taxMode, updated.promoStartsAt, updated.promoEndsAt,
          updated.isPublished, updated.publicPriceVisible, updated.clientOnlyPricing, updated.requestQuoteMode,
          updated.directPurchaseEnabled, updated.requiresRegistration, updated.requiresSubscription,
          updated.availabilityStatus, updated.featured, updated.sortOrder, updated.version, updated.archivedAt,
          updated.updatedBy, updated.id,
        ]
      );
    } else {
      this.localProducts.set(updated.id, updated);
    }

    await this.recordPriceHistory(updated, existing, patch.changeReason || 'Catalog product/pricing update', actorEmail);
    return updated;
  }

  async duplicateProduct(productId: string, actorEmail: string): Promise<CatalogProductRecord | null> {
    const existing = await this.getProductById(productId);
    if (!existing) return null;
    const suffix = crypto.randomBytes(2).toString('hex');
    return this.createProduct(
      {
        ...existing,
        id: `${existing.id}-copy-${suffix}`,
        slug: `${existing.slug}-copy-${suffix}`,
        sku: `${existing.sku}-${suffix.toUpperCase()}`,
        title: `${existing.title} (Copy)`,
        isPublished: false,
      },
      actorEmail
    );
  }

  async archiveProduct(productId: string, archive: boolean, actorEmail: string): Promise<CatalogProductRecord | null> {
    return this.updateProduct(
      productId,
      {
        archivedAt: archive ? new Date().toISOString() : null,
        isPublished: archive ? false : undefined,
        changeReason: archive ? 'Archived product' : 'Restored product from archive',
      },
      actorEmail
    );
  }

  private async recordPriceHistory(
    current: CatalogProductRecord,
    previous: CatalogProductRecord | null,
    reason: string,
    actorEmail: string
  ): Promise<void> {
    const entry: CatalogPriceHistoryRecord = {
      id: crypto.randomUUID(),
      productId: current.id,
      version: current.version,
      previousBasePriceMinor: previous ? previous.basePriceMinor : null,
      newBasePriceMinor: current.basePriceMinor,
      previousPromoPriceMinor: previous ? previous.promoPriceMinor : null,
      newPromoPriceMinor: current.promoPriceMinor,
      previousMonthlyPriceMinor: previous ? previous.monthlyPriceMinor : null,
      newMonthlyPriceMinor: current.monthlyPriceMinor,
      currency: current.currency,
      changeReason: reason,
      snapshot: { ...current },
      changedBy: actorEmail,
      createdAt: new Date().toISOString(),
    };

    if (this.usePg) {
      await this.pgPool!.query(
        `INSERT INTO public.catalog_price_history (
          id, product_id, version, previous_base_price_minor, new_base_price_minor,
          previous_promo_price_minor, new_promo_price_minor, previous_monthly_price_minor,
          new_monthly_price_minor, currency, change_reason, snapshot_json, changed_by
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13)`,
        [
          entry.id, entry.productId, entry.version, entry.previousBasePriceMinor, entry.newBasePriceMinor,
          entry.previousPromoPriceMinor, entry.newPromoPriceMinor, entry.previousMonthlyPriceMinor,
          entry.newMonthlyPriceMinor, entry.currency, entry.changeReason, JSON.stringify(entry.snapshot), entry.changedBy,
        ]
      );
      return;
    }
    this.localHistory.unshift(entry);
  }

  async listPriceHistory(productId?: string, limit = 50): Promise<CatalogPriceHistoryRecord[]> {
    await this.ensureSeeded();
    if (this.usePg) {
      const res = await this.pgPool!.query(
        productId
          ? `SELECT * FROM public.catalog_price_history WHERE product_id = $1 ORDER BY version DESC LIMIT $2`
          : `SELECT * FROM public.catalog_price_history ORDER BY created_at DESC LIMIT $1`,
        productId ? [productId, limit] : [limit]
      );
      return res.rows.map((r) => ({
        id: String(r.id),
        productId: String(r.product_id),
        version: Number(r.version),
        previousBasePriceMinor: r.previous_base_price_minor ?? null,
        newBasePriceMinor: r.new_base_price_minor ?? null,
        previousPromoPriceMinor: r.previous_promo_price_minor ?? null,
        newPromoPriceMinor: r.new_promo_price_minor ?? null,
        previousMonthlyPriceMinor: r.previous_monthly_price_minor ?? null,
        newMonthlyPriceMinor: r.new_monthly_price_minor ?? null,
        currency: String(r.currency),
        changeReason: String(r.change_reason || ''),
        snapshot: (r.snapshot_json || {}) as Record<string, unknown>,
        changedBy: String(r.changed_by),
        createdAt: new Date(r.created_at).toISOString(),
      }));
    }
    return this.localHistory
      .filter((h) => !productId || h.productId === productId)
      .slice(0, limit);
  }

  async rollbackToVersion(
    productId: string,
    targetVersion: number,
    actorEmail: string,
    reason?: string
  ): Promise<CatalogProductRecord | null> {
    const history = await this.listPriceHistory(productId, 100);
    const target = history.find((h) => h.version === targetVersion);
    if (!target || !target.snapshot) return null;
    const snap = target.snapshot as Partial<CatalogProductRecord>;
    return this.updateProduct(
      productId,
      {
        title: snap.title,
        shortDescription: snap.shortDescription,
        fullDescription: snap.fullDescription,
        basePriceMinor: snap.basePriceMinor ?? null,
        promoPriceMinor: snap.promoPriceMinor ?? null,
        monthlyPriceMinor: snap.monthlyPriceMinor ?? null,
        publicPriceVisible: snap.publicPriceVisible,
        clientOnlyPricing: snap.clientOnlyPricing,
        requestQuoteMode: snap.requestQuoteMode,
        isPublished: snap.isPublished,
        availabilityStatus: snap.availabilityStatus,
        changeReason: reason || `Rollback to version ${targetVersion}`,
      },
      actorEmail
    );
  }
}
