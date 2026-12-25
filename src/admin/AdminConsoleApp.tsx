import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  Bot,
  Briefcase,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Film,
  FolderKanban,
  Globe,
  Landmark,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  Menu,
  Package,
  RefreshCw,
  Search,
  Server,
  Settings,
  Shield,
  Sliders,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { COMPANY_CONFIG } from '../data/companyConfig';
import { apiUrl } from '../lib/apiClient';
import { navigateToAppPath } from '../portal/PortalRouter';
import { AdminInnovationWorkspace } from './AdminInnovationWorkspace';
import { WorkforceCommandCenter } from './WorkforceCommandCenter';
import { PaperclipIntegrationPanel } from './PaperclipIntegrationPanel';
import {
  AppointmentsAdminModule,
  CatalogPimModule,
  WebsiteCmsModule,
} from './modules/CatalogWebsiteModules';
import { CommunicationsCenterModule } from './modules/CommunicationsCenterModule';
import {
  ClientsLifecycleModule,
  FinanceCommandModule,
  GlobalSettingsModule,
  InfrastructureHealthModule,
  ProjectsAndCrmSummaryModule,
  SecurityCenterModule,
  StaffIdentityModule,
  StudioProjectsModule,
} from './modules/FinanceStaffSecurityModules';

export type AdminModuleKey =
  | 'dashboard'
  | 'products'
  | 'services'
  | 'clients'
  | 'crm'
  | 'projects'
  | 'finance'
  | 'ai-workforce'
  | 'paperclip'
  | 'innovation'
  | 'studio'
  | 'website'
  | 'communications'
  | 'appointments'
  | 'staff'
  | 'security'
  | 'infrastructure'
  | 'analytics'
  | 'settings';

interface NavModuleItem {
  key: AdminModuleKey;
  label: string;
  group: 'Overview' | 'Commerce & Clients' | 'AI & Production' | 'Operations & Governance';
  icon: React.ComponentType<{ className?: string }>;
  requiredPermission?: string;
}

const ADMIN_MODULES: NavModuleItem[] = [
  { key: 'dashboard', label: 'Executive Dashboard', group: 'Overview', icon: LayoutDashboard, requiredPermission: 'dashboard.read' },
  { key: 'analytics', label: 'Analytics & Reports', group: 'Overview', icon: BarChart3, requiredPermission: 'analytics.read' },
  { key: 'products', label: 'Products & Packages', group: 'Commerce & Clients', icon: Package, requiredPermission: 'products.read' },
  { key: 'services', label: 'Services & Pricing', group: 'Commerce & Clients', icon: Sliders, requiredPermission: 'products.read' },
  { key: 'clients', label: 'Client Accounts', group: 'Commerce & Clients', icon: Users, requiredPermission: 'customers.read' },
  { key: 'crm', label: 'CRM & Sales Pipeline', group: 'Commerce & Clients', icon: Briefcase, requiredPermission: 'inquiries.read' },
  { key: 'finance', label: 'Financial Command', group: 'Commerce & Clients', icon: Wallet, requiredPermission: 'orders.read' },
  { key: 'projects', label: 'Client Projects', group: 'AI & Production', icon: FolderKanban, requiredPermission: 'projects.read' },
  { key: 'ai-workforce', label: 'AI Workforce (43)', group: 'AI & Production', icon: Bot, requiredPermission: 'ai.read' },
  { key: 'paperclip', label: 'Paperclip AI Integration', group: 'AI & Production', icon: Server, requiredPermission: 'ai.read' },
  { key: 'innovation', label: 'Innovation Network', group: 'AI & Production', icon: Landmark, requiredPermission: 'ai.read' },
  { key: 'studio', label: 'Multimedia Studio', group: 'AI & Production', icon: Film, requiredPermission: 'ai.read' },
  { key: 'website', label: 'Website CMS', group: 'Operations & Governance', icon: Globe, requiredPermission: 'website.content.write' },
  { key: 'communications', label: 'Communications Center', group: 'Operations & Governance', icon: Mail, requiredPermission: 'communications.read' },
  { key: 'appointments', label: 'Appointments', group: 'Operations & Governance', icon: Calendar, requiredPermission: 'appointments.read' },
  { key: 'staff', label: 'Staff & Identity', group: 'Operations & Governance', icon: UserCog, requiredPermission: 'staff.manage' },
  { key: 'security', label: 'Security & Audit', group: 'Operations & Governance', icon: Shield, requiredPermission: 'security.read' },
  { key: 'infrastructure', label: 'Infrastructure Health', group: 'Operations & Governance', icon: Server, requiredPermission: 'infrastructure.read' },
  { key: 'settings', label: 'Global Settings', group: 'Operations & Governance', icon: Settings, requiredPermission: 'config.write' },
];

const MODULE_KEYS = new Set<string>(ADMIN_MODULES.map((m) => m.key));

export type ResolvedAdminRoute =
  | { kind: 'module'; module: AdminModuleKey; path: string }
  | { kind: 'not_found'; rawPath: string };

