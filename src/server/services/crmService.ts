import crypto from 'crypto';
import { PostgresPoolManager } from '../db/postgresPool';

export type CrmPipelineStage =
  | 'new_lead'
  | 'qualified'
  | 'consultation_scheduled'
  | 'discovery_completed'
  | 'proposal_prepared'
  | 'proposal_submitted'
  | 'negotiation'
  | 'won'
  | 'lost'
  | 'customer_onboarding';

export type CrmActivityType =
  | 'lead_created'
  | 'stage_transition'
  | 'call_logged'
  | 'email_logged'
  | 'consultation_logged'
  | 'proposal_logged'
  | 'follow_up_scheduled'
  | 'note'
  | 'ai_agent_recommendation';

export const CRM_PIPELINE_STAGES: readonly CrmPipelineStage[] = [
  'new_lead',
  'qualified',
  'consultation_scheduled',
  'discovery_completed',
  'proposal_prepared',
  'proposal_submitted',
  'negotiation',
  'won',
  'lost',
  'customer_onboarding',
] as const;

export const ALLOWED_CRM_STAGE_TRANSITIONS: Record<CrmPipelineStage, readonly CrmPipelineStage[]> = {
  new_lead: ['qualified', 'consultation_scheduled', 'lost'],
  qualified: ['consultation_scheduled', 'discovery_completed', 'proposal_prepared', 'lost'],
  consultation_scheduled: ['discovery_completed', 'qualified', 'lost'],
  discovery_completed: ['proposal_prepared', 'lost'],
  proposal_prepared: ['proposal_submitted', 'discovery_completed', 'lost'],
  proposal_submitted: ['negotiation', 'won', 'lost'],
  negotiation: ['won', 'lost', 'proposal_prepared'],
  won: ['customer_onboarding'],
  lost: ['qualified'],
  customer_onboarding: [],
};

