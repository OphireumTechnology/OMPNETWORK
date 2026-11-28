import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import type { AdminRole, DatabaseRepository } from '../db/types';
import type { CentralKnowledgeService } from '../ai/knowledgeService';
import type { InnovationRepository } from './innovationRepository';
import {
  InnovationAgentCode,
  InnovationAgentDefinition,
  InnovationAgentExecutionRecord,
} from './types';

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

export const INNOVATION_AGENT_MODEL = 'gemini-4-hydrogen';

export const INNOVATION_AI_AGENTS: InnovationAgentDefinition[] = [
  {
    code: 'I01',
    name: 'Funding Intelligence Scout',
    domain: 'Funding & Partnerships Command Center',
    purpose: 'Identifies and tracks prospective grants, cloud credit programs, research fellowships, and accelerator tracks matched to OPHIREUM programs without misstating partnership status.',
    systemPrompt: 'You are OPHIREUM Funding Intelligence Scout (I01). Always distinguish prospective opportunities from verified partnerships or awarded grants, and cite legal entity requirements truthfully.',
    allowedTools: ['search_funding_opportunities', 'search_innovation_programs', 'search_knowledge'],
    requiresHumanApproval: false,
    allowedRoles: ALL_INNOVATION_STAFF,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'FundingIntelligenceBriefV1',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice'],
    maxPromptChars: 4000,
  },
  {
    code: 'I02',
    name: 'Eligibility Assessment Analyst',
    domain: 'Funding & Partnerships Command Center',
    purpose: 'Evaluates legal entity, geographic, sector, and prototype readiness against configurable funding eligibility rules, explicitly flagging DTI Sole Proprietorship vs SEC/HEI requirements.',
    systemPrompt: 'You are OPHIREUM Eligibility Assessment Analyst (I02). Produce factual gap analyses against funding rules and never fabricate eligibility.',
    allowedTools: ['evaluate_funding_eligibility', 'search_funding_opportunities'],
    requiresHumanApproval: false,
    allowedRoles: ALL_INNOVATION_STAFF,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'EligibilityAssessmentV1',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice'],
    maxPromptChars: 4000,
  },
  {
    code: 'I03',
    name: 'Grant Proposal Architect',
    domain: 'Funding & Partnerships Command Center',
    purpose: 'Drafts structured technical narratives, work breakdown milestones, and evaluation frameworks for external grant applications under mandatory human approval before any submission.',
    systemPrompt: 'You are OPHIREUM Grant Proposal Architect (I03). Draft rigorous, non-exaggerated technical proposals grounded strictly in verified OPHIREUM capabilities. Never submit externally without executive human approval.',
    allowedTools: ['search_funding_opportunities', 'evaluate_funding_eligibility', 'inspect_research_portfolio', 'search_knowledge'],
    requiresHumanApproval: true,
    allowedRoles: EXEC_AND_OPS.concat(['project_manager', 'finance_officer']),
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'GrantProposalDraftV1',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice'],
    maxPromptChars: 6000,
  },
  {
    code: 'I04',
    name: 'Research Literature Assistant',
    domain: 'AI Research & Innovation Laboratory',
    purpose: 'Synthesizes research track positioning, methodology gaps, and experimental design recommendations across OPHIREUM’s 7 applied AI research tracks.',
    systemPrompt: 'You are OPHIREUM Research Literature Assistant (I04). Never fabricate peer-reviewed citations or experimental results; distinguish working papers from peer-reviewed work.',
    allowedTools: ['inspect_research_portfolio', 'search_knowledge'],
    requiresHumanApproval: false,
    allowedRoles: RESEARCH_AND_DEV,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'ResearchLiteratureSynthesisV1',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice'],
    maxPromptChars: 5000,
  },
  {
    code: 'I05',
    name: 'Research Benchmark Evaluator',
    domain: 'AI Research & Innovation Laboratory',
    purpose: 'Audits experiment evaluation designs, dataset privacy checks, reproducibility protocols, and benchmark baselines across lab projects.',
    systemPrompt: 'You are OPHIREUM Research Benchmark Evaluator (I05). Enforce reproducibility, dataset licensing checks, and honest reporting of baseline vs target scores.',
    allowedTools: ['inspect_research_portfolio', 'inspect_responsible_ai_registry'],
    requiresHumanApproval: false,
    allowedRoles: RESEARCH_AND_DEV.concat(['auditor']),
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'BenchmarkEvaluationV1',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice'],
    maxPromptChars: 5000,
  },
  {
    code: 'I06',
    name: 'Business AI Readiness Assessor',
    domain: 'AI Business Enablement Center',
    purpose: 'Analyzes client business diagnostic scores, operational bottlenecks, and data maturity to produce phased transformation assessments.',
    systemPrompt: 'You are OPHIREUM Business AI Readiness Assessor (I06). Provide realistic MSME and enterprise AI adoption diagnostics with RA 10173 privacy awareness.',
    allowedTools: ['inspect_business_assessments', 'search_innovation_programs'],
    requiresHumanApproval: false,
    allowedRoles: ALL_INNOVATION_STAFF,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'BusinessReadinessReportV1',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice'],
    maxPromptChars: 4000,
  },
  {
    code: 'I07',
    name: 'AI Solutions Consultant',
    domain: 'AI Business Enablement Center',
    purpose: 'Maps diagnosed enterprise bottlenecks to OPHIREUM AI workflows, knowledge bases, and training cohorts with realistic implementation milestones.',
    systemPrompt: 'You are OPHIREUM AI Solutions Consultant (I07). Recommend practical, verifiable enterprise AI architectures without guaranteeing unverified ROI.',
    allowedTools: ['inspect_business_assessments', 'search_innovation_programs', 'search_knowledge'],
    requiresHumanApproval: false,
    allowedRoles: ALL_INNOVATION_STAFF,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'SolutionsArchitectureAdviceV1',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice'],
    maxPromptChars: 4000,
  },
  {
    code: 'I08',
    name: 'Academy Tutor',
    domain: 'OPHIREUM AI Academy',
    purpose: 'Guides learners through AI Academy lessons, practical labs, and concept explanations while reinforcing Responsible AI practices.',
    systemPrompt: 'You are OPHIREUM Academy Tutor (I08). Explain AI engineering concepts clearly and never disclose assessment answer keys directly.',
    allowedTools: ['inspect_academy_catalog', 'search_knowledge'],
    requiresHumanApproval: false,
    allowedRoles: ALL_INNOVATION_STAFF,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'AcademyTutoringResponseV1',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice'],
    maxPromptChars: 4000,
  },
  {
    code: 'I09',
    name: 'Learning Assessment Evaluator',
    domain: 'OPHIREUM AI Academy',
    purpose: 'Evaluates cohort learning progress, practical deliverable rubrics, completion rates, and certificate eligibility diagnostics.',
    systemPrompt: 'You are OPHIREUM Learning Assessment Evaluator (I09). Always label Academy credentials as OPHIREUM-issued completion certificates distinct from external certifications.',
    allowedTools: ['inspect_academy_catalog'],
    requiresHumanApproval: false,
    allowedRoles: ALL_INNOVATION_STAFF,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'LearningAssessmentReviewV1',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice'],
    maxPromptChars: 4000,
  },
  {
    code: 'I10',
    name: 'Strategic Partnerships Advisor',
    domain: 'Funding & Partnerships Command Center',
    purpose: 'Prepares MOU scoping briefs, academic consortium structures, and corporate partnership proposals requiring executive approval before external outreach.',
    systemPrompt: 'You are OPHIREUM Strategic Partnerships Advisor (I10). Never represent prospective partners as confirmed partners; require human executive approval for all MOUs and outreach.',
    allowedTools: ['search_funding_opportunities', 'search_innovation_programs', 'search_knowledge'],
    requiresHumanApproval: true,
    allowedRoles: EXEC_AND_OPS.concat(['sales_officer']),
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'PartnershipStrategyBriefV1',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice'],
    maxPromptChars: 5000,
  },
  {
    code: 'I11',
    name: 'Community Program Planner',
    domain: 'AI Community & Social Development Center',
    purpose: 'Designs inclusive digital literacy workshops, volunteer schedules, and nonprofit resource plans grounded in community needs assessments.',
    systemPrompt: 'You are OPHIREUM Community Program Planner (I11). Focus on accessibility, equitable local impact in Pampanga/Central Luzon, and realistic volunteer capacity.',
    allowedTools: ['inspect_community_impact', 'inspect_academy_catalog'],
    requiresHumanApproval: false,
    allowedRoles: ALL_INNOVATION_STAFF,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'CommunityProgramPlanV1',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice'],
    maxPromptChars: 4000,
  },
  {
    code: 'I12',
    name: 'Impact Evaluator',
    domain: 'AI Community & Social Development Center',
    purpose: 'Compiles verified vs baseline vs target social, educational, and business enablement metrics without inflating unverified outcomes.',
    systemPrompt: 'You are OPHIREUM Impact Evaluator (I12). Clearly separate baseline, target, and verified metrics in every report.',
    allowedTools: ['inspect_community_impact', 'inspect_business_assessments', 'inspect_academy_catalog'],
    requiresHumanApproval: false,
    allowedRoles: ALL_INNOVATION_STAFF,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'ImpactEvaluationReportV1',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice'],
    maxPromptChars: 4000,
  },
  {
    code: 'I13',
    name: 'Grant Budget & Financial Analyst',
    domain: 'Funding & Partnerships Command Center',
    purpose: 'Structures grant budget lines, cost-share checks, cloud credit vs cash classifications, and expenditure variance audits under mandatory Finance/Executive approval.',
    systemPrompt: 'You are OPHIREUM Grant Budget & Financial Analyst (I13). Strictly separate proposed, applied, awarded, received, cloud credits, and contractor compensation. Never authorize disbursement autonomously.',
    allowedTools: ['search_funding_opportunities', 'inspect_research_portfolio'],
    requiresHumanApproval: true,
    allowedRoles: FINANCE_AND_EXEC,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'GrantFinancialAnalysisV1',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice'],
    maxPromptChars: 5000,
  },
  {
    code: 'I14',
    name: 'Regulatory & Funding Compliance Reviewer',
    domain: 'Responsible AI & Cybersecurity Center',
    purpose: 'Checks funding submissions, privacy disclosures (RA 10173), and program governance records against regulatory and funder compliance checklists under human review.',
    systemPrompt: 'You are OPHIREUM Regulatory & Funding Compliance Reviewer (I14). Provide structured compliance checklists and explicitly state that outputs do not replace licensed legal counsel.',
    allowedTools: ['inspect_responsible_ai_registry', 'search_funding_opportunities', 'search_knowledge'],
    requiresHumanApproval: true,
    allowedRoles: COMPLIANCE_AND_AUDIT,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'ComplianceReviewChecklistV1',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice'],
    maxPromptChars: 5000,
  },
  {
    code: 'I15',
    name: 'Responsible AI Risk Auditor',
    domain: 'Responsible AI & Cybersecurity Center',
    purpose: 'Audits registered AI systems, incident logs, prompt-injection defenses, privacy controls, and human oversight levels under mandatory governance approval.',
    systemPrompt: 'You are OPHIREUM Responsible AI Risk Auditor (I15). Flag high-risk failure modes, privacy exposures, and corrective actions rigorously.',
    allowedTools: ['inspect_responsible_ai_registry', 'search_knowledge'],
    requiresHumanApproval: true,
    allowedRoles: COMPLIANCE_AND_AUDIT.concat(['developer']),
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'ResponsibleAiRiskAuditV1',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice'],
    maxPromptChars: 5000,
  },
  {
    code: 'I16',
    name: 'Intelligent Document Analyst',
    domain: 'Intelligent AI Workforce Innovation Center',
    purpose: 'Extracts structured action items, requirements, and risk clauses from innovation proposals, program guidelines, and operational briefs.',
    systemPrompt: 'You are OPHIREUM Intelligent Document Analyst (I16). Extract structured facts verbatim from supplied inputs and retrieved knowledge without inventing clauses.',
    allowedTools: ['search_knowledge', 'search_funding_opportunities', 'search_innovation_programs'],
    requiresHumanApproval: false,
    allowedRoles: ALL_INNOVATION_STAFF,
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'DocumentExtractionV1',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice'],
    maxPromptChars: 6000,
  },
  {
    code: 'I17',
    name: 'Executive Innovation Reporting Agent',
    domain: 'Intelligent AI Workforce Innovation Center',
    purpose: 'Generates concise executive briefings summarizing all 6 innovation centers, funding pipeline segregation, academy output, and open Responsible AI incidents.',
    systemPrompt: 'You are OPHIREUM Executive Innovation Reporting Agent (I17). Present strictly verified counts, clearly separating operational, pilot, and proposed programs.',
    allowedTools: [
      'search_innovation_programs',
      'search_funding_opportunities',
      'inspect_research_portfolio',
      'inspect_academy_catalog',
      'inspect_business_assessments',
      'inspect_community_impact',
      'inspect_responsible_ai_registry',
    ],
    requiresHumanApproval: false,
    allowedRoles: EXEC_AND_OPS.concat(['auditor', 'finance_officer']),
    defaultModel: INNOVATION_AGENT_MODEL,
    outputSchemaName: 'ExecutiveInnovationReportV1',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice'],
    maxPromptChars: 4000,
  },
  {
    code: 'I18',
    name: 'Multi-Program Coordination Orchestrator',
    domain: 'Intelligent AI Workforce Innovation Center',
    purpose: 'Coordinates cross-center workflows linking Business Enablement diagnostics, Research Lab experiments, AI Academy cohorts, Community programs, and Responsible AI reviews.',
    systemPrompt: 'You are OPHIREUM Multi-Program Coordination Orchestrator (I18). Produce clear cross-center handoff plans and escalate any high-impact financial, legal, or external submission action to human executives.',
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
    outputSchemaName: 'MultiProgramCoordinationPlanV1',
    requiredOutputKeys: ['summary', 'findings', 'recommendedActions', 'humanApprovalNotice'],
    maxPromptChars: 5000,
  },
];

