import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, ChevronDown, MapPin, Phone, Shield, X } from 'lucide-react';
import { COMPANY_CONFIG } from '../../data/companyConfig';
import {
  isDestinationActive,
  isPrimaryNavItemActive,
  NavigationDestination,
  PrimaryNavItem,
} from './navigationConfig';

export interface MobileDrawerAction {
  id: string;
  label: string;
  variant: 'primary' | 'secondary' | 'subtle';
  icon?: 'shield' | 'arrow-up-right' | 'arrow-left';
  onClick: () => void;
}

interface MobileNavigationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  items: PrimaryNavItem[];
  onSelectDestination: (dest: NavigationDestination) => void;
  actions: MobileDrawerAction[];
  activeSection?: string;
  currentPath?: string;
  restoreFocusRef?: React.RefObject<HTMLButtonElement | null>;
  drawerId: string;
}

export const MobileNavigationDrawer: React.FC<MobileNavigationDrawerProps> = ({
  isOpen,
  onClose,
  title,
  items,
  onSelectDestination,
  actions,
  activeSection,
  currentPath,
  restoreFocusRef,
  drawerId,
}) => {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const activeState = { activeSection, currentPath };

  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // Auto-expand the category containing the current active destination when drawer opens
  useEffect(() => {
    if (!isOpen) return;
    const initial: Record<string, boolean> = {};
    for (const item of items) {
      if (item.kind !== 'link' && isPrimaryNavItemActive(item, activeState)) {
        initial[item.id] = true;
      }
    }
    setExpandedIds(initial);
    // Focus close button for keyboard and screen-reader accessibility
    requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });
  }, [isOpen, currentPath, activeSection]);

  // Lock background scroll while drawer is open and restore cleanly on close/unmount
  useEffect(() => {
    if (!isOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        restoreFocusRef?.current?.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, restoreFocusRef]);

  if (!isOpen) return null;

  const toggleGroup = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCloseWithFocus = () => {
    onClose();
    requestAnimationFrame(() => {
      restoreFocusRef?.current?.focus();
    });
  };

  const handleLinkClick = (event: React.MouseEvent<HTMLAnchorElement>, dest: NavigationDestination) => {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) {
      event.preventDefault();
      onClose();
      onSelectDestination(dest);
    }
  };

  const renderIcon = (icon?: MobileDrawerAction['icon']) => {
    if (icon === 'shield') return <Shield className="w-4 h-4 text-[#00C2C7] shrink-0" aria-hidden="true" />;
    if (icon === 'arrow-up-right') return <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />;
    if (icon === 'arrow-left') return <ArrowLeft className="w-4 h-4 text-[#00C2C7] shrink-0" aria-hidden="true" />;
    return null;
  };

  return (
    <div
      className="fixed inset-0 z-[70] lg:hidden flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      id={drawerId}
      data-testid={drawerId}
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-xs"
        aria-hidden="true"
        onClick={handleCloseWithFocus}
      />

      {/* Drawer panel */}
      <div
        className="relative z-10 w-full max-w-[380px] h-[100dvh] bg-[#0B1220] border-l border-slate-800 shadow-2xl flex flex-col overflow-hidden"
        style={{
          paddingTop: 'env(safe-area-inset-top)',
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
      >
        {/* Drawer Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-[#080d18]">
          <span className="text-sm font-bold tracking-wide text-white truncate">{title}</span>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={handleCloseWithFocus}
            aria-label="Close navigation menu"
            data-testid="mobile-drawer-close"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg bg-[#111827] border border-slate-700 text-slate-200 hover:text-white hover:border-[#00C2C7] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Navigation Content */}
        <nav aria-label={`${title} links`} className="flex-1 overflow-y-auto px-4 py-4 space-y-2">
          {items.map((item) => {
            const categoryActive = isPrimaryNavItemActive(item, activeState);

            if (item.kind === 'link' && item.target && item.targetType) {
              const directDest: NavigationDestination = {
                id: item.id,
                label: item.label,
                href: item.href || item.target,
                targetType: item.targetType,
                target: item.target,
              };
              return (
                <a
                  key={item.id}
                  href={directDest.href}
                  aria-current={categoryActive ? 'page' : undefined}
                  onClick={(event) => handleLinkClick(event, directDest)}
                  className={`flex items-center justify-between min-h-[44px] px-3.5 py-2.5 rounded-lg text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7] ${
                    categoryActive
                      ? 'bg-[#00C2C7]/12 text-[#00C2C7] border border-[#00C2C7]/35'
                      : 'text-slate-100 hover:bg-[#111827]'
                  }`}
                >
                  <span>{item.label}</span>
                  {categoryActive && (
                    <span className="text-[11px] font-mono text-[#00C2C7]">Current</span>
                  )}
                </a>
              );
            }

            const isExpanded = Boolean(expandedIds[item.id]);
            const accordionPanelId = `${drawerId}-section-${item.id}`;

            return (
              <div
                key={item.id}
                className="rounded-lg border border-slate-800/90 bg-[#0E1627]/70 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => toggleGroup(item.id)}
                  aria-expanded={isExpanded}
                  aria-controls={accordionPanelId}
                  data-testid={`mobile-accordion-${item.id}`}
                  className={`w-full flex items-center justify-between min-h-[46px] px-3.5 py-2.5 text-left text-[15px] font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7] ${
                    categoryActive ? 'text-[#00C2C7]' : 'text-slate-100 hover:text-white'
                  }`}
                >
                  <span>{item.label}</span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
                      isExpanded ? 'rotate-180 text-[#00C2C7]' : 'text-slate-400'
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {isExpanded && (
                  <div
                    id={accordionPanelId}
                    className="px-2 pb-2.5 pt-1 border-t border-slate-800/80 space-y-2"
                  >
                    {item.overviewDestination && (
                      <a
                        href={item.overviewDestination.href}
                        aria-current={isDestinationActive(item.overviewDestination, activeState) ? 'page' : undefined}
                        onClick={(event) => handleLinkClick(event, item.overviewDestination!)}
                        className={`flex items-center justify-between min-h-[44px] px-3 py-2 rounded-md text-[14px] font-semibold transition-colors ${
                          isDestinationActive(item.overviewDestination, activeState)
                            ? 'bg-[#00C2C7]/12 text-[#00C2C7]'
                            : 'text-white bg-[#111b2e] hover:bg-slate-800'
                        }`}
                      >
                        <span>{item.overviewDestination.label}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-[#00C2C7]" aria-hidden="true" />
                      </a>
                    )}

                    {item.groups ? (
                      item.groups.map((group) => (
                        <div key={group.id} className="space-y-0.5 pt-1">
                          <div className="px-3 py-1 text-[11px] font-semibold text-[#00C2C7]">
                            {group.title}
                          </div>
                          {group.items.map((dest) => {
                            const active = isDestinationActive(dest, activeState);
                            return (
                              <a
                                key={dest.id}
                                href={dest.href}
                                aria-current={active ? 'page' : undefined}
                                onClick={(event) => handleLinkClick(event, dest)}
                                className={`flex flex-col justify-center min-h-[44px] px-3 py-2 rounded-md text-[14px] transition-colors ${
                                  active
                                    ? 'bg-[#00C2C7]/12 text-[#00C2C7] font-semibold'
                                    : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                                }`}
                              >
                                <span>{dest.label}</span>
                              </a>
                            );
                          })}
                        </div>
                      ))
                    ) : (
                      <div className="space-y-0.5">
                        {(item.items ?? []).map((dest) => {
                          const active = isDestinationActive(dest, activeState);
                          return (
                            <a
                              key={dest.id}
                              href={dest.href}
                              aria-current={active ? 'page' : undefined}
                              onClick={(event) => handleLinkClick(event, dest)}
                              className={`flex flex-col justify-center min-h-[44px] px-3 py-2 rounded-md text-[14px] transition-colors ${
                                active
                                  ? 'bg-[#00C2C7]/12 text-[#00C2C7] font-semibold'
                                  : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                              }`}
                            >
                              <span>{dest.label}</span>
                              {dest.description && (
                                <span className="text-[12px] text-slate-400 leading-snug mt-0.5">
                                  {dest.description}
                                </span>
                              )}
                            </a>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Full Corporate Information Card (always accessible on mobile/tablet) */}
          <div className="mt-4 p-3.5 rounded-lg bg-[#0E1627] border border-slate-800 space-y-1.5 text-xs">
            <div className="text-slate-300">
              <span className="font-semibold text-white">Founder &amp; CEO:</span> {COMPANY_CONFIG.founderCeo}
            </div>
            <a
              href={COMPANY_CONFIG.mobileLink}
              className="inline-flex items-center gap-1.5 text-[#00C2C7] font-mono font-medium py-0.5"
            >
              <Phone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{COMPANY_CONFIG.mobile}</span>
            </a>
            <div className="flex items-start gap-1.5 text-[11px] text-slate-400 pt-0.5">
              <MapPin className="w-3.5 h-3.5 text-[#00C2C7] shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {COMPANY_CONFIG.address.line1}, {COMPANY_CONFIG.address.zone}, {COMPANY_CONFIG.address.cityPostal}
              </span>
            </div>
          </div>
        </nav>

        {/* Primary Action Footer */}
        <div className="p-4 border-t border-slate-800 bg-[#080d18] space-y-2.5 shrink-0">
          {actions.map((action) => (
            <button
              key={action.id}
              type="button"
              onClick={() => {
                onClose();
                action.onClick();
              }}
              className={`w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 text-[13.5px] font-semibold rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7] ${
                action.variant === 'primary'
                  ? 'text-[#0B1220] bg-[#00C2C7] hover:bg-[#00d6dc]'
                  : action.variant === 'secondary'
                    ? 'text-slate-100 bg-[#111827] border border-slate-700 hover:border-[#00C2C7]'
                    : 'text-slate-300 hover:text-white border border-slate-800 hover:bg-[#111827]'
              }`}
            >
              {action.icon === 'arrow-left' && renderIcon(action.icon)}
              {action.icon === 'shield' && renderIcon(action.icon)}
              <span>{action.label}</span>
              {action.icon === 'arrow-up-right' && renderIcon(action.icon)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
