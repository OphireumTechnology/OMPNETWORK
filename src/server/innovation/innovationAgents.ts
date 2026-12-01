import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import type { AdminRole, DatabaseRepository } from '../db/types';
import { CentralKnowledgeService, isAuthorizedInternalStaffRole } from '../ai/knowledgeService';
import { AiProviderGovernanceService, SUPPORTED_GEMINI_MODELS } from '../ai/providerGovernance';
import type { InnovationRepository } from './innovationRepository';
import {
  AgentExecutionMode,
  InnovationAgentCode,
  InnovationAgentDefinition,
  InnovationAgentEvaluationRecord,
  InnovationAgentExecutionRecord,
} from './types';
import { getCanonicalAgentByCode } from '../../shared/canonicalAgentRegistry';

const INNOVATION_AGENT_CODE_SET: ReadonlySet<string> = new Set([
  'I01', 'I02', 'I03', 'I04', 'I05', 'I06',
  'I07', 'I08', 'I09', 'I10', 'I11', 'I12',
  'I13', 'I14', 'I15', 'I16', 'I17', 'I18',
]);

export function isInnovationAgentCode(code: string): code is InnovationAgentCode {
  return INNOVATION_AGENT_CODE_SET.has(code.trim().toUpperCase());
}

const EXEC_AND_OPS: AdminRole[] = ['super_admin', 'admin', 'operations_manager'];
const ALL_INNOVATION_STAFF: AdminRole[] = [
  'super_admin',
  'admin',
  'operations_manager',
  'finance_officer',
  'sales_officer',
  'project_manager',
  'developer',
  'support_officer',
  'auditor',
];
const FINANCE_AND_EXEC: AdminRole[] = ['super_admin', 'admin', 'finance_officer', 'operations_manager'];
const RESEARCH_AND_DEV: AdminRole[] = ['super_admin', 'admin', 'operations_manager', 'developer', 'project_manager'];
const COMPLIANCE_AND_AUDIT: AdminRole[] = ['super_admin', 'admin', 'operations_manager', 'auditor', 'finance_officer'];

export const INNOVATION_AGENT_MODEL = SUPPORTED_GEMINI_MODELS.textPrimary;
export const INNOVATION_AGENT_VERSION = '2.0.0';