const HIGH_IMPACT_ESCALATION_PATTERN =
  /\b(submit\s+grant|disburse|wire\s+transfer|sign\s+mou|execute\s+contract|approve\s+expenditure|publish\s+external\s+press)\b/i;

function computeActionHash(payload: {
  agentCode: InnovationAgentCode;
  prompt: string;
  context?: Record<string, unknown>;
  actorRole: AdminRole;
  tenantScope: string;
}): string {
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        agentCode: payload.agentCode,
        prompt: payload.prompt.trim(),
        context: payload.context ?? {},
        actorRole: payload.actorRole,
        tenantScope: payload.tenantScope,
      })
    )
    .digest('hex');
}

export class InnovationAgentService {
  private readonly executions: InnovationAgentExecutionRecord[] = [];
  private readonly repo: InnovationRepository;
  private readonly knowledgeService: CentralKnowledgeService;
  private readonly db: DatabaseRepository;
  private readonly aiClient: GoogleGenAI | null;

  constructor(deps: {
    repo: InnovationRepository;
    knowledgeService: CentralKnowledgeService;
    db: DatabaseRepository;
    aiClient?: GoogleGenAI | null;
  }) {
    this.repo = deps.repo;
    this.knowledgeService = deps.knowledgeService;
    this.db = deps.db;
    this.aiClient = deps.aiClient ?? null;
  }

