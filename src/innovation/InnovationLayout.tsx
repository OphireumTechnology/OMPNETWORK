import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowUpRight, Menu, Shield, X } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { COMPANY_CONFIG } from '../data/companyConfig';
import { navigateToAppPath } from '../portal/PortalRouter';
import { innovationFetch } from './innovationApi';

export interface InnovationNavLink {
  path: string;
  label: string;
  group: 'Overview & Centers' | 'Programs & Funding' | 'Publications & Action';
}

export const INNOVATION_NAV_LINKS: InnovationNavLink[] = [
  { path: '/innovation', label: 'Network Overview', group: 'Overview & Centers' },
  { path: '/innovation/business-ai', label: 'Business AI Center', group: 'Overview & Centers' },
  { path: '/innovation/research', label: 'Research Lab', group: 'Overview & Centers' },
  { path: '/innovation/academy', label: 'AI Academy', group: 'Overview & Centers' },
  { path: '/innovation/workforce', label: 'AI Workforce Center', group: 'Overview & Centers' },
  { path: '/innovation/community', label: 'Community Development', group: 'Overview & Centers' },
  { path: '/innovation/responsible-ai', label: 'Responsible AI & Security', group: 'Overview & Centers' },
  { path: '/innovation/funding', label: 'Funding Opportunities', group: 'Programs & Funding' },
  { path: '/innovation/partnerships', label: 'Strategic Partnerships', group: 'Programs & Funding' },
  { path: '/innovation/publications', label: 'Research Publications', group: 'Publications & Action' },
  { path: '/innovation/case-studies', label: 'Case Studies', group: 'Publications & Action' },
  { path: '/innovation/impact', label: 'Impact Reports', group: 'Publications & Action' },
  { path: '/innovation/events', label: 'Workshops & Events', group: 'Publications & Action' },
  { path: '/innovation/demos', label: 'AI Demo Center', group: 'Publications & Action' },
  { path: '/innovation/apply', label: 'Program Applications', group: 'Publications & Action' },
];

interface InnovationLayoutProps {
  currentPath: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  statusMeta?: string;
  children: React.ReactNode;
}

