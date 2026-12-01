import React, { useState } from 'react';
import {
  Download,
  ShieldAlert,
  Server,
  Settings,
  UserPlus,
  Users,
  Wallet,
  Film,
  Briefcase,
  BarChart3,
  KeyRound,
  LogOut,
} from 'lucide-react';
import type { AdminFetchHelper } from './CatalogWebsiteModules';

const fmtUsdMinor = (minor: number | null | undefined, currency = 'USD'): string => {
  const sym = currency === 'PHP' ? '₱' : '$';
  const val = Number(minor || 0) / 100;
  return `${sym}${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export const ClientsLifecycleModule: React.FC<{
  customers: any[];
  adminFetch: AdminFetchHelper;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ customers, adminFetch, onRefresh, onNotify }) => {
  const [search, setSearch] = useState('');
  const filtered = customers.filter((c) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      String(c.email || '').toLowerCase().includes(q) ||
      String(c.fullName || c.profile?.fullName || '').toLowerCase().includes(q)
    );
  });

  const runAction = async (userId: string, action: 'suspend' | 'reinstate' | 'terminate' | 'revoke-sessions' | 'resend-verification') => {
    const res = await adminFetch(`/api/admin/clients/${encodeURIComponent(userId)}/${action}`, {
      method: 'POST',
      body: JSON.stringify({ reason: `Admin action: ${action}` }),
    });
    if (res.ok) {
      onNotify(`Client action "${action}" completed cleanly.`);
      await onRefresh();
    } else {
      onNotify(res.data?.error || `Client action "${action}" failed.`);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
            <Users className="h-5 w-5 text-[#00C2C7]" /> Client Accounts & Access Governance
          </h2>
          <p className="text-xs text-slate-400">
            Suspending or terminating an account immediately blocks protected portal endpoints and revokes active sessions.
          </p>
        </div>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search client email or name..."
          className="w-64 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
        />
      </div>

      <div className="overflow-x-auto rounded border border-slate-800 bg-slate-950">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-900/90 text-[11px] uppercase text-slate-400">
            <tr>
              <th className="px-3 py-2.5">Client</th>
              <th className="px-3 py-2.5">Email Verified</th>
              <th className="px-3 py-2.5">Lifecycle Status</th>
              <th className="px-3 py-2.5 text-right">Access Controls</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-8 text-center text-slate-500">
                  No registered client accounts match this filter.
                </td>
              </tr>
            ) : (
              filtered.map((c) => {
                const status = c.accountStatus || 'active';
                return (
                  <tr key={c.id}>
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-white">{c.fullName || c.profile?.fullName || c.email}</div>
                      <div className="text-[11px] text-slate-400">{c.email}</div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px]">
                      {c.emailVerified ? (
                        <span className="text-emerald-400">VERIFIED</span>
                      ) : (
                        <span className="text-amber-400">PENDING_VERIFICATION</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-slate-200">{status.toUpperCase()}</td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {!c.emailVerified && (
                          <button
                            type="button"
                            onClick={() => void runAction(c.id, 'resend-verification')}
                            className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-200 hover:border-[#00C2C7]"
                          >
                            Resend Verify
                          </button>
                        )}
                        {status === 'active' ? (
                          <button
                            type="button"
                            onClick={() => void runAction(c.id, 'suspend')}
                            className="rounded border border-amber-700/70 px-2 py-1 text-[11px] text-amber-300 hover:bg-amber-950"
                          >
                            Suspend
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void runAction(c.id, 'reinstate')}
                            className="rounded border border-emerald-700/70 px-2 py-1 text-[11px] text-emerald-300 hover:bg-emerald-950"
                          >
                            Reinstate
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void runAction(c.id, 'revoke-sessions')}
                          className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:border-cyan-400"
                        >
                          Revoke Sessions
                        </button>
                        {status !== 'closed' && (
                          <button
                            type="button"
                            onClick={() => void runAction(c.id, 'terminate')}
                            className="rounded border border-rose-800/70 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-950"
                          >
                            Terminate
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const FinanceCommandModule: React.FC<{
  financeSummary: any;
  orders: any[];
  adminFetch: AdminFetchHelper;
  apiBaseUrl: (path: string) => string;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ financeSummary, orders, adminFetch, apiBaseUrl, onRefresh, onNotify }) => {
  const [expCategory, setExpCategory] = useState('Cloud Infrastructure');
  const [expVendor, setExpVendor] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expDollars, setExpDollars] = useState('');

  const [qClientName, setQClientName] = useState('');
  const [qClientEmail, setQClientEmail] = useState('');
  const [qItemTitle, setQItemTitle] = useState('');
  const [qUnitDollars, setQUnitDollars] = useState('');

  const handleRecordExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await adminFetch('/api/admin/finance/expenses', {
      method: 'POST',
      body: JSON.stringify({
        category: expCategory,
        vendorName: expVendor,
        description: expDesc,
        currency: 'USD',
        amountMinor: Math.round(Number(expDollars) * 100),
      }),
    });
    if (res.ok) {
      setExpVendor('');
      setExpDesc('');
      setExpDollars('');
      onNotify(`Recorded expense ${res.data?.expense?.expenseReference}`);
      await onRefresh();
    } else {
      onNotify(res.data?.error || 'Expense recording failed.');
    }
  };

  const handleCreateQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await adminFetch('/api/admin/finance/quotations', {
      method: 'POST',
      body: JSON.stringify({
        clientName: qClientName,
        clientEmail: qClientEmail,
        currency: 'USD',
        lineItems: [{ title: qItemTitle, quantity: 1, unitPriceMinor: Math.round(Number(qUnitDollars) * 100) }],
      }),
    });
    if (res.ok) {
      setQClientName('');
      setQClientEmail('');
      setQItemTitle('');
      setQUnitDollars('');
      onNotify(`Created quotation ${res.data?.quotation?.quoteNumber}`);
      await onRefresh();
    } else {
      onNotify(res.data?.error || 'Quotation creation failed.');
    }
  };

  const s = financeSummary?.summary || {};
  const expenses = financeSummary?.expenses || [];
  const quotations = financeSummary?.quotations || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
            <Wallet className="h-5 w-5 text-[#00C2C7]" /> Financial Command Center
          </h2>
          <p className="text-xs text-slate-400">
            Exact integer minor-unit accounting. Live commercial payment processing remains disabled (live_payments_enabled = false).
          </p>
        </div>
        <a
          href={apiBaseUrl('/api/admin/finance/export.csv')}
          className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:border-[#00C2C7]"
        >
          <Download className="h-3.5 w-3.5" /> Export Ledger CSV
        </a>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: 'Verified Paid Revenue', value: fmtUsdMinor(s.paidRevenueUsdMinor) },
          { label: 'Recorded Expenses', value: fmtUsdMinor(s.totalExpensesUsdMinor) },
          { label: 'Net Position', value: fmtUsdMinor(s.netPositionUsdMinor) },
          { label: 'Open Quotations', value: fmtUsdMinor(s.openQuotesUsdMinor) },
        ].map((card) => (
          <div key={card.label} className="rounded border border-slate-800 bg-slate-950 p-4">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">{card.label}</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-white">{card.value}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <form onSubmit={handleRecordExpense} className="space-y-3 rounded border border-slate-800 bg-slate-900/50 p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">Record Operating Expense</div>
          <div className="grid grid-cols-2 gap-2">
            <input required value={expCategory} onChange={(e) => setExpCategory(e.target.value)} placeholder="Category" className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white" />
            <input required value={expVendor} onChange={(e) => setExpVendor(e.target.value)} placeholder="Vendor Name" className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <input required value={expDesc} onChange={(e) => setExpDesc(e.target.value)} placeholder="Description" className="col-span-2 rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white" />
            <input required type="number" step="0.01" value={expDollars} onChange={(e) => setExpDollars(e.target.value)} placeholder="Amount USD" className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white tabular-nums" />
          </div>
          <button type="submit" className="rounded bg-[#00C2C7] px-3 py-1.5 text-xs font-semibold text-slate-950">
            Record Expense
          </button>
          <div className="space-y-1.5 pt-2 text-xs">
            {expenses.slice(0, 6).map((ex: any) => (
              <div key={ex.id} className="flex items-center justify-between border-t border-slate-800/80 pt-1.5">
                <div>
                  <span className="font-mono text-cyan-400">{ex.expenseReference}</span> · {ex.vendorName} ({ex.category})
                </div>
                <div className="font-mono tabular-nums text-slate-200">{fmtUsdMinor(ex.amountMinor, ex.currency)}</div>
              </div>
            ))}
          </div>
        </form>

        <form onSubmit={handleCreateQuotation} className="space-y-3 rounded border border-slate-800 bg-slate-900/50 p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">Issue Commercial Quotation</div>
          <div className="grid grid-cols-2 gap-2">
            <input required value={qClientName} onChange={(e) => setQClientName(e.target.value)} placeholder="Client Name" className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white" />
            <input required type="email" value={qClientEmail} onChange={(e) => setQClientEmail(e.target.value)} placeholder="Client Email" className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <input required value={qItemTitle} onChange={(e) => setQItemTitle(e.target.value)} placeholder="Line Item Title" className="col-span-2 rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white" />
            <input required type="number" step="0.01" value={qUnitDollars} onChange={(e) => setQUnitDollars(e.target.value)} placeholder="Price USD" className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white tabular-nums" />
          </div>
          <button type="submit" className="rounded bg-[#00C2C7] px-3 py-1.5 text-xs font-semibold text-slate-950">
            Create Quotation
          </button>
          <div className="space-y-1.5 pt-2 text-xs">
            {quotations.slice(0, 6).map((q: any) => (
              <div key={q.id} className="flex items-center justify-between border-t border-slate-800/80 pt-1.5">
                <div>
                  <span className="font-mono text-cyan-400">{q.quoteNumber}</span> · {q.clientName} ({q.status})
                </div>
                <div className="font-mono tabular-nums text-slate-200">{fmtUsdMinor(q.totalMinor, q.currency)}</div>
              </div>
            ))}
          </div>
        </form>
      </div>

      <div className="rounded border border-slate-800 bg-slate-950 p-4">
        <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
          Commercial Orders ({orders.length})
        </div>
        <div className="space-y-1.5 text-xs">
          {orders.slice(0, 10).map((o) => (
            <div key={o.id} className="flex items-center justify-between border-b border-slate-800/60 py-1.5">
              <span>
                <strong className="font-mono text-cyan-400">{o.orderNumber}</strong> · {o.status}
              </span>
              <span className="tabular-nums text-slate-200">{fmtUsdMinor(o.totalMinor, o.currency)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const StaffIdentityModule: React.FC<{
  staff: any[];
  adminAccounts: any[];
  invitations: any[];
  bootstrapDisabled: boolean;
  adminFetch: AdminFetchHelper;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ staff, adminAccounts, invitations, bootstrapDisabled, adminFetch, onRefresh, onNotify }) => {
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState('operations_manager');
  const [inviteDept, setInviteDept] = useState('Production Operations');

  const [staffEmail, setStaffEmail] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffDept, setStaffDept] = useState('Multimedia Production');
  const [staffTitle, setStaffTitle] = useState('Lead Producer');

  const handleInviteAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await adminFetch('/api/admin/identity/invitations', {
      method: 'POST',
      body: JSON.stringify({ email: inviteEmail, fullName: inviteName, role: inviteRole, department: inviteDept }),
    });
    if (res.ok) {
      setInviteEmail('');
      setInviteName('');
      onNotify(`Invitation created for ${res.data?.invitation?.email} (${res.data?.emailDeliveryState})`);
      await onRefresh();
    } else {
      onNotify(res.data?.error || 'Invitation failed.');
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await adminFetch('/api/admin/staff', {
      method: 'POST',
      body: JSON.stringify({ email: staffEmail, fullName: staffName, department: staffDept, jobTitle: staffTitle }),
    });
    if (res.ok) {
      setStaffEmail('');
      setStaffName('');
      onNotify(`Added staff profile ${res.data?.staff?.staffCode}`);
      await onRefresh();
    } else {
      onNotify(res.data?.error || 'Failed to add staff.');
    }
  };

  const handleToggleBootstrap = async () => {
    const res = await adminFetch('/api/admin/identity/bootstrap-deactivate', {
      method: 'POST',
      body: JSON.stringify({ disabled: !bootstrapDisabled }),
    });
    if (res.ok) {
      onNotify(res.data.disabled ? 'Bootstrap env login deactivated.' : 'Bootstrap env login re-enabled.');
      await onRefresh();
    } else {
      onNotify(res.data?.error || 'Could not toggle bootstrap policy.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
            <UserPlus className="h-5 w-5 text-[#00C2C7]" /> Staff Directory & Administrator Identity Governance
          </h2>
          <p className="text-xs text-slate-400">
            Invite persistent database administrators, manage departments and workload capacity, and deactivate bootstrap credentials once permanent super-admins are commissioned.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleToggleBootstrap()}
          className="rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:border-[#00C2C7]"
        >
          Bootstrap Login: {bootstrapDisabled ? 'DISABLED' : 'ENABLED'} (Toggle)
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <form onSubmit={handleInviteAdmin} className="space-y-3 rounded border border-slate-800 bg-slate-900/50 p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">Invite Persistent Administrator</div>
          <div className="grid grid-cols-2 gap-2">
            <input required value={inviteName} onChange={(e) => setInviteName(e.target.value)} placeholder="Full Name" className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white" />
            <input required type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="Corporate Email" className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white">
              <option value="super_admin">super_admin</option>
              <option value="admin">admin</option>
              <option value="operations_manager">operations_manager</option>
              <option value="finance_officer">finance_officer</option>
              <option value="sales_officer">sales_officer</option>
              <option value="project_manager">project_manager</option>
              <option value="developer">developer</option>
              <option value="support_officer">support_officer</option>
              <option value="auditor">auditor</option>
            </select>
            <input value={inviteDept} onChange={(e) => setInviteDept(e.target.value)} placeholder="Department" className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white" />
          </div>
          <button type="submit" className="rounded bg-[#00C2C7] px-3 py-1.5 text-xs font-semibold text-slate-950">
            Send Admin Invitation
          </button>
          <div className="pt-2 text-xs text-slate-400">
            Persistent Admin Accounts: <strong className="text-white">{adminAccounts.length}</strong> · Pending Invitations:{' '}
            <strong className="text-white">{invitations.filter((i) => !i.acceptedAt && !i.revokedAt).length}</strong>
          </div>
        </form>

        <form onSubmit={handleAddStaff} className="space-y-3 rounded border border-slate-800 bg-slate-900/50 p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">Add Staff Profile (HR Directory)</div>
          <div className="grid grid-cols-2 gap-2">
            <input required value={staffName} onChange={(e) => setStaffName(e.target.value)} placeholder="Full Name" className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white" />
            <input required type="email" value={staffEmail} onChange={(e) => setStaffEmail(e.target.value)} placeholder="Email" className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input value={staffDept} onChange={(e) => setStaffDept(e.target.value)} placeholder="Department" className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white" />
            <input value={staffTitle} onChange={(e) => setStaffTitle(e.target.value)} placeholder="Job Title" className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white" />
          </div>
          <button type="submit" className="rounded bg-[#00C2C7] px-3 py-1.5 text-xs font-semibold text-slate-950">
            Add Staff Member
          </button>
        </form>
      </div>

      <div className="overflow-x-auto rounded border border-slate-800 bg-slate-950">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-900/90 text-[11px] uppercase text-slate-400">
            <tr>
              <th className="px-3 py-2.5">Staff Code / Member</th>
              <th className="px-3 py-2.5">Department / Role</th>
              <th className="px-3 py-2.5">Workload</th>
              <th className="px-3 py-2.5">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {staff.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-8 text-center text-slate-500">
                  No staff profiles registered yet.
                </td>
              </tr>
            ) : (
              staff.map((m) => (
                <tr key={m.id}>
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-white">{m.fullName}</div>
                    <div className="font-mono text-[11px] text-slate-500">{m.staffCode} · {m.email}</div>
                  </td>
                  <td className="px-3 py-2.5 text-slate-300">
                    {m.department} · {m.jobTitle}
                  </td>
                  <td className="px-3 py-2.5 tabular-nums text-slate-300">
                    {m.assignedWorkloadHours}h / {m.weeklyCapacityHours}h
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px] text-cyan-400">
                    {String(m.employmentStatus).toUpperCase()} · {String(m.availabilityStatus).toUpperCase()}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const SecurityCenterModule: React.FC<{
  securityOverview: any;
  auditLogs: any[];
  adminFetch: AdminFetchHelper;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ securityOverview, auditLogs, adminFetch, onRefresh, onNotify }) => {
  const [mfaEnrollment, setMfaEnrollment] = useState<{ secret: string; otpAuthUri: string; recoveryCodes: string[] } | null>(null);
  const [mfaConfirmCode, setMfaConfirmCode] = useState('');

  const handleRevokeSession = async (jti: string) => {
    const res = await adminFetch(`/api/admin/auth/sessions/${encodeURIComponent(jti)}`, { method: 'DELETE' });
    if (res.ok) {
      onNotify(`Session ${jti.slice(0, 10)} revoked immediately.`);
      await onRefresh();
    }
  };

  const handleStartMfa = async () => {
    const res = await adminFetch('/api/admin/mfa/enroll', { method: 'POST' });
    if (res.ok) {
      setMfaEnrollment({
        secret: res.data.secret,
        otpAuthUri: res.data.otpAuthUri,
        recoveryCodes: res.data.recoveryCodes || [],
      });
    } else {
      onNotify(res.data?.error || 'Could not initiate MFA enrollment.');
    }
  };

  const handleConfirmMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await adminFetch('/api/admin/mfa/confirm', {
      method: 'POST',
      body: JSON.stringify({ code: mfaConfirmCode }),
    });
    if (res.ok) {
      setMfaEnrollment(null);
      setMfaConfirmCode('');
      onNotify('Administrator TOTP MFA enrolled and persisted.');
      await onRefresh();
    } else {
      onNotify(res.data?.error || 'Invalid 6-digit MFA code.');
    }
  };

  const sum = securityOverview?.summary || {};
  const sessions = securityOverview?.activeSessions || [];
  const failed = securityOverview?.failedLogins || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
            <ShieldAlert className="h-5 w-5 text-[#00C2C7]" /> Security, Audit Ledger & Session Control Center
          </h2>
          <p className="text-xs text-slate-400">
            Real-time session revocation, failed login visibility, TOTP MFA enrollment, and immutable audit trail.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleStartMfa()}
          className="inline-flex items-center gap-1.5 rounded bg-[#00C2C7] px-3 py-1.5 text-xs font-semibold text-slate-950"
        >
          <KeyRound className="h-3.5 w-3.5" /> Enroll TOTP MFA
        </button>
      </div>

      {mfaEnrollment && (
        <form onSubmit={handleConfirmMfa} className="space-y-2 rounded border border-cyan-800 bg-slate-900 p-4 text-xs">
          <div className="font-semibold text-white">Complete Authenticator App Enrollment</div>
          <div className="font-mono text-cyan-300">Secret: {mfaEnrollment.secret}</div>
          <div className="break-all font-mono text-[11px] text-slate-400">{mfaEnrollment.otpAuthUri}</div>
          <div className="flex items-center gap-2 pt-2">
            <input
              required
              value={mfaConfirmCode}
              onChange={(e) => setMfaConfirmCode(e.target.value)}
              placeholder="Enter 6-digit TOTP code"
              className="w-48 rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white tabular-nums"
            />
            <button type="submit" className="rounded bg-[#00C2C7] px-3 py-1.5 font-semibold text-slate-950">
              Confirm MFA
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded border border-slate-800 bg-slate-950 p-3">
          <div className="text-[11px] text-slate-400">Active Sessions</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-white">{sum.activeSessionCount ?? sessions.length}</div>
        </div>
        <div className="rounded border border-slate-800 bg-slate-950 p-3">
          <div className="text-[11px] text-slate-400">Failed Logins (Recent)</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-white">{sum.recentFailedLoginsCount ?? failed.length}</div>
        </div>
        <div className="rounded border border-slate-800 bg-slate-950 p-3">
          <div className="text-[11px] text-slate-400">Locked Accounts</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-white">{sum.lockedAccountCount ?? 0}</div>
        </div>
        <div className="rounded border border-slate-800 bg-slate-950 p-3">
          <div className="text-[11px] text-slate-400">MFA Enrolled Admins</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-white">{sum.mfaEnrolledCount ?? 0}</div>
        </div>
      </div>

      <div className="rounded border border-slate-800 bg-slate-950 p-4">
        <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-300">Active Administrator Sessions</div>
        <div className="space-y-2 text-xs">
          {sessions.length === 0 ? (
            <p className="text-slate-500">No active recorded sessions.</p>
          ) : (
            sessions.map((s: any) => (
              <div key={s.jti} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/70 pb-2">
                <div>
                  <span className="font-medium text-white">{s.email}</span> ({s.role}) · IP {s.ipAddress}
                  <div className="font-mono text-[11px] text-slate-500">JTI: {s.jti} · Expires: {s.expiresAt}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRevokeSession(s.jti)}
                  className="inline-flex items-center gap-1 rounded border border-rose-800/70 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-950"
                >
                  <LogOut className="h-3 w-3" /> Revoke
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="rounded border border-slate-800 bg-slate-950 p-4">
        <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
          Immutable Audit Ledger ({auditLogs.length})
        </div>
        <div className="max-h-80 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-3">Timestamp</th>
                <th className="py-2 pr-3">Actor</th>
                <th className="py-2 pr-3">Action</th>
                <th className="py-2">Entity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {auditLogs.slice(0, 40).map((log, i) => (
                <tr key={log.id || i}>
                  <td className="py-1.5 pr-3 font-mono text-[11px] text-slate-400">{log.createdAt}</td>
                  <td className="py-1.5 pr-3 text-slate-200">{log.actor}</td>
                  <td className="py-1.5 pr-3 font-mono text-cyan-400">{log.action}</td>
                  <td className="py-1.5 font-mono text-[11px] text-slate-400">
                    {log.entityType} {log.entityId ? `#${log.entityId}` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export const InfrastructureHealthModule: React.FC<{ healthData: any }> = ({ healthData }) => {
  const services = healthData?.services || [];
  return (
    <div className="space-y-4">
      <div className="border-b border-slate-800 pb-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
          <Server className="h-5 w-5 text-[#00C2C7]" /> Infrastructure & Integration Health Matrix
        </h2>
        <p className="text-xs text-slate-400">
          Truthful runtime checks only: HEALTHY, DEGRADED, UNAVAILABLE, UNCONFIGURED, or UNKNOWN. Checked at {healthData?.checkedAt || '—'}.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {services.map((svc: any) => (
          <div key={svc.id} className="rounded border border-slate-800 bg-slate-950 p-4">
            <div className="flex items-center justify-between">
              <div className="text-sm font-medium text-white">{svc.name}</div>
              <span
                className={`font-mono text-[11px] font-semibold ${
                  svc.status === 'HEALTHY'
                    ? 'text-emerald-400'
                    : svc.status === 'UNCONFIGURED'
                      ? 'text-amber-400'
                      : 'text-rose-400'
                }`}
              >
                {svc.status}
              </span>
            </div>
            <p className="mt-2 text-xs text-slate-400">{svc.detail}</p>
          </div>
        ))}
      </div>
    </div>
  );
};