export interface CrmLeadRecord {
  id: string;
  leadReference: string;
  fullName: string;
  email: string;
  phone: string;
  organizationName: string;
  source: string;
  serviceDivision: string;
  stage: CrmPipelineStage;
  qualificationScore: number;
  estimatedValueUsdMinor: number;
  assignedOwner: string;
  nextFollowUpAt?: string | null;
  linkedInquiryId?: string | null;
  linkedCustomerId?: string | null;
  linkedOrderId?: string | null;
  notes: string;
  tags: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CrmLeadActivityRecord {
  id: string;
  leadId: string;
  activityType: CrmActivityType;
  summary: string;
  actor: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface CrmPipelineSummary {
  generatedAt: string;
  totalLeads: number;
  activePipelineLeads: number;
  wonLeads: number;
  onboardingLeads: number;
  lostLeads: number;
  conversionRatePct: number;
  totalEstimatedPipelineUsdMinor: number;
  wonValueUsdMinor: number;
  byStage: Record<CrmPipelineStage, number>;
  bySource: Record<string, number>;
}

function computeEvidenceQualificationScore(input: {
  organizationName?: string;
  phone?: string;
  serviceDivision?: string;
  estimatedValueUsdMinor?: number;
  notes?: string;
}): number {
  let score = 20;
  if (input.organizationName && input.organizationName.trim().length >= 2) score += 20;
  if (input.phone && input.phone.trim().length >= 7) score += 10;
  if (input.serviceDivision && input.serviceDivision.trim().length >= 2) score += 15;
  if (typeof input.estimatedValueUsdMinor === 'number' && input.estimatedValueUsdMinor > 0) {
    score += input.estimatedValueUsdMinor >= 500_000 ? 25 : 15;
  }
  if (input.notes && input.notes.trim().length >= 20) score += 10;
  return Math.max(0, Math.min(100, score));
}

function mapLeadRow(row: Record<string, any>): CrmLeadRecord {
  return {
    id: String(row.id),
    leadReference: String(row.lead_reference),
    fullName: String(row.full_name),
    email: String(row.email),
    phone: String(row.phone || ''),
    organizationName: String(row.organization_name || ''),
    source: String(row.source || 'website'),
    serviceDivision: String(row.service_division || ''),
    stage: row.stage as CrmPipelineStage,
    qualificationScore: Number(row.qualification_score || 0),
    estimatedValueUsdMinor: Number(row.estimated_value_usd_minor || 0),
    assignedOwner: String(row.assigned_owner || ''),
    nextFollowUpAt: row.next_follow_up_at ? new Date(row.next_follow_up_at).toISOString() : null,
    linkedInquiryId: row.linked_inquiry_id ? String(row.linked_inquiry_id) : null,
    linkedCustomerId: row.linked_customer_id ? String(row.linked_customer_id) : null,
    linkedOrderId: row.linked_order_id ? String(row.linked_order_id) : null,
    notes: String(row.notes || ''),
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
    createdBy: String(row.created_by || 'system'),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function mapActivityRow(row: Record<string, any>): CrmLeadActivityRecord {
  return {
    id: String(row.id),
    leadId: String(row.lead_id),
    activityType: row.activity_type as CrmActivityType,
    summary: String(row.summary),
    actor: String(row.actor),
    metadata: row.metadata && typeof row.metadata === 'object' ? (row.metadata as Record<string, unknown>) : {},
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export class CrmPersistenceUnavailableError extends Error {
  public readonly statusCode = 503;
  public readonly code = 'CRM_DATABASE_UNAVAILABLE';
  constructor(message = 'Production CRM persistence requires a configured PostgreSQL database; in-memory fallback is disabled in production.') {
    super(message);
    this.name = 'CrmPersistenceUnavailableError';
  }
}

export class EnterpriseCrmService {
  private readonly pgPool?: PostgresPoolManager;
  private readonly leads: CrmLeadRecord[] = [];
  private readonly activities: CrmLeadActivityRecord[] = [];

  constructor(deps?: { pgPool?: PostgresPoolManager }) {
    this.pgPool = deps?.pgPool;
  }

  private get usePostgres(): boolean {
    return Boolean(this.pgPool && this.pgPool.isConfigured);
  }

  private assertDurablePersistenceAllowed(): void {
    if (!this.usePostgres && process.env.NODE_ENV === 'production') {
      throw new CrmPersistenceUnavailableError();
    }
  }

  async findDuplicateLeads(email: string, organizationName?: string): Promise<CrmLeadRecord[]> {
    this.assertDurablePersistenceAllowed();
    const cleanEmail = email.trim().toLowerCase();
    const cleanOrg = (organizationName || '').trim().toLowerCase();
    if (!cleanEmail) return [];
    if (this.usePostgres && this.pgPool) {
      const { rows } = await this.pgPool.query<Record<string, any>>(
        `SELECT * FROM public.crm_leads
         WHERE LOWER(email) = $1
            OR ($2 <> '' AND LOWER(organization_name) = $2)
         ORDER BY updated_at DESC
         LIMIT 10`,
        [cleanEmail, cleanOrg]
      );
      return rows.map(mapLeadRow);
    }
    return this.leads.filter(
      (l) =>
        l.email.toLowerCase() === cleanEmail ||
        (Boolean(cleanOrg) && l.organizationName.toLowerCase() === cleanOrg)
    );
  }

  async createLead(input: {
    fullName: string;
    email: string;
    phone?: string;
    organizationName?: string;
    source?: string;
    serviceDivision?: string;
    estimatedValueUsdMinor?: number;
    assignedOwner?: string;
    nextFollowUpAt?: string | null;
    linkedInquiryId?: string | null;
    notes?: string;
    tags?: string[];
    createdBy: string;
  }): Promise<{ lead: CrmLeadRecord; initialActivity: CrmLeadActivityRecord; potentialDuplicates?: CrmLeadRecord[] }> {
    this.assertDurablePersistenceAllowed();
    const potentialDuplicates = await this.findDuplicateLeads(input.email, input.organizationName);
    const id = crypto.randomUUID();
    const year = new Date().getUTCFullYear();
    const leadReference = `OPM-CRM-${year}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const now = new Date().toISOString();
    const estimatedValueUsdMinor =
      typeof input.estimatedValueUsdMinor === 'number' && Number.isFinite(input.estimatedValueUsdMinor)
        ? Math.max(0, Math.floor(input.estimatedValueUsdMinor))
        : 0;
    const qualificationScore = computeEvidenceQualificationScore({
      organizationName: input.organizationName,
      phone: input.phone,
      serviceDivision: input.serviceDivision,
      estimatedValueUsdMinor,
      notes: input.notes,
    });
    const tags = Array.isArray(input.tags)
      ? Array.from(new Set(input.tags.map((t) => String(t).trim().slice(0, 40)).filter(Boolean))).slice(0, 12)
      : [];

    const lead: CrmLeadRecord = {
      id,
      leadReference,
      fullName: input.fullName.trim(),
      email: input.email.trim().toLowerCase(),
      phone: (input.phone || '').trim(),
      organizationName: (input.organizationName || '').trim(),
      source: (input.source || 'website').trim(),
      serviceDivision: (input.serviceDivision || '').trim(),
      stage: 'new_lead',
      qualificationScore,
      estimatedValueUsdMinor,
      assignedOwner: (input.assignedOwner || '').trim(),
      nextFollowUpAt: input.nextFollowUpAt || null,
      linkedInquiryId: input.linkedInquiryId || null,
      linkedCustomerId: null,
      linkedOrderId: null,
      notes: (input.notes || '').trim(),
      tags,
      createdBy: input.createdBy,
      createdAt: now,
      updatedAt: now,
    };

    const initialActivity: CrmLeadActivityRecord = {
      id: crypto.randomUUID(),
      leadId: id,
      activityType: 'lead_created',
      summary: `Lead captured from source "${lead.source}" with initial evidence score ${qualificationScore}/100.${
        potentialDuplicates.length > 0
          ? ` (${potentialDuplicates.length} existing matching lead(s) detected.)`
          : ''
      }`,
      actor: input.createdBy,
      metadata: {
        stage: lead.stage,
        qualificationScore,
        source: lead.source,
        duplicateReferences: potentialDuplicates.map((d) => d.leadReference),
      },
      createdAt: now,
    };

    if (this.usePostgres && this.pgPool) {
      await this.pgPool.withTransaction(async (client) => {
        await client.query(
          `INSERT INTO public.crm_leads (
            id, lead_reference, full_name, email, phone, organization_name, source,
            service_division, stage, qualification_score, estimated_value_usd_minor,
            assigned_owner, next_follow_up_at, linked_inquiry_id, notes, tags, created_by,
            created_at, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7,
            $8, $9, $10, $11,
            $12, $13, $14, $15, $16::jsonb, $17,
            $18, $19
          )`,
          [
            lead.id,
            lead.leadReference,
            lead.fullName,
            lead.email,
            lead.phone,
            lead.organizationName,
            lead.source,
            lead.serviceDivision,
            lead.stage,
            lead.qualificationScore,
            lead.estimatedValueUsdMinor,
            lead.assignedOwner,
            lead.nextFollowUpAt,
            lead.linkedInquiryId,
            lead.notes,
            JSON.stringify(lead.tags),
            lead.createdBy,
            lead.createdAt,
            lead.updatedAt,
          ]
        );
        await client.query(
          `INSERT INTO public.crm_lead_activities (id, lead_id, activity_type, summary, actor, metadata, created_at)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
          [
            initialActivity.id,
            initialActivity.leadId,
            initialActivity.activityType,
            initialActivity.summary,
            initialActivity.actor,
            JSON.stringify(initialActivity.metadata),
            initialActivity.createdAt,
          ]
        );
      });
      return { lead, initialActivity, potentialDuplicates };
    }

    this.leads.push(lead);
    this.activities.push(initialActivity);
    return { lead: { ...lead }, initialActivity: { ...initialActivity }, potentialDuplicates };
  }

  async listLeads(filters?: {
    stage?: string;
    owner?: string;
    source?: string;
    q?: string;
  }): Promise<CrmLeadRecord[]> {
    this.assertDurablePersistenceAllowed();
    if (this.usePostgres && this.pgPool) {
      const clauses: string[] = [];
      const params: unknown[] = [];
      if (filters?.stage && CRM_PIPELINE_STAGES.includes(filters.stage as CrmPipelineStage)) {
        params.push(filters.stage);
        clauses.push(`stage = $${params.length}`);
      }
      if (filters?.owner) {
        params.push(filters.owner.trim());
        clauses.push(`assigned_owner = $${params.length}`);
      }
      if (filters?.source) {
        params.push(filters.source.trim());
        clauses.push(`source = $${params.length}`);
      }
      if (filters?.q) {
        params.push(`%${filters.q.trim().toLowerCase()}%`);
        clauses.push(
          `(LOWER(full_name) LIKE $${params.length} OR LOWER(email) LIKE $${params.length} OR LOWER(organization_name) LIKE $${params.length} OR LOWER(lead_reference) LIKE $${params.length})`
        );
      }
      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const { rows } = await this.pgPool.query<Record<string, any>>(
        `SELECT * FROM public.crm_leads ${where} ORDER BY updated_at DESC LIMIT 250`,
        params
      );
      return rows.map(mapLeadRow);
    }

    const q = filters?.q?.trim().toLowerCase();
    return [...this.leads]
      .filter((l) => (!filters?.stage || l.stage === filters.stage))
      .filter((l) => (!filters?.owner || l.assignedOwner === filters.owner.trim()))
      .filter((l) => (!filters?.source || l.source === filters.source.trim()))
      .filter(
        (l) =>
          !q ||
          l.fullName.toLowerCase().includes(q) ||
          l.email.toLowerCase().includes(q) ||
          l.organizationName.toLowerCase().includes(q) ||
          l.leadReference.toLowerCase().includes(q)
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getLeadDetail(
    leadId: string
  ): Promise<{ lead: CrmLeadRecord; activities: CrmLeadActivityRecord[] } | null> {
    this.assertDurablePersistenceAllowed();
    if (this.usePostgres && this.pgPool) {
      const { rows } = await this.pgPool.query<Record<string, any>>(
        'SELECT * FROM public.crm_leads WHERE id = $1 LIMIT 1',
        [leadId]
      );
      if (!rows[0]) return null;
      const actRes = await this.pgPool.query<Record<string, any>>(
        'SELECT * FROM public.crm_lead_activities WHERE lead_id = $1 ORDER BY created_at DESC LIMIT 100',
        [leadId]
      );
      return {
        lead: mapLeadRow(rows[0]),
        activities: actRes.rows.map(mapActivityRow),
      };
    }

    const lead = this.leads.find((l) => l.id === leadId);
    if (!lead) return null;
    const activities = this.activities
      .filter((a) => a.leadId === leadId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { lead: { ...lead }, activities: activities.map((a) => ({ ...a })) };
  }

  async transitionLeadStage(input: {
    leadId: string;
    nextStage: CrmPipelineStage;
    actor: string;
    note?: string;
    assignedOwner?: string;
    nextFollowUpAt?: string | null;
    linkedCustomerId?: string | null;
    linkedOrderId?: string | null;
    estimatedValueUsdMinor?: number;
  }): Promise<{ lead?: CrmLeadRecord; activity?: CrmLeadActivityRecord; error?: string; statusCode?: number }> {
    const detail = await this.getLeadDetail(input.leadId);
    if (!detail) {
      return { error: 'CRM lead not found.', statusCode: 404 };
    }
    const current = detail.lead;
    const allowedNext = ALLOWED_CRM_STAGE_TRANSITIONS[current.stage] || [];
    if (input.nextStage !== current.stage && !allowedNext.includes(input.nextStage)) {
      return {
        error: `Invalid CRM pipeline transition from "${current.stage}" to "${input.nextStage}". Allowed next stages: ${
          allowedNext.length > 0 ? allowedNext.join(', ') : 'none (terminal)'
        }.`,
        statusCode: 400,
      };
    }

    const now = new Date().toISOString();
    const updatedOwner =
      input.assignedOwner !== undefined ? input.assignedOwner.trim() : current.assignedOwner;
    const updatedFollowUp =
      input.nextFollowUpAt !== undefined ? input.nextFollowUpAt : current.nextFollowUpAt || null;
    const updatedCustomerId =
      input.linkedCustomerId !== undefined ? input.linkedCustomerId : current.linkedCustomerId || null;
    const updatedOrderId =
      input.linkedOrderId !== undefined ? input.linkedOrderId : current.linkedOrderId || null;
    const updatedValue =
      typeof input.estimatedValueUsdMinor === 'number' && Number.isFinite(input.estimatedValueUsdMinor)
        ? Math.max(0, Math.floor(input.estimatedValueUsdMinor))
        : current.estimatedValueUsdMinor;

    const activity: CrmLeadActivityRecord = {
      id: crypto.randomUUID(),
      leadId: current.id,
      activityType: 'stage_transition',
      summary:
        input.note?.trim() ||
        `Pipeline stage updated from "${current.stage}" to "${input.nextStage}".`,
      actor: input.actor,
      metadata: {
        fromStage: current.stage,
        toStage: input.nextStage,
        assignedOwner: updatedOwner,
      },
      createdAt: now,
    };

    if (this.usePostgres && this.pgPool) {
      let updatedLead: CrmLeadRecord | undefined;
      await this.pgPool.withTransaction(async (client) => {
        const { rows } = await client.query<Record<string, any>>(
          `UPDATE public.crm_leads
           SET stage = $1,
               assigned_owner = $2,
               next_follow_up_at = $3,
               linked_customer_id = $4,
               linked_order_id = $5,
               estimated_value_usd_minor = $6,
               updated_at = $7
           WHERE id = $8
           RETURNING *`,
          [
            input.nextStage,
            updatedOwner,
            updatedFollowUp,
            updatedCustomerId,
            updatedOrderId,
            updatedValue,
            now,
            current.id,
          ]
        );
        updatedLead = mapLeadRow(rows[0]);
        await client.query(
          `INSERT INTO public.crm_lead_activities (id, lead_id, activity_type, summary, actor, metadata, created_at)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
          [
            activity.id,
            activity.leadId,
            activity.activityType,
            activity.summary,
            activity.actor,
            JSON.stringify(activity.metadata),
            activity.createdAt,
          ]
        );
      });
      return { lead: updatedLead, activity };
    }

    const idx = this.leads.findIndex((l) => l.id === current.id);
    const updated: CrmLeadRecord = {
      ...current,
      stage: input.nextStage,
      assignedOwner: updatedOwner,
      nextFollowUpAt: updatedFollowUp,
      linkedCustomerId: updatedCustomerId,
      linkedOrderId: updatedOrderId,
      estimatedValueUsdMinor: updatedValue,
      updatedAt: now,
    };
    this.leads[idx] = updated;
    this.activities.push(activity);
    return { lead: { ...updated }, activity: { ...activity } };
  }

  async logActivity(input: {
    leadId: string;
    activityType: CrmActivityType;
    summary: string;
    actor: string;
    metadata?: Record<string, unknown>;
    nextFollowUpAt?: string | null;
  }): Promise<{ activity?: CrmLeadActivityRecord; error?: string; statusCode?: number }> {
    const detail = await this.getLeadDetail(input.leadId);
    if (!detail) {
      return { error: 'CRM lead not found.', statusCode: 404 };
    }
    const now = new Date().toISOString();
    const activity: CrmLeadActivityRecord = {
      id: crypto.randomUUID(),
      leadId: input.leadId,
      activityType: input.activityType,
      summary: input.summary.trim(),
      actor: input.actor,
      metadata: input.metadata || {},
      createdAt: now,
    };

    if (this.usePostgres && this.pgPool) {
      await this.pgPool.withTransaction(async (client) => {
        await client.query(
          `INSERT INTO public.crm_lead_activities (id, lead_id, activity_type, summary, actor, metadata, created_at)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
          [
            activity.id,
            activity.leadId,
            activity.activityType,
            activity.summary,
            activity.actor,
            JSON.stringify(activity.metadata),
            activity.createdAt,
          ]
        );
        if (input.nextFollowUpAt !== undefined) {
          await client.query(
            'UPDATE public.crm_leads SET next_follow_up_at = $1, updated_at = $2 WHERE id = $3',
            [input.nextFollowUpAt, now, input.leadId]
          );
        }
      });
      return { activity };
    }

    this.activities.push(activity);
    if (input.nextFollowUpAt !== undefined) {
      const target = this.leads.find((l) => l.id === input.leadId);
      if (target) {
        target.nextFollowUpAt = input.nextFollowUpAt;
        target.updatedAt = now;
      }
    }
    return { activity: { ...activity } };
  }

  async getPipelineSummary(): Promise<CrmPipelineSummary> {
    const all = await this.listLeads();
    const byStage = CRM_PIPELINE_STAGES.reduce<Record<CrmPipelineStage, number>>((acc, stage) => {
      acc[stage] = 0;
      return acc;
    }, {} as Record<CrmPipelineStage, number>);
    const bySource: Record<string, number> = {};
    let totalEstimatedPipelineUsdMinor = 0;
    let wonValueUsdMinor = 0;

    for (const lead of all) {
      byStage[lead.stage] = (byStage[lead.stage] || 0) + 1;
      bySource[lead.source] = (bySource[lead.source] || 0) + 1;
      if (lead.stage !== 'lost') {
        totalEstimatedPipelineUsdMinor += lead.estimatedValueUsdMinor;
      }
      if (lead.stage === 'won' || lead.stage === 'customer_onboarding') {
        wonValueUsdMinor += lead.estimatedValueUsdMinor;
      }
    }

    const wonLeads = byStage.won + byStage.customer_onboarding;
    const lostLeads = byStage.lost;
    const closedTotal = wonLeads + lostLeads;
    const conversionRatePct =
      closedTotal > 0 ? Number(((wonLeads / closedTotal) * 100).toFixed(1)) : 0;

    return {
      generatedAt: new Date().toISOString(),
      totalLeads: all.length,
      activePipelineLeads: all.length - wonLeads - lostLeads,
      wonLeads,
      onboardingLeads: byStage.customer_onboarding,
      lostLeads,
      conversionRatePct,
      totalEstimatedPipelineUsdMinor,
      wonValueUsdMinor,
      byStage,
      bySource,
    };
  }
}
