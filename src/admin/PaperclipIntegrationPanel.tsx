import { useEffect, useState } from 'react';
import { Activity, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';

interface IntegrationSnapshot {
  success: boolean;
  provider: 'paperclip';
  status: 'disabled' | 'unconfigured' | 'configured' | 'unreachable';
  connectionMode: 'read_only';
  reachable: boolean;
  companyIdConfigured: boolean;
  authenticationConfigured: boolean;
  error?: string;
}

interface Props {
  adminFetch: (path: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; data: any }>;
}

export function PaperclipIntegrationPanel({ adminFetch }: Props) {
  const [snapshot, setSnapshot] = useState<IntegrationSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const refresh = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await adminFetch('/api/ai/integrations/paperclip/status');
      if (!response.ok) throw new Error(response.data?.error || 'Could not read Paperclip integration status.');
      setSnapshot(response.data as IntegrationSnapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Integration status unavailable.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void refresh(); }, []);

  return (
    <section aria-label="Paperclip AI company integration" className="rounded-xl border border-slate-700 bg-[#111827] p-5 text-slate-100">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Activity className="h-5 w-5 text-[#00C2C7]" /> Paperclip AI — Company Orchestration</h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-300">Optional, independently hosted external orchestration service. Existing 43-agent command center remains authoritative. This connection checks readiness only; it does not send customer data or execute agents.</p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={loading} className="flex items-center gap-2 rounded border border-slate-600 px-3 py-2 text-sm hover:bg-slate-800 disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>
      {error && <p role="alert" className="mt-4 rounded bg-rose-950/50 p-3 text-sm text-rose-200">{error}</p>}
      {snapshot && <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ['Integration', snapshot.status],
          ['Connectivity', snapshot.reachable ? 'Verified reachable' : 'Not verified'],
          ['Connection mode', 'Read-only'],
          ['Credentials', snapshot.authenticationConfigured ? 'Configured server-side' : 'Not configured'],
        ].map(([label, value]) => <div key={label} className="rounded-lg border border-slate-700 bg-slate-950 p-3">
          <div className="text-xs text-slate-400">{label}</div>
          <div className="mt-1 text-sm font-semibold capitalize">{value}</div>
        </div>)}
      </div>}
      <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-slate-400">
        <span className="flex items-center gap-1"><ShieldCheck className="h-4 w-4" /> No remote execution, automatic sync or credential exposure</span>
        <a href="https://github.com/paperclipai/paperclip" target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[#00C2C7] hover:underline">Paperclip project <ExternalLink className="h-3 w-3" /></a>
      </div>
      {snapshot?.status === 'disabled' && <p className="mt-3 text-sm text-amber-300">Disabled by default. An administrator must configure and explicitly enable the connector on the backend.</p>}
    </section>
  );
}
