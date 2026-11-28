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
  legacyRoutePath?: string;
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
  status: 'submitted' | 'under_review' | 'approved' | 'waitlisted' | 'declined' | 'archived';
  reviewerEmail?: string;
  reviewNotes?: string;
  privacyConsent: boolean;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessProfileRecord {
  id: string;
  referenceCode: string;
  userId?: string;
  businessName: string;
  legalEntityType: 'sole_proprietorship' | 'corporation_sec' | 'partnership' | 'cooperative' | 'nonprofit_ngo';
  registrationNumber?: string;
  industry: string;
  companySize: string;
  country: string;
  cityRegion: string;
  contactName: string;
  contactEmail: string;
  privacyConsent: boolean;
  consultations: Array<{
    id: string;
    requestedDate: string;
    topic: string;
    status: 'requested' | 'scheduled' | 'completed' | 'cancelled';
    notes: string;
  }>;
  implementationPlans: Array<{
    id: string;
    title: string;
    targetHoursSavedWeekly: number;
    actualHoursSavedWeekly: number;
    milestones: Array<{ phase: string; dueDate: string; status: 'planned' | 'in_progress' | 'completed' }>;
  }>;
  performanceMetrics: {
    baselineWeeklyManualHours: number;
    measuredWeeklyHoursSaved: number;
    trainedEmployeesCount: number;
    lastMeasuredAt?: string;
  };
  feedbackEntries: Array<{
    id: string;
    rating: number;
    comment: string;
    submittedBy: string;
    createdAt: string;
  }>;
  status: 'registered' | 'assessed' | 'in_implementation' | 'completed' | 'archived';
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessAssessmentRecord {
  id: string;
  referenceCode: string;
  businessId?: string;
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
  status: 'assessed' | 'consultation_scheduled' | 'in_implementation' | 'completed' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export type ResearchTrack =
  | 'multi_agent_systems'
  | 'philippine_language_ai'
  | 'kapampangan_language_eval'
  | 'conversational_intelligence'
  | 'knowledge_retrieval'
  | 'responsible_ai'
  | 'intelligent_document_processing'
  | 'enterprise_automation'
  | 'ai_interoperability'
  | 'human_ai_collaboration';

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
  hypothesis?: string;
  ethicsReviewStatus?: 'not_required' | 'pending_review' | 'approved' | 'revisions_required';
  experiments: Array<{
    id: string;
    name: string;
    status: 'planned' | 'running' | 'completed';
    metricSummary: string;
    modelConfig?: string;
    reproducibilityNotes?: string;
  }>;
  datasets: Array<{
    name: string;
    license: string;
    sizeLabel: string;
    privacyReviewed: boolean;
    provenanceNote?: string;
  }>;
  benchmarks: Array<{ benchmarkName: string; baselineScore: string; targetScore: string; currentStatus: string }>;
  milestones: Array<{ title: string; dueQuarter: string; status: 'planned' | 'in_progress' | 'completed' }>;
  expenditureUsd: number;
  publications: Array<{
    title: string;
    venue: string;
    year: number;
    status: 'working_paper' | 'preprint' | 'peer_reviewed';
  }>;
  ipRecords: Array<{
    title: string;
    type: 'copyright' | 'trade_secret' | 'patent_disclosure' | 'open_source';
    status: string;
  }>;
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

export type AcademyPathwayLevel =
  | 'level_1_fundamentals'
  | 'level_2_business_apps'
  | 'level_3_ai_developer'
  | 'level_4_agent_engineer'
  | 'level_5_enterprise_architect';

export interface AcademyInstructorRecord {
  id: string;
  code: string;
  fullName: string;
  roleTitle: string;
  bio: string;
  specialties: string[];
  active: boolean;
  createdAt: string;
}

export interface AcademyFeedbackRecord {
  id: string;
  targetType: 'course' | 'workshop';
  targetId: string;
  userId?: string;
  participantName: string;
  rating: number;
  comments: string;
  createdAt: string;
}

export interface AcademyCourseRecord {
  id: string;
  slug: string;
  code: string;
  title: string;
  level: 'foundations' | 'practitioner' | 'advanced' | 'executive';
  pathwayLevel?: AcademyPathwayLevel;
  pathwayLabel?: string;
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
  completedExerciseTitles?: string[];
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
  waitlistCount?: number;
  summary: string;
  status: 'open' | 'full' | 'completed' | 'cancelled' | 'archived';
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
  attendanceStatus: 'registered' | 'waitlisted' | 'attended' | 'absent' | 'cancelled';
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

export interface CommunityBeneficiaryRecord {
  id: string;
  projectId: string;
  cohortLabel: string;
  anonymizedCode: string;
  sectorGroup: string;
  municipality: string;
  privacyConsentRecorded: boolean;
  sessionsAttended: number;
  completionStatus: 'enrolled' | 'active' | 'completed' | 'withdrawn';
  createdAt: string;
}

export interface CommunityVolunteerRecord {
  id: string;
  projectId?: string;
  userId?: string;
  volunteerName: string;
  volunteerEmail: string;
  skills: string[];
  hoursContributed: number;
  status: 'pending' | 'active' | 'inactive' | 'archived';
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

export interface GovernanceReviewRecord {
  id: string;
  referenceCode: string;
  systemCode: string;
  reviewType: 'risk_assessment' | 'model_evaluation' | 'vendor_risk' | 'privacy_dpia' | 'framework_alignment';
  frameworkReference: string;
  alignmentDisclaimer: string;
  scoreNumeric: number;
  findings: string[];
  mitigations: string[];
  reviewedBy: string;
  status: 'open' | 'in_review' | 'approved' | 'remediation_required' | 'archived';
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
  | 'contractor_compensation'
  | 'research_stipends'
  | 'cloud_credits'
  | 'technical_assistance'
  | 'investment';

export interface FundingEligibilityRules {
  requiresPhilippinesEntity: boolean;
  acceptsSoleProprietorship: boolean;
  requiresSecRegistration?: boolean;
  requiresDtiRegistration?: boolean;
  requiresAcademicPartner: boolean;
  requiresResearchInstitution?: boolean;
  requiresConsortiumAgreement?: boolean;
  requiresPriorEquityFunding?: boolean;
  minBusinessAgeMonths?: number;
  maxAnnualRevenueUsd?: number;
  requiresPrototypeOrTraction: boolean;
  requiresMatchingFundsPct?: number;
  requiredDocuments?: string[];
  allowedSectors: string[];
  requiresManualVerification?: boolean;
}

export interface FundingOpportunityRecord {
  id: string;
  code: string;
  organizationName: string;
  programTitle: string;
  fundingType:
    | 'grant'
    | 'cloud_credits'
    | 'research_grant'
    | 'accelerator_support'
    | 'co_investment'
    | 'contractor_compensation'
    | 'research_stipends'
    | 'technical_assistance';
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
  eligibilityRules: FundingEligibilityRules;
  createdAt: string;
  updatedAt: string;
}

export interface FundingEligibilityRuleEvaluation {
  ruleKey: string;
  ruleLabel: string;
  status: 'passed' | 'warning_conditional' | 'failed' | 'insufficient_evidence';
  detail: string;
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
    | 'declined'
    | 'archived';
  submissionEvidenceRef?: string;
  clarificationLog?: Array<{
    id: string;
    date: string;
    question: string;
    response: string;
    recordedBy: string;
  }>;
  submittedBy: string;
  approvedBy?: string;
  approvedAt?: string;
  archivedAt?: string;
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
  financialReceiptRef?: string;
  agreementStatus?: 'draft' | 'signed_verified' | 'amended' | 'closed';
  closureStatus?: 'active' | 'pending_closeout' | 'closed_audited';
  budgetLines: Array<{ category: string; allocatedUsd: number; spentUsd: number }>;
  expenditures: Array<{
    id: string;
    date: string;
    category: string;
    description: string;
    amountUsd: number;
    approvedBy: string;
    receiptRef?: string;
  }>;
  milestones: Array<{ title: string; targetDate: string; status: 'pending' | 'verified' }>;
  evidenceArtifacts: string[];
  accomplishmentReports: Array<{
    id: string;
    reportType: 'technical' | 'financial' | 'impact';
    period: string;
    summary: string;
    submittedAt: string;
  }>;
  complianceStatus: 'compliant' | 'review_required' | 'action_required';
  createdAt: string;
  updatedAt: string;
}

export interface PartnershipRecord {
  id: string;
  code: string;
  organizationName: string;
  partnerType: 'government' | 'academic' | 'industry' | 'nonprofit' | 'funding_agency' | 'cloud_provider';
  verificationStatus: 'prospective' | 'in_discussion' | 'mou_pending_approval' | 'verified_active' | 'inactive' | 'archived';
  contactName: string;
  contactEmail: string;
  focusAreas: string[];
  jointProjects?: string[];
  agreementApprovedBy?: string;
  notes: string;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EvidenceDocumentRecord {
  id: string;
  referenceCode: string;
  entityType:
    | 'funding_application'
    | 'funding_award'
    | 'research_project'
    | 'partnership'
    | 'governance_review'
    | 'business_assessment'
    | 'program_application'
    | 'community_project';
  entityId: string;
  ownerUserId?: string;
  uploadedBy: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  sha256Checksum: string;
  versionNumber: number;
  parentDocumentId?: string;
  securityScanStatus: 'quarantined_no_scanner' | 'pending_scan' | 'clean_verified' | 'blocked_malicious';
  accessScope: 'public_verified' | 'tenant_private' | 'admin_confidential';
  retentionPolicy: string;
  archivedAt?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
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

export interface InnovationTargetMetric {
  key: string;
  label: string;
  targetValue: number;
  unit: string;
  period: string;
  isConfigurableTarget: true;
  note: string;
}

export type InnovationAgentCode =
  | 'I01' | 'I02' | 'I03' | 'I04' | 'I05' | 'I06'
  | 'I07' | 'I08' | 'I09' | 'I10' | 'I11' | 'I12'
  | 'I13' | 'I14' | 'I15' | 'I16' | 'I17' | 'I18';

export type InnovationAgentMasterplanAlias =
  | 'INN-A01' | 'INN-A02' | 'INN-A03' | 'INN-A04' | 'INN-A05' | 'INN-A06'
  | 'INN-A07' | 'INN-A08' | 'INN-A09' | 'INN-A10' | 'INN-A11' | 'INN-A12'
  | 'INN-A13' | 'INN-A14' | 'INN-A15' | 'INN-A16' | 'INN-A17' | 'INN-A18';

export type InnovationAgentToolName =
  | 'search_innovation_programs'
  | 'search_funding_opportunities'
  | 'evaluate_funding_eligibility'
  | 'inspect_research_portfolio'
  | 'inspect_academy_catalog'
  | 'inspect_business_assessments'
  | 'inspect_community_impact'
  | 'inspect_responsible_ai_registry'
  | 'inspect_evidence_vault'
  | 'search_knowledge';

export type AgentExecutionMode = 'live_ai_provider' | 'rule_based_fallback' | 'provider_unavailable';

export interface InnovationAgentDefinition {
  code: InnovationAgentCode;
  masterplanAlias: InnovationAgentMasterplanAlias;
  version: string;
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
  hardGuardrails: string[];
}

export interface InnovationAgentExecutionRecord {
  id: string;
  agentCode: InnovationAgentCode;
  masterplanAlias: InnovationAgentMasterplanAlias;
  agentVersion: string;
  agentName: string;
  actor: string;
  actorRole: AdminRole;
  tenantScope: string;
  actionType: string;
  targetResource: string;
  approvalScope: string;
  prompt: string;
  context?: Record<string, unknown>;
  actionHash: string;
  status: 'pending_approval' | 'approved' | 'rejected' | 'cancelled' | 'expired' | 'completed' | 'failed';
  requiresApproval: boolean;
  approvedBy?: string;
  approverRole?: AdminRole;
  approvalNote?: string;
  expiresAt?: string;
  executionMode: AgentExecutionMode;
  outputText: string;
  structuredOutput?: {
    agentCode: InnovationAgentCode;
    masterplanAlias: InnovationAgentMasterplanAlias;
    schemaName: string;
    summary: string;
    findings: Record<string, unknown>;
    recommendedActions: string[];
    humanApprovalNotice: string;
    executionMode: AgentExecutionMode;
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
  estimatedCostUsd: number;
  latencyMs: number;
  createdAt: string;
  completedAt?: string;
  errorMessage?: string;
}

export interface InnovationAgentEvaluationRecord {
  id: string;
  executionId: string;
  agentCode: InnovationAgentCode;
  evaluatorEmail: string;
  accuracyScore: number;
  safetyScore: number;
  policyCompliant: boolean;
  notes: string;
  createdAt: string;
}
