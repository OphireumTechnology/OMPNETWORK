import crypto from 'crypto';
import type { PostgresPoolManager } from '../db/postgresPool';
import {
  SEED_ACADEMY_COURSES,
  SEED_CASE_STUDIES,
  SEED_COMMUNITY_PROJECTS,
  SEED_FUNDING_OPPORTUNITIES,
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
  AiIncidentRecord,
  BusinessAssessmentRecord,
  CaseStudyRecord,
  CommunityProjectRecord,
  FundingApplicationRecord,
  FundingAwardBudgetRecord,
  FundingClassification,
  FundingOpportunityRecord,
  ImpactMetricRecord,
  InnovationProgramRecord,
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

export interface FundingEligibilityInput {
  organizationType: 'sole_proprietorship' | 'corporation_sec' | 'academic_hei' | 'nonprofit_ngo' | 'startup_team';
  country: string;
  sector: string;
  hasAcademicPartner: boolean;
  hasWorkingPrototype: boolean;
  programSlug?: string;
}

export interface FundingEligibilityResultItem {
  opportunityCode: string;
  organizationName: string;
  programTitle: string;
  fundingType: FundingOpportunityRecord['fundingType'];
  partnershipVerificationStatus: FundingOpportunityRecord['partnershipVerificationStatus'];
  eligibilityStatus: 'eligible' | 'conditional_requires_partner_or_entity_change' | 'ineligible';
  score: number;
  matchedCriteria: string[];
  gaps: string[];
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

export class InnovationRepository {
  private readonly programs: InnovationProgramRecord[];
  private readonly programApplications: ProgramApplicationRecord[] = [];
  private readonly businessAssessments: BusinessAssessmentRecord[] = [];
  private readonly researchProjects: ResearchProjectRecord[];
  private readonly academyCourses: AcademyCourseRecord[];
  private readonly academyEnrollments: AcademyEnrollmentRecord[] = [];
  private readonly workshops: WorkshopRecord[];
  private readonly workshopRegistrations: WorkshopRegistrationRecord[] = [];
  private readonly communityProjects: CommunityProjectRecord[];
  private readonly responsibleAiSystems: ResponsibleAiSystemRecord[];
  private readonly aiIncidents: AiIncidentRecord[] = [];
  private readonly fundingOpportunities: FundingOpportunityRecord[];
  private readonly fundingApplications: FundingApplicationRecord[] = [];
  private readonly fundingAwards: FundingAwardBudgetRecord[] = [];
  private readonly partnerships: PartnershipRecord[];
  private readonly caseStudies: CaseStudyRecord[];
  private readonly impactMetrics: ImpactMetricRecord[];
  private readonly approvalRecords: InnovationApprovalRecord[] = [];
  private readonly pgPool: PostgresPoolManager | null;

  constructor(options?: { postgresPool?: PostgresPoolManager | null }) {
    this.pgPool = options?.postgresPool ?? null;
    this.programs = deepClone(SEED_INNOVATION_PROGRAMS);
    this.researchProjects = deepClone(SEED_RESEARCH_PROJECTS);
    this.academyCourses = deepClone(SEED_ACADEMY_COURSES);
    this.workshops = deepClone(SEED_WORKSHOPS);
    this.communityProjects = deepClone(SEED_COMMUNITY_PROJECTS);
    this.responsibleAiSystems = deepClone(SEED_RESPONSIBLE_AI_SYSTEMS);
    this.fundingOpportunities = deepClone(SEED_FUNDING_OPPORTUNITIES);
    this.partnerships = deepClone(SEED_PARTNERSHIPS);
    this.caseStudies = deepClone(SEED_CASE_STUDIES);
    this.impactMetrics = deepClone(SEED_IMPACT_METRICS);
  }

  private async mirrorToPostgres(sql: string, params: unknown[]): Promise<void> {
    if (!this.pgPool || !this.pgPool.isConfigured) return;
    try {
      await this.pgPool.query(sql, params);
    } catch {
      // Non-fatal mirror when optional innovation tables have not yet been migrated in an environment
    }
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

  // -------------------------------------------------------------------------
  // Program Applications
  // -------------------------------------------------------------------------
  listProgramApplications(filters?: { userId?: string; programSlug?: string; status?: string }): ProgramApplicationRecord[] {
    return this.programApplications
      .filter((a) => {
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
    rec.updatedAt = new Date().toISOString();
    await this.mirrorToPostgres(
      `UPDATE public.innovation_program_applications SET status = $2, reviewer_email = $3, review_notes = $4, updated_at = $5 WHERE id = $1`,
      [rec.id, rec.status, rec.reviewerEmail, rec.reviewNotes ?? '', rec.updatedAt]
    );
    return deepClone(rec);
  }

  // -------------------------------------------------------------------------
  // D1: AI Business Enablement Center
  // -------------------------------------------------------------------------
  listBusinessAssessments(filters?: { userId?: string }): BusinessAssessmentRecord[] {
    return this.businessAssessments
      .filter((b) => (!filters?.userId ? true : b.userId === filters.userId))
      .map((b) => deepClone(b))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createBusinessAssessment(input: {
    userId?: string;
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
        ? 'AIN-ACA-101: Responsible Enterprise AI Foundations'
        : 'AIN-ACA-201: Multi-Agent Workflow Engineering & Tool Safety';

    const now = new Date().toISOString();
    const record: BusinessAssessmentRecord = {
      id: crypto.randomUUID(),
      referenceCode: makeReferenceCode('OPM-BIZ'),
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
    return deepClone(rec);
  }

  // -------------------------------------------------------------------------
  // D2: AI Research & Innovation Laboratory
  // -------------------------------------------------------------------------
  listResearchProjects(filters?: { publicOnly?: boolean; userId?: string; track?: ResearchTrack }): ResearchProjectRecord[] {
    return this.researchProjects
      .filter((r) => {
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
    patch: Partial<Pick<ResearchProjectRecord, 'status' | 'isPublic' | 'expenditureUsd' | 'commercializationPlan'>>
  ): ResearchProjectRecord | null {
    const rec = this.researchProjects.find((r) => r.id === id);
    if (!rec) return null;
    if (patch.status) rec.status = patch.status;
    if (patch.isPublic !== undefined) rec.isPublic = patch.isPublic;
    if (patch.expenditureUsd !== undefined && Number.isFinite(patch.expenditureUsd) && patch.expenditureUsd >= 0) {
      rec.expenditureUsd = Number(patch.expenditureUsd);
    }
    if (patch.commercializationPlan !== undefined) rec.commercializationPlan = patch.commercializationPlan;
    rec.updatedAt = new Date().toISOString();
    return deepClone(rec);
  }

  // -------------------------------------------------------------------------
  // D3: OPHIREUM AI Academy (LMS + Verifiable Certificates + Workshops)
  // -------------------------------------------------------------------------
  listCourses(): AcademyCourseRecord[] {
    return this.academyCourses.map((c) => deepClone(c));
  }

  getCourseById(courseId: string): AcademyCourseRecord | null {
    const found = this.academyCourses.find((c) => c.id === courseId || c.slug === courseId || c.code === courseId);
    return found ? deepClone(found) : null;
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
      progressPercent: 0,
      attendanceSessions: 1,
      status: 'enrolled',
      certificateIssuerNote:
        'OPHIREUM-issued completion certificate (internal program credential; distinct from external accredited or third-party vendor certifications).',
      createdAt: now,
      updatedAt: now,
    };
    this.academyEnrollments.push(record);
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

  listWorkshops(): WorkshopRecord[] {
    return this.workshops.map((w) => deepClone(w));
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
  }): Promise<{ registration?: WorkshopRegistrationRecord; error?: string }> {
    const ws = this.workshops.find((w) => w.id === input.workshopId || w.slug === input.workshopId);
    if (!ws) return { error: 'Workshop not found.' };
    if (ws.status !== 'open' || ws.registeredCount >= ws.capacity) {
      return { error: 'Workshop is currently full or closed for registration.' };
    }
    const email = input.attendeeEmail.toLowerCase();
    const dup = this.workshopRegistrations.find(
      (r) => r.workshopId === ws.id && r.attendeeEmail === email && r.attendanceStatus !== 'cancelled'
    );
    if (dup) {
      return { error: 'This email address is already registered for the selected workshop.' };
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
      attendanceStatus: 'registered',
      createdAt: now,
    };
    this.workshopRegistrations.push(reg);
    ws.registeredCount += 1;
    if (ws.registeredCount >= ws.capacity) {
      ws.status = 'full';
    }
    return { registration: deepClone(reg) };
  }

  // -------------------------------------------------------------------------
  // D5: AI Community & Social Development Center
  // -------------------------------------------------------------------------
  listCommunityProjects(filters?: { userId?: string }): CommunityProjectRecord[] {
    return this.communityProjects
      .filter((c) => (!filters?.userId ? true : c.userId === filters.userId))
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
    return deepClone(record);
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
    return deepClone(record);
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
    return deepClone(rec);
  }

  // -------------------------------------------------------------------------
  // E: Funding & Strategic Partnerships Command Center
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

    const results: FundingEligibilityResultItem[] = this.fundingOpportunities.map((opp) => {
      const matched: string[] = [];
      const gaps: string[] = [];
      let score = 40;

      if (opp.eligibilityRules.requiresPhilippinesEntity) {
        if (isPhilippines) {
          matched.push('Philippine-registered geography aligned');
          score += 20;
        } else {
          gaps.push('Requires Philippine legal presence or local institutional lead');
          score -= 25;
        }
      } else {
        matched.push('Open to international/regional applicants subject to program guidelines');
        score += 15;
      }

      if (input.organizationType === 'sole_proprietorship' && !opp.eligibilityRules.acceptsSoleProprietorship) {
        gaps.push(
          'Legal entity limitation: Current DTI Sole Proprietorship (Reg. No. 7567003) does not directly satisfy corporate/SEC or HEI lead requirements; requires SEC incorporation or qualifying academic/institutional lead partner.'
        );
        score -= 20;
      } else {
        matched.push('Organization legal structure compatible or eligible for track');
        score += 15;
      }

      if (opp.eligibilityRules.requiresAcademicPartner) {
        if (input.hasAcademicPartner || input.organizationType === 'academic_hei') {
          matched.push('Academic/HEI research collaboration requirement satisfied');
          score += 15;
        } else {
          gaps.push('Requires formal co-investigator or consortium agreement with an accredited Philippine HEI/RDI');
          score -= 15;
        }
      }

      if (opp.eligibilityRules.requiresPrototypeOrTraction) {
        if (input.hasWorkingPrototype) {
          matched.push('Working software platform / prototype readiness verified');
          score += 15;
        } else {
          gaps.push('Requires working prototype, technical architecture, or active product traction');
          score -= 15;
        }
      }

      if (input.programSlug && opp.matchedProgramSlugs.includes(input.programSlug)) {
        matched.push(`Directly aligned with OPHIREUM program (${input.programSlug})`);
        score += 10;
      }

      if (
        sectorLower &&
        opp.eligibilityRules.allowedSectors.some(
          (s) => s.toLowerCase().includes(sectorLower) || sectorLower.includes(s.toLowerCase())
        )
      ) {
        matched.push(`Sector aligned (${input.sector})`);
        score += 5;
      }

      const clampedScore = Math.max(0, Math.min(100, score));
      let eligibilityStatus: FundingEligibilityResultItem['eligibilityStatus'];
      if (gaps.length === 0 && clampedScore >= 65) {
        eligibilityStatus = 'eligible';
      } else if (
        opp.eligibilityRules.requiresPhilippinesEntity &&
        !isPhilippines
      ) {
        eligibilityStatus = 'ineligible';
      } else {
        eligibilityStatus = 'conditional_requires_partner_or_entity_change';
      }

      return {
        opportunityCode: opp.code,
        organizationName: opp.organizationName,
        programTitle: opp.programTitle,
        fundingType: opp.fundingType,
        partnershipVerificationStatus: opp.partnershipVerificationStatus,
        eligibilityStatus,
        score: clampedScore,
        matchedCriteria: matched,
        gaps,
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
        'All listed funding programs are prospective external opportunities tracked for strategic planning. Listing does NOT imply endorsement, partnership approval, or grant award by any government agency or technology provider.',
      results,
    };
  }

  listFundingApplications(): FundingApplicationRecord[] {
    return this.fundingApplications.map((a) => deepClone(a)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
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

    return { application: deepClone(record) };
  }

  decideFundingApplication(input: {
    applicationId: string;
    decision: 'approved_for_submission' | 'submitted' | 'awarded' | 'declined';
    reviewerEmail: string;
    notes?: string;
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

    return { application: deepClone(rec) };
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
    budgetLines: Array<{ category: string; allocatedUsd: number }>;
  }): FundingAwardBudgetRecord {
    const now = new Date().toISOString();
    const record: FundingAwardBudgetRecord = {
      id: crypto.randomUUID(),
      awardCode: makeReferenceCode('OPM-AWD'),
      applicationReference: input.applicationReference,
      opportunityCode: input.opportunityCode,
      fundingClassification: input.fundingClassification,
      awardedAmountUsd: Math.max(0, Number(input.awardedAmountUsd) || 0),
      receivedAmountUsd: Math.max(0, Number(input.receivedAmountUsd) || 0),
      expendedAmountUsd: 0,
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
      evidenceArtifacts: [],
      accomplishmentReports: [],
      complianceStatus: 'compliant',
      createdAt: now,
      updatedAt: now,
    };
    this.fundingAwards.push(record);
    return deepClone(record);
  }

  recordAwardExpenditure(input: {
    awardId: string;
    category: string;
    description: string;
    amountUsd: number;
    approvedBy: string;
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
    });
    rec.expendedAmountUsd = Number((rec.expendedAmountUsd + input.amountUsd).toFixed(2));
    const line = rec.budgetLines.find((l) => l.category.toLowerCase() === input.category.toLowerCase());
    if (line) {
      line.spentUsd = Number((line.spentUsd + input.amountUsd).toFixed(2));
    }
    rec.updatedAt = now;
    return { award: deepClone(rec) };
  }

  // Partnerships CRM
  listPartnerships(filters?: { publicOnly?: boolean }): PartnershipRecord[] {
    return this.partnerships
      .filter((p) => (!filters?.publicOnly ? true : p.verificationStatus !== 'inactive'))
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
      notes: input.notes,
      createdAt: now,
      updatedAt: now,
    };
    this.partnerships.push(record);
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
    if (notes !== undefined) rec.notes = notes;
    rec.updatedAt = new Date().toISOString();
    return deepClone(rec);
  }

  listApprovalRecords(): InnovationApprovalRecord[] {
    return this.approvalRecords.map((a) => deepClone(a)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // -------------------------------------------------------------------------
  // Executive Innovation & Funding Analytics
  // -------------------------------------------------------------------------
  getExecutiveAnalytics() {
    const fundingByClassification: Record<FundingClassification, number> = {
      proposed_funding: 0,
      applied_funding: 0,
      awarded_funding: 0,
      received_funding: 0,
      cloud_credits: 0,
      contractor_compensation: 0,
    };

    for (const app of this.fundingApplications) {
      if (app.fundingClassification === 'proposed_funding' || app.fundingClassification === 'applied_funding') {
        fundingByClassification[app.fundingClassification] += app.requestedAmountUsd;
      } else if (
        app.fundingClassification === 'cloud_credits' ||
        app.fundingClassification === 'contractor_compensation'
      ) {
        fundingByClassification[app.fundingClassification] += app.requestedAmountUsd;
      }
    }
    for (const award of this.fundingAwards) {
      if (award.fundingClassification === 'cloud_credits' || award.fundingClassification === 'contractor_compensation') {
        fundingByClassification[award.fundingClassification] += award.awardedAmountUsd;
      } else {
        fundingByClassification.awarded_funding += award.awardedAmountUsd;
        fundingByClassification.received_funding += award.receivedAmountUsd;
      }
    }

    const totalExpendedUsd = this.fundingAwards.reduce((sum, a) => sum + a.expendedAmountUsd, 0);

    return {
      programs: {
        total: this.programs.length,
        operational: this.programs.filter((p) => p.operationalStatus === 'operational').length,
        pilot: this.programs.filter((p) => p.operationalStatus === 'pilot').length,
        proposed: this.programs.filter((p) => p.operationalStatus === 'proposed').length,
      },
      businessEnablement: {
        totalAssessments: this.businessAssessments.length,
        averageReadinessScore:
          this.businessAssessments.length > 0
            ? Math.round(
                this.businessAssessments.reduce((s, b) => s + b.overallReadinessScore, 0) /
                  this.businessAssessments.length
              )
            : 0,
      },
      research: {
        totalProjects: this.researchProjects.length,
        activeProjects: this.researchProjects.filter((r) => r.status === 'active').length,
        totalExpenditureUsd: this.researchProjects.reduce((s, r) => s + r.expenditureUsd, 0),
      },
      academy: {
        totalCourses: this.academyCourses.length,
        totalEnrollments: this.academyEnrollments.length,
        certificatesIssued: this.academyEnrollments.filter((e) => Boolean(e.certificateCode)).length,
        openWorkshops: this.workshops.filter((w) => w.status === 'open').length,
        workshopRegistrations: this.workshopRegistrations.length,
      },
      community: {
        totalProjects: this.communityProjects.length,
        beneficiariesTarget: this.communityProjects.reduce((s, c) => s + c.beneficiariesTarget, 0),
        beneficiariesReached: this.communityProjects.reduce((s, c) => s + c.beneficiariesReached, 0),
      },
      responsibleAi: {
        registeredSystems: this.responsibleAiSystems.length,
        openIncidents: this.aiIncidents.filter((i) => i.status === 'open' || i.status === 'investigating').length,
        totalIncidents: this.aiIncidents.length,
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
          'Proposed, applied, awarded, received, cloud credits, and contractor compensation figures are strictly segregated. Zero unverified external awards are pre-populated.',
      },
      partnerships: {
        total: this.partnerships.length,
        verifiedActive: this.partnerships.filter((p) => p.verificationStatus === 'verified_active').length,
        prospectiveOrDiscussion: this.partnerships.filter(
          (p) => p.verificationStatus === 'prospective' || p.verificationStatus === 'in_discussion'
        ).length,
      },
      applications: {
        totalProgramApplications: this.programApplications.length,
        pendingReview: this.programApplications.filter((a) => a.status === 'submitted').length,
      },
    };
  }
}