export const GlobalSettingsModule: React.FC<{
  settings: any[];
  adminFetch: AdminFetchHelper;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ settings, adminFetch, onRefresh, onNotify }) => {
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editVal, setEditVal] = useState('');

  const handleSave = async (setting: any) => {
    let parsed: unknown = editVal;
    if (editVal === 'true') parsed = true;
    else if (editVal === 'false') parsed = false;
    else if (editVal.trim() !== '' && !Number.isNaN(Number(editVal))) parsed = Number(editVal);
    const res = await adminFetch(`/api/admin/settings/${encodeURIComponent(setting.key)}`, {
      method: 'PUT',
      body: JSON.stringify({
        value: parsed,
        category: setting.category,
        description: setting.description,
      }),
    });
    if (res.ok) {
      setEditingKey(null);
      onNotify(`Saved setting ${setting.key} (v${res.data?.setting?.version})`);
      await onRefresh();
    } else {
      onNotify(res.data?.error || 'Setting update rejected by policy.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="border-b border-slate-800 pb-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
          <Settings className="h-5 w-5 text-[#00C2C7]" /> Versioned Global System Configuration
        </h2>
        <p className="text-xs text-slate-400">
          Database-backed append-only configuration versions. Environment secrets, API keys, and live payment enablement cannot be modified from the browser.
        </p>
      </div>
      <div className="overflow-x-auto rounded border border-slate-800 bg-slate-950">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-900/90 text-[11px] uppercase text-slate-400">
            <tr>
              <th className="px-3 py-2.5">Key / Category</th>
              <th className="px-3 py-2.5">Value</th>
              <th className="px-3 py-2.5">Version</th>
              <th className="px-3 py-2.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {settings.map((s) => (
              <tr key={s.key}>
                <td className="px-3 py-2.5">
                  <div className="font-mono text-slate-100">{s.key}</div>
                  <div className="text-[11px] text-slate-500">{s.description}</div>
                </td>
                <td className="px-3 py-2.5 font-mono text-cyan-300">
                  {editingKey === s.key ? (
                    <input
                      value={editVal}
                      onChange={(e) => setEditVal(e.target.value)}
                      className="w-56 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                    />
                  ) : (
                    JSON.stringify(s.value)
                  )}
                </td>
                <td className="px-3 py-2.5 font-mono text-slate-400">v{s.version}</td>
                <td className="px-3 py-2.5 text-right">
                  {editingKey === s.key ? (
                    <div className="inline-flex gap-1.5">
                      <button type="button" onClick={() => void handleSave(s)} className="rounded bg-[#00C2C7] px-2.5 py-1 text-[11px] font-semibold text-slate-950">
                        Save
                      </button>
                      <button type="button" onClick={() => setEditingKey(null)} className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300">
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingKey(s.key);
                        setEditVal(typeof s.value === 'string' ? s.value : JSON.stringify(s.value));
                      }}
                      className="rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 hover:border-[#00C2C7]"
                    >
                      Edit
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const StudioProjectsModule: React.FC<{
  studioProjects: any[];
  adminFetch: AdminFetchHelper;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ studioProjects, adminFetch, onRefresh, onNotify }) => {
  const [title, setTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [productionType, setProductionType] = useState('commercial_video');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await adminFetch('/api/ai/studio/projects', {
      method: 'POST',
      body: JSON.stringify({ title, clientName, productionType }),
    });
    if (res.ok) {
      setTitle('');
      setClientName('');
      onNotify(`Created studio production "${res.data?.project?.title}"`);
      await onRefresh();
    } else {
      onNotify(res.data?.error || 'Studio project creation failed.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="border-b border-slate-800 pb-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
          <Film className="h-5 w-5 text-[#00C2C7]" /> Multimedia Production Studio Pipeline
        </h2>
        <p className="text-xs text-slate-400">
          Optimistic concurrency-protected multimedia productions, AI script generation, and verified storage asset review.
        </p>
      </div>
      <form onSubmit={handleCreate} className="grid grid-cols-1 gap-2 rounded border border-slate-800 bg-slate-900/50 p-4 md:grid-cols-4">
        <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Production Title" className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white" />
        <input required value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="Client / Brand" className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white" />
        <select value={productionType} onChange={(e) => setProductionType(e.target.value)} className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white">
          <option value="commercial_video">Commercial Video</option>
          <option value="brand_film">Brand Film</option>
          <option value="product_launch">Product Launch</option>
          <option value="motion_graphics">Motion Graphics</option>
        </select>
        <button type="submit" className="rounded bg-[#00C2C7] px-3 py-1.5 text-xs font-semibold text-slate-950">
          Create Studio Project
        </button>
      </form>
      <div className="space-y-2">
        {studioProjects.length === 0 ? (
          <div className="rounded border border-slate-800 bg-slate-950 p-6 text-center text-xs text-slate-500">
            No active studio productions yet.
          </div>
        ) : (
          studioProjects.map((sp) => (
            <div key={sp.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950 p-3 text-xs">
              <div>
                <span className="font-mono text-cyan-400">{sp.projectReference}</span> ·{' '}
                <strong className="text-white">{sp.title}</strong> ({sp.clientName})
              </div>
              <div className="font-mono text-slate-300">
                {sp.stage} · v{sp.version ?? 1}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export const ProjectsAndCrmSummaryModule: React.FC<{
  mode: 'crm' | 'projects' | 'analytics';
  crmLeads: any[];
  crmPipelineSummary?: any;
  projects: any[];
  analytics: any;
  aiJobs?: any[];
  modelCapabilities?: any;
  inquiries: any[];
  adminFetch: AdminFetchHelper;
  onAssignProject?: (projectId: string, assignedCoordinator: string, assignedTeam: string) => Promise<void>;
  onUpdateRevision?: (projectId: string, revisionId: string, status: string, teamResponse: string) => Promise<void>;
  onUploadDeliverable?: (projectId: string, title: string, description: string, fileId: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({
  mode,
  crmLeads,
  crmPipelineSummary,
  projects,
  analytics,
  aiJobs = [],
  modelCapabilities,
  inquiries,
  adminFetch,
  onAssignProject,
  onUpdateRevision,
  onUploadDeliverable,
  onRefresh,
  onNotify,
}) => {
  const [leadName, setLeadName] = useState('');
  const [leadEmail, setLeadEmail] = useState('');
  const [leadOrg, setLeadOrg] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [coordinatorName, setCoordinatorName] = useState('Production Lead');
  const [teamName, setTeamName] = useState('Creative Production Unit');
  const [delivTitle, setDelivTitle] = useState('');
  const [delivDesc, setDelivDesc] = useState('');
  const [delivFileId, setDelivFileId] = useState('');
  const [revId, setRevId] = useState('');
  const [revStatus, setRevStatus] = useState('completed');
  const [revResponse, setRevResponse] = useState('');

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await adminFetch('/api/admin/crm/leads', {
      method: 'POST',
      body: JSON.stringify({ fullName: leadName, email: leadEmail, organizationName: leadOrg, source: 'admin_console' }),
    });
    if (res.ok) {
      setLeadName('');
      setLeadEmail('');
      setLeadOrg('');
      onNotify(`Created CRM lead ${res.data?.lead?.leadReference}`);
      await onRefresh();
    } else {
      onNotify(res.data?.error || 'Failed to create CRM lead.');
    }
  };

  if (mode === 'crm') {
    return (
      <div className="space-y-4">
        <div className="border-b border-slate-800 pb-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
            <Briefcase className="h-5 w-5 text-[#00C2C7]" /> CRM, Sales Pipeline & Solution Inquiries
          </h2>
          <p className="text-xs text-slate-400">
            {crmLeads.length} active CRM lead(s) and {inquiries.length} incoming solution inquiry record(s).
            {crmPipelineSummary?.totalPipelineUsdMinor != null
              ? ` Pipeline Value: ${fmtUsdMinor(crmPipelineSummary.totalPipelineUsdMinor)}`
              : ''}
          </p>
        </div>
        <form onSubmit={handleCreateLead} className="grid grid-cols-1 gap-2 rounded border border-slate-800 bg-slate-900/50 p-4 md:grid-cols-4">
          <input required value={leadName} onChange={(e) => setLeadName(e.target.value)} placeholder="Contact Full Name" className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white" />
          <input required type="email" value={leadEmail} onChange={(e) => setLeadEmail(e.target.value)} placeholder="Contact Email" className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white" />
          <input value={leadOrg} onChange={(e) => setLeadOrg(e.target.value)} placeholder="Organization" className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white" />
          <button type="submit" className="rounded bg-[#00C2C7] px-3 py-1.5 text-xs font-semibold text-slate-950">
            Create CRM Lead
          </button>
        </form>
        <div className="overflow-x-auto rounded border border-slate-800 bg-slate-950">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-900/90 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="px-3 py-2">Reference</th>
                <th className="px-3 py-2">Contact / Org</th>
                <th className="px-3 py-2">Stage</th>
                <th className="px-3 py-2">Est. Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {crmLeads.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 py-6 text-center text-slate-500">No CRM leads yet.</td>
                </tr>
              ) : (
                crmLeads.map((l) => (
                  <tr key={l.id}>
                    <td className="px-3 py-2 font-mono text-cyan-400">{l.leadReference}</td>
                    <td className="px-3 py-2 text-slate-200">{l.fullName} · {l.organizationName || l.email}</td>
                    <td className="px-3 py-2 font-mono text-slate-300">{l.stage}</td>
                    <td className="px-3 py-2 tabular-nums text-slate-200">{fmtUsdMinor(l.estimatedValueUsdMinor)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (mode === 'projects') {
    const activeProjectId = selectedProjectId || projects[0]?.id || '';
    return (
      <div className="space-y-4">
        <div className="border-b border-slate-800 pb-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
            <Briefcase className="h-5 w-5 text-[#00C2C7]" /> 10-Stage Client Project Production Delivery
          </h2>
          <p className="text-xs text-slate-400">Active production orders, milestones, coordinator assignments, deliverables, and revisions.</p>
        </div>

        {activeProjectId && (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            {onAssignProject && (
              <div className="space-y-2 rounded border border-slate-800 bg-slate-900/50 p-3 text-xs">
                <div className="font-semibold text-white">Assign Production Team</div>
                <input value={coordinatorName} onChange={(e) => setCoordinatorName(e.target.value)} placeholder="Coordinator" className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white" />
                <input value={teamName} onChange={(e) => setTeamName(e.target.value)} placeholder="Production Team" className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white" />
                <button type="button" onClick={() => void onAssignProject(activeProjectId, coordinatorName, teamName)} className="w-full rounded bg-[#00C2C7] px-3 py-1.5 font-semibold text-slate-950">
                  Save Assignment
                </button>
              </div>
            )}
            {onUploadDeliverable && (
              <div className="space-y-2 rounded border border-slate-800 bg-slate-900/50 p-3 text-xs">
                <div className="font-semibold text-white">Publish Deliverable</div>
                <input value={delivTitle} onChange={(e) => setDelivTitle(e.target.value)} placeholder="Deliverable Title" className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white" />
                <input value={delivFileId} onChange={(e) => setDelivFileId(e.target.value)} placeholder="Verified Attachment File ID" className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white" />
                <input value={delivDesc} onChange={(e) => setDelivDesc(e.target.value)} placeholder="Delivery Notes" className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white" />
                <button type="button" onClick={() => void onUploadDeliverable(activeProjectId, delivTitle, delivDesc, delivFileId)} className="w-full rounded border border-cyan-700 px-3 py-1.5 font-semibold text-cyan-300">
                  Publish Deliverable
                </button>
              </div>
            )}
            {onUpdateRevision && (
              <div className="space-y-2 rounded border border-slate-800 bg-slate-900/50 p-3 text-xs">
                <div className="font-semibold text-white">Resolve Revision Request</div>
                <input value={revId} onChange={(e) => setRevId(e.target.value)} placeholder="Revision ID" className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white" />
                <select value={revStatus} onChange={(e) => setRevStatus(e.target.value)} className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white">
                  <option value="in_review">in_review</option>
                  <option value="in_progress">in_progress</option>
                  <option value="completed">completed</option>
                  <option value="declined">declined</option>
                </select>
                <input value={revResponse} onChange={(e) => setRevResponse(e.target.value)} placeholder="Team Response" className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white" />
                <button type="button" onClick={() => void onUpdateRevision(activeProjectId, revId, revStatus, revResponse)} className="w-full rounded border border-slate-700 px-3 py-1.5 font-semibold text-slate-200">
                  Update Revision
                </button>
              </div>
            )}
          </div>
        )}

        <div className="space-y-2">
          {projects.length === 0 ? (
            <div className="rounded border border-slate-800 bg-slate-950 p-8 text-center text-xs text-slate-500">
              No client production projects have been initiated yet.
            </div>
          ) : (
            projects.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedProjectId(p.id)}
                className={`flex w-full flex-wrap items-center justify-between gap-2 rounded border p-3 text-left text-xs ${
                  activeProjectId === p.id ? 'border-[#00C2C7] bg-slate-900' : 'border-slate-800 bg-slate-950'
                }`}
              >
                <div>
                  <span className="font-mono text-cyan-400">{p.referenceNumber || p.projectReference}</span> ·{' '}
                  <strong className="text-white">{p.title}</strong>{' '}
                  <span className="text-slate-400">({p.assignedCoordinator || 'Unassigned'})</span>
                </div>
                <span className="font-mono text-slate-300">{p.currentStage}</span>
              </button>
            ))
          )}
        </div>
      </div>
    );
  }

  const k = analytics?.kpis || {};
  return (
    <div className="space-y-4">
      <div className="border-b border-slate-800 pb-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
          <BarChart3 className="h-5 w-5 text-[#00C2C7]" /> Executive Analytics & Operational Telemetry
        </h2>
        <p className="text-xs text-slate-400">
          Real database-derived metrics across commerce, clients, inquiries, projects, and AI operations. Zero fabricated baselines.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: 'Total Customers', value: k.totalCustomers ?? 0 },
          { label: 'Total Orders', value: k.totalOrders ?? 0 },
          { label: 'Solution Inquiries', value: k.totalInquiries ?? inquiries.length },
          { label: 'Active Projects', value: k.activeProjects ?? projects.length },
          { label: 'Open Support Tickets', value: k.openTickets ?? 0 },
          { label: 'Pending AI Escalations', value: k.pendingEscalations ?? 0 },
          { label: 'Paid Revenue (USD)', value: fmtUsdMinor(k.paidRevenueUsdMinor) },
          { label: 'Durable AI Jobs', value: aiJobs.length },
        ].map((item) => (
          <div key={item.label} className="rounded border border-slate-800 bg-slate-950 p-4">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">{item.label}</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-white">{item.value}</div>
          </div>
        ))}
      </div>
      {modelCapabilities?.registry && (
        <div className="rounded border border-slate-800 bg-slate-950 p-4 text-xs">
          <div className="mb-2 font-semibold uppercase tracking-wider text-slate-300">
            Centralized Gemini Model Capability Registry ({Array.isArray(modelCapabilities.registry) ? modelCapabilities.registry.length : Object.keys(modelCapabilities.registry).length} entries)
          </div>
          <div className="text-slate-400">
            Verified model catalog wired from <span className="font-mono text-cyan-400">/api/ai/models/capabilities</span>.
          </div>
        </div>
      )}
    </div>
  );
};