export function resolveAdminRouteFromPath(pathname: string, hash = ''): ResolvedAdminRoute {
  const hashPath = hash.startsWith('#/') ? hash.slice(1) : '';
  const rawPath = (hashPath || pathname || '/admin').split('?')[0].replace(/\/+$/, '') || '/admin';
  // Public URL shortcut resolves to the same protected module, never a public console.
  if (rawPath === '/paperclip') {
    return { kind: 'module', module: 'paperclip', path: '/admin/paperclip' };
  }
  if (rawPath === '/admin') {
    return { kind: 'module', module: 'dashboard', path: '/admin/dashboard' };
  }
  const match = rawPath.match(/^\/admin\/([a-z0-9-]+)(?:\/.*)?$/i);
  if (match) {
    const candidate = match[1].toLowerCase();
    if (MODULE_KEYS.has(candidate)) {
      return { kind: 'module', module: candidate as AdminModuleKey, path: rawPath };
    }
    return { kind: 'not_found', rawPath };
  }
  return { kind: 'not_found', rawPath };
}

function resolveAdminRouteFromLocation(): ResolvedAdminRoute {
  return resolveAdminRouteFromPath(window.location.pathname, window.location.hash);
}

// Strictly in-memory token (never localStorage or sessionStorage); HttpOnly cookie handles persistence.
let memoryAdminToken = '';

type AuthMode = 'login' | 'forgot' | 'reset' | 'invite';

