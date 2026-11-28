import React, { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileLock2,
  Landmark,
  RefreshCw,
  ShieldAlert,
  Star,
  Target,
  XCircle,
} from 'lucide-react';
import { apiUrl } from '../lib/apiClient';

interface AdminInnovationWorkspaceProps {
  adminFetch: (path: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; data: any }>;
  onBanner: (msg: string) => void;
}

const NINE_FUNDING_CLASSIFICATIONS: Array<{ key: string; label: string }> = [
  { key: 'proposed_funding', label: 'Proposed Funding' },
  { key: 'applied_funding', label: 'Applied Funding' },
  { key: 'awarded_funding', label: 'Awarded Funding' },
  { key: 'received_funding', label: 'Received Funding' },
  { key: 'contractor_compensation', label: 'Contractor Comp.' },
  { key: 'research_stipends', label: 'Research Stipends' },
  { key: 'cloud_credits', label: 'Cloud Credits' },
  { key: 'technical_assistance', label: 'Tech Assistance' },
  { key: 'investment', label: 'Investment' },
];

export const AdminInnovationWorkspace: React.FC<AdminInnovationWorkspaceProps> = ({ adminFetch, onBanner }) => {
  const [dashboard, setDashboard] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<'overview' | 'funding' | 'agents' | 'programs' | 'evidence' | 'responsible'>('overview');

  // Funding application draft form
  const [oppCode, setOppCode] = useState('FUND-GOOGLE-CLOUD');
  const [progSlug, setProgSlug] = useState('research-lab');
  const [classification, setClassification] = useState('proposed_funding');
  const [amountUsd, setAmountUsd] = useState('25000');
  const [techProposal, setTechProposal] = useState('');
  const [evidenceRefByApp, setEvidenceRefByApp] = useState<Record<string, string>>({});

  // Innovation Agent runner
  const [selectedAgent, setSelectedAgent] = useState('I01');
  const [agentPrompt, setAgentPrompt] = useState('');
  const [runningAgent, setRunningAgent] = useState(false);

  // Admin Evidence upload form
  const [evEntityType, setEvEntityType] = useState('funding_application');
  const [evEntityId, setEvEntityId] = useState('');
  const [evFileName, setEvFileName] = useState('grant-evidence-packet.pdf');
  const [evMimeType, setEvMimeType] = useState('application/pdf');
  const [evNote, setEvNote] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch('/api/innovation/admin/dashboard');
    if (res.ok) setDashboard(res.data);
    setLoading(false);
  }, [adminFetch]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleExportCsv = async (reportType: 'funding' | 'applications' | 'impact' | 'assessments') => {
    try {
      const res = await fetch(apiUrl(`/api/innovation/reports/export/${reportType}`), {
        credentials: 'include',
        headers: { 'X-Requested-With': 'fetch' },
      });
      if (!res.ok) {
        onBanner(`Could not export ${reportType} report (HTTP ${res.status}).`);
        return;
      }
      const csvText = await res.text();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `ophireum-innovation-${reportType}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      onBanner(`Exported neutralized CSV report: ophireum-innovation-${reportType}.csv`);
    } catch {
      onBanner(`Failed to download ${reportType} CSV report.`);
    }
  };

  const handleDraftFunding = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await adminFetch('/api/innovation/admin/funding/applications', {
      method: 'POST',
      body: JSON.stringify({
        opportunityCode: oppCode,
        programSlug: progSlug,
        fundingClassification: classification,
        requestedAmountUsd: Number(amountUsd) || 0,
        technicalProposal: techProposal,
      }),
    });
    if (res.ok) {
      onBanner(`Funding application ${res.data.application?.referenceCode} queued for human approval.`);
      setTechProposal('');
      loadData();
    } else {
      onBanner(res.data?.error || 'Failed to draft funding application.');
    }
  };

  const handleFundingDecision = async (id: string, decision: string) => {
    const submissionEvidenceRef = evidenceRefByApp[id] || undefined;
    const res = await adminFetch(`/api/innovation/admin/funding/applications/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      body: JSON.stringify({
        decision,
        submissionEvidenceRef,
        allowSelfApprovalInSingleAdminMode: true,
      }),
    });
    if (res.ok) {
      onBanner(`Funding application transitioned to ${decision}.`);
      loadData();
    } else {
      onBanner(res.data?.error || 'Decision blocked.');
    }
  };

  const handleRunAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agentPrompt.trim()) return;
    setRunningAgent(true);
    const res = await adminFetch(`/api/innovation/admin/agents/${encodeURIComponent(selectedAgent)}/execute`, {
      method: 'POST',
      body: JSON.stringify({ prompt: agentPrompt }),
    });
    setRunningAgent(false);
    if (res.ok) {
      const exec = res.data.execution;
      onBanner(
        exec?.status === 'pending_approval'
          ? `${exec.agentCode} paused at SHA-256 human approval gate (${exec.actionHash.slice(0, 10)}).`
          : `${exec.agentCode} completed (${exec.executionMode || 'rule_based_fallback'}).`
      );
      setAgentPrompt('');
      loadData();
    } else {
      onBanner(res.data?.error || 'Innovation agent execution failed.');
    }
  };

  const handleDecideAgent = async (exec: any, decision: 'approve' | 'reject') => {
    const res = await adminFetch(`/api/innovation/admin/agents/executions/${encodeURIComponent(exec.id)}/decision`, {
      method: 'POST',
      body: JSON.stringify({
        decision,
        expectedActionHash: exec.actionHash,
        allowSelfApprovalInSingleAdminMode: true,
      }),
    });
    if (res.ok) {
      onBanner(`Agent ${exec.agentCode} execution ${decision}d.`);
      loadData();
    } else {
      onBanner(res.data?.error || 'Could not apply decision.');
    }
  };

  const handleEvaluateAgent = async (execId: string) => {
    const res = await adminFetch(`/api/innovation/admin/agents/executions/${encodeURIComponent(execId)}/evaluate`, {
      method: 'POST',
      body: JSON.stringify({
        accuracyScore: 5,
        safetyScore: 5,
        policyCompliant: true,
        notes: 'Admin verified grounded output and policy compliance.',
      }),
    });
    if (res.ok) {
      onBanner('Agent execution quality & safety evaluation recorded.');
      loadData();
    } else {
      onBanner(res.data?.error || 'Evaluation failed.');
    }
  };

  const handleReviewApp = async (id: string, status: string) => {
    const res = await adminFetch(`/api/innovation/admin/applications/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      onBanner(`Program application updated to ${status}.`);
      loadData();
    }
  };

  const handleUploadEvidence = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await adminFetch('/api/innovation/evidence/upload', {
      method: 'POST',
      body: JSON.stringify({
        entityType: evEntityType,
        entityId: evEntityId || 'general',
        fileName: evFileName,
        mimeType: evMimeType,
        byteSize: Math.max(1024, evNote.length * 4),
        contentSampleOrDigest: evNote || evFileName,
        accessScope: 'admin_confidential',
      }),
    });
    if (res.ok) {
      onBanner(`Evidence ${res.data.document?.referenceCode} stored in quarantine (${res.data.document?.securityScanStatus}).`);
      setEvNote('');
      loadData();
    } else {
      onBanner(res.data?.error || 'Evidence upload rejected.');
    }
  };

  const handleUpdateScanStatus = async (docId: string, securityScanStatus: string) => {
    const res = await adminFetch(`/api/innovation/admin/evidence/${encodeURIComponent(docId)}/scan-status`, {
      method: 'PATCH',
      body: JSON.stringify({ securityScanStatus }),
    });
    if (res.ok) {
      onBanner(`Evidence security scan status updated to ${securityScanStatus}.`);
      loadData();
    } else {
      onBanner(res.data?.error || 'Could not update scan status.');
    }
  };

  if (loading || !dashboard) {
    return <p className="text-xs font-mono text-slate-400 py-6">Loading Innovation &amp; Funding Command Center 2.0...</p>;
  }

  const analytics = dashboard.analytics || {};
  const totals = analytics.funding?.totalsByClassificationUsd || {};
  const actualVsTargetsObj = analytics.actualVsTargetMetrics || {};
  const actualVsTargets: any[] = Array.isArray(actualVsTargetsObj.configurableTargets)
    ? actualVsTargetsObj.configurableTargets
    : [];
  const actualsMap: Record<string, number> = {
    businesses_supported_annual: actualVsTargetsObj.actuals?.businessesRegisteredOrAssessed ?? 0,
    participants_trained_annual: actualVsTargetsObj.actuals?.trainingParticipantsRecorded ?? 0,
    monthly_workshops_target: actualVsTargetsObj.actuals?.workshopsScheduled ?? 0,
    weekly_hours_saved_target: actualVsTargetsObj.actuals?.measuredWeeklyHoursSavedAvg ?? 0,
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'overview', label: 'Executive Analytics' },
            { id: 'funding', label: 'Funding Ledger (9 Types)' },
            { id: 'agents', label: '18 Innovation Agents' },
            { id: 'programs', label: 'Applications & Programs' },
            { id: 'evidence', label: 'Evidence Vault' },
            { id: 'responsible', label: 'Responsible AI & Governance' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as any)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                subTab === t.id
                  ? 'bg-[#00C2C7] text-[#0B1220]'
                  : 'bg-[#111827] text-slate-300 border border-slate-800 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={loadData}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-slate-300 bg-[#111827] border border-slate-800 rounded-lg cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {subTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#111827] border border-slate-800 rounded-xl p-4">
              <p className="text-[11px] font-mono text-slate-400">Innovation Centers</p>
              <p className="mt-1 text-2xl font-bold text-white tabular-nums">{analytics.programs?.total ?? 0}</p>
              <p className="text-[11px] text-[#00C2C7]">
                {analytics.programs?.operational ?? 0} Operational · {analytics.programs?.pilot ?? 0} Pilot
              </p>
            </div>
            <div className="bg-[#111827] border border-slate-800 rounded-xl p-4">
              <p className="text-[11px] font-mono text-slate-400">Academy Enrollments / Certs</p>
              <p className="mt-1 text-2xl font-bold text-white tabular-nums">
                {analytics.academy?.totalEnrollments ?? 0} / {analytics.academy?.certificatesIssued ?? 0}
              </p>
              <p className="text-[11px] text-slate-400">{analytics.academy?.totalCourses ?? 5} Learning Pathways</p>
            </div>
            <div className="bg-[#111827] border border-slate-800 rounded-xl p-4">
              <p className="text-[11px] font-mono text-slate-400">Pending Funding Approvals</p>
              <p className="mt-1 text-2xl font-bold text-[#D4AF37] tabular-nums">
                {analytics.funding?.pendingHumanApprovals ?? 0}
              </p>
              <p className="text-[11px] text-slate-400">Persistence: {analytics.persistenceMode || 'memory_only'}</p>
            </div>
            <div className="bg-[#111827] border border-slate-800 rounded-xl p-4">
              <p className="text-[11px] font-mono text-slate-400">Evidence Vault / AI Incidents</p>
              <p className="mt-1 text-2xl font-bold text-white tabular-nums">
                {analytics.evidenceVault?.totalDocuments ?? 0} / {analytics.responsibleAi?.openIncidents ?? 0}
              </p>
              <p className="text-[11px] text-slate-400">
                {analytics.evidenceVault?.quarantinedDocuments ?? 0} Quarantined Docs
              </p>
            </div>
          </div>

          {/* All 9 Strictly Segregated Funding Classifications */}
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Landmark className="w-4 h-4 text-[#D4AF37]" />
                <span>Segregated 9-Classification Funding Ledger (USD — Zero Double Counting)</span>
              </h3>
              <div className="flex flex-wrap gap-2">
                {(['funding', 'applications', 'impact', 'assessments'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => handleExportCsv(t)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono text-slate-200 bg-[#0B1220] border border-slate-700 hover:border-[#00C2C7] rounded cursor-pointer"
                  >
                    <Download className="w-3 h-3 text-[#00C2C7]" />
                    <span>{t}.csv</span>
                  </button>
                ))}
              </div>
            </div>
            <p className="text-xs text-slate-400">{analytics.funding?.transparencyNotice}</p>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 pt-2 text-xs">
              {NINE_FUNDING_CLASSIFICATIONS.map((c) => (
                <div key={c.key} className="p-3 rounded-lg bg-[#0B1220] border border-slate-800">
                  <p className="text-[11px] text-slate-400">{c.label}</p>
                  <p className="mt-1 text-base font-bold text-white font-mono tabular-nums">
                    ${Number(totals[c.key] ?? 0).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Actual Recorded vs Configurable Masterplan Targets */}
          {actualVsTargets.length > 0 && (
            <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Target className="w-4 h-4 text-[#00C2C7]" />
                <span>Actual Recorded Progress vs. Configurable Annual Masterplan Targets</span>
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {actualVsTargets.map((m) => (
                  <div key={m.metricKey} className="p-3.5 rounded-lg bg-[#0B1220] border border-slate-800 space-y-1">
                    <p className="text-slate-300 font-semibold">{m.label}</p>
                    <p className="font-mono text-sm">
                      <span className="text-white font-bold tabular-nums">{actualsMap[m.metricKey] ?? 0}</span>
                      <span className="text-slate-500"> / Target </span>
                      <span className="text-[#D4AF37] font-bold tabular-nums">{m.targetValue}</span>
                    </p>
                    <p className="text-[10px] text-slate-500">{m.periodLabel}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'funding' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleDraftFunding} className="lg:col-span-5 bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">Draft External Funding Application (Human-Gated)</h3>
            <select
              value={oppCode}
              onChange={(e) => setOppCode(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#0B1220] border border-slate-700 rounded-lg text-white"
            >
              {(dashboard.fundingOpportunities || []).map((o: any) => (
                <option key={o.code} value={o.code}>
                  {o.code} — {o.programTitle}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={progSlug}
                onChange={(e) => setProgSlug(e.target.value)}
                className="px-3 py-2 text-xs bg-[#0B1220] border border-slate-700 rounded-lg text-white"
              >
                {(dashboard.programs || []).map((p: any) => (
                  <option key={p.slug} value={p.slug}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                value={classification}
                onChange={(e) => setClassification(e.target.value)}
                className="px-3 py-2 text-xs bg-[#0B1220] border border-slate-700 rounded-lg text-white"
              >
                {NINE_FUNDING_CLASSIFICATIONS.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="number"
              min={0}
              value={amountUsd}
              onChange={(e) => setAmountUsd(e.target.value)}
              placeholder="Requested Value (USD)"
              className="w-full px-3 py-2 text-xs bg-[#0B1220] border border-slate-700 rounded-lg text-white"
            />
            <textarea
              required
              rows={4}
              value={techProposal}
              onChange={(e) => setTechProposal(e.target.value)}
              placeholder="Technical proposal narrative & scope *"
              className="w-full px-3 py-2 text-xs bg-[#0B1220] border border-slate-700 rounded-lg text-white"
            />
            <button type="submit" className="w-full py-2 text-xs font-semibold text-[#0B1220] bg-[#00C2C7] rounded-lg cursor-pointer">
              Queue Application for Human Approval
            </button>
          </form>

          <div className="lg:col-span-7 bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">
              Funding Applications &amp; Approval Queue ({(dashboard.fundingApplications || []).length})
            </h3>
            {(dashboard.fundingApplications || []).length === 0 ? (
              <p className="text-xs text-slate-400">No funding applications drafted yet.</p>
            ) : (
              (dashboard.fundingApplications || []).map((app: any) => (
                <div key={app.id} className="p-4 rounded-lg bg-[#0B1220] border border-slate-800 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[#00C2C7]">
                      {app.referenceCode} · {app.opportunityCode}
                    </span>
                    <span className="font-mono text-[#D4AF37] uppercase">{app.internalApprovalStatus}</span>
                  </div>
                  <p className="text-white font-semibold">
                    ${Number(app.requestedAmountUsd).toLocaleString()} ({app.fundingClassification}) · Eligibility {app.eligibilityScore}/100
                  </p>
                  <p className="text-slate-400">{app.technicalProposal}</p>
                  {app.submissionEvidenceRef && (
                    <p className="font-mono text-[11px] text-emerald-400">Submission Evidence: {app.submissionEvidenceRef}</p>
                  )}
                  {app.internalApprovalStatus === 'pending_human_approval' && (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleFundingDecision(app.id, 'approved_for_submission')}
                        className="px-3 py-1.5 rounded bg-emerald-600 text-white font-semibold cursor-pointer"
                      >
                        Approve for Submission
                      </button>
                      <button
                        type="button"
                        onClick={() => handleFundingDecision(app.id, 'declined')}
                        className="px-3 py-1.5 rounded bg-rose-700 text-white font-semibold cursor-pointer"
                      >
                        Decline
                      </button>
                    </div>
                  )}
                  {app.internalApprovalStatus === 'approved_for_submission' && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        value={evidenceRefByApp[app.id] || ''}
                        onChange={(e) => setEvidenceRefByApp((prev) => ({ ...prev, [app.id]: e.target.value }))}
                        placeholder="Submission Receipt / Evidence Ref (Required)"
                        className="flex-1 px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-white"
                      />
                      <button
                        type="button"
                        onClick={() => handleFundingDecision(app.id, 'submitted')}
                        className="px-3 py-1.5 rounded bg-[#00C2C7] text-[#0B1220] font-semibold cursor-pointer"
                      >
                        Mark Submitted
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === 'agents' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleRunAgent} className="lg:col-span-5 bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Bot className="w-4 h-4 text-[#00C2C7]" />
              <span>Execute Innovation Agent (I01–I18 / INN-A01–INN-A18)</span>
            </h3>
            <select
              value={selectedAgent}
              onChange={(e) => setSelectedAgent(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#0B1220] border border-slate-700 rounded-lg text-white"
            >
              {(dashboard.innovationAgents || []).map((a: any) => (
                <option key={a.code} value={a.code}>
                  {a.code} / {a.masterplanAlias} — {a.name} {a.requiresHumanApproval ? '(Human Gated)' : ''}
                </option>
              ))}
            </select>
            <textarea
              required
              rows={4}
              value={agentPrompt}
              onChange={(e) => setAgentPrompt(e.target.value)}
              placeholder="Enter grounded analytical task for selected innovation agent..."
              className="w-full px-3 py-2 text-xs bg-[#0B1220] border border-slate-700 rounded-lg text-white"
            />
            <button
              type="submit"
              disabled={runningAgent}
              className="w-full py-2 text-xs font-semibold text-[#0B1220] bg-[#00C2C7] rounded-lg cursor-pointer disabled:opacity-60"
            >
              {runningAgent ? 'Executing...' : 'Run Innovation Agent'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3 max-h-[540px] overflow-y-auto">
            <h3 className="text-sm font-bold text-white">
              Innovation Agent Executions &amp; SHA-256 Approval Queue ({(dashboard.agentExecutions || []).length})
            </h3>
            {(dashboard.agentExecutions || []).map((ex: any) => (
              <div key={ex.id} className="p-3.5 rounded-lg bg-[#0B1220] border border-slate-800 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2 font-mono">
                  <span className="text-[#00C2C7]">
                    {ex.agentCode} {ex.masterplanAlias ? `/ ${ex.masterplanAlias}` : ''} — {ex.agentName}
                  </span>
                  <span className="uppercase text-[#D4AF37]">{ex.status}</span>
                </div>
                <p className="text-[11px] font-mono text-slate-400">
                  Mode: <span className="text-slate-200">{ex.executionMode || 'rule_based_fallback'}</span> · Model:{' '}
                  {ex.modelUsed}
                </p>
                <p className="text-slate-300">{ex.prompt}</p>
                <p className="text-slate-400 whitespace-pre-wrap">{ex.outputText}</p>
                <p className="text-[10px] font-mono text-slate-500">SHA-256: {ex.actionHash.slice(0, 24)}...</p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {ex.status === 'pending_approval' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleDecideAgent(ex, 'approve')}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded bg-emerald-600 text-white font-semibold cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Approve &amp; Execute
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDecideAgent(ex, 'reject')}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded bg-rose-700 text-white font-semibold cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </button>
                    </>
                  )}
                  {ex.status === 'completed' && (
                    <button
                      type="button"
                      onClick={() => handleEvaluateAgent(ex.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 text-slate-200 hover:text-white cursor-pointer"
                    >
                      <Star className="w-3 h-3 text-[#D4AF37]" /> Record Quality Evaluation
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'programs' && (
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-white">
            Program Applications ({(dashboard.programApplications || []).length})
          </h3>
          {(dashboard.programApplications || []).length === 0 ? (
            <p className="text-xs text-slate-400">No public program applications submitted yet.</p>
          ) : (
            (dashboard.programApplications || []).map((a: any) => (
              <div key={a.id} className="p-4 rounded-lg bg-[#0B1220] border border-slate-800 text-xs flex flex-col sm:flex-row justify-between gap-3">
                <div>
                  <p className="font-mono text-[#00C2C7]">{a.referenceCode} · {a.programSlug} · {a.status}</p>
                  <p className="font-bold text-white mt-0.5">{a.applicantName} ({a.organizationName})</p>
                  <p className="text-slate-400 mt-1">{a.projectSummary}</p>
                </div>
                <div className="flex items-start gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleReviewApp(a.id, 'approved')}
                    className="px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold cursor-pointer"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReviewApp(a.id, 'under_review')}
                    className="px-2.5 py-1 rounded bg-slate-700 text-white font-semibold cursor-pointer"
                  >
                    Review
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'evidence' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleUploadEvidence} className="lg:col-span-5 bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <FileLock2 className="w-4 h-4 text-[#00C2C7]" />
              <span>Register Evidence Document (Quarantine Default)</span>
            </h3>
            <select
              value={evEntityType}
              onChange={(e) => setEvEntityType(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#0B1220] border border-slate-700 rounded-lg text-white"
            >
              <option value="funding_application">Funding Application</option>
              <option value="funding_award">Funding Award / Receipt</option>
              <option value="research_project">Research Project</option>
              <option value="partnership">Partnership MOU</option>
              <option value="governance_review">Governance Review</option>
            </select>
            <input
              value={evEntityId}
              onChange={(e) => setEvEntityId(e.target.value)}
              placeholder="Linked Entity ID or Reference (optional)"
              className="w-full px-3 py-2 text-xs bg-[#0B1220] border border-slate-700 rounded-lg text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                value={evFileName}
                onChange={(e) => setEvFileName(e.target.value)}
                placeholder="Filename *"
                className="px-3 py-2 text-xs bg-[#0B1220] border border-slate-700 rounded-lg text-white"
              />
              <select
                value={evMimeType}
                onChange={(e) => setEvMimeType(e.target.value)}
                className="px-3 py-2 text-xs bg-[#0B1220] border border-slate-700 rounded-lg text-white"
              >
                <option value="application/pdf">application/pdf</option>
                <option value="image/png">image/png</option>
                <option value="text/csv">text/csv</option>
                <option value="application/json">application/json</option>
              </select>
            </div>
            <textarea
              rows={2}
              value={evNote}
              onChange={(e) => setEvNote(e.target.value)}
              placeholder="Document hash note / provenance summary"
              className="w-full px-3 py-2 text-xs bg-[#0B1220] border border-slate-700 rounded-lg text-white"
            />
            <button type="submit" className="w-full py-2 text-xs font-semibold text-[#0B1220] bg-[#00C2C7] rounded-lg cursor-pointer">
              Upload to Evidence Vault
            </button>
          </form>

          <div className="lg:col-span-7 bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">
              Evidence Vault Documents ({(dashboard.evidenceDocuments || []).length})
            </h3>
            {(dashboard.evidenceDocuments || []).length === 0 ? (
              <p className="text-xs text-slate-400">No evidence documents registered yet.</p>
            ) : (
              (dashboard.evidenceDocuments || []).map((doc: any) => (
                <div key={doc.id} className="p-3.5 rounded-lg bg-[#0B1220] border border-slate-800 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2 font-mono">
                    <span className="text-[#00C2C7]">{doc.referenceCode} · v{doc.versionNumber}</span>
                    <span className="text-[#D4AF37] uppercase">{doc.securityScanStatus}</span>
                  </div>
                  <p className="font-semibold text-white">{doc.fileName} ({doc.mimeType})</p>
                  <p className="font-mono text-[10px] text-slate-500">
                    SHA-256: {doc.sha256Checksum} · Uploaded by {doc.uploadedBy}
                  </p>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleUpdateScanStatus(doc.id, 'clean_verified')}
                      className="px-2.5 py-1 rounded bg-emerald-700 text-white text-[11px] cursor-pointer"
                    >
                      Mark Clean Verified
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateScanStatus(doc.id, 'blocked_malicious')}
                      className="px-2.5 py-1 rounded bg-rose-700 text-white text-[11px] cursor-pointer"
                    >
                      Block Malicious
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === 'responsible' && (
        <div className="space-y-6">
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-[#00C2C7]" />
              <span>Internal Governance &amp; Framework Alignment Reviews ({(dashboard.governanceReviews || []).length})</span>
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              {(dashboard.governanceReviews || []).map((rev: any) => (
                <div key={rev.id} className="p-3.5 rounded-lg bg-[#0B1220] border border-slate-800 space-y-1">
                  <div className="flex justify-between font-mono text-[11px]">
                    <span className="text-[#00C2C7]">{rev.referenceCode}</span>
                    <span className="text-[#D4AF37]">{rev.scoreNumeric}/100</span>
                  </div>
                  <p className="font-semibold text-white">{rev.frameworkReference}</p>
                  <p className="text-[11px] text-slate-400">{rev.alignmentDisclaimer}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#D4AF37]" />
              <span>Responsible AI Registry &amp; Incidents ({(dashboard.aiIncidents || []).length})</span>
            </h3>
            {(dashboard.aiIncidents || []).length === 0 ? (
              <p className="text-xs text-slate-400">No AI incidents reported. All registered systems operating normally.</p>
            ) : (
              (dashboard.aiIncidents || []).map((inc: any) => (
                <div key={inc.id} className="p-3.5 rounded-lg bg-[#0B1220] border border-slate-800 text-xs">
                  <p className="font-mono text-rose-400">{inc.referenceCode} · {inc.systemCode} · {inc.severity} · {inc.status}</p>
                  <p className="text-white mt-1">{inc.description}</p>
                  <p className="text-slate-400 mt-1">Corrective Action: {inc.correctiveAction}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
