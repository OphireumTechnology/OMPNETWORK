import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ExternalLink,
  FileText,
  Handshake,
  Landmark,
  Play,
  Send,
  Target,
  TrendingUp,
} from 'lucide-react';
import { navigateToAppPath } from '../../portal/PortalRouter';
import { innovationFetch } from '../innovationApi';
import { InnovationLayout } from '../InnovationLayout';

// ---------------------------------------------------------------------------
// 8. Funding Opportunities & 16-Rule Eligibility Engine (/innovation/funding)
// ---------------------------------------------------------------------------
export const FundingOpportunitiesPage: React.FC = () => {
  const [opportunities, setOpportunities] = useState<any[]>([]);
  const [orgType, setOrgType] = useState<
    'sole_proprietorship' | 'corporation_sec' | 'academic_hei' | 'nonprofit_ngo' | 'startup_team'
  >('sole_proprietorship');
  const [country, setCountry] = useState('Philippines');
  const [sector, setSector] = useState('ai');
  const [hasAcademicPartner, setHasAcademicPartner] = useState(false);
  const [hasWorkingPrototype, setHasWorkingPrototype] = useState(true);
  const [hasDtiRegistration, setHasDtiRegistration] = useState(true);
  const [hasSecRegistration, setHasSecRegistration] = useState(false);
  const [hasConsortiumAgreement, setHasConsortiumAgreement] = useState(false);
  const [matchingFundsPct, setMatchingFundsPct] = useState(10);
  const [evaluation, setEvaluation] = useState<any>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    innovationFetch('/funding/opportunities').then((res) => {
      if (res.ok) setOpportunities(res.data.opportunities || []);
    });
  }, []);

  const handleEvaluate = async (e: React.FormEvent) => {
    e.preventDefault();
    setChecking(true);
    const res = await innovationFetch('/funding/eligibility-check', {
      method: 'POST',
      body: {
        organizationType: orgType,
        country,
        sector,
        hasAcademicPartner,
        hasWorkingPrototype,
        hasDtiRegistration,
        hasSecRegistration,
        hasConsortiumAgreement,
        canProvideMatchingFundsPct: matchingFundsPct,
      },
    });
    setChecking(false);
    if (res.ok) setEvaluation(res.data.evaluation);
  };

  return (
    <InnovationLayout
      currentPath="/innovation/funding"
      eyebrow="FUNDING & STRATEGIC PARTNERSHIPS COMMAND CENTER"
      title="Funding Opportunities & 16-Rule Eligibility Engine"
      subtitle="Configurable tracking registry for OpenAI OpenWorks, DOST-PCIEERD, DICT, DTI, Google for Startups, Microsoft for Startups, NVIDIA Inception, and Philippine university research consortia."
      statusMeta="Strict Non-Endorsement Disclosure: All programs below are tracked prospective opportunities. No unverified awards or partner approvals are claimed."
    >
      {/* Prominent Non-Endorsement & Legal Entity Disclosure */}
      <div className="mb-8 p-5 rounded-xl bg-[#111827] border border-[#D4AF37]/40 text-xs text-slate-300 space-y-1.5 leading-relaxed">
        <p className="font-semibold text-[#D4AF37] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Mandatory Funding Accuracy &amp; Legal-Entity Transparency</span>
        </p>
        <p>
          OPHIREUM MULTIMEDIA PRODUCTION is currently registered as a DTI Sole Proprietorship (DTI Reg. No. 7567003). Several government research grants (e.g., DOST-PCIEERD) and venture-backed startup credit tiers require SEC incorporation, accredited university/HEI lead consortium partners, or equity funding verification. All external funding applications require explicit human executive approval and recorded submission evidence.
        </p>
      </div>

      {/* 16-Rule Interactive Eligibility Assessment Engine */}
      <section className="mb-10 bg-[#111827] border border-slate-800 rounded-xl p-6">
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          <Landmark className="w-5 h-5 text-[#00C2C7]" />
          <span>Interactive 16-Rule Funding Eligibility Engine</span>
        </h2>
        <form onSubmit={handleEvaluate} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Legal Entity Structure</label>
              <select
                value={orgType}
                onChange={(e) => setOrgType(e.target.value as any)}
                className="w-full px-3 py-2 text-xs bg-[#0B1220] border border-slate-700 rounded-lg text-white"
              >
                <option value="sole_proprietorship">DTI Sole Proprietorship (Current OPHIREUM)</option>
                <option value="corporation_sec">SEC-Registered Corporation</option>
                <option value="academic_hei">Accredited Philippine HEI / University</option>
                <option value="nonprofit_ngo">Registered Nonprofit / NGO</option>
                <option value="startup_team">Early-Stage Startup Team</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Country</label>
              <input
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#0B1220] border border-slate-700 rounded-lg text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Primary Sector</label>
              <input
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#0B1220] border border-slate-700 rounded-lg text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Available Matching Funds (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={matchingFundsPct}
                onChange={(e) => setMatchingFundsPct(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs bg-[#0B1220] border border-slate-700 rounded-lg text-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex flex-wrap gap-4 text-xs text-slate-300">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasDtiRegistration}
                  onChange={(e) => setHasDtiRegistration(e.target.checked)}
                  className="accent-[#00C2C7]"
                />
                <span>DTI Registered</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasSecRegistration}
                  onChange={(e) => setHasSecRegistration(e.target.checked)}
                  className="accent-[#00C2C7]"
                />
                <span>SEC Incorporated</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasAcademicPartner}
                  onChange={(e) => setHasAcademicPartner(e.target.checked)}
                  className="accent-[#00C2C7]"
                />
                <span>Academic / HEI Partner</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasConsortiumAgreement}
                  onChange={(e) => setHasConsortiumAgreement(e.target.checked)}
                  className="accent-[#00C2C7]"
                />
                <span>Consortium MOA Ready</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasWorkingPrototype}
                  onChange={(e) => setHasWorkingPrototype(e.target.checked)}
                  className="accent-[#00C2C7]"
                />
                <span>Working Platform / Prototype</span>
              </label>
            </div>
            <button
              type="submit"
              disabled={checking}
              className="px-4 py-2 text-xs font-semibold text-[#0B1220] bg-[#00C2C7] hover:bg-[#00d6dc] rounded-lg cursor-pointer whitespace-nowrap"
            >
              {checking ? 'Evaluating 16 Rules...' : 'Run 16-Rule Eligibility Check'}
            </button>
          </div>
        </form>

        {evaluation && (
          <div className="mt-6 pt-5 border-t border-slate-800 space-y-3">
            <p className="text-xs font-mono text-slate-400">
              Evaluated {(evaluation.results || []).length} tracked funding opportunities · {evaluation.nonEndorsementNotice}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(evaluation.results || []).map((r: any) => (
                <div key={r.opportunityCode} className="p-4 rounded-lg bg-[#0B1220] border border-slate-800 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white">{r.programTitle}</span>
                    <span className="font-mono text-[#00C2C7] tabular-nums">{r.score}/100</span>
                  </div>
                  <p className="font-mono text-[11px] text-slate-400">
                    {r.organizationName} · Result:{' '}
                    <strong className="text-[#D4AF37] uppercase">
                      {String(r.overallResult || r.eligibilityStatus).replace(/_/g, ' ')}
                    </strong>
                    {r.requiresManualVerification ? ' · Manual Verification Required' : ''}
                  </p>
                  {(r.missingRequirements || []).length > 0 && (
                    <div className="text-amber-300 space-y-1 pt-1">
                      {r.missingRequirements.map((g: string) => (
                        <p key={g}>Missing / Gap: {g}</p>
                      ))}
                    </div>
                  )}
                  {r.recommendedCorrectiveAction && (
                    <p className="text-slate-300 pt-1">
                      <strong className="text-slate-200">Corrective Path:</strong> {r.recommendedCorrectiveAction}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Full Registry of 8 Tracked Funding Opportunities */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {opportunities.map((opp) => (
          <article key={opp.id} className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs font-mono">
              <span className="text-[#00C2C7]">{opp.code} · {String(opp.fundingType).replace(/_/g, ' ')}</span>
              <span className="text-[#D4AF37] uppercase">
                {String(opp.partnershipVerificationStatus).replace(/_/g, ' ')}
              </span>
            </div>
            <h3 className="text-lg font-bold text-white">{opp.programTitle}</h3>
            <p className="text-xs text-slate-400">{opp.organizationName} · Est. Value: {opp.estimatedValueLabel}</p>
            <div className="space-y-1.5 text-xs text-slate-300 pt-2 border-t border-slate-800">
              <p><strong className="text-slate-200">Geography:</strong> {opp.geographicalRestrictions}</p>
              <p><strong className="text-slate-200">Legal Entity:</strong> {opp.legalEntityRequirements}</p>
              <p><strong className="text-slate-200">Limitations:</strong> {opp.fundingLimitations}</p>
              <p><strong className="text-slate-200">Application Window:</strong> {opp.applicationDeadline}</p>
            </div>
            <div className="pt-2 flex items-center justify-between text-xs">
              <a
                href={opp.officialGuidelineUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#00C2C7] hover:underline"
              >
                <span>Official Program Guidelines</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              <span className="font-mono text-[11px] text-slate-500">Checked: {opp.sourceVerifiedAt}</span>
            </div>
          </article>
        ))}
      </div>
    </InnovationLayout>
  );
};

// ---------------------------------------------------------------------------
// 9. Strategic Partnerships (/innovation/partnerships)
// ---------------------------------------------------------------------------
export const StrategicPartnershipsPage: React.FC = () => {
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    innovationFetch('/partnerships/public').then((res) => {
      if (res.ok) setData(res.data);
    });
  }, []);

  const partnerships: any[] = data?.partnerships || [];

  return (
    <InnovationLayout
      currentPath="/innovation/partnerships"
      eyebrow="ECOSYSTEM COLLABORATION"
      title="Strategic Partnerships & Institutional Collaboration"
      subtitle="Transparent directory of prospective academic, public-sector, cloud infrastructure, and nonprofit collaboration tracks aligned with OPHIREUM AI Innovation Network 2.0."
      statusMeta="All entries strictly distinguish prospective/in-discussion tracks from formally executed agreements."
    >
      <p className="mb-6 text-xs text-slate-400">{data?.transparencyNotice}</p>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {partnerships.map((p) => (
          <article key={p.code} className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-3">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-[#00C2C7]">{p.code}</span>
              <span className="text-[#D4AF37] uppercase">{String(p.verificationStatus).replace(/_/g, ' ')}</span>
            </div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Handshake className="w-4 h-4 text-[#00C2C7] shrink-0" />
              <span>{p.organizationName}</span>
            </h2>
            <p className="text-xs font-mono text-slate-400 capitalize">{String(p.partnerType).replace(/_/g, ' ')}</p>
            <p className="text-xs text-slate-300 leading-relaxed">{p.notes}</p>
            <p className="text-[11px] font-mono text-slate-400 pt-2 border-t border-slate-800">
              Focus: {(p.focusAreas || []).join(' · ')}
            </p>
          </article>
        ))}
      </div>
      <div className="mt-8">
        <button
          type="button"
          onClick={() => navigateToAppPath('/innovation/apply')}
          className="px-4 py-2.5 text-xs font-semibold text-[#0B1220] bg-[#00C2C7] hover:bg-[#00d6dc] rounded-lg cursor-pointer"
        >
          Propose an Institutional Partnership
        </button>
      </div>
    </InnovationLayout>
  );
};

// ---------------------------------------------------------------------------
// 10. Research Publications (/innovation/publications)
// ---------------------------------------------------------------------------
export const ResearchPublicationsPage: React.FC = () => {
  const [projects, setProjects] = useState<any[]>([]);

  useEffect(() => {
    innovationFetch('/research/public').then((res) => {
      if (res.ok) setProjects(res.data.projects || []);
    });
  }, []);

  const publications = projects.flatMap((p) =>
    (p.publications || []).map((pub: any) => ({
      ...pub,
      projectCode: p.code,
      projectTitle: p.title,
      pi: p.principalInvestigator,
      track: p.researchTrack,
    }))
  );

  return (
    <InnovationLayout
      currentPath="/innovation/publications"
      eyebrow="RESEARCH OUTPUTS & TECHNICAL REPORTS"
      title="Research Publications & Working Papers"
      subtitle="Working papers, technical architecture notes, and evaluation reports authored under OPHIREUM AI Research & Innovation Laboratory, clearly distinguishing working papers from peer-reviewed external publications."
    >
      <div className="space-y-4">
        {publications.map((pub, idx) => (
          <article key={`${pub.projectCode}-${idx}`} className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-2">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-[#00C2C7]">{pub.projectCode} · {pub.year}</span>
              <span className="text-slate-400 uppercase">{String(pub.status).replace(/_/g, ' ')}</span>
            </div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#00C2C7] shrink-0" />
              <span>{pub.title}</span>
            </h2>
            <p className="text-xs text-slate-300">
              Venue: {pub.venue} · Principal Investigator: {pub.pi} · Track: {String(pub.track).replace(/_/g, ' ')}
            </p>
          </article>
        ))}
      </div>
    </InnovationLayout>
  );
};

// ---------------------------------------------------------------------------
// 11. Case Studies (/innovation/case-studies)
// ---------------------------------------------------------------------------
export const CaseStudiesPage: React.FC = () => {
  const [studies, setStudies] = useState<any[]>([]);

  useEffect(() => {
    innovationFetch('/case-studies').then((res) => {
      if (res.ok) setStudies(res.data.caseStudies || []);
    });
  }, []);

  return (
    <InnovationLayout
      currentPath="/innovation/case-studies"
      eyebrow="APPLIED DEPLOYMENTS & REFERENCE ARCHITECTURES"
      title="AI Innovation Case Studies"
      subtitle="Documented internal deployments, operational pilots, and reference architectures with explicit methodology notes and zero fabricated third-party client endorsements."
    >
      <div className="space-y-6">
        {studies.map((cs) => (
          <article key={cs.id} className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-[#00C2C7]">{cs.sector}</span>
              <span className="text-[#D4AF37]">{cs.statusLabel}</span>
            </div>
            <h2 className="text-xl font-bold text-white">{cs.title}</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs leading-relaxed">
              <div>
                <p className="font-mono text-slate-400 uppercase mb-1">Challenge</p>
                <p className="text-slate-300">{cs.challenge}</p>
              </div>
              <div>
                <p className="font-mono text-slate-400 uppercase mb-1">Implemented Solution</p>
                <p className="text-slate-300">{cs.solution}</p>
              </div>
              <div>
                <p className="font-mono text-slate-400 uppercase mb-1">Measured Outcome</p>
                <p className="text-slate-200 font-medium">{cs.measuredOutcome}</p>
              </div>
            </div>
            <p className="text-[11px] font-mono text-slate-500 pt-3 border-t border-slate-800">
              Methodology Note: {cs.methodologyNote}
            </p>
          </article>
        ))}
      </div>
    </InnovationLayout>
  );
};

// ---------------------------------------------------------------------------
// 12. Community Impact Reports (/innovation/impact)
// ---------------------------------------------------------------------------
export const CommunityImpactReportsPage: React.FC = () => {
  const [metrics, setMetrics] = useState<any[]>([]);
  const [targetsObj, setTargetsObj] = useState<any>(null);

  useEffect(() => {
    innovationFetch('/impact').then((res) => {
      if (res.ok) {
        setMetrics(res.data.impactMetrics || []);
        setTargetsObj(res.data.actualVsTargetMetrics || null);
      }
    });
  }, []);

  const targets: any[] = Array.isArray(targetsObj?.configurableTargets) ? targetsObj.configurableTargets : [];
  const actuals = targetsObj?.actuals || {};
  const actualLookup: Record<string, number> = {
    businesses_supported_annual: actuals.businessesRegisteredOrAssessed ?? 0,
    participants_trained_annual: actuals.trainingParticipantsRecorded ?? 0,
    monthly_workshops_target: actuals.workshopsScheduled ?? 0,
    weekly_hours_saved_target: actuals.measuredWeeklyHoursSavedAvg ?? 0,
  };

  return (
    <InnovationLayout
      currentPath="/innovation/impact"
      eyebrow="TRANSPARENT METRICS & OUTCOMES"
      title="Community & Innovation Impact Reports"
      subtitle="Strict separation between actual recorded platform metrics and configurable annual masterplan planning targets across business enablement, AI Academy capacity building, and community literacy."
    >
      {/* Actual Recorded vs Configurable Masterplan Targets */}
      {targets.length > 0 && (
        <section className="mb-10 bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-white font-bold text-base">
            <Target className="w-5 h-5 text-[#D4AF37]" />
            <h2>Actual Recorded Progress vs. Configurable Annual Masterplan Targets</h2>
          </div>
          <p className="text-xs text-slate-400">
            {targetsObj?.separationNotice ||
              'Targets represent configurable annual operational objectives (not achieved totals). Actual values reflect live persisted platform records only.'}
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {targets.map((t) => (
              <div key={t.metricKey} className="p-4 rounded-lg bg-[#0B1220] border border-slate-800 space-y-2 text-xs">
                <p className="font-mono text-[11px] text-[#00C2C7] uppercase">{t.periodLabel}</p>
                <p className="font-semibold text-white">{t.label}</p>
                <div className="flex items-baseline justify-between pt-1">
                  <div>
                    <p className="text-[10px] text-slate-400 uppercase">Actual Recorded</p>
                    <p className="text-2xl font-bold text-white tabular-nums">{actualLookup[t.metricKey] ?? 0}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] text-[#D4AF37] uppercase">Planning Target</p>
                    <p className="text-lg font-bold text-[#D4AF37] tabular-nums">
                      {t.targetValue} <span className="text-[10px] font-normal text-slate-400">{t.unit}</span>
                    </p>
                  </div>
                </div>
                <p className="text-[10px] text-slate-500">{t.disclaimer}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {metrics.map((m) => (
          <article key={m.id} className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-2">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-[#00C2C7]">{m.periodLabel}</span>
              <span className="text-slate-400 uppercase">{m.verificationStatus}</span>
            </div>
            <p className="text-3xl font-bold text-white tabular-nums pt-1">
              {m.valueNumeric.toLocaleString()} <span className="text-sm font-normal text-slate-400">{m.unit}</span>
            </p>
            <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-[#00C2C7] shrink-0" />
              <span>{m.metricLabel}</span>
            </h2>
            <p className="text-[11px] font-mono text-slate-500">Program: {m.programSlug}</p>
          </article>
        ))}
      </div>
    </InnovationLayout>
  );
};

// ---------------------------------------------------------------------------
// 13. Program Applications (/innovation/apply)
// ---------------------------------------------------------------------------
export const ProgramApplicationsPage: React.FC = () => {
  const [programSlug, setProgramSlug] = useState('business-enablement');
  const [applicantName, setApplicantName] = useState('');
  const [applicantEmail, setApplicantEmail] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [applicantRole, setApplicantRole] = useState('business_client');
  const [country, setCountry] = useState('Philippines');
  const [projectSummary, setProjectSummary] = useState('');
  const [objectives, setObjectives] = useState('');
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedApp, setSubmittedApp] = useState<any>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const res = await innovationFetch('/applications', {
      method: 'POST',
      includePortalAuth: true,
      body: {
        programSlug,
        applicantName,
        applicantEmail,
        organizationName,
        applicantRole,
        country,
        projectSummary,
        objectives,
        privacyConsent,
      },
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.data.error || 'Could not submit application.');
      return;
    }
    setSubmittedApp(res.data.application);
  };

  return (
    <InnovationLayout
      currentPath="/innovation/apply"
      eyebrow="UNIFIED INTAKE & SCREENING"
      title="Program Applications"
      subtitle="Apply to participate in OPHIREUM AI Business Enablement, Research Lab fellowships, AI Academy cohorts, Community initiatives, or Strategic Partnerships."
    >
      {submittedApp ? (
        <div className="max-w-2xl bg-[#111827] border border-[#00C2C7]/50 rounded-xl p-6 space-y-3">
          <div className="flex items-center gap-2 text-[#00C2C7] font-bold text-lg">
            <CheckCircle2 className="w-5 h-5" />
            <span>Application Submitted — {submittedApp.referenceCode}</span>
          </div>
          <p className="text-sm text-slate-300">
            Thank you, <strong>{submittedApp.applicantName}</strong> ({submittedApp.organizationName}). Your application for{' '}
            <strong className="text-white">{submittedApp.programSlug}</strong> has been logged for human program administrator review.
          </p>
          <p className="text-xs font-mono text-slate-400">Status: {submittedApp.status.toUpperCase()}</p>
          <button
            type="button"
            onClick={() => setSubmittedApp(null)}
            className="mt-2 px-4 py-2 text-xs font-semibold text-[#0B1220] bg-[#00C2C7] rounded-lg cursor-pointer"
          >
            Submit Another Application
          </button>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="max-w-3xl bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Target Innovation Program *</label>
              <select
                value={programSlug}
                onChange={(e) => setProgramSlug(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#0B1220] border border-slate-700 rounded-lg text-white"
              >
                <option value="business-enablement">AI Business Enablement Center</option>
                <option value="research-lab">AI Research &amp; Innovation Laboratory</option>
                <option value="academy">OPHIREUM AI Academy</option>
                <option value="workforce">Intelligent AI Workforce Innovation Center</option>
                <option value="community">AI Community &amp; Social Development Center</option>
                <option value="responsible-ai">Responsible AI &amp; Cybersecurity Center</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Applicant Role *</label>
              <select
                value={applicantRole}
                onChange={(e) => setApplicantRole(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#0B1220] border border-slate-700 rounded-lg text-white"
              >
                <option value="business_client">Business Client / MSME Leader</option>
                <option value="researcher">Researcher / Academic Investigator</option>
                <option value="student">Student / Learner</option>
                <option value="instructor">Instructor / Mentor</option>
                <option value="community_coordinator">Community / Nonprofit Coordinator</option>
                <option value="strategic_partner">Strategic Partner / Institution</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Full Name *</label>
              <input
                required
                value={applicantName}
                onChange={(e) => setApplicantName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#0B1220] border border-slate-700 rounded-lg text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Email Address *</label>
              <input
                required
                type="email"
                value={applicantEmail}
                onChange={(e) => setApplicantEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#0B1220] border border-slate-700 rounded-lg text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Organization / Institution *</label>
              <input
                required
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#0B1220] border border-slate-700 rounded-lg text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Country</label>
              <input
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#0B1220] border border-slate-700 rounded-lg text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Project / Participation Summary *</label>
            <textarea
              required
              rows={3}
              value={projectSummary}
              onChange={(e) => setProjectSummary(e.target.value)}
              placeholder="Describe your organization context, technical goals, or community initiative..."
              className="w-full px-3 py-2 text-sm bg-[#0B1220] border border-slate-700 rounded-lg text-white"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Expected Outcomes &amp; Objectives</label>
            <textarea
              rows={2}
              value={objectives}
              onChange={(e) => setObjectives(e.target.value)}
              placeholder="Measurable milestones or learning objectives..."
              className="w-full px-3 py-2 text-sm bg-[#0B1220] border border-slate-700 rounded-lg text-white"
            />
          </div>

          <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={privacyConsent}
              onChange={(e) => setPrivacyConsent(e.target.checked)}
              className="mt-0.5 accent-[#00C2C7]"
            />
            <span>
              I consent to OPHIREUM MULTIMEDIA PRODUCTION processing this application under Republic Act No. 10173 (Philippine Data Privacy Act of 2012) solely for program screening and communication.
            </span>
          </label>

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#0B1220] bg-[#00C2C7] hover:bg-[#00d6dc] rounded-lg cursor-pointer disabled:opacity-60"
          >
            <Send className="w-4 h-4" />
            <span>{submitting ? 'Submitting Application...' : 'Submit Program Application'}</span>
          </button>
        </form>
      )}
    </InnovationLayout>
  );
};

// ---------------------------------------------------------------------------
// 14. Workshops and Events (/innovation/events)
// ---------------------------------------------------------------------------
export const WorkshopsEventsPage: React.FC = () => {
  const [workshops, setWorkshops] = useState<any[]>([]);
  const [selectedWorkshopId, setSelectedWorkshopId] = useState<string | null>(null);
  const [attendeeName, setAttendeeName] = useState('');
  const [attendeeEmail, setAttendeeEmail] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadWorkshops = () => {
    innovationFetch('/workshops').then((res) => {
      if (res.ok) setWorkshops(res.data.workshops || []);
    });
  };

  useEffect(() => {
    loadWorkshops();
  }, []);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWorkshopId) return;
    setError(null);
    setMessage(null);
    const res = await innovationFetch(`/workshops/${encodeURIComponent(selectedWorkshopId)}/register`, {
      method: 'POST',
      includePortalAuth: true,
      body: { attendeeName, attendeeEmail, organizationName, allowWaitlist: true },
    });
    if (!res.ok) {
      setError(res.data.error || 'Could not register for workshop.');
      return;
    }
    setMessage(
      res.data.waitlisted
        ? `${res.data.registration?.attendeeName} has been added to the waitlist for "${res.data.registration?.workshopTitle}".`
        : `Seat reserved for ${res.data.registration?.attendeeName} in "${res.data.registration?.workshopTitle}".`
    );
    setAttendeeName('');
    setAttendeeEmail('');
    setOrganizationName('');
    setSelectedWorkshopId(null);
    loadWorkshops();
  };

  return (
    <InnovationLayout
      currentPath="/innovation/events"
      eyebrow="LIVE TRAINING & COMMUNITY SESSIONS"
      title="Workshops and Events"
      subtitle="Register for live online cohorts and Clark Freeport Zone hybrid AI workshops across Business Enablement, AI Academy, and Community Digital Literacy, with automatic waitlist queueing when cohorts reach capacity."
    >
      {message && (
        <div className="mb-6 p-4 rounded-xl bg-[#111827] border border-[#00C2C7]/50 text-xs text-[#00C2C7]">
          {message}
        </div>
      )}
      {error && (
        <div className="mb-6 p-4 rounded-xl bg-[#111827] border border-rose-500/50 text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {workshops.map((ws) => {
          const isFull = ws.status === 'full' || ws.registeredCount >= ws.capacity;
          return (
            <article key={ws.id} className="bg-[#111827] border border-slate-800 rounded-xl p-6 flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-[#00C2C7] flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" />
                    {ws.scheduledDate}
                  </span>
                  <span className="text-slate-400 uppercase">{ws.status}</span>
                </div>
                <h2 className="text-base font-bold text-white">{ws.title}</h2>
                <p className="text-xs text-slate-400">
                  {ws.timeLabel} · {String(ws.format).replace(/_/g, ' ')}
                </p>
                <p className="text-xs text-slate-300 leading-relaxed">{ws.summary}</p>
              </div>
              <div className="pt-3 border-t border-slate-800 flex items-center justify-between text-xs">
                <span className="font-mono text-slate-400 tabular-nums">
                  {ws.registeredCount} / {ws.capacity} seats
                  {ws.waitlistCount ? ` · ${ws.waitlistCount} waitlisted` : ''}
                </span>
                <button
                  type="button"
                  disabled={ws.status === 'completed' || ws.status === 'cancelled'}
                  onClick={() => setSelectedWorkshopId(ws.id)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[#0B1220] bg-[#00C2C7] hover:bg-[#00d6dc] rounded-lg cursor-pointer disabled:opacity-40"
                >
                  {isFull ? 'Join Waitlist' : 'Reserve Seat'}
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {selectedWorkshopId && (
        <form
          onSubmit={handleRegister}
          className="mt-8 max-w-xl bg-[#111827] border border-[#00C2C7]/50 rounded-xl p-6 space-y-4"
        >
          <h3 className="text-base font-bold text-white">Complete Workshop Registration</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              required
              placeholder="Full Name *"
              value={attendeeName}
              onChange={(e) => setAttendeeName(e.target.value)}
              className="px-3 py-2 text-sm bg-[#0B1220] border border-slate-700 rounded-lg text-white"
            />
            <input
              required
              type="email"
              placeholder="Email Address *"
              value={attendeeEmail}
              onChange={(e) => setAttendeeEmail(e.target.value)}
              className="px-3 py-2 text-sm bg-[#0B1220] border border-slate-700 rounded-lg text-white"
            />
          </div>
          <input
            placeholder="Organization / School (optional)"
            value={organizationName}
            onChange={(e) => setOrganizationName(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-[#0B1220] border border-slate-700 rounded-lg text-white"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-[#0B1220] bg-[#00C2C7] rounded-lg cursor-pointer"
            >
              Confirm Registration
            </button>
            <button
              type="button"
              onClick={() => setSelectedWorkshopId(null)}
              className="px-4 py-2 text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </InnovationLayout>
  );
};

// ---------------------------------------------------------------------------
// 15. AI Demonstration Center (/innovation/demos)
// ---------------------------------------------------------------------------
export const AiDemoCenterPage: React.FC = () => {
  const [demoType, setDemoType] = useState<'readiness_triage' | 'funding_matcher' | 'responsible_ai_guard'>('readiness_triage');
  const [inputText, setInputText] = useState(
    'We are a Pampanga SME wanting to automate customer inquiries and train 15 staff in responsible AI workflows.'
  );
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setRunning(true);
    const res = await innovationFetch('/demo/run', {
      method: 'POST',
      body: { demoType, inputText },
    });
    setRunning(false);
    if (!res.ok) {
      setError(res.data.error || 'Demo request failed.');
      return;
    }
    setOutput(res.data);
  };

  return (
    <InnovationLayout
      currentPath="/innovation/demos"
      eyebrow="LIVE SANDBOXED SHOWCASE"
      title="AI Demonstration Center"
      subtitle="Interact directly with OPHIREUM’s real backend triage, 16-rule prospective funding eligibility matcher, and Responsible AI guardrail inspection endpoints."
      statusMeta="Sandboxed Read-Only Execution · Rate-Limited · Zero Unverified External Actions"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={handleRun} className="lg:col-span-6 bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'readiness_triage', label: 'Program Readiness Triage' },
              { id: 'funding_matcher', label: 'Funding Eligibility Matcher' },
              { id: 'responsible_ai_guard', label: 'Responsible AI Guardrail Inspector' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDemoType(tab.id as any)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                  demoType === tab.id
                    ? 'bg-[#00C2C7] text-[#0B1220]'
                    : 'bg-[#0B1220] text-slate-300 border border-slate-700 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1.5">Scenario or Test Input</label>
            <textarea
              required
              rows={5}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#0B1220] border border-slate-700 rounded-lg text-white focus:outline-none focus:border-[#00C2C7]"
            />
          </div>

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <button
            type="submit"
            disabled={running}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-[#0B1220] bg-[#00C2C7] hover:bg-[#00d6dc] rounded-lg cursor-pointer disabled:opacity-60"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{running ? 'Executing Live Endpoint...' : 'Run Live Demonstration'}</span>
          </button>
        </form>

        <div className="lg:col-span-6 bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-3">
          <p className="text-xs font-mono uppercase text-[#00C2C7]">Live Server Response</p>
          {output ? (
            <div className="space-y-3">
              <p className="text-sm font-semibold text-white">{output.summary}</p>
              {output.executionMode && (
                <p className="text-[11px] font-mono text-slate-400">Execution Mode: {output.executionMode}</p>
              )}
              <pre className="p-4 rounded-lg bg-[#0B1220] border border-slate-800 text-[11.5px] font-mono text-slate-300 overflow-x-auto whitespace-pre-wrap">
                {JSON.stringify(output.payload, null, 2)}
              </pre>
            </div>
          ) : (
            <p className="text-xs text-slate-400 leading-relaxed">
              Select a demonstration module on the left and click &ldquo;Run Live Demonstration&rdquo; to inspect structured server outputs, guardrail flags, or prospective funding match scores in real time.
            </p>
          )}
        </div>
      </div>
    </InnovationLayout>
  );
};