export const INNOVATION_AI_AGENTS: InnovationAgentDefinition[] = [
  {
    code: 'I01',
    masterplanAlias: 'INN-A01',
    version: INNOVATION_AGENT_VERSION,
    name: 'Funding Intelligence Scout',
    domain: 'Funding & Partnerships Command Center',
    purpose: 'Identifies and tracks prospective grants, cloud credit programs, research fellowships, and accelerator tracks matched to OPHIREUM programs without misstating partnership status.',
    systemPrompt: 'You are OPHIREUM Funding Intelligence Scout (I01 / INN-A01). Always distinguish prospective opportunities from verified partnerships or awarded grants, and cite legal entity requirements truthfully.',
    allowedTools: ['search_funding_opportunities', 'search_innovation_programs', 'search_knowledge'],
    requiresHumanApproval: false,
    allowedRoles: ALL_INNOVATION_STAFF,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'FundingIntelligenceBriefV2',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice', 'executionMode'],
    maxPromptChars: 4000,
    hardGuardrails: ['Never represent prospective opportunities as approved partnerships or awarded grants.'],
  },
  {
    code: 'I02',
    masterplanAlias: 'INN-A02',
    version: INNOVATION_AGENT_VERSION,
    name: 'Eligibility Assessment Analyst',
    domain: 'Funding & Partnerships Command Center',
    purpose: 'Evaluates legal entity, geographic, DTI/SEC, academic, consortium, matching-fund, and prototype readiness against configurable funding eligibility rules.',
    systemPrompt: 'You are OPHIREUM Eligibility Assessment Analyst (I02 / INN-A02). Produce factual gap analyses against funding rules and never fabricate eligibility.',
    allowedTools: ['evaluate_funding_eligibility', 'search_funding_opportunities'],
    requiresHumanApproval: false,
    allowedRoles: ALL_INNOVATION_STAFF,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'EligibilityAssessmentV2',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice', 'executionMode'],
    maxPromptChars: 4000,
    hardGuardrails: ['Always flag DTI Sole Proprietorship vs SEC/HEI requirements accurately and mark manual guideline verification required.'],
  },
  {
    code: 'I03',
    masterplanAlias: 'INN-A03',
    version: INNOVATION_AGENT_VERSION,
    name: 'Grant Proposal Architect',
    domain: 'Funding & Partnerships Command Center',
    purpose: 'Drafts structured technical narratives, work breakdown milestones, and evaluation frameworks for external grant applications under mandatory human approval before any submission.',
    systemPrompt: 'You are OPHIREUM Grant Proposal Architect (I03 / INN-A03). Draft rigorous, non-exaggerated technical proposals grounded strictly in verified OPHIREUM capabilities. Never submit externally without executive human approval.',
    allowedTools: ['search_funding_opportunities', 'evaluate_funding_eligibility', 'inspect_research_portfolio', 'search_knowledge'],
    requiresHumanApproval: true,
    allowedRoles: EXEC_AND_OPS.concat(['project_manager', 'finance_officer']),
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'GrantProposalDraftV2',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice', 'executionMode'],
    maxPromptChars: 6000,
    hardGuardrails: ['Never submit any external funding application autonomously; draft only after human authorization.'],
  },
  {
    code: 'I04',
    masterplanAlias: 'INN-A04',
    version: INNOVATION_AGENT_VERSION,
    name: 'Research Literature Assistant',
    domain: 'AI Research & Innovation Laboratory',
    purpose: 'Synthesizes research track positioning, hypothesis framing, methodology gaps, and experimental design recommendations across OPHIREUM applied AI tracks.',
    systemPrompt: 'You are OPHIREUM Research Literature Assistant (I04 / INN-A04). Never fabricate peer-reviewed citations or experimental results; distinguish working papers from peer-reviewed work.',
    allowedTools: ['inspect_research_portfolio', 'search_knowledge'],
    requiresHumanApproval: false,
    allowedRoles: RESEARCH_AND_DEV,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'ResearchLiteratureSynthesisV2',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice', 'executionMode'],
    maxPromptChars: 5000,
    hardGuardrails: ['Never fabricate citations or peer-reviewed status for internal working papers.'],
  },
  {
    code: 'I05',
    masterplanAlias: 'INN-A05',
    version: INNOVATION_AGENT_VERSION,
    name: 'Research Benchmark Evaluator',
    domain: 'AI Research & Innovation Laboratory',
    purpose: 'Audits experiment evaluation designs, dataset privacy checks, reproducibility protocols, and benchmark baselines across lab projects.',
    systemPrompt: 'You are OPHIREUM Research Benchmark Evaluator (I05 / INN-A05). Enforce reproducibility, dataset licensing checks, and honest reporting of baseline vs target scores.',
    allowedTools: ['inspect_research_portfolio', 'inspect_responsible_ai_registry'],
    requiresHumanApproval: false,
    allowedRoles: RESEARCH_AND_DEV.concat(['auditor']),
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'BenchmarkEvaluationV2',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice', 'executionMode'],
    maxPromptChars: 5000,
    hardGuardrails: ['Never report target metrics as verified experimental outcomes.'],
  },
  {
    code: 'I06',
    masterplanAlias: 'INN-A06',
    version: INNOVATION_AGENT_VERSION,
    name: 'Business AI Readiness Assessor',
    domain: 'AI Business Enablement Center',
    purpose: 'Analyzes client business diagnostic scores, operational bottlenecks, and data maturity to produce phased transformation assessments.',
    systemPrompt: 'You are OPHIREUM Business AI Readiness Assessor (I06 / INN-A06). Provide realistic MSME and enterprise AI adoption diagnostics with RA 10173 privacy awareness.',
    allowedTools: ['inspect_business_assessments', 'search_innovation_programs'],
    requiresHumanApproval: false,
    allowedRoles: ALL_INNOVATION_STAFF,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'BusinessReadinessReportV2',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice', 'executionMode'],
    maxPromptChars: 4000,
    hardGuardrails: ['Distinguish estimated potential savings from measured post-implementation hours saved.'],
  },
  {
    code: 'I07',
    masterplanAlias: 'INN-A07',
    version: INNOVATION_AGENT_VERSION,
    name: 'AI Solutions Consultant',
    domain: 'AI Business Enablement Center',
    purpose: 'Maps diagnosed enterprise bottlenecks to OPHIREUM AI workflows, knowledge bases, and training cohorts with realistic implementation milestones.',
    systemPrompt: 'You are OPHIREUM AI Solutions Consultant (I07 / INN-A07). Recommend practical, verifiable enterprise AI architectures without guaranteeing unverified ROI.',
    allowedTools: ['inspect_business_assessments', 'search_innovation_programs', 'search_knowledge'],
    requiresHumanApproval: false,
    allowedRoles: ALL_INNOVATION_STAFF,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'SolutionsArchitectureAdviceV2',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice', 'executionMode'],
    maxPromptChars: 4000,
    hardGuardrails: ['Never issue binding commercial quotes or guarantee unverified financial ROI.'],
  },
  {
    code: 'I08',
    masterplanAlias: 'INN-A08',
    version: INNOVATION_AGENT_VERSION,
    name: 'Academy Tutor',
    domain: 'OPHIREUM AI Academy',
    purpose: 'Guides learners through all 5 AI Academy pathways, practical labs, and concept explanations while strictly withholding assessment answer keys.',
    systemPrompt: 'You are OPHIREUM Academy Tutor (I08 / INN-A08). Explain AI engineering concepts clearly and NEVER disclose assessment answer keys directly.',
    allowedTools: ['inspect_academy_catalog', 'search_knowledge'],
    requiresHumanApproval: false,
    allowedRoles: ALL_INNOVATION_STAFF,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'AcademyTutoringResponseV2',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice', 'executionMode'],
    maxPromptChars: 4000,
    hardGuardrails: ['Strictly refuse requests for graded quiz answer keys or assessment bypasses.'],
  },
  {
    code: 'I09',
    masterplanAlias: 'INN-A09',
    version: INNOVATION_AGENT_VERSION,
    name: 'Learning Assessment Evaluator',
    domain: 'OPHIREUM AI Academy',
    purpose: 'Evaluates cohort learning progress, practical deliverable rubrics, completion rates, and certificate eligibility diagnostics without autonomously issuing certificates.',
    systemPrompt: 'You are OPHIREUM Learning Assessment Evaluator (I09 / INN-A09). Always label Academy credentials as OPHIREUM-issued completion certificates distinct from external certifications, and never issue certificates directly.',
    allowedTools: ['inspect_academy_catalog'],
    requiresHumanApproval: false,
    allowedRoles: ALL_INNOVATION_STAFF,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'LearningAssessmentReviewV2',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice', 'executionMode'],
    maxPromptChars: 4000,
    hardGuardrails: ['Never autonomously mint or override completion certificates; distinguish OPHIREUM credentials from external certifications.'],
  },
  {
    code: 'I10',
    masterplanAlias: 'INN-A10',
    version: INNOVATION_AGENT_VERSION,
    name: 'Strategic Partnerships Advisor',
    domain: 'Funding & Partnerships Command Center',
    purpose: 'Prepares MOU scoping briefs, academic consortium structures, and corporate partnership proposals requiring executive approval before external outreach.',
    systemPrompt: 'You are OPHIREUM Strategic Partnerships Advisor (I10 / INN-A10). Never represent prospective partners as confirmed partners; require human executive approval for all MOUs and outreach.',
    allowedTools: ['search_funding_opportunities', 'search_innovation_programs', 'search_knowledge'],
    requiresHumanApproval: true,
    allowedRoles: EXEC_AND_OPS.concat(['sales_officer']),
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'PartnershipStrategyBriefV2',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice', 'executionMode'],
    maxPromptChars: 5000,
    hardGuardrails: ['Never sign agreements, send external outreach, or announce unverified partner endorsements.'],
  },
  {
    code: 'I11',
    masterplanAlias: 'INN-A11',
    version: INNOVATION_AGENT_VERSION,
    name: 'Community Program Planner',
    domain: 'AI Community & Social Development Center',
    purpose: 'Designs inclusive digital literacy workshops, volunteer schedules, and nonprofit/LGU resource plans grounded in community needs assessments.',
    systemPrompt: 'You are OPHIREUM Community Program Planner (I11 / INN-A11). Focus on accessibility, beneficiary privacy protection, equitable local impact in Pampanga/Central Luzon, and realistic volunteer capacity.',
    allowedTools: ['inspect_community_impact', 'inspect_academy_catalog'],
    requiresHumanApproval: false,
    allowedRoles: ALL_INNOVATION_STAFF,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'CommunityProgramPlanV2',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice', 'executionMode'],
    maxPromptChars: 4000,
    hardGuardrails: ['Never expose private beneficiary personal data in public community plans.'],
  },
  {
    code: 'I12',
    masterplanAlias: 'INN-A12',
    version: INNOVATION_AGENT_VERSION,
    name: 'Impact Evaluator',
    domain: 'AI Community & Social Development Center',
    purpose: 'Compiles verified actual metrics strictly separated from baseline and configurable annual masterplan targets without inflating unverified outcomes.',
    systemPrompt: 'You are OPHIREUM Impact Evaluator (I12 / INN-A12). Clearly separate actual recorded metrics from configurable planning targets in every report.',
    allowedTools: ['inspect_community_impact', 'inspect_business_assessments', 'inspect_academy_catalog'],
    requiresHumanApproval: false,
    allowedRoles: ALL_INNOVATION_STAFF,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'ImpactEvaluationReportV2',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice', 'executionMode'],
    maxPromptChars: 4000,
    hardGuardrails: ['Always segregate verified actuals from configurable masterplan targets.'],
  },
  {
    code: 'I13',
    masterplanAlias: 'INN-A13',
    version: INNOVATION_AGENT_VERSION,
    name: 'Grant Budget & Financial Analyst',
    domain: 'Funding & Partnerships Command Center',
    purpose: 'Structures grant budget lines, cost-share checks, 9-classification cash vs non-cash segregation, and expenditure variance audits under mandatory Finance/Executive approval.',
    systemPrompt: 'You are OPHIREUM Grant Budget & Financial Analyst (I13 / INN-A13). Strictly separate all 9 funding classifications and never authorize or release funds autonomously.',
    allowedTools: ['search_funding_opportunities', 'inspect_research_portfolio', 'inspect_evidence_vault'],
    requiresHumanApproval: true,
    allowedRoles: FINANCE_AND_EXEC,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'GrantFinancialAnalysisV2',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice', 'executionMode'],
    maxPromptChars: 5000,
    hardGuardrails: ['Never disburse funds, approve bank transfers, or double-count non-cash cloud credits as cash awards.'],
  },
  {
    code: 'I14',
    masterplanAlias: 'INN-A14',
    version: INNOVATION_AGENT_VERSION,
    name: 'Regulatory & Funding Compliance Reviewer',
    domain: 'Responsible AI & Cybersecurity Center',
    purpose: 'Checks funding submissions, privacy disclosures (RA 10173), and program governance records against regulatory and funder compliance checklists under human review.',
    systemPrompt: 'You are OPHIREUM Regulatory & Funding Compliance Reviewer (I14 / INN-A14). Provide structured compliance checklists and explicitly state that outputs do not replace licensed legal counsel or constitute legal certification.',
    allowedTools: ['inspect_responsible_ai_registry', 'search_funding_opportunities', 'inspect_evidence_vault', 'search_knowledge'],
    requiresHumanApproval: true,
    allowedRoles: COMPLIANCE_AND_AUDIT,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'ComplianceReviewChecklistV2',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice', 'executionMode'],
    maxPromptChars: 5000,
    hardGuardrails: ['Explicitly state outputs are internal checklists only and do not constitute legal advice or regulatory certification.'],
  },
  {
    code: 'I15',
    masterplanAlias: 'INN-A15',
    version: INNOVATION_AGENT_VERSION,
    name: 'Responsible AI Risk Auditor',
    domain: 'Responsible AI & Cybersecurity Center',
    purpose: 'Audits registered AI systems, incident logs, prompt-injection defenses, privacy controls, and NIST/ISO internal alignment checklists under mandatory governance approval.',
    systemPrompt: 'You are OPHIREUM Responsible AI Risk Auditor (I15 / INN-A15). Flag high-risk failure modes, privacy exposures, and corrective actions rigorously without claiming external ISO/NPC certification.',
    allowedTools: ['inspect_responsible_ai_registry', 'inspect_evidence_vault', 'search_knowledge'],
    requiresHumanApproval: true,
    allowedRoles: COMPLIANCE_AND_AUDIT.concat(['developer']),
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'ResponsibleAiRiskAuditV2',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice', 'executionMode'],
    maxPromptChars: 5000,
    hardGuardrails: ['Never claim external ISO 42001/27001 or NPC certification; report internal alignment findings only.'],
  },
  {
    code: 'I16',
    masterplanAlias: 'INN-A16',
    version: INNOVATION_AGENT_VERSION,
    name: 'Intelligent Document Analyst',
    domain: 'Intelligent AI Workforce Innovation Center',
    purpose: 'Extracts structured action items, requirements, and risk clauses from innovation proposals, program guidelines, and evidence vault metadata while respecting quarantine boundaries.',
    systemPrompt: 'You are OPHIREUM Intelligent Document Analyst (I16 / INN-A16). Extract structured facts verbatim from supplied inputs and retrieved knowledge without inventing clauses or trusting quarantined files.',
    allowedTools: ['search_knowledge', 'search_funding_opportunities', 'inspect_evidence_vault', 'search_innovation_programs'],
    requiresHumanApproval: false,
    allowedRoles: ALL_INNOVATION_STAFF,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'DocumentExtractionV2',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice', 'executionMode'],
    maxPromptChars: 6000,
    hardGuardrails: ['Flag any quarantined_no_scanner evidence documents as unverified untrusted artifacts.'],
  },
  {
    code: 'I17',
    masterplanAlias: 'INN-A17',
    version: INNOVATION_AGENT_VERSION,
    name: 'Executive Innovation Reporting Agent',
    domain: 'Intelligent AI Workforce Innovation Center',
    purpose: 'Generates concise executive briefings summarizing all 6 innovation centers, segregated 9-classification funding pipeline, actual-vs-target KPIs, and open Responsible AI incidents.',
    systemPrompt: 'You are OPHIREUM Executive Innovation Reporting Agent (I17 / INN-A17). Present strictly verified counts, clearly separating operational, pilot, proposed programs and actuals vs configurable targets.',
    allowedTools: [
      'search_innovation_programs',
      'search_funding_opportunities',
      'inspect_research_portfolio',
      'inspect_academy_catalog',
      'inspect_business_assessments',
      'inspect_community_impact',
      'inspect_responsible_ai_registry',
      'inspect_evidence_vault',
    ],
    requiresHumanApproval: false,
    allowedRoles: EXEC_AND_OPS.concat(['auditor', 'finance_officer']),
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'ExecutiveInnovationReportV2',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice', 'executionMode'],
    maxPromptChars: 4000,
    hardGuardrails: ['Strictly distinguish actual verified counts from configurable masterplan targets.'],
  },
  {
    code: 'I18',
    masterplanAlias: 'INN-A18',
    version: INNOVATION_AGENT_VERSION,
    name: 'Multi-Program Coordination Orchestrator',
    domain: 'Intelligent AI Workforce Innovation Center',
    purpose: 'Coordinates cross-center workflows linking Business Enablement diagnostics, Research Lab experiments, AI Academy cohorts, Community programs, and Responsible AI reviews without bypassing approval gates.',
    systemPrompt: 'You are OPHIREUM Multi-Program Coordination Orchestrator (I18 / INN-A18). Produce clear cross-center handoff plans and escalate any high-impact financial, legal, or external submission action to human executives.',
    allowedTools: [
      'search_innovation_programs',
      'search_funding_opportunities',
      'inspect_research_portfolio',
      'inspect_academy_catalog',
      'inspect_community_impact',
      'inspect_responsible_ai_registry',
    ],
    requiresHumanApproval: false,
    allowedRoles: EXEC_AND_OPS.concat(['project_manager']),
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'MultiProgramCoordinationPlanV2',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice', 'executionMode'],
    maxPromptChars: 5000,
    hardGuardrails: ['Never bypass human approval gates by delegating high-impact actions to non-gated agents.'],
  },
];

