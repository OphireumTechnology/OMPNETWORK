import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  Bot,
  Building2,
  CheckCircle2,
  Cpu,
  FlaskConical,
  HeartHandshake,
  Lock,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { navigateToAppPath } from '../../portal/PortalRouter';
import { innovationFetch } from '../innovationApi';
import { InnovationLayout } from '../InnovationLayout';

const STATUS_LABEL: Record<string, string> = {
  operational: 'Operational',
  pilot: 'Pilot Program',
  proposed: 'Proposed Track',
};

// ---------------------------------------------------------------------------
// 1. AI Innovation Network Overview (/innovation)
// ---------------------------------------------------------------------------
export const InnovationOverviewPage: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    innovationFetch('/overview').then((res) => {
      if (res.ok) setData(res.data);
      setLoading(false);
    });
  }, []);

  const programs: any[] = data?.programs || [];
  const counts = data?.counts || {};

  return (
    <InnovationLayout
      currentPath="/innovation"
      eyebrow="OPHIREUM AI INNOVATION NETWORK 1.0"
      title="Applied AI Research, Enterprise Enablement, Education, and Governed Workforce Innovation"
      subtitle="An additive enterprise expansion of OPHIREUM MULTIMEDIA PRODUCTION uniting six specialized centers, 18 governed innovation AI agents, an interactive LMS academy, and a transparent funding & partnerships command center."
      statusMeta="Clark Freeport Zone, Pampanga · DTI Reg. No. 7567003 · Additive Expansion Preserving 100% of Core OPHIREUM Operations"
    >
      {/* Key Operational Metrics Row (Clean Typographic KPIs, Zero Pill Clutter) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pb-10 border-b border-slate-800">
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-5">
          <p className="text-xs font-mono text-slate-400">Innovation Centers</p>
          <p className="mt-2 text-3xl font-bold text-white tabular-nums">{counts.programsTotal ?? 6}</p>
          <p className="mt-1 text-xs text-[#00C2C7]">
            {counts.programsOperational ?? 4} Operational · {counts.programsPilot ?? 2} Pilot
          </p>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-5">
          <p className="text-xs font-mono text-slate-400">Governed AI Agents</p>
          <p className="mt-2 text-3xl font-bold text-white tabular-nums">
            {(counts.innovationAgentsCount ?? 18) + 25}
          </p>
          <p className="mt-1 text-xs text-slate-400">18 Innovation · 25 Enterprise Core</p>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-5">
          <p className="text-xs font-mono text-slate-400">AI Academy &amp; Workshops</p>
          <p className="mt-2 text-3xl font-bold text-white tabular-nums">{counts.coursesCount ?? 3}</p>
          <p className="mt-1 text-xs text-slate-400">{counts.workshopsOpen ?? 3} Open Cohorts</p>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-5">
          <p className="text-xs font-mono text-slate-400">Tracked Funding Tracks</p>
          <p className="mt-2 text-3xl font-bold text-white tabular-nums">
            {counts.trackedFundingOpportunities ?? 8}
          </p>
          <p className="mt-1 text-xs text-[#D4AF37]">Prospective Opportunities Only</p>
        </div>
      </div>

      {/* Six Functional Centers */}
      <div className="pt-10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
          <div>
            <p className="text-xs font-mono uppercase tracking-wider text-[#00C2C7]">Six Core Divisions</p>
            <h2 className="mt-1 text-2xl font-bold text-white">Integrated Innovation Centers</h2>
          </div>
          <button
            type="button"
            onClick={() => navigateToAppPath('/innovation/apply')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#00C2C7] hover:text-white cursor-pointer whitespace-nowrap"
          >
            <span>Submit Program Application</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {loading ? (
          <p className="text-sm text-slate-400 py-6">Loading Innovation Network directory...</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {programs.map((prog) => (
              <article
                key={prog.id}
                className="bg-[#111827] border border-slate-800 hover:border-[#00C2C7]/50 rounded-xl p-6 flex flex-col justify-between transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs font-mono">
                    <span className="text-[#00C2C7]">{prog.code}</span>
                    <span className="text-slate-400">
                      {STATUS_LABEL[prog.operationalStatus] || prog.operationalStatus}
                    </span>
                  </div>
                  <h3 className="mt-2.5 text-lg font-bold text-white">{prog.name}</h3>
                  <p className="mt-1 text-xs text-slate-400">{prog.division}</p>
                  <p className="mt-3 text-sm text-slate-300 leading-relaxed">{prog.summary}</p>
                  <ul className="mt-4 space-y-1.5 text-xs text-slate-400">
                    {(prog.highlights || []).map((h: string) => (
                      <li key={h} className="flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#00C2C7] shrink-0 mt-0.5" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="mt-6 pt-4 border-t border-slate-800 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => navigateToAppPath(prog.routePath)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#00C2C7] hover:text-white cursor-pointer"
                  >
                    <span>Explore Center</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] font-mono text-slate-500">{prog.routePath}</span>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Funding, Partnerships & Publications Directory */}
      <div className="mt-12 pt-10 border-t border-slate-800 grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-3">
          <p className="text-xs font-mono uppercase text-[#D4AF37]">Funding &amp; Partnerships</p>
          <h3 className="text-lg font-bold text-white">Funding Command &amp; Eligibility Engine</h3>
          <p className="text-sm text-slate-300 leading-relaxed">
            Evaluate eligibility across OpenAI OpenWorks, DOST-PCIEERD, DICT, DTI, Google for Startups, Microsoft for Startups, NVIDIA Inception, and university consortia with full transparency on legal-entity requirements.
          </p>
          <div className="pt-2 flex flex-wrap gap-3 text-xs font-semibold">
            <button type="button" onClick={() => navigateToAppPath('/innovation/funding')} className="text-[#00C2C7] hover:underline cursor-pointer">
              Funding Opportunities →
            </button>
            <button type="button" onClick={() => navigateToAppPath('/innovation/partnerships')} className="text-slate-300 hover:text-white cursor-pointer">
              Strategic Partnerships →
            </button>
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-3">
          <p className="text-xs font-mono uppercase text-[#00C2C7]">Evidence &amp; Publications</p>
          <h3 className="text-lg font-bold text-white">Publications, Case Studies &amp; Impact</h3>
          <p className="text-sm text-slate-300 leading-relaxed">
            Inspect working papers, reference architectures, operational pilots, and community baseline/target impact reports without inflated or unverified claims.
          </p>
          <div className="pt-2 flex flex-wrap gap-3 text-xs font-semibold">
            <button type="button" onClick={() => navigateToAppPath('/innovation/publications')} className="text-[#00C2C7] hover:underline cursor-pointer">
              Publications →
            </button>
            <button type="button" onClick={() => navigateToAppPath('/innovation/case-studies')} className="text-slate-300 hover:text-white cursor-pointer">
              Case Studies →
            </button>
            <button type="button" onClick={() => navigateToAppPath('/innovation/impact-reports')} className="text-slate-300 hover:text-white cursor-pointer">
              Impact Reports →
            </button>
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-3">
          <p className="text-xs font-mono uppercase text-[#00C2C7]">Interactive Experience</p>
          <h3 className="text-lg font-bold text-white">Live AI Demo Center &amp; Workshops</h3>
          <p className="text-sm text-slate-300 leading-relaxed">
            Test our sandboxed Readiness Triage, Funding Matcher, and Responsible AI Guardrails live, or register for upcoming Pampanga hybrid and online workshops.
          </p>
          <div className="pt-2 flex flex-wrap gap-3 text-xs font-semibold">
            <button type="button" onClick={() => navigateToAppPath('/innovation/demo-center')} className="text-[#00C2C7] hover:underline cursor-pointer">
              AI Demo Center →
            </button>
            <button type="button" onClick={() => navigateToAppPath('/innovation/workshops')} className="text-slate-300 hover:text-white cursor-pointer">
              Workshops &amp; Events →
            </button>
          </div>
        </div>
      </div>

      {/* Transparency Disclosures */}
      <div className="mt-10 p-5 rounded-xl bg-[#0d1526] border border-slate-800 text-xs text-slate-400 space-y-2 leading-relaxed">
        <p className="font-semibold text-slate-200">Program Status &amp; Governance Transparency</p>
        <p>{data?.disclosures?.fundingNotice}</p>
        <p>{data?.disclosures?.certificateNotice}</p>
      </div>
    </InnovationLayout>
  );
};

// ---------------------------------------------------------------------------
// 2. AI Business Enablement Center (/innovation/business-enablement)
// ---------------------------------------------------------------------------
export const BusinessEnablementPage: React.FC = () => {
  const [businessName, setBusinessName] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [industry, setIndustry] = useState('Multimedia & Creative Agency');
  const [companySize, setCompanySize] = useState('11-50 employees');
  const [digitalMaturityScore, setDigitalMaturityScore] = useState(55);
  const [dataReadinessScore, setDataReadinessScore] = useState(45);
  const [automationPotentialScore, setAutomationPotentialScore] = useState(75);
  const [bottlenecksText, setBottlenecksText] = useState('Manual lead intake, slow quotation preparation, fragmented file delivery');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<any>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const bottlenecks = bottlenecksText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await innovationFetch('/business-assessments', {
      method: 'POST',
      includePortalAuth: true,
      body: {
        businessName,
        contactName,
        contactEmail,
        industry,
        companySize,
        digitalMaturityScore,
        dataReadinessScore,
        automationPotentialScore,
        operationalBottlenecks: bottlenecks,
      },
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.data.error || 'Could not complete assessment.');
      return;
    }
    setResult(res.data.assessment);
  };

  return (
    <InnovationLayout
      currentPath="/innovation/business-enablement"
      eyebrow="CENTER D1 · OPERATIONAL"
      title="AI Business Enablement Center"
      subtitle="Structured AI readiness diagnostics, operational workflow audits, tailored automation recommendations, employee training pathways, and milestone planning for MSMEs and regional enterprises."
      statusMeta="Operational Center · RA 10173 Privacy-Aligned Diagnostics · Integrated with OPHIREUM Client Portal"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-6 bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2 text-white font-bold text-lg">
            <Building2 className="w-5 h-5 text-[#00C2C7]" />
            <h2>Live AI Readiness Diagnostic</h2>
          </div>
          <p className="text-xs text-slate-400">
            Complete the three-axis diagnostic below to receive an immediate readiness score, phased implementation milestones, and a tailored training recommendation.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Business / Organization Name *</label>
              <input
                required
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder="e.g., Central Luzon Logistics Inc."
                className="w-full px-3 py-2 text-sm bg-[#0B1220] border border-slate-700 rounded-lg text-white focus:outline-none focus:border-[#00C2C7]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Contact Name *</label>
              <input
                required
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Full name"
                className="w-full px-3 py-2 text-sm bg-[#0B1220] border border-slate-700 rounded-lg text-white focus:outline-none focus:border-[#00C2C7]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Work Email *</label>
              <input
                required
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="name@company.com"
                className="w-full px-3 py-2 text-sm bg-[#0B1220] border border-slate-700 rounded-lg text-white focus:outline-none focus:border-[#00C2C7]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Industry Sector</label>
              <input
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#0B1220] border border-slate-700 rounded-lg text-white focus:outline-none focus:border-[#00C2C7]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Team Size</label>
            <select
              value={companySize}
              onChange={(e) => setCompanySize(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#0B1220] border border-slate-700 rounded-lg text-white focus:outline-none focus:border-[#00C2C7]"
            >
              <option value="1-10 employees">1–10 employees (Micro / Startup)</option>
              <option value="11-50 employees">11–50 employees (Small Enterprise)</option>
              <option value="51-200 employees">51–200 employees (Medium Enterprise)</option>
              <option value="200+ employees">200+ employees (Corporate / Institutional)</option>
            </select>
          </div>

          <div className="space-y-3 pt-2">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-300">Digital Infrastructure Maturity</span>
                <span className="font-mono text-[#00C2C7] tabular-nums">{digitalMaturityScore}/100</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={digitalMaturityScore}
                onChange={(e) => setDigitalMaturityScore(Number(e.target.value))}
                className="w-full accent-[#00C2C7]"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-300">Data Hygiene &amp; Documentation Readiness</span>
                <span className="font-mono text-[#00C2C7] tabular-nums">{dataReadinessScore}/100</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={dataReadinessScore}
                onChange={(e) => setDataReadinessScore(Number(e.target.value))}
                className="w-full accent-[#00C2C7]"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-300">Process Automation Potential</span>
                <span className="font-mono text-[#00C2C7] tabular-nums">{automationPotentialScore}/100</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={automationPotentialScore}
                onChange={(e) => setAutomationPotentialScore(Number(e.target.value))}
                className="w-full accent-[#00C2C7]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Key Operational Bottlenecks (comma-separated)</label>
            <textarea
              rows={2}
              value={bottlenecksText}
              onChange={(e) => setBottlenecksText(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#0B1220] border border-slate-700 rounded-lg text-white focus:outline-none focus:border-[#00C2C7]"
            />
          </div>

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 text-sm font-semibold text-[#0B1220] bg-[#00C2C7] hover:bg-[#00d6dc] rounded-lg cursor-pointer disabled:opacity-60"
          >
            {submitting ? 'Generating Diagnostic...' : 'Generate AI Readiness Diagnostic'}
          </button>
        </form>

        <div className="lg:col-span-6 space-y-5">
          {result ? (
            <div className="bg-[#111827] border border-[#00C2C7]/50 rounded-xl p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-mono text-[#00C2C7]">{result.referenceCode}</p>
                  <h3 className="text-xl font-bold text-white mt-1">{result.businessName}</h3>
                  <p className="text-xs text-slate-400 capitalize">
                    Readiness Tier: <strong className="text-white">{result.readinessTier}</strong> · {result.industry}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-3xl font-bold text-[#00C2C7] tabular-nums">{result.overallReadinessScore}</p>
                  <p className="text-[11px] font-mono text-slate-400">OVERALL / 100</p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 text-xs border-y border-slate-800 py-4">
                <div>
                  <p className="text-slate-400">Est. Hours Saved / Mo</p>
                  <p className="text-base font-bold text-white tabular-nums mt-0.5">
                    {result.impactMetrics?.estimatedHoursSavedMonthly} hrs
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Target Automation</p>
                  <p className="text-base font-bold text-white tabular-nums mt-0.5">
                    {result.impactMetrics?.targetProcessAutomationPct}%
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Training Track</p>
                  <p className="text-xs font-semibold text-[#D4AF37] mt-1">
                    {result.impactMetrics?.recommendedTrainingTrack}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-mono uppercase text-slate-400">Recommended AI Solutions</h4>
                {(result.recommendedSolutions || []).map((sol: any) => (
                  <div key={sol.title} className="p-3 rounded-lg bg-[#0B1220] border border-slate-800">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-white">{sol.title}</span>
                      <span className="font-mono text-[#00C2C7] uppercase">{sol.priority}</span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">{sol.expectedOutcome}</p>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-mono uppercase text-slate-400">Phased Implementation Milestones</h4>
                {(result.implementationMilestones || []).map((ms: any) => (
                  <div key={ms.phase} className="flex items-start justify-between gap-3 text-xs py-1.5 border-b border-slate-800/70">
                    <div>
                      <p className="font-semibold text-slate-200">{ms.phase}</p>
                      <p className="text-slate-400">{ms.deliverable}</p>
                    </div>
                    <span className="font-mono text-slate-400 shrink-0">{ms.timeline}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4">
              <h3 className="text-lg font-bold text-white">What the Business Enablement Center Delivers</h3>
              <ul className="space-y-3 text-sm text-slate-300">
                <li>1. Quantitative 3-axis AI Readiness Diagnostics (Digital Maturity, Data Readiness, Automation Potential).</li>
                <li>2. Operational bottleneck mapping and privacy-safe enterprise AI solution recommendations.</li>
                <li>3. Direct transition into OPHIREUM Client Portal implementation milestones and OPHIREUM AI Academy team training.</li>
                <li>4. Ongoing KPI monitoring without unverified ROI guarantees.</li>
              </ul>
              <div className="pt-3 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => navigateToAppPath('/innovation/workshops')}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0B1220] border border-slate-700 hover:border-[#00C2C7] rounded-lg cursor-pointer"
                >
                  Browse MSME Workshops
                </button>
                <button
                  type="button"
                  onClick={() => navigateToAppPath('/portal/innovation')}
                  className="px-4 py-2 text-xs font-semibold text-[#00C2C7] hover:underline cursor-pointer"
                >
                  Track Saved Diagnostics in Client Portal →
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </InnovationLayout>
  );
};

// ---------------------------------------------------------------------------
// 3. AI Research & Innovation Laboratory (/innovation/research-lab)
// ---------------------------------------------------------------------------
export const ResearchLabPage: React.FC = () => {
  const [projects, setProjects] = useState<any[]>([]);

  useEffect(() => {
    innovationFetch('/research/public').then((res) => {
      if (res.ok) setProjects(res.data.projects || []);
    });
  }, []);

  const tracks = [
    'Multi-Agent Systems & Human Approval Gates',
    'Philippine-Language AI (Filipino, Taglish, Kapampangan)',
    'Conversational Intelligence & Voice Gateways',
    'Permission-Safe Knowledge Retrieval (RAG)',
    'Responsible AI Evaluation & Adversarial Red-Teaming',
    'Intelligent Document Processing (IDP)',
    'Enterprise Workflow Automation',
  ];

  return (
    <InnovationLayout
      currentPath="/innovation/research-lab"
      eyebrow="CENTER D2 · PILOT LABORATORY"
      title="AI Research & Innovation Laboratory"
      subtitle="Applied research advancing multi-agent orchestration, Philippine-language AI, permission-safe retrieval, responsible AI verification, and intelligent document processing."
      statusMeta="Pilot R&D Division · Academic Co-Investigators Welcomed for DOST/Consortium Tracks"
    >
      <div className="mb-8 bg-[#111827] border border-slate-800 rounded-xl p-6">
        <div className="flex items-center gap-2 text-white font-bold text-base mb-3">
          <FlaskConical className="w-5 h-5 text-[#00C2C7]" />
          <h2>Supported Applied Research Tracks</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs text-slate-300">
          {tracks.map((t) => (
            <div key={t} className="flex items-center gap-2 py-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#00C2C7] shrink-0" />
              <span>{t}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-5">
        {projects.map((p) => (
          <article key={p.id} className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-xs font-mono text-[#00C2C7]">
                {p.code} · {String(p.researchTrack).replace(/_/g, ' ').toUpperCase()}
              </div>
              <div className="text-xs font-mono text-slate-400">
                Status: <span className="text-white uppercase">{p.status}</span> · PI: {p.principalInvestigator}
              </div>
            </div>
            <h3 className="text-xl font-bold text-white">{p.title}</h3>
            <p className="text-sm text-slate-300 leading-relaxed">{p.abstract}</p>
            <p className="text-xs text-slate-400">
              <strong className="text-slate-200">Methodology:</strong> {p.methodology}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-800 text-xs">
              <div>
                <p className="font-mono text-slate-400 uppercase mb-1.5">Benchmarks</p>
                {(p.benchmarks || []).map((b: any) => (
                  <p key={b.benchmarkName} className="text-slate-300">
                    {b.benchmarkName}: {b.baselineScore} → {b.targetScore}
                  </p>
                ))}
              </div>
              <div>
                <p className="font-mono text-slate-400 uppercase mb-1.5">Registered Datasets</p>
                {(p.datasets || []).map((d: any) => (
                  <p key={d.name} className="text-slate-300">
                    {d.name} ({d.license})
                  </p>
                ))}
              </div>
              <div>
                <p className="font-mono text-slate-400 uppercase mb-1.5">Commercialization Path</p>
                <p className="text-slate-300">{p.commercializationPlan}</p>
              </div>
            </div>
          </article>
        ))}
      </div>

      <div className="mt-8 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => navigateToAppPath('/portal/innovation')}
          className="px-4 py-2.5 text-xs font-semibold text-[#0B1220] bg-[#00C2C7] hover:bg-[#00d6dc] rounded-lg cursor-pointer"
        >
          Submit Research Proposal via Client Portal
        </button>
        <button
          type="button"
          onClick={() => navigateToAppPath('/innovation/publications')}
          className="px-4 py-2.5 text-xs font-semibold text-white bg-[#111827] border border-slate-700 hover:border-[#00C2C7] rounded-lg cursor-pointer"
        >
          View Working Papers &amp; Publications
        </button>
      </div>
    </InnovationLayout>
  );
};

// ---------------------------------------------------------------------------
// 4. OPHIREUM AI Academy (/innovation/academy)
// ---------------------------------------------------------------------------
export const AiAcademyPage: React.FC = () => {
  const [courses, setCourses] = useState<any[]>([]);
  const [certCode, setCertCode] = useState('');
  const [certLookup, setCertLookup] = useState<any>(null);
  const [checkingCert, setCheckingCert] = useState(false);

  useEffect(() => {
    innovationFetch('/courses').then((res) => {
      if (res.ok) setCourses(res.data.courses || []);
    });
  }, []);

  const handleVerifyCertificate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!certCode.trim()) return;
    setCheckingCert(true);
    const res = await innovationFetch(`/certificates/verify/${encodeURIComponent(certCode.trim())}`);
    setCertLookup({ ok: res.ok, ...res.data });
    setCheckingCert(false);
  };

  return (
    <InnovationLayout
      currentPath="/innovation/academy"
      eyebrow="CENTER D3 · OPERATIONAL LMS"
      title="OPHIREUM AI Academy"
      subtitle="Structured artificial intelligence courses, practical engineering labs, graded assessments, and verifiable OPHIREUM-issued completion certificates."
      statusMeta="Credential Distinction: OPHIREUM-issued completion certificates are internal program credentials distinct from external accredited degrees or third-party vendor certifications."
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {courses.map((course) => (
          <article
            key={course.id}
            className="bg-[#111827] border border-slate-800 rounded-xl p-6 flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-[#00C2C7]">{course.code}</span>
                <span className="text-slate-400 uppercase">{course.level} · {course.durationHours} hrs</span>
              </div>
              <h2 className="mt-2.5 text-lg font-bold text-white">{course.title}</h2>
              <p className="mt-1 text-xs text-slate-400">Instructor: {course.instructorName}</p>
              <p className="mt-3 text-sm text-slate-300 leading-relaxed">{course.summary}</p>
              <div className="mt-4 pt-3 border-t border-slate-800 space-y-1.5 text-xs text-slate-400">
                <p className="font-mono text-slate-300 uppercase">Curriculum ({(course.lessons || []).length} Modules)</p>
                {(course.lessons || []).map((l: any) => (
                  <div key={l.id} className="flex justify-between gap-2">
                    <span className="truncate">{l.title}</span>
                    <span className="font-mono text-slate-500 shrink-0 tabular-nums">{l.durationMinutes}m</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-6 pt-4 border-t border-slate-800 flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono text-[#D4AF37]">Pass ≥ {course.passingScore}%</span>
              <button
                type="button"
                onClick={() => navigateToAppPath('/portal/innovation')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B1220] bg-[#00C2C7] hover:bg-[#00d6dc] rounded-lg cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Enroll in Portal</span>
              </button>
            </div>
          </article>
        ))}
      </div>

      {/* Live Public Certificate Verification Portal */}
      <section className="mt-10 bg-[#111827] border border-slate-800 rounded-xl p-6">
        <div className="flex items-center gap-2 text-white font-bold text-lg">
          <Award className="w-5 h-5 text-[#D4AF37]" />
          <h2>OPHIREUM Certificate Verification Registry</h2>
        </div>
        <p className="mt-1 text-xs text-slate-400 max-w-3xl">
          Verify an OPHIREUM-issued AI Academy completion certificate (format: <span className="font-mono text-slate-200">OPM-CERT-YYYY-XXXXXX</span>). Note that these credentials verify OPHIREUM AI Academy completion and are clearly distinguished from external third-party vendor or government-accredited certifications.
        </p>

        <form onSubmit={handleVerifyCertificate} className="mt-4 flex flex-col sm:flex-row gap-3 max-w-xl">
          <input
            value={certCode}
            onChange={(e) => setCertCode(e.target.value)}
            placeholder="Enter certificate code (e.g., OPM-CERT-2026-A1B2C3)"
            className="flex-1 px-3.5 py-2 text-sm font-mono bg-[#0B1220] border border-slate-700 rounded-lg text-white focus:outline-none focus:border-[#00C2C7]"
          />
          <button
            type="submit"
            disabled={checkingCert}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B1220] bg-[#00C2C7] hover:bg-[#00d6dc] rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{checkingCert ? 'Verifying...' : 'Verify Credential'}</span>
          </button>
        </form>

        {certLookup && (
          <div className="mt-4 p-4 rounded-lg bg-[#0B1220] border border-slate-800 text-xs">
            {certLookup.valid && certLookup.certificate ? (
              <div className="space-y-1.5">
                <p className="font-semibold text-[#00C2C7]">
                  VERIFIED OPHIREUM-ISSUED COMPLETION CERTIFICATE · {certLookup.certificate.certificateCode}
                </p>
                <p className="text-white">
                  Recipient: <strong>{certLookup.certificate.studentName}</strong> · Course:{' '}
                  <strong>{certLookup.certificate.courseTitle}</strong> ({certLookup.certificate.courseCode})
                </p>
                <p className="text-slate-400">
                  Assessment Score: {certLookup.certificate.assessmentScore}% · Issued:{' '}
                  {new Date(certLookup.certificate.issuedAt).toLocaleDateString()}
                </p>
                <p className="text-[11px] text-slate-500 pt-1">{certLookup.certificate.disclaimer}</p>
              </div>
            ) : (
              <p className="text-amber-300">{certLookup.error || 'Certificate code not found.'}</p>
            )}
          </div>
        )}
      </section>
    </InnovationLayout>
  );
};

// ---------------------------------------------------------------------------
// 5. Intelligent AI Workforce Innovation Center (/innovation/workforce)
// ---------------------------------------------------------------------------
export const WorkforceCenterPage: React.FC = () => {
  const [agents, setAgents] = useState<any[]>([]);

  useEffect(() => {
    innovationFetch('/agents/public').then((res) => {
      if (res.ok) setAgents(res.data.agents || []);
    });
  }, []);

  return (
    <InnovationLayout
      currentPath="/innovation/workforce"
      eyebrow="CENTER D4 · OPERATIONAL ORCHESTRATION"
      title="Intelligent AI Workforce Innovation Center"
      subtitle="Extends OPHIREUM’s 25 preserved enterprise operations agents (A00–A24) with 18 specialized Innovation-Support Agents (I01–I18) enforcing RBAC, authorized tool bindings, SHA-256 human approval gates, and append-only audit logs."
      statusMeta="18 Innovation Agents (I01–I18) + 25 Enterprise Core Agents (A00–A24) · Zero Autonomous Financial or External Submissions"
    >
      <div className="mb-8 p-5 rounded-xl bg-[#111827] border border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-white font-semibold text-sm">
            <Cpu className="w-4 h-4 text-[#00C2C7]" />
            <span>Governed Agent Execution &amp; Human Authorization</span>
          </div>
          <p className="text-xs text-slate-400 max-w-3xl">
            High-impact agents (I03 Grant Proposal Architect, I10 Strategic Partnerships Advisor, I13 Grant Budget &amp; Financial Analyst, I14 Compliance Reviewer, and I15 Responsible AI Risk Auditor) halt at a SHA-256 hash-bound human approval gate in the Admin Command Center.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigateToAppPath('/admin')}
          className="px-4 py-2 text-xs font-semibold text-[#0B1220] bg-[#00C2C7] hover:bg-[#00d6dc] rounded-lg cursor-pointer whitespace-nowrap shrink-0"
        >
          Open Admin Agent Console
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {agents.map((agent) => (
          <article key={agent.code} className="bg-[#111827] border border-slate-800 rounded-xl p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-[#00C2C7] font-semibold">{agent.code}</span>
                <span className={agent.requiresHumanApproval ? 'text-[#D4AF37]' : 'text-slate-400'}>
                  {agent.requiresHumanApproval ? 'Human Approval Gated' : 'Advisory / Read-Only'}
                </span>
              </div>
              <h3 className="mt-2 text-base font-bold text-white flex items-center gap-2">
                <Bot className="w-4 h-4 text-[#00C2C7] shrink-0" />
                <span>{agent.name}</span>
              </h3>
              <p className="mt-1 text-[11px] font-mono text-slate-400">{agent.domain}</p>
              <p className="mt-2.5 text-xs text-slate-300 leading-relaxed">{agent.purpose}</p>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-800 text-[11px] font-mono text-slate-400">
              Tools: {(agent.allowedTools || []).join(', ')}
            </div>
          </article>
        ))}
      </div>
    </InnovationLayout>
  );
};

// ---------------------------------------------------------------------------
// 6. AI Community & Social Development Center (/innovation/community)
// ---------------------------------------------------------------------------
export const CommunityCenterPage: React.FC = () => {
  const [projects, setProjects] = useState<any[]>([]);

  useEffect(() => {
    innovationFetch('/community/public').then((res) => {
      if (res.ok) setProjects(res.data.projects || []);
    });
  }, []);

  return (
    <InnovationLayout
      currentPath="/innovation/community"
      eyebrow="CENTER D5 · PILOT SOCIAL IMPACT"
      title="AI Community & Social Development Center"
      subtitle="Inclusive digital literacy workshops, nonprofit technology support, volunteer coordination, and measurable community capacity building anchored in Pampanga and Central Luzon."
      statusMeta="Pilot Social Initiative · Accessible Curriculum · Transparent Beneficiary Reporting"
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {projects.map((c) => (
          <article key={c.id} className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-[#00C2C7]">{c.code}</span>
              <span className="text-slate-400 uppercase">{c.status} · {c.location}</span>
            </div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <HeartHandshake className="w-5 h-5 text-[#00C2C7] shrink-0" />
              <span>{c.organizationName}</span>
            </h2>
            <p className="text-xs text-slate-400">Sector: {c.sector} · Coordinator: {c.coordinatorName}</p>
            <p className="text-sm text-slate-300 leading-relaxed">{c.needsAssessment}</p>
            <div className="grid grid-cols-3 gap-3 pt-3 border-t border-slate-800 text-xs">
              <div>
                <p className="text-slate-400">Target Beneficiaries</p>
                <p className="text-base font-bold text-white tabular-nums">{c.beneficiariesTarget}</p>
              </div>
              <div>
                <p className="text-slate-400">Reached</p>
                <p className="text-base font-bold text-[#00C2C7] tabular-nums">{c.beneficiariesReached}</p>
              </div>
              <div>
                <p className="text-slate-400">Volunteers</p>
                <p className="text-base font-bold text-white tabular-nums">{c.volunteersAssigned}</p>
              </div>
            </div>
          </article>
        ))}
      </div>

      <div className="mt-8 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => navigateToAppPath('/portal/innovation')}
          className="px-4 py-2.5 text-xs font-semibold text-[#0B1220] bg-[#00C2C7] hover:bg-[#00d6dc] rounded-lg cursor-pointer"
        >
          Register a Community Organization in Portal
        </button>
        <button
          type="button"
          onClick={() => navigateToAppPath('/innovation/impact-reports')}
          className="px-4 py-2.5 text-xs font-semibold text-white bg-[#111827] border border-slate-700 rounded-lg cursor-pointer"
        >
          Inspect Community Impact Reports
        </button>
      </div>
    </InnovationLayout>
  );
};

// ---------------------------------------------------------------------------
// 7. Responsible AI & Cybersecurity Center (/innovation/responsible-ai)
// ---------------------------------------------------------------------------
export const ResponsibleAiPage: React.FC = () => {
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    innovationFetch('/responsible-ai/public').then((res) => {
      if (res.ok) setData(res.data);
    });
  }, []);

  const systems: any[] = data?.systems || [];
  const summary = data?.transparencySummary || {};

  return (
    <InnovationLayout
      currentPath="/innovation/responsible-ai"
      eyebrow="CENTER D6 · OPERATIONAL GOVERNANCE"
      title="Responsible AI & Cybersecurity Center"
      subtitle="Public AI system registry, risk tier classification, RA 10173 privacy governance, prompt-injection defense controls, human oversight enforcement, and structured AI incident reporting."
      statusMeta="Operational Governance Center · Human-in-the-Loop Controls · Append-Only Audit Trails"
    >
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-5">
          <p className="text-xs font-mono text-slate-400">Publicly Registered AI Systems</p>
          <p className="mt-2 text-2xl font-bold text-white tabular-nums">
            {summary.totalRegisteredPublicSystems ?? systems.length}
          </p>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-5">
          <p className="text-xs font-mono text-slate-400">Open AI Incidents</p>
          <p className="mt-2 text-2xl font-bold text-[#00C2C7] tabular-nums">{summary.openIncidentsCount ?? 0}</p>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-5">
          <p className="text-xs font-mono text-slate-400">Privacy &amp; Compliance Framework</p>
          <p className="mt-2 text-xs font-semibold text-slate-200 leading-snug">
            {summary.privacyFramework || 'RA 10173 & Human-in-the-Loop Governance'}
          </p>
        </div>
      </div>

      <div className="space-y-5">
        {systems.map((sys) => (
          <article key={sys.id} className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono">
              <span className="text-[#00C2C7]">{sys.systemCode} · {sys.ownerDivision}</span>
              <span className="text-[#D4AF37] uppercase">
                Risk: {sys.riskTier} · {String(sys.humanOversightLevel).replace(/_/g, ' ')}
              </span>
            </div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#00C2C7] shrink-0" />
              <span>{sys.name}</span>
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">{sys.modelEvaluationSummary}</p>
            <p className="text-xs text-slate-400">
              <Lock className="w-3.5 h-3.5 inline mr-1 text-[#00C2C7]" />
              {sys.privacyStatus}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-800 text-xs">
              <div>
                <p className="font-mono text-slate-400 uppercase mb-1.5">Security Controls</p>
                <ul className="space-y-1 text-slate-300">
                  {(sys.securityControls || []).map((c: string) => (
                    <li key={c}>· {c}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-mono text-slate-400 uppercase mb-1.5">Compliance Evidence</p>
                <ul className="space-y-1 text-slate-300">
                  {(sys.complianceEvidence || []).map((e: string) => (
                    <li key={e}>· {e}</li>
                  ))}
                </ul>
              </div>
            </div>
          </article>
        ))}
      </div>

      <div className="mt-8">
        <button
          type="button"
          onClick={() => navigateToAppPath('/portal/innovation')}
          className="px-4 py-2.5 text-xs font-semibold text-[#0B1220] bg-[#00C2C7] hover:bg-[#00d6dc] rounded-lg cursor-pointer"
        >
          Report an AI Safety or Privacy Incident (Portal)
        </button>
      </div>
    </InnovationLayout>
  );
};
