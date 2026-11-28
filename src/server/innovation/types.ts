import type { AdminRole } from '../db/types';

export type ProgramOperationalStatus = 'operational' | 'pilot' | 'proposed';

export interface InnovationProgramRecord {
  id: string;
  slug: string;
  code: string;
  name: string;
  division: string;
  operationalStatus: ProgramOperationalStatus;
  summary: string;
  targetAudience: string;
  eligibilityNotes: string;
  routePath: string;
  highlights: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ProgramApplicationRecord {
  id: string;
  referenceCode: string;
  userId?: string;
  programSlug: string;
  applicantName: string;
  applicantEmail: string;
  organizationName: string;
  applicantRole:
    | 'executive'
    | 'program_admin'
    | 'business_client'
    | 'researcher'
    | 'instructor'
    | 'student'
    | 'community_coordinator'
    | 'strategic_partner';
  country: string;
  projectSummary: string;
  objectives: string;
  status: 'submitted' | 'under_review' | 'approved' | 'waitlisted' | 'declined';
  reviewerEmail?: string;
  reviewNotes?: string;
  privacyConsent: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessAssessmentRecord {
  id: string;
  referenceCode: string;
  userId?: string;
  businessName: string;
  contactName: string;
  contactEmail: string;
  industry: string;
  companySize: string;
  digitalMaturityScore: number;
  dataReadinessScore: number;
  automationPotentialScore: number;
  overallReadinessScore: number;
  readinessTier: 'foundational' | 'developing' | 'operational' | 'advanced';
  operationalBottlenecks: string[];
  recommendedSolutions: Array<{
    title: string;
    category: string;
    priority: 'immediate' | 'near_term' | 'strategic';
    expectedOutcome: string;
  }>;
  implementationMilestones: Array<{
    phase: string;
    timeline: string;
    deliverable: string;
    status: 'planned' | 'in_progress' | 'completed';
  }>;
  impactMetrics: {
    estimatedHoursSavedMonthly: number;
    targetProcessAutomationPct: number;
    recommendedTrainingTrack: string;
  };
  status: 'assessed' | 'consultation_scheduled' | 'in_implementation' | 'completed';
  createdAt: string;
  updatedAt: string;
}

export type ResearchTrack =
  | 'multi_agent_systems'
  | 'philippine_language_ai'
  | 'conversational_intelligence'
  | 'knowledge_retrieval'
  | 'responsible_ai'
  | 'intelligent_document_processing'
  | 'enterprise_automation';

export interface ResearchProjectRecord {
  id: string;
  code: string;
  userId?: string;
  title: string;
  researchTrack: ResearchTrack;
  principalInvestigator: string;
  teamMembers: Array<{ name: string; role: string; affiliation: string }>;
  abstract: string;
  methodology: string;
  experiments: Array<{ id: string; name: string; status: 'planned' | 'running' | 'completed'; metricSummary: string }>;
  datasets: Array<{ name: string; license: string; sizeLabel: string; privacyReviewed: boolean }>;
  benchmarks: Array<{ benchmarkName: string; baselineScore: string; targetScore: string; currentStatus: string }>;
  milestones: Array<{ title: string; dueQuarter: string; status: 'planned' | 'in_progress' | 'completed' }>;
  expenditureUsd: number;
  publications: Array<{ title: string; venue: string; year: number; status: 'working_paper' | 'preprint' | 'peer_reviewed' }>;
  ipRecords: Array<{ title: string; type: 'copyright' | 'trade_secret' | 'patent_disclosure' | 'open_source'; status: string }>;
  commercializationPlan: string;
  status: 'proposed' | 'active' | 'peer_review' | 'published' | 'commercialized' | 'archived';
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AcademyLesson {
  id: string;
  title: string;
  durationMinutes: number;
  summary: string;
  keyTakeaways: string[];
}

export interface AcademyAssessmentQuestion {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
}

export interface AcademyCourseRecord {
  id: string;
  slug: string;
  code: string;
  title: string;
  level: 'foundations' | 'practitioner' | 'advanced' | 'executive';
  instructorName: string;
  instructorBio: string;
  durationHours: number;
  summary: string;
  lessons: AcademyLesson[];
  practicalExercises: Array<{ title: string; deliverable: string }>;
  assessmentQuestions: AcademyAssessmentQuestion[];
  passingScore: number;
  certificateIssuerType: 'ophireum_issued';
  operationalStatus: ProgramOperationalStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AcademyEnrollmentRecord {
  id: string;
  userId: string;
  studentEmail: string;
  studentName: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  completedLessonIds: string[];
  progressPercent: number;
  assessmentScore?: number;
  attendanceSessions: number;
  status: 'enrolled' | 'in_progress' | 'completed';
  certificateCode?: string;
  certificateIssuedAt?: string;
  certificateIssuerNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkshopRecord {
  id: string;
  slug: string;
  title: string;
  programSlug: string;
  instructorName: string;
  scheduledDate: string;
  timeLabel: string;
  format: 'online_live' | 'hybrid_clark' | 'in_person_clark';
  capacity: number;
  registeredCount: number;
  summary: string;
  status: 'open' | 'full' | 'completed' | 'cancelled';
  createdAt: string;
}

export interface WorkshopRegistrationRecord {
  id: string;
  workshopId: string;
  workshopTitle: string;
  userId?: string;
  attendeeName: string;
  attendeeEmail: string;
  organizationName: string;
  attendanceStatus: 'registered' | 'attended' | 'absent' | 'cancelled';
  createdAt: string;
}

export interface CommunityProjectRecord {
  id: string;
  code: string;
  userId?: string;
  organizationName: string;
  coordinatorName: string;
  coordinatorEmail: string;
  sector: string;
  location: string;
  needsAssessment: string;
  beneficiariesTarget: number;
  beneficiariesReached: number;
  volunteersAssigned: number;
  digitalLiteracySessions: number;
  resourcesAllocated: string[];
  feedbackSummary: string;
  socialImpactMetrics: {
    literacyCompletionRatePct: number;
    communityPartnersCount: number;
    accessibilityCompliant: boolean;
  };
  status: 'proposed' | 'active' | 'completed' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface ResponsibleAiSystemRecord {
  id: string;
  systemCode: string;
  name: string;
  ownerDivision: string;
  riskTier: 'low' | 'moderate' | 'high' | 'critical';
  humanOversightLevel: 'human_in_the_loop' | 'human_on_the_loop' | 'human_in_command';
  privacyStatus: string;
  modelEvaluationSummary: string;
  securityControls: string[];
  complianceEvidence: string[];
  transparencyPublic: boolean;
  status: 'active' | 'under_review' | 'suspended' | 'retired';
  createdAt: string;
  updatedAt: string;
}

export interface AiIncidentRecord {
  id: string;
  referenceCode: string;
  systemCode: string;
  reportedByUserId?: string;
  reportedByEmail: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  category: 'bias_fairness' | 'privacy_leak' | 'prompt_injection' | 'hallucination' | 'security' | 'availability' | 'other';
  description: string;
  correctiveAction: string;
  status: 'open' | 'investigating' | 'mitigated' | 'closed';
  createdAt: string;
  updatedAt: string;
}

export type FundingClassification =
  | 'proposed_funding'
  | 'applied_funding'
  | 'awarded_funding'
  | 'received_funding'
  | 'cloud_credits'
  | 'contractor_compensation';

export interface FundingOpportunityRecord {
  id: string;
  code: string;
  organizationName: string;
  programTitle: string;
  fundingType: 'grant' | 'cloud_credits' | 'research_grant' | 'accelerator_support' | 'co_investment' | 'contractor_compensation';
  partnershipVerificationStatus:
    | 'prospective_opportunity'
    | 'application_in_progress'
    | 'applied'
    | 'verified_awarded'
    | 'verified_partner';
  geographicalRestrictions: string;
  legalEntityRequirements: string;
  fundingLimitations: string;
  estimatedValueLabel: string;
  applicationDeadline: string;
  officialGuidelineUrl: string;
  sourceVerifiedAt: string;
  matchedProgramSlugs: string[];
  eligibilityRules: {
    requiresPhilippinesEntity: boolean;
    acceptsSoleProprietorship: boolean;
    requiresAcademicPartner: boolean;
    requiresPrototypeOrTraction: boolean;
    allowedSectors: string[];
  };
  createdAt: string;
  updatedAt: string;
}

export interface FundingApplicationRecord {
  id: string;
  referenceCode: string;
  opportunityCode: string;
  programSlug: string;
  fundingClassification: FundingClassification;
  requestedAmountUsd: number;
  technicalProposal: string;
  financialProposal: string;
  corporateDocuments: string[];
  eligibilityScore: number;
  eligibilityGaps: string[];
  internalApprovalStatus:
    | 'draft'
    | 'pending_human_approval'
    | 'approved_for_submission'
    | 'submitted'
    | 'awarded'
    | 'declined';
  submittedBy: string;
  approvedBy?: string;
  approvedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FundingAwardBudgetRecord {
  id: string;
  awardCode: string;
  applicationReference: string;
  opportunityCode: string;
  fundingClassification: FundingClassification;
  awardedAmountUsd: number;
  receivedAmountUsd: number;
  expendedAmountUsd: number;
  budgetLines: Array<{ category: string; allocatedUsd: number; spentUsd: number }>;
  expenditures: Array<{ id: string; date: string; category: string; description: string; amountUsd: number; approvedBy: string }>;
  milestones: Array<{ title: string; targetDate: string; status: 'pending' | 'verified' }>;
  evidenceArtifacts: string[];
  accomplishmentReports: Array<{ id: string; reportType: 'technical' | 'financial' | 'impact'; period: string; summary: string; submittedAt: string }>;
  complianceStatus: 'compliant' | 'review_required' | 'action_required';
  createdAt: string;
  updatedAt: string;
}

export interface PartnershipRecord {
  id: string;
  code: string;
  organizationName: string;
  partnerType: 'government' | 'academic' | 'industry' | 'nonprofit' | 'funding_agency' | 'cloud_provider';
  verificationStatus: 'prospective' | 'in_discussion' | 'mou_pending_approval' | 'verified_active' | 'inactive';
  contactName: string;
  contactEmail: string;
  focusAreas: string[];
  agreementApprovedBy?: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface CaseStudyRecord {
  id: string;
  slug: string;
  title: string;
  programSlug: string;
  sector: string;
  statusLabel: 'Operational Pilot' | 'Reference Architecture' | 'Internal Deployment';
  challenge: string;
  solution: string;
  measuredOutcome: string;
  methodologyNote: string;
}

export interface ImpactMetricRecord {
  id: string;
  programSlug: string;
  metricKey: string;
  metricLabel: string;
  valueNumeric: number;
  unit: string;
  periodLabel: string;
  verificationStatus: 'baseline' | 'target' | 'verified';
  recordedAt: string;
}

export type InnovationAgentCode =
  | 'I01' | 'I02' | 'I03' | 'I04' | 'I05' | 'I06'
  | 'I07' | 'I08' | 'I09' | 'I10' | 'I11' | 'I12'
  | 'I13' | 'I14' | 'I15' | 'I16' | 'I17' | 'I18';

export type InnovationAgentToolName =
  | 'search_innovation_programs'
  | 'search_funding_opportunities'
  | 'evaluate_funding_eligibility'
  | 'inspect_research_portfolio'
  | 'inspect_academy_catalog'
  | 'inspect_business_assessments'
  | 'inspect_community_impact'
  | 'inspect_responsible_ai_registry'
  | 'search_knowledge';

export interface InnovationAgentDefinition {
  code: InnovationAgentCode;
  name: string;
  domain: string;
  purpose: string;
  systemPrompt: string;
  allowedTools: InnovationAgentToolName[];
  requiresHumanApproval: boolean;
  allowedRoles: AdminRole[];
  defaultModel: string;
  outputSchemaName: string;
  requiredOutputKeys: string[];
  maxPromptChars: number;
}

export interface InnovationAgentExecutionRecord {
  id: string;
  agentCode: InnovationAgentCode;
  agentName: string;
  actor: string;
  actorRole: AdminRole;
  tenantScope: string;
  prompt: string;
  context?: Record<string, unknown>;
  actionHash: string;
  status: 'pending_approval' | 'approved' | 'rejected' | 'cancelled' | 'expired' | 'completed' | 'failed';
  requiresApproval: boolean;
  approvedBy?: string;
  approvalNote?: string;
  expiresAt?: string;
  outputText: string;
  structuredOutput?: {
    agentCode: InnovationAgentCode;
    schemaName: string;
    summary: string;
    findings: Record<string, unknown>;
    recommendedActions: string[];
    humanApprovalNotice: string;
  };
  toolCalls: Array<{
    tool: InnovationAgentToolName;
    inputSummary: string;
    outputSummary: string;
    executedAt: string;
  }>;
  citations: string[];
  modelUsed: string;
  tokenEstimate: number;
  latencyMs: number;
  createdAt: string;
  completedAt?: string;
  errorMessage?: string;
}
