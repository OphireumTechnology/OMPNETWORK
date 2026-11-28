import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { PostgresPoolManager } from '../db/postgresPool';
import {
  CONFIGURABLE_MASTERPLAN_TARGETS,
  SEED_ACADEMY_COURSES,
  SEED_ACADEMY_INSTRUCTORS,
  SEED_CASE_STUDIES,
  SEED_COMMUNITY_PROJECTS,
  SEED_FUNDING_OPPORTUNITIES,
  SEED_GOVERNANCE_REVIEWS,
  SEED_IMPACT_METRICS,
  SEED_INNOVATION_PROGRAMS,
  SEED_PARTNERSHIPS,
  SEED_RESEARCH_PROJECTS,
  SEED_RESPONSIBLE_AI_SYSTEMS,
  SEED_WORKSHOPS,
} from './seedData';
import {
  AcademyCourseRecord,
  AcademyEnrollmentRecord,
  AcademyFeedbackRecord,
  AcademyInstructorRecord,
  AiIncidentRecord,
  BusinessAssessmentRecord,
  BusinessProfileRecord,
  CaseStudyRecord,
  CommunityBeneficiaryRecord,
  CommunityProjectRecord,
  CommunityVolunteerRecord,
  EvidenceDocumentRecord,
  FundingApplicationRecord,
  FundingAwardBudgetRecord,
  FundingClassification,
  FundingEligibilityRuleEvaluation,
  FundingOpportunityRecord,
  GovernanceReviewRecord,
  ImpactMetricRecord,
  InnovationProgramRecord,
  InnovationTargetMetric,
  PartnershipRecord,
  ProgramApplicationRecord,
  ResearchProjectRecord,
  ResearchTrack,
  ResponsibleAiSystemRecord,
  WorkshopRecord,
  WorkshopRegistrationRecord,
} from './types';

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function makeReferenceCode(prefix: string): string {
  const year = new Date().getFullYear();
  const token = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${year}-${token}`;
}

export function neutralizeCsvCell(raw: unknown): string {
  const str = String(raw ?? '').replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (safe.includes(',') || safe.includes('"')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

const ALLOWED_EVIDENCE_EXTENSIONS = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.csv',
  '.json',
  '.txt',
  '.md',
  '.docx',
  '.xlsx',
]);

const ALLOWED_EVIDENCE_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'text/csv',
  'application/json',
  'text/plain',
  'text/markdown',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const MAX_EVIDENCE_BYTES = 25 * 1024 * 1024; // 25 MB

export interface FundingEligibilityInput {
  organizationType: 'sole_proprietorship' | 'corporation_sec' | 'academic_hei' | 'nonprofit_ngo' | 'startup_team';
  country: string;
  sector: string;
  hasAcademicPartner: boolean;
  hasWorkingPrototype: boolean;
  programSlug?: string;
  hasDtiRegistration?: boolean;
  hasSecRegistration?: boolean;
  hasResearchInstitution?: boolean;
  hasConsortiumAgreement?: boolean;
  hasPriorEquityFunding?: boolean;
  businessAgeMonths?: number;
  annualRevenueUsd?: number;
  canProvideMatchingFundsPct?: number;
  availableDocuments?: string[];
}

export interface FundingEligibilityResultItem {
  opportunityCode: string;
  organizationName: string;
  programTitle: string;
  fundingType: FundingOpportunityRecord['fundingType'];
  partnershipVerificationStatus: FundingOpportunityRecord['partnershipVerificationStatus'];
  eligibilityStatus: 'eligible' | 'conditional_requires_partner_or_entity_change' | 'ineligible';
  overallResult: 'eligible' | 'potentially_eligible' | 'ineligible' | 'insufficient_evidence';
  score: number;
  matchedCriteria: string[];
  gaps: string[];
  missingRequirements: string[];
  ruleEvaluations: FundingEligibilityRuleEvaluation[];
  recommendedCorrectiveAction: string;
  supportingEvidence: string[];
  officialSource: string;
  verificationDate: string;
  requiresManualVerification: boolean;
  humanReviewStatus: 'pending_human_review' | 'verified_by_human';
  estimatedValueLabel: string;
  legalEntityRequirements: string;
  fundingLimitations: string;
  officialGuidelineUrl: string;
}

export interface InnovationApprovalRecord {
  id: string;
  entityType: 'funding_application' | 'partnership' | 'funding_expenditure' | 'agent_execution';
  entityId: string;
  actionHash: string;
  requestedBy: string;
  reviewedBy?: string;
  decision: 'pending' | 'approved' | 'rejected';
  decisionNotes: string;
  createdAt: string;
  reviewedAt?: string;
}

interface PersistedInnovationState {
  schemaVersion: string;
  programs: InnovationProgramRecord[];
  programApplications: ProgramApplicationRecord[];
  businessProfiles: BusinessProfileRecord[];
  businessAssessments: BusinessAssessmentRecord[];
  researchProjects: ResearchProjectRecord[];
  academyInstructors: AcademyInstructorRecord[];
  academyCourses: AcademyCourseRecord[];
  academyEnrollments: AcademyEnrollmentRecord[];
  academyFeedback: AcademyFeedbackRecord[];
  workshops: WorkshopRecord[];
  workshopRegistrations: WorkshopRegistrationRecord[];
  communityProjects: CommunityProjectRecord[];
  communityBeneficiaries: CommunityBeneficiaryRecord[];
  communityVolunteers: CommunityVolunteerRecord[];
  responsibleAiSystems: ResponsibleAiSystemRecord[];
  governanceReviews: GovernanceReviewRecord[];
  aiIncidents: AiIncidentRecord[];
  fundingOpportunities: FundingOpportunityRecord[];
  fundingApplications: FundingApplicationRecord[];
  fundingAwards: FundingAwardBudgetRecord[];
  partnerships: PartnershipRecord[];
  evidenceDocuments: EvidenceDocumentRecord[];
  caseStudies: CaseStudyRecord[];
  impactMetrics: ImpactMetricRecord[];
  approvalRecords: InnovationApprovalRecord[];
  targetMetrics: InnovationTargetMetric[];
}

export class InnovationRepository {
  private programs: InnovationProgramRecord[];
  private programApplications: ProgramApplicationRecord[] = [];
  private businessProfiles: BusinessProfileRecord[] = [];
  private businessAssessments: BusinessAssessmentRecord[] = [];
  private researchProjects: ResearchProjectRecord[];
  private academyInstructors: AcademyInstructorRecord[];
  private academyCourses: AcademyCourseRecord[];
  private academyEnrollments: AcademyEnrollmentRecord[] = [];
  private academyFeedback: AcademyFeedbackRecord[] = [];
  private workshops: WorkshopRecord[];
  private workshopRegistrations: WorkshopRegistrationRecord[] = [];
  private communityProjects: CommunityProjectRecord[];
  private communityBeneficiaries: CommunityBeneficiaryRecord[] = [];
  private communityVolunteers: CommunityVolunteerRecord[] = [];
  private responsibleAiSystems: ResponsibleAiSystemRecord[];
  private governanceReviews: GovernanceReviewRecord[];
  private aiIncidents: AiIncidentRecord[] = [];
  private fundingOpportunities: FundingOpportunityRecord[];
  private fundingApplications: FundingApplicationRecord[] = [];
  private fundingAwards: FundingAwardBudgetRecord[] = [];
  private partnerships: PartnershipRecord[];
  private evidenceDocuments: EvidenceDocumentRecord[] = [];
  private caseStudies: CaseStudyRecord[];
  private impactMetrics: ImpactMetricRecord[];
  private approvalRecords: InnovationApprovalRecord[] = [];
  private targetMetrics: InnovationTargetMetric[];

  private readonly idempotencyCache = new Map<string, { statusCode: number; body: unknown; createdAt: number }>();
  private readonly pgPool: PostgresPoolManager | null;
  private readonly persistDir: string | null;
  private readonly persistFilePath: string | null;

  constructor(options?: { postgresPool?: PostgresPoolManager | null; persistDir?: string | null }) {
    this.pgPool = options?.postgresPool ?? null;
    const defaultPersistDir =
      options?.persistDir !== undefined
        ? options.persistDir
        : process.env.NODE_ENV === 'test' || (this.pgPool && this.pgPool.isConfigured)
          ? null
          : path.resolve(process.cwd(), '.innovation-data');

    this.persistDir = defaultPersistDir ? path.resolve(defaultPersistDir) : null;
    this.persistFilePath = this.persistDir ? path.resolve(this.persistDir, 'innovation-state.json') : null;

    this.programs = deepClone(SEED_INNOVATION_PROGRAMS);
    this.researchProjects = deepClone(SEED_RESEARCH_PROJECTS);
    this.academyInstructors = deepClone(SEED_ACADEMY_INSTRUCTORS);
    this.academyCourses = deepClone(SEED_ACADEMY_COURSES);
    this.workshops = deepClone(SEED_WORKSHOPS);
    this.communityProjects = deepClone(SEED_COMMUNITY_PROJECTS);
    this.responsibleAiSystems = deepClone(SEED_RESPONSIBLE_AI_SYSTEMS);
    this.governanceReviews = deepClone(SEED_GOVERNANCE_REVIEWS);
    this.fundingOpportunities = deepClone(SEED_FUNDING_OPPORTUNITIES);
    this.partnerships = deepClone(SEED_PARTNERSHIPS);
    this.caseStudies = deepClone(SEED_CASE_STUDIES);
    this.impactMetrics = deepClone(SEED_IMPACT_METRICS);
    this.targetMetrics = deepClone(CONFIGURABLE_MASTERPLAN_TARGETS);

    this.loadFromLocalDisk();
  }

  get persistenceMode(): 'postgres_snapshot' | 'local_durable_file' | 'memory_test' {
    if (this.pgPool && this.pgPool.isConfigured) return 'postgres_snapshot';
    if (this.persistFilePath) return 'local_durable_file';
    return 'memory_test';
  }

  private buildSnapshot(): PersistedInnovationState {
    return {
      schemaVersion: '2.0.0',
      programs: this.programs,
      programApplications: this.programApplications,
      businessProfiles: this.businessProfiles,
      businessAssessments: this.businessAssessments,
      researchProjects: this.researchProjects,
      academyInstructors: this.academyInstructors,
      academyCourses: this.academyCourses,
      academyEnrollments: this.academyEnrollments,
      academyFeedback: this.academyFeedback,
      workshops: this.workshops,
      workshopRegistrations: this.workshopRegistrations,
      communityProjects: this.communityProjects,
      communityBeneficiaries: this.communityBeneficiaries,
      communityVolunteers: this.communityVolunteers,
      responsibleAiSystems: this.responsibleAiSystems,
      governanceReviews: this.governanceReviews,
      aiIncidents: this.aiIncidents,
      fundingOpportunities: this.fundingOpportunities,
      fundingApplications: this.fundingApplications,
      fundingAwards: this.fundingAwards,
      partnerships: this.partnerships,
      evidenceDocuments: this.evidenceDocuments,
      caseStudies: this.caseStudies,
      impactMetrics: this.impactMetrics,
      approvalRecords: this.approvalRecords,
      targetMetrics: this.targetMetrics,
    };
  }

  private applySnapshot(state: Partial<PersistedInnovationState>): void {
    if (Array.isArray(state.programs) && state.programs.length > 0) this.programs = state.programs;
    if (Array.isArray(state.programApplications)) this.programApplications = state.programApplications;
    if (Array.isArray(state.businessProfiles)) this.businessProfiles = state.businessProfiles;
    if (Array.isArray(state.businessAssessments)) this.businessAssessments = state.businessAssessments;
    if (Array.isArray(state.researchProjects) && state.researchProjects.length > 0) this.researchProjects = state.researchProjects;
    if (Array.isArray(state.academyInstructors) && state.academyInstructors.length > 0) this.academyInstructors = state.academyInstructors;
    if (Array.isArray(state.academyCourses) && state.academyCourses.length > 0) this.academyCourses = state.academyCourses;
    if (Array.isArray(state.academyEnrollments)) this.academyEnrollments = state.academyEnrollments;
    if (Array.isArray(state.academyFeedback)) this.academyFeedback = state.academyFeedback;
    if (Array.isArray(state.workshops) && state.workshops.length > 0) this.workshops = state.workshops;
    if (Array.isArray(state.workshopRegistrations)) this.workshopRegistrations = state.workshopRegistrations;
    if (Array.isArray(state.communityProjects) && state.communityProjects.length > 0) this.communityProjects = state.communityProjects;
    if (Array.isArray(state.communityBeneficiaries)) this.communityBeneficiaries = state.communityBeneficiaries;
    if (Array.isArray(state.communityVolunteers)) this.communityVolunteers = state.communityVolunteers;
    if (Array.isArray(state.responsibleAiSystems) && state.responsibleAiSystems.length > 0) this.responsibleAiSystems = state.responsibleAiSystems;
    if (Array.isArray(state.governanceReviews) && state.governanceReviews.length > 0) this.governanceReviews = state.governanceReviews;
    if (Array.isArray(state.aiIncidents)) this.aiIncidents = state.aiIncidents;
    if (Array.isArray(state.fundingOpportunities) && state.fundingOpportunities.length > 0) this.fundingOpportunities = state.fundingOpportunities;
    if (Array.isArray(state.fundingApplications)) this.fundingApplications = state.fundingApplications;
    if (Array.isArray(state.fundingAwards)) this.fundingAwards = state.fundingAwards;
    if (Array.isArray(state.partnerships) && state.partnerships.length > 0) this.partnerships = state.partnerships;
    if (Array.isArray(state.evidenceDocuments)) this.evidenceDocuments = state.evidenceDocuments;
    if (Array.isArray(state.caseStudies) && state.caseStudies.length > 0) this.caseStudies = state.caseStudies;
    if (Array.isArray(state.impactMetrics) && state.impactMetrics.length > 0) this.impactMetrics = state.impactMetrics;
    if (Array.isArray(state.approvalRecords)) this.approvalRecords = state.approvalRecords;
    if (Array.isArray(state.targetMetrics) && state.targetMetrics.length > 0) this.targetMetrics = state.targetMetrics;
  }

  private loadFromLocalDisk(): void {
    if (!this.persistDir || !this.persistFilePath) return;
    if (!this.persistFilePath.startsWith(this.persistDir + path.sep)) return;
    try {
      if (fs.existsSync(this.persistFilePath)) {
        const raw = fs.readFileSync(this.persistFilePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedInnovationState>;
        this.applySnapshot(parsed);
      }
    } catch {
      // Keep clean seed baseline if persisted file is corrupted or inaccessible
    }
  }

  private persistStateSyncAndAsync(): void {
    const snapshot = this.buildSnapshot();
    const serialized = JSON.stringify(snapshot);

    if (this.persistDir && this.persistFilePath && this.persistFilePath.startsWith(this.persistDir + path.sep)) {
      try {
        fs.mkdirSync(this.persistDir, { recursive: true });
        const tmpPath = `${this.persistFilePath}.${process.pid}.${Date.now()}.tmp`;
        fs.writeFileSync(tmpPath, serialized, 'utf8');
        fs.renameSync(tmpPath, this.persistFilePath);
      } catch {
        // Best effort local disk write
      }
    }

    if (this.pgPool && this.pgPool.isConfigured) {
      const checksum = crypto.createHash('sha256').update(serialized, 'utf8').digest('hex');
      void this.mirrorToPostgres(
        `INSERT INTO public.innovation_state_snapshots (snapshot_key, schema_version, state_json, checksum_sha256, updated_at)
         VALUES ('primary', '2.0.0', $1::jsonb, $2, now())
         ON CONFLICT (snapshot_key)
         DO UPDATE SET state_json = EXCLUDED.state_json, checksum_sha256 = EXCLUDED.checksum_sha256, updated_at = now()`,
        [serialized, checksum]
      );
    }
  }

  async hydrateFromPostgres(): Promise<boolean> {
    if (!this.pgPool || !this.pgPool.isConfigured) return false;
    try {
      const res = await this.pgPool.query<{ state_json: Partial<PersistedInnovationState> }>(
        `SELECT state_json FROM public.innovation_state_snapshots WHERE snapshot_key = 'primary' LIMIT 1`
      );
      if (res.rows && res.rows[0] && res.rows[0].state_json) {
        this.applySnapshot(res.rows[0].state_json);
        return true;
      }
    } catch {
      // Migration 009 table may not exist yet in an older environment
    }
    return false;
  }

  async flushToPostgres(): Promise<boolean> {
    if (!this.pgPool || !this.pgPool.isConfigured) return false;
    const serialized = JSON.stringify(this.buildSnapshot());
    const checksum = crypto.createHash('sha256').update(serialized, 'utf8').digest('hex');
    try {
      await this.pgPool.query(
        `INSERT INTO public.innovation_state_snapshots (snapshot_key, schema_version, state_json, checksum_sha256, updated_at)
         VALUES ('primary', '2.0.0', $1::jsonb, $2, now())
         ON CONFLICT (snapshot_key)
         DO UPDATE SET state_json = EXCLUDED.state_json, checksum_sha256 = EXCLUDED.checksum_sha256, updated_at = now()`,
        [serialized, checksum]
      );
      return true;
    } catch {
      return false;
    }
  }

  private async mirrorToPostgres(sql: string, params: unknown[]): Promise<void> {
    if (!this.pgPool || !this.pgPool.isConfigured) return;
    try {
      await this.pgPool.query(sql, params);
    } catch {
      // Non-fatal mirror when optional innovation tables have not yet been migrated
    }
  }

  // -------------------------------------------------------------------------
  // Idempotency helper
  // -------------------------------------------------------------------------
  getIdempotentResponse(key: string): { statusCode: number; body: unknown } | null {
    const entry = this.idempotencyCache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.createdAt > 15 * 60 * 1000) {
      this.idempotencyCache.delete(key);
      return null;
    }
    return { statusCode: entry.statusCode, body: entry.body };
  }

  saveIdempotentResponse(key: string, statusCode: number, body: unknown): void {
    if (this.idempotencyCache.size > 500) {
      const oldestKey = this.idempotencyCache.keys().next().value;
      if (oldestKey) this.idempotencyCache.delete(oldestKey);
    }
    this.idempotencyCache.set(key, { statusCode, body, createdAt: Date.now() });
  }

  // -------------------------------------------------------------------------
  // Programs & Overview
  // -------------------------------------------------------------------------
  listPrograms(): InnovationProgramRecord[] {
    return this.programs.map((p) => deepClone(p));
  }

  getProgramBySlug(slug: string): InnovationProgramRecord | null {
    const found = this.programs.find((p) => p.slug === slug);
    return found ? deepClone(found) : null;
  }

  listCaseStudies(): CaseStudyRecord[] {
    return this.caseStudies.map((c) => deepClone(c));
  }

  listImpactMetrics(): ImpactMetricRecord[] {
    return this.impactMetrics.map((m) => deepClone(m));
  }

  listTargetMetrics(): InnovationTargetMetric[] {
    return this.targetMetrics.map((t) => deepClone(t));
  }

  // -------------------------------------------------------------------------
  // Program Applications
  // -------------------------------------------------------------------------
  listProgramApplications(filters?: {
    userId?: string;
    programSlug?: string;
    status?: string;
    includeArchived?: boolean;
  }): ProgramApplicationRecord[] {
    return this.programApplications
      .filter((a) => {
        if (!filters?.includeArchived && a.status === 'archived') return false;
        if (filters?.userId && a.userId !== filters.userId) return false;
        if (filters?.programSlug && a.programSlug !== filters.programSlug) return false;
        if (filters?.status && a.status !== filters.status) return false;
        return true;
      })
      .map((a) => deepClone(a))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createProgramApplication(input: {
    userId?: string;
    programSlug: string;
    applicantName: string;
    applicantEmail: string;
    organizationName: string;
    applicantRole: ProgramApplicationRecord['applicantRole'];
    country: string;
    projectSummary: string;
    objectives: string;
    privacyConsent: boolean;
  }): Promise<ProgramApplicationRecord> {
    const now = new Date().toISOString();
    const record: ProgramApplicationRecord = {
      id: crypto.randomUUID(),
      referenceCode: makeReferenceCode('OPM-INN'),
      userId: input.userId,
      programSlug: input.programSlug,
      applicantName: input.applicantName,
      applicantEmail: input.applicantEmail.toLowerCase(),
      organizationName: input.organizationName,
      applicantRole: input.applicantRole,
      country: input.country || 'Philippines',
      projectSummary: input.projectSummary,
      objectives: input.objectives,
      status: 'submitted',
      privacyConsent: input.privacyConsent,
      createdAt: now,
      updatedAt: now,
    };
    this.programApplications.push(record);
    this.persistStateSyncAndAsync();
    await this.mirrorToPostgres(
      `INSERT INTO public.innovation_program_applications
        (id, reference_code, user_id, program_slug, applicant_name, applicant_email, organization_name, applicant_role, country, project_summary, objectives, status, privacy_consent, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       ON CONFLICT (id) DO NOTHING`,
      [
        record.id,
        record.referenceCode,
        record.userId ?? null,
        record.programSlug,
        record.applicantName,
        record.applicantEmail,
        record.organizationName,
        record.applicantRole,
        record.country,
        record.projectSummary,
        record.objectives,
        record.status,
        record.privacyConsent,
        record.createdAt,
        record.updatedAt,
      ]
    );
    return deepClone(record);
  }

  async updateProgramApplicationStatus(
    id: string,
    status: ProgramApplicationRecord['status'],
    reviewerEmail: string,
    reviewNotes?: string
  ): Promise<ProgramApplicationRecord | null> {
    const rec = this.programApplications.find((a) => a.id === id);
    if (!rec) return null;
    rec.status = status;
    rec.reviewerEmail = reviewerEmail;
    if (reviewNotes !== undefined) rec.reviewNotes = reviewNotes;
    if (status === 'archived') rec.archivedAt = new Date().toISOString();
    rec.updatedAt = new Date().toISOString();
    this.persistStateSyncAndAsync();
    await this.mirrorToPostgres(
      `UPDATE public.innovation_program_applications SET status = $2, reviewer_email = $3, review_notes = $4, updated_at = $5 WHERE id = $1`,
      [rec.id, rec.status === 'archived' ? 'declined' : rec.status, rec.reviewerEmail, rec.reviewNotes ?? '', rec.updatedAt]
    );
    return deepClone(rec);
  }

  // -------------------------------------------------------------------------
  // D1: AI Business Enablement Center (Profiles, Assessments, Consultations, Performance)
  // -------------------------------------------------------------------------
  listBusinessProfiles(filters?: { userId?: string; includeArchived?: boolean }): BusinessProfileRecord[] {
    return this.businessProfiles
      .filter((b) => {
        if (!filters?.includeArchived && b.status === 'archived') return false;
        if (filters?.userId && b.userId !== filters.userId) return false;
        return true;
      })
      .map((b) => deepClone(b))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  createBusinessProfile(input: {
    userId?: string;
    businessName: string;
    legalEntityType: BusinessProfileRecord['legalEntityType'];
    registrationNumber?: string;
    industry: string;
    companySize: string;
    country: string;
    cityRegion: string;
    contactName: string;
    contactEmail: string;
    privacyConsent: boolean;
  }): BusinessProfileRecord {
    const now = new Date().toISOString();
    const record: BusinessProfileRecord = {
      id: crypto.randomUUID(),
      referenceCode: makeReferenceCode('OPM-BPR'),
      userId: input.userId,
      businessName: input.businessName,
      legalEntityType: input.legalEntityType,
      registrationNumber: input.registrationNumber,
      industry: input.industry,
      companySize: input.companySize,
      country: input.country || 'Philippines',
      cityRegion: input.cityRegion || 'Pampanga, Philippines',
      contactName: input.contactName,
      contactEmail: input.contactEmail.toLowerCase(),
      privacyConsent: input.privacyConsent,
      consultations: [],
      implementationPlans: [],
      performanceMetrics: {
        baselineWeeklyManualHours: 0,
        measuredWeeklyHoursSaved: 0,
        trainedEmployeesCount: 0,
      },
      feedbackEntries: [],
      status: 'registered',
      createdAt: now,
      updatedAt: now,
    };
    this.businessProfiles.push(record);
    this.persistStateSyncAndAsync();
    return deepClone(record);
  }

  addBusinessConsultation(
    businessId: string,
    input: { requestedDate: string; topic: string; notes?: string },
    userId?: string
  ): { business?: BusinessProfileRecord; error?: string } {
    const rec = this.businessProfiles.find((b) => b.id === businessId || b.referenceCode === businessId);
    if (!rec) return { error: 'Business profile not found.' };
    if (userId && rec.userId && rec.userId !== userId) return { error: 'FORBIDDEN_TENANT' };
    rec.consultations.push({
      id: crypto.randomUUID(),
      requestedDate: input.requestedDate,
      topic: input.topic,
      status: 'requested',
      notes: input.notes || '',
    });
    rec.updatedAt = new Date().toISOString();
    this.persistStateSyncAndAsync();
    return { business: deepClone(rec) };
  }

  updateBusinessPerformance(
    businessId: string,
    input: {
      baselineWeeklyManualHours?: number;
      measuredWeeklyHoursSaved?: number;
      trainedEmployeesCount?: number;
      feedback?: { rating: number; comment: string; submittedBy: string };
    },
    userId?: string
  ): { business?: BusinessProfileRecord; error?: string } {
    const rec = this.businessProfiles.find((b) => b.id === businessId || b.referenceCode === businessId);
    if (!rec) return { error: 'Business profile not found.' };
    if (userId && rec.userId && rec.userId !== userId) return { error: 'FORBIDDEN_TENANT' };
    if (input.baselineWeeklyManualHours !== undefined && input.baselineWeeklyManualHours >= 0) {
      rec.performanceMetrics.baselineWeeklyManualHours = Number(input.baselineWeeklyManualHours);
    }
    if (input.measuredWeeklyHoursSaved !== undefined && input.measuredWeeklyHoursSaved >= 0) {
      rec.performanceMetrics.measuredWeeklyHoursSaved = Number(input.measuredWeeklyHoursSaved);
      rec.performanceMetrics.lastMeasuredAt = new Date().toISOString();
    }
    if (input.trainedEmployeesCount !== undefined && input.trainedEmployeesCount >= 0) {
      rec.performanceMetrics.trainedEmployeesCount = Math.round(input.trainedEmployeesCount);
    }
    if (input.feedback) {
      rec.feedbackEntries.push({
        id: crypto.randomUUID(),
        rating: Math.max(1, Math.min(5, Math.round(input.feedback.rating))),
        comment: input.feedback.comment,
        submittedBy: input.feedback.submittedBy,
        createdAt: new Date().toISOString(),
      });
    }
    rec.updatedAt = new Date().toISOString();
    this.persistStateSyncAndAsync();
    return { business: deepClone(rec) };
  }

  listBusinessAssessments(filters?: { userId?: string; includeArchived?: boolean }): BusinessAssessmentRecord[] {
    return this.businessAssessments
      .filter((b) => {
        if (!filters?.includeArchived && b.status === 'archived') return false;
        if (filters?.userId && b.userId !== filters.userId) return false;
        return true;
      })
      .map((b) => deepClone(b))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createBusinessAssessment(input: {
    userId?: string;
    businessId?: string;
    businessName: string;
    contactName: string;
    contactEmail: string;
    industry: string;
    companySize: string;
    digitalMaturityScore: number;
    dataReadinessScore: number;
    automationPotentialScore: number;
    operationalBottlenecks: string[];
  }): Promise<BusinessAssessmentRecord> {
    const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
    const digital = clamp(input.digitalMaturityScore);
    const data = clamp(input.dataReadinessScore);
    const automation = clamp(input.automationPotentialScore);
    const overall = Math.round(digital * 0.35 + data * 0.35 + automation * 0.3);

    const readinessTier: BusinessAssessmentRecord['readinessTier'] =
      overall >= 78 ? 'advanced' : overall >= 58 ? 'operational' : overall >= 38 ? 'developing' : 'foundational';

    const recommendedSolutions: BusinessAssessmentRecord['recommendedSolutions'] = [];
    if (data < 55) {
      recommendedSolutions.push({
        title: 'Structured Data Governance & Central Knowledge Base Foundation',
        category: 'Data Readiness',
        priority: 'immediate',
        expectedOutcome: 'Standardize operational SOPs and customer data with RA 10173 privacy controls.',
      });
    }
    if (automation >= 55) {
      recommendedSolutions.push({
        title: 'Governed AI Front Desk & Workflow Automation Deployment',
        category: 'Process Automation',
        priority: 'immediate',
        expectedOutcome: 'Automate high-volume inquiries, booking workflows, and document triage with human approval gates.',
      });
    }
    if (digital < 65) {
      recommendedSolutions.push({
        title: 'Digital Portal & CRM Modernization Blueprint',
        category: 'Digital Enablement',
        priority: 'near_term',
        expectedOutcome: 'Consolidate client requests, billing references, and delivery milestones into a unified web workspace.',
      });
    }
    recommendedSolutions.push({
      title: 'OPHIREUM AI Academy Team Upskilling Cohort',
      category: 'Workforce Enablement',
      priority: 'strategic',
      expectedOutcome: 'Train operational staff on responsible AI prompting, verification, and quality review.',
    });

    const implementationMilestones: BusinessAssessmentRecord['implementationMilestones'] = [
      {
        phase: 'Phase 1: Diagnostic & Data Audit',
        timeline: 'Weeks 1–2',
        deliverable: 'Process map, privacy review, and priority automation shortlist',
        status: 'completed',
      },
      {
        phase: 'Phase 2: Pilot Workflow & Knowledge Base',
        timeline: 'Weeks 3–6',
        deliverable: 'Controlled pilot deployment with human oversight and accuracy benchmarks',
        status: 'planned',
      },
      {
        phase: 'Phase 3: Team Training & Production Rollout',
        timeline: 'Weeks 7–10',
        deliverable: 'Staff certification via OPHIREUM AI Academy and KPI tracking dashboard',
        status: 'planned',
      },
    ];

    const estimatedHoursSavedMonthly = Math.max(16, Math.round((automation * 0.65 + overall * 0.35) * 1.1));
    const targetProcessAutomationPct = Math.min(65, Math.max(15, Math.round(automation * 0.6)));
    const recommendedTrainingTrack =
      readinessTier === 'foundational' || readinessTier === 'developing'
        ? 'OAA-101 / OAA-151: AI Fundamentals & MSME Business Applications'
        : 'OAA-201 / OAA-301: Secure AI Development & Governed Agent Engineering';

    const now = new Date().toISOString();
    const record: BusinessAssessmentRecord = {
      id: crypto.randomUUID(),
      referenceCode: makeReferenceCode('OPM-BIZ'),
      businessId: input.businessId,
      userId: input.userId,
      businessName: input.businessName,
      contactName: input.contactName,
      contactEmail: input.contactEmail.toLowerCase(),
      industry: input.industry,
      companySize: input.companySize,
      digitalMaturityScore: digital,
      dataReadinessScore: data,
      automationPotentialScore: automation,
      overallReadinessScore: overall,
      readinessTier,
      operationalBottlenecks: input.operationalBottlenecks.slice(0, 8),
      recommendedSolutions,
      implementationMilestones,
      impactMetrics: {
        estimatedHoursSavedMonthly,
        targetProcessAutomationPct,
        recommendedTrainingTrack,
      },
      status: 'assessed',
      createdAt: now,
      updatedAt: now,
    };

    this.businessAssessments.push(record);
    this.persistStateSyncAndAsync();
    await this.mirrorToPostgres(
      `INSERT INTO public.innovation_business_assessments
        (id, reference_code, user_id, business_name, contact_name, contact_email, industry, company_size, digital_maturity_score, data_readiness_score, automation_potential_score, overall_readiness_score, readiness_tier, operational_bottlenecks, recommended_solutions, implementation_milestones, impact_metrics, status, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15::jsonb,$16::jsonb,$17::jsonb,$18,$19,$20)
       ON CONFLICT (id) DO NOTHING`,
      [
        record.id,
        record.referenceCode,
        record.userId ?? null,
        record.businessName,
        record.contactName,
        record.contactEmail,
        record.industry,
        record.companySize,
        record.digitalMaturityScore,
        record.dataReadinessScore,
        record.automationPotentialScore,
        record.overallReadinessScore,
        record.readinessTier,
        JSON.stringify(record.operationalBottlenecks),
        JSON.stringify(record.recommendedSolutions),
        JSON.stringify(record.implementationMilestones),
        JSON.stringify(record.impactMetrics),
        record.status,
        record.createdAt,
        record.updatedAt,
      ]
    );

    return deepClone(record);
  }

  updateBusinessAssessmentStatus(
    id: string,
    status: BusinessAssessmentRecord['status']
  ): BusinessAssessmentRecord | null {
    const rec = this.businessAssessments.find((b) => b.id === id);
    if (!rec) return null;
    rec.status = status;
    rec.updatedAt = new Date().toISOString();
    this.persistStateSyncAndAsync();
    return deepClone(rec);
  }

  // -------------------------------------------------------------------------
  // D2: AI Research & Innovation Laboratory
  // -------------------------------------------------------------------------
  listResearchProjects(filters?: {
    publicOnly?: boolean;
    userId?: string;
    track?: ResearchTrack;
    includeArchived?: boolean;
  }): ResearchProjectRecord[] {
    return this.researchProjects
      .filter((r) => {
        if (!filters?.includeArchived && r.status === 'archived') return false;
        if (filters?.publicOnly && !r.isPublic) return false;
        if (filters?.userId && r.userId !== filters.userId) return false;
        if (filters?.track && r.researchTrack !== filters.track) return false;
        return true;
      })
      .map((r) => deepClone(r))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async createResearchProject(input: {
    userId?: string;
    title: string;
    researchTrack: ResearchTrack;
    principalInvestigator: string;
    affiliation?: string;
    abstract: string;
    methodology: string;
    hypothesis?: string;
    commercializationPlan?: string;
    isPublic?: boolean;
  }): Promise<ResearchProjectRecord> {
    const now = new Date().toISOString();
    const record: ResearchProjectRecord = {
      id: crypto.randomUUID(),
      code: makeReferenceCode('OPM-RES'),
      userId: input.userId,
      title: input.title,
      researchTrack: input.researchTrack,
      principalInvestigator: input.principalInvestigator,
      teamMembers: [
        {
          name: input.principalInvestigator,
          role: 'Principal Investigator',
          affiliation: input.affiliation || 'OPHIREUM Research Collaborator',
        },
      ],
      abstract: input.abstract,
      methodology: input.methodology,
      hypothesis: input.hypothesis || 'Hypothesis pending formal review.',
      ethicsReviewStatus: 'pending_review',
      experiments: [],
      datasets: [],
      benchmarks: [],
      milestones: [
        { title: 'Proposal Screening & Ethics Review', dueQuarter: 'Q1', status: 'in_progress' },
        { title: 'Baseline Benchmark & Reproducibility Report', dueQuarter: 'Q2', status: 'planned' },
      ],
      expenditureUsd: 0,
      publications: [],
      ipRecords: [],
      commercializationPlan:
        input.commercializationPlan || 'Pending technical review and institutional IP clearance.',
      status: 'proposed',
      isPublic: Boolean(input.isPublic),
      createdAt: now,
      updatedAt: now,
    };
    this.researchProjects.push(record);
    this.persistStateSyncAndAsync();
    await this.mirrorToPostgres(
      `INSERT INTO public.innovation_research_projects
        (id, code, user_id, title, research_track, principal_investigator, team_members, abstract, methodology, experiments, datasets, benchmarks, milestones, expenditure_usd, publications, ip_records, commercialization_plan, status, is_public, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10::jsonb,$11::jsonb,$12::jsonb,$13::jsonb,$14,$15::jsonb,$16::jsonb,$17,$18,$19,$20,$21)
       ON CONFLICT (id) DO NOTHING`,
      [
        record.id,
        record.code,
        record.userId ?? null,
        record.title,
        record.researchTrack,
        record.principalInvestigator,
        JSON.stringify(record.teamMembers),
        record.abstract,
        record.methodology,
        JSON.stringify(record.experiments),
        JSON.stringify(record.datasets),
        JSON.stringify(record.benchmarks),
        JSON.stringify(record.milestones),
        record.expenditureUsd,
        JSON.stringify(record.publications),
        JSON.stringify(record.ipRecords),
        record.commercializationPlan,
        record.status,
        record.isPublic,
        record.createdAt,
        record.updatedAt,
      ]
    );
    return deepClone(record);
  }

  updateResearchProject(
    id: string,
    patch: Partial<
      Pick<
        ResearchProjectRecord,
        'status' | 'isPublic' | 'expenditureUsd' | 'commercializationPlan' | 'ethicsReviewStatus' | 'hypothesis'
      >
    >
  ): ResearchProjectRecord | null {
    const rec = this.researchProjects.find((r) => r.id === id || r.code === id);
    if (!rec) return null;
    if (patch.status) rec.status = patch.status;
    if (patch.isPublic !== undefined) rec.isPublic = patch.isPublic;
    if (patch.ethicsReviewStatus) rec.ethicsReviewStatus = patch.ethicsReviewStatus;
    if (patch.hypothesis !== undefined) rec.hypothesis = patch.hypothesis;
    if (patch.expenditureUsd !== undefined && Number.isFinite(patch.expenditureUsd) && patch.expenditureUsd >= 0) {
      rec.expenditureUsd = Number(patch.expenditureUsd);
    }
    if (patch.commercializationPlan !== undefined) rec.commercializationPlan = patch.commercializationPlan;
    rec.updatedAt = new Date().toISOString();
    this.persistStateSyncAndAsync();
    return deepClone(rec);
  }

  addResearchArtifact(
    projectId: string,
    kind: 'experiment' | 'dataset' | 'publication' | 'ip',
    payload: Record<string, unknown>,
    userId?: string
  ): { project?: ResearchProjectRecord; error?: string } {
    const rec = this.researchProjects.find((r) => r.id === projectId || r.code === projectId);
    if (!rec) return { error: 'Research project not found.' };
    if (userId && rec.userId && rec.userId !== userId) return { error: 'FORBIDDEN_TENANT' };

    if (kind === 'experiment') {
      rec.experiments.push({
        id: crypto.randomUUID(),
        name: String(payload.name || 'Experiment Run'),
        status: (payload.status as any) || 'planned',
        metricSummary: String(payload.metricSummary || 'Pending evaluation'),
        modelConfig: payload.modelConfig ? String(payload.modelConfig) : undefined,
        reproducibilityNotes: payload.reproducibilityNotes ? String(payload.reproducibilityNotes) : undefined,
      });
    } else if (kind === 'dataset') {
      rec.datasets.push({
        name: String(payload.name || 'Registered Dataset'),
        license: String(payload.license || 'Internal Research Only'),
        sizeLabel: String(payload.sizeLabel || 'Unspecified'),
        privacyReviewed: Boolean(payload.privacyReviewed),
        provenanceNote: payload.provenanceNote ? String(payload.provenanceNote) : undefined,
      });
    } else if (kind === 'publication') {
      rec.publications.push({
        title: String(payload.title || 'Working Paper'),
        venue: String(payload.venue || 'OPHIREUM Research Series'),
        year: Number(payload.year) || new Date().getFullYear(),
        status: (payload.status as any) || 'working_paper',
      });
    } else if (kind === 'ip') {
      rec.ipRecords.push({
        title: String(payload.title || 'IP Disclosure'),
        type: (payload.type as any) || 'copyright',
        status: String(payload.status || 'Internal disclosure logged'),
      });
    }
    rec.updatedAt = new Date().toISOString();
    this.persistStateSyncAndAsync();
    return { project: deepClone(rec) };
  }

  // -------------------------------------------------------------------------
  // D3: OPHIREUM AI Academy (5 Pathways, Instructors, Feedback, Certificates, Workshops + Waitlist)
  // -------------------------------------------------------------------------
  listCourses(): AcademyCourseRecord[] {
    return this.academyCourses.map((c) => deepClone(c));
  }

  listInstructors(): AcademyInstructorRecord[] {
    return this.academyInstructors.filter((i) => i.active).map((i) => deepClone(i));
  }

  getCourseById(courseId: string): AcademyCourseRecord | null {
    const found = this.academyCourses.find((c) => c.id === courseId || c.slug === courseId || c.code === courseId);
    return found ? deepClone(found) : null;
  }

  listAcademyFeedback(targetId?: string): AcademyFeedbackRecord[] {
    return this.academyFeedback
      .filter((f) => (!targetId ? true : f.targetId === targetId))
      .map((f) => deepClone(f))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  addAcademyFeedback(input: {
    targetType: 'course' | 'workshop';
    targetId: string;
    userId?: string;
    participantName: string;
    rating: number;
    comments: string;
  }): AcademyFeedbackRecord {
    const rec: AcademyFeedbackRecord = {
      id: crypto.randomUUID(),
      targetType: input.targetType,
      targetId: input.targetId,
      userId: input.userId,
      participantName: input.participantName,
      rating: Math.max(1, Math.min(5, Math.round(input.rating))),
      comments: input.comments,
      createdAt: new Date().toISOString(),
    };
    this.academyFeedback.push(rec);
    this.persistStateSyncAndAsync();
    return deepClone(rec);
  }

  listEnrollments(filters?: { userId?: string; courseId?: string }): AcademyEnrollmentRecord[] {
    return this.academyEnrollments
      .filter((e) => {
        if (filters?.userId && e.userId !== filters.userId) return false;
        if (filters?.courseId && e.courseId !== filters.courseId) return false;
        return true;
      })
      .map((e) => deepClone(e))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async enrollInCourse(input: {
    userId: string;
    studentEmail: string;
    studentName: string;
    courseId: string;
  }): Promise<{ enrollment?: AcademyEnrollmentRecord; alreadyEnrolled?: boolean; error?: string }> {
    const course = this.academyCourses.find(
      (c) => c.id === input.courseId || c.slug === input.courseId || c.code === input.courseId
    );
    if (!course) return { error: 'Course not found.' };

    const existing = this.academyEnrollments.find((e) => e.userId === input.userId && e.courseId === course.id);
    if (existing) {
      return { enrollment: deepClone(existing), alreadyEnrolled: true };
    }

    const now = new Date().toISOString();
    const record: AcademyEnrollmentRecord = {
      id: crypto.randomUUID(),
      userId: input.userId,
      studentEmail: input.studentEmail.toLowerCase(),
      studentName: input.studentName,
      courseId: course.id,
      courseCode: course.code,
      courseTitle: course.title,
      completedLessonIds: [],
      completedExerciseTitles: [],
      progressPercent: 0,
      attendanceSessions: 1,
      status: 'enrolled',
      certificateIssuerNote:
        'OPHIREUM-issued completion certificate (internal program credential; distinct from external accredited or third-party vendor certifications).',
      createdAt: now,
      updatedAt: now,
    };
    this.academyEnrollments.push(record);
    this.persistStateSyncAndAsync();
    await this.mirrorToPostgres(
      `INSERT INTO public.innovation_academy_enrollments
        (id, user_id, student_email, student_name, course_id, course_code, course_title, completed_lesson_ids, progress_percent, attendance_sessions, status, certificate_issuer_note, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (user_id, course_id) DO NOTHING`,
      [
        record.id,
        record.userId,
        record.studentEmail,
        record.studentName,
        record.courseId,
        record.courseCode,
        record.courseTitle,
        JSON.stringify(record.completedLessonIds),
        record.progressPercent,
        record.attendanceSessions,
        record.status,
        record.certificateIssuerNote,
        record.createdAt,
        record.updatedAt,
      ]
    );
    return { enrollment: deepClone(record) };
  }

  async recordEnrollmentProgress(input: {
    enrollmentId: string;
    userId: string;
    completedLessonId?: string;
    completedExerciseTitle?: string;
    assessmentAnswers?: number[];
  }): Promise<{ enrollment?: AcademyEnrollmentRecord; certificateIssued?: boolean; error?: string }> {
    const rec = this.academyEnrollments.find((e) => e.id === input.enrollmentId);
    if (!rec) return { error: 'Enrollment not found.' };
    if (rec.userId !== input.userId) return { error: 'FORBIDDEN_TENANT' };

    const course = this.academyCourses.find((c) => c.id === rec.courseId);
    if (!course) return { error: 'Course catalog record unavailable.' };

    if (input.completedLessonId) {
      const validLesson = course.lessons.some((l) => l.id === input.completedLessonId);
      if (!validLesson) return { error: 'Invalid lesson identifier for this course.' };
      if (!rec.completedLessonIds.includes(input.completedLessonId)) {
        rec.completedLessonIds.push(input.completedLessonId);
      }
    }

    if (input.completedExerciseTitle) {
      rec.completedExerciseTitles = rec.completedExerciseTitles || [];
      if (!rec.completedExerciseTitles.includes(input.completedExerciseTitle)) {
        rec.completedExerciseTitles.push(input.completedExerciseTitle);
      }
    }

    if (Array.isArray(input.assessmentAnswers) && course.assessmentQuestions.length > 0) {
      let correct = 0;
      course.assessmentQuestions.forEach((q, idx) => {
        if (input.assessmentAnswers![idx] === q.correctIndex) correct += 1;
      });
      rec.assessmentScore = Math.round((correct / course.assessmentQuestions.length) * 100);
    }

    const lessonCount = Math.max(1, course.lessons.length);
    const lessonRatio = Math.min(1, rec.completedLessonIds.length / lessonCount);
    const passedAssessment =
      rec.assessmentScore !== undefined && rec.assessmentScore >= course.passingScore;

    rec.progressPercent = passedAssessment
      ? Math.min(100, Math.round(lessonRatio * 75 + 25))
      : Math.min(90, Math.round(lessonRatio * 75));

    let certificateIssued = false;
    if (rec.completedLessonIds.length >= course.lessons.length && passedAssessment) {
      rec.status = 'completed';
      rec.progressPercent = 100;
      if (!rec.certificateCode) {
        rec.certificateCode = makeReferenceCode('OPM-CERT');
        rec.certificateIssuedAt = new Date().toISOString();
        certificateIssued = true;
      }
    } else if (rec.completedLessonIds.length > 0 || rec.assessmentScore !== undefined) {
      rec.status = 'in_progress';
    }

    rec.updatedAt = new Date().toISOString();
    this.persistStateSyncAndAsync();
    await this.mirrorToPostgres(
      `UPDATE public.innovation_academy_enrollments
       SET completed_lesson_ids = $2::jsonb, progress_percent = $3, assessment_score = $4, status = $5, certificate_code = $6, certificate_issued_at = $7, updated_at = $8
       WHERE id = $1`,
      [
        rec.id,
        JSON.stringify(rec.completedLessonIds),
        rec.progressPercent,
        rec.assessmentScore ?? null,
        rec.status,
        rec.certificateCode ?? null,
        rec.certificateIssuedAt ?? null,
        rec.updatedAt,
      ]
    );
    return { enrollment: deepClone(rec), certificateIssued };
  }

  verifyCertificate(certificateCode: string): {
    valid: boolean;
    certificate?: {
      certificateCode: string;
      studentName: string;
      courseCode: string;
      courseTitle: string;
      assessmentScore: number;
      issuedAt: string;
      issuer: string;
      credentialClassification: 'ophireum_issued_completion_certificate';
      disclaimer: string;
    };
  } {
    const clean = certificateCode.trim().toUpperCase();
    const rec = this.academyEnrollments.find(
      (e) => e.certificateCode && e.certificateCode.toUpperCase() === clean && e.status === 'completed'
    );
    if (!rec || !rec.certificateCode || !rec.certificateIssuedAt) {
      return { valid: false };
    }
    return {
      valid: true,
      certificate: {
        certificateCode: rec.certificateCode,
        studentName: rec.studentName,
        courseCode: rec.courseCode,
        courseTitle: rec.courseTitle,
        assessmentScore: rec.assessmentScore ?? 0,
        issuedAt: rec.certificateIssuedAt,
        issuer: 'OPHIREUM MULTIMEDIA PRODUCTION — OPHIREUM AI Academy',
        credentialClassification: 'ophireum_issued_completion_certificate',
        disclaimer:
          'This credential verifies completion of an OPHIREUM AI Academy program. It is an OPHIREUM-issued completion certificate and is distinct from third-party vendor or government-accredited academic certifications.',
      },
    };
  }

  listWorkshops(includeArchived = false): WorkshopRecord[] {
    return this.workshops
      .filter((w) => (includeArchived ? true : w.status !== 'archived'))
      .map((w) => deepClone(w));
  }

  createWorkshop(input: {
    title: string;
    programSlug: string;
    instructorName: string;
    scheduledDate: string;
    timeLabel: string;
    format: WorkshopRecord['format'];
    capacity: number;
    summary: string;
  }): WorkshopRecord {
    const now = new Date().toISOString();
    const slug = `${input.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${crypto.randomBytes(2).toString('hex')}`;
    const ws: WorkshopRecord = {
      id: crypto.randomUUID(),
      slug,
      title: input.title,
      programSlug: input.programSlug,
      instructorName: input.instructorName,
      scheduledDate: input.scheduledDate,
      timeLabel: input.timeLabel,
      format: input.format,
      capacity: Math.max(1, Math.round(input.capacity)),
      registeredCount: 0,
      waitlistCount: 0,
      summary: input.summary,
      status: 'open',
      createdAt: now,
    };
    this.workshops.push(ws);
    this.persistStateSyncAndAsync();
    return deepClone(ws);
  }

  listWorkshopRegistrations(): WorkshopRegistrationRecord[] {
    return this.workshopRegistrations.map((r) => deepClone(r)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async registerForWorkshop(input: {
    workshopId: string;
    userId?: string;
    attendeeName: string;
    attendeeEmail: string;
    organizationName: string;
    allowWaitlist?: boolean;
  }): Promise<{ registration?: WorkshopRegistrationRecord; waitlisted?: boolean; error?: string }> {
    const ws = this.workshops.find((w) => w.id === input.workshopId || w.slug === input.workshopId);
    if (!ws) return { error: 'Workshop not found.' };
    if (ws.status === 'completed' || ws.status === 'cancelled' || ws.status === 'archived') {
      return { error: 'Workshop is closed for registration.' };
    }
    const email = input.attendeeEmail.toLowerCase();
    const dup = this.workshopRegistrations.find(
      (r) => r.workshopId === ws.id && r.attendeeEmail === email && r.attendanceStatus !== 'cancelled'
    );
    if (dup) {
      return { error: 'This email address is already registered for the selected workshop.' };
    }

    const isFull = ws.status === 'full' || ws.registeredCount >= ws.capacity;
    if (isFull && !input.allowWaitlist) {
      return { error: 'Workshop is currently full. Enable allowWaitlist=true to join the waitlist.' };
    }

    const now = new Date().toISOString();
    const reg: WorkshopRegistrationRecord = {
      id: crypto.randomUUID(),
      workshopId: ws.id,
      workshopTitle: ws.title,
      userId: input.userId,
      attendeeName: input.attendeeName,
      attendeeEmail: email,
      organizationName: input.organizationName,
      attendanceStatus: isFull ? 'waitlisted' : 'registered',
      createdAt: now,
    };
    this.workshopRegistrations.push(reg);
    if (isFull) {
      ws.waitlistCount = (ws.waitlistCount ?? 0) + 1;
    } else {
      ws.registeredCount += 1;
      if (ws.registeredCount >= ws.capacity) {
        ws.status = 'full';
      }
    }
    this.persistStateSyncAndAsync();
    return { registration: deepClone(reg), waitlisted: isFull };
  }

  // -------------------------------------------------------------------------
  // D5: AI Community & Social Development Center
  // -------------------------------------------------------------------------
  listCommunityProjects(filters?: { userId?: string; includeArchived?: boolean }): CommunityProjectRecord[] {
    return this.communityProjects
      .filter((c) => {
        if (!filters?.includeArchived && c.status === 'archived') return false;
        if (filters?.userId && c.userId !== filters.userId) return false;
        return true;
      })
      .map((c) => deepClone(c))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async createCommunityProject(input: {
    userId?: string;
    organizationName: string;
    coordinatorName: string;
    coordinatorEmail: string;
    sector: string;
    location: string;
    needsAssessment: string;
    beneficiariesTarget: number;
  }): Promise<CommunityProjectRecord> {
    const now = new Date().toISOString();
    const record: CommunityProjectRecord = {
      id: crypto.randomUUID(),
      code: makeReferenceCode('OPM-COM'),
      userId: input.userId,
      organizationName: input.organizationName,
      coordinatorName: input.coordinatorName,
      coordinatorEmail: input.coordinatorEmail.toLowerCase(),
      sector: input.sector,
      location: input.location,
      needsAssessment: input.needsAssessment,
      beneficiariesTarget: Math.max(1, Math.round(input.beneficiariesTarget)),
      beneficiariesReached: 0,
      volunteersAssigned: 0,
      digitalLiteracySessions: 0,
      resourcesAllocated: ['Initial Needs Assessment Intake'],
      feedbackSummary: 'Pending community onboarding session.',
      socialImpactMetrics: {
        literacyCompletionRatePct: 0,
        communityPartnersCount: 1,
        accessibilityCompliant: true,
      },
      status: 'proposed',
      createdAt: now,
      updatedAt: now,
    };
    this.communityProjects.push(record);
    this.persistStateSyncAndAsync();
    return deepClone(record);
  }

  listCommunityBeneficiaries(projectId?: string): CommunityBeneficiaryRecord[] {
    return this.communityBeneficiaries
      .filter((b) => (!projectId ? true : b.projectId === projectId))
      .map((b) => deepClone(b));
  }

  addCommunityBeneficiary(input: {
    projectId: string;
    cohortLabel: string;
    sectorGroup: string;
    municipality: string;
    privacyConsentRecorded: boolean;
  }): { beneficiary?: CommunityBeneficiaryRecord; error?: string } {
    const proj = this.communityProjects.find((p) => p.id === input.projectId || p.code === input.projectId);
    if (!proj) return { error: 'Community project not found.' };
    if (!input.privacyConsentRecorded) {
      return { error: 'Explicit privacy consent is required before recording a community beneficiary.' };
    }
    const rec: CommunityBeneficiaryRecord = {
      id: crypto.randomUUID(),
      projectId: proj.id,
      cohortLabel: input.cohortLabel,
      anonymizedCode: makeReferenceCode('BEN-ANON'),
      sectorGroup: input.sectorGroup,
      municipality: input.municipality,
      privacyConsentRecorded: true,
      sessionsAttended: 1,
      completionStatus: 'active',
      createdAt: new Date().toISOString(),
    };
    this.communityBeneficiaries.push(rec);
    proj.beneficiariesReached += 1;
    proj.updatedAt = new Date().toISOString();
    this.persistStateSyncAndAsync();
    return { beneficiary: deepClone(rec) };
  }

  listCommunityVolunteers(): CommunityVolunteerRecord[] {
    return this.communityVolunteers
      .filter((v) => v.status !== 'archived')
      .map((v) => deepClone(v));
  }

  registerCommunityVolunteer(input: {
    projectId?: string;
    userId?: string;
    volunteerName: string;
    volunteerEmail: string;
    skills: string[];
  }): CommunityVolunteerRecord {
    const now = new Date().toISOString();
    const rec: CommunityVolunteerRecord = {
      id: crypto.randomUUID(),
      projectId: input.projectId,
      userId: input.userId,
      volunteerName: input.volunteerName,
      volunteerEmail: input.volunteerEmail.toLowerCase(),
      skills: input.skills,
      hoursContributed: 0,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    this.communityVolunteers.push(rec);
    if (input.projectId) {
      const proj = this.communityProjects.find((p) => p.id === input.projectId || p.code === input.projectId);
      if (proj) {
        proj.volunteersAssigned += 1;
        proj.updatedAt = now;
      }
    }
    this.persistStateSyncAndAsync();
    return deepClone(rec);
  }

  // -------------------------------------------------------------------------
  // D6: Responsible AI & Cybersecurity Center
  // -------------------------------------------------------------------------
  listResponsibleAiSystems(filters?: { publicOnly?: boolean }): ResponsibleAiSystemRecord[] {
    return this.responsibleAiSystems
      .filter((s) => (!filters?.publicOnly ? true : s.transparencyPublic))
      .map((s) => deepClone(s));
  }

  createResponsibleAiSystem(input: {
    systemCode: string;
    name: string;
    ownerDivision: string;
    riskTier: ResponsibleAiSystemRecord['riskTier'];
    humanOversightLevel: ResponsibleAiSystemRecord['humanOversightLevel'];
    privacyStatus: string;
    modelEvaluationSummary: string;
    securityControls: string[];
    complianceEvidence: string[];
    transparencyPublic: boolean;
  }): ResponsibleAiSystemRecord {
    const now = new Date().toISOString();
    const record: ResponsibleAiSystemRecord = {
      id: crypto.randomUUID(),
      systemCode: input.systemCode.toUpperCase(),
      name: input.name,
      ownerDivision: input.ownerDivision,
      riskTier: input.riskTier,
      humanOversightLevel: input.humanOversightLevel,
      privacyStatus: input.privacyStatus,
      modelEvaluationSummary: input.modelEvaluationSummary,
      securityControls: input.securityControls,
      complianceEvidence: input.complianceEvidence,
      transparencyPublic: input.transparencyPublic,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    this.responsibleAiSystems.push(record);
    this.persistStateSyncAndAsync();
    return deepClone(record);
  }

  listGovernanceReviews(systemCode?: string): GovernanceReviewRecord[] {
    return this.governanceReviews
      .filter((g) => g.status !== 'archived' && (!systemCode ? true : g.systemCode === systemCode.toUpperCase()))
      .map((g) => deepClone(g))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  createGovernanceReview(input: {
    systemCode: string;
    reviewType: GovernanceReviewRecord['reviewType'];
    frameworkReference: string;
    scoreNumeric: number;
    findings: string[];
    mitigations: string[];
    reviewedBy: string;
  }): GovernanceReviewRecord {
    const now = new Date().toISOString();
    const rec: GovernanceReviewRecord = {
      id: crypto.randomUUID(),
      referenceCode: makeReferenceCode('OPM-GOV'),
      systemCode: input.systemCode.toUpperCase(),
      reviewType: input.reviewType,
      frameworkReference: input.frameworkReference,
      alignmentDisclaimer:
        'Internal governance alignment review only — does not represent third-party legal or ISO accreditation.',
      scoreNumeric: Math.max(0, Math.min(100, Number(input.scoreNumeric) || 0)),
      findings: input.findings,
      mitigations: input.mitigations,
      reviewedBy: input.reviewedBy,
      status: 'in_review',
      createdAt: now,
      updatedAt: now,
    };
    this.governanceReviews.push(rec);
    this.persistStateSyncAndAsync();
    return deepClone(rec);
  }

  listAiIncidents(filters?: { reportedByUserId?: string }): AiIncidentRecord[] {
    return this.aiIncidents
      .filter((i) => (!filters?.reportedByUserId ? true : i.reportedByUserId === filters.reportedByUserId))
      .map((i) => deepClone(i))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  createAiIncident(input: {
    systemCode: string;
    reportedByUserId?: string;
    reportedByEmail: string;
    severity: AiIncidentRecord['severity'];
    category: AiIncidentRecord['category'];
    description: string;
  }): AiIncidentRecord {
    const now = new Date().toISOString();
    const record: AiIncidentRecord = {
      id: crypto.randomUUID(),
      referenceCode: makeReferenceCode('OPM-INC'),
      systemCode: input.systemCode.toUpperCase(),
      reportedByUserId: input.reportedByUserId,
      reportedByEmail: input.reportedByEmail.toLowerCase(),
      severity: input.severity,
      category: input.category,
      description: input.description,
      correctiveAction: 'Triage assigned to Responsible AI & Security Operations Officer.',
      status: 'open',
      createdAt: now,
      updatedAt: now,
    };
    this.aiIncidents.push(record);
    this.persistStateSyncAndAsync();
    return deepClone(record);
  }

  updateAiIncident(
    id: string,
    patch: { status?: AiIncidentRecord['status']; correctiveAction?: string }
  ): AiIncidentRecord | null {
    const rec = this.aiIncidents.find((i) => i.id === id);
    if (!rec) return null;
    if (patch.status) rec.status = patch.status;
    if (patch.correctiveAction !== undefined) rec.correctiveAction = patch.correctiveAction;
    rec.updatedAt = new Date().toISOString();
    this.persistStateSyncAndAsync();
    return deepClone(rec);
  }

  // -------------------------------------------------------------------------
  // Section 19: Secure Evidence Repository (Quarantine-by-Default + SHA-256)
  // -------------------------------------------------------------------------
  listEvidenceDocuments(filters?: {
    entityType?: string;
    entityId?: string;
    ownerUserId?: string;
    publicOnly?: boolean;
    includeArchived?: boolean;
  }): EvidenceDocumentRecord[] {
    return this.evidenceDocuments
      .filter((d) => {
        if (!filters?.includeArchived && d.archivedAt) return false;
        if (filters?.publicOnly && (d.accessScope !== 'public_verified' || d.securityScanStatus !== 'clean_verified')) {
          return false;
        }
        if (filters?.entityType && d.entityType !== filters.entityType) return false;
        if (filters?.entityId && d.entityId !== filters.entityId) return false;
        if (filters?.ownerUserId && d.ownerUserId !== filters.ownerUserId) return false;
        return true;
      })
      .map((d) => deepClone(d))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  uploadEvidenceDocument(input: {
    entityType: EvidenceDocumentRecord['entityType'];
    entityId: string;
    ownerUserId?: string;
    uploadedBy: string;
    fileName: string;
    mimeType: string;
    byteSize: number;
    contentSampleOrDigest: string;
    accessScope?: EvidenceDocumentRecord['accessScope'];
    parentDocumentId?: string;
    metadata?: Record<string, unknown>;
  }): { document?: EvidenceDocumentRecord; error?: string } {
    const cleanFileName = path.basename(input.fileName.trim());
    if (!cleanFileName || cleanFileName.includes('..') || cleanFileName.startsWith('.')) {
      return { error: 'Invalid file name.' };
    }
    const ext = path.extname(cleanFileName).toLowerCase();
    if (!ALLOWED_EVIDENCE_EXTENSIONS.has(ext)) {
      return {
        error: `Unsupported or disallowed file extension '${ext || 'none'}'. Allowed: ${Array.from(ALLOWED_EVIDENCE_EXTENSIONS).join(', ')}.`,
      };
    }
    const mime = input.mimeType.trim().toLowerCase();
    if (!ALLOWED_EVIDENCE_MIMES.has(mime)) {
      return { error: `Disallowed MIME type '${mime}' for evidence repository upload.` };
    }
    if (!Number.isFinite(input.byteSize) || input.byteSize <= 0 || input.byteSize > MAX_EVIDENCE_BYTES) {
      return { error: `File size must be between 1 byte and ${MAX_EVIDENCE_BYTES} bytes (25 MB).` };
    }

    const sha256Checksum = crypto
      .createHash('sha256')
      .update(`${cleanFileName}:${mime}:${input.byteSize}:${input.contentSampleOrDigest}`, 'utf8')
      .digest('hex');

    let versionNumber = 1;
    if (input.parentDocumentId) {
      const parent = this.evidenceDocuments.find((d) => d.id === input.parentDocumentId);
      if (parent) versionNumber = parent.versionNumber + 1;
    }

    const hasExternalScanner = Boolean(process.env.MALWARE_SCANNER_ENDPOINT?.trim());
    const securityScanStatus: EvidenceDocumentRecord['securityScanStatus'] = hasExternalScanner
      ? 'pending_scan'
      : 'quarantined_no_scanner';

    const doc: EvidenceDocumentRecord = {
      id: crypto.randomUUID(),
      referenceCode: makeReferenceCode('OPM-EVD'),
      entityType: input.entityType,
      entityId: input.entityId,
      ownerUserId: input.ownerUserId,
      uploadedBy: input.uploadedBy,
      fileName: cleanFileName,
      mimeType: mime,
      byteSize: Math.round(input.byteSize),
      sha256Checksum,
      versionNumber,
      parentDocumentId: input.parentDocumentId,
      securityScanStatus,
      accessScope: input.accessScope || 'admin_confidential',
      retentionPolicy: '7_years_audit_retention',
      metadata: input.metadata,
      createdAt: new Date().toISOString(),
    };
    this.evidenceDocuments.push(doc);
    this.persistStateSyncAndAsync();
    return { document: deepClone(doc) };
  }

  updateEvidenceScanStatus(
    id: string,
    status: EvidenceDocumentRecord['securityScanStatus']
  ): EvidenceDocumentRecord | null {
    const doc = this.evidenceDocuments.find((d) => d.id === id);
    if (!doc) return null;
    doc.securityScanStatus = status;
    this.persistStateSyncAndAsync();
    return deepClone(doc);
  }

  archiveEvidenceDocument(id: string): EvidenceDocumentRecord | null {
    const doc = this.evidenceDocuments.find((d) => d.id === id);
    if (!doc) return null;
    doc.archivedAt = new Date().toISOString();
    this.persistStateSyncAndAsync();
    return deepClone(doc);
  }

  // -------------------------------------------------------------------------
  // E: Funding & Strategic Partnerships Command Center (16-Rule Eligibility + 9 Classifications)
  // -------------------------------------------------------------------------
  listFundingOpportunities(): FundingOpportunityRecord[] {
    return this.fundingOpportunities.map((f) => deepClone(f));
  }

  evaluateFundingEligibility(input: FundingEligibilityInput): {
    evaluatedAt: string;
    entityProfile: FundingEligibilityInput;
    nonEndorsementNotice: string;
    results: FundingEligibilityResultItem[];
  } {
    const countryLower = (input.country || '').toLowerCase();
    const isPhilippines = countryLower.includes('philippines') || countryLower === 'ph';
    const sectorLower = (input.sector || '').toLowerCase();
    const docsLower = (input.availableDocuments || []).map((d) => d.toLowerCase());

    const results: FundingEligibilityResultItem[] = this.fundingOpportunities.map((opp) => {
      const rules = opp.eligibilityRules;
      const matched: string[] = [];
      const gaps: string[] = [];
      const missingRequirements: string[] = [];
      const supportingEvidence: string[] = [];
      const ruleEvaluations: FundingEligibilityRuleEvaluation[] = [];
      let score = 40;
      let hardFail = false;
      let insufficientEvidenceCount = 0;

      // Rule 1: Country / Geographic restriction
      if (rules.requiresPhilippinesEntity) {
        if (isPhilippines) {
          matched.push('Philippine-registered geography aligned');
          supportingEvidence.push(`Declared operating country: ${input.country}`);
          ruleEvaluations.push({ ruleKey: 'country_of_registration', ruleLabel: 'Country of Registration & Operations', status: 'passed', detail: 'Philippines-based operations aligned.' });
          score += 18;
        } else {
          hardFail = true;
          gaps.push('Requires Philippine legal presence or local institutional lead');
          missingRequirements.push('Philippine legal registration and operations');
          ruleEvaluations.push({ ruleKey: 'country_of_registration', ruleLabel: 'Country of Registration & Operations', status: 'failed', detail: `Country '${input.country}' outside Republic of the Philippines restriction.` });
          score -= 30;
        }
      } else {
        matched.push('Open to international/regional applicants subject to program guidelines');
        ruleEvaluations.push({ ruleKey: 'country_of_registration', ruleLabel: 'Country of Registration & Operations', status: 'passed', detail: 'Global/regional call includes Philippines.' });
        score += 12;
      }

      // Rule 2 & 3: Legal entity type, DTI vs SEC registration
      const isSoleProp = input.organizationType === 'sole_proprietorship';
      const hasSec = input.hasSecRegistration === true || input.organizationType === 'corporation_sec';
      const hasDti = input.hasDtiRegistration === true || (isSoleProp && isPhilippines);

      if (isSoleProp && !rules.acceptsSoleProprietorship) {
        gaps.push(
          'Legal entity limitation: Current DTI Sole Proprietorship (Reg. No. 7567003) does not directly satisfy corporate/SEC or HEI lead requirements; requires SEC incorporation or qualifying academic/institutional lead partner.'
        );
        missingRequirements.push('SEC Corporate Registration or Accredited HEI Institutional Lead');
        ruleEvaluations.push({ ruleKey: 'legal_entity_type', ruleLabel: 'Legal Entity & SEC/DTI Registration', status: 'warning_conditional', detail: 'Sole proprietorship requires SEC entity upgrade or institutional co-lead.' });
        score -= 18;
      } else if (rules.requiresSecRegistration && !hasSec) {
        gaps.push('Program guidelines indicate SEC corporate registration requirement.');
        missingRequirements.push('SEC Certificate of Incorporation');
        ruleEvaluations.push({ ruleKey: 'sec_registration', ruleLabel: 'SEC Registration Requirement', status: 'warning_conditional', detail: 'SEC registration not confirmed in submitted profile.' });
        score -= 15;
      } else if (rules.requiresDtiRegistration && !hasDti && !hasSec) {
        insufficientEvidenceCount += 1;
        missingRequirements.push('DTI or SEC Business Registration Certificate');
        ruleEvaluations.push({ ruleKey: 'dti_registration', ruleLabel: 'DTI / Business Registration', status: 'insufficient_evidence', detail: 'Confirm active DTI or SEC registration.' });
      } else {
        matched.push('Organization legal structure compatible or eligible for track');
        supportingEvidence.push(`Organization structure: ${input.organizationType}`);
        ruleEvaluations.push({ ruleKey: 'legal_entity_type', ruleLabel: 'Legal Entity & Registration', status: 'passed', detail: `Legal entity type '${input.organizationType}' aligns with track rules.` });
        score += 14;
      }

      // Rule 4 & 5: Academic affiliation & Research institution / Consortium agreement
      if (rules.requiresAcademicPartner || rules.requiresResearchInstitution) {
        if (input.hasAcademicPartner || input.hasResearchInstitution || input.organizationType === 'academic_hei') {
          matched.push('Academic/HEI research collaboration requirement satisfied');
          supportingEvidence.push('Academic / HEI collaboration indicated');
          ruleEvaluations.push({ ruleKey: 'academic_research_partner', ruleLabel: 'Academic / Research Institution Affiliation', status: 'passed', detail: 'Academic or RDI co-investigator present.' });
          score += 12;
        } else {
          gaps.push('Requires formal co-investigator or consortium agreement with an accredited Philippine HEI/RDI');
          missingRequirements.push('Accredited HEI/RDI Co-Investigator & Signed Consortium MOU');
          ruleEvaluations.push({ ruleKey: 'academic_research_partner', ruleLabel: 'Academic / Research Institution Affiliation', status: 'warning_conditional', detail: 'Missing formal HEI/RDI co-investigator.' });
          score -= 14;
        }
      }

      if (rules.requiresConsortiumAgreement && !input.hasConsortiumAgreement && input.organizationType !== 'academic_hei') {
        missingRequirements.push('Signed Institutional Consortium Agreement');
        ruleEvaluations.push({ ruleKey: 'consortium_agreement', ruleLabel: 'Consortium Agreement', status: 'warning_conditional', detail: 'Formal consortium MOU required prior to submission.' });
      }

      // Rule 6: Prior equity funding & Business age / revenue thresholds
      if (rules.requiresPriorEquityFunding && !input.hasPriorEquityFunding) {
        gaps.push('Upper tier requires verified institutional equity funding.');
        missingRequirements.push('Institutional Investor Verification');
        ruleEvaluations.push({ ruleKey: 'equity_funding', ruleLabel: 'Prior Equity Funding Status', status: 'warning_conditional', detail: 'Requires institutional investor backing for upper scale tiers.' });
      }
      if (rules.minBusinessAgeMonths && rules.minBusinessAgeMonths > 0) {
        if (input.businessAgeMonths === undefined) {
          insufficientEvidenceCount += 1;
          ruleEvaluations.push({ ruleKey: 'business_age', ruleLabel: 'Minimum Business Operating Age', status: 'insufficient_evidence', detail: `Program notes >= ${rules.minBusinessAgeMonths} months operating history; provide registration date.` });
        } else if (input.businessAgeMonths < rules.minBusinessAgeMonths) {
          gaps.push(`Business age (${input.businessAgeMonths}m) below guideline minimum (${rules.minBusinessAgeMonths}m).`);
          ruleEvaluations.push({ ruleKey: 'business_age', ruleLabel: 'Minimum Business Operating Age', status: 'failed', detail: `Requires at least ${rules.minBusinessAgeMonths} months.` });
          score -= 10;
        } else {
          ruleEvaluations.push({ ruleKey: 'business_age', ruleLabel: 'Minimum Business Operating Age', status: 'passed', detail: `${input.businessAgeMonths} months meets minimum.` });
        }
      }
      if (rules.maxAnnualRevenueUsd && input.annualRevenueUsd !== undefined && input.annualRevenueUsd > rules.maxAnnualRevenueUsd) {
        hardFail = true;
        gaps.push(`Annual revenue exceeds program ceiling ($${rules.maxAnnualRevenueUsd.toLocaleString('en-US')}).`);
        ruleEvaluations.push({ ruleKey: 'revenue_threshold', ruleLabel: 'Annual Revenue Ceiling', status: 'failed', detail: 'Exceeds startup revenue cap.' });
        score -= 20;
      }

      // Rule 7: Research / Prototype readiness
      if (rules.requiresPrototypeOrTraction) {
        if (input.hasWorkingPrototype) {
          matched.push('Working software platform / prototype readiness verified');
          supportingEvidence.push('Operational OPHIREUM NETWORK software platform');
          ruleEvaluations.push({ ruleKey: 'prototype_readiness', ruleLabel: 'Working Prototype / Research Readiness', status: 'passed', detail: 'Working technical system confirmed.' });
          score += 12;
        } else {
          gaps.push('Requires working prototype, technical architecture, or active product traction');
          missingRequirements.push('Working Prototype / Live Demo Evidence');
          ruleEvaluations.push({ ruleKey: 'prototype_readiness', ruleLabel: 'Working Prototype / Research Readiness', status: 'warning_conditional', detail: 'Prototype not yet confirmed.' });
          score -= 14;
        }
      }

      // Rule 8: Matching funds / counterpart contribution
      if (rules.requiresMatchingFundsPct && rules.requiresMatchingFundsPct > 0) {
        if (input.canProvideMatchingFundsPct === undefined) {
          insufficientEvidenceCount += 1;
          missingRequirements.push(`${rules.requiresMatchingFundsPct}% Counterpart / In-Kind Contribution Confirmation`);
          ruleEvaluations.push({ ruleKey: 'matching_funds', ruleLabel: 'Matching / Counterpart Funds', status: 'insufficient_evidence', detail: `Requires ${rules.requiresMatchingFundsPct}% counterpart commitment.` });
        } else if (input.canProvideMatchingFundsPct < rules.requiresMatchingFundsPct) {
          gaps.push(`Counterpart commitment (${input.canProvideMatchingFundsPct}%) below guideline (${rules.requiresMatchingFundsPct}%).`);
          ruleEvaluations.push({ ruleKey: 'matching_funds', ruleLabel: 'Matching / Counterpart Funds', status: 'warning_conditional', detail: `Shortfall vs ${rules.requiresMatchingFundsPct}% requirement.` });
          score -= 8;
        } else {
          matched.push(`Counterpart contribution (${input.canProvideMatchingFundsPct}%) aligned`);
          ruleEvaluations.push({ ruleKey: 'matching_funds', ruleLabel: 'Matching / Counterpart Funds', status: 'passed', detail: 'Counterpart requirement met.' });
          score += 5;
        }
      }

      // Rule 9: Required documents check
      if (rules.requiredDocuments && rules.requiredDocuments.length > 0 && docsLower.length > 0) {
        const missingDocs = rules.requiredDocuments.filter(
          (reqDoc) => !docsLower.some((d) => d.includes(reqDoc.toLowerCase().split(' ')[0]))
        );
        if (missingDocs.length > 0) {
          missingRequirements.push(...missingDocs);
          ruleEvaluations.push({ ruleKey: 'required_documents', ruleLabel: 'Required Supporting Documents', status: 'insufficient_evidence', detail: `Missing: ${missingDocs.join(', ')}` });
        } else {
          ruleEvaluations.push({ ruleKey: 'required_documents', ruleLabel: 'Required Supporting Documents', status: 'passed', detail: 'Core supporting document checklist supplied.' });
          score += 5;
        }
      }

      // Rule 10: Program & Sector alignment
      if (input.programSlug && opp.matchedProgramSlugs.includes(input.programSlug)) {
        matched.push(`Directly aligned with OPHIREUM program (${input.programSlug})`);
        score += 8;
      }
      if (
        sectorLower &&
        rules.allowedSectors.some((s) => s.toLowerCase().includes(sectorLower) || sectorLower.includes(s.toLowerCase()))
      ) {
        matched.push(`Sector aligned (${input.sector})`);
        ruleEvaluations.push({ ruleKey: 'sector_alignment', ruleLabel: 'Sector Alignment', status: 'passed', detail: `Sector '${input.sector}' matches eligible domains.` });
        score += 6;
      }

      const clampedScore = Math.max(0, Math.min(100, score));

      let eligibilityStatus: FundingEligibilityResultItem['eligibilityStatus'];
      let overallResult: FundingEligibilityResultItem['overallResult'];
      if (hardFail) {
        eligibilityStatus = 'ineligible';
        overallResult = 'ineligible';
      } else if (gaps.length === 0 && insufficientEvidenceCount === 0 && clampedScore >= 65) {
        eligibilityStatus = 'eligible';
        overallResult = 'eligible';
      } else if (gaps.length === 0 && insufficientEvidenceCount > 0) {
        eligibilityStatus = 'conditional_requires_partner_or_entity_change';
        overallResult = 'insufficient_evidence';
      } else {
        eligibilityStatus = 'conditional_requires_partner_or_entity_change';
        overallResult = 'potentially_eligible';
      }

      const recommendedCorrectiveAction =
        overallResult === 'eligible'
          ? 'Verify current active call guidelines manually on the official portal and submit internal draft for executive approval.'
          : overallResult === 'ineligible'
            ? 'Do not apply directly under current entity/geography; focus on eligible Philippine or global tracks.'
            : `Resolve before submission: ${(missingRequirements.length > 0 ? missingRequirements : gaps).slice(0, 2).join('; ')}.`;

      return {
        opportunityCode: opp.code,
        organizationName: opp.organizationName,
        programTitle: opp.programTitle,
        fundingType: opp.fundingType,
        partnershipVerificationStatus: opp.partnershipVerificationStatus,
        eligibilityStatus,
        overallResult,
        score: clampedScore,
        matchedCriteria: matched,
        gaps,
        missingRequirements: Array.from(new Set(missingRequirements)),
        ruleEvaluations,
        recommendedCorrectiveAction,
        supportingEvidence,
        officialSource: opp.officialGuidelineUrl,
        verificationDate: opp.sourceVerifiedAt,
        requiresManualVerification: rules.requiresManualVerification !== false,
        humanReviewStatus: 'pending_human_review',
        estimatedValueLabel: opp.estimatedValueLabel,
        legalEntityRequirements: opp.legalEntityRequirements,
        fundingLimitations: opp.fundingLimitations,
        officialGuidelineUrl: opp.officialGuidelineUrl,
      };
    });

    results.sort((a, b) => b.score - a.score);

    return {
      evaluatedAt: new Date().toISOString(),
      entityProfile: input,
      nonEndorsementNotice:
        'All listed funding programs are prospective external opportunities tracked for strategic planning. Live official funder guidelines require manual verification prior to external submission. Listing does NOT imply endorsement, partnership approval, or grant award.',
      results,
    };
  }

  listFundingApplications(includeArchived = false): FundingApplicationRecord[] {
    return this.fundingApplications
      .filter((a) => (includeArchived ? true : a.internalApprovalStatus !== 'archived'))
      .map((a) => deepClone(a))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  createFundingApplication(input: {
    opportunityCode: string;
    programSlug: string;
    fundingClassification: FundingClassification;
    requestedAmountUsd: number;
    technicalProposal: string;
    financialProposal: string;
    corporateDocuments: string[];
    submittedBy: string;
  }): { application?: FundingApplicationRecord; error?: string } {
    const opp = this.fundingOpportunities.find((o) => o.code === input.opportunityCode);
    if (!opp) return { error: 'Unknown funding opportunity code.' };

    const elig = this.evaluateFundingEligibility({
      organizationType: 'sole_proprietorship',
      country: 'Philippines',
      sector: 'ai',
      hasAcademicPartner: false,
      hasWorkingPrototype: true,
      programSlug: input.programSlug,
    });
    const matchedEval = elig.results.find((r) => r.opportunityCode === opp.code);

    const now = new Date().toISOString();
    const record: FundingApplicationRecord = {
      id: crypto.randomUUID(),
      referenceCode: makeReferenceCode('OPM-FND'),
      opportunityCode: opp.code,
      programSlug: input.programSlug,
      fundingClassification: input.fundingClassification,
      requestedAmountUsd: Math.max(0, Number(input.requestedAmountUsd) || 0),
      technicalProposal: input.technicalProposal,
      financialProposal: input.financialProposal,
      corporateDocuments: input.corporateDocuments,
      eligibilityScore: matchedEval?.score ?? 50,
      eligibilityGaps: matchedEval?.gaps ?? [],
      internalApprovalStatus: 'pending_human_approval',
      clarificationLog: [],
      submittedBy: input.submittedBy,
      createdAt: now,
      updatedAt: now,
    };
    this.fundingApplications.push(record);

    const actionHash = crypto
      .createHash('sha256')
      .update(JSON.stringify({ ref: record.referenceCode, opp: opp.code, amount: record.requestedAmountUsd }))
      .digest('hex');

    this.approvalRecords.push({
      id: crypto.randomUUID(),
      entityType: 'funding_application',
      entityId: record.id,
      actionHash,
      requestedBy: input.submittedBy,
      decision: 'pending',
      decisionNotes: 'Awaiting authorized human approval prior to any external funding submission.',
      createdAt: now,
    });

    this.persistStateSyncAndAsync();
    return { application: deepClone(record) };
  }

  decideFundingApplication(input: {
    applicationId: string;
    decision: 'approved_for_submission' | 'submitted' | 'awarded' | 'declined' | 'archived';
    reviewerEmail: string;
    notes?: string;
    submissionEvidenceRef?: string;
    allowSelfApprovalInSingleAdminMode?: boolean;
  }): { application?: FundingApplicationRecord; error?: string } {
    const rec = this.fundingApplications.find((a) => a.id === input.applicationId);
    if (!rec) return { error: 'Funding application not found.' };

    if (
      (input.decision === 'submitted' || input.decision === 'awarded') &&
      rec.internalApprovalStatus === 'pending_human_approval'
    ) {
      return {
        error: 'Human approval gate: Application must be explicitly approved_for_submission before external submission or award recording.',
      };
    }

    if (input.decision === 'submitted') {
      const evidenceRef = (input.submissionEvidenceRef || rec.submissionEvidenceRef || '').trim();
      if (!evidenceRef) {
        return {
          error: 'Submission evidence guard: Cannot mark funding application as submitted without a submissionEvidenceRef (receipt/portal confirmation ID).',
        };
      }
      rec.submissionEvidenceRef = evidenceRef;
    }

    if (
      input.decision === 'approved_for_submission' &&
      !input.allowSelfApprovalInSingleAdminMode &&
      rec.submittedBy.toLowerCase() === input.reviewerEmail.toLowerCase()
    ) {
      return {
        error: 'Maker-checker enforcement: A different authorized executive or finance officer must approve this funding submission.',
      };
    }

    const now = new Date().toISOString();
    rec.internalApprovalStatus = input.decision;
    if (input.decision === 'approved_for_submission') {
      rec.approvedBy = input.reviewerEmail;
      rec.approvedAt = now;
    }
    if (input.decision === 'submitted') {
      rec.fundingClassification = 'applied_funding';
    }
    if (input.decision === 'awarded') {
      rec.fundingClassification = 'awarded_funding';
    }
    if (input.decision === 'archived') {
      rec.archivedAt = now;
    }
    rec.updatedAt = now;

    const approval = this.approvalRecords.find(
      (a) => a.entityType === 'funding_application' && a.entityId === rec.id && a.decision === 'pending'
    );
    if (approval && (input.decision === 'approved_for_submission' || input.decision === 'declined')) {
      approval.decision = input.decision === 'approved_for_submission' ? 'approved' : 'rejected';
      approval.reviewedBy = input.reviewerEmail;
      approval.decisionNotes = input.notes || `Status transitioned to ${input.decision}`;
      approval.reviewedAt = now;
    }

    this.persistStateSyncAndAsync();
    return { application: deepClone(rec) };
  }

  addFundingClarification(
    applicationId: string,
    input: { question: string; response: string; recordedBy: string }
  ): FundingApplicationRecord | null {
    const rec = this.fundingApplications.find((a) => a.id === applicationId);
    if (!rec) return null;
    rec.clarificationLog = rec.clarificationLog || [];
    rec.clarificationLog.push({
      id: crypto.randomUUID(),
      date: new Date().toISOString(),
      question: input.question,
      response: input.response,
      recordedBy: input.recordedBy,
    });
    rec.updatedAt = new Date().toISOString();
    this.persistStateSyncAndAsync();
    return deepClone(rec);
  }

  listFundingAwards(): FundingAwardBudgetRecord[] {
    return this.fundingAwards.map((a) => deepClone(a)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  createFundingAward(input: {
    applicationReference: string;
    opportunityCode: string;
    fundingClassification: FundingClassification;
    awardedAmountUsd: number;
    receivedAmountUsd?: number;
    financialReceiptRef?: string;
    budgetLines: Array<{ category: string; allocatedUsd: number }>;
  }): { award?: FundingAwardBudgetRecord; error?: string } {
    const received = Math.max(0, Number(input.receivedAmountUsd) || 0);
    if (received > 0 && !(input.financialReceiptRef || '').trim()) {
      return {
        error: 'Financial verification guard: Cannot record receivedAmountUsd > 0 without a verified financialReceiptRef.',
      };
    }

    const now = new Date().toISOString();
    const record: FundingAwardBudgetRecord = {
      id: crypto.randomUUID(),
      awardCode: makeReferenceCode('OPM-AWD'),
      applicationReference: input.applicationReference,
      opportunityCode: input.opportunityCode,
      fundingClassification: input.fundingClassification,
      awardedAmountUsd: Math.max(0, Number(input.awardedAmountUsd) || 0),
      receivedAmountUsd: received,
      expendedAmountUsd: 0,
      financialReceiptRef: input.financialReceiptRef?.trim() || undefined,
      agreementStatus: 'signed_verified',
      closureStatus: 'active',
      budgetLines: input.budgetLines.map((b) => ({
        category: b.category,
        allocatedUsd: Math.max(0, Number(b.allocatedUsd) || 0),
        spentUsd: 0,
      })),
      expenditures: [],
      milestones: [
        { title: 'Grant Agreement & Compliance Baseline', targetDate: now.slice(0, 10), status: 'verified' },
        { title: 'Mid-Term Technical & Financial Accomplishment Report', targetDate: now.slice(0, 10), status: 'pending' },
      ],
      evidenceArtifacts: input.financialReceiptRef ? [input.financialReceiptRef.trim()] : [],
      accomplishmentReports: [],
      complianceStatus: 'compliant',
      createdAt: now,
      updatedAt: now,
    };
    this.fundingAwards.push(record);
    this.persistStateSyncAndAsync();
    return { award: deepClone(record) };
  }

  recordAwardExpenditure(input: {
    awardId: string;
    category: string;
    description: string;
    amountUsd: number;
    approvedBy: string;
    receiptRef?: string;
  }): { award?: FundingAwardBudgetRecord; error?: string } {
    const rec = this.fundingAwards.find((a) => a.id === input.awardId);
    if (!rec) return { error: 'Funding award record not found.' };
    if (!Number.isFinite(input.amountUsd) || input.amountUsd <= 0) {
      return { error: 'Expenditure amountUsd must be a positive number.' };
    }
    if (rec.expendedAmountUsd + input.amountUsd > rec.awardedAmountUsd) {
      return { error: 'Expenditure exceeds total awarded budget ceiling.' };
    }

    const now = new Date().toISOString();
    rec.expenditures.push({
      id: crypto.randomUUID(),
      date: now.slice(0, 10),
      category: input.category,
      description: input.description,
      amountUsd: input.amountUsd,
      approvedBy: input.approvedBy,
      receiptRef: input.receiptRef,
    });
    rec.expendedAmountUsd = Number((rec.expendedAmountUsd + input.amountUsd).toFixed(2));
    const line = rec.budgetLines.find((l) => l.category.toLowerCase() === input.category.toLowerCase());
    if (line) {
      line.spentUsd = Number((line.spentUsd + input.amountUsd).toFixed(2));
    }
    rec.updatedAt = now;
    this.persistStateSyncAndAsync();
    return { award: deepClone(rec) };
  }

  // Partnerships CRM
  listPartnerships(filters?: { publicOnly?: boolean; includeArchived?: boolean }): PartnershipRecord[] {
    return this.partnerships
      .filter((p) => {
        if (!filters?.includeArchived && p.verificationStatus === 'archived') return false;
        if (filters?.publicOnly && p.verificationStatus === 'inactive') return false;
        return true;
      })
      .map((p) => deepClone(p))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  createPartnership(input: {
    organizationName: string;
    partnerType: PartnershipRecord['partnerType'];
    contactName: string;
    contactEmail: string;
    focusAreas: string[];
    notes: string;
  }): PartnershipRecord {
    const now = new Date().toISOString();
    const record: PartnershipRecord = {
      id: crypto.randomUUID(),
      code: makeReferenceCode('OPM-PRT'),
      organizationName: input.organizationName,
      partnerType: input.partnerType,
      verificationStatus: 'prospective',
      contactName: input.contactName,
      contactEmail: input.contactEmail.toLowerCase(),
      focusAreas: input.focusAreas,
      jointProjects: [],
      notes: input.notes,
      createdAt: now,
      updatedAt: now,
    };
    this.partnerships.push(record);
    this.persistStateSyncAndAsync();
    return deepClone(record);
  }

  updatePartnershipStatus(
    id: string,
    verificationStatus: PartnershipRecord['verificationStatus'],
    approverEmail: string,
    notes?: string
  ): PartnershipRecord | null {
    const rec = this.partnerships.find((p) => p.id === id);
    if (!rec) return null;
    rec.verificationStatus = verificationStatus;
    if (verificationStatus === 'verified_active') {
      rec.agreementApprovedBy = approverEmail;
    }
    if (verificationStatus === 'archived') {
      rec.archivedAt = new Date().toISOString();
    }
    if (notes !== undefined) rec.notes = notes;
    rec.updatedAt = new Date().toISOString();
    this.persistStateSyncAndAsync();
    return deepClone(rec);
  }

  listApprovalRecords(): InnovationApprovalRecord[] {
    return this.approvalRecords.map((a) => deepClone(a)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // -------------------------------------------------------------------------
  // Executive Innovation & Funding Analytics (Section 13 + Section 22)
  // -------------------------------------------------------------------------
  getExecutiveAnalytics() {
    const fundingByClassification: Record<FundingClassification, number> = {
      proposed_funding: 0,
      applied_funding: 0,
      awarded_funding: 0,
      received_funding: 0,
      contractor_compensation: 0,
      research_stipends: 0,
      cloud_credits: 0,
      technical_assistance: 0,
      investment: 0,
    };

    // Prevent double-counting: applications already matched to an award record are excluded from application sums
    const awardedRefs = new Set(this.fundingAwards.map((a) => a.applicationReference));

    for (const app of this.fundingApplications) {
      if (app.internalApprovalStatus === 'archived' || app.internalApprovalStatus === 'declined') continue;
      if (awardedRefs.has(app.referenceCode)) continue;
      if (app.fundingClassification !== 'awarded_funding' && app.fundingClassification !== 'received_funding') {
        fundingByClassification[app.fundingClassification] += app.requestedAmountUsd;
      }
    }

    const nonCashClassifications = new Set<FundingClassification>([
      'cloud_credits',
      'technical_assistance',
      'contractor_compensation',
      'research_stipends',
      'investment',
    ]);

    for (const award of this.fundingAwards) {
      if (nonCashClassifications.has(award.fundingClassification)) {
        fundingByClassification[award.fundingClassification] += award.awardedAmountUsd;
      } else {
        const pendingReceiptUsd = Math.max(0, award.awardedAmountUsd - award.receivedAmountUsd);
        fundingByClassification.awarded_funding += pendingReceiptUsd;
        fundingByClassification.received_funding += award.receivedAmountUsd;
      }
    }

    const totalExpendedUsd = this.fundingAwards.reduce((sum, a) => sum + a.expendedAmountUsd, 0);
    const measuredWeeklyHoursSavedAvg =
      this.businessProfiles.filter((b) => b.performanceMetrics.measuredWeeklyHoursSaved > 0).length > 0
        ? Number(
            (
              this.businessProfiles
                .filter((b) => b.performanceMetrics.measuredWeeklyHoursSaved > 0)
                .reduce((s, b) => s + b.performanceMetrics.measuredWeeklyHoursSaved, 0) /
              this.businessProfiles.filter((b) => b.performanceMetrics.measuredWeeklyHoursSaved > 0).length
            ).toFixed(2)
          )
        : 0;

    return {
      persistenceMode: this.persistenceMode,
      programs: {
        total: this.programs.length,
        operational: this.programs.filter((p) => p.operationalStatus === 'operational').length,
        pilot: this.programs.filter((p) => p.operationalStatus === 'pilot').length,
        proposed: this.programs.filter((p) => p.operationalStatus === 'proposed').length,
      },
      businessEnablement: {
        registeredBusinesses: this.businessProfiles.filter((b) => b.status !== 'archived').length,
        totalAssessments: this.businessAssessments.filter((b) => b.status !== 'archived').length,
        averageReadinessScore:
          this.businessAssessments.length > 0
            ? Math.round(
                this.businessAssessments.reduce((s, b) => s + b.overallReadinessScore, 0) /
                  this.businessAssessments.length
              )
            : 0,
        measuredWeeklyHoursSavedAvg,
      },
      research: {
        totalProjects: this.researchProjects.filter((r) => r.status !== 'archived').length,
        activeProjects: this.researchProjects.filter((r) => r.status === 'active').length,
        totalExpenditureUsd: this.researchProjects.reduce((s, r) => s + r.expenditureUsd, 0),
      },
      academy: {
        totalCourses: this.academyCourses.length,
        totalInstructors: this.academyInstructors.filter((i) => i.active).length,
        totalEnrollments: this.academyEnrollments.length,
        certificatesIssued: this.academyEnrollments.filter((e) => Boolean(e.certificateCode)).length,
        openWorkshops: this.workshops.filter((w) => w.status === 'open').length,
        workshopRegistrations: this.workshopRegistrations.length,
      },
      community: {
        totalProjects: this.communityProjects.filter((c) => c.status !== 'archived').length,
        beneficiariesTarget: this.communityProjects.reduce((s, c) => s + c.beneficiariesTarget, 0),
        beneficiariesReached: this.communityProjects.reduce((s, c) => s + c.beneficiariesReached, 0),
        activeVolunteers: this.communityVolunteers.filter((v) => v.status === 'active').length,
      },
      responsibleAi: {
        registeredSystems: this.responsibleAiSystems.length,
        governanceReviewsCount: this.governanceReviews.length,
        openIncidents: this.aiIncidents.filter((i) => i.status === 'open' || i.status === 'investigating').length,
        totalIncidents: this.aiIncidents.length,
      },
      evidenceVault: {
        totalDocuments: this.evidenceDocuments.filter((d) => !d.archivedAt).length,
        quarantinedDocuments: this.evidenceDocuments.filter(
          (d) => !d.archivedAt && (d.securityScanStatus === 'quarantined_no_scanner' || d.securityScanStatus === 'pending_scan')
        ).length,
      },
      funding: {
        trackedOpportunities: this.fundingOpportunities.length,
        verifiedExternalAwardsCount: this.fundingAwards.length,
        pendingHumanApprovals: this.fundingApplications.filter(
          (a) => a.internalApprovalStatus === 'pending_human_approval'
        ).length,
        totalsByClassificationUsd: fundingByClassification,
        totalExpendedUsd,
        transparencyNotice:
          'All 9 funding classifications (proposed, applied, awarded, received, contractor compensation, research stipends, cloud credits, technical assistance, investment) are strictly segregated with zero double-counting. Zero unverified external awards are pre-populated.',
      },
      partnerships: {
        total: this.partnerships.filter((p) => p.verificationStatus !== 'archived').length,
        verifiedActive: this.partnerships.filter((p) => p.verificationStatus === 'verified_active').length,
        prospectiveOrDiscussion: this.partnerships.filter(
          (p) => p.verificationStatus === 'prospective' || p.verificationStatus === 'in_discussion'
        ).length,
      },
      applications: {
        totalProgramApplications: this.programApplications.filter((a) => a.status !== 'archived').length,
        pendingReview: this.programApplications.filter((a) => a.status === 'submitted').length,
      },
      actualVsTargetMetrics: {
        separationNotice:
          'Actual recorded platform counts are strictly separated from configurable annual masterplan targets.',
        actuals: {
          businessesRegisteredOrAssessed:
            this.businessProfiles.filter((b) => b.status !== 'archived').length +
            this.businessAssessments.filter((b) => b.status !== 'archived').length,
          trainingParticipantsRecorded: this.academyEnrollments.length + this.workshopRegistrations.length,
          workshopsScheduled: this.workshops.filter((w) => w.status !== 'archived').length,
          measuredWeeklyHoursSavedAvg,
        },
        configurableTargets: this.listTargetMetrics(),
      },
    };
  }

  exportReportCsv(reportType: 'funding' | 'applications' | 'impact' | 'assessments'): string {
    if (reportType === 'funding') {
      const headers = ['ReferenceCode', 'OpportunityCode', 'ProgramSlug', 'Classification', 'RequestedUsd', 'Status', 'SubmittedBy', 'EvidenceRef'];
      const rows = this.fundingApplications.map((a) => [
        a.referenceCode,
        a.opportunityCode,
        a.programSlug,
        a.fundingClassification,
        a.requestedAmountUsd,
        a.internalApprovalStatus,
        a.submittedBy,
        a.submissionEvidenceRef || '',
      ]);
      return [headers.join(','), ...rows.map((r) => r.map(neutralizeCsvCell).join(','))].join('\n');
    }
    if (reportType === 'applications') {
      const headers = ['ReferenceCode', 'ProgramSlug', 'ApplicantName', 'Organization', 'Role', 'Country', 'Status', 'CreatedAt'];
      const rows = this.programApplications.map((a) => [
        a.referenceCode,
        a.programSlug,
        a.applicantName,
        a.organizationName,
        a.applicantRole,
        a.country,
        a.status,
        a.createdAt,
      ]);
      return [headers.join(','), ...rows.map((r) => r.map(neutralizeCsvCell).join(','))].join('\n');
    }
    if (reportType === 'assessments') {
      const headers = ['ReferenceCode', 'BusinessName', 'Industry', 'OverallScore', 'ReadinessTier', 'Status', 'CreatedAt'];
      const rows = this.businessAssessments.map((b) => [
        b.referenceCode,
        b.businessName,
        b.industry,
        b.overallReadinessScore,
        b.readinessTier,
        b.status,
        b.createdAt,
      ]);
      return [headers.join(','), ...rows.map((r) => r.map(neutralizeCsvCell).join(','))].join('\n');
    }
    // impact
    const headers = ['MetricKey', 'MetricLabel', 'Value', 'Unit', 'Period', 'VerificationStatus'];
    const rows = [
      ...this.impactMetrics.map((m) => [m.metricKey, m.metricLabel, m.valueNumeric, m.unit, m.periodLabel, m.verificationStatus]),
      ...this.targetMetrics.map((t) => [t.key, t.label, t.targetValue, t.unit, t.period, 'configurable_target_only']),
    ];
    return [headers.join(','), ...rows.map((r) => r.map(neutralizeCsvCell).join(','))].join('\n');
  }
}
