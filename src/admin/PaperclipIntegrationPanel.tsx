import { useEffect, useState } from 'react';
import { Activity, RefreshCw, ShieldCheck } from 'lucide-react';

type Mapping = { code: string; name: string; department: string; riskTier: string; remoteId: string | null; remoteName: string | null; remoteStatus: string | null; mapping: string; assignable: boolean };
type Template = { key: string; title: string; description: string };
type Task = { id: string; agentCode: string; template: string; state: string; requestedByYou: boolean; remoteIssueId: string | null; createdAt: string };
type Snapshot = {
  status: 'disabled' | 'unconfigured' | 'connected' | 'unreachable';
  connectionMode: 'read_only' | 'approval_gated';
  reachable: boolean; durableStorage: boolean; writesEnabled: boolean;
  checkedAt?: string; company?: {id: string; name: string};
  mappings: Mapping[]; templates: Template[];
  remoteEmployees?: { id: string; name: string; status: string }[];
};
interface Props {
  adminFetch: (path: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; data: any }>;
}
const ROOT = '/api/ai/integrations/paperclip';
const button = 'rounded border border-slate-600 px-3 py-2 text-sm hover:bg-slate-800 disabled:opacity-50';
const field = 'rounded border border-slate-600 bg-slate-950 p-2 text-sm';

