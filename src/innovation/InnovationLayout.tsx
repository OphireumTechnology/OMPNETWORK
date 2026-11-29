import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowUpRight, Menu, Shield, X } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { COMPANY_CONFIG } from '../data/companyConfig';
import { navigateToAppPath } from '../portal/PortalRouter';
import { innovationFetch } from './innovationApi';
import { CorporateInfoBar } from '../components/navigation/CorporateInfoBar';
import {
  MobileDrawerAction,
  MobileNavigationDrawer,
} from '../components/navigation/MobileNavigationDrawer';
import { DropdownOpenMode, NavigationDropdown } from '../components/navigation/NavigationDropdown';
import {
  INNOVATION_WEBSITE_NAV,
  isPrimaryNavItemActive,
  NavigationDestination,
  normalizeInnovationPath,
} from '../components/navigation/navigationConfig';

export interface InnovationNavLink {
  path: string;
  label: string;
  group: 'Overview & Centers' | 'Programs & Funding' | 'Publications & Action';
}

/** Preserved directory export for backward compatibility with pages & tests */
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
  const [dropdownState, setDropdownState] = useState<{ id: string | null; mode: DropdownOpenMode }>({
    id: null,
    mode: null,
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [featureDisabled, setFeatureDisabled] = useState(false);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);

  const normalizedPath = normalizeInnovationPath(currentPath);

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

  // Dismiss open dropdowns on route change or viewport collapse below desktop breakpoint
  useEffect(() => {
    setDropdownState({ id: null, mode: null });
    setDrawerOpen(false);
  }, [normalizedPath]);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < 1024) {
        setDropdownState({ id: null, mode: null });
      } else {
        setDrawerOpen(false);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleDropdownChange = (itemId: string, nextOpen: boolean, mode?: 'hover' | 'pinned') => {
    setDropdownState((current) => {
      if (!nextOpen) {
        return current.id === itemId ? { id: null, mode: null } : current;
      }
      const nextMode = mode ?? 'pinned';
      if (nextMode === 'hover' && current.mode === 'pinned' && current.id && current.id !== itemId) {
        return current;
      }
      return { id: itemId, mode: nextMode };
    });
  };

  const handleGo = (target: string) => {
    setDropdownState({ id: null, mode: null });
    setDrawerOpen(false);
    navigateToAppPath(target);
  };

  const handleSelectDestination = (dest: NavigationDestination) => {
    handleGo(dest.target);
  };

  const handleLinkClick = (event: React.MouseEvent<HTMLAnchorElement>, target: string) => {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) {
      event.preventDefault();
      handleGo(target);
    }
  };

  const mobileActions: MobileDrawerAction[] = [
    {
      id: 'inn-mobile-portal',
      label: 'Portal Workspace',
      variant: 'secondary',
      icon: 'shield',
      onClick: () => handleGo('/portal/innovation'),
    },
    {
      id: 'inn-mobile-apply',
      label: 'Apply Now',
      variant: 'primary',
      icon: 'arrow-up-right',
      onClick: () => handleGo('/innovation/apply'),
    },
    {
      id: 'inn-mobile-main-website',
      label: 'Return to Main Website',
      variant: 'subtle',
      icon: 'arrow-left',
      onClick: () => handleGo('/'),
    },
  ];

  return (
    <div className="min-h-screen bg-[#0B1220] text-slate-100 flex flex-col selection:bg-[#00C2C7]/20 selection:text-[#00C2C7]">
      <header
        data-testid="innovation-header"
        className="sticky top-0 z-50 w-full bg-[#0B1220]/95 backdrop-blur-md border-b border-slate-800 shadow-lg"
      >
        {/* Region 1: Utility & Corporate Info Bar with dedicated non-overlapping Main Website return link */}
        <CorporateInfoBar variant="innovation" onReturnToMainWebsite={() => handleGo('/')} />

        {/* Regions 2, 3, 4: Zero-Overflow Content-Aware Grid (No horizontal scrolling secondary strip) */}
        <div className="max-w-[1440px] min-[1600px]:max-w-[1760px] mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] min-[1680px]:grid-cols-[auto_1fr_auto] items-center gap-x-4 min-[1680px]:gap-x-5">
            {/* Region 2: Innovation Brand Identity */}
            <div className="col-start-1 row-start-1 min-w-0 py-2.5 lg:py-3">
              <a
                href="/innovation"
                data-testid="innovation-brand-link"
                onClick={(event) => handleLinkClick(event, '/innovation')}
                className="inline-flex items-center gap-2.5 sm:gap-3 text-left max-w-full min-w-0 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7] rounded-lg"
              >
                <BrandLogo
                  variant="emblem"
                  size="md"
                  ring="brand"
                  eager
                  decorative
                  className="shrink-0 w-9 h-9 sm:w-11 sm:h-11 lg:w-11 lg:h-11 [&>div]:w-full [&>div]:h-full"
                />
                <div className="min-w-0">
                  <span className="block text-[12px] min-[390px]:text-[13px] sm:text-[14.5px] font-bold tracking-wide text-white uppercase group-hover:text-[#00C2C7] transition-colors leading-tight break-words sm:whitespace-nowrap">
                    OPHIREUM AI INNOVATION NETWORK
                  </span>
                  <span className="block text-[9.5px] sm:text-[10.5px] font-mono text-[#00C2C7] tracking-wider truncate mt-0.5">
                    {COMPANY_CONFIG.name}
                  </span>
                </div>
              </a>
            </div>

            {/* Region 3: Consolidated 5-Category Primary Navigation (Row 2 on 1024px-1679px; Row 1 on 1680px+) */}
            <nav
              aria-label="Innovation primary navigation"
              data-testid="innovation-primary-nav"
              className="hidden lg:flex items-center justify-center gap-2 xl:gap-5 min-[1680px]:gap-2.5 col-span-2 row-start-2 min-[1680px]:col-span-1 min-[1680px]:col-start-2 min-[1680px]:row-start-1 py-1.5 min-[1680px]:py-0 border-t border-slate-800/80 min-[1680px]:border-t-0 min-w-0"
            >
              {INNOVATION_WEBSITE_NAV.map((item) => {
                if (item.kind === 'link' && item.target) {
                  const isActive = isPrimaryNavItemActive(item, { currentPath: normalizedPath });
                  return (
                    <a
                      key={item.id}
                      href={item.href || item.target}
                      data-testid={`nav-link-${item.id}`}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={(event) => handleLinkClick(event, item.target!)}
                      className={`inline-flex items-center min-h-[40px] px-2.5 py-2 text-[13.5px] font-medium rounded-md transition-colors duration-150 whitespace-nowrap relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7] ${
                        isActive ? 'text-[#00C2C7] font-semibold' : 'text-slate-200 hover:text-white'
                      }`}
                    >
                      <span>{item.label}</span>
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute bottom-0.5 left-2.5 right-2.5 h-[2px] bg-[#00C2C7] rounded-full"
                        />
                      )}
                    </a>
                  );
                }

                return (
                  <NavigationDropdown
                    key={item.id}
                    item={item}
                    isOpen={dropdownState.id === item.id}
                    openMode={dropdownState.id === item.id ? dropdownState.mode : null}
                    onOpenChange={(nextOpen, mode) => handleDropdownChange(item.id, nextOpen, mode)}
                    onSelectDestination={handleSelectDestination}
                    currentPath={normalizedPath}
                  />
                );
              })}
            </nav>

            {/* Region 4: Action Buttons & Responsive Menu Toggle */}
            <div
              data-testid="innovation-action-group"
              className="col-start-2 row-start-1 min-[1680px]:col-start-3 justify-self-end flex items-center gap-2.5 shrink-0 py-2.5 lg:py-3"
            >
              <a
                href="/portal/innovation"
                data-testid="action-portal-workspace"
                onClick={(event) => handleLinkClick(event, '/portal/innovation')}
                className="hidden lg:inline-flex items-center justify-center gap-2 min-h-[40px] px-3.5 py-2 text-[13px] font-semibold text-slate-100 hover:text-white bg-[#111827] hover:bg-slate-800 border border-slate-700 hover:border-[#00C2C7]/70 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7]"
              >
                <Shield className="w-4 h-4 text-[#00C2C7] shrink-0" aria-hidden="true" />
                <span>Portal Workspace</span>
              </a>

              <a
                href="/innovation/apply"
                data-testid="action-apply-now"
                onClick={(event) => handleLinkClick(event, '/innovation/apply')}
                className="hidden md:inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 text-[13px] font-semibold text-[#0B1220] bg-[#00C2C7] hover:bg-[#00d6dc] rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <span>Apply Now</span>
                <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </a>

              <button
                ref={mobileToggleRef}
                type="button"
                data-testid="innovation-mobile-menu-toggle"
                onClick={() => setDrawerOpen((prev) => !prev)}
                className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg bg-[#111827] border border-slate-700 hover:border-[#00C2C7]/60 text-slate-200 hover:text-white transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7]"
                aria-label="Toggle Innovation navigation menu"
                aria-expanded={drawerOpen}
                aria-controls="innovation-mobile-nav"
              >
                {drawerOpen ? (
                  <X className="w-5 h-5 text-[#00C2C7]" aria-hidden="true" />
                ) : (
                  <Menu className="w-5 h-5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Region 5: Shared Accessible Mobile & Tablet Navigation Drawer */}
      <MobileNavigationDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="AI Innovation Network"
        items={INNOVATION_WEBSITE_NAV}
        onSelectDestination={handleSelectDestination}
        actions={mobileActions}
        currentPath={normalizedPath}
        restoreFocusRef={mobileToggleRef}
        drawerId="innovation-mobile-nav"
      />

      {/* Editorial Page Header */}
      <section className="border-b border-slate-800/80 bg-[#0d1526]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-12">
          <p className="text-xs font-mono uppercase tracking-[0.14em] text-[#00C2C7]">{eyebrow}</p>
          <h1 className="mt-2.5 text-3xl sm:text-4xl font-bold tracking-tight text-white max-w-4xl leading-tight text-balance">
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
          <div className="space-y-1.5 min-w-0">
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
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 shrink-0">
            <button type="button" onClick={() => handleGo('/')} className="hover:text-[#00C2C7] cursor-pointer">
              Main Website
            </button>
            <span className="text-slate-700" aria-hidden="true">·</span>
            <button type="button" onClick={() => handleGo('/innovation/funding')} className="hover:text-[#00C2C7] cursor-pointer">
              Funding Opportunities
            </button>
            <span className="text-slate-700" aria-hidden="true">·</span>
            <button type="button" onClick={() => handleGo('/portal/innovation')} className="hover:text-[#00C2C7] cursor-pointer">
              Client Portal
            </button>
            <span className="text-slate-700" aria-hidden="true">·</span>
            <button type="button" onClick={() => handleGo('/admin')} className="hover:text-[#00C2C7] cursor-pointer">
              Admin Command Center
            </button>
            <span className="text-slate-700" aria-hidden="true">·</span>
            <button type="button" onClick={() => handleGo('/legal/ai-disclosure')} className="hover:text-[#00C2C7] cursor-pointer">
              AI Disclosure
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
