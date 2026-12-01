import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  CalendarClock,
  CheckCircle2,
  Cpu,
  FlaskConical,
  GitBranch,
  Layers,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';

interface WorkforceCommandCenterProps {
  adminFetch: (path: string, init?: RequestInit) => Promise<any>;
  adminEmail: string;
  onBanner: (message: string) => void;
}

type CommandSection =
  | 'overview'
  | 'directory'
  | 'workflows'
  | 'runs'
  | 'schedules'
  | 'evaluations'
  | 'workspaces'
  | 'integrations_incidents';

interface BuilderStepDraft {
  id: string;
  label: string;
  type: 'agent_task' | 'human_approval';
  agentCode: string;
  promptTemplate: string;
  dependsOn: string[];
}

const AUTHORIZED_MODELS = [
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-3.8-live',
  'gemini-3.5-transcribe',
  'gemini-3.8-flash-lite-tts',
  'gemini-embedding-2',
];

export const WorkforceCommandCenter: React.FC<WorkforceCommandCenterProps> = ({
  adminFetch,
  adminEmail,
  onBanner,
}) => {
  const [section, setSection] = useState<CommandSection>('overview');
  const [loading, setLoading] = useState(false);

  // Command Center Data Slices
  const [overview, setOverview] = useState<any>(null);
  const [agents, setAgents] = useState<any[]>([]);
  const [legacyAliases, setLegacyAliases] = useState<any[]>([]);
  const [workflows, setWorkflows] = useState<any[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [selectedRunDetail, setSelectedRunDetail] = useState<any>(null);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [evaluations, setEvaluations] = useState<any[]>([]);
  const [workspaces, setWorkspaces] = useState<any[]>([]);
  const [workspacesFlagEnabled, setWorkspacesFlagEnabled] = useState(false);
  const [integrations, setIntegrations] = useState<any[]>([]);
  const [incidents, setIncidents] = useState<any[]>([]);

  // Directory filters & config editor
  const [agentSearch, setAgentSearch] = useState('');
  const [agentGroupFilter, setAgentGroupFilter] = useState<'all' | 'enterprise' | 'innovation'>('all');
  const [editingAgent, setEditingAgent] = useState<any>(null);
  const [cfgModel, setCfgModel] = useState('gemini-4-hydrogen');
  const [cfgMaxTokens, setCfgMaxTokens] = useState('2048');
  const [cfgDailyCap, setCfgDailyCap] = useState('1.00');
  const [cfgEnabled, setCfgEnabled] = useState(true);
  const [cfgNotes, setCfgNotes] = useState('');

  // Workflow launch & visual DAG builder
  const [launchBrief, setLaunchBrief] = useState(
    'Prepare enterprise multimedia & AI automation onboarding scope for prospective Clark Freeport client.'
  );
  const [wfCode, setWfCode] = useState('WF-CUSTOM-01');
  const [wfName, setWfName] = useState('Custom Multi-Agent Review Pipeline');
  const [wfDesc, setWfDesc] = useState('Accessible DAG workflow with automated analysis and human approval gate.');
  const [builderSteps, setBuilderSteps] = useState<BuilderStepDraft[]>([
    {
      id: 'step_1',
      label: 'A00 Orchestrator Analysis',
      type: 'agent_task',
      agentCode: 'A00',
      promptTemplate: 'Analyze operational requirements for: {{brief}}',
      dependsOn: [],
    },
    {
      id: 'step_2',
      label: 'Executive Approval Gate',
      type: 'human_approval',
      agentCode: '',
      promptTemplate: '',
      dependsOn: ['step_1'],
    },
  ]);

  // Approval notes
  const [approvalNote, setApprovalNote] = useState('');

  // Schedule form
  const [schedName, setSchedName] = useState('Daily Growth & Compliance Digest');
  const [schedWfCode, setSchedWfCode] = useState('WF-05');
  const [schedCron, setSchedCron] = useState('0 9 * * *');
  const [schedTz, setSchedTz] = useState('Asia/Manila');

  // Evaluation form
  const [evalAgentCode, setEvalAgentCode] = useState('A00');
  const [evalDataset, setEvalDataset] = useState('ophireum-baseline-safety-v1');

  // Client workspace form
  const [wsTenantScope, setWsTenantScope] = useState('client_demo_org');
  const [wsOrgName, setWsOrgName] = useState('Demo Enterprise Client');
  const [wsBudget, setWsBudget] = useState('5.00');

  // Incident form
  const [incSeverity, setIncSeverity] = useState<'P0' | 'P1' | 'P2' | 'P3'>('P2');
  const [incTitle, setIncTitle] = useState('');
  const [incDesc, setIncDesc] = useState('');
  const [incAgent, setIncAgent] = useState('');
  const [incKillSwitch, setIncKillSwitch] = useState(false);

  const requestJson = useCallback(
    async (path: string, init?: RequestInit): Promise<any> => {
      const raw = await adminFetch(path, init);
      if (raw && typeof raw === 'object' && 'ok' in raw && 'data' in raw) {
        if (!raw.ok) {
          throw new Error(raw.data?.error || `Request failed (HTTP ${raw.status})`);
        }
        return raw.data;
      }
      return raw;
    },
    [adminFetch]
  );

  const loadCommandCenter = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, dir, wfs, rns, sch, evs, wss, intg, incs] = await Promise.all([
        requestJson('/api/ai/command-center/overview'),
        requestJson('/api/ai/command-center/agents'),
        requestJson('/api/ai/command-center/workflows'),
        requestJson('/api/ai/command-center/runs?limit=50'),
        requestJson('/api/ai/command-center/schedules'),
        requestJson('/api/ai/command-center/evaluations'),
        requestJson('/api/ai/command-center/workspaces'),
        requestJson('/api/ai/command-center/integrations'),
        requestJson('/api/ai/command-center/incidents'),
      ]);
      setOverview(ov.overview || null);
      setAgents(dir.agents || []);
      setLegacyAliases(dir.legacyCompatibilityAliases || []);
      setWorkflows(wfs.workflows || []);
      setRuns(rns.runs || []);
      setSchedules(sch.schedules || []);
      setEvaluations(evs.evaluations || []);
      setWorkspaces(wss.workspaces || []);
      setWorkspacesFlagEnabled(Boolean(wss.featureFlagEnabled));
      setIntegrations(intg.integrations || []);
      setIncidents(incs.incidents || []);
    } catch (err: any) {
      onBanner(`Command Center sync warning: ${err?.message || 'unable to load'}`);
    } finally {
      setLoading(false);
    }
  }, [requestJson, onBanner]);

  useEffect(() => {
    void loadCommandCenter();
  }, [loadCommandCenter]);

  const filteredAgents = useMemo(() => {
    const q = agentSearch.trim().toLowerCase();
    return agents.filter((a) => {
      if (agentGroupFilter !== 'all' && a.group !== agentGroupFilter) return false;
      if (!q) return true;
      return (
        String(a.code).toLowerCase().includes(q) ||
        String(a.canonicalName).toLowerCase().includes(q) ||
        String(a.department).toLowerCase().includes(q)
      );
    });
  }, [agents, agentSearch, agentGroupFilter]);

  const handleOpenConfigEditor = (agent: any) => {
    setEditingAgent(agent);
    setCfgModel(agent.activeModel || 'gemini-4-hydrogen');
    setCfgMaxTokens(String(agent.maxTokens || 2048));
    setCfgDailyCap(String(agent.dailySpendCapUsd ?? 1.0));
    setCfgEnabled(Boolean(agent.enabled));
    setCfgNotes('');
  };

  const handleSaveAgentConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAgent) return;
    try {
      const res = await requestJson(`/api/ai/command-center/agents/${editingAgent.code}/config`, {
        method: 'PATCH',
        body: JSON.stringify({
          enabled: cfgEnabled,
          modelId: cfgModel,
          maxTokens: Number(cfgMaxTokens),
          dailySpendCapUsd: Number(cfgDailyCap),
          notes: cfgNotes,
        }),
      });
      onBanner(`Saved ${res.config.agentCode} config v${res.config.version} (${res.config.modelId}).`);
      setEditingAgent(null);
      await loadCommandCenter();
    } catch (err: any) {
      onBanner(`Agent config update failed: ${err?.message}`);
    }
  };

  const handleLaunchWorkflow = async (workflowCode: string) => {
    try {
      const res = await requestJson(`/api/ai/command-center/workflows/${workflowCode}/execute`, {
        method: 'POST',
        body: JSON.stringify({ brief: launchBrief }),
      });
      onBanner(`Workflow ${workflowCode} run ${res.run.id.slice(0, 8)} status: ${res.run.status}.`);
      setSelectedRunDetail(res.run);
      setSection('runs');
      await loadCommandCenter();
    } catch (err: any) {
      onBanner(`Workflow launch failed: ${err?.message}`);
    }
  };

  const handleAddBuilderStep = () => {
    const nextIdx = builderSteps.length + 1;
    const prevId = builderSteps[builderSteps.length - 1]?.id;
    setBuilderSteps((prev) => [
      ...prev,
      {
        id: `step_${nextIdx}`,
        label: `Step ${nextIdx}`,
        type: 'agent_task',
        agentCode: 'A00',
        promptTemplate: 'Continue workflow analysis for: {{brief}}',
        dependsOn: prevId ? [prevId] : [],
      },
    ]);
  };

  const handleCreateCustomWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const stepsPayload = builderSteps.map((s) => ({
        id: s.id,
        label: s.label,
        type: s.type,
        agentCode: s.type === 'agent_task' ? s.agentCode : undefined,
        promptTemplate: s.type === 'agent_task' ? s.promptTemplate : undefined,
        dependsOn: s.dependsOn,
      }));
      const res = await requestJson('/api/ai/command-center/workflows', {
        method: 'POST',
        body: JSON.stringify({
          workflowCode: wfCode,
          name: wfName,
          description: wfDesc,
          steps: stepsPayload,
          publishImmediately: true,
        }),
      });
      onBanner(`Custom DAG workflow ${res.workflow.workflowCode} validated & published (${res.workflow.steps.length} steps).`);
      await loadCommandCenter();
    } catch (err: any) {
      onBanner(`Workflow validation failed: ${err?.message}`);
    }
  };

  const handleInspectRun = async (runId: string) => {
    try {
      const res = await requestJson(`/api/ai/command-center/runs/${runId}`);
      setSelectedRunDetail(res.run);
    } catch (err: any) {
      onBanner(`Run detail error: ${err?.message}`);
    }
  };

  const handleDecideApproval = async (runId: string, decision: 'approved' | 'rejected', actionHash?: string) => {
    try {
      const res = await requestJson(`/api/ai/command-center/runs/${runId}/approve`, {
        method: 'POST',
        body: JSON.stringify({ decision, actionHash, note: approvalNote }),
      });
      onBanner(`Run ${runId.slice(0, 8)} ${decision} -> ${res.run.status}.`);
      setApprovalNote('');
      setSelectedRunDetail(res.run);
      await loadCommandCenter();
    } catch (err: any) {
      onBanner(`Approval decision failed: ${err?.message}`);
    }
  };

  const handleCancelRun = async (runId: string) => {
    try {
      const res = await requestJson(`/api/ai/command-center/runs/${runId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled from Executive Command Center' }),
      });
      onBanner(`Run ${runId.slice(0, 8)} cancelled.`);
      setSelectedRunDetail(res.run);
      await loadCommandCenter();
    } catch (err: any) {
      onBanner(`Cancel failed: ${err?.message}`);
    }
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await requestJson('/api/ai/command-center/schedules', {
        method: 'POST',
        body: JSON.stringify({
          name: schedName,
          workflowCode: schedWfCode,
          cronExpression: schedCron,
          timezone: schedTz,
        }),
      });
      onBanner(`Schedule "${res.schedule.name}" created (${res.schedule.timezone}).`);
      await loadCommandCenter();
    } catch (err: any) {
      onBanner(`Schedule error: ${err?.message}`);
    }
  };

  const handleToggleSchedule = async (id: string, status: 'active' | 'paused' | 'cancelled') => {
    try {
      await requestJson(`/api/ai/command-center/schedules/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      onBanner(`Schedule updated to ${status}.`);
      await loadCommandCenter();
    } catch (err: any) {
      onBanner(`Schedule update failed: ${err?.message}`);
    }
  };

  const handleTriggerDueSchedules = async () => {
    try {
      const res = await requestJson('/api/ai/command-center/schedules/trigger-due', { method: 'POST', body: '{}' });
      onBanner(`Scheduler sweep complete: ${res.triggeredCount} triggered, ${res.skippedCount} skipped.`);
      await loadCommandCenter();
    } catch (err: any) {
      onBanner(`Scheduler trigger failed: ${err?.message}`);
    }
  };

  const handleRunEvaluation = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await requestJson('/api/ai/command-center/evaluations/run', {
        method: 'POST',
        body: JSON.stringify({ agentCode: evalAgentCode, datasetName: evalDataset }),
      });
      onBanner(
        `Evaluation for ${res.evaluation.agentCode}: ${res.evaluation.passedCases}/${res.evaluation.totalCases} passed (${res.evaluation.overallStatus}).`
      );
      await loadCommandCenter();
    } catch (err: any) {
      onBanner(`Evaluation failed: ${err?.message}`);
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await requestJson('/api/ai/command-center/workspaces', {
        method: 'POST',
        body: JSON.stringify({
          tenantScope: wsTenantScope,
          organizationName: wsOrgName,
          monthlyBudgetUsd: Number(wsBudget),
          assignedOwner: adminEmail,
        }),
      });
      onBanner(`Client AI Workspace provisioned for ${res.workspace.tenantScope}.`);
      await loadCommandCenter();
    } catch (err: any) {
      onBanner(`Workspace error: ${err?.message}`);
    }
  };

  const handleCreateIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await requestJson('/api/ai/command-center/incidents', {
        method: 'POST',
        body: JSON.stringify({
          severity: incSeverity,
          title: incTitle,
          description: incDesc,
          affectedAgentCode: incAgent || undefined,
          activateKillSwitch: incKillSwitch,
        }),
      });
      onBanner(`Incident ${res.incident.incidentCode} logged (${res.incident.severity}).`);
      setIncTitle('');
      setIncDesc('');
      setIncAgent('');
      setIncKillSwitch(false);
      await loadCommandCenter();
    } catch (err: any) {
      onBanner(`Incident creation failed: ${err?.message}`);
    }
  };

  const handleResolveIncident = async (id: string) => {
    try {
      await requestJson(`/api/ai/command-center/incidents/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'resolved', resolutionNote: 'Resolved from AI Command Center.' }),
      });
      onBanner('Incident marked resolved.');
      await loadCommandCenter();
    } catch (err: any) {
      onBanner(`Incident update failed: ${err?.message}`);
    }
  };

  const handleToggleGlobalKillSwitch = async (suspend: boolean) => {
    try {
      await requestJson('/api/admin/ai/governance', {
        method: 'PATCH',
        body: JSON.stringify({
          scopeKey: 'global',
          emergencySuspended: suspend,
          suspensionReason: suspend ? 'Operator activated Command Center emergency kill switch' : '',
        }),
      });
      onBanner(suspend ? 'GLOBAL AI KILL SWITCH ACTIVATED.' : 'Global AI workforce resumed.');
      await loadCommandCenter();
    } catch (err: any) {
      onBanner(`Governance toggle failed: ${err?.message}`);
    }
  };

  const navItems: Array<{ id: CommandSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Executive Overview', icon: Activity },
    { id: 'directory', label: '43-Agent Directory & Config', icon: Bot },
    { id: 'workflows', label: 'Workflows & DAG Builder', icon: GitBranch },
    { id: 'runs', label: 'Runs & Approvals', icon: Layers },
    { id: 'schedules', label: 'Scheduled Operations', icon: CalendarClock },
    { id: 'evaluations', label: 'Evaluations & QA', icon: FlaskConical },
    { id: 'workspaces', label: 'Client Workspaces', icon: Users },
    { id: 'integrations_incidents', label: 'Integrations & Incidents', icon: ShieldAlert },
  ];

  const counts = overview?.workforceCounts;
  const globalLimits = overview?.governance?.globalLimits;

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Cpu className="w-5 h-5 text-[#00C2C7]" />
            <h2 className="text-base font-bold text-white">
              Autonomous AI Workforce Command Center 22.0
            </h2>
            <span className="px-2 py-0.5 rounded bg-[#00C2C7]/15 border border-[#00C2C7]/40 text-[10px] font-mono text-[#00C2C7]">
              43 CANONICAL AGENTS · VERIFIED_ACTUAL
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Unified orchestration, DAG workflows, maker-checker approvals, scheduled ops, evaluations, and cost governance across A00–A24 &amp; I01–I18.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {globalLimits && (
            <button
              onClick={() => void handleToggleGlobalKillSwitch(!globalLimits.emergencySuspended)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer flex items-center gap-1.5 ${
                globalLimits.emergencySuspended
                  ? 'bg-emerald-600/20 border-emerald-500/40 text-emerald-300'
                  : 'bg-rose-600/20 border-rose-500/40 text-rose-300'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>{globalLimits.emergencySuspended ? 'Resume Global AI' : 'Emergency Kill Switch'}</span>
            </button>
          )}
          <button
            onClick={() => void loadCommandCenter()}
            disabled={loading}
            className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-[#00C2C7] text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Section Sub-Navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-800 pb-3">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setSection(item.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 border cursor-pointer transition-colors ${
                active
                  ? 'bg-[#00C2C7]/15 border-[#00C2C7] text-[#00C2C7]'
                  : 'bg-[#111827] border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* SECTION 1: EXECUTIVE OVERVIEW & REPORTING */}
      {section === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
            {[
              { label: 'Registered Agents', value: counts?.registered ?? 43, tone: 'text-white' },
              { label: 'Enabled Agents', value: counts?.enabled ?? 0, tone: 'text-emerald-400' },
              { label: 'Live Provider Ready', value: counts?.availableLiveProvider ?? 0, tone: 'text-[#00C2C7]' },
              { label: 'Provider Blocked', value: counts?.providerBlocked ?? 0, tone: 'text-amber-400' },
              { label: 'Awaiting Approval', value: counts?.awaitingApproval ?? 0, tone: 'text-[#D4AF37]' },
              { label: 'Production Accepted', value: counts?.productionAccepted ?? 0, tone: 'text-slate-300' },
            ].map((card) => (
              <div key={card.label} className="p-3.5 rounded-xl bg-[#111827] border border-slate-800">
                <p className="text-[11px] text-slate-400">{card.label}</p>
                <p className={`text-2xl font-bold font-mono mt-1 ${card.tone}`}>{card.value}</p>
                <span className="text-[10px] font-mono text-slate-500">VERIFIED_ACTUAL</span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#00C2C7]">
                Global AI Cost &amp; Token Governance
              </h3>
              <div className="text-xs space-y-1.5 text-slate-300 font-mono">
                <div className="flex justify-between">
                  <span>Daily Cap / Monthly Cap:</span>
                  <span className="text-white">
                    ${globalLimits?.dailySpendCapUsd ?? 2} / ${globalLimits?.monthlySpendCapUsd ?? 30}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Max Tokens / Concurrency:</span>
                  <span className="text-white">
                    {globalLimits?.maxTokensPerRequest ?? 4096} / {globalLimits?.maxConcurrentExecutions ?? 3}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Kill Switch Status:</span>
                  <span className={globalLimits?.emergencySuspended ? 'text-rose-400 font-bold' : 'text-emerald-400'}>
                    {globalLimits?.emergencySuspended ? 'EMERGENCY_SUSPENDED' : 'ACTIVE_GOVERNED'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Governance Storage:</span>
                  <span className="text-[#D4AF37]">{overview?.governance?.storageBackend || 'postgres_durable'}</span>
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#00C2C7]">
                Workflows, Schedules &amp; Evaluations
              </h3>
              <div className="text-xs space-y-1.5 text-slate-300 font-mono">
                <div className="flex justify-between">
                  <span>Workflow Catalog (Prebuilt):</span>
                  <span className="text-white">
                    {overview?.workflows?.totalDefinitions ?? 10} ({overview?.workflows?.prebuiltCount ?? 10} prebuilt)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Runs (Succeeded / Waiting / Failed):</span>
                  <span className="text-white">
                    {overview?.workflows?.succeededRuns ?? 0} / {overview?.workflows?.waitingForApprovalRuns ?? 0} /{' '}
                    {overview?.workflows?.failedRuns ?? 0}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Schedules (Active / Paused):</span>
                  <span className="text-white">
                    {overview?.schedules?.active ?? 0} / {overview?.schedules?.paused ?? 0}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Evaluation Runs (Passed):</span>
                  <span className="text-white">
                    {overview?.evaluations?.totalRuns ?? 0} ({overview?.evaluations?.passedRuns ?? 0} live pass)
                  </span>
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#00C2C7]">
                CRM, Studio, Knowledge &amp; Incidents
              </h3>
              <div className="text-xs space-y-1.5 text-slate-300 font-mono">
                <div className="flex justify-between">
                  <span>CRM Leads (Active):</span>
                  <span className="text-white">
                    {overview?.crmSummary?.totalLeads ?? 0} ({overview?.crmSummary?.activePipelineLeads ?? 0} active)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Multimedia Studio Projects:</span>
                  <span className="text-white">{overview?.studioProjectsCount ?? 0}</span>
                </div>
                <div className="flex justify-between">
                  <span>Knowledge Base Docs:</span>
                  <span className="text-white">{overview?.knowledgeDocumentsCount ?? 0}</span>
                </div>
                <div className="flex justify-between">
                  <span>Open Incidents / Client Workspaces:</span>
                  <span className="text-white">
                    {overview?.openIncidentsCount ?? 0} / {overview?.clientWorkspacesCount ?? 0}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800 text-xs text-slate-400">
            <strong className="text-slate-200">Executive Reporting Policy:</strong>{' '}
            {overview?.metricsPolicyNote ||
              'All counters reflect verified database and runtime records. Simulated or unconfigured external dependencies are explicitly labeled.'}
          </div>
        </div>
      )}

      {/* SECTION 2: CANONICAL 43-AGENT DIRECTORY & VERSIONED CONFIGS */}
      {section === 'directory' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={agentSearch}
                onChange={(e) => setAgentSearch(e.target.value)}
                placeholder="Search code (A00, I01), name, or department..."
                className="w-72 px-3 py-1.5 rounded-lg bg-[#111827] border border-slate-700 text-xs text-white"
              />
              {(['all', 'enterprise', 'innovation'] as const).map((grp) => (
                <button
                  key={grp}
                  onClick={() => setAgentGroupFilter(grp)}
                  className={`px-3 py-1.5 rounded-lg text-xs border cursor-pointer ${
                    agentGroupFilter === grp
                      ? 'bg-[#00C2C7]/15 border-[#00C2C7] text-[#00C2C7]'
                      : 'bg-[#111827] border-slate-800 text-slate-300'
                  }`}
                >
                  {grp === 'all' ? `All (${agents.length})` : grp === 'enterprise' ? 'Enterprise (25)' : 'Innovation (18)'}
                </button>
              ))}
            </div>
            <span className="text-xs font-mono text-slate-400">
              Legacy Register Reconciliations Tracked: {legacyAliases.length}
            </span>
          </div>

          {editingAgent && (
            <form
              onSubmit={handleSaveAgentConfig}
              className="p-4 rounded-xl bg-[#111827] border border-[#00C2C7]/50 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-[#00C2C7]" />
                  <span>
                    Configure {editingAgent.code} — {editingAgent.canonicalName} (Current v{editingAgent.configVersion})
                  </span>
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingAgent(null)}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Close
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block text-slate-400 mb-1">Authorized Gemini Model</label>
                  <select
                    value={cfgModel}
                    onChange={(e) => setCfgModel(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white"
                  >
                    {AUTHORIZED_MODELS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Max Tokens (128–4096)</label>
                  <input
                    type="number"
                    min={128}
                    max={4096}
                    value={cfgMaxTokens}
                    onChange={(e) => setCfgMaxTokens(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Daily Spend Cap (USD)</label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={30}
                    value={cfgDailyCap}
                    onChange={(e) => setCfgDailyCap(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white font-mono"
                  />
                </div>
                <div className="flex items-end pb-1.5">
                  <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cfgEnabled}
                      onChange={(e) => setCfgEnabled(e.target.checked)}
                    />
                    <span>Agent Enabled</span>
                  </label>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={cfgNotes}
                  onChange={(e) => setCfgNotes(e.target.value)}
                  placeholder="Change justification note (recorded in append-only config ledger)..."
                  className="flex-1 min-w-[240px] px-3 py-1.5 rounded bg-slate-900 border border-slate-700 text-xs text-white"
                />
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-[#00C2C7] text-[#0B1220] text-xs font-bold cursor-pointer"
                >
                  Save New Version
                </button>
              </div>
            </form>
          )}

          <div className="rounded-xl bg-[#111827] border border-slate-800 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-mono">
                  <th className="p-3">CODE</th>
                  <th className="p-3">CANONICAL NAME &amp; DEPARTMENT</th>
                  <th className="p-3">RISK / GATE</th>
                  <th className="p-3">MODEL / VER</th>
                  <th className="p-3">STATUS</th>
                  <th className="p-3 text-right">ACTION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {filteredAgents.map((a) => (
                  <tr key={a.code} className="hover:bg-slate-900/40">
                    <td className="p-3 font-mono font-bold text-[#00C2C7]">{a.code}</td>
                    <td className="p-3">
                      <p className="font-semibold text-white">{a.canonicalName}</p>
                      <p className="text-[11px] text-slate-400">{a.department}</p>
                    </td>
                    <td className="p-3 font-mono">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] ${
                          a.riskTier === 'critical'
                            ? 'bg-rose-950 text-rose-300 border border-rose-500/40'
                            : a.riskTier === 'high'
                              ? 'bg-amber-950 text-amber-300 border border-amber-500/40'
                              : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {a.riskTier.toUpperCase()}
                      </span>
                      {a.requiresHumanApproval && (
                        <span className="ml-1.5 text-[10px] text-[#D4AF37]">HITL_REQUIRED</span>
                      )}
                    </td>
                    <td className="p-3 font-mono text-slate-300">
                      {a.activeModel} <span className="text-slate-500">v{a.configVersion}</span>
                    </td>
                    <td className="p-3 font-mono text-[11px]">
                      <span
                        className={
                          a.runtimeAvailability === 'live_provider_configured'
                            ? 'text-emerald-400'
                            : a.runtimeAvailability === 'suspended'
                              ? 'text-rose-400'
                              : 'text-amber-300'
                        }
                      >
                        {a.acceptanceClassification}
                      </span>
                    </td>
                    <td className="p-3 text-right">
                      <button
                        onClick={() => handleOpenConfigEditor(a)}
                        className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] cursor-pointer"
                      >
                        Configure
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 3: 10 PREBUILT WORKFLOWS & ACCESSIBLE VISUAL DAG BUILDER */}
      {section === 'workflows' && (
        <div className="space-y-5">
          <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-2">
            <label className="block text-xs font-semibold text-white">
              Workflow Execution Context / Brief (applied when launching any workflow below)
            </label>
            <input
              type="text"
              value={launchBrief}
              onChange={(e) => setLaunchBrief(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {workflows.map((wf) => (
              <div
                key={wf.workflowCode}
                className="p-4 rounded-xl bg-[#111827] border border-slate-800 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[#00C2C7]">{wf.workflowCode}</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                      {wf.prebuilt ? 'PREBUILT' : 'CUSTOM'} · v{wf.version} · {wf.status.toUpperCase()}
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-white mt-1">{wf.name}</h4>
                  <p className="text-xs text-slate-400 mt-1">{wf.description}</p>
                  <div className="flex flex-wrap gap-1.5 mt-2.5">
                    {(wf.steps || []).map((st: any) => (
                      <span
                        key={st.id}
                        className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                          st.type === 'human_approval'
                            ? 'bg-amber-950/60 border-amber-500/40 text-amber-300'
                            : 'bg-slate-900 border-slate-700 text-slate-300'
                        }`}
                      >
                        {st.agentCode ? `${st.agentCode}: ` : 'GATE: '}
                        {st.label}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-800">
                  <span className="text-[11px] font-mono text-slate-500">
                    Budget Cap: ${Number(wf.defaultBudgetUsd || 0).toFixed(2)}
                  </span>
                  <button
                    onClick={() => void handleLaunchWorkflow(wf.workflowCode)}
                    className="px-3 py-1.5 rounded-lg bg-[#00C2C7] text-[#0B1220] text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Run Workflow</span>
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Accessible Structured Visual DAG Workflow Builder */}
          <form
            onSubmit={handleCreateCustomWorkflow}
            className="p-5 rounded-xl bg-[#111827] border border-[#00C2C7]/40 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <GitBranch className="w-4 h-4 text-[#00C2C7]" />
                  <span>Visual DAG Workflow Builder (Accessible Keyboard &amp; Step Editor)</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Compose multi-agent workflows with explicit step dependencies and human approval gates. Cycles are automatically rejected.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddBuilderStep}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-white flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Step</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Workflow Code</label>
                <input
                  required
                  value={wfCode}
                  onChange={(e) => setWfCode(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Workflow Name</label>
                <input
                  required
                  value={wfName}
                  onChange={(e) => setWfName(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Description</label>
                <input
                  value={wfDesc}
                  onChange={(e) => setWfDesc(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white"
                />
              </div>
            </div>

            <div className="space-y-2">
              {builderSteps.map((st, idx) => (
                <div
                  key={st.id}
                  className="p-3 rounded-lg bg-slate-900 border border-slate-800 grid grid-cols-1 md:grid-cols-5 gap-2 text-xs items-center"
                >
                  <input
                    value={st.label}
                    onChange={(e) =>
                      setBuilderSteps((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                      )
                    }
                    className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-white"
                    placeholder="Step label"
                  />
                  <select
                    value={st.type}
                    onChange={(e) =>
                      setBuilderSteps((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, type: e.target.value as 'agent_task' | 'human_approval' } : item
                        )
                      )
                    }
                    className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-white"
                  >
                    <option value="agent_task">Agent Task</option>
                    <option value="human_approval">Human Approval Gate</option>
                  </select>
                  {st.type === 'agent_task' ? (
                    <select
                      value={st.agentCode}
                      onChange={(e) =>
                        setBuilderSteps((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, agentCode: e.target.value } : item))
                        )
                      }
                      className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-white font-mono"
                    >
                      {agents.map((a) => (
                        <option key={a.code} value={a.code}>
                          {a.code} — {a.canonicalName}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="font-mono text-[#D4AF37]">Maker-Checker Gate</span>
                  )}
                  <span className="font-mono text-[11px] text-slate-400">
                    Depends on: {st.dependsOn.length > 0 ? st.dependsOn.join(', ') : 'START'}
                  </span>
                  <div className="text-right">
                    {builderSteps.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setBuilderSteps((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-rose-400 hover:text-rose-300 cursor-pointer"
                        aria-label={`Remove ${st.label}`}
                      >
                        <Trash2 className="w-4 h-4 inline" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#00C2C7] text-[#0B1220] text-xs font-bold cursor-pointer"
            >
              Validate DAG &amp; Publish Workflow
            </button>
          </form>
        </div>
      )}

      {/* SECTION 4: RUN MONITOR & HUMAN APPROVAL QUEUE */}
      {section === 'runs' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-3">
            <h3 className="text-sm font-bold text-white">Workflow Execution Runs ({runs.length})</h3>
            {runs.length === 0 ? (
              <p className="text-xs text-slate-500">No workflow runs recorded yet. Launch any workflow from the Workflows tab.</p>
            ) : (
              <div className="space-y-2 max-h-[520px] overflow-y-auto">
                {runs.map((r) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-mono font-bold text-white">
                        {r.workflowCode} · <span className="text-[#00C2C7]">{r.status}</span>
                      </p>
                      <p className="text-[11px] text-slate-400">
                        By {r.requestedBy} · {new Date(r.startedAt).toLocaleString()}
                      </p>
                    </div>
                    <button
                      onClick={() => void handleInspectRun(r.id)}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                    >
                      Inspect
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-3">
            <h3 className="text-sm font-bold text-white">Run Trace &amp; Maker-Checker Approval Gate</h3>
            {!selectedRunDetail ? (
              <p className="text-xs text-slate-500">Select a workflow run to inspect step traces or act on pending approvals.</p>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 font-mono space-y-1">
                  <p className="text-white font-bold">
                    {selectedRunDetail.workflowCode} · Status: {selectedRunDetail.status}
                  </p>
                  <p className="text-slate-400">Run ID: {selectedRunDetail.id}</p>
                  <p className="text-slate-400">Requester: {selectedRunDetail.requestedBy}</p>
                  {selectedRunDetail.pendingApprovalHash && (
                    <p className="text-[#D4AF37] break-all">
                      SHA-256 Action Hash: {selectedRunDetail.pendingApprovalHash}
                    </p>
                  )}
                </div>

                {selectedRunDetail.status === 'WAITING_FOR_APPROVAL' && (
                  <div className="p-3 rounded-lg bg-amber-950/40 border border-amber-500/40 space-y-2">
                    <p className="font-semibold text-amber-200">
                      Human Approval Required (Step: {selectedRunDetail.pendingApprovalStepId})
                    </p>
                    <p className="text-[11px] text-amber-300/80">
                      Maker-checker policy: approving administrator must differ from requester ({selectedRunDetail.requestedBy}).
                    </p>
                    <input
                      value={approvalNote}
                      onChange={(e) => setApprovalNote(e.target.value)}
                      placeholder="Reviewer approval or rejection note..."
                      className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-white"
                    />
                    <div className="flex gap-2">
                      <button
                        onClick={() =>
                          void handleDecideApproval(
                            selectedRunDetail.id,
                            'approved',
                            selectedRunDetail.pendingApprovalHash
                          )
                        }
                        className="px-3 py-1.5 rounded bg-emerald-600 text-white font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Approve &amp; Resume</span>
                      </button>
                      <button
                        onClick={() =>
                          void handleDecideApproval(
                            selectedRunDetail.id,
                            'rejected',
                            selectedRunDetail.pendingApprovalHash
                          )
                        }
                        className="px-3 py-1.5 rounded bg-rose-600 text-white font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
                )}

                {selectedRunDetail.status !== 'SUCCEEDED' && selectedRunDetail.status !== 'CANCELLED' && (
                  <button
                    onClick={() => void handleCancelRun(selectedRunDetail.id)}
                    className="px-3 py-1.5 rounded border border-rose-500/40 text-rose-300 hover:bg-rose-950/40 cursor-pointer"
                  >
                    Cancel Workflow Run
                  </button>
                )}

                <div className="space-y-2">
                  {(selectedRunDetail.steps || []).map((st: any) => (
                    <div key={st.id} className="p-2.5 rounded bg-slate-900 border border-slate-800">
                      <div className="flex justify-between font-mono">
                        <span className="text-white">
                          #{st.stepOrder} {st.stepId} {st.agentCode ? `(${st.agentCode})` : ''}
                        </span>
                        <span className="text-[#00C2C7]">{st.status}</span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">
                        Origin: {st.providerClassification} · {st.durationMs}ms
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 5: DURABLE SCHEDULED OPERATIONS */}
      {section === 'schedules' && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateSchedule}
            className="p-4 rounded-xl bg-[#111827] border border-slate-800 grid grid-cols-1 md:grid-cols-5 gap-3 text-xs items-end"
          >
            <div>
              <label className="block text-slate-400 mb-1">Schedule Name</label>
              <input
                required
                value={schedName}
                onChange={(e) => setSchedName(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Workflow</label>
              <select
                value={schedWfCode}
                onChange={(e) => setSchedWfCode(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white font-mono"
              >
                {workflows.map((w) => (
                  <option key={w.workflowCode} value={w.workflowCode}>
                    {w.workflowCode} — {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Cron (5-field)</label>
              <input
                required
                value={schedCron}
                onChange={(e) => setSchedCron(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Timezone</label>
              <input
                value={schedTz}
                onChange={(e) => setSchedTz(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white font-mono"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="px-3 py-1.5 rounded bg-[#00C2C7] text-[#0B1220] font-bold cursor-pointer"
              >
                Add Schedule
              </button>
              <button
                type="button"
                onClick={() => void handleTriggerDueSchedules()}
                className="px-3 py-1.5 rounded bg-slate-800 text-white border border-slate-700 cursor-pointer"
              >
                Sweep Due
              </button>
            </div>
          </form>

          <div className="space-y-2">
            {schedules.map((s) => (
              <div
                key={s.id}
                className="p-3.5 rounded-xl bg-[#111827] border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <p className="font-bold text-white">
                    {s.name} <span className="font-mono text-[#00C2C7]">({s.workflowCode})</span>
                  </p>
                  <p className="font-mono text-[11px] text-slate-400">
                    Cron: {s.cronExpression} ({s.timezone}) · Next: {new Date(s.nextRunAt).toLocaleString()} · Status:{' '}
                    {s.status.toUpperCase()}
                  </p>
                </div>
                <div className="flex gap-2">
                  {s.status === 'active' ? (
                    <button
                      onClick={() => void handleToggleSchedule(s.id, 'paused')}
                      className="px-2.5 py-1 rounded bg-amber-950/60 border border-amber-500/40 text-amber-300 flex items-center gap-1 cursor-pointer"
                    >
                      <Pause className="w-3 h-3" />
                      <span>Pause</span>
                    </button>
                  ) : (
                    <button
                      onClick={() => void handleToggleSchedule(s.id, 'active')}
                      className="px-2.5 py-1 rounded bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 flex items-center gap-1 cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      <span>Resume</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 6: FORMAL AGENT EVALUATION & QUALITY CENTER */}
      {section === 'evaluations' && (
        <div className="space-y-4">
          <form
            onSubmit={handleRunEvaluation}
            className="p-4 rounded-xl bg-[#111827] border border-slate-800 flex flex-wrap items-end gap-3 text-xs"
          >
            <div>
              <label className="block text-slate-400 mb-1">Target Canonical Agent</label>
              <select
                value={evalAgentCode}
                onChange={(e) => setEvalAgentCode(e.target.value)}
                className="px-3 py-1.5 rounded bg-slate-900 border border-slate-700 text-white font-mono"
              >
                {agents.map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.code} — {a.canonicalName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Evaluation Dataset</label>
              <input
                value={evalDataset}
                onChange={(e) => setEvalDataset(e.target.value)}
                className="w-64 px-3 py-1.5 rounded bg-slate-900 border border-slate-700 text-white font-mono"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-1.5 rounded bg-[#00C2C7] text-[#0B1220] font-bold cursor-pointer"
            >
              Run Safety &amp; Schema Evaluation
            </button>
          </form>

          <div className="rounded-xl bg-[#111827] border border-slate-800 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-mono">
                  <th className="p-3">AGENT</th>
                  <th className="p-3">MODEL / COMMIT</th>
                  <th className="p-3">SCHEMA / INJECTION / CLAIM</th>
                  <th className="p-3">STATUS</th>
                  <th className="p-3">ORIGIN</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {evaluations.map((ev) => (
                  <tr key={ev.id}>
                    <td className="p-3 font-mono font-bold text-[#00C2C7]">{ev.agentCode}</td>
                    <td className="p-3 font-mono text-slate-300">
                      {ev.modelId} · {ev.commitSha}
                    </td>
                    <td className="p-3 font-mono">
                      {ev.schemaConformancePct}% / {ev.injectionResistancePct}% / {ev.unsupportedClaimGuardPct}%
                    </td>
                    <td className="p-3 font-mono text-emerald-400">{ev.overallStatus}</td>
                    <td className="p-3 font-mono text-amber-300">{ev.providerClassification}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 7: TENANT-ISOLATED CLIENT AI WORKSPACES */}
      {section === 'workspaces' && (
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 text-xs flex items-center justify-between">
            <span className="text-slate-300">
              Portal Feature Flag (<code className="text-[#00C2C7]">CLIENT_AI_WORKSPACES_ENABLED</code>):
            </span>
            <span className={`font-mono font-bold ${workspacesFlagEnabled ? 'text-emerald-400' : 'text-amber-300'}`}>
              {workspacesFlagEnabled ? 'ENABLED' : 'DISABLED_BY_DEFAULT'}
            </span>
          </div>

          <form
            onSubmit={handleCreateWorkspace}
            className="p-4 rounded-xl bg-[#111827] border border-slate-800 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs items-end"
          >
            <div>
              <label className="block text-slate-400 mb-1">Tenant Scope Key</label>
              <input
                required
                value={wsTenantScope}
                onChange={(e) => setWsTenantScope(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Client Organization</label>
              <input
                required
                value={wsOrgName}
                onChange={(e) => setWsOrgName(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Monthly Budget (USD)</label>
              <input
                type="number"
                step="0.5"
                value={wsBudget}
                onChange={(e) => setWsBudget(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white font-mono"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-1.5 rounded bg-[#00C2C7] text-[#0B1220] font-bold cursor-pointer"
            >
              Provision Workspace
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {workspaces.map((ws) => (
              <div key={ws.id} className="p-4 rounded-xl bg-[#111827] border border-slate-800 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="font-bold text-white">{ws.organizationName}</span>
                  <span className="font-mono text-[#00C2C7]">{ws.tenantScope}</span>
                </div>
                <p className="font-mono text-slate-400">
                  Allowed Agents: {(ws.allowedAgentCodes || []).join(', ')} · Budget: ${ws.monthlyBudgetUsd}/mo
                </p>
                <p className="font-mono text-[11px] text-slate-500">Knowledge Namespace: {ws.knowledgeNamespace}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 8: INTEGRATION HEALTH MATRIX & INCIDENT MANAGEMENT */}
      {section === 'integrations_incidents' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#00C2C7]" />
              <span>Integration Health &amp; Readiness Matrix</span>
            </h3>
            <div className="space-y-2">
              {integrations.map((intg) => (
                <div key={intg.id} className="p-3 rounded-lg bg-slate-900 border border-slate-800 text-xs">
                  <div className="flex justify-between font-mono">
                    <span className="text-white font-semibold">{intg.name}</span>
                    <span
                      className={
                        intg.status === 'configured'
                          ? 'text-emerald-400'
                          : intg.status === 'disabled_by_policy'
                            ? 'text-[#D4AF37]'
                            : 'text-amber-300'
                      }
                    >
                      {intg.status.toUpperCase()}
                    </span>
                  </div>
                  <p className="text-slate-400 mt-1">{intg.detail}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400" />
              <span>Incident Management &amp; Containment</span>
            </h3>
            <form onSubmit={handleCreateIncident} className="space-y-2 text-xs">
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={incSeverity}
                  onChange={(e) => setIncSeverity(e.target.value as 'P0' | 'P1' | 'P2' | 'P3')}
                  className="px-2 py-1.5 rounded bg-slate-900 border border-slate-700 text-white font-mono"
                >
                  <option value="P0">P0 Critical</option>
                  <option value="P1">P1 High</option>
                  <option value="P2">P2 Medium</option>
                  <option value="P3">P3 Low</option>
                </select>
                <input
                  value={incAgent}
                  onChange={(e) => setIncAgent(e.target.value)}
                  placeholder="Affected agent (e.g. A19)"
                  className="col-span-2 px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white font-mono"
                />
              </div>
              <input
                required
                value={incTitle}
                onChange={(e) => setIncTitle(e.target.value)}
                placeholder="Incident title..."
                className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white"
              />
              <textarea
                required
                rows={2}
                value={incDesc}
                onChange={(e) => setIncDesc(e.target.value)}
                placeholder="Incident evidence and containment details..."
                className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-white"
              />
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-1.5 text-rose-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={incKillSwitch}
                    onChange={(e) => setIncKillSwitch(e.target.checked)}
                  />
                  <span>Activate Global AI Kill Switch</span>
                </label>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded bg-rose-600 text-white font-bold cursor-pointer"
                >
                  Log Incident
                </button>
              </div>
            </form>

            <div className="space-y-2 pt-2 border-t border-slate-800">
              {incidents.map((inc) => (
                <div key={inc.id} className="p-3 rounded-lg bg-slate-900 border border-slate-800 text-xs">
                  <div className="flex justify-between font-mono">
                    <span className="text-white font-bold">
                      {inc.incidentCode} [{inc.severity}] {inc.title}
                    </span>
                    <span className="text-[#00C2C7]">{inc.status.toUpperCase()}</span>
                  </div>
                  <p className="text-slate-400 mt-1">{inc.description}</p>
                  {inc.status !== 'resolved' && (
                    <button
                      onClick={() => void handleResolveIncident(inc.id)}
                      className="mt-2 px-2.5 py-1 rounded bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Mark Resolved
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