export const AdminConsoleApp: React.FC = () => {
  const [adminProfile, setAdminProfile] = useState<{
    id: string;
    email: string;
    fullName: string;
    role: string;
    permissions?: string[];
    mfaEnabled?: boolean;
  } | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [resolvedRoute, setResolvedRoute] = useState<ResolvedAdminRoute>(resolveAdminRouteFromLocation);
  const activeModule: AdminModuleKey | null = resolvedRoute.kind === 'module' ? resolvedRoute.module : null;
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');

  // Auth modes & forms
  const [authMode, setAuthMode] = useState<AuthMode>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('invite')) return 'invite';
    if (params.get('reset')) return 'reset';
    return 'login';
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [mfaRequiredPrompt, setMfaRequiredPrompt] = useState(false);
  const [recoveryToken, setRecoveryToken] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('invite') || params.get('reset') || '';
  });
  const [newPassword, setNewPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  // Operational state
  const [syncing, setSyncing] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Data slices
  const [analytics, setAnalytics] = useState<any>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [priceHistory, setPriceHistory] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [crmLeads, setCrmLeads] = useState<any[]>([]);
  const [crmPipelineSummary, setCrmPipelineSummary] = useState<any>(null);
  const [aiJobs, setAiJobs] = useState<any[]>([]);
  const [modelCapabilities, setModelCapabilities] = useState<any>(null);
  const [inquiries, setInquiries] = useState<any[]>([]);
  const [appointments, setAppointments] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [studioProjects, setStudioProjects] = useState<any[]>([]);
  const [studioAdapters, setStudioAdapters] = useState<Record<string, { provider: string; model: string; status: string }> | null>(null);
  const [cmsEntries, setCmsEntries] = useState<any[]>([]);
  const [inboxThreads, setInboxThreads] = useState<any[]>([]);
  const [outboxOverview, setOutboxOverview] = useState<{ summary: any; records: any[] }>({ summary: null, records: [] });
  const [notifications, setNotifications] = useState<any[]>([]);
  const [financeSummary, setFinanceSummary] = useState<any>(null);
  const [staffProfiles, setStaffProfiles] = useState<any[]>([]);
  const [adminAccounts, setAdminAccounts] = useState<any[]>([]);
  const [invitations, setInvitations] = useState<any[]>([]);
  const [bootstrapDisabled, setBootstrapDisabled] = useState(false);
  const [securityOverview, setSecurityOverview] = useState<any>(null);
  const [infrastructureHealth, setInfrastructureHealth] = useState<any>(null);
  const [systemSettings, setSystemSettings] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  const selectModule = useCallback((mod: AdminModuleKey) => {
    const targetPath = mod === 'dashboard' ? '/admin/dashboard' : `/admin/${mod}`;
    setResolvedRoute({ kind: 'module', module: mod, path: targetPath });
    setMobileMenuOpen(false);
    navigateToAppPath(targetPath);
  }, []);

  useEffect(() => {
    const syncRoute = () => setResolvedRoute(resolveAdminRouteFromLocation());
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('opm:routechange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('opm:routechange', syncRoute);
    };
  }, []);

  const adminFetch = useCallback(async (path: string, init: RequestInit = {}) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'OphireumAdminConsole',
      ...((init.headers as Record<string, string>) || {}),
    };
    if (memoryAdminToken) {
      headers.Authorization = `Bearer ${memoryAdminToken}`;
    }
    const response = await fetch(apiUrl(path), {
      ...init,
      credentials: 'include',
      headers,
    });
    const data = await response.json().catch(() => ({}));
    return { ok: response.ok, status: response.status, data };
  }, []);

  const refreshAllData = useCallback(async () => {
    setSyncing(true);
    try {
      const [
        anaRes,
        prodRes,
        histRes,
        custRes,
        crmRes,
        crmSummaryRes,
        aiJobsRes,
        modelCapRes,
        inqRes,
        aptRes,
        ordRes,
        projRes,
        studioRes,
        cmsRes,
        inboxRes,
        outboxRes,
        notifRes,
        finRes,
        staffRes,
        identRes,
        secRes,
        infraRes,
        setRes,
        audRes,
      ] = await Promise.all([
        adminFetch('/api/admin/analytics/overview'),
        adminFetch('/api/admin/products?includeArchived=true'),
        adminFetch('/api/admin/pricing/history'),
        adminFetch('/api/admin/customers'),
        adminFetch('/api/admin/crm/leads'),
        adminFetch('/api/admin/crm/pipeline/summary'),
        adminFetch('/api/ai/jobs'),
        adminFetch('/api/ai/models/capabilities'),
        adminFetch('/api/admin/solution-requests?limit=40'),
        adminFetch('/api/admin/appointments?limit=40'),
        adminFetch('/api/admin/orders'),
        adminFetch('/api/admin/projects'),
        adminFetch('/api/ai/studio/projects'),
        adminFetch('/api/admin/website/content'),
        adminFetch('/api/admin/communications/inbox'),
        adminFetch('/api/admin/outbox?limit=40'),
        adminFetch('/api/admin/notifications'),
        adminFetch('/api/admin/finance/summary'),
        adminFetch('/api/admin/staff'),
        adminFetch('/api/admin/identity/accounts'),
        adminFetch('/api/admin/security/overview'),
        adminFetch('/api/admin/infrastructure/health'),
        adminFetch('/api/admin/settings'),
        adminFetch('/api/admin/audit-logs?limit=50'),
      ]);

      if (anaRes.ok) setAnalytics(anaRes.data);
      if (prodRes.ok) setProducts(prodRes.data.products || []);
      if (histRes.ok) setPriceHistory(histRes.data.history || []);
      if (custRes.ok) setCustomers(custRes.data.records || []);
      if (crmRes.ok) setCrmLeads(crmRes.data.records || []);
      if (crmSummaryRes.ok) setCrmPipelineSummary(crmSummaryRes.data.summary || crmSummaryRes.data);
      if (aiJobsRes.ok) setAiJobs(aiJobsRes.data.jobs || aiJobsRes.data.records || []);
      if (modelCapRes.ok) setModelCapabilities(modelCapRes.data);
      if (inqRes.ok) setInquiries(inqRes.data.inquiries || inqRes.data.records || []);
      if (aptRes.ok) setAppointments(aptRes.data.appointments || aptRes.data.records || []);
      if (ordRes.ok) setOrders(ordRes.data.records || []);
      if (projRes.ok) setProjects(projRes.data.records || []);
      if (studioRes.ok) {
        setStudioProjects(studioRes.data.projects || studioRes.data.records || []);
        if (studioRes.data.adapters) setStudioAdapters(studioRes.data.adapters);
      }
      if (cmsRes.ok) setCmsEntries(cmsRes.data.entries || []);
      if (inboxRes.ok) setInboxThreads(inboxRes.data.threads || []);
      if (outboxRes.ok) setOutboxOverview({ summary: outboxRes.data.summary, records: outboxRes.data.records || [] });
      if (notifRes.ok) setNotifications(notifRes.data.notifications || []);
      if (finRes.ok) setFinanceSummary(finRes.data);
      if (staffRes.ok) setStaffProfiles(staffRes.data.staff || []);
      if (identRes.ok) {
        setAdminAccounts(identRes.data.accounts || []);
        setInvitations(identRes.data.invitations || []);
        setBootstrapDisabled(Boolean(identRes.data.bootstrapDisabled));
      }
      if (secRes.ok) setSecurityOverview(secRes.data);
      if (infraRes.ok) setInfrastructureHealth(infraRes.data);
      if (setRes.ok) setSystemSettings(setRes.data.settings || []);
      if (audRes.ok) setAuditLogs(audRes.data.records || audRes.data.logs || []);
    } finally {
      setSyncing(false);
    }
  }, [adminFetch]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await adminFetch('/api/admin/auth/me');
        if (active && res.ok && res.data?.admin) {
          setAdminProfile(res.data.admin);
          setBootstrapDisabled(Boolean(res.data.bootstrapDisabled));
          await refreshAllData();
        }
      } finally {
        if (active) setCheckingSession(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [adminFetch, refreshAllData]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoggingIn(true);
    setAuthError(null);
    setAuthSuccess(null);
    try {
      const res = await fetch(apiUrl('/api/admin/auth/login'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'OphireumAdminConsole' },
        // Exact password semantics: do not trim password!
        body: JSON.stringify({
          email: email.trim(),
          password,
          ...(totpCode.trim() ? { totpCode: totpCode.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data?.mfaRequired || data?.code === 'MFA_REQUIRED') {
          setMfaRequiredPrompt(true);
        }
        setAuthError(data?.error || 'Authentication failed.');
        return;
      }
      if (data.token) memoryAdminToken = data.token;
      const me = await adminFetch('/api/admin/auth/me');
      setAdminProfile(me.ok ? me.data.admin : data.admin);
      setPassword('');
      setTotpCode('');
      setMfaRequiredPrompt(false);
      await refreshAllData();
    } catch {
      setAuthError('Unable to reach the Ophireum API Gateway.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSuccess(null);
    const res = await fetch(apiUrl('/api/admin/auth/forgot-password'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim() }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setAuthSuccess(data.message || 'Recovery instructions queued.');
      if (data.devResetToken) setRecoveryToken(data.devResetToken);
    } else {
      setAuthError(data.error || 'Could not process recovery request.');
    }
  };

  const handleCompleteResetOrInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSuccess(null);
    const endpoint = authMode === 'invite' ? '/api/admin/auth/accept-invite' : '/api/admin/auth/reset-password';
    const payload =
      authMode === 'invite'
        ? { token: recoveryToken.trim(), password: newPassword }
        : { token: recoveryToken.trim(), newPassword };
    const res = await fetch(apiUrl(endpoint), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setAuthSuccess(
        authMode === 'invite'
          ? 'Administrator account activated. You may now sign in.'
          : data.message || 'Password updated. Please sign in.'
      );
      setNewPassword('');
      setRecoveryToken('');
      setAuthMode('login');
    } else {
      setAuthError(data.error || 'Token verification failed.');
    }
  };

  const handleLogout = async () => {
    await adminFetch('/api/admin/auth/logout', { method: 'POST' }).catch(() => undefined);
    memoryAdminToken = '';
    setAdminProfile(null);
    setStatusBanner(null);
  };

  const handleMarkNotificationRead = async (id: string) => {
    await adminFetch(`/api/admin/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, readAt: new Date().toISOString() } : n)));
  };

  const unreadCount = useMemo(() => notifications.filter((n) => !n.readAt).length, [notifications]);
  const currentModuleMeta = useMemo(
    () => ADMIN_MODULES.find((m) => m.key === activeModule) || ADMIN_MODULES[0],
    [activeModule]
  );

  const filteredSearchModules = useMemo(() => {
    if (!globalSearch.trim()) return [];
    const q = globalSearch.toLowerCase();
    return ADMIN_MODULES.filter((m) => m.label.toLowerCase().includes(q) || m.key.includes(q));
  }, [globalSearch]);

  if (checkingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B111E] text-slate-200">
        <div className="flex items-center gap-3 text-sm">
          <RefreshCw className="h-4 w-4 animate-spin text-[#00C2C7]" />
          Verifying administrator session...
        </div>
      </div>
    );
  }

  if (!adminProfile) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#0B111E] px-4 py-12 text-[#F3F4F6]">
        <div className="w-full max-w-md rounded-lg border border-slate-800 bg-[#111827] p-8">
          <div className="mb-6 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <BrandLogo className="h-9 w-9" />
              <div>
                <div className="text-xs font-semibold tracking-widest text-[#00C2C7]">OPHIREUM NETWORK</div>
                <h1 className="text-base font-semibold text-white">Enterprise Command Center</h1>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigateToAppPath('/')}
              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Public Site
            </button>
          </div>

          {resolvedRoute.kind === 'module' && resolvedRoute.module !== 'dashboard' && (
            <div className="mb-4 rounded border border-cyan-900/60 bg-cyan-950/40 px-3 py-2 text-xs text-cyan-200">
              Sign in to continue directly to <strong className="font-mono text-white">{resolvedRoute.path}</strong>
            </div>
          )}

          {authError && (
            <div role="alert" className="mb-4 rounded border border-rose-800/80 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
              {authError}
            </div>
          )}
          {authSuccess && (
            <div role="status" className="mb-4 rounded border border-emerald-800/80 bg-emerald-950/60 px-3 py-2 text-xs text-emerald-200">
              {authSuccess}
            </div>
          )}

          {authMode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="admin-email" className="mb-1 block text-xs font-medium text-slate-300">
                  Administrator Email
                </label>
                <input
                  id="admin-email"
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@ophireummultimedia.com"
                  className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-[#00C2C7] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="admin-password" className="mb-1 block text-xs font-medium text-slate-300">
                  Password
                </label>
                <input
                  id="admin-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-[#00C2C7] focus:outline-none"
                />
              </div>
              {mfaRequiredPrompt && (
                <div>
                  <label htmlFor="admin-totp" className="mb-1 block text-xs font-medium text-[#00C2C7]">
                    6-Digit Authenticator Code (MFA)
                  </label>
                  <input
                    id="admin-totp"
                    type="text"
                    inputMode="numeric"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="000000"
                    className="w-full rounded border border-[#00C2C7] bg-slate-950 px-3 py-2 font-mono text-sm tracking-widest text-white"
                  />
                </div>
              )}
              <button
                type="submit"
                disabled={loggingIn}
                className="flex w-full items-center justify-center gap-2 rounded bg-[#00C2C7] px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-[#00d6db] disabled:opacity-60"
              >
                <Lock className="h-4 w-4" /> {loggingIn ? 'Authenticating...' : 'Sign In to Command Center'}
              </button>
              <div className="flex items-center justify-between pt-2 text-xs text-slate-400">
                <button type="button" onClick={() => setAuthMode('forgot')} className="hover:text-[#00C2C7]">
                  Forgot password?
                </button>
                <button type="button" onClick={() => setAuthMode('invite')} className="hover:text-[#00C2C7]">
                  Activate invitation
                </button>
              </div>
            </form>
          )}

          {authMode === 'forgot' && (
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <p className="text-xs text-slate-400">
                Enter your administrator email to request a single-use password recovery token.
              </p>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@ophireummultimedia.com"
                className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
              <button type="submit" className="w-full rounded bg-[#00C2C7] px-4 py-2 text-sm font-semibold text-slate-950">
                Send Recovery Instructions
              </button>
              <div className="flex justify-between text-xs text-slate-400">
                <button type="button" onClick={() => setAuthMode('login')} className="hover:text-white">
                  Back to Sign In
                </button>
                <button type="button" onClick={() => setAuthMode('reset')} className="hover:text-[#00C2C7]">
                  Have a reset token?
                </button>
              </div>
            </form>
          )}

          {(authMode === 'reset' || authMode === 'invite') && (
            <form onSubmit={handleCompleteResetOrInvite} className="space-y-4">
              <p className="text-xs text-slate-400">
                {authMode === 'invite'
                  ? 'Activate your invited administrator account by pasting your single-use invitation token and choosing a strong password (12+ characters).'
                  : 'Complete administrator password recovery using your single-use recovery token (12+ character password).'}
              </p>
              <input
                required
                value={recoveryToken}
                onChange={(e) => setRecoveryToken(e.target.value)}
                placeholder={authMode === 'invite' ? 'Invitation token' : 'Password reset token'}
                className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
              />
              <input
                type="password"
                required
                minLength={12}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New strong password (12+ chars)"
                className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
              <button type="submit" className="w-full rounded bg-[#00C2C7] px-4 py-2 text-sm font-semibold text-slate-950">
                {authMode === 'invite' ? 'Activate Administrator Account' : 'Set New Password'}
              </button>
              <button type="button" onClick={() => setAuthMode('login')} className="text-xs text-slate-400 hover:text-white">
                Back to Sign In
              </button>
            </form>
          )}
        </div>
        <p className="mt-6 text-xs text-slate-500">{COMPANY_CONFIG.name} · Authorized Personnel Only</p>
      </div>
    );
  }

  const sidebarGroups: Array<NavModuleItem['group']> = [
    'Overview',
    'Commerce & Clients',
    'AI & Production',
    'Operations & Governance',
  ];

  const kpis = analytics?.kpis || {};
  const finSum = financeSummary?.summary || {};

  return (
    <div className="flex min-h-screen bg-[#0B111E] text-[#F3F4F6]">
      {/* Desktop & Mobile Sidebar */}
      <aside
        aria-label="Administrator Command Center Navigation"
        className={`fixed inset-y-0 left-0 z-40 flex flex-col border-r border-slate-800 bg-[#111827] transition-all lg:static ${
          sidebarCollapsed ? 'w-16' : 'w-64'
        } ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        <div className="flex h-14 items-center justify-between border-b border-slate-800 px-3">
          <button
            type="button"
            onClick={() => selectModule('dashboard')}
            className="flex items-center gap-2.5 overflow-hidden text-left"
          >
            <BrandLogo className="h-7 w-7 shrink-0" />
            {!sidebarCollapsed && (
              <div className="truncate">
                <div className="text-[11px] font-semibold tracking-wider text-[#00C2C7]">OPHIREUM</div>
                <div className="truncate text-xs font-medium text-white">Command Center</div>
              </div>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:inline-flex"
          >
            {sidebarCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation"
            className="rounded p-1 text-slate-400 hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto px-2 py-3">
          {sidebarGroups.map((group) => (
            <div key={group}>
              {!sidebarCollapsed && (
                <div className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                  {group}
                </div>
              )}
              <div className="space-y-0.5">
                {ADMIN_MODULES.filter((m) => m.group === group).map((mod) => {
                  const Icon = mod.icon;
                  const active = activeModule === mod.key;
                  return (
                    <button
                      key={mod.key}
                      type="button"
                      onClick={() => selectModule(mod.key)}
                      title={mod.label}
                      className={`flex w-full items-center gap-2.5 rounded px-2.5 py-2 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[#00C2C7]/15 text-[#00C2C7]'
                          : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {!sidebarCollapsed && <span className="truncate">{mod.label}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-slate-800 p-2">
          <button
            type="button"
            onClick={() => navigateToAppPath('/')}
            className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-xs text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>Return to Public Site</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-800 bg-[#111827]/95 px-4 backdrop-blur">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="rounded border border-slate-700 p-1.5 text-slate-300 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="text-xs text-slate-400">
              <span>Command Center</span>
              <span className="mx-1.5 text-slate-600">/</span>
              <span className="font-medium text-white">
                {resolvedRoute.kind === 'not_found' ? 'Route Not Found' : currentModuleMeta.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative hidden md:block">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
              <input
                type="search"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Jump to module..."
                className="w-52 rounded border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-[#00C2C7] focus:outline-none"
              />
              {filteredSearchModules.length > 0 && (
                <div className="absolute right-0 top-9 z-50 w-56 rounded border border-slate-700 bg-slate-950 p-1 shadow-xl">
                  {filteredSearchModules.slice(0, 6).map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => {
                        selectModule(m.key);
                        setGlobalSearch('');
                      }}
                      className="block w-full rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800"
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void refreshAllData()}
              disabled={syncing}
              title="Refresh data"
              className="rounded border border-slate-700 p-1.5 text-slate-300 hover:border-[#00C2C7] hover:text-white"
            >
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin text-[#00C2C7]' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => setNotifDrawerOpen((o) => !o)}
              aria-label="Notifications"
              className="relative rounded border border-slate-700 p-1.5 text-slate-300 hover:border-[#00C2C7] hover:text-white"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 rounded bg-[#00C2C7] px-1 font-mono text-[10px] font-bold text-slate-950 tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            <div className="hidden border-l border-slate-800 pl-3 text-right sm:block">
              <div className="text-xs font-medium text-white">{adminProfile.fullName || adminProfile.email}</div>
              <div className="font-mono text-[10px] uppercase text-[#00C2C7]">{adminProfile.role}</div>
            </div>

            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Sign out"
              className="rounded border border-slate-700 p-1.5 text-slate-300 hover:border-rose-500 hover:text-rose-300"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        {statusBanner && (
          <div className="flex items-center justify-between border-b border-cyan-900/60 bg-cyan-950/40 px-4 py-2 text-xs text-cyan-200">
            <span>{statusBanner}</span>
            <button type="button" onClick={() => setStatusBanner(null)} className="text-cyan-400 hover:text-white">
              Dismiss
            </button>
          </div>
        )}

        {notifDrawerOpen && (
          <div className="border-b border-slate-800 bg-slate-950 px-4 py-3">
            <div className="mb-2 flex items-center justify-between text-xs font-semibold text-white">
              <span>Administrator Notification Center ({unreadCount} unread)</span>
              <button type="button" onClick={() => setNotifDrawerOpen(false)} className="text-slate-400 hover:text-white">
                Close
              </button>
            </div>
            {notifications.length === 0 ? (
              <p className="text-xs text-slate-500">No administrator notifications recorded.</p>
            ) : (
              <div className="max-h-48 space-y-1.5 overflow-y-auto text-xs">
                {notifications.slice(0, 12).map((n) => (
                  <div key={n.id} className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-900/60 px-3 py-2">
                    <div>
                      <span className="font-semibold text-white">{n.title}</span> —{' '}
                      <span className="text-slate-400">{n.message}</span>
                    </div>
                    {!n.readAt && (
                      <button
                        type="button"
                        onClick={() => void handleMarkNotificationRead(n.id)}
                        className="shrink-0 text-[11px] text-[#00C2C7] hover:underline"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <main className="flex-1 p-4 md:p-6">
          {resolvedRoute.kind === 'not_found' ? (
            <div className="mx-auto max-w-lg rounded-xl border border-slate-800 bg-[#111827] p-8 text-center">
              <div className="font-mono text-xs font-semibold uppercase tracking-widest text-[#00C2C7]">404 · Not Found</div>
              <h1 className="mt-2 text-lg font-bold text-white">Administrative Module Not Found</h1>
              <p className="mt-2 text-xs text-slate-400">
                The route <span className="font-mono text-slate-200">{resolvedRoute.rawPath}</span> does not match any registered OPHIREUM Command Center module.
              </p>
              <div className="mt-6 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => selectModule('dashboard')}
                  className="rounded-lg bg-[#00C2C7] px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-[#00aeb3]"
                >
                  Open Executive Dashboard
                </button>
                <button
                  type="button"
                  onClick={() => selectModule('communications')}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                >
                  Open Communications Center
                </button>
              </div>
            </div>
          ) : (() => {
            const hasModulePermission =
              adminProfile.role === 'super_admin' ||
              !currentModuleMeta.requiredPermission ||
              !Array.isArray(adminProfile.permissions) ||
              adminProfile.permissions.includes(currentModuleMeta.requiredPermission);

            if (!hasModulePermission) {
              return (
                <div className="mx-auto max-w-lg rounded-xl border border-rose-900/60 bg-[#111827] p-8 text-center">
                  <div className="font-mono text-xs font-semibold uppercase tracking-widest text-rose-400">403 · Access Denied</div>
                  <h1 className="mt-2 text-lg font-bold text-white">Insufficient Administrative Privileges</h1>
                  <p className="mt-2 text-xs text-slate-400">
                    Your role (<span className="font-mono text-slate-200">{adminProfile.role}</span>) does not hold permission{' '}
                    <span className="font-mono text-slate-200">{currentModuleMeta.requiredPermission}</span> required for{' '}
                    <strong className="text-white">{currentModuleMeta.label}</strong>.
                  </p>
                  <button
                    type="button"
                    onClick={() => selectModule('dashboard')}
                    className="mt-6 rounded-lg bg-[#00C2C7] px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-[#00aeb3]"
                  >
                    Return to Executive Dashboard
                  </button>
                </div>
              );
            }
            return null;
          })()}

          {resolvedRoute.kind === 'module' &&
            (adminProfile.role === 'super_admin' ||
              !currentModuleMeta.requiredPermission ||
              !Array.isArray(adminProfile.permissions) ||
              adminProfile.permissions.includes(currentModuleMeta.requiredPermission)) && (
            <>
          {activeModule === 'dashboard' && (
            <div className="space-y-6">
              <div className="border-b border-slate-800 pb-4">
                <h1 className="text-xl font-semibold text-white">Executive Operations Overview</h1>
                <p className="text-xs text-slate-400">
                  Unified command view across 18 enterprise modules — catalog, clients, CRM, production, finance, 43 AI agents, website CMS, and infrastructure.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                  { label: 'Published Offerings', value: products.filter((p) => p.isPublished && !p.archivedAt).length, mod: 'products' as AdminModuleKey },
                  { label: 'Client Accounts', value: customers.length, mod: 'clients' as AdminModuleKey },
                  { label: 'CRM Leads / Inquiries', value: `${crmLeads.length} / ${inquiries.length}`, mod: 'crm' as AdminModuleKey },
                  { label: 'Active Projects', value: projects.length, mod: 'projects' as AdminModuleKey },
                  { label: 'Corporate Inbox Threads', value: inboxThreads.length, mod: 'communications' as AdminModuleKey },
                  { label: 'Active Admin Sessions', value: securityOverview?.summary?.activeSessionCount ?? 1, mod: 'security' as AdminModuleKey },
                  { label: 'Open Quotations', value: finSum.totalQuotations ?? 0, mod: 'finance' as AdminModuleKey },
                  { label: 'Open Support Tickets', value: kpis.openTickets ?? 0, mod: 'analytics' as AdminModuleKey },
                ].map((metric) => (
                  <button
                    key={metric.label}
                    type="button"
                    onClick={() => selectModule(metric.mod)}
                    className="rounded border border-slate-800 bg-slate-950 p-4 text-left transition-colors hover:border-[#00C2C7]/60"
                  >
                    <div className="text-[11px] uppercase tracking-wider text-slate-400">{metric.label}</div>
                    <div className="mt-1.5 text-2xl font-semibold tabular-nums text-white">{metric.value}</div>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded border border-slate-800 bg-slate-950 p-4">
                  <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-300">
                    System & Integration Readiness
                  </div>
                  <div className="space-y-2 text-xs">
                    {(infrastructureHealth?.services || []).map((svc: any) => (
                      <div key={svc.id} className="flex items-center justify-between border-b border-slate-800/70 pb-1.5">
                        <span className="text-slate-200">{svc.name}</span>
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
                    ))}
                  </div>
                </div>

                <div className="rounded border border-slate-800 bg-slate-950 p-4">
                  <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Quick Command Actions
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {[
                      { label: 'Manage Catalog & Pricing', mod: 'products' as AdminModuleKey },
                      { label: 'Review Client Accounts', mod: 'clients' as AdminModuleKey },
                      { label: 'Open 43-Agent AI Center', mod: 'ai-workforce' as AdminModuleKey },
                      { label: 'Edit Website CMS', mod: 'website' as AdminModuleKey },
                      { label: 'Open Corporate Inbox', mod: 'communications' as AdminModuleKey },
                      { label: 'Audit & Active Sessions', mod: 'security' as AdminModuleKey },
                    ].map((action) => (
                      <button
                        key={action.label}
                        type="button"
                        onClick={() => selectModule(action.mod)}
                        className="rounded border border-slate-800 bg-slate-900/70 px-3 py-2.5 text-left text-slate-200 hover:border-[#00C2C7] hover:text-white"
                      >
                        {action.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {(activeModule === 'products' || activeModule === 'services') && (
            <CatalogPimModule
              mode={activeModule}
              products={products}
              priceHistory={priceHistory}
              adminFetch={adminFetch}
              onRefresh={refreshAllData}
              onNotify={setStatusBanner}
            />
          )}

          {activeModule === 'clients' && (
            <ClientsLifecycleModule
              customers={customers}
              adminFetch={adminFetch}
              onRefresh={refreshAllData}
              onNotify={setStatusBanner}
            />
          )}

          {(activeModule === 'crm' || activeModule === 'projects' || activeModule === 'analytics') && (
            <ProjectsAndCrmSummaryModule
              mode={activeModule}
              crmLeads={crmLeads}
              crmPipelineSummary={crmPipelineSummary}
              projects={projects}
              analytics={analytics}
              aiJobs={aiJobs}
              modelCapabilities={modelCapabilities}
              inquiries={inquiries}
              adminFetch={adminFetch}
              onAssignProject={async (projectId, assignedCoordinator, assignedTeam) => {
                const res = await adminFetch(`/api/admin/projects/${encodeURIComponent(projectId)}/assignment`, {
                  method: 'PATCH',
                  body: JSON.stringify({ assignedCoordinator, assignedTeam }),
                });
                if (res.ok) {
                  setStatusBanner(`Assigned project ${projectId} to ${assignedCoordinator} (${assignedTeam})`);
                  await refreshAllData();
                } else {
                  setStatusBanner(res.data?.error || 'Failed to update project assignment.');
                }
              }}
              onUpdateRevision={async (projectId, revisionId, status, teamResponse) => {
                const res = await adminFetch(
                  `/api/admin/projects/${encodeURIComponent(projectId)}/revisions/${encodeURIComponent(revisionId)}`,
                  {
                    method: 'PATCH',
                    body: JSON.stringify({ status, teamResponse }),
                  }
                );
                if (res.ok) {
                  setStatusBanner(`Updated revision ${revisionId} to ${status}`);
                  await refreshAllData();
                } else {
                  setStatusBanner(res.data?.error || 'Failed to update project revision.');
                }
              }}
              onUploadDeliverable={async (projectId, title, description, fileId) => {
                const res = await adminFetch(`/api/admin/projects/${encodeURIComponent(projectId)}/deliverables`, {
                  method: 'POST',
                  body: JSON.stringify({ title, description, fileId }),
                });
                if (res.ok) {
                  setStatusBanner(`Published deliverable "${title}" on project ${projectId}`);
                  await refreshAllData();
                } else {
                  setStatusBanner(res.data?.error || 'Failed to create deliverable.');
                }
              }}
              onRefresh={refreshAllData}
              onNotify={setStatusBanner}
            />
          )}

          {activeModule === 'finance' && (
            <FinanceCommandModule
              financeSummary={financeSummary}
              orders={orders}
              adminFetch={adminFetch}
              apiBaseUrl={apiUrl}
              onRefresh={refreshAllData}
              onNotify={setStatusBanner}
            />
          )}

          {activeModule === 'ai-workforce' && (
            <WorkforceCommandCenter
              adminFetch={adminFetch}
              adminEmail={adminProfile.email}
              onBanner={setStatusBanner}
            />
          )}

          {activeModule === 'paperclip' && <PaperclipIntegrationPanel adminFetch={adminFetch} />}

          {activeModule === 'innovation' && (
            <AdminInnovationWorkspace adminFetch={adminFetch} onBanner={setStatusBanner} />
          )}

          {activeModule === 'studio' && (
            <StudioProjectsModule
              studioProjects={studioProjects}
              studioAdapters={studioAdapters}
              adminFetch={adminFetch}
              onRefresh={refreshAllData}
              onNotify={setStatusBanner}
            />
          )}

          {activeModule === 'website' && (
            <WebsiteCmsModule
              entries={cmsEntries}
              adminFetch={adminFetch}
              onRefresh={refreshAllData}
              onNotify={setStatusBanner}
            />
          )}

          {activeModule === 'communications' && (
            <CommunicationsCenterModule
              adminFetch={adminFetch}
              adminProfile={adminProfile}
              outboxOverview={outboxOverview}
              onRetryOutbox={async (outboxId) => {
                const res = await adminFetch(`/api/admin/outbox/${encodeURIComponent(outboxId)}/retry`, {
                  method: 'POST',
                });
                if (res.ok) {
                  setStatusBanner(`Requeued outbox message ${outboxId}`);
                  await refreshAllData();
                } else {
                  setStatusBanner(res.data?.error || 'Outbox retry failed.');
                }
              }}
              onNotify={setStatusBanner}
            />
          )}

          {activeModule === 'appointments' && (
            <AppointmentsAdminModule
              appointments={appointments}
              adminFetch={adminFetch}
              onRefresh={refreshAllData}
              onNotify={setStatusBanner}
            />
          )}

          {activeModule === 'staff' && (
            <StaffIdentityModule
              staff={staffProfiles}
              adminAccounts={adminAccounts}
              invitations={invitations}
              bootstrapDisabled={bootstrapDisabled}
              adminFetch={adminFetch}
              onRefresh={refreshAllData}
              onNotify={setStatusBanner}
            />
          )}

          {activeModule === 'security' && (
            <SecurityCenterModule
              securityOverview={securityOverview}
              auditLogs={auditLogs}
              adminFetch={adminFetch}
              onRefresh={refreshAllData}
              onNotify={setStatusBanner}
            />
          )}

          {activeModule === 'infrastructure' && <InfrastructureHealthModule healthData={infrastructureHealth} />}

          {activeModule === 'settings' && (
            <GlobalSettingsModule
              settings={systemSettings}
              adminFetch={adminFetch}
              onRefresh={refreshAllData}
              onNotify={setStatusBanner}
            />
          )}
            </>
          )}
        </main>
      </div>
    </div>
  );
};

export default AdminConsoleApp;