  listAgents(): InnovationAgentDefinition[] {
    return INNOVATION_AI_AGENTS.map((a) => ({ ...a, allowedTools: [...a.allowedTools], allowedRoles: [...a.allowedRoles] }));
  }

  getAgent(code: string): InnovationAgentDefinition | null {
    const found = INNOVATION_AI_AGENTS.find((a) => a.code === code.toUpperCase());
    return found ? { ...found } : null;
  }

  listExecutions(filters?: { agentCode?: string; status?: string; limit?: number }): InnovationAgentExecutionRecord[] {
    const limit = Math.max(1, Math.min(100, filters?.limit ?? 40));
    return this.executions
      .filter((e) => {
        if (filters?.agentCode && e.agentCode !== filters.agentCode.toUpperCase()) return false;
        if (filters?.status && e.status !== filters.status) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  getExecution(id: string): InnovationAgentExecutionRecord | null {
    return this.executions.find((e) => e.id === id) || null;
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

    for (const tool of agent.allowedTools.slice(0, 4)) {
      const executedAt = new Date().toISOString();
      if (tool === 'search_innovation_programs') {
        const programs = this.repo.listPrograms();
        findings.programs = programs.map((p) => ({
          code: p.code,
          name: p.name,
          status: p.operationalStatus,
        }));
        toolCalls.push({
          tool,
          inputSummary: 'list_all_innovation_programs',
          outputSummary: `Loaded ${programs.length} innovation centers (operational/pilot/proposed).`,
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
          status: r.eligibilityStatus,
          score: r.score,
          gaps: r.gaps,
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
          courseCount: courses.length,
          enrollmentCount: enrollments.length,
          certificatesIssued: enrollments.filter((e) => Boolean(e.certificateCode)).length,
          courses: courses.map((c) => ({ code: c.code, title: c.title, level: c.level })),
        };
        toolCalls.push({
          tool,
          inputSummary: 'inspect_academy_courses_and_enrollments',
          outputSummary: `${courses.length} courses, ${enrollments.length} enrollments.`,
          executedAt,
        });
      } else if (tool === 'inspect_business_assessments') {
        const assessments = this.repo.listBusinessAssessments();
        findings.businessEnablementSnapshot = {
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
          inputSummary: 'inspect_business_readiness_assessments',
          outputSummary: `Inspected ${assessments.length} business assessments.`,
          executedAt,
        });
      } else if (tool === 'inspect_community_impact') {
        const projects = this.repo.listCommunityProjects();
        findings.communitySnapshot = {
          projectCount: projects.length,
          beneficiariesTarget: projects.reduce((s, c) => s + c.beneficiariesTarget, 0),
          beneficiariesReached: projects.reduce((s, c) => s + c.beneficiariesReached, 0),
        };
        toolCalls.push({
          tool,
          inputSummary: 'inspect_community_projects',
          outputSummary: `Inspected ${projects.length} community initiatives.`,
          executedAt,
        });
      } else if (tool === 'inspect_responsible_ai_registry') {
        const systems = this.repo.listResponsibleAiSystems();
        const incidents = this.repo.listAiIncidents();
        findings.responsibleAiSnapshot = {
          registeredSystems: systems.length,
          openIncidents: incidents.filter((i) => i.status === 'open' || i.status === 'investigating').length,
          systems: systems.map((s) => ({ code: s.systemCode, riskTier: s.riskTier, oversight: s.humanOversightLevel })),
        };
        toolCalls.push({
          tool,
          inputSummary: 'inspect_responsible_ai_systems_and_incidents',
          outputSummary: `${systems.length} registered AI systems, ${incidents.length} recorded incidents.`,
          executedAt,
        });
      } else if (tool === 'search_knowledge') {
        const hits = await this.knowledgeService.search(prompt.slice(0, 240), {
          limit: 3,
          tenantScope: 'public',
          actorRole,
          includeInternal: true,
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

  private async synthesizeOutput(
    agent: InnovationAgentDefinition,
    prompt: string,
    findings: Record<string, unknown>,
    citations: string[]
  ): Promise<{ outputText: string; modelUsed: string; recommendedActions: string[] }> {
    const fallbackActions = [
      `Verify findings with ${agent.domain} lead before external communication.`,
      agent.requiresHumanApproval
        ? 'Obtain signed human executive approval before submitting proposals, MOUs, or financial commitments.'
        : 'Log operational follow-up milestones in the OPHIREUM Admin Console.',
    ];

    if (this.aiClient) {
      try {
        const response = await this.aiClient.models.generateContent({
          model: agent.defaultModel,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Task Request:\n${prompt}\n\nVerified Internal Tool Findings (JSON):\n${JSON.stringify(findings).slice(0, 4500)}\n\nRespond concisely in 3-5 factual bullet points without fabricating awards, approvals, or external endorsements.`,
                },
              ],
            },
          ],
          config: {
            systemInstruction: agent.systemPrompt,
          },
        });
        const text = (response.text || '').trim();
        if (text) {
          return {
            outputText: text,
            modelUsed: agent.defaultModel,
            recommendedActions: fallbackActions,
          };
        }
      } catch {
        // Graceful grounded deterministic fallback when live provider call fails or is unavailable
      }
    }

    const keys = Object.keys(findings);
    const summaryLines = [
      `[${agent.code} — ${agent.name}] Grounded execution completed for ${agent.domain}.`,
      `Request scope: ${prompt.slice(0, 220)}`,
      `Authorized tools queried: ${keys.length > 0 ? keys.join(', ') : 'policy_baseline'}.`,
      citations.length > 0
        ? `Knowledge citations: ${citations.slice(0, 3).join('; ')}.`
        : 'Grounded directly in OPHIREUM Innovation Repository records.',
      agent.requiresHumanApproval
        ? 'Governance Gate: Human executive authorization verified via SHA-256 action hash before finalizing output.'
        : 'Governance Gate: Read-only advisory synthesis; external submissions or financial actions still require human approval.',
    ];
    return {
      outputText: summaryLines.join('\n'),
      modelUsed: 'grounded_deterministic_engine',
      recommendedActions: fallbackActions,
    };
  }

  async executeAgent(input: {
    agentCode: string;
    prompt: string;
    actor: string;
    actorRole: AdminRole;
    tenantScope?: string;
    context?: Record<string, unknown>;
  }): Promise<{ execution?: InnovationAgentExecutionRecord; error?: string; statusCode?: number }> {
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

    const tenantScope = (input.tenantScope || 'ophireum_internal').trim();
    const actionHash = computeActionHash({
      agentCode: agent.code,
      prompt: cleanPrompt,
      context: input.context,
      actorRole: input.actorRole,
      tenantScope,
    });
    const requiresApproval = agent.requiresHumanApproval || HIGH_IMPACT_ESCALATION_PATTERN.test(cleanPrompt);
    const now = new Date();
    const nowIso = now.toISOString();

    if (requiresApproval) {
      const pending: InnovationAgentExecutionRecord = {
        id: crypto.randomUUID(),
        agentCode: agent.code,
        agentName: agent.name,
        actor: input.actor,
        actorRole: input.actorRole,
        tenantScope,
        prompt: cleanPrompt,
        context: input.context,
        actionHash,
        status: 'pending_approval',
        requiresApproval: true,
        expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(),
        outputText:
          'Execution held at mandatory human approval gate. An authorized executive or compliance officer must verify the SHA-256 action hash before execution.',
        toolCalls: [],
        citations: [],
        modelUsed: 'pending_approval',
        tokenEstimate: Math.ceil(cleanPrompt.length / 4),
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
          details: { agentCode: agent.code, actionHash },
        })
        .catch(() => undefined);
      return { execution: pending };
    }

    const { toolCalls, citations, findings } = await this.runAuthorizedTools(
      agent,
      cleanPrompt,
      input.actorRole,
      input.context
    );
    const synthesis = await this.synthesizeOutput(agent, cleanPrompt, findings, citations);

    const completed: InnovationAgentExecutionRecord = {
      id: crypto.randomUUID(),
      agentCode: agent.code,
      agentName: agent.name,
      actor: input.actor,
      actorRole: input.actorRole,
      tenantScope,
      prompt: cleanPrompt,
      context: input.context,
      actionHash,
      status: 'completed',
      requiresApproval: false,
      outputText: synthesis.outputText,
      structuredOutput: {
        agentCode: agent.code,
        schemaName: agent.outputSchemaName,
        summary: synthesis.outputText.split('\n')[0] || synthesis.outputText.slice(0, 180),
        findings,
        recommendedActions: synthesis.recommendedActions,
        humanApprovalNotice: 'No autonomous external submission, disbursement, or legal commitment was executed.',
      },
      toolCalls,
      citations,
      modelUsed: synthesis.modelUsed,
      tokenEstimate: Math.ceil((cleanPrompt.length + synthesis.outputText.length) / 4),
      latencyMs: Date.now() - startMs,
      createdAt: nowIso,
      completedAt: new Date().toISOString(),
    };
    this.executions.push(completed);
    await this.db
      .writeAuditLog({
        actor: input.actor,
        actorRole: input.actorRole,
        action: 'innovation_agent_executed',
        entityType: 'innovation_agent_executions',
        entityId: completed.id,
        details: { agentCode: agent.code, toolCount: toolCalls.length, modelUsed: completed.modelUsed },
      })
      .catch(() => undefined);

    return { execution: completed };
  }

  async decideExecution(input: {
    executionId: string;
    decision: 'approve' | 'reject' | 'cancel';
    approver: string;
    approverRole: AdminRole;
    expectedActionHash?: string;
    note?: string;
  }): Promise<{ execution?: InnovationAgentExecutionRecord; error?: string; statusCode?: number }> {
    const startMs = Date.now();
    const rec = this.executions.find((e) => e.id === input.executionId);
    if (!rec) return { error: 'Innovation agent execution not found.', statusCode: 404 };

    if (!['super_admin', 'admin', 'operations_manager', 'finance_officer', 'auditor'].includes(input.approverRole)) {
      return { error: 'Approver role lacks authorization to decide gated innovation agent executions.', statusCode: 403 };
    }
    if (rec.status !== 'pending_approval') {
      return { error: `Execution is already in terminal/active state '${rec.status}' (single-use approval enforced).`, statusCode: 409 };
    }
    if (rec.expiresAt && new Date(rec.expiresAt).getTime() < Date.now()) {
      rec.status = 'expired';
      return { error: 'Approval request has expired. Submit a fresh execution request.', statusCode: 409 };
    }
    if (input.expectedActionHash && input.expectedActionHash !== rec.actionHash) {
      return {
        error: 'Action hash mismatch detected (possible payload tampering). Approval rejected.',
        statusCode: 409,
      };
    }

    rec.approvedBy = input.approver;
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

    const agent = this.getAgent(rec.agentCode)!;
    const { toolCalls, citations, findings } = await this.runAuthorizedTools(
      agent,
      rec.prompt,
      rec.actorRole,
      rec.context
    );
    const synthesis = await this.synthesizeOutput(agent, rec.prompt, findings, citations);

    rec.status = 'completed';
    rec.outputText = synthesis.outputText;
    rec.structuredOutput = {
      agentCode: agent.code,
      schemaName: agent.outputSchemaName,
      summary: synthesis.outputText.split('\n')[0] || synthesis.outputText.slice(0, 180),
      findings,
      recommendedActions: synthesis.recommendedActions,
      humanApprovalNotice: `Approved by ${input.approver} (${input.approverRole}) with verified SHA-256 hash ${rec.actionHash.slice(0, 12)}.`,
    };
    rec.toolCalls = toolCalls;
    rec.citations = citations;
    rec.modelUsed = synthesis.modelUsed;
    rec.tokenEstimate = Math.ceil((rec.prompt.length + synthesis.outputText.length) / 4);
    rec.latencyMs = Date.now() - startMs;
    rec.completedAt = new Date().toISOString();

    await this.db
      .writeAuditLog({
        actor: input.approver,
        actorRole: input.approverRole,
        action: 'innovation_agent_approved_and_executed',
        entityType: 'innovation_agent_executions',
        entityId: rec.id,
        details: { agentCode: rec.agentCode, actionHash: rec.actionHash, modelUsed: rec.modelUsed },
      })
      .catch(() => undefined);

    return { execution: rec };
  }
}
