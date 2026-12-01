/**
 * OPHIREUM NETWORK — Enterprise Financial, Staff/HR & Global Configuration Service (Phases 29, 33, 34)
 *
 * Implements:
 * - Financial Command Center extensions: expenses (integer minor units) & commercial quotations
 *   with immutable line-item price snapshots. Strictly maintains `live_payments_enabled = false`.
 * - Staff & HR Administration: staff directory, departments, workload, training records, offboarding
 *   (no payroll processing).
 * - Database-backed versioned Global System Configuration (`system_configuration_versions`) with
 *   strict blocklist against editing runtime environment secrets/keys from the browser.
 */

import crypto from 'crypto';
import { PostgresPoolManager } from '../db/postgresPool';
import { sanitizeCmsString } from './cmsService';

export interface FinancialExpenseRecord {
  id: string;
  expenseReference: string;
  category: string;
  vendorName: string;
  description: string;
  currency: 'USD' | 'PHP';
  amountMinor: number;
  incurredDate: string;
  approvalStatus: 'recorded' | 'approved' | 'rejected' | 'reimbursed';
  approvedBy: string | null;
  linkedProjectId: string | null;
  receiptReference: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface QuotationLineItem {
  productId?: string;
  title: string;
  quantity: number;
  unitPriceMinor: number;
  lineTotalMinor: number;
}

export interface FinancialQuotationRecord {
  id: string;
  quoteNumber: string;
  clientName: string;
  clientEmail: string;
  organizationName: string;
  linkedClientId: string | null;
  linkedLeadId: string | null;
  currency: 'USD' | 'PHP';
  lineItems: QuotationLineItem[];
  subtotalMinor: number;
  discountMinor: number;
  taxMinor: number;
  totalMinor: number;
  status: 'draft' | 'sent' | 'accepted' | 'declined' | 'expired' | 'converted';
  notes: string;
  validUntil: string | null;
  acceptedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface StaffProfileRecord {
  id: string;
  staffCode: string;
  adminUserId: string | null;
  email: string;
  fullName: string;
  department: string;
  jobTitle: string;
  roleCode: string;
  employmentStatus: 'invited' | 'active' | 'on_leave' | 'offboarding' | 'offboarded';
  availabilityStatus: 'available' | 'busy' | 'away' | 'unavailable';
  weeklyCapacityHours: number;
  assignedWorkloadHours: number;
  skills: string[];
  trainingRecords: Array<{ title: string; completedAt: string; status: string }>;
  hiredAt: string;
  offboardedAt: string | null;
  offboardingNote: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SystemConfigEntry {
  key: string;
  version: number;
  value: unknown;
  category: string;
  description: string;
  updatedBy: string;
  updatedAt: string;
}

const DEFAULT_CONFIGS: Array<{ key: string; value: unknown; category: string; description: string }> = [
  { key: 'brand.company_name', value: 'OPHIREUM MULTIMEDIA PRODUCTION', category: 'branding', description: 'Official corporate identity name' },
  { key: 'brand.official_email', value: 'contact@ophireummultimedia.com', category: 'communications', description: 'Official corporate sender and inbound contact address' },
  { key: 'brand.timezone', value: 'Asia/Manila', category: 'general', description: 'Primary corporate operating timezone' },
  { key: 'commerce.live_payments_enabled', value: false, category: 'finance', description: 'Must remain false until formal live gateway compliance sign-off' },
  { key: 'commerce.default_currency', value: 'USD', category: 'finance', description: 'Primary commercial display currency (USD or PHP)' },
  { key: 'commerce.tax_rate_bps', value: 0, category: 'finance', description: 'Default commercial tax rate in basis points (0 = 0.00%)' },
  { key: 'ai.default_daily_budget_usd', value: 25, category: 'ai_governance', description: 'Organization-wide daily AI spend ceiling in USD' },
  { key: 'ai.front_desk_enabled', value: true, category: 'ai_governance', description: 'Public AI Front Desk availability toggle' },
  { key: 'appointments.slot_duration_minutes', value: 45, category: 'appointments', description: 'Standard consultation slot length in minutes' },
  { key: 'security.session_idle_timeout_minutes', value: 60, category: 'security', description: 'Admin session idle timeout threshold' },
  { key: 'portal.require_admin_approval_for_clients', value: false, category: 'clients', description: 'Require manual admin approval before new clients become active' },
];

const FORBIDDEN_CONFIG_KEY_PATTERN =
  /(secret|password|api[_-]?key|token|private[_-]?key|database_url|supabase_service_role|resend_api|gemini_api|jwt|webhook_secret)/i;

export function toCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  // Prevent CSV formula injection in spreadsheet tools
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export class EnterpriseOpsService {
  private readonly pgPool: PostgresPoolManager | null;
  private readonly localExpenses = new Map<string, FinancialExpenseRecord>();
  private readonly localQuotations = new Map<string, FinancialQuotationRecord>();
  private readonly localStaff = new Map<string, StaffProfileRecord>();
  private readonly localConfigs = new Map<string, SystemConfigEntry[]>();

  constructor(options: { pgPool?: PostgresPoolManager | null } = {}) {
    this.pgPool = options.pgPool ?? null;
    const now = new Date().toISOString();
    for (const def of DEFAULT_CONFIGS) {
      this.localConfigs.set(def.key, [
        {
          key: def.key,
          version: 1,
          value: def.value,
          category: def.category,
          description: def.description,
          updatedBy: 'system_default',
          updatedAt: now,
        },
      ]);
    }
  }

  private get usePg(): boolean {
    return Boolean(this.pgPool && this.pgPool.isConfigured);
  }

  // ---- Expenses ----
  async createExpense(
    input: {
      category: string;
      vendorName: string;
      description: string;
      currency?: 'USD' | 'PHP';
      amountMinor: number;
      incurredDate?: string;
      linkedProjectId?: string | null;
      receiptReference?: string;
    },
    actorEmail: string
  ): Promise<FinancialExpenseRecord> {
    if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new Error('Expense amountMinor must be a positive integer.');
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const incurredDate = (input.incurredDate || now.slice(0, 10)).slice(0, 10);
    const rec: FinancialExpenseRecord = {
      id,
      expenseReference: `EXP-${incurredDate.replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      category: sanitizeCmsString(input.category, 80),
      vendorName: sanitizeCmsString(input.vendorName, 140),
      description: sanitizeCmsString(input.description, 500),
      currency: input.currency === 'PHP' ? 'PHP' : 'USD',
      amountMinor: input.amountMinor,
      incurredDate,
      approvalStatus: 'recorded',
      approvedBy: null,
      linkedProjectId: input.linkedProjectId || null,
      receiptReference: sanitizeCmsString(input.receiptReference || '', 160),
      createdBy: actorEmail,
      createdAt: now,
      updatedAt: now,
    };
    if (this.usePg) {
      await this.pgPool!.query(
        `INSERT INTO public.financial_expenses
          (id, expense_reference, category, vendor_name, description, currency, amount_minor, incurred_date, approval_status, linked_project_id, receipt_reference, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          rec.id, rec.expenseReference, rec.category, rec.vendorName, rec.description, rec.currency,
          rec.amountMinor, rec.incurredDate, rec.approvalStatus, rec.linkedProjectId, rec.receiptReference, rec.createdBy,
        ]
      );
    } else {
      this.localExpenses.set(rec.id, rec);
    }
    return rec;
  }

  async listExpenses(): Promise<FinancialExpenseRecord[]> {
    if (this.usePg) {
      try {
        const res = await this.pgPool!.query(`SELECT * FROM public.financial_expenses ORDER BY incurred_date DESC, created_at DESC LIMIT 200`);
        return res.rows.map((r) => ({
          id: String(r.id),
          expenseReference: String(r.expense_reference),
          category: String(r.category),
          vendorName: String(r.vendor_name),
          description: String(r.description),
          currency: r.currency === 'PHP' ? 'PHP' : 'USD',
          amountMinor: Number(r.amount_minor),
          incurredDate: String(r.incurred_date).slice(0, 10),
          approvalStatus: r.approval_status as FinancialExpenseRecord['approvalStatus'],
          approvedBy: r.approved_by || null,
          linkedProjectId: r.linked_project_id || null,
          receiptReference: String(r.receipt_reference || ''),
          createdBy: String(r.created_by),
          createdAt: new Date(r.created_at).toISOString(),
          updatedAt: new Date(r.updated_at).toISOString(),
        }));
      } catch {
        // fallback
      }
    }
    return Array.from(this.localExpenses.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async approveExpense(
    expenseId: string,
    status: 'approved' | 'rejected' | 'reimbursed',
    actorEmail: string
  ): Promise<FinancialExpenseRecord | null> {
    if (this.usePg) {
      const res = await this.pgPool!.query(
        `UPDATE public.financial_expenses SET approval_status = $1, approved_by = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
        [status, actorEmail, expenseId]
      );
      if (res.rows.length === 0) return null;
      const r = res.rows[0];
      return {
        id: String(r.id),
        expenseReference: String(r.expense_reference),
        category: String(r.category),
        vendorName: String(r.vendor_name),
        description: String(r.description),
        currency: r.currency === 'PHP' ? 'PHP' : 'USD',
        amountMinor: Number(r.amount_minor),
        incurredDate: String(r.incurred_date).slice(0, 10),
        approvalStatus: r.approval_status as FinancialExpenseRecord['approvalStatus'],
        approvedBy: r.approved_by || null,
        linkedProjectId: r.linked_project_id || null,
        receiptReference: String(r.receipt_reference || ''),
        createdBy: String(r.created_by),
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString(),
      };
    }
    const local = this.localExpenses.get(expenseId);
    if (!local) return null;
    local.approvalStatus = status;
    local.approvedBy = actorEmail;
    local.updatedAt = new Date().toISOString();
    return local;
  }

  // ---- Quotations ----
  async createQuotation(
    input: {
      clientName: string;
      clientEmail: string;
      organizationName?: string;
      linkedClientId?: string | null;
      linkedLeadId?: string | null;
      currency?: 'USD' | 'PHP';
      lineItems: Array<{ productId?: string; title: string; quantity: number; unitPriceMinor: number }>;
      discountMinor?: number;
      taxMinor?: number;
      notes?: string;
      validUntil?: string | null;
    },
    actorEmail: string
  ): Promise<FinancialQuotationRecord> {
    if (!Array.isArray(input.lineItems) || input.lineItems.length === 0) {
      throw new Error('At least one line item is required for a quotation.');
    }
    const lineItems: QuotationLineItem[] = input.lineItems.map((li) => {
      const qty = Math.max(1, Math.floor(Number(li.quantity || 1)));
      const unit = Math.max(0, Math.round(Number(li.unitPriceMinor || 0)));
      return {
        ...(li.productId ? { productId: li.productId } : {}),
        title: sanitizeCmsString(li.title, 200),
        quantity: qty,
        unitPriceMinor: unit,
        lineTotalMinor: qty * unit,
      };
    });
    const subtotalMinor = lineItems.reduce((sum, li) => sum + li.lineTotalMinor, 0);
    const discountMinor = Math.min(subtotalMinor, Math.max(0, Math.round(Number(input.discountMinor || 0))));
    const taxMinor = Math.max(0, Math.round(Number(input.taxMinor || 0)));
    const totalMinor = Math.max(0, subtotalMinor - discountMinor + taxMinor);
    const now = new Date().toISOString();
    const rec: FinancialQuotationRecord = {
      id: crypto.randomUUID(),
      quoteNumber: `QT-${now.slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      clientName: sanitizeCmsString(input.clientName, 140),
      clientEmail: sanitizeCmsString(input.clientEmail, 254).toLowerCase(),
      organizationName: sanitizeCmsString(input.organizationName || '', 160),
      linkedClientId: input.linkedClientId || null,
      linkedLeadId: input.linkedLeadId || null,
      currency: input.currency === 'PHP' ? 'PHP' : 'USD',
      lineItems,
      subtotalMinor,
      discountMinor,
      taxMinor,
      totalMinor,
      status: 'draft',
      notes: sanitizeCmsString(input.notes || '', 1500),
      validUntil: input.validUntil ? input.validUntil.slice(0, 10) : null,
      acceptedAt: null,
      createdBy: actorEmail,
      createdAt: now,
      updatedAt: now,
    };
    if (this.usePg) {
      await this.pgPool!.query(
        `INSERT INTO public.financial_quotations
          (id, quote_number, client_name, client_email, organization_name, linked_client_id, linked_lead_id, currency, line_items_json, subtotal_minor, discount_minor, tax_minor, total_minor, status, notes, valid_until, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14,$15,$16,$17)`,
        [
          rec.id, rec.quoteNumber, rec.clientName, rec.clientEmail, rec.organizationName, rec.linkedClientId,
          rec.linkedLeadId, rec.currency, JSON.stringify(rec.lineItems), rec.subtotalMinor, rec.discountMinor,
          rec.taxMinor, rec.totalMinor, rec.status, rec.notes, rec.validUntil, rec.createdBy,
        ]
      );
    } else {
      this.localQuotations.set(rec.id, rec);
    }
    return rec;
  }

  async listQuotations(): Promise<FinancialQuotationRecord[]> {
    if (this.usePg) {
      try {
        const res = await this.pgPool!.query(`SELECT * FROM public.financial_quotations ORDER BY created_at DESC LIMIT 200`);
        return res.rows.map((r) => ({
          id: String(r.id),
          quoteNumber: String(r.quote_number),
          clientName: String(r.client_name),
          clientEmail: String(r.client_email),
          organizationName: String(r.organization_name || ''),
          linkedClientId: r.linked_client_id || null,
          linkedLeadId: r.linked_lead_id || null,
          currency: r.currency === 'PHP' ? 'PHP' : 'USD',
          lineItems: Array.isArray(r.line_items_json) ? r.line_items_json : [],
          subtotalMinor: Number(r.subtotal_minor),
          discountMinor: Number(r.discount_minor),
          taxMinor: Number(r.tax_minor),
          totalMinor: Number(r.total_minor),
          status: r.status as FinancialQuotationRecord['status'],
          notes: String(r.notes || ''),
          validUntil: r.valid_until ? String(r.valid_until).slice(0, 10) : null,
          acceptedAt: r.accepted_at ? new Date(r.accepted_at).toISOString() : null,
          createdBy: String(r.created_by),
          createdAt: new Date(r.created_at).toISOString(),
          updatedAt: new Date(r.updated_at).toISOString(),
        }));
      } catch {
        // fallback
      }
    }
    return Array.from(this.localQuotations.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async updateQuotationStatus(
    quoteId: string,
    status: FinancialQuotationRecord['status']
  ): Promise<FinancialQuotationRecord | null> {
    if (this.usePg) {
      const res = await this.pgPool!.query(
        `UPDATE public.financial_quotations
         SET status = $1, accepted_at = CASE WHEN $1 = 'accepted' THEN NOW() ELSE accepted_at END, updated_at = NOW()
         WHERE id = $2 RETURNING *`,
        [status, quoteId]
      );
      if (res.rows.length === 0) return null;
      const list = await this.listQuotations();
      return list.find((q) => q.id === quoteId) || null;
    }
    const local = this.localQuotations.get(quoteId);
    if (!local) return null;
    local.status = status;
    if (status === 'accepted') local.acceptedAt = new Date().toISOString();
    local.updatedAt = new Date().toISOString();
    return local;
  }

  // ---- Staff & HR Directory ----
  async listStaff(): Promise<StaffProfileRecord[]> {
    if (this.usePg) {
      try {
        const res = await this.pgPool!.query(`SELECT * FROM public.staff_profiles ORDER BY created_at DESC LIMIT 200`);
        return res.rows.map((r) => ({
          id: String(r.id),
          staffCode: String(r.staff_code),
          adminUserId: r.admin_user_id || null,
          email: String(r.email),
          fullName: String(r.full_name),
          department: String(r.department),
          jobTitle: String(r.job_title),
          roleCode: String(r.role_code),
          employmentStatus: r.employment_status as StaffProfileRecord['employmentStatus'],
          availabilityStatus: r.availability_status as StaffProfileRecord['availabilityStatus'],
          weeklyCapacityHours: Number(r.weekly_capacity_hours || 40),
          assignedWorkloadHours: Number(r.assigned_workload_hours || 0),
          skills: Array.isArray(r.skills_json) ? r.skills_json : [],
          trainingRecords: Array.isArray(r.training_records_json) ? r.training_records_json : [],
          hiredAt: new Date(r.hired_at).toISOString(),
          offboardedAt: r.offboarded_at ? new Date(r.offboarded_at).toISOString() : null,
          offboardingNote: String(r.offboarding_note || ''),
          updatedBy: String(r.updated_by),
          createdAt: new Date(r.created_at).toISOString(),
          updatedAt: new Date(r.updated_at).toISOString(),
        }));
      } catch {
        // fallback
      }
    }
    return Array.from(this.localStaff.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createStaffProfile(
    input: {
      email: string;
      fullName: string;
      department: string;
      jobTitle: string;
      roleCode: string;
      weeklyCapacityHours?: number;
      skills?: string[];
      adminUserId?: string | null;
    },
    actorEmail: string
  ): Promise<StaffProfileRecord> {
    const now = new Date().toISOString();
    const rec: StaffProfileRecord = {
      id: crypto.randomUUID(),
      staffCode: `STF-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      adminUserId: input.adminUserId || null,
      email: sanitizeCmsString(input.email, 254).toLowerCase(),
      fullName: sanitizeCmsString(input.fullName, 140),
      department: sanitizeCmsString(input.department || 'Production Operations', 100),
      jobTitle: sanitizeCmsString(input.jobTitle || 'Operations Specialist', 120),
      roleCode: sanitizeCmsString(input.roleCode || 'production_staff', 60),
      employmentStatus: 'active',
      availabilityStatus: 'available',
      weeklyCapacityHours: Math.min(80, Math.max(0, Math.floor(Number(input.weeklyCapacityHours ?? 40)))),
      assignedWorkloadHours: 0,
      skills: Array.isArray(input.skills) ? input.skills.slice(0, 20).map((s) => sanitizeCmsString(String(s), 60)) : [],
      trainingRecords: [],
      hiredAt: now,
      offboardedAt: null,
      offboardingNote: '',
      updatedBy: actorEmail,
      createdAt: now,
      updatedAt: now,
    };
    if (this.usePg) {
      await this.pgPool!.query(
        `INSERT INTO public.staff_profiles
          (id, staff_code, admin_user_id, email, full_name, department, job_title, role_code, employment_status, availability_status, weekly_capacity_hours, assigned_workload_hours, skills_json, training_records_json, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14::jsonb,$15)`,
        [
          rec.id, rec.staffCode, rec.adminUserId, rec.email, rec.fullName, rec.department, rec.jobTitle,
          rec.roleCode, rec.employmentStatus, rec.availabilityStatus, rec.weeklyCapacityHours, rec.assignedWorkloadHours,
          JSON.stringify(rec.skills), JSON.stringify(rec.trainingRecords), rec.updatedBy,
        ]
      );
    } else {
      this.localStaff.set(rec.id, rec);
    }
    return rec;
  }

  async updateStaffProfile(
    staffId: string,
    patch: {
      department?: string;
      jobTitle?: string;
      roleCode?: string;
      employmentStatus?: StaffProfileRecord['employmentStatus'];
      availabilityStatus?: StaffProfileRecord['availabilityStatus'];
      weeklyCapacityHours?: number;
      assignedWorkloadHours?: number;
      skills?: string[];
      offboardingNote?: string;
    },
    actorEmail: string
  ): Promise<StaffProfileRecord | null> {
    const all = await this.listStaff();
    const existing = all.find((s) => s.id === staffId);
    if (!existing) return null;

    const now = new Date().toISOString();
    const nextStatus = patch.employmentStatus ?? existing.employmentStatus;
    const updated: StaffProfileRecord = {
      ...existing,
      department: patch.department !== undefined ? sanitizeCmsString(patch.department, 100) : existing.department,
      jobTitle: patch.jobTitle !== undefined ? sanitizeCmsString(patch.jobTitle, 120) : existing.jobTitle,
      roleCode: patch.roleCode !== undefined ? sanitizeCmsString(patch.roleCode, 60) : existing.roleCode,
      employmentStatus: nextStatus,
      availabilityStatus:
        nextStatus === 'offboarded'
          ? 'unavailable'
          : (patch.availabilityStatus ?? existing.availabilityStatus),
      weeklyCapacityHours:
        patch.weeklyCapacityHours !== undefined
          ? Math.min(80, Math.max(0, Math.floor(patch.weeklyCapacityHours)))
          : existing.weeklyCapacityHours,
      assignedWorkloadHours:
        patch.assignedWorkloadHours !== undefined
          ? Math.min(168, Math.max(0, Math.floor(patch.assignedWorkloadHours)))
          : existing.assignedWorkloadHours,
      skills: patch.skills !== undefined ? patch.skills.slice(0, 20).map((s) => sanitizeCmsString(s, 60)) : existing.skills,
      offboardedAt: nextStatus === 'offboarded' ? (existing.offboardedAt || now) : existing.offboardedAt,
      offboardingNote:
        patch.offboardingNote !== undefined ? sanitizeCmsString(patch.offboardingNote, 500) : existing.offboardingNote,
      updatedBy: actorEmail,
      updatedAt: now,
    };

    if (this.usePg) {
      await this.pgPool!.query(
        `UPDATE public.staff_profiles
         SET department = $1, job_title = $2, role_code = $3, employment_status = $4, availability_status = $5,
             weekly_capacity_hours = $6, assigned_workload_hours = $7, skills_json = $8::jsonb,
             offboarded_at = $9, offboarding_note = $10, updated_by = $11, updated_at = NOW()
         WHERE id = $12`,
        [
          updated.department, updated.jobTitle, updated.roleCode, updated.employmentStatus, updated.availabilityStatus,
          updated.weeklyCapacityHours, updated.assignedWorkloadHours, JSON.stringify(updated.skills),
          updated.offboardedAt, updated.offboardingNote, updated.updatedBy, updated.id,
        ]
      );
    } else {
      this.localStaff.set(updated.id, updated);
    }
    return updated;
  }

  // ---- Versioned Global System Configuration ----
  async listSystemConfigs(): Promise<SystemConfigEntry[]> {
    const merged = new Map<string, SystemConfigEntry>();
    for (const [k, versions] of this.localConfigs.entries()) {
      merged.set(k, versions[versions.length - 1]);
    }
    if (this.usePg) {
      try {
        const res = await this.pgPool!.query<{
          config_key: string;
          version: number;
          value_json: unknown;
          category: string;
          description: string;
          updated_by: string;
          created_at: string;
        }>(
          `SELECT DISTINCT ON (config_key) config_key, version, value_json, category, description, updated_by, created_at
           FROM public.system_configuration_versions
           ORDER BY config_key, version DESC`
        );
        for (const r of res.rows) {
          merged.set(r.config_key, {
            key: r.config_key,
            version: Number(r.version),
            value: r.value_json,
            category: r.category,
            description: r.description,
            updatedBy: r.updated_by,
            updatedAt: new Date(r.created_at).toISOString(),
          });
        }
      } catch {
        // fallback to defaults
      }
    }
    return Array.from(merged.values()).sort((a, b) => a.key.localeCompare(b.key));
  }

  async setSystemConfig(
    keyRaw: string,
    value: unknown,
    category: string,
    description: string,
    actorEmail: string
  ): Promise<SystemConfigEntry> {
    const key = keyRaw.trim().replace(/[^a-zA-Z0-9_.-]/g, '');
    if (!key || key.length > 80) {
      throw new Error('Invalid configuration key.');
    }
    if (FORBIDDEN_CONFIG_KEY_PATTERN.test(key)) {
      throw new Error(
        'Security policy prohibits editing runtime environment secrets, API keys, or credentials from the browser.'
      );
    }
    if (key === 'commerce.live_payments_enabled' && value === true) {
      throw new Error(
        'Live commercial payment enablement is blocked by deployment policy until formal provider & owner authorization.'
      );
    }

    const now = new Date().toISOString();
    const cleanCat = sanitizeCmsString(category || 'general', 60);
    const cleanDesc = sanitizeCmsString(description || '', 300);

    if (this.usePg) {
      const verRes = await this.pgPool!.query<{ max_ver: number | null }>(
        `SELECT MAX(version) AS max_ver FROM public.system_configuration_versions WHERE config_key = $1`,
        [key]
      );
      const nextVersion = Number(verRes.rows[0]?.max_ver || 0) + 1;
      await this.pgPool!.query(
        `INSERT INTO public.system_configuration_versions
          (id, config_key, version, value_json, category, description, updated_by)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)`,
        [crypto.randomUUID(), key, nextVersion, JSON.stringify(value), cleanCat, cleanDesc, actorEmail]
      );
      const entry: SystemConfigEntry = {
        key,
        version: nextVersion,
        value,
        category: cleanCat,
        description: cleanDesc,
        updatedBy: actorEmail,
        updatedAt: now,
      };
      const existing = this.localConfigs.get(key) || [];
      existing.push(entry);
      this.localConfigs.set(key, existing);
      return entry;
    }

    const existing = this.localConfigs.get(key) || [];
    const nextVersion = existing.length + 1;
    const entry: SystemConfigEntry = {
      key,
      version: nextVersion,
      value,
      category: cleanCat,
      description: cleanDesc,
      updatedBy: actorEmail,
      updatedAt: now,
    };
    existing.push(entry);
    this.localConfigs.set(key, existing);
    return entry;
  }

  async listSystemConfigHistory(key: string): Promise<SystemConfigEntry[]> {
    if (this.usePg) {
      try {
        const res = await this.pgPool!.query(
          `SELECT config_key, version, value_json, category, description, updated_by, created_at
           FROM public.system_configuration_versions
           WHERE config_key = $1
           ORDER BY version DESC LIMIT 30`,
          [key]
        );
        if (res.rows.length > 0) {
          return res.rows.map((r) => ({
            key: String(r.config_key),
            version: Number(r.version),
            value: r.value_json,
            category: String(r.category),
            description: String(r.description),
            updatedBy: String(r.updated_by),
            updatedAt: new Date(r.created_at).toISOString(),
          }));
        }
      } catch {
        // fallback
      }
    }
    return [...(this.localConfigs.get(key) || [])].reverse();
  }
}
