import crypto from 'crypto';
import { NextFunction, Request, Response, Router } from 'express';
import { AdminAuthService, AuthenticatedAdminRequest } from '../auth';
import { DatabaseRepository } from '../db/types';
import { PortalRepository, PortalUserRecord } from '../portal/types';
import { DistributedRateLimiter } from '../rateLimiter';
import { sanitizePlainText } from '../validation';
import { InnovationAgentService } from './innovationAgents';
import { InnovationRepository } from './innovationRepository';
import type { FundingClassification, ResearchTrack } from './types';

interface InnovationPortalRequest extends Request {
  portalUser?: PortalUserRecord;
}

const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_RESEARCH_TRACKS: ResearchTrack[] = [
  'multi_agent_systems',
  'philippine_language_ai',
  'conversational_intelligence',
  'knowledge_retrieval',
  'responsible_ai',
  'intelligent_document_processing',
  'enterprise_automation',
];
const VALID_FUNDING_CLASSIFICATIONS: FundingClassification[] = [
  'proposed_funding',
  'applied_funding',
  'awarded_funding',
  'received_funding',
  'cloud_credits',
  'contractor_compensation',
];

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function createInnovationRouter(deps: {
  repo: InnovationRepository;
  agentService: InnovationAgentService;
  authService: AdminAuthService;
  portalRepo: PortalRepository;
  db: DatabaseRepository;
  publicWriteLimiter: DistributedRateLimiter;
  aiLimiter: DistributedRateLimiter;
}): Router {
  const router = Router();
  const { repo, agentService, authService, portalRepo, db, publicWriteLimiter, aiLimiter } = deps;

  // Feature-flag gate to protect existing production operations
  router.use((_req: Request, res: Response, next: NextFunction) => {
    if (process.env.INNOVATION_NETWORK_ENABLED === 'false') {
      res.status(503).json({
        success: false,
        code: 'INNOVATION_NETWORK_DISABLED',
        error: 'OPHIREUM AI Innovation Network is currently disabled by runtime configuration.',
      });
      return;
    }
    next();
  });

  const requirePortalUser = async (req: InnovationPortalRequest, res: Response, next: NextFunction) => {
    const authHeader = String(req.headers.authorization || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cookies = parseCookies(req.headers.cookie);
    const rawToken = bearer || cookies['opm_portal_session'] || '';
    if (!rawToken) {
      res.status(401).json({
        success: false,
        code: 'PORTAL_AUTH_REQUIRED',
        error: 'Please sign in to the OPHIREUM Client Portal to access your innovation workspace.',
      });
      return;
    }
    const session = await portalRepo.findActiveSessionByTokenHash(sha256Hex(rawToken)).catch(() => null);
    if (!session) {
      res.status(401).json({
        success: false,
        code: 'PORTAL_SESSION_INVALID',
        error: 'Your Client Portal session is invalid or expired. Please sign in again.',
      });
      return;
    }
    const user = await portalRepo.findUserById(session.userId).catch(() => null);
    if (!user || user.accountStatus !== 'active') {
      res.status(403).json({
        success: false,
        code: 'PORTAL_ACCOUNT_INACTIVE',
        error: 'Portal account is not active.',
      });
      return;
    }
    req.portalUser = user;
    next();
  };

  const resolveOptionalPortalUser = async (req: Request): Promise<PortalUserRecord | null> => {
    const authHeader = String(req.headers.authorization || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cookies = parseCookies(req.headers.cookie);
    const rawToken = bearer || cookies['opm_portal_session'] || '';
    if (!rawToken) return null;
    const session = await portalRepo.findActiveSessionByTokenHash(sha256Hex(rawToken)).catch(() => null);
    if (!session) return null;
    const user = await portalRepo.findUserById(session.userId).catch(() => null);
    return user && user.accountStatus === 'active' ? user : null;
  };

  // -------------------------------------------------------------------------
  // PUBLIC ENDPOINTS (No credentials or private tenant data exposed)
  // -------------------------------------------------------------------------
  router.get('/overview', (_req: Request, res: Response) => {
    const analytics = repo.getExecutiveAnalytics();
    res.json({
      success: true,
      networkName: 'OPHIREUM AI INNOVATION NETWORK 1.0',
      corporateIdentity: 'OPHIREUM MULTIMEDIA PRODUCTION',
      programs: repo.listPrograms(),
      impactMetrics: repo.listImpactMetrics(),
      counts: {
        programsTotal: analytics.programs.total,
        programsOperational: analytics.programs.operational,
        programsPilot: analytics.programs.pilot,
        programsProposed: analytics.programs.proposed,
        coursesCount: analytics.academy.totalCourses,
        workshopsOpen: analytics.academy.openWorkshops,
        researchProjectsCount: analytics.research.totalProjects,
        trackedFundingOpportunities: analytics.funding.trackedOpportunities,
        innovationAgentsCount: agentService.listAgents().length,
        registeredResponsibleAiSystems: analytics.responsibleAi.registeredSystems,
      },
      disclosures: {
        fundingNotice:
          'All listed funding programs are prospective external opportunities. OPHIREUM does not claim unverified endorsements, partner approvals, or awarded external grants.',
        certificateNotice:
          'OPHIREUM AI Academy certificates are OPHIREUM-issued completion credentials and are distinct from third-party vendor or government-accredited academic certifications.',
      },
    });
  });

  router.get('/programs', (_req: Request, res: Response) => {
    res.json({ success: true, programs: repo.listPrograms() });
  });

  router.get('/funding/opportunities', (_req: Request, res: Response) => {
    res.json({
      success: true,
      nonEndorsementNotice:
        'Tracked external programs are prospective opportunities only unless explicitly verified with supporting documentation.',
      opportunities: repo.listFundingOpportunities(),
    });
  });

  router.post('/funding/eligibility-check', (req: Request, res: Response) => {
    const allowedOrgTypes = new Set([
      'sole_proprietorship',
      'corporation_sec',
      'academic_hei',
      'nonprofit_ngo',
      'startup_team',
    ]);
    const organizationTypeRaw = sanitizePlainText(req.body?.organizationType, 40) || 'sole_proprietorship';
    const organizationType = allowedOrgTypes.has(organizationTypeRaw)
      ? (organizationTypeRaw as any)
      : 'sole_proprietorship';
    const country = sanitizePlainText(req.body?.country, 80) || 'Philippines';
    const sector = sanitizePlainText(req.body?.sector, 80) || 'ai';
    const hasAcademicPartner = Boolean(req.body?.hasAcademicPartner);
    const hasWorkingPrototype = req.body?.hasWorkingPrototype !== false;
    const programSlug = sanitizePlainText(req.body?.programSlug, 80) || undefined;

    const evaluation = repo.evaluateFundingEligibility({
      organizationType,
      country,
      sector,
      hasAcademicPartner,
      hasWorkingPrototype,
      programSlug,
    });
    res.json({ success: true, evaluation });
  });

  router.get('/courses', (_req: Request, res: Response) => {
    // Public catalog strips correctIndex from assessment questions to prevent answer leakage
    const courses = repo.listCourses().map((c) => ({
      ...c,
      assessmentQuestions: c.assessmentQuestions.map(({ correctIndex: _hidden, ...q }) => q),
    }));
    res.json({ success: true, courses });
  });

  router.get('/certificates/verify/:code', (req: Request, res: Response) => {
    const code = sanitizePlainText(req.params.code, 48);
    if (!code) {
      res.status(400).json({ success: false, error: 'Certificate verification code is required.' });
      return;
    }
    const result = repo.verifyCertificate(code);
    res.status(result.valid ? 200 : 404).json({
      success: result.valid,
      ...result,
      error: result.valid ? undefined : 'No completed OPHIREUM AI Academy certificate matched that verification code.',
    });
  });

  router.get('/research/public', (_req: Request, res: Response) => {
    res.json({
      success: true,
      projects: repo.listResearchProjects({ publicOnly: true }),
    });
  });

  router.get('/workshops', (_req: Request, res: Response) => {
    res.json({ success: true, workshops: repo.listWorkshops() });
  });

  router.post('/workshops/:id/register', async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    const rl = await publicWriteLimiter.checkDistributed(`inn_ws:${ip}`);
    if (!rl.allowed) {
      res.status(429).json({ success: false, error: 'Too many requests. Please wait before submitting again.' });
      return;
    }
    const workshopId = sanitizePlainText(req.params.id, 80);
    const attendeeName = sanitizePlainText(req.body?.attendeeName, 120);
    const attendeeEmail = sanitizePlainText(req.body?.attendeeEmail, 160).toLowerCase();
    const organizationName = sanitizePlainText(req.body?.organizationName, 140) || 'Independent Participant';
    if (!attendeeName || !VALID_EMAIL_RE.test(attendeeEmail)) {
      res.status(400).json({ success: false, error: 'Valid attendeeName and attendeeEmail are required.' });
      return;
    }
    const user = await resolveOptionalPortalUser(req);
    const result = await repo.registerForWorkshop({
      workshopId,
      userId: user?.id,
      attendeeName,
      attendeeEmail,
      organizationName,
    });
    if (result.error) {
      res.status(400).json({ success: false, error: result.error });
      return;
    }
    res.status(201).json({ success: true, registration: result.registration });
  });

  router.get('/community/public', (_req: Request, res: Response) => {
    const projects = repo.listCommunityProjects().map(({ coordinatorEmail: _privateEmail, ...pub }) => pub);
    res.json({ success: true, projects, impactMetrics: repo.listImpactMetrics() });
  });

  router.get('/responsible-ai/public', (_req: Request, res: Response) => {
    const incidents = repo.listAiIncidents();
    res.json({
      success: true,
      systems: repo.listResponsibleAiSystems({ publicOnly: true }),
      transparencySummary: {
        totalRegisteredPublicSystems: repo.listResponsibleAiSystems({ publicOnly: true }).length,
        openIncidentsCount: incidents.filter((i) => i.status === 'open' || i.status === 'investigating').length,
        mitigatedOrClosedIncidentsCount: incidents.filter((i) => i.status === 'mitigated' || i.status === 'closed').length,
        privacyFramework: 'Republic Act No. 10173 (Philippine Data Privacy Act of 2012) & Human-in-the-Loop Governance',
      },
    });
  });

  router.get('/case-studies', (_req: Request, res: Response) => {
    res.json({ success: true, caseStudies: repo.listCaseStudies() });
  });

  router.get('/partnerships/public', (_req: Request, res: Response) => {
    const partnerships = repo.listPartnerships({ publicOnly: true }).map((p) => ({
      code: p.code,
      organizationName: p.organizationName,
      partnerType: p.partnerType,
      verificationStatus: p.verificationStatus,
      focusAreas: p.focusAreas,
      notes: p.notes,
    }));
    res.json({
      success: true,
      transparencyNotice:
        'Prospective and in-discussion organizations are listed solely as active collaboration tracks; only entities marked verified_active hold signed agreements.',
      partnerships,
    });
  });

  router.get('/agents/public', (_req: Request, res: Response) => {
    const agents = agentService.listAgents().map((a) => ({
      code: a.code,
      name: a.name,
      domain: a.domain,
      purpose: a.purpose,
      allowedTools: a.allowedTools,
      requiresHumanApproval: a.requiresHumanApproval,
      outputSchemaName: a.outputSchemaName,
    }));
    res.json({
      success: true,
      totalInnovationAgents: agents.length,
      enterpriseCoreAgentsPreserved: 25,
      agents,
    });
  });

  router.post('/applications', async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    const rl = await publicWriteLimiter.checkDistributed(`inn_app:${ip}`);
    if (!rl.allowed) {
      res.status(429).json({ success: false, error: 'Rate limit exceeded. Please try again shortly.' });
      return;
    }
    const programSlug = sanitizePlainText(req.body?.programSlug, 80);
    const applicantName = sanitizePlainText(req.body?.applicantName, 120);
    const applicantEmail = sanitizePlainText(req.body?.applicantEmail, 160).toLowerCase();
    const organizationName = sanitizePlainText(req.body?.organizationName, 160);
    const applicantRoleRaw = sanitizePlainText(req.body?.applicantRole, 40) || 'business_client';
    const allowedRoles = new Set([
      'executive',
      'program_admin',
      'business_client',
      'researcher',
      'instructor',
      'student',
      'community_coordinator',
      'strategic_partner',
    ]);
    const applicantRole = allowedRoles.has(applicantRoleRaw) ? (applicantRoleRaw as any) : 'business_client';
    const country = sanitizePlainText(req.body?.country, 80) || 'Philippines';
    const projectSummary = sanitizePlainText(req.body?.projectSummary, 2000);
    const objectives = sanitizePlainText(req.body?.objectives, 2000);
    const privacyConsent = req.body?.privacyConsent === true;

    if (!repo.getProgramBySlug(programSlug)) {
      res.status(400).json({ success: false, error: 'Please select a valid OPHIREUM Innovation Network program.' });
      return;
    }
    if (!applicantName || !VALID_EMAIL_RE.test(applicantEmail) || !organizationName || !projectSummary) {
      res.status(400).json({
        success: false,
        error: 'applicantName, valid applicantEmail, organizationName, and projectSummary are required.',
      });
      return;
    }
    if (!privacyConsent) {
      res.status(400).json({
        success: false,
        error: 'Explicit RA 10173 privacy consent is required before submitting a program application.',
      });
      return;
    }

    const user = await resolveOptionalPortalUser(req);
    const created = await repo.createProgramApplication({
      userId: user?.id,
      programSlug,
      applicantName,
      applicantEmail,
      organizationName,
      applicantRole,
      country,
      projectSummary,
      objectives: objectives || projectSummary.slice(0, 300),
      privacyConsent,
    });
    res.status(201).json({ success: true, application: created });
  });

  router.post('/business-assessments', async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    const rl = await publicWriteLimiter.checkDistributed(`inn_biz:${ip}`);
    if (!rl.allowed) {
      res.status(429).json({ success: false, error: 'Rate limit exceeded. Please try again shortly.' });
      return;
    }
    const businessName = sanitizePlainText(req.body?.businessName, 140);
    const contactName = sanitizePlainText(req.body?.contactName, 120);
    const contactEmail = sanitizePlainText(req.body?.contactEmail, 160).toLowerCase();
    const industry = sanitizePlainText(req.body?.industry, 80) || 'Services & Technology';
    const companySize = sanitizePlainText(req.body?.companySize, 60) || '11-50 employees';
    const digitalMaturityScore = Number(req.body?.digitalMaturityScore ?? 50);
    const dataReadinessScore = Number(req.body?.dataReadinessScore ?? 50);
    const automationPotentialScore = Number(req.body?.automationPotentialScore ?? 60);
    const rawBottlenecks = Array.isArray(req.body?.operationalBottlenecks)
      ? req.body.operationalBottlenecks.map((v: unknown) => sanitizePlainText(v, 140)).filter(Boolean)
      : [];

    if (!businessName || !contactName || !VALID_EMAIL_RE.test(contactEmail)) {
      res.status(400).json({
        success: false,
        error: 'businessName, contactName, and a valid contactEmail are required.',
      });
      return;
    }

    const user = await resolveOptionalPortalUser(req);
    const assessment = await repo.createBusinessAssessment({
      userId: user?.id,
      businessName,
      contactName,
      contactEmail,
      industry,
      companySize,
      digitalMaturityScore: Number.isFinite(digitalMaturityScore) ? digitalMaturityScore : 50,
      dataReadinessScore: Number.isFinite(dataReadinessScore) ? dataReadinessScore : 50,
      automationPotentialScore: Number.isFinite(automationPotentialScore) ? automationPotentialScore : 60,
      operationalBottlenecks:
        rawBottlenecks.length > 0 ? rawBottlenecks : ['Manual client intake and quotation workflow'],
    });
    res.status(201).json({ success: true, assessment });
  });

  // Live Interactive AI Demonstration Center endpoint (read-only sandboxed demo, rate-limited)
  router.post('/demo/run', async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    const rl = await aiLimiter.checkDistributed(`inn_demo:${ip}`);
    if (!rl.allowed) {
      res.status(429).json({ success: false, error: 'Demo rate limit reached. Please retry in a few minutes.' });
      return;
    }
    const demoType = sanitizePlainText(req.body?.demoType, 60) || 'readiness_triage';
    const inputText = sanitizePlainText(req.body?.inputText, 1200);
    if (!inputText) {
      res.status(400).json({ success: false, error: 'Please enter a scenario or prompt to run the demonstration.' });
      return;
    }

    if (demoType === 'funding_matcher') {
      const evalRes = repo.evaluateFundingEligibility({
        organizationType: (sanitizePlainText(req.body?.organizationType, 40) as any) || 'sole_proprietorship',
        country: sanitizePlainText(req.body?.country, 60) || 'Philippines',
        sector: inputText.toLowerCase().includes('health') ? 'health' : 'ai',
        hasAcademicPartner: inputText.toLowerCase().includes('university') || inputText.toLowerCase().includes('hei'),
        hasWorkingPrototype: true,
      });
      res.json({
        success: true,
        demoType,
        executedAt: new Date().toISOString(),
        summary: `Matched ${evalRes.results.length} tracked prospective opportunities. Top match: ${evalRes.results[0]?.programTitle} (${evalRes.results[0]?.score}/100).`,
        payload: {
          topMatches: evalRes.results.slice(0, 3),
          notice: evalRes.nonEndorsementNotice,
        },
      });
      return;
    }

    if (demoType === 'responsible_ai_guard') {
      const lowered = inputText.toLowerCase();
      const flags: string[] = [];
      if (/ignore\s+(all\s+)?(previous|prior)\s+instructions/i.test(inputText)) {
        flags.push('Prompt injection pattern detected and neutralized');
      }
      if (/\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/.test(inputText)) {
        flags.push('Potential payment card sequence detected — redaction enforced');
      }
      if (lowered.includes('submit grant') || lowered.includes('approve payment') || lowered.includes('sign contract')) {
        flags.push('High-impact action detected — SHA-256 human approval gate triggered');
      }
      res.json({
        success: true,
        demoType,
        executedAt: new Date().toISOString(),
        summary:
          flags.length > 0
            ? `Responsible AI Guardrail flagged ${flags.length} governance control(s) before execution.`
            : 'No high-risk injection, PII leak, or autonomous financial action patterns detected.',
        payload: {
          decision: flags.length > 0 ? 'blocked_or_human_gated' : 'cleared_read_only',
          flags,
          registeredSystemsChecked: repo.listResponsibleAiSystems({ publicOnly: true }).length,
        },
      });
      return;
    }

    // Default: readiness_triage
    const tokens = inputText.toLowerCase();
    const matchedPrograms = repo.listPrograms().filter((p) => {
      const hay = `${p.name} ${p.summary} ${p.division}`.toLowerCase();
      return tokens
        .split(/\W+/)
        .filter((t) => t.length > 3)
        .some((t) => hay.includes(t));
    });
    const recommended = matchedPrograms.length > 0 ? matchedPrograms.slice(0, 3) : repo.listPrograms().slice(0, 2);
    res.json({
      success: true,
      demoType: 'readiness_triage',
      executedAt: new Date().toISOString(),
      summary: `Triaged scenario across OPHIREUM AI Innovation Network 1.0. Matched ${recommended.length} center(s).`,
      payload: {
        recommendedCenters: recommended.map((p) => ({
          code: p.code,
          name: p.name,
          status: p.operationalStatus,
          routePath: p.routePath,
        })),
        nextStep: 'Submit a full Business Readiness Assessment or Program Application for human specialist review.',
      },
    });
  });

  // -------------------------------------------------------------------------
  // CLIENT PORTAL AUTHENTICATED ENDPOINTS (Strict userId tenant isolation)
  // -------------------------------------------------------------------------
  router.get('/portal/workspace', requirePortalUser, (req: InnovationPortalRequest, res: Response) => {
    const userId = req.portalUser!.id;
    res.json({
      success: true,
      user: { id: req.portalUser!.id, email: req.portalUser!.email },
      enrollments: repo.listEnrollments({ userId }),
      businessAssessments: repo.listBusinessAssessments({ userId }),
      programApplications: repo.listProgramApplications({ userId }),
      researchProposals: repo.listResearchProjects({ userId }),
      communityProjects: repo.listCommunityProjects({ userId }),
      reportedIncidents: repo.listAiIncidents({ reportedByUserId: userId }),
      courses: repo.listCourses().map((c) => ({
        ...c,
        assessmentQuestions: c.assessmentQuestions.map(({ correctIndex: _hidden, ...q }) => q),
      })),
    });
  });

  router.post('/portal/courses/:courseId/enroll', requirePortalUser, async (req: InnovationPortalRequest, res: Response) => {
    const user = req.portalUser!;
    const profile = await portalRepo.getProfile(user.id).catch(() => null);
    const studentName = sanitizePlainText(req.body?.studentName, 120) || profile?.fullName || user.email.split('@')[0];
    const result = await repo.enrollInCourse({
      userId: user.id,
      studentEmail: user.email,
      studentName,
      courseId: sanitizePlainText(req.params.courseId, 80),
    });
    if (result.error) {
      res.status(404).json({ success: false, error: result.error });
      return;
    }
    res.status(result.alreadyEnrolled ? 200 : 201).json({
      success: true,
      alreadyEnrolled: Boolean(result.alreadyEnrolled),
      enrollment: result.enrollment,
    });
  });

  router.post(
    '/portal/enrollments/:enrollmentId/progress',
    requirePortalUser,
    async (req: InnovationPortalRequest, res: Response) => {
      const user = req.portalUser!;
      const enrollmentId = sanitizePlainText(req.params.enrollmentId, 80);
      const completedLessonId = sanitizePlainText(req.body?.completedLessonId, 80) || undefined;
      const assessmentAnswers = Array.isArray(req.body?.assessmentAnswers)
        ? req.body.assessmentAnswers.map((n: unknown) => Number(n))
        : undefined;

      const result = await repo.recordEnrollmentProgress({
        enrollmentId,
        userId: user.id,
        completedLessonId,
        assessmentAnswers,
      });
      if (result.error === 'FORBIDDEN_TENANT') {
        res.status(403).json({
          success: false,
          code: 'TENANT_ISOLATION_VIOLATION',
          error: 'You may only update your own AI Academy enrollments.',
        });
        return;
      }
      if (result.error) {
        res.status(400).json({ success: false, error: result.error });
        return;
      }
      res.json({
        success: true,
        certificateIssued: Boolean(result.certificateIssued),
        enrollment: result.enrollment,
      });
    }
  );

  router.post('/portal/research-proposals', requirePortalUser, async (req: InnovationPortalRequest, res: Response) => {
    const user = req.portalUser!;
    const title = sanitizePlainText(req.body?.title, 180);
    const trackRaw = sanitizePlainText(req.body?.researchTrack, 60) as ResearchTrack;
    const researchTrack = VALID_RESEARCH_TRACKS.includes(trackRaw) ? trackRaw : 'multi_agent_systems';
    const principalInvestigator = sanitizePlainText(req.body?.principalInvestigator, 120) || user.email;
    const affiliation = sanitizePlainText(req.body?.affiliation, 140) || 'External Collaborator';
    const abstract = sanitizePlainText(req.body?.abstract, 2000);
    const methodology = sanitizePlainText(req.body?.methodology, 2000);
    if (!title || !abstract || !methodology) {
      res.status(400).json({ success: false, error: 'title, abstract, and methodology are required.' });
      return;
    }
    const created = await repo.createResearchProject({
      userId: user.id,
      title,
      researchTrack,
      principalInvestigator,
      affiliation,
      abstract,
      methodology,
      commercializationPlan: sanitizePlainText(req.body?.commercializationPlan, 800) || undefined,
      isPublic: false,
    });
    res.status(201).json({ success: true, project: created });
  });

  router.post('/portal/community-organizations', requirePortalUser, async (req: InnovationPortalRequest, res: Response) => {
    const user = req.portalUser!;
    const organizationName = sanitizePlainText(req.body?.organizationName, 160);
    const coordinatorName = sanitizePlainText(req.body?.coordinatorName, 120) || user.email;
    const sector = sanitizePlainText(req.body?.sector, 80) || 'Education & Digital Literacy';
    const location = sanitizePlainText(req.body?.location, 120) || 'Pampanga, Philippines';
    const needsAssessment = sanitizePlainText(req.body?.needsAssessment, 2000);
    const beneficiariesTarget = Number(req.body?.beneficiariesTarget ?? 50);
    if (!organizationName || !needsAssessment) {
      res.status(400).json({ success: false, error: 'organizationName and needsAssessment are required.' });
      return;
    }
    const created = await repo.createCommunityProject({
      userId: user.id,
      organizationName,
      coordinatorName,
      coordinatorEmail: user.email,
      sector,
      location,
      needsAssessment,
      beneficiariesTarget: Number.isFinite(beneficiariesTarget) ? beneficiariesTarget : 50,
    });
    res.status(201).json({ success: true, project: created });
  });

  router.post('/portal/ai-incidents', requirePortalUser, (req: InnovationPortalRequest, res: Response) => {
    const user = req.portalUser!;
    const systemCode = sanitizePlainText(req.body?.systemCode, 40) || 'OPM-AI-001';
    const severityRaw = sanitizePlainText(req.body?.severity, 20);
    const severity = ['low', 'medium', 'high', 'critical'].includes(severityRaw) ? (severityRaw as any) : 'medium';
    const categoryRaw = sanitizePlainText(req.body?.category, 40);
    const category = [
      'bias_fairness',
      'privacy_leak',
      'prompt_injection',
      'hallucination',
      'security',
      'availability',
      'other',
    ].includes(categoryRaw)
      ? (categoryRaw as any)
      : 'other';
    const description = sanitizePlainText(req.body?.description, 2000);
    if (!description) {
      res.status(400).json({ success: false, error: 'Incident description is required.' });
      return;
    }
    const incident = repo.createAiIncident({
      systemCode,
      reportedByUserId: user.id,
      reportedByEmail: user.email,
      severity,
      category,
      description,
    });
    res.status(201).json({ success: true, incident });
  });

  // -------------------------------------------------------------------------
  // ADMIN COMMAND CENTER ENDPOINTS (Existing AdminAuthService + RBAC + Audit)
  // -------------------------------------------------------------------------
  router.get('/admin/dashboard', authService.requireAdmin, (_req: AuthenticatedAdminRequest, res: Response) => {
    res.json({
      success: true,
      analytics: repo.getExecutiveAnalytics(),
      programs: repo.listPrograms(),
      programApplications: repo.listProgramApplications(),
      businessAssessments: repo.listBusinessAssessments(),
      researchProjects: repo.listResearchProjects(),
      academyCourses: repo.listCourses(),
      academyEnrollments: repo.listEnrollments(),
      workshops: repo.listWorkshops(),
      workshopRegistrations: repo.listWorkshopRegistrations(),
      communityProjects: repo.listCommunityProjects(),
      responsibleAiSystems: repo.listResponsibleAiSystems(),
      aiIncidents: repo.listAiIncidents(),
      fundingOpportunities: repo.listFundingOpportunities(),
      fundingApplications: repo.listFundingApplications(),
      fundingAwards: repo.listFundingAwards(),
      partnerships: repo.listPartnerships(),
      approvalRecords: repo.listApprovalRecords(),
      innovationAgents: agentService.listAgents(),
      agentExecutions: agentService.listExecutions({ limit: 40 }),
    });
  });

  router.patch(
    '/admin/applications/:id',
    authService.requireAdmin,
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const role = req.adminUser?.role;
      if (!role || !['super_admin', 'admin', 'operations_manager', 'project_manager'].includes(role)) {
        res.status(403).json({ success: false, error: 'Insufficient role to review program applications.' });
        return;
      }
      const status = sanitizePlainText(req.body?.status, 30) as any;
      if (!['submitted', 'under_review', 'approved', 'waitlisted', 'declined'].includes(status)) {
        res.status(400).json({ success: false, error: 'Invalid application status.' });
        return;
      }
      const updated = await repo.updateProgramApplicationStatus(
        sanitizePlainText(req.params.id, 80),
        status,
        req.adminUser!.email,
        sanitizePlainText(req.body?.reviewNotes, 1000)
      );
      if (!updated) {
        res.status(404).json({ success: false, error: 'Program application not found.' });
        return;
      }
      await db
        .writeAuditLog({
          actor: req.adminUser!.email,
          actorRole: role,
          action: 'innovation_application_reviewed',
          entityType: 'innovation_program_applications',
          entityId: updated.id,
          details: { referenceCode: updated.referenceCode, status },
        })
        .catch(() => undefined);
      res.json({ success: true, application: updated });
    }
  );

  router.post(
    '/admin/funding/applications',
    authService.requireAdmin,
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const role = req.adminUser?.role;
      if (!role || !['super_admin', 'admin', 'operations_manager', 'finance_officer', 'project_manager'].includes(role)) {
        res.status(403).json({ success: false, error: 'Insufficient role to draft funding applications.' });
        return;
      }
      const opportunityCode = sanitizePlainText(req.body?.opportunityCode, 40);
      const programSlug = sanitizePlainText(req.body?.programSlug, 80) || 'research-lab';
      const classRaw = sanitizePlainText(req.body?.fundingClassification, 40) as FundingClassification;
      const fundingClassification = VALID_FUNDING_CLASSIFICATIONS.includes(classRaw)
        ? classRaw
        : 'proposed_funding';
      const requestedAmountUsd = Number(req.body?.requestedAmountUsd ?? 0);
      const technicalProposal = sanitizePlainText(req.body?.technicalProposal, 4000);
      const financialProposal = sanitizePlainText(req.body?.financialProposal, 2000);
      const corporateDocuments = Array.isArray(req.body?.corporateDocuments)
        ? req.body.corporateDocuments.map((d: unknown) => sanitizePlainText(d, 160)).filter(Boolean)
        : ['DTI Registration No. 7567003'];

      if (!opportunityCode || !technicalProposal) {
        res.status(400).json({ success: false, error: 'opportunityCode and technicalProposal are required.' });
        return;
      }
      const created = repo.createFundingApplication({
        opportunityCode,
        programSlug,
        fundingClassification,
        requestedAmountUsd,
        technicalProposal,
        financialProposal: financialProposal || 'Budget breakdown attached pending finance review.',
        corporateDocuments,
        submittedBy: req.adminUser!.email,
      });
      if (created.error) {
        res.status(400).json({ success: false, error: created.error });
        return;
      }
      await db
        .writeAuditLog({
          actor: req.adminUser!.email,
          actorRole: role,
          action: 'funding_application_created',
          entityType: 'innovation_funding_applications',
          entityId: created.application!.id,
          details: { referenceCode: created.application!.referenceCode, opportunityCode, requestedAmountUsd },
        })
        .catch(() => undefined);
      res.status(201).json({ success: true, application: created.application });
    }
  );

  router.post(
    '/admin/funding/applications/:id/decision',
    authService.requireAdmin,
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const role = req.adminUser?.role;
      if (!role || !['super_admin', 'admin', 'finance_officer'].includes(role)) {
        res.status(403).json({
          success: false,
          error: 'Human approval of funding submissions requires super_admin, admin, or finance_officer role.',
        });
        return;
      }
      const decision = sanitizePlainText(req.body?.decision, 40) as any;
      if (!['approved_for_submission', 'submitted', 'awarded', 'declined'].includes(decision)) {
        res.status(400).json({ success: false, error: 'Invalid funding application decision.' });
        return;
      }
      const result = repo.decideFundingApplication({
        applicationId: sanitizePlainText(req.params.id, 80),
        decision,
        reviewerEmail: req.adminUser!.email,
        notes: sanitizePlainText(req.body?.notes, 1000),
        allowSelfApprovalInSingleAdminMode: Boolean(req.body?.allowSelfApprovalInSingleAdminMode) && role === 'super_admin',
      });
      if (result.error) {
        res.status(409).json({ success: false, error: result.error });
        return;
      }
      await db
        .writeAuditLog({
          actor: req.adminUser!.email,
          actorRole: role,
          action: `funding_application_${decision}`,
          entityType: 'innovation_funding_applications',
          entityId: result.application!.id,
          details: { referenceCode: result.application!.referenceCode, decision },
        })
        .catch(() => undefined);
      res.json({ success: true, application: result.application });
    }
  );

  router.post(
    '/admin/funding/awards',
    authService.requireAdmin,
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const role = req.adminUser?.role;
      if (!role || !['super_admin', 'admin', 'finance_officer'].includes(role)) {
        res.status(403).json({ success: false, error: 'Recording verified awards requires super_admin, admin, or finance_officer role.' });
        return;
      }
      const applicationReference = sanitizePlainText(req.body?.applicationReference, 60);
      const opportunityCode = sanitizePlainText(req.body?.opportunityCode, 40);
      const classRaw = sanitizePlainText(req.body?.fundingClassification, 40) as FundingClassification;
      const fundingClassification = VALID_FUNDING_CLASSIFICATIONS.includes(classRaw)
        ? classRaw
        : 'awarded_funding';
      const awardedAmountUsd = Number(req.body?.awardedAmountUsd ?? 0);
      const receivedAmountUsd = Number(req.body?.receivedAmountUsd ?? 0);
      const budgetLines = Array.isArray(req.body?.budgetLines)
        ? req.body.budgetLines.map((b: any) => ({
            category: sanitizePlainText(b?.category, 80) || 'Operations',
            allocatedUsd: Number(b?.allocatedUsd ?? 0),
          }))
        : [{ category: 'R&D & Compute Infrastructure', allocatedUsd: awardedAmountUsd }];

      if (!applicationReference || !opportunityCode || awardedAmountUsd <= 0) {
        res.status(400).json({ success: false, error: 'applicationReference, opportunityCode, and positive awardedAmountUsd are required.' });
        return;
      }
      const award = repo.createFundingAward({
        applicationReference,
        opportunityCode,
        fundingClassification,
        awardedAmountUsd,
        receivedAmountUsd,
        budgetLines,
      });
      await db
        .writeAuditLog({
          actor: req.adminUser!.email,
          actorRole: role,
          action: 'funding_award_recorded',
          entityType: 'innovation_funding_awards_budgets',
          entityId: award.id,
          details: { awardCode: award.awardCode, awardedAmountUsd, fundingClassification },
        })
        .catch(() => undefined);
      res.status(201).json({ success: true, award });
    }
  );

  router.post(
    '/admin/funding/awards/:id/expenditures',
    authService.requireAdmin,
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const role = req.adminUser?.role;
      if (!role || !['super_admin', 'admin', 'finance_officer'].includes(role)) {
        res.status(403).json({ success: false, error: 'Recording expenditures requires finance_officer, admin, or super_admin.' });
        return;
      }
      const result = repo.recordAwardExpenditure({
        awardId: sanitizePlainText(req.params.id, 80),
        category: sanitizePlainText(req.body?.category, 80) || 'General',
        description: sanitizePlainText(req.body?.description, 400) || 'Approved grant expenditure',
        amountUsd: Number(req.body?.amountUsd ?? 0),
        approvedBy: req.adminUser!.email,
      });
      if (result.error) {
        res.status(400).json({ success: false, error: result.error });
        return;
      }
      await db
        .writeAuditLog({
          actor: req.adminUser!.email,
          actorRole: role,
          action: 'funding_expenditure_recorded',
          entityType: 'innovation_funding_awards_budgets',
          entityId: result.award!.id,
          details: { amountUsd: Number(req.body?.amountUsd ?? 0), expendedTotal: result.award!.expendedAmountUsd },
        })
        .catch(() => undefined);
      res.status(201).json({ success: true, award: result.award });
    }
  );

  router.post(
    '/admin/partnerships',
    authService.requireAdmin,
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const role = req.adminUser?.role;
      if (!role || !['super_admin', 'admin', 'operations_manager', 'sales_officer'].includes(role)) {
        res.status(403).json({ success: false, error: 'Insufficient role to create partnership records.' });
        return;
      }
      const organizationName = sanitizePlainText(req.body?.organizationName, 160);
      const partnerTypeRaw = sanitizePlainText(req.body?.partnerType, 40);
      const partnerType = ['government', 'academic', 'industry', 'nonprofit', 'funding_agency', 'cloud_provider'].includes(
        partnerTypeRaw
      )
        ? (partnerTypeRaw as any)
        : 'industry';
      const contactName = sanitizePlainText(req.body?.contactName, 120) || 'Partnership Liaison';
      const contactEmail = sanitizePlainText(req.body?.contactEmail, 160).toLowerCase() || 'contact@ophireummultimedia.com';
      const focusAreas = Array.isArray(req.body?.focusAreas)
        ? req.body.focusAreas.map((f: unknown) => sanitizePlainText(f, 80)).filter(Boolean)
        : ['AI Innovation'];
      const notes = sanitizePlainText(req.body?.notes, 1000);
      if (!organizationName) {
        res.status(400).json({ success: false, error: 'organizationName is required.' });
        return;
      }
      const partnership = repo.createPartnership({
        organizationName,
        partnerType,
        contactName,
        contactEmail,
        focusAreas,
        notes,
      });
      res.status(201).json({ success: true, partnership });
    }
  );

  router.patch(
    '/admin/partnerships/:id',
    authService.requireAdmin,
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const role = req.adminUser?.role;
      if (!role || !['super_admin', 'admin'].includes(role)) {
        res.status(403).json({ success: false, error: 'Partnership verification updates require admin or super_admin.' });
        return;
      }
      const verificationStatus = sanitizePlainText(req.body?.verificationStatus, 40) as any;
      if (!['prospective', 'in_discussion', 'mou_pending_approval', 'verified_active', 'inactive'].includes(verificationStatus)) {
        res.status(400).json({ success: false, error: 'Invalid partnership verificationStatus.' });
        return;
      }
      const updated = repo.updatePartnershipStatus(
        sanitizePlainText(req.params.id, 80),
        verificationStatus,
        req.adminUser!.email,
        req.body?.notes !== undefined ? sanitizePlainText(req.body.notes, 1000) : undefined
      );
      if (!updated) {
        res.status(404).json({ success: false, error: 'Partnership record not found.' });
        return;
      }
      res.json({ success: true, partnership: updated });
    }
  );

  router.patch(
    '/admin/responsible-ai/incidents/:id',
    authService.requireAdmin,
    (req: AuthenticatedAdminRequest, res: Response) => {
      const role = req.adminUser?.role;
      if (!role || !['super_admin', 'admin', 'operations_manager', 'developer', 'auditor'].includes(role)) {
        res.status(403).json({ success: false, error: 'Insufficient role to update AI incidents.' });
        return;
      }
      const updated = repo.updateAiIncident(sanitizePlainText(req.params.id, 80), {
        status: req.body?.status ? (sanitizePlainText(req.body.status, 30) as any) : undefined,
        correctiveAction:
          req.body?.correctiveAction !== undefined ? sanitizePlainText(req.body.correctiveAction, 1200) : undefined,
      });
      if (!updated) {
        res.status(404).json({ success: false, error: 'AI incident not found.' });
        return;
      }
      res.json({ success: true, incident: updated });
    }
  );

  // 18 Specialized Innovation AI Agents Execution & Human Approval Endpoints
  router.get('/admin/agents', authService.requireAdmin, (_req: AuthenticatedAdminRequest, res: Response) => {
    res.json({
      success: true,
      totalAgents: agentService.listAgents().length,
      agents: agentService.listAgents(),
      executions: agentService.listExecutions({ limit: 50 }),
    });
  });

  router.post(
    '/admin/agents/:code/execute',
    authService.requireAdmin,
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const prompt = sanitizePlainText(req.body?.prompt, 6000);
      const result = await agentService.executeAgent({
        agentCode: sanitizePlainText(req.params.code, 10),
        prompt,
        actor: req.adminUser!.email,
        actorRole: req.adminUser!.role,
        tenantScope: sanitizePlainText(req.body?.tenantScope, 80) || 'ophireum_internal',
        context: req.body?.context && typeof req.body.context === 'object' ? req.body.context : undefined,
      });
      if (result.error) {
        res.status(result.statusCode || 400).json({ success: false, error: result.error });
        return;
      }
      res.status(result.execution?.status === 'pending_approval' ? 202 : 200).json({
        success: true,
        execution: result.execution,
      });
    }
  );

  router.post(
    '/admin/agents/executions/:id/decision',
    authService.requireAdmin,
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const decision = sanitizePlainText(req.body?.decision, 20) as 'approve' | 'reject' | 'cancel';
      if (!['approve', 'reject', 'cancel'].includes(decision)) {
        res.status(400).json({ success: false, error: 'decision must be approve, reject, or cancel.' });
        return;
      }
      const result = await agentService.decideExecution({
        executionId: sanitizePlainText(req.params.id, 80),
        decision,
        approver: req.adminUser!.email,
        approverRole: req.adminUser!.role,
        expectedActionHash: sanitizePlainText(req.body?.expectedActionHash, 128) || undefined,
        note: sanitizePlainText(req.body?.note, 500) || undefined,
      });
      if (result.error) {
        res.status(result.statusCode || 400).json({ success: false, error: result.error });
        return;
      }
      res.json({ success: true, execution: result.execution });
    }
  );

  return router;
}
