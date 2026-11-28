import React, { useCallback, useEffect, useState } from 'react';
import { Bot, CheckCircle2, Landmark, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';

interface AdminInnovationWorkspaceProps {
  adminFetch: (path: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; data: any }>;
  onBanner: (msg: string) => void;
}

export const AdminInnovationWorkspace: React.FC<AdminInnovationWorkspaceProps> = ({ adminFetch, onBanner }) => {
  const [dashboard, setDashboard] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<'overview' | 'funding' | 'agents' | 'programs' | 'responsible'>('overview');

  // Funding application draft form
  const [oppCode, setOppCode] = useState('FUND-GOOGLE-CLOUD');
  const [progSlug, setProgSlug] = useState('research-lab');
  const [classification, setClassification] = useState('proposed_funding');
  const [amountUsd, setAmountUsd] = useState('25000');
  const [techProposal, setTechProposal] = useState('');

  // Innovation Agent runner
  const [selectedAgent, setSelectedAgent] = useState('I01');
  const [agentPrompt, setAgentPrompt] = useState('');
  const [runningAgent, setRunningAgent] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch('/api/innovation/admin/dashboard');
    if (res.ok) setDashboard(res.data);
    setLoading(false);
  }, [adminFetch]);

  useEffect(() => {
    loadData();
  }, [loadData]);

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
    const res = await adminFetch(`/api/innovation/admin/funding/applications/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, allowSelfApprovalInSingleAdminMode: true }),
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
          : `${exec.agentCode} execution completed.`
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
      body: JSON.stringify({ decision, expectedActionHash: exec.actionHash }),
    });
    if (res.ok) {
      onBanner(`Agent ${exec.agentCode} execution ${decision}d.`);
      loadData();
    } else {
      onBanner(res.data?.error || 'Could not apply decision.');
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

  if (loading || !dashboard) {
    return <p className="text-xs font-mono text-slate-400 py-6">Loading Innovation &amp; Funding Command Center...</p>;
  }

  const analytics = dashboard.analytics || {};
  const totals = analytics.funding?.totalsByClassificationUsd || {};

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'overview', label: 'Executive Analytics' },
            { id: 'funding', label: 'Funding & Approvals' },
            { id: 'agents', label: '18 Innovation Agents (I01–I18)' },
            { id: 'programs', label: 'Applications & Programs' },
            { id: 'responsible', label: 'Responsible AI & Incidents' },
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
              <p className="text-[11px] text-slate-400">OPHIREUM-Issued Certificates</p>
            </div>
            <div className="bg-[#111827] border border-slate-800 rounded-xl p-4">
              <p className="text-[11px] font-mono text-slate-400">Pending Funding Approvals</p>
              <p className="mt-1 text-2xl font-bold text-[#D4AF37] tabular-nums">
                {analytics.funding?.pendingHumanApprovals ?? 0}
              </p>
              <p className="text-[11px] text-slate-400">Human Gate Enforced</p>
            </div>
            <div className="bg-[#111827] border border-slate-800 rounded-xl p-4">
              <p className="text-[11px] font-mono text-slate-400">Responsible AI Open Incidents</p>
              <p className="mt-1 text-2xl font-bold text-white tabular-nums">
                {analytics.responsibleAi?.openIncidents ?? 0}
              </p>
              <p className="text-[11px] text-slate-400">
                {analytics.responsibleAi?.registeredSystems ?? 0} Registered Systems
              </p>
            </div>
          </div>

          {/* Strictly Segregated Funding Classification Breakdown */}
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Landmark className="w-4 h-4 text-[#D4AF37]" />
              <span>Segregated Funding Pipeline &amp; Financial Ledger (USD)</span>
            </h3>
            <p className="text-xs text-slate-400">{analytics.funding?.transparencyNotice}</p>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 pt-2 text-xs">
              {[
                ['Proposed Funding', totals.proposed_funding ?? 0],
                ['Applied Funding', totals.applied_funding ?? 0],
                ['Awarded Funding', totals.awarded_funding ?? 0],
                ['Received Funding', totals.received_funding ?? 0],
                ['Cloud Credits', totals.cloud_credits ?? 0],
                ['Contractor Comp.', totals.contractor_compensation ?? 0],
              ].map(([label, val]) => (
                <div key={String(label)} className="p-3 rounded-lg bg-[#0B1220] border border-slate-800">
                  <p className="text-[11px] text-slate-400">{label}</p>
                  <p className="mt-1 text-base font-bold text-white font-mono tabular-nums">
                    ${Number(val).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
          </div>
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
                <option value="proposed_funding">Proposed Funding</option>
                <option value="cloud_credits">Cloud Credits</option>
                <option value="contractor_compensation">Contractor Compensation</option>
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
              <span>Execute Innovation Agent (I01–I18)</span>
            </h3>
            <select
              value={selectedAgent}
              onChange={(e) => setSelectedAgent(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#0B1220] border border-slate-700 rounded-lg text-white"
            >
              {(dashboard.innovationAgents || []).map((a: any) => (
                <option key={a.code} value={a.code}>
                  {a.code} — {a.name} {a.requiresHumanApproval ? '(Human Gated)' : ''}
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
                  <span className="text-[#00C2C7]">{ex.agentCode} — {ex.agentName}</span>
                  <span className="uppercase text-[#D4AF37]">{ex.status}</span>
                </div>
                <p className="text-slate-300">{ex.prompt}</p>
                <p className="text-slate-400 whitespace-pre-wrap">{ex.outputText}</p>
                <p className="text-[10px] font-mono text-slate-500">SHA-256: {ex.actionHash.slice(0, 24)}...</p>
                {ex.status === 'pending_approval' && (
                  <div className="flex gap-2 pt-1">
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
                  </div>
                )}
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

      {subTab === 'responsible' && (
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#D4AF37]" />
            <span>Responsible AI Registry &amp; Incidents</span>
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
      )}
    </div>
  );
};
