import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  Building2,
  CheckCircle2,
  FlaskConical,
  Handshake,
  HeartHandshake,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { PortalLayout } from '../components/PortalLayout';
import { innovationFetch } from '../../innovation/innovationApi';
import { navigateToAppPath } from '../PortalRouter';

type WorkspaceTab = 'academy' | 'business' | 'research' | 'community' | 'evidence' | 'incidents' | 'records';

export const PortalInnovationPage: React.FC = () => {
  const [tab, setTab] = useState<WorkspaceTab>('academy');
  const [workspace, setWorkspace] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Assessment answer state keyed by `${enrollmentId}:${questionIdx}`
  const [answers, setAnswers] = useState<Record<string, number>>({});

  // Business profile & consultation forms (D1 2.0)
  const [bizName, setBizName] = useState('');
  const [bizIndustry, setBizIndustry] = useState('Services & Technology');
  const [bizContactName, setBizContactName] = useState('');
  const [bizConsent, setBizConsent] = useState(true);
  const [consultBizId, setConsultBizId] = useState('');
  const [consultTopic, setConsultTopic] = useState('');
  const [consultDate, setConsultDate] = useState(new Date().toISOString().slice(0, 10));
  const [hoursSaved, setHoursSaved] = useState('5');
  const [perfFeedback, setPerfFeedback] = useState('');

  // Research form
  const [resTitle, setResTitle] = useState('');
  const [resTrack, setResTrack] = useState('multi_agent_systems');
  const [resPi, setResPi] = useState('');
  const [resAbstract, setResAbstract] = useState('');
  const [resMethodology, setResMethodology] = useState('');

  // Community form
  const [comOrg, setComOrg] = useState('');
  const [comLocation, setComLocation] = useState('Pampanga, Philippines');
  const [comTarget, setComTarget] = useState('100');
  const [comNeeds, setComNeeds] = useState('');

  // Evidence upload form (Section 19)
  const [evEntityType, setEvEntityType] = useState('program_application');
  const [evFileName, setEvFileName] = useState('supporting-evidence.pdf');
  const [evMimeType, setEvMimeType] = useState('application/pdf');
  const [evSummary, setEvSummary] = useState('');

  // Incident form
  const [incSystem, setIncSystem] = useState('OPM-AI-001');
  const [incSeverity, setIncSeverity] = useState('medium');
  const [incCategory, setIncCategory] = useState('hallucination');
  const [incDesc, setIncDesc] = useState('');

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    const res = await innovationFetch('/portal/workspace', { includePortalAuth: true });
    if (res.ok) {
      setWorkspace(res.data);
      const profiles = res.data.businessProfiles || [];
      if (profiles.length > 0 && !consultBizId) {
        setConsultBizId(profiles[0].id);
      }
      setError(null);
    } else {
      setError(res.data.error || 'Could not load AI Innovation Workspace.');
    }
    setLoading(false);
  }, [consultBizId]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const handleEnroll = async (courseId: string) => {
    setNotice(null);
    setError(null);
    const res = await innovationFetch(`/portal/courses/${encodeURIComponent(courseId)}/enroll`, {
      method: 'POST',
      includePortalAuth: true,
      body: {},
    });
    if (!res.ok) {
      setError(res.data.error || 'Enrollment failed.');
      return;
    }
    setNotice(`Enrolled in ${res.data.enrollment?.courseTitle}.`);
    loadWorkspace();
  };

  const handleCompleteLesson = async (enrollmentId: string, lessonId: string) => {
    setNotice(null);
    setError(null);
    const res = await innovationFetch(`/portal/enrollments/${encodeURIComponent(enrollmentId)}/progress`, {
      method: 'POST',
      includePortalAuth: true,
      body: { completedLessonId: lessonId },
    });
    if (!res.ok) {
      setError(res.data.error || 'Could not update lesson progress.');
      return;
    }
    setNotice(
      res.data.certificateIssued
        ? `Course completed! OPHIREUM certificate issued: ${res.data.enrollment?.certificateCode}`
        : 'Lesson marked complete.'
    );
    loadWorkspace();
  };

  const handleSubmitAssessment = async (enrollmentId: string, questionCount: number) => {
    setNotice(null);
    setError(null);
    const selected: number[] = [];
    for (let i = 0; i < questionCount; i += 1) {
      selected.push(answers[`${enrollmentId}:${i}`] ?? 0);
    }
    const res = await innovationFetch(`/portal/enrollments/${encodeURIComponent(enrollmentId)}/progress`, {
      method: 'POST',
      includePortalAuth: true,
      body: { assessmentAnswers: selected },
    });
    if (!res.ok) {
      setError(res.data.error || 'Could not submit assessment.');
      return;
    }
    setNotice(
      res.data.certificateIssued
        ? `Assessment passed (${res.data.enrollment?.assessmentScore}%)! Certificate issued: ${res.data.enrollment?.certificateCode}`
        : `Assessment graded: ${res.data.enrollment?.assessmentScore}%. Complete all lessons and reach the passing score to issue your OPHIREUM certificate.`
    );
    loadWorkspace();
  };

  const handleRegisterBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setError(null);
    const res = await innovationFetch('/business/register', {
      method: 'POST',
      includePortalAuth: true,
      body: {
        businessName: bizName,
        industry: bizIndustry,
        contactName: bizContactName || workspace?.user?.email || 'Business Lead',
        contactEmail: workspace?.user?.email || 'client@ophireummultimedia.com',
        privacyConsent: bizConsent,
      },
    });
    if (!res.ok) {
      setError(res.data.error || 'Could not register business profile.');
      return;
    }
    setNotice(`Business profile registered: ${res.data.business?.referenceCode}`);
    setBizName('');
    setConsultBizId(res.data.business?.id || '');
    loadWorkspace();
  };

  const handleScheduleConsultation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consultBizId) return;
    setNotice(null);
    setError(null);
    const res = await innovationFetch(`/portal/businesses/${encodeURIComponent(consultBizId)}/consultations`, {
      method: 'POST',
      includePortalAuth: true,
      body: { requestedDate: consultDate, topic: consultTopic },
    });
    if (!res.ok) {
      setError(res.data.error || 'Could not schedule consultation.');
      return;
    }
    setNotice('AI Business Enablement consultation scheduled.');
    setConsultTopic('');
    loadWorkspace();
  };

  const handleLogPerformance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consultBizId) return;
    setNotice(null);
    setError(null);
    const res = await innovationFetch(`/portal/businesses/${encodeURIComponent(consultBizId)}/performance`, {
      method: 'PATCH',
      includePortalAuth: true,
      body: {
        measuredWeeklyHoursSaved: Number(hoursSaved) || 0,
        feedbackComment: perfFeedback || undefined,
        feedbackRating: 5,
      },
    });
    if (!res.ok) {
      setError(res.data.error || 'Could not update business performance.');
      return;
    }
    setNotice('Measured weekly productivity metrics updated.');
    setPerfFeedback('');
    loadWorkspace();
  };

  const handleCreateResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setError(null);
    const res = await innovationFetch('/portal/research-proposals', {
      method: 'POST',
      includePortalAuth: true,
      body: {
        title: resTitle,
        researchTrack: resTrack,
        principalInvestigator: resPi,
        abstract: resAbstract,
        methodology: resMethodology,
      },
    });
    if (!res.ok) {
      setError(res.data.error || 'Could not submit research proposal.');
      return;
    }
    setNotice(`Research proposal submitted: ${res.data.project?.code}`);
    setResTitle('');
    setResAbstract('');
    setResMethodology('');
    loadWorkspace();
  };

  const handleCreateCommunity = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setError(null);
    const res = await innovationFetch('/portal/community-organizations', {
      method: 'POST',
      includePortalAuth: true,
      body: {
        organizationName: comOrg,
        location: comLocation,
        beneficiariesTarget: Number(comTarget) || 50,
        needsAssessment: comNeeds,
      },
    });
    if (!res.ok) {
      setError(res.data.error || 'Could not register community organization.');
      return;
    }
    setNotice(`Community organization registered: ${res.data.project?.code}`);
    setComOrg('');
    setComNeeds('');
    loadWorkspace();
  };

  const handleUploadEvidence = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setError(null);
    const res = await innovationFetch('/portal/evidence', {
      method: 'POST',
      includePortalAuth: true,
      body: {
        entityType: evEntityType,
        fileName: evFileName,
        mimeType: evMimeType,
        byteSize: Math.max(512, evSummary.length * 4),
        contentSampleOrDigest: evSummary || evFileName,
      },
    });
    if (!res.ok) {
      setError(res.data.error || 'Evidence upload rejected.');
      return;
    }
    setNotice(
      `Evidence document ${res.data.document?.referenceCode} stored in quarantine (${res.data.document?.securityScanStatus}) with SHA-256 verification.`
    );
    setEvSummary('');
    loadWorkspace();
  };

  const handleReportIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setError(null);
    const res = await innovationFetch('/portal/ai-incidents', {
      method: 'POST',
      includePortalAuth: true,
      body: {
        systemCode: incSystem,
        severity: incSeverity,
        category: incCategory,
        description: incDesc,
      },
    });
    if (!res.ok) {
      setError(res.data.error || 'Could not report AI incident.');
      return;
    }
    setNotice(`AI Incident logged for Responsible AI triage: ${res.data.incident?.referenceCode}`);
    setIncDesc('');
    loadWorkspace();
  };

  const courses: any[] = workspace?.courses || [];
  const enrollments: any[] = workspace?.enrollments || [];
  const businessProfiles: any[] = workspace?.businessProfiles || [];
  const evidenceDocs: any[] = workspace?.evidenceDocuments || [];
  const partnerships: any[] = workspace?.partnerships || [];

  return (
    <PortalLayout
      title="AI Innovation & Academy Workspace 2.0"
      subtitle="Enroll across 5 AI Academy learning pathways, manage business enablement consultations & measured hours saved, upload quarantined evidence, submit research or community initiatives, and report AI incidents."
    >
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'academy', label: 'AI Academy (5 Levels)' },
            { id: 'business', label: 'Business Enablement' },
            { id: 'research', label: 'Research Lab' },
            { id: 'community', label: 'Community' },
            { id: 'evidence', label: 'Evidence & Partners' },
            { id: 'incidents', label: 'AI Incidents' },
            { id: 'records', label: 'My Records' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as WorkspaceTab)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                tab === t.id
                  ? 'bg-[#0F1D36] text-white'
                  : 'bg-white border border-[#E6E2D8] text-[#334155] hover:bg-[#FAF8F4]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => navigateToAppPath('/innovation')}
          className="text-xs font-semibold text-[#0F4C3A] hover:underline cursor-pointer"
        >
          Open Public AI Innovation Network →
        </button>
      </div>

      {notice && (
        <div className="mb-5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
          {notice}
        </div>
      )}
      {error && (
        <div className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-[#64748B]">Loading innovation workspace...</p>
      ) : (
        <>
          {tab === 'academy' && (
            <div className="space-y-6">
              {/* Active Enrollments */}
              <section className="bg-white border border-[#E6E2D8] rounded-xl p-5 space-y-4">
                <h2 className="text-base font-bold text-[#0F1D36] flex items-center gap-2">
                  <Award className="w-4 h-4 text-[#B8923A]" />
                  <span>My Enrollments &amp; OPHIREUM Certificates ({enrollments.length})</span>
                </h2>
                {enrollments.length === 0 ? (
                  <p className="text-xs text-[#64748B]">
                    You are not yet enrolled in an AI Academy pathway. Select any of the 5 structured courses below to begin.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {enrollments.map((enr) => {
                      const course = courses.find((c) => c.id === enr.courseId);
                      return (
                        <div key={enr.id} className="p-4 rounded-xl bg-[#FAF8F4] border border-[#E6E2D8] space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-xs font-mono text-[#0F4C3A]">{enr.courseCode}</p>
                              <h3 className="text-sm font-bold text-[#0F1D36]">{enr.courseTitle}</h3>
                            </div>
                            <div className="text-right text-xs font-mono">
                              <span className="font-bold text-[#0F1D36] tabular-nums">{enr.progressPercent}%</span>{' '}
                              · <span className="uppercase text-[#64748B]">{enr.status}</span>
                            </div>
                          </div>

                          {enr.certificateCode && (
                            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                              <strong>OPHIREUM-Issued Certificate:</strong>{' '}
                              <span className="font-mono">{enr.certificateCode}</span> · Score: {enr.assessmentScore}%
                              <p className="text-[11px] text-emerald-800 mt-0.5">{enr.certificateIssuerNote}</p>
                            </div>
                          )}

                          {course && (
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
                              <div className="space-y-1.5">
                                <p className="text-[11px] font-mono uppercase text-[#64748B]">Lessons</p>
                                {(course.lessons || []).map((l: any) => {
                                  const done = (enr.completedLessonIds || []).includes(l.id);
                                  return (
                                    <div key={l.id} className="flex items-center justify-between gap-2 text-xs py-1">
                                      <span className={done ? 'line-through text-[#64748B]' : 'text-[#0F1D36]'}>
                                        {l.title}
                                      </span>
                                      {done ? (
                                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                          <CheckCircle2 className="w-3.5 h-3.5" /> Done
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => handleCompleteLesson(enr.id, l.id)}
                                          className="px-2.5 py-1 rounded bg-[#0F4C3A] text-white text-[11px] font-semibold cursor-pointer"
                                        >
                                          Mark Complete
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>

                              <div className="space-y-2">
                                <p className="text-[11px] font-mono uppercase text-[#64748B]">
                                  Graded Assessment (Pass ≥ {course.passingScore}%)
                                </p>
                                {(course.assessmentQuestions || []).map((q: any, qIdx: number) => (
                                  <div key={q.id} className="text-xs space-y-1">
                                    <p className="font-medium text-[#0F1D36]">
                                      {qIdx + 1}. {q.prompt}
                                    </p>
                                    <select
                                      value={answers[`${enr.id}:${qIdx}`] ?? 0}
                                      onChange={(e) =>
                                        setAnswers((prev) => ({
                                          ...prev,
                                          [`${enr.id}:${qIdx}`]: Number(e.target.value),
                                        }))
                                      }
                                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E6E2D8] rounded"
                                    >
                                      {(q.options || []).map((opt: string, optIdx: number) => (
                                        <option key={opt} value={optIdx}>
                                          {opt}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                ))}
                                <button
                                  type="button"
                                  onClick={() => handleSubmitAssessment(enr.id, (course.assessmentQuestions || []).length)}
                                  className="px-3.5 py-1.5 rounded-lg bg-[#0F1D36] text-white text-xs font-semibold cursor-pointer"
                                >
                                  Submit Graded Assessment
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Available Courses (All 5 Pathways) */}
              <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {courses.map((c) => {
                  const already = enrollments.some((e) => e.courseId === c.id);
                  return (
                    <div key={c.id} className="bg-white border border-[#E6E2D8] rounded-xl p-5 flex flex-col justify-between">
                      <div>
                        <p className="text-xs font-mono text-[#0F4C3A]">
                          {c.code} · {String(c.pathwayLevel || c.level).replace(/_/g, ' ')}
                        </p>
                        <h3 className="mt-1 text-sm font-bold text-[#0F1D36] flex items-center gap-1.5">
                          <BookOpen className="w-4 h-4 text-[#B8923A] shrink-0" />
                          <span>{c.title}</span>
                        </h3>
                        <p className="mt-2 text-xs text-[#475569] leading-relaxed">{c.summary}</p>
                      </div>
                      <button
                        type="button"
                        disabled={already}
                        onClick={() => handleEnroll(c.id)}
                        className="mt-4 w-full py-2 text-xs font-semibold rounded-lg bg-[#0F4C3A] hover:bg-[#0B3B2D] text-white cursor-pointer disabled:opacity-50"
                      >
                        {already ? 'Enrolled' : 'Enroll in Pathway'}
                      </button>
                    </div>
                  );
                })}
              </section>
            </div>
          )}

          {tab === 'business' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form onSubmit={handleRegisterBusiness} className="bg-white border border-[#E6E2D8] rounded-xl p-5 space-y-3">
                <h2 className="text-base font-bold text-[#0F1D36] flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#0F4C3A]" />
                  <span>Register Business Profile</span>
                </h2>
                <input
                  required
                  placeholder="Business Legal Name *"
                  value={bizName}
                  onChange={(e) => setBizName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6E2D8] rounded-lg"
                />
                <div className="grid grid-cols-2 gap-3">
                  <input
                    placeholder="Industry"
                    value={bizIndustry}
                    onChange={(e) => setBizIndustry(e.target.value)}
                    className="px-3 py-2 text-sm border border-[#E6E2D8] rounded-lg"
                  />
                  <input
                    placeholder="Primary Contact Name"
                    value={bizContactName}
                    onChange={(e) => setBizContactName(e.target.value)}
                    className="px-3 py-2 text-sm border border-[#E6E2D8] rounded-lg"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-[#475569]">
                  <input type="checkbox" checked={bizConsent} onChange={(e) => setBizConsent(e.target.checked)} />
                  <span>Consent under RA 10173 for business enablement tracking</span>
                </label>
                <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-[#0F4C3A] rounded-lg cursor-pointer">
                  Save Business Profile
                </button>
              </form>

              <div className="bg-white border border-[#E6E2D8] rounded-xl p-5 space-y-4">
                <h2 className="text-base font-bold text-[#0F1D36]">
                  My Business Profiles, Consultations &amp; Productivity ({businessProfiles.length})
                </h2>
                {businessProfiles.length === 0 ? (
                  <p className="text-xs text-[#64748B]">Register a business profile to schedule consultations and track measured weekly hours saved.</p>
                ) : (
                  <>
                    <select
                      value={consultBizId}
                      onChange={(e) => setConsultBizId(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-[#E6E2D8] rounded-lg"
                    >
                      {businessProfiles.map((bp: any) => (
                        <option key={bp.id} value={bp.id}>
                          {bp.referenceCode} — {bp.businessName} (Saved: {bp.measuredWeeklyHoursSaved} hrs/wk)
                        </option>
                      ))}
                    </select>
                    <form onSubmit={handleScheduleConsultation} className="space-y-2 pt-2 border-t border-[#E6E2D8]">
                      <p className="text-xs font-semibold text-[#0F1D36]">Schedule Specialist Consultation</p>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="date"
                          value={consultDate}
                          onChange={(e) => setConsultDate(e.target.value)}
                          className="px-2.5 py-1.5 text-xs border border-[#E6E2D8] rounded"
                        />
                        <input
                          required
                          placeholder="Consultation Topic *"
                          value={consultTopic}
                          onChange={(e) => setConsultTopic(e.target.value)}
                          className="px-2.5 py-1.5 text-xs border border-[#E6E2D8] rounded"
                        />
                      </div>
                      <button type="submit" className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0F1D36] rounded cursor-pointer">
                        Book Consultation
                      </button>
                    </form>
                    <form onSubmit={handleLogPerformance} className="space-y-2 pt-2 border-t border-[#E6E2D8]">
                      <p className="text-xs font-semibold text-[#0F1D36]">Log Measured Weekly Productivity Savings</p>
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="number"
                          min={0}
                          value={hoursSaved}
                          onChange={(e) => setHoursSaved(e.target.value)}
                          placeholder="Hrs/wk saved"
                          className="px-2.5 py-1.5 text-xs border border-[#E6E2D8] rounded"
                        />
                        <input
                          placeholder="Measured outcome note"
                          value={perfFeedback}
                          onChange={(e) => setPerfFeedback(e.target.value)}
                          className="col-span-2 px-2.5 py-1.5 text-xs border border-[#E6E2D8] rounded"
                        />
                      </div>
                      <button type="submit" className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0F4C3A] rounded cursor-pointer">
                        Record Measured Impact
                      </button>
                    </form>
                  </>
                )}
              </div>
            </div>
          )}

          {tab === 'research' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form onSubmit={handleCreateResearch} className="bg-white border border-[#E6E2D8] rounded-xl p-5 space-y-3">
                <h2 className="text-base font-bold text-[#0F1D36] flex items-center gap-2">
                  <FlaskConical className="w-4 h-4 text-[#0F4C3A]" />
                  <span>Submit Research Proposal</span>
                </h2>
                <input
                  required
                  placeholder="Proposal Title *"
                  value={resTitle}
                  onChange={(e) => setResTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6E2D8] rounded-lg"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    value={resTrack}
                    onChange={(e) => setResTrack(e.target.value)}
                    className="px-3 py-2 text-sm border border-[#E6E2D8] rounded-lg"
                  >
                    <option value="multi_agent_systems">Multi-Agent Systems</option>
                    <option value="philippine_language_ai">Philippine-Language AI</option>
                    <option value="kapampangan_language_eval">Kapampangan Language Evaluation</option>
                    <option value="conversational_intelligence">Conversational Intelligence</option>
                    <option value="knowledge_retrieval">Knowledge Retrieval (RAG)</option>
                    <option value="responsible_ai">Responsible AI</option>
                    <option value="intelligent_document_processing">Intelligent Document Processing</option>
                    <option value="enterprise_automation">Enterprise Automation</option>
                    <option value="ai_interoperability">AI Interoperability</option>
                    <option value="human_ai_collaboration">Human-AI Collaboration</option>
                  </select>
                  <input
                    placeholder="Principal Investigator"
                    value={resPi}
                    onChange={(e) => setResPi(e.target.value)}
                    className="px-3 py-2 text-sm border border-[#E6E2D8] rounded-lg"
                  />
                </div>
                <textarea
                  required
                  rows={3}
                  placeholder="Abstract *"
                  value={resAbstract}
                  onChange={(e) => setResAbstract(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6E2D8] rounded-lg"
                />
                <textarea
                  required
                  rows={3}
                  placeholder="Methodology & Evaluation Plan *"
                  value={resMethodology}
                  onChange={(e) => setResMethodology(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6E2D8] rounded-lg"
                />
                <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-[#0F4C3A] rounded-lg cursor-pointer">
                  Submit Proposal
                </button>
              </form>

              <div className="bg-white border border-[#E6E2D8] rounded-xl p-5 space-y-3">
                <h2 className="text-base font-bold text-[#0F1D36]">
                  My Submitted Research Proposals ({(workspace?.researchProposals || []).length})
                </h2>
                {(workspace?.researchProposals || []).map((p: any) => (
                  <div key={p.id} className="p-3.5 rounded-lg bg-[#FAF8F4] border border-[#E6E2D8] text-xs space-y-1">
                    <p className="font-mono text-[#0F4C3A]">{p.code} · {p.status}</p>
                    <p className="font-bold text-[#0F1D36]">{p.title}</p>
                    <p className="text-[#475569]">{p.abstract}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'community' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form onSubmit={handleCreateCommunity} className="bg-white border border-[#E6E2D8] rounded-xl p-5 space-y-3">
                <h2 className="text-base font-bold text-[#0F1D36] flex items-center gap-2">
                  <HeartHandshake className="w-4 h-4 text-[#0F4C3A]" />
                  <span>Register Community Organization</span>
                </h2>
                <input
                  required
                  placeholder="Community / Nonprofit Organization Name *"
                  value={comOrg}
                  onChange={(e) => setComOrg(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6E2D8] rounded-lg"
                />
                <div className="grid grid-cols-2 gap-3">
                  <input
                    placeholder="Location"
                    value={comLocation}
                    onChange={(e) => setComLocation(e.target.value)}
                    className="px-3 py-2 text-sm border border-[#E6E2D8] rounded-lg"
                  />
                  <input
                    type="number"
                    min={1}
                    placeholder="Target Beneficiaries"
                    value={comTarget}
                    onChange={(e) => setComTarget(e.target.value)}
                    className="px-3 py-2 text-sm border border-[#E6E2D8] rounded-lg"
                  />
                </div>
                <textarea
                  required
                  rows={3}
                  placeholder="Community Needs Assessment *"
                  value={comNeeds}
                  onChange={(e) => setComNeeds(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6E2D8] rounded-lg"
                />
                <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-[#0F4C3A] rounded-lg cursor-pointer">
                  Register Organization
                </button>
              </form>

              <div className="bg-white border border-[#E6E2D8] rounded-xl p-5 space-y-3">
                <h2 className="text-base font-bold text-[#0F1D36]">
                  My Community Projects ({(workspace?.communityProjects || []).length})
                </h2>
                {(workspace?.communityProjects || []).map((c: any) => (
                  <div key={c.id} className="p-3.5 rounded-lg bg-[#FAF8F4] border border-[#E6E2D8] text-xs space-y-1">
                    <p className="font-mono text-[#0F4C3A]">{c.code} · {c.status}</p>
                    <p className="font-bold text-[#0F1D36]">{c.organizationName}</p>
                    <p className="text-[#475569]">{c.location} · Target: {c.beneficiariesTarget}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'evidence' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form onSubmit={handleUploadEvidence} className="bg-white border border-[#E6E2D8] rounded-xl p-5 space-y-3">
                <h2 className="text-base font-bold text-[#0F1D36] flex items-center gap-2">
                  <Upload className="w-4 h-4 text-[#0F4C3A]" />
                  <span>Upload Supporting Evidence (Quarantined by Default)</span>
                </h2>
                <p className="text-xs text-[#64748B]">
                  Allowed formats: PDF, PNG, JPEG, CSV, JSON, TXT, DOCX, XLSX (max 25 MB). Uploads receive a SHA-256 integrity hash and remain quarantined until administrator security verification.
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={evEntityType}
                    onChange={(e) => setEvEntityType(e.target.value)}
                    className="px-3 py-2 text-xs border border-[#E6E2D8] rounded-lg"
                  >
                    <option value="program_application">Program Application</option>
                    <option value="business_assessment">Business Assessment</option>
                    <option value="research_project">Research Proposal</option>
                    <option value="community_project">Community Project</option>
                    <option value="partnership">Partnership Collaboration</option>
                  </select>
                  <select
                    value={evMimeType}
                    onChange={(e) => setEvMimeType(e.target.value)}
                    className="px-3 py-2 text-xs border border-[#E6E2D8] rounded-lg"
                  >
                    <option value="application/pdf">PDF Document</option>
                    <option value="image/png">PNG Image</option>
                    <option value="text/csv">CSV Spreadsheet</option>
                    <option value="text/plain">Plain Text</option>
                  </select>
                </div>
                <input
                  required
                  value={evFileName}
                  onChange={(e) => setEvFileName(e.target.value)}
                  placeholder="File Name (e.g., dti-certificate.pdf) *"
                  className="w-full px-3 py-2 text-sm border border-[#E6E2D8] rounded-lg"
                />
                <textarea
                  rows={2}
                  value={evSummary}
                  onChange={(e) => setEvSummary(e.target.value)}
                  placeholder="Document description / checksum verification note"
                  className="w-full px-3 py-2 text-sm border border-[#E6E2D8] rounded-lg"
                />
                <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-[#0F4C3A] rounded-lg cursor-pointer">
                  Register Evidence Document
                </button>
              </form>

              <div className="space-y-4">
                <div className="bg-white border border-[#E6E2D8] rounded-xl p-5 space-y-3">
                  <h2 className="text-base font-bold text-[#0F1D36] flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#0F4C3A]" />
                    <span>My Evidence Vault ({evidenceDocs.length})</span>
                  </h2>
                  {evidenceDocs.length === 0 ? (
                    <p className="text-xs text-[#64748B]">No private evidence documents uploaded yet.</p>
                  ) : (
                    evidenceDocs.map((doc: any) => (
                      <div key={doc.id} className="p-3 rounded-lg bg-[#FAF8F4] border border-[#E6E2D8] text-xs space-y-1">
                        <p className="font-mono text-[#0F4C3A]">
                          {doc.referenceCode} · v{doc.versionNumber} · {doc.securityScanStatus}
                        </p>
                        <p className="font-semibold text-[#0F1D36]">{doc.fileName}</p>
                        <p className="font-mono text-[10px] text-[#64748B]">SHA-256: {String(doc.sha256Checksum).slice(0, 24)}...</p>
                      </div>
                    ))
                  )}
                </div>

                <div className="bg-white border border-[#E6E2D8] rounded-xl p-5 space-y-2">
                  <h2 className="text-sm font-bold text-[#0F1D36] flex items-center gap-2">
                    <Handshake className="w-4 h-4 text-[#B8923A]" />
                    <span>Strategic Collaboration Tracks ({partnerships.length})</span>
                  </h2>
                  {partnerships.map((p: any) => (
                    <div key={p.code} className="p-2.5 rounded bg-[#FAF8F4] border border-[#E6E2D8] text-xs flex justify-between gap-2">
                      <span className="font-semibold text-[#0F1D36]">{p.organizationName}</span>
                      <span className="font-mono text-[11px] text-[#64748B] uppercase">
                        {String(p.verificationStatus).replace(/_/g, ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'incidents' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form onSubmit={handleReportIncident} className="bg-white border border-[#E6E2D8] rounded-xl p-5 space-y-3">
                <h2 className="text-base font-bold text-[#0F1D36] flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-rose-700" />
                  <span>Report AI Safety / Privacy Incident</span>
                </h2>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    value={incSystem}
                    onChange={(e) => setIncSystem(e.target.value)}
                    placeholder="System Code"
                    className="px-3 py-2 text-xs border border-[#E6E2D8] rounded-lg"
                  />
                  <select
                    value={incSeverity}
                    onChange={(e) => setIncSeverity(e.target.value)}
                    className="px-3 py-2 text-xs border border-[#E6E2D8] rounded-lg"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                  <select
                    value={incCategory}
                    onChange={(e) => setIncCategory(e.target.value)}
                    className="px-3 py-2 text-xs border border-[#E6E2D8] rounded-lg"
                  >
                    <option value="hallucination">Hallucination</option>
                    <option value="privacy_leak">Privacy Concern</option>
                    <option value="prompt_injection">Prompt Injection</option>
                    <option value="bias_fairness">Bias / Fairness</option>
                    <option value="security">Security</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <textarea
                  required
                  rows={4}
                  placeholder="Describe the observed AI behavior, prompt context, or safety concern *"
                  value={incDesc}
                  onChange={(e) => setIncDesc(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6E2D8] rounded-lg"
                />
                <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-[#0F1D36] rounded-lg cursor-pointer">
                  Submit Incident Report
                </button>
              </form>

              <div className="bg-white border border-[#E6E2D8] rounded-xl p-5 space-y-3">
                <h2 className="text-base font-bold text-[#0F1D36]">
                  My Reported AI Incidents ({(workspace?.reportedIncidents || []).length})
                </h2>
                {(workspace?.reportedIncidents || []).map((inc: any) => (
                  <div key={inc.id} className="p-3.5 rounded-lg bg-[#FAF8F4] border border-[#E6E2D8] text-xs space-y-1">
                    <p className="font-mono text-rose-700">{inc.referenceCode} · {inc.severity} · {inc.status}</p>
                    <p className="text-[#0F1D36]">{inc.description}</p>
                    <p className="text-[#475569]">Action: {inc.correctiveAction}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'records' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-[#E6E2D8] rounded-xl p-5 space-y-3">
                <h2 className="text-base font-bold text-[#0F1D36]">
                  My Program Applications ({(workspace?.programApplications || []).length})
                </h2>
                {(workspace?.programApplications || []).map((app: any) => (
                  <div key={app.id} className="p-3 rounded-lg bg-[#FAF8F4] border border-[#E6E2D8] text-xs">
                    <p className="font-mono text-[#0F4C3A]">{app.referenceCode} · {app.status}</p>
                    <p className="font-semibold text-[#0F1D36]">{app.programSlug} — {app.organizationName}</p>
                  </div>
                ))}
              </div>
              <div className="bg-white border border-[#E6E2D8] rounded-xl p-5 space-y-3">
                <h2 className="text-base font-bold text-[#0F1D36]">
                  My Business AI Readiness Assessments ({(workspace?.businessAssessments || []).length})
                </h2>
                {(workspace?.businessAssessments || []).map((b: any) => (
                  <div key={b.id} className="p-3 rounded-lg bg-[#FAF8F4] border border-[#E6E2D8] text-xs">
                    <p className="font-mono text-[#0F4C3A]">{b.referenceCode} · Score {b.overallReadinessScore}/100 ({b.readinessTier})</p>
                    <p className="font-semibold text-[#0F1D36]">{b.businessName}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </PortalLayout>
  );
};
