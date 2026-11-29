import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Menu, Shield, X } from 'lucide-react';
import { COMPANY_CONFIG } from '../data/companyConfig';
import { BrandLogo } from './BrandLogo';
import { navigateToAppPath } from '../portal/PortalRouter';
import { CorporateInfoBar } from './navigation/CorporateInfoBar';
import { MobileDrawerAction, MobileNavigationDrawer } from './navigation/MobileNavigationDrawer';
import { DropdownOpenMode, NavigationDropdown } from './navigation/NavigationDropdown';
import {
  isPrimaryNavItemActive,
  MAIN_WEBSITE_NAV,
  NavigationDestination,
} from './navigation/navigationConfig';

interface HeaderProps {
  onOpenPortal: () => void;
  onNavigate: (sectionId: string) => void;
  activeSection: string;
}

export const Header: React.FC<HeaderProps> = ({ onOpenPortal, onNavigate, activeSection }) => {
  const [dropdownState, setDropdownState] = useState<{ id: string | null; mode: DropdownOpenMode }>({
    id: null,
    mode: null,
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);

  const closeAllDropdowns = () => {
    setDropdownState({ id: null, mode: null });
  };

  // Close open dropdowns on route changes or viewport collapse below desktop breakpoint
  useEffect(() => {
    const closeAllMenus = () => setDropdownState({ id: null, mode: null });
    const handleResize = () => {
      if (window.innerWidth < 1024) {
        setDropdownState({ id: null, mode: null });
      } else {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('opm:routechange', closeAllMenus);
    window.addEventListener('popstate', closeAllMenus);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('opm:routechange', closeAllMenus);
      window.removeEventListener('popstate', closeAllMenus);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  const handleDropdownChange = (itemId: string, nextOpen: boolean, mode?: 'hover' | 'pinned') => {
    setDropdownState((current) => {
      if (!nextOpen) {
        return current.id === itemId ? { id: null, mode: null } : current;
      }
      const nextMode = mode ?? 'pinned';
      // Never allow a passive sibling hover to dismiss an explicitly clicked/keyboard-pinned dropdown or mega-menu
      if (nextMode === 'hover' && current.mode === 'pinned' && current.id && current.id !== itemId) {
        return current;
      }
      return { id: itemId, mode: nextMode };
    });
  };

  const handleSelectDestination = (dest: NavigationDestination) => {
    closeAllDropdowns();
    setMobileMenuOpen(false);
    if (dest.targetType === 'route') {
      navigateToAppPath(dest.target);
      return;
    }
    onNavigate(dest.target);
  };

  const handleDirectSectionClick = (
    event: React.MouseEvent<HTMLAnchorElement>,
    sectionId: string
  ) => {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) {
      event.preventDefault();
      closeAllDropdowns();
      setMobileMenuOpen(false);
      onNavigate(sectionId);
    }
  };

  const mobileActions: MobileDrawerAction[] = [
    {
      id: 'mobile-enter-network',
      label: 'Enter Network',
      variant: 'secondary',
      icon: 'shield',
      onClick: onOpenPortal,
    },
    {
      id: 'mobile-start-project',
      label: 'Start Your Project',
      variant: 'primary',
      icon: 'arrow-up-right',
      onClick: () => onNavigate('contact'),
    },
  ];

  return (
    <>
      <header
        data-testid="main-corporate-header"
        className="sticky top-0 z-50 w-full bg-[#0B1220]/95 backdrop-blur-md border-b border-slate-800 shadow-lg"
      >
        {/* Region 1: Responsive Corporate Information Bar */}
        <CorporateInfoBar variant="main" />

        {/* Regions 2, 3, 4: Zero-Overflow Content-Aware Grid (1-row compact <1024px, 2-row 1024px-1679px, 1-row 1680px+) */}
        <div className="max-w-[1440px] min-[1600px]:max-w-[1760px] mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] min-[1680px]:grid-cols-[auto_1fr_auto] items-center gap-x-4 min-[1680px]:gap-x-5">
            {/* Region 2: Brand Identity */}
            <div className="col-start-1 row-start-1 min-w-0 py-2.5 lg:py-3">
              <a
                href="#hero"
                data-testid="main-brand-link"
                onClick={(event) => handleDirectSectionClick(event, 'hero')}
                className="inline-flex items-center gap-2.5 sm:gap-3 group text-left max-w-full min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7] rounded-lg"
                aria-label={`${COMPANY_CONFIG.name} Homepage`}
              >
                <BrandLogo
                  variant="emblem"
                  size="md"
                  ring="brand"
                  eager
                  decorative
                  className="shrink-0 w-9 h-9 sm:w-11 sm:h-11 lg:w-12 lg:h-12 [&>div]:w-full [&>div]:h-full group-hover:shadow-[#00C2C7]/40 transition-shadow"
                />
                <div className="flex flex-col justify-center min-w-0">
                  <span className="text-[12px] min-[390px]:text-[13px] sm:text-[15px] font-bold tracking-wide text-white uppercase group-hover:text-[#00C2C7] transition-colors leading-tight break-words sm:whitespace-nowrap">
                    {COMPANY_CONFIG.name}
                  </span>
                  <span className="text-[9.5px] sm:text-[10.5px] font-medium tracking-widest text-[#00C2C7] uppercase mt-0.5 font-mono truncate">
                    {COMPANY_CONFIG.platformName}
                  </span>
                </div>
              </a>
            </div>

            {/* Region 3: Primary Navigation (Row 2 centered on 1024px-1679px; Row 1 centered on 1680px+) */}
            <nav
              aria-label="Primary navigation"
              data-testid="main-primary-nav"
              className="hidden lg:flex items-center justify-center gap-2 xl:gap-5 min-[1680px]:gap-2.5 col-span-2 row-start-2 min-[1680px]:col-span-1 min-[1680px]:col-start-2 min-[1680px]:row-start-1 py-1.5 min-[1680px]:py-0 border-t border-slate-800/80 min-[1680px]:border-t-0 min-w-0"
            >
              {MAIN_WEBSITE_NAV.map((item) => {
                if (item.kind === 'link' && item.target) {
                  const isActive = isPrimaryNavItemActive(item, { activeSection });
                  return (
                    <a
                      key={item.id}
                      href={item.href || `#${item.target}`}
                      data-testid={`nav-link-${item.id}`}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={(event) => handleDirectSectionClick(event, item.target!)}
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
                    activeSection={activeSection}
                  />
                );
              })}
            </nav>

            {/* Region 4: Action Buttons & Responsive Menu Toggle */}
            <div
              data-testid="main-action-group"
              className="col-start-2 row-start-1 min-[1680px]:col-start-3 justify-self-end flex items-center gap-2.5 shrink-0 py-2.5 lg:py-3"
            >
              <button
                type="button"
                data-testid="action-enter-network"
                onClick={onOpenPortal}
                className="hidden lg:inline-flex items-center justify-center gap-2 min-h-[40px] px-3.5 py-2 text-[13px] font-semibold text-slate-100 hover:text-white border border-slate-700 hover:border-[#00C2C7]/70 rounded-lg transition-colors bg-[#111827] hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7]"
              >
                <Shield className="w-4 h-4 text-[#00C2C7] shrink-0" aria-hidden="true" />
                <span>Enter Network</span>
              </button>

              <button
                type="button"
                data-testid="action-start-project"
                onClick={() => onNavigate('contact')}
                className="hidden md:inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 text-[13px] font-semibold text-[#0B1220] bg-[#00C2C7] hover:bg-[#00d6dc] rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <span>Start Your Project</span>
                <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>

              <button
                ref={mobileToggleRef}
                type="button"
                data-testid="main-mobile-menu-toggle"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7] cursor-pointer rounded-lg bg-[#111827] border border-slate-700 hover:border-[#00C2C7]/60 transition-colors shrink-0"
                aria-label="Toggle navigation menu"
                aria-expanded={mobileMenuOpen}
                aria-controls="mobile-primary-nav"
              >
                {mobileMenuOpen ? (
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
        isOpen={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        title={COMPANY_CONFIG.platformName}
        items={MAIN_WEBSITE_NAV}
        onSelectDestination={handleSelectDestination}
        actions={mobileActions}
        activeSection={activeSection}
        restoreFocusRef={mobileToggleRef}
        drawerId="mobile-primary-nav"
      />
    </>
  );
};