export const InnovationLayout: React.FC<InnovationLayoutProps> = ({
  currentPath,
  eyebrow,
  title,
  subtitle,
  statusMeta,
  children,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [featureDisabled, setFeatureDisabled] = useState(false);

  useEffect(() => {
    document.title = `${title} | OPHIREUM AI Innovation Network 2.0`;
  }, [title]);

  useEffect(() => {
    let active = true;
    innovationFetch<{ enabled?: boolean }>('/status').then((res) => {
      if (active && res.ok && res.data && res.data.enabled === false) {
        setFeatureDisabled(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const primaryQuickLinks = [
    { path: '/innovation', label: 'Overview' },
    { path: '/innovation/business-ai', label: 'Business' },
    { path: '/innovation/research', label: 'Research' },
    { path: '/innovation/academy', label: 'Academy' },
    { path: '/innovation/workforce', label: 'Workforce' },
    { path: '/innovation/funding', label: 'Funding' },
    { path: '/innovation/demos', label: 'Demo Center' },
  ];

  const handleGo = (target: string) => {
    setDrawerOpen(false);
    navigateToAppPath(target);
  };

  return (
    <div className="min-h-screen bg-[#0B1220] text-slate-100 flex flex-col selection:bg-[#00C2C7]/20 selection:text-[#00C2C7]">
      <header className="sticky top-0 z-50 bg-[#0B1220]/95 backdrop-blur-md border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-[74px] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => handleGo('/')}
              className="flex items-center gap-2.5 text-left cursor-pointer group min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7] rounded-lg"
            >
              <BrandLogo variant="emblem" size="md" ring="brand" eager decorative />
              <div className="min-w-0">
                <span className="block text-xs sm:text-sm font-bold tracking-wide text-white uppercase group-hover:text-[#00C2C7] transition-colors truncate">
                  OPHIREUM AI INNOVATION NETWORK
                </span>
                <span className="block text-[10px] font-mono text-[#00C2C7] tracking-wider truncate">
                  {COMPANY_CONFIG.name} · VERSION 2.0
                </span>
              </div>
            </button>
          </div>

          <nav aria-label="Innovation primary navigation" className="hidden xl:flex items-center gap-5 text-[13px] font-medium">
            {primaryQuickLinks.map((item) => {
              const active = currentPath === item.path;
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => handleGo(item.path)}
                  className={`py-2 relative whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active ? 'text-[#00C2C7] font-semibold' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {item.label}
                  {active && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#00C2C7]" />}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleGo('/portal/innovation')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-200 hover:text-white bg-[#111827] border border-slate-700 hover:border-[#00C2C7]/60 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
            >
              <Shield className="w-3.5 h-3.5 text-[#00C2C7]" />
              <span>Portal Workspace</span>
            </button>
            <button
              type="button"
              onClick={() => handleGo('/innovation/apply')}
              className="hidden md:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B1220] bg-[#00C2C7] hover:bg-[#00d6dc] rounded-lg cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Apply Now</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setDrawerOpen((v) => !v)}
              className="xl:hidden p-2 rounded-lg bg-[#111827] border border-slate-800 text-slate-300 hover:text-white cursor-pointer"
              aria-label="Toggle Innovation Directory"
              aria-expanded={drawerOpen}
            >
              {drawerOpen ? <X className="w-5 h-5 text-[#00C2C7]" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Full 15-Page Directory Strip on Desktop */}
        <div className="hidden xl:block bg-[#080d18] border-t border-slate-800/80">
          <div className="max-w-7xl mx-auto px-6 py-2 flex items-center justify-between gap-4 text-[11.5px]">
            <div className="flex items-center gap-4 overflow-x-auto">
              {INNOVATION_NAV_LINKS.slice(5).map((item) => {
                const active = currentPath === item.path;
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => handleGo(item.path)}
                    className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active ? 'text-[#00C2C7] font-semibold' : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => handleGo('/')}
              className="inline-flex items-center gap-1 text-slate-400 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>Main Website</span>
            </button>
          </div>
        </div>

        {/* Mobile / Tablet Full 15-Page Drawer */}
        {drawerOpen && (
          <nav
            aria-label="All AI Innovation Network pages"
            className="xl:hidden bg-[#0B1220] border-t border-slate-800 px-5 py-4 max-h-[75vh] overflow-y-auto space-y-4"
          >
            {(['Overview & Centers', 'Programs & Funding', 'Publications & Action'] as const).map((group) => (
              <div key={group} className="space-y-1">
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 px-2 pb-1">{group}</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                  {INNOVATION_NAV_LINKS.filter((l) => l.group === group).map((item) => {
                    const active = currentPath === item.path;
                    return (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => handleGo(item.path)}
                        className={`text-left px-3 py-2 rounded-lg text-xs cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#111827] text-[#00C2C7] font-semibold border border-[#00C2C7]/40'
                            : 'text-slate-300 hover:bg-[#111827] hover:text-white'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <div className="pt-3 border-t border-slate-800 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleGo('/portal/innovation')}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-[#111827] border border-slate-700 rounded-lg cursor-pointer"
              >
                Open Client Portal Workspace
              </button>
              <button
                type="button"
                onClick={() => handleGo('/admin')}
                className="px-3.5 py-2 text-xs font-semibold text-slate-300 bg-[#111827] border border-slate-800 rounded-lg cursor-pointer"
              >
                Admin Console
              </button>
              <button
                type="button"
                onClick={() => handleGo('/')}
                className="px-3.5 py-2 text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
              >
                Return to Main Website
              </button>
            </div>
          </nav>
        )}
      </header>

      {/* Editorial Page Header */}
      <section className="border-b border-slate-800/80 bg-[#0d1526]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-12">
          <p className="text-xs font-mono uppercase tracking-[0.14em] text-[#00C2C7]">{eyebrow}</p>
          <h1 className="mt-2.5 text-3xl sm:text-4xl font-bold tracking-tight text-white max-w-4xl leading-tight">
            {title}
          </h1>
          <p className="mt-3 text-sm sm:text-base text-slate-300 max-w-3xl leading-relaxed">{subtitle}</p>
          {statusMeta && <p className="mt-4 text-xs font-mono text-slate-400">{statusMeta}</p>}
        </div>
      </section>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-10">
        {featureDisabled ? (
          <div className="max-w-2xl mx-auto bg-[#111827] border border-[#D4AF37]/40 rounded-xl p-6 space-y-3 text-sm">
            <div className="flex items-center gap-2 text-[#D4AF37] font-bold">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2>OPHIREUM AI Innovation Network Temporarily Disabled</h2>
            </div>
            <p className="text-slate-300 leading-relaxed">
              The AI Innovation Network module is currently disabled via runtime configuration (
              <span className="font-mono text-slate-200">INNOVATION_NETWORK_ENABLED=false</span>). Core OPHIREUM NETWORK website, Client Portal, and enterprise services remain fully operational.
            </p>
            <button
              type="button"
              onClick={() => handleGo('/')}
              className="px-4 py-2 text-xs font-semibold text-[#0B1220] bg-[#00C2C7] rounded-lg cursor-pointer"
            >
              Return to OPHIREUM NETWORK Home
            </button>
          </div>
        ) : (
          children
        )}
      </main>

      <footer className="bg-[#080d18] border-t border-slate-800 mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 text-xs text-slate-400">
          <div className="space-y-1.5">
            <p className="font-semibold text-white">
              OPHIREUM AI INNOVATION NETWORK 2.0 · {COMPANY_CONFIG.name}
            </p>
            <p>
              DTI Registration No. 7567003 · {COMPANY_CONFIG.address.line1}, {COMPANY_CONFIG.address.zone}
            </p>
            <p className="text-[11px] text-slate-500">
              Funding listings represent prospective opportunities unless formally verified. OPHIREUM AI Academy credentials are OPHIREUM-issued completion certificates distinct from external accredited certifications.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 shrink-0">
            <button type="button" onClick={() => handleGo('/')} className="hover:text-[#00C2C7] cursor-pointer">
              Main Website
            </button>
            <span className="text-slate-700">·</span>
            <button type="button" onClick={() => handleGo('/portal/innovation')} className="hover:text-[#00C2C7] cursor-pointer">
              Client Portal
            </button>
            <span className="text-slate-700">·</span>
            <button type="button" onClick={() => handleGo('/admin')} className="hover:text-[#00C2C7] cursor-pointer">
              Admin Command Center
            </button>
            <span className="text-slate-700">·</span>
            <button type="button" onClick={() => handleGo('/legal/ai-disclosure')} className="hover:text-[#00C2C7] cursor-pointer">
              AI Disclosure
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