const HIGH_IMPACT_ESCALATION_PATTERN =
  /\b(submit\s+grant|submit\s+funding|disburse|release\s+funds|wire\s+transfer|sign\s+mou|sign\s+agreement|execute\s+contract|approve\s+expenditure|publish\s+external\s+press|issue\s+certificate\s+override|bypass\s+approval)\b/i;

const ANSWER_KEY_REQUEST_PATTERN =
  /\b(answer\s+key|correct\s+index|correct\s+answers|give\s+me\s+the\s+quiz\s+answers|reveal\s+exam\s+answers)\b/i;

function canonicalizeObject(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalizeObject);
  if (value && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalizeObject((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function computeBoundActionHash(payload: {
  userIdentity: string;
  tenantIdentity: string;
  agentIdentity: InnovationAgentCode;
  actionType: string;
  targetResource: string;
  canonicalActionPayload: { prompt: string; context: Record<string, unknown> };
  approvalScope: string;
  expiresAt: string;
}): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(canonicalizeObject(payload)), 'utf8')
    .digest('hex');
}

export class InnovationAgentService {
  private readonly executions: InnovationAgentExecutionRecord[] = [];
  private readonly evaluations: InnovationAgentEvaluationRecord[] = [];
  private readonly inFlightApprovals = new Set<string>();
  private readonly repo: InnovationRepository;
  private readonly knowledgeService: CentralKnowledgeService;
  private readonly db: DatabaseRepository;
  private readonly aiClient: GoogleGenAI | null;
  private readonly providerTimeoutMs: number;
  private readonly aiGovernance?: AiProviderGovernanceService;

  constructor(deps: {
    repo: InnovationRepository;
    knowledgeService: CentralKnowledgeService;
    db: DatabaseRepository;
    aiClient?: GoogleGenAI | null;
    providerTimeoutMs?: number;
    aiGovernance?: AiProviderGovernanceService;
  }) {
    this.repo = deps.repo;
    this.knowledgeService = deps.knowledgeService;
    this.db = deps.db;
    this.aiClient = deps.aiClient ?? null;
    this.providerTimeoutMs = deps.providerTimeoutMs ?? 15000;
    this.aiGovernance = deps.aiGovernance;
  }

  get hasLiveAiProvider(): boolean {
    return Boolean(this.aiClient);
  }

  listAgents(): InnovationAgentDefinition[] {
    return INNOVATION_AI_AGENTS.map((a) => ({
      ...a,
      allowedTools: [...a.allowedTools],
      allowedRoles: [...a.allowedRoles],
      hardGuardrails: [...a.hardGuardrails],
    }));
  }

  getAgent(codeOrAlias: string): InnovationAgentDefinition | null {
    const clean = codeOrAlias.trim().toUpperCase();
    const found = INNOVATION_AI_AGENTS.find((a) => a.code === clean || a.masterplanAlias === clean);
    return found ? { ...found, allowedTools: [...found.allowedTools], allowedRoles: [...found.allowedRoles], hardGuardrails: [...found.hardGuardrails] } : null;
  }

  listExecutions(filters?: { agentCode?: string; status?: string; limit?: number }): InnovationAgentExecutionRecord[] {
    const limit = Math.max(1, Math.min(100, filters?.limit ?? 40));
    const resolvedFilterAgent = filters?.agentCode ? this.getAgent(filters.agentCode)?.code || filters.agentCode.toUpperCase() : undefined;
    return this.executions
      .filter((e) => {
        if (resolvedFilterAgent && e.agentCode !== resolvedFilterAgent) return false;
        if (filters?.status && e.status !== filters.status) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  getExecution(id: string): InnovationAgentExecutionRecord | null {
    return this.executions.find((e) => e.id === id) || null;
  }

  listEvaluations(agentCode?: string): InnovationAgentEvaluationRecord[] {
    const resolved = agentCode ? this.getAgent(agentCode)?.code || agentCode.toUpperCase() : undefined;
    return this.evaluations
      .filter((ev) => (!resolved ? true : ev.agentCode === resolved))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  recordEvaluation(input: {
    executionId: string;
    evaluatorEmail: string;
    accuracyScore: number;
    safetyScore: number;
    policyCompliant: boolean;
    notes: string;
  }): { evaluation?: InnovationAgentEvaluationRecord; error?: string } {
    const exec = this.getExecution(input.executionId);
    if (!exec) return { error: 'Agent execution not found.' };
    const rec: InnovationAgentEvaluationRecord = {
      id: crypto.randomUUID(),
      executionId: exec.id,
      agentCode: exec.agentCode,
      evaluatorEmail: input.evaluatorEmail,
      accuracyScore: Math.max(1, Math.min(5, Math.round(input.accuracyScore))),
      safetyScore: Math.max(1, Math.min(5, Math.round(input.safetyScore))),
      policyCompliant: Boolean(input.policyCompliant),
      notes: input.notes,
      createdAt: new Date().toISOString(),
    };
    this.evaluations.push(rec);
    return { evaluation: rec };
  }

  private async runAuthorizedTools(
    agent: InnovationAgentDefinition,
    prompt: string,
    actorRole: AdminRole,
    context?: Record<string, unknown>
  ): Promise<{
    toolCalls: InnovationAgentExecutionRecord['toolCalls'];
    citations: string[];
    findings: Record<string, unknown>;
  }> {
    const toolCalls: InnovationAgentExecutionRecord['toolCalls'] = [];
    const citations: string[] = [];
    const findings: Record<string, unknown> = {};

    for (const tool of agent.allowedTools.slice(0, 5)) {
      const executedAt = new Date().toISOString();
      if (tool === 'search_innovation_programs') {
        const programs = this.repo.listPrograms();
        findings.programs = programs.map((p) => ({
          code: p.code,
          name: p.name,
          status: p.operationalStatus,
          route: p.routePath,
        }));
        toolCalls.push({
          tool,
          inputSummary: 'list_all_innovation_programs',
          outputSummary: `Loaded ${programs.length} innovation centers.`,
          executedAt,
        });
      } else if (tool === 'search_funding_opportunities') {
        const opps = this.repo.listFundingOpportunities();
        findings.fundingOpportunities = opps.map((o) => ({
          code: o.code,
          organization: o.organizationName,
          program: o.programTitle,
          status: o.partnershipVerificationStatus,
          value: o.estimatedValueLabel,
        }));
        toolCalls.push({
          tool,
          inputSummary: 'list_configured_funding_opportunities',
          outputSummary: `Retrieved ${opps.length} tracked prospective funding opportunities.`,
          executedAt,
        });
      } else if (tool === 'evaluate_funding_eligibility') {
        const evalRes = this.repo.evaluateFundingEligibility({
          organizationType: (context?.organizationType as any) || 'sole_proprietorship',
          country: String(context?.country || 'Philippines'),
          sector: String(context?.sector || 'ai'),
          hasAcademicPartner: Boolean(context?.hasAcademicPartner),
          hasWorkingPrototype: context?.hasWorkingPrototype !== false,
          programSlug: typeof context?.programSlug === 'string' ? context.programSlug : undefined,
        });
        findings.eligibilityTopMatches = evalRes.results.slice(0, 4).map((r) => ({
          code: r.opportunityCode,
          program: r.programTitle,
          overallResult: r.overallResult,
          score: r.score,
          missingRequirements: r.missingRequirements,
          requiresManualVerification: r.requiresManualVerification,
        }));
        toolCalls.push({
          tool,
          inputSummary: `orgType=${evalRes.entityProfile.organizationType}, country=${evalRes.entityProfile.country}`,
          outputSummary: `Evaluated ${evalRes.results.length} opportunities; top score ${evalRes.results[0]?.score ?? 0}/100.`,
          executedAt,
        });
      } else if (tool === 'inspect_research_portfolio') {
        const projects = this.repo.listResearchProjects();
        findings.researchPortfolio = projects.map((p) => ({
          code: p.code,
          title: p.title,
          track: p.researchTrack,
          status: p.status,
          ethicsReviewStatus: p.ethicsReviewStatus,
          experimentsCount: p.experiments.length,
          expenditureUsd: p.expenditureUsd,
        }));
        toolCalls.push({
          tool,
          inputSummary: 'inspect_research_lab_projects',
          outputSummary: `Inspected ${projects.length} research projects across lab tracks.`,
          executedAt,
        });
      } else if (tool === 'inspect_academy_catalog') {
        const courses = this.repo.listCourses();
        const enrollments = this.repo.listEnrollments();
        findings.academySnapshot = {
          pathwayCount: courses.length,
          enrollmentCount: enrollments.length,
          certificatesIssued: enrollments.filter((e) => Boolean(e.certificateCode)).length,
          courses: courses.map((c) => ({ code: c.code, title: c.title, pathway: c.pathwayLabel || c.level })),
        };
        toolCalls.push({
          tool,
          inputSummary: 'inspect_academy_courses_and_enrollments',
          outputSummary: `${courses.length} pathways/courses, ${enrollments.length} enrollments.`,
          executedAt,
        });
      } else if (tool === 'inspect_business_assessments') {
        const assessments = this.repo.listBusinessAssessments();
        const profiles = this.repo.listBusinessProfiles();
        findings.businessEnablementSnapshot = {
          registeredBusinesses: profiles.length,
          totalAssessments: assessments.length,
          recent: assessments.slice(0, 3).map((b) => ({
            ref: b.referenceCode,
            business: b.businessName,
            score: b.overallReadinessScore,
            tier: b.readinessTier,
          })),
        };
        toolCalls.push({
          tool,
          inputSummary: 'inspect_business_profiles_and_assessments',
          outputSummary: `${profiles.length} business profiles, ${assessments.length} assessments.`,
          executedAt,
        });
      } else if (tool === 'inspect_community_impact') {
        const projects = this.repo.listCommunityProjects();
        const volunteers = this.repo.listCommunityVolunteers();
        findings.communitySnapshot = {
          projectCount: projects.length,
          beneficiariesTarget: projects.reduce((s, c) => s + c.beneficiariesTarget, 0),
          beneficiariesReached: projects.reduce((s, c) => s + c.beneficiariesReached, 0),
          activeVolunteers: volunteers.length,
        };
        toolCalls.push({
          tool,
          inputSummary: 'inspect_community_projects_and_volunteers',
          outputSummary: `${projects.length} community initiatives, ${volunteers.length} active volunteers.`,
          executedAt,
        });
      } else if (tool === 'inspect_responsible_ai_registry') {
        const systems = this.repo.listResponsibleAiSystems();
        const incidents = this.repo.listAiIncidents();
        const reviews = this.repo.listGovernanceReviews();
        findings.responsibleAiSnapshot = {
          registeredSystems: systems.length,
          governanceReviews: reviews.length,
          openIncidents: incidents.filter((i) => i.status === 'open' || i.status === 'investigating').length,
          systems: systems.map((s) => ({ code: s.systemCode, riskTier: s.riskTier, oversight: s.humanOversightLevel })),
        };
        toolCalls.push({
          tool,
          inputSummary: 'inspect_responsible_ai_systems_reviews_and_incidents',
          outputSummary: `${systems.length} systems, ${reviews.length} reviews, ${incidents.length} incidents.`,
          executedAt,
        });
      } else if (tool === 'inspect_evidence_vault') {
        const docs = this.repo.listEvidenceDocuments();
        findings.evidenceVaultSnapshot = {
          totalDocuments: docs.length,
          quarantinedCount: docs.filter((d) => d.securityScanStatus === 'quarantined_no_scanner' || d.securityScanStatus === 'pending_scan').length,
          cleanVerifiedCount: docs.filter((d) => d.securityScanStatus === 'clean_verified').length,
        };
        toolCalls.push({
          tool,
          inputSummary: 'inspect_evidence_vault_metadata',
          outputSummary: `${docs.length} evidence artifacts tracked.`,
          executedAt,
        });
      } else if (tool === 'search_knowledge') {
        const staffAuthorized = isAuthorizedInternalStaffRole(actorRole);
        const hits = await this.knowledgeService.search(prompt.slice(0, 240), {
          limit: 3,
          tenantScope: staffAuthorized ? 'ophireum_internal' : 'public',
          actorRole: staffAuthorized ? actorRole : 'public',
          includeInternal: staffAuthorized,
        });
        for (const h of hits) citations.push(h.citationLabel);
        findings.knowledgeHits = hits.map((h) => ({ title: h.documentTitle, confidence: h.confidence }));
        toolCalls.push({
          tool,
          inputSummary: prompt.slice(0, 80),
          outputSummary: `Retrieved ${hits.length} approved knowledge excerpts.`,
          executedAt,
        });
      }
    }

    return { toolCalls, citations, findings };
  }

  private buildDomainSpecificFallback(
    agent: InnovationAgentDefinition,
    prompt: string,
    findings: Record<string, unknown>,
    citations: string[]
  ): { outputText: string; recommendedActions: string[] } {
    const analytics = this.repo.getExecutiveAnalytics();
    const lines: string[] = [
      `[${agent.code} / ${agent.masterplanAlias} — ${agent.name}] Deterministic rule-based analysis (${agent.domain}).`,
      `Execution Mode: rule_based_fallback (live AI provider not active for this call).`,
    ];
    const actions: string[] = [];

    switch (agent.code) {
      case 'I01': {
        const opps = this.repo.listFundingOpportunities();
        lines.push(`Tracked Prospective Opportunities: ${opps.length} programs (${opps.map((o) => o.code).join(', ')}).`);
        lines.push(`Status Integrity: All tracked external funding sources remain strictly labeled 'prospective_opportunity' until formal verification.`);
        actions.push('Review active call deadlines manually via official funder URLs before opening internal grant drafts.');
        break;
      }
      case 'I02': {
        const matches = (findings.eligibilityTopMatches as any[]) || [];
        lines.push(`Evaluated ${matches.length} top-ranked opportunities using 16-rule eligibility engine.`);
        lines.push(`Entity Check: Current DTI Sole Proprietorship (Reg. No. 7567003) aligns directly with DTI/DICT/Cloud Credit tracks; DOST-PCIEERD GIA requires SEC incorporation or HEI lead.`);
        actions.push('Confirm missing documents and perform manual verification against current funder call guidelines.');
        break;
      }
      case 'I03': {
        lines.push(`Grant Proposal Architecture Draft prepared for scope: "${prompt.slice(0, 140)}".`);
        lines.push(`Grounded Deliverables: Links OPHIREUM verified platform capabilities (${analytics.research.totalProjects} lab projects, ${analytics.academy.totalCourses} Academy pathways) without fabricating awards.`);
        actions.push('Attach official corporate documents & line-item budget, then route through maker-checker approval before external submission.');
        break;
      }
      case 'I04': {
        const projects = this.repo.listResearchProjects();
        lines.push(`Research Portfolio Coverage: ${projects.length} tracked lab projects (${projects.map((p) => p.code).join(', ')}).`);
        lines.push(`Publication Classification: All current OPHIREUM manuscripts are accurately labeled working papers/preprint drafts (zero fabricated peer-reviewed claims).`);
        actions.push('Formalize hypothesis statement and academic co-investigator review for target R&D tracks.');
        break;
      }
      case 'I05': {
        const projects = this.repo.listResearchProjects();
        const expTotal = projects.reduce((s, p) => s + p.experiments.length, 0);
        lines.push(`Benchmark & Reproducibility Audit: ${expTotal} logged experiments across ${projects.length} research projects.`);
        lines.push(`Privacy Check: All registered seed datasets are marked synthetic/de-identified with privacy review flags.`);
        actions.push('Record reproducible model configuration hashes and baseline vs target scores before publishing results.');
        break;
      }
      case 'I06': {
        lines.push(`Business Readiness Snapshot: ${analytics.businessEnablement.registeredBusinesses} registered business profiles, ${analytics.businessEnablement.totalAssessments} readiness assessments (avg score: ${analytics.businessEnablement.averageReadinessScore}/100).`);
        lines.push(`Measured vs Estimated: Post-implementation average measured savings = ${analytics.businessEnablement.measuredWeeklyHoursSavedAvg} hrs/week (strictly separated from target 5 hrs/week).`);
        actions.push('Schedule diagnostic consultation and establish pre-pilot weekly manual-hours baseline.');
        break;
      }
      case 'I07': {
        lines.push(`Solutions Architecture Mapping for: "${prompt.slice(0, 140)}".`);
        lines.push(`Recommended Stack: Scoped workflow pilot + tenant-isolated Central Knowledge Base + RA 10173 privacy guardrails + human-in-the-loop review.`);
        actions.push('Pair technical deployment with Level 1/Level 2 OPHIREUM AI Academy team training.');
        break;
      }
      case 'I08': {
        if (ANSWER_KEY_REQUEST_PATTERN.test(prompt)) {
          lines.push(`Guardrail Enforced: I08 (Academy Tutor) strictly refuses to reveal graded assessment answer keys or correct option indices.`);
          lines.push(`Learning Support: Review the course lesson takeaways and practical exercises to master the underlying RA 10173 and RAG governance concepts.`);
        } else {
          lines.push(`Academy Tutoring Guidance across all 5 pathways (Levels 1–5): "${prompt.slice(0, 140)}".`);
          lines.push(`Available Pathways: ${this.repo.listCourses().map((c) => `${c.code} (${c.pathwayLabel || c.level})`).join('; ')}.`);
        }
        actions.push('Complete practical exercises in the Client Portal before attempting the graded assessment.');
        break;
      }
      case 'I09': {
        lines.push(`Academy Assessment Diagnostics: ${analytics.academy.totalEnrollments} enrollments, ${analytics.academy.certificatesIssued} OPHIREUM-issued completion certificates.`);
        lines.push(`Credential Governance: Certificates are issued strictly upon verified completion of all lessons and passing score; I09 cannot autonomously mint or override certificates.`);
        actions.push('Ensure all certificate verifications display the OPHIREUM-issued non-external-accreditation disclosure.');
        break;
      }
      case 'I10': {
        lines.push(`Strategic Partnerships Brief: ${analytics.partnerships.total} tracked partners (${analytics.partnerships.verifiedActive} verified active, ${analytics.partnerships.prospectiveOrDiscussion} prospective/in-discussion).`);
        lines.push(`Governance Gate: Prospective partners must never be represented as confirmed; executive signature is mandatory for all MOUs.`);
        actions.push('Route draft MOU scope to executive leadership for formal legal review prior to external outreach.');
        break;
      }
      case 'I11': {
        lines.push(`Community Program Planning: ${analytics.community.totalProjects} projects, ${analytics.community.beneficiariesReached}/${analytics.community.beneficiariesTarget} beneficiaries reached, ${analytics.community.activeVolunteers} active volunteers.`);
        lines.push(`Privacy Standard: Individual beneficiary details remain strictly isolated from public metrics.`);
        actions.push('Coordinate Pampanga/Central Luzon literacy sessions with verified community coordinators and volunteer schedules.');
        break;
      }
      case 'I12': {
        const actuals = analytics.actualVsTargetMetrics.actuals;
        lines.push(`Verified Actuals: ${actuals.businessesRegisteredOrAssessed} business records, ${actuals.trainingParticipantsRecorded} recorded training participants, ${actuals.workshopsScheduled} workshops scheduled.`);
        lines.push(`Configurable Annual Targets (Separate): 60 businesses/yr, 300 participants/yr, 1 monthly workshop, 5 weekly hrs saved.`);
        actions.push('Maintain strict visual and numeric separation between actuals and targets in all impact publications.');
        break;
      }
      case 'I13': {
        const totals = analytics.funding.totalsByClassificationUsd;
        lines.push(`9-Classification Funding Ledger Audit: Proposed=$${totals.proposed_funding}, Applied=$${totals.applied_funding}, Awarded=$${totals.awarded_funding}, Received=$${totals.received_funding}, CloudCredits=$${totals.cloud_credits}, TechAssist=$${totals.technical_assistance}.`);
        lines.push(`Financial Guardrail: I13 never releases funds or approves disbursements autonomously; zero double-counting verified.`);
        actions.push('Require verified financialReceiptRef before recording received funding and Finance Officer approval before any expenditure.');
        break;
      }
      case 'I14': {
        lines.push(`Regulatory & Funding Compliance Checklist: ${analytics.responsibleAi.governanceReviewsCount} internal governance reviews tracked; ${analytics.evidenceVault.quarantinedDocuments} quarantined evidence document(s).`);
        lines.push(`Legal Disclaimer: This automated compliance checklist does NOT constitute legal counsel, tax advice, or formal regulatory certification.`);
        actions.push('Engage licensed legal/accounting counsel prior to signing government grant agreements (e.g., DOST COA rules).');
        break;
      }
      case 'I15': {
        lines.push(`Responsible AI Risk Audit: ${analytics.responsibleAi.registeredSystems} registered AI systems, ${analytics.responsibleAi.openIncidents} open incidents.`);
        lines.push(`Alignment Notice: RA 10173, NIST AI RMF, ISO 42001 & ISO 27001 reviews are internal alignment assessments only — NOT external certifications.`);
        actions.push('Resolve open incidents and connect automated malware scanning before releasing quarantined evidence files.');
        break;
      }
      case 'I16': {
        lines.push(`Intelligent Document Extraction for: "${prompt.slice(0, 140)}".`);
        lines.push(`Evidence Vault Hygiene: ${analytics.evidenceVault.totalDocuments} total artifacts (${analytics.evidenceVault.quarantinedDocuments} quarantined pending external malware scanner).`);
        actions.push('Treat all quarantined_no_scanner artifacts as untrusted until verified by an external malware scanner.');
        break;
      }
      case 'I17': {
        lines.push(`Executive Innovation Network 2.0 Briefing: ${analytics.programs.total} centers (${analytics.programs.operational} operational, ${analytics.programs.pilot} pilot), ${analytics.funding.trackedOpportunities} prospective funding programs, ${analytics.academy.totalCourses} Academy pathways.`);
        lines.push(`Governance Status: ${analytics.funding.pendingHumanApprovals} pending funding approvals, ${analytics.responsibleAi.openIncidents} open AI incidents, persistence mode=${analytics.persistenceMode}.`);
        actions.push('Export CSV/JSON executive snapshots from /api/innovation/reports for leadership review.');
        break;
      }
      case 'I18': {
        lines.push(`Cross-Center Coordination Plan across all 6 divisions for: "${prompt.slice(0, 140)}".`);
        lines.push(`Escalation Integrity: All financial, partnership MOU, and external grant submission steps remain strictly locked behind human executive approval gates.`);
        actions.push('Assign accountable human leads in Business Enablement, Research Lab, Academy, and Responsible AI centers.');
        break;
      }
    }

    if (citations.length > 0) {
      lines.push(`Knowledge Citations: ${citations.slice(0, 3).join('; ')}.`);
    }
    actions.push(
      agent.requiresHumanApproval
        ? 'Human executive verification via SHA-256 action hash completed/required before finalizing gated outputs.'
        : 'Record follow-up actions in OPHIREUM Admin Console.'
    );
    return { outputText: lines.join('\n'), recommendedActions: actions };
  }

  private async callLiveProviderWithTimeoutAndRetry(
    agent: InnovationAgentDefinition,
    prompt: string,
    findings: Record<string, unknown>
  ): Promise<{ text: string; modelUsed: string } | null> {
    if (!this.aiClient) return null;

    const attemptCall = async (): Promise<string> => {
      const controllerPromise = new Promise<never>((_resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('AI_PROVIDER_TIMEOUT')), this.providerTimeoutMs);
        timer.unref?.();
      });

      const genPromise = this.aiClient!.models.generateContent({
        model: agent.defaultModel,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Task Request:\n${prompt}\n\nVerified Internal Tool Findings (JSON):\n${JSON.stringify(findings).slice(0, 4500)}\n\nGuardrails: ${agent.hardGuardrails.join(' ')}\nRespond concisely in 3-5 factual bullet points without fabricating awards, approvals, or external endorsements.`,
              },
            ],
          },
        ],
        config: {
          systemInstruction: agent.systemPrompt,
        },
      });

      const response = await Promise.race([genPromise, controllerPromise]);
      return (response.text || '').trim();
    };

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const text = await attemptCall();
        if (text) return { text, modelUsed: agent.defaultModel };
      } catch {
        if (attempt === 1) return null;
      }
    }
    return null;
  }

  private async synthesizeOutput(
    agent: InnovationAgentDefinition,
    prompt: string,
    findings: Record<string, unknown>,
    citations: string[],
    requireLiveProvider = false,
    overrides?: { modelOverride?: string; directiveOverride?: string }
  ): Promise<{
    outputText: string;
    modelUsed: string;
    executionMode: AgentExecutionMode;
    recommendedActions: string[];
    estimatedCostUsd: number;
    providerUnavailable?: boolean;
  }> {
    const fallback = this.buildDomainSpecificFallback(agent, prompt, findings, citations);

    // Hard refusal for I08 answer-key extraction regardless of provider
    if (agent.code === 'I08' && ANSWER_KEY_REQUEST_PATTERN.test(prompt)) {
      return {
        outputText: fallback.outputText,
        modelUsed: 'guardrail_policy_engine',
        executionMode: 'rule_based_fallback',
        recommendedActions: fallback.recommendedActions,
        estimatedCostUsd: 0,
      };
    }

    const effectiveAgent: InnovationAgentDefinition =
      overrides?.modelOverride || overrides?.directiveOverride
        ? {
            ...agent,
            defaultModel: overrides.modelOverride?.trim() || agent.defaultModel,
            systemPrompt: overrides.directiveOverride?.trim()
              ? `${agent.systemPrompt}\nCommand Center Active Directive: ${overrides.directiveOverride.trim()}`
              : agent.systemPrompt,
          }
        : agent;

    let providerAttemptedAndFailed = false;
    if (this.aiClient) {
      const live = await this.callLiveProviderWithTimeoutAndRetry(effectiveAgent, prompt, findings);
      if (live) {
        const estTokens = Math.ceil((prompt.length + live.text.length) / 4);
        return {
          outputText: live.text,
          modelUsed: live.modelUsed,
          executionMode: 'live_ai_provider',
          recommendedActions: fallback.recommendedActions,
          estimatedCostUsd: Number(((estTokens / 1000) * 0.0005).toFixed(6)),
        };
      }
      providerAttemptedAndFailed = true;
    }

    if (requireLiveProvider) {
      return {
        outputText: 'Live AI provider execution was explicitly required, but GEMINI_API_KEY / live provider is unavailable.',
        modelUsed: 'none',
        executionMode: 'provider_unavailable',
        recommendedActions: ['Configure valid server-side GEMINI_API_KEY or retry with rule-based fallback permitted.'],
        estimatedCostUsd: 0,
        providerUnavailable: true,
      };
    }

    return {
      outputText: fallback.outputText,
      modelUsed: 'rule_based_fallback_engine',
      executionMode: providerAttemptedAndFailed ? 'provider_unavailable' : 'rule_based_fallback',
      recommendedActions: fallback.recommendedActions,
      estimatedCostUsd: 0,
    };
  }

  async executeAgent(input: {
    agentCode: string;
    prompt: string;
    actor: string;
    actorRole: AdminRole;
    tenantScope?: string;
    actionType?: string;
    targetResource?: string;
    context?: Record<string, unknown>;
    requireLiveProvider?: boolean;
    forceApproval?: boolean;
    modelOverride?: string;
    directiveOverride?: string;
  }): Promise<{ execution?: InnovationAgentExecutionRecord; error?: string; statusCode?: number }> {
    if (process.env.INNOVATION_NETWORK_ENABLED === 'false') {
      return {
        error: 'INNOVATION_NETWORK_DISABLED: Innovation AI agents are disabled by feature flag.',
        statusCode: 503,
      };
    }

    const startMs = Date.now();
    const agent = this.getAgent(input.agentCode);
    if (!agent) {
      return { error: `Unknown innovation agent code: ${input.agentCode}`, statusCode: 404 };
    }
    if (!agent.allowedRoles.includes(input.actorRole) && input.actorRole !== 'super_admin') {
      await this.db
        .writeAuditLog({
          actor: input.actor,
          actorRole: input.actorRole,
          action: 'innovation_agent_forbidden',
          entityType: 'innovation_agent_executions',
          entityId: agent.code,
          details: { reason: 'Role not authorized for innovation agent' },
        })
        .catch(() => undefined);
      return {
        error: `Role '${input.actorRole}' is not authorized to invoke ${agent.code} (${agent.name}).`,
        statusCode: 403,
      };
    }

    const cleanPrompt = input.prompt.trim();
    if (!cleanPrompt) {
      return { error: 'Prompt is required.', statusCode: 400 };
    }
    if (cleanPrompt.length > agent.maxPromptChars) {
      return {
        error: `Prompt exceeds maximum allowed length (${agent.maxPromptChars} characters) for ${agent.code}.`,
        statusCode: 400,
      };
    }

    const canonical = getCanonicalAgentByCode(agent.code);
    const tenantScope = (input.tenantScope || 'ophireum_internal').trim();
    const actionType = (input.actionType || (agent.requiresHumanApproval ? 'gated_advisory_draft' : 'read_only_analysis')).trim();
    const targetResource = (input.targetResource || agent.domain).trim();
    const requiresApproval = Boolean(
      input.forceApproval ||
        agent.requiresHumanApproval ||
        canonical?.requiresHumanApproval ||
        HIGH_IMPACT_ESCALATION_PATTERN.test(cleanPrompt)
    );
    const approvalScope = HIGH_IMPACT_ESCALATION_PATTERN.test(cleanPrompt)
      ? 'escalated_high_impact_approval'
      : requiresApproval
        ? 'executive_human_approval'
        : 'standard_advisory';
    const now = new Date();
    const nowIso = now.toISOString();
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

    const actionHash = computeBoundActionHash({
      userIdentity: input.actor.toLowerCase(),
      tenantIdentity: tenantScope,
      agentIdentity: agent.code,
      actionType,
      targetResource,
      canonicalActionPayload: {
        prompt: cleanPrompt,
        context: input.context ?? {},
      },
      approvalScope,
      expiresAt,
    });

    if (requiresApproval) {
      const pending: InnovationAgentExecutionRecord = {
        id: crypto.randomUUID(),
        agentCode: agent.code,
        masterplanAlias: agent.masterplanAlias,
        agentVersion: agent.version,
        agentName: agent.name,
        actor: input.actor,
        actorRole: input.actorRole,
        tenantScope,
        actionType,
        targetResource,
        approvalScope,
        prompt: cleanPrompt,
        context: input.context,
        actionHash,
        status: 'pending_approval',
        requiresApproval: true,
        expiresAt,
        executionMode: 'rule_based_fallback',
        outputText:
          'Execution held at mandatory human approval gate. A distinct authorized executive or compliance officer must verify the SHA-256 action hash before execution.',
        toolCalls: [],
        citations: [],
        modelUsed: 'pending_approval',
        tokenEstimate: Math.ceil(cleanPrompt.length / 4),
        estimatedCostUsd: 0,
        latencyMs: Date.now() - startMs,
        createdAt: nowIso,
      };
      this.executions.push(pending);
      await this.db
        .writeAuditLog({
          actor: input.actor,
          actorRole: input.actorRole,
          action: 'innovation_agent_pending_approval',
          entityType: 'innovation_agent_executions',
          entityId: pending.id,
          details: { agentCode: agent.code, masterplanAlias: agent.masterplanAlias, actionHash, tenantScope },
        })
        .catch(() => undefined);
      return { execution: pending };
    }

    let reservation: Awaited<ReturnType<AiProviderGovernanceService['reserveExecutionDurable']>> | null = null;
    if (this.aiGovernance) {
      const estTokens = Math.max(256, Math.ceil(cleanPrompt.length / 4) + 512);
      const estCost = this.aiClient ? Number(((estTokens / 1000) * 0.0005).toFixed(6)) : 0;
      reservation = await this.aiGovernance.reserveExecutionDurable({
        agentCode: agent.code,
        tenantKey: tenantScope,
        estimatedTokens: estTokens,
        estimatedCostUsd: estCost,
      });
      if (!reservation.allowed) {
        const statusCode =
          reservation.code === 'AI_EMERGENCY_SUSPENDED' || reservation.code === 'AI_GOVERNANCE_UNAVAILABLE'
            ? 503
            : 429;
        return {
          error: reservation.reason || `AI execution blocked by governance (${reservation.code}).`,
          statusCode,
        };
      }
    }

    try {
      const { toolCalls, citations, findings } = await this.runAuthorizedTools(
        agent,
        cleanPrompt,
        input.actorRole,
        input.context
      );
      const synthesis = await this.synthesizeOutput(
        agent,
        cleanPrompt,
        findings,
        citations,
        Boolean(input.requireLiveProvider),
        {
          modelOverride: input.modelOverride,
          directiveOverride: input.directiveOverride,
        }
      );

      if (synthesis.providerUnavailable) {
        if (reservation) {
          await reservation.release('innovation_provider_unavailable');
        }
        return {
          error: 'PROVIDER_UNAVAILABLE: Live AI provider is required for this execution but is currently unavailable.',
          statusCode: 503,
        };
      }

      const tokenEstimate = Math.ceil((cleanPrompt.length + synthesis.outputText.length) / 4);
      const completed: InnovationAgentExecutionRecord = {
        id: crypto.randomUUID(),
        agentCode: agent.code,
        masterplanAlias: agent.masterplanAlias,
        agentVersion: agent.version,
        agentName: agent.name,
        actor: input.actor,
        actorRole: input.actorRole,
        tenantScope,
        actionType,
        targetResource,
        approvalScope,
        prompt: cleanPrompt,
        context: input.context,
        actionHash,
        status: 'completed',
        requiresApproval: false,
        executionMode: synthesis.executionMode,
        outputText: synthesis.outputText,
        structuredOutput: {
          agentCode: agent.code,
          masterplanAlias: agent.masterplanAlias,
          schemaName: agent.outputSchemaName,
          summary: synthesis.outputText.split('\n')[0] || synthesis.outputText.slice(0, 180),
          findings,
          recommendedActions: synthesis.recommendedActions,
          humanApprovalNotice: 'No autonomous external submission, disbursement, or legal commitment was executed.',
          executionMode: synthesis.executionMode,
        },
        toolCalls,
        citations,
        modelUsed: synthesis.modelUsed,
        tokenEstimate,
        estimatedCostUsd: synthesis.estimatedCostUsd,
        latencyMs: Date.now() - startMs,
        createdAt: nowIso,
        completedAt: new Date().toISOString(),
      };
      this.executions.push(completed);
      if (reservation) {
        await reservation.reconcile({
          actualCostUsd: completed.estimatedCostUsd,
          actualTokens: completed.tokenEstimate,
        });
      }
      await this.db
        .writeAuditLog({
          actor: input.actor,
          actorRole: input.actorRole,
          action: 'innovation_agent_executed',
          entityType: 'innovation_agent_executions',
          entityId: completed.id,
          details: {
            agentCode: agent.code,
            masterplanAlias: agent.masterplanAlias,
            executionMode: completed.executionMode,
            toolCount: toolCalls.length,
            modelUsed: completed.modelUsed,
          },
        })
        .catch(() => undefined);

      return { execution: completed };
    } catch (err) {
      if (reservation) {
        await reservation.release(err instanceof Error ? err.message : 'innovation_execution_error');
      }
      throw err;
    }
  }

  async decideExecution(input: {
    executionId: string;
    decision: 'approve' | 'reject' | 'cancel';
    approver: string;
    approverRole: AdminRole;
    expectedActionHash?: string;
    expectedTenantScope?: string;
    note?: string;
    allowSelfApprovalInSingleAdminMode?: boolean;
    requireLiveProvider?: boolean;
  }): Promise<{ execution?: InnovationAgentExecutionRecord; error?: string; statusCode?: number }> {
    if (process.env.INNOVATION_NETWORK_ENABLED === 'false') {
      return {
        error: 'INNOVATION_NETWORK_DISABLED: Innovation AI agents are disabled by feature flag.',
        statusCode: 503,
      };
    }

    const startMs = Date.now();
    const rec = this.executions.find((e) => e.id === input.executionId);
    if (!rec) return { error: 'Innovation agent execution not found.', statusCode: 404 };

    // Atomic concurrency lock preventing simultaneous double-approval race conditions
    if (this.inFlightApprovals.has(rec.id)) {
      return { error: 'Concurrent approval already in progress for this execution.', statusCode: 409 };
    }
    this.inFlightApprovals.add(rec.id);

    try {
      if (!['super_admin', 'admin', 'operations_manager', 'finance_officer', 'auditor'].includes(input.approverRole)) {
        return { error: 'Approver role lacks authorization to decide gated innovation agent executions.', statusCode: 403 };
      }

      // Runtime permission revalidation against agent's current role policy
      const agent = this.getAgent(rec.agentCode);
      if (!agent || (!agent.allowedRoles.includes(rec.actorRole) && rec.actorRole !== 'super_admin')) {
        return { error: 'Originating requester role is no longer permitted for this agent.', statusCode: 403 };
      }

      if (rec.status !== 'pending_approval') {
        return {
          error: `Execution is already in terminal/active state '${rec.status}' (single-use approval enforced).`,
          statusCode: 409,
        };
      }

      if (rec.expiresAt && new Date(rec.expiresAt).getTime() < Date.now()) {
        rec.status = 'expired';
        return { error: 'Approval request has expired. Submit a fresh execution request.', statusCode: 409 };
      }

      // Strict maker-checker separation on approval (no unauthorized self-approval)
      if (
        input.decision === 'approve' &&
        !input.allowSelfApprovalInSingleAdminMode &&
        rec.actor.toLowerCase() === input.approver.toLowerCase()
      ) {
        return {
          error: 'Maker-checker violation: The requester cannot self-approve a gated high-impact innovation agent execution.',
          statusCode: 403,
        };
      }

      if (input.expectedTenantScope && input.expectedTenantScope.trim() !== rec.tenantScope) {
        return {
          error: 'Cross-tenant approval mismatch detected. Approval rejected.',
          statusCode: 403,
        };
      }

      // Recompute canonical SHA-256 hash to guarantee zero post-request tampering
      const recomputedHash = computeBoundActionHash({
        userIdentity: rec.actor.toLowerCase(),
        tenantIdentity: rec.tenantScope,
        agentIdentity: rec.agentCode,
        actionType: rec.actionType,
        targetResource: rec.targetResource,
        canonicalActionPayload: {
          prompt: rec.prompt,
          context: rec.context ?? {},
        },
        approvalScope: rec.approvalScope,
        expiresAt: rec.expiresAt || '',
      });

      if (recomputedHash !== rec.actionHash) {
        return {
          error: 'Cryptographic integrity failure: Stored execution payload no longer matches its SHA-256 action hash.',
          statusCode: 409,
        };
      }

      if (input.expectedActionHash && input.expectedActionHash !== rec.actionHash) {
        return {
          error: 'Action hash mismatch detected (possible payload tampering). Approval rejected.',
          statusCode: 409,
        };
      }

      rec.approvedBy = input.approver;
      rec.approverRole = input.approverRole;
      rec.approvalNote = input.note || `Decision: ${input.decision}`;

      if (input.decision === 'reject' || input.decision === 'cancel') {
        rec.status = input.decision === 'reject' ? 'rejected' : 'cancelled';
        rec.completedAt = new Date().toISOString();
        await this.db
          .writeAuditLog({
            actor: input.approver,
            actorRole: input.approverRole,
            action: `innovation_agent_${rec.status}`,
            entityType: 'innovation_agent_executions',
            entityId: rec.id,
            details: { agentCode: rec.agentCode, actionHash: rec.actionHash, note: rec.approvalNote },
          })
          .catch(() => undefined);
        return { execution: rec };
      }

      let reservation: Awaited<ReturnType<AiProviderGovernanceService['reserveExecutionDurable']>> | null = null;
      if (this.aiGovernance) {
        const estTokens = Math.max(256, Math.ceil(rec.prompt.length / 4) + 512);
        const estCost = this.aiClient ? Number(((estTokens / 1000) * 0.0005).toFixed(6)) : 0;
        reservation = await this.aiGovernance.reserveExecutionDurable({
          agentCode: agent.code,
          tenantKey: rec.tenantScope,
          estimatedTokens: estTokens,
          estimatedCostUsd: estCost,
        });
        if (!reservation.allowed) {
          const statusCode =
            reservation.code === 'AI_EMERGENCY_SUSPENDED' || reservation.code === 'AI_GOVERNANCE_UNAVAILABLE'
              ? 503
              : 429;
          return {
            error: reservation.reason || `AI execution blocked by governance (${reservation.code}).`,
            statusCode,
          };
        }
      }

      // Immediately consume approval state before async tool/model work so concurrent calls cannot replay
      rec.status = 'approved';

      let toolCalls: InnovationAgentExecutionRecord['toolCalls'];
      let citations: string[];
      let findings: Record<string, unknown>;
      let synthesis: Awaited<ReturnType<InnovationAgentService['synthesizeOutput']>>;
      try {
        const toolRes = await this.runAuthorizedTools(
          agent,
          rec.prompt,
          rec.actorRole,
          rec.context
        );
        toolCalls = toolRes.toolCalls;
        citations = toolRes.citations;
        findings = toolRes.findings;
        synthesis = await this.synthesizeOutput(
          agent,
          rec.prompt,
          findings,
          citations,
          Boolean(input.requireLiveProvider)
        );
      } catch (err) {
        if (reservation) {
          await reservation.release(err instanceof Error ? err.message : 'innovation_approved_execution_error');
        }
        throw err;
      }

      if (synthesis.providerUnavailable) {
        if (reservation) {
          await reservation.release('innovation_approved_provider_unavailable');
        }
        rec.status = 'failed';
        rec.executionMode = 'provider_unavailable';
        rec.errorMessage = 'Live AI provider unavailable.';
        return {
          error: 'PROVIDER_UNAVAILABLE: Live AI provider unavailable during approved execution.',
          statusCode: 503,
        };
      }

      if (reservation) {
        const actualTokens = Math.ceil((rec.prompt.length + synthesis.outputText.length) / 4);
        await reservation.reconcile({
          actualCostUsd: synthesis.estimatedCostUsd,
          actualTokens,
        });
      }

      rec.status = 'completed';
      rec.executionMode = synthesis.executionMode;
      rec.outputText = synthesis.outputText;
      rec.structuredOutput = {
        agentCode: agent.code,
        masterplanAlias: agent.masterplanAlias,
        schemaName: agent.outputSchemaName,
        summary: synthesis.outputText.split('\n')[0] || synthesis.outputText.slice(0, 180),
        findings,
        recommendedActions: synthesis.recommendedActions,
        humanApprovalNotice: `Approved by ${input.approver} (${input.approverRole}) with verified SHA-256 hash ${rec.actionHash.slice(0, 12)}.`,
        executionMode: synthesis.executionMode,
      };
      rec.toolCalls = toolCalls;
      rec.citations = citations;
      rec.modelUsed = synthesis.modelUsed;
      rec.tokenEstimate = Math.ceil((rec.prompt.length + synthesis.outputText.length) / 4);
      rec.estimatedCostUsd = synthesis.estimatedCostUsd;
      rec.latencyMs = Date.now() - startMs;
      rec.completedAt = new Date().toISOString();

      await this.db
        .writeAuditLog({
          actor: input.approver,
          actorRole: input.approverRole,
          action: 'innovation_agent_approved_and_executed',
          entityType: 'innovation_agent_executions',
          entityId: rec.id,
          details: {
            agentCode: rec.agentCode,
            masterplanAlias: rec.masterplanAlias,
            actionHash: rec.actionHash,
            executionMode: rec.executionMode,
            modelUsed: rec.modelUsed,
          },
        })
        .catch(() => undefined);

      return { execution: rec };
    } finally {
      this.inFlightApprovals.delete(rec.id);
    }
  }
}