export function PaperclipIntegrationPanel({ adminFetch }: Props) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [code, setCode] = useState('');
  const [template, setTemplate] = useState('');
  const [requestId, setRequestId] = useState('');
  const [remoteStatuses, setRemoteStatuses] = useState<Record<string, string>>({});
  const [reconcileIds, setReconcileIds] = useState<Record<string, string>>({});
  const [showRemote, setShowRemote] = useState(false);
  const fetchData = async (path: string, body?: object) => {
    const response = await adminFetch(ROOT + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    if (!response.ok) throw new Error(response.data?.error || 'Paperclip request failed.');
    return response.data;
  };
  const refresh = async () => {
    const data = await fetchData('/status') as Snapshot;
    setSnapshot(data);
    if (data.durableStorage && ['connected', 'unreachable'].includes(data.status)) {
      try { const result = await fetchData('/tasks'); setTasks(result.tasks); }
      catch (err) { setTasks([]); throw err; }
    } else setTasks([]);
  };
  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError(''); setNotice('');
    try { await action(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Paperclip request failed.'); }
    finally { setBusy(false); }
  };
  useEffect(() => { void run(refresh); }, []);
  const selectedTemplate = snapshot?.templates.find(t => t.key === template);
  const mapped = snapshot?.mappings.filter(a => a.mapping === 'verified') ?? [];
  const eligible = snapshot?.mappings.filter(a => a.assignable) ?? [];
  return (
    <section aria-label="Paperclip AI company integration" className="rounded-xl border border-slate-700 bg-[#111827] p-5 text-slate-100">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Activity className="h-5 w-5 text-[#00C2C7]" /> Paperclip AI — Company Orchestration</h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-300">Connect a separately hosted company, verify employee mappings and request approved pilot assignments. The OMP 43-agent Command Center remains authoritative.</p>
        </div>
        <button type="button" onClick={() => void run(refresh)} disabled={busy} className={button}><RefreshCw className="mr-2 inline h-4 w-4" />Refresh</button>
      </div>
      {error && <p role="alert" className="mt-4 rounded bg-rose-950/50 p-3 text-sm text-rose-200">{error}</p>}
      {notice && <p role="status" className="mt-4 rounded bg-teal-950/50 p-3 text-sm text-teal-200">{notice}</p>}
      {snapshot && <>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['Connection', snapshot.status],
            ['Company', snapshot.company?.name ?? 'Not verified'],
            ['Mapped employees', mapped.length + ' / 43'],
            ['Task writes', snapshot.writesEnabled ? 'Enabled; approval required' : 'Disabled'],
          ].map(([label, value]) => <div key={label} className="rounded-lg border border-slate-700 bg-slate-950 p-3">
            <div className="text-xs text-slate-400">{label}</div><div className="mt-1 break-words text-sm font-semibold">{value}</div>
          </div>)}
        </div>
        {snapshot.checkedAt && <p className="mt-2 text-xs text-slate-400">Company and directory verified at {new Date(snapshot.checkedAt).toLocaleString()}. Refresh interval: 15 seconds.</p>}
        {snapshot.status !== 'connected' && <p className="mt-3 text-sm text-amber-300">No verified remote connection. Configure the backend origin, company UUID and secret token; assignments remain unavailable.</p>}
        {snapshot.status === 'connected' && <>
          <div className="mt-5 flex items-center justify-between">
            <h3 className="font-semibold">Employee mapping</h3>
            <button type="button" className={button} onClick={() => setShowRemote(!showRemote)}>{showRemote ? 'Hide remote directory' : 'Show remote directory'}</button>
          </div>
          {showRemote && <div className="mt-2 max-h-64 overflow-auto rounded border border-slate-700 p-2 text-xs">
            {(snapshot.remoteEmployees ?? []).map(a => <div key={a.id} className="border-b border-slate-800 py-2"><strong>{a.name}</strong> · {a.status}<div className="break-all text-slate-400">{a.id}</div></div>)}
          </div>}
          <div className="mt-2 max-h-96 overflow-auto rounded border border-slate-700">
            <table className="w-full text-left text-sm"><thead className="sticky top-0 bg-slate-900"><tr>{['OMP employee', 'Paperclip employee', 'Mapping'].map(t => <th key={t} className="p-2">{t}</th>)}</tr></thead>
              <tbody>{snapshot.mappings.map(a => <tr key={a.code} className="border-t border-slate-800">
                <td className="p-2"><strong>{a.code}</strong> {a.name}<div className="text-xs text-slate-400">{a.department} · {a.riskTier} risk</div></td>
                <td className="p-2">{a.remoteName ?? '—'}<div className="text-xs text-slate-400">{a.remoteStatus}</div></td>
                <td className="p-2">{a.mapping}{a.assignable ? ' · eligible' : ''}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </>}
        <div className="mt-6 rounded-lg border border-slate-700 p-4">
          <h3 className="font-semibold">Request pilot task</h3>
          <p className="mt-2 text-sm text-slate-400">A second MFA-verified administrator with approval permission must approve the request. Only fixed advisory tasks and healthy mapped low/medium-risk employees are allowed.</p>
          <form className="mt-3 grid gap-3" onSubmit={event => {
            event.preventDefault();
            const id = requestId || crypto.randomUUID();
            setRequestId(id);
            void run(async () => {
              await fetchData('/tasks', { requestId: id, agentCode: code, template });
              setRequestId(''); setCode(''); setTemplate('');
              await refresh(); setNotice('Request saved in approval queue. No remote task was dispatched.');
            });
          }}>
            <label className="grid gap-1 text-sm">Employee<select className={field} value={code} onChange={e => {setCode(e.target.value); setRequestId('');}} disabled={busy || !snapshot.writesEnabled}><option value="">Select employee</option>{eligible.map(a => <option key={a.code} value={a.code}>{a.code} — {a.name}</option>)}</select></label>
            <label className="grid gap-1 text-sm">Task template<select className={field} value={template} onChange={e => {setTemplate(e.target.value); setRequestId('');}} disabled={busy || !snapshot.writesEnabled}><option value="">Select template</option>{snapshot.templates.map(t => <option key={t.key} value={t.key}>{t.title}</option>)}</select></label>
            {selectedTemplate && <p className="text-sm text-slate-300">{selectedTemplate.description}</p>}
            <button className={button} disabled={busy || !snapshot.writesEnabled || !snapshot.reachable || !code || !template} type="submit">Request approval</button>
          </form>
        </div>
        {snapshot.durableStorage && <div className="mt-6">
          <h3 className="font-semibold">Approval and task ledger</h3>
          {!tasks.length && <p className="mt-2 text-sm text-slate-400">No requests available.</p>}
          {tasks.map(task => <div key={task.id} className="mt-3 rounded border border-slate-700 p-3">
            <div className="flex flex-wrap justify-between gap-2 text-sm"><strong>{task.agentCode} · {snapshot.templates.find(t => t.key === task.template)?.title ?? task.template}</strong><span>{task.state}</span></div>
            <p className="mt-1 text-xs text-slate-400">Request {task.id} · {new Date(task.createdAt).toLocaleString()}{task.requestedByYou ? ' · Your request' : ''}</p>
            {task.state === 'pending' && !task.requestedByYou && <div className="mt-2 flex gap-2">
              <button type="button" className={button} disabled={busy || !snapshot.writesEnabled || !snapshot.reachable} onClick={() => {
                if (window.confirm('Approve this exact task and dispatch it to Paperclip? Remote agent execution may incur costs.')) void run(async () => { try { await fetchData('/tasks/' + task.id + '/approve', {}); setNotice('Remote issue confirmed.'); } finally { await refresh(); } });
              }}>Approve and dispatch</button>
              <button type="button" className={button} disabled={busy} onClick={() => void run(async () => { await fetchData('/tasks/' + task.id + '/reject', {}); await refresh(); })}>Reject</button>
            </div>}
            {task.remoteIssueId && <div className="mt-2 text-xs text-slate-300">Remote issue: {task.remoteIssueId} {remoteStatuses[task.id] && ' · ' + remoteStatuses[task.id]} <button className={button} disabled={busy} type="button" onClick={() => void run(async () => { const result = await fetchData('/tasks/' + task.id + '/remote'); setRemoteStatuses(s => ({...s, [task.id]: result.remoteStatus})); })}>Check status</button></div>}
            {['uncertain', 'submitting'].includes(task.state) && !task.requestedByYou && <div className="mt-2 grid gap-2">
              <p className="text-xs text-amber-300">Do not resubmit. Find the exact OMP request reference in Paperclip, then verify its issue UUID here.</p>
              <input aria-label="Remote issue UUID" className={field} value={reconcileIds[task.id] ?? ''} onChange={e => setReconcileIds(s => ({...s,[task.id]:e.target.value}))} />
              <button type="button" className={button} disabled={busy || !reconcileIds[task.id]} onClick={() => void run(async () => { await fetchData('/tasks/' + task.id + '/reconcile', { remoteIssueId: reconcileIds[task.id] }); await refresh(); })}>Reconcile existing issue</button>
            </div>}
          </div>)}
        </div>}
      </>}
      <p className="mt-4 flex gap-2 text-xs text-slate-400"><ShieldCheck className="h-4 w-4 shrink-0" /> No credentials or customer records are sent through this panel. Paperclip permissions, adapter sandbox and provider budgets must be configured remotely before writes are enabled.</p>
    </section>
  );
}
