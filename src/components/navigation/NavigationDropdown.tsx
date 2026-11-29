import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import {
  isDestinationActive,
  isPrimaryNavItemActive,
  NavigationDestination,
  PrimaryNavItem,
} from './navigationConfig';

export type DropdownOpenMode = 'hover' | 'pinned' | null;

interface NavigationDropdownProps {
  item: PrimaryNavItem;
  isOpen: boolean;
  openMode?: DropdownOpenMode;
  onOpenChange: (nextOpen: boolean, mode?: Exclude<DropdownOpenMode, null>) => void;
  onSelectDestination: (dest: NavigationDestination) => void;
  activeSection?: string;
  currentPath?: string;
}

export const NavigationDropdown: React.FC<NavigationDropdownProps> = ({
  item,
  isOpen,
  openMode = null,
  onOpenChange,
  onSelectDestination,
  activeSection,
  currentPath,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const horizontalShiftRef = useRef(0);
  const [horizontalShiftPx, setHorizontalShiftPx] = useState(0);

  const activeState = { activeSection, currentPath };
  const isCategoryActive = isPrimaryNavItemActive(item, activeState);
  const menuId = `nav-dropdown-panel-${item.id}`;
  const isPinned = isOpen && openMode === 'pinned';

  const clearHoverTimer = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearHoverTimer();
  }, []);

  // Viewport collision detection: keep dropdown/mega-menu strictly within viewport bounds
  useLayoutEffect(() => {
    if (!isOpen) {
      horizontalShiftRef.current = 0;
      setHorizontalShiftPx(0);
      return;
    }

    const adjustPosition = () => {
      const panel = panelRef.current;
      if (!panel) return;
      // Measure unshifted rect by subtracting the currently applied shift tracked in ref
      const rect = panel.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const margin = 16;
      const baseLeft = rect.left - horizontalShiftRef.current;
      const baseRight = rect.right - horizontalShiftRef.current;

      let nextShift = 0;
      if (baseRight > viewportWidth - margin) {
        nextShift = viewportWidth - margin - baseRight;
      }
      if (baseLeft + nextShift < margin) {
        nextShift = margin - baseLeft;
      }
      const roundedShift = Math.round(nextShift);
      horizontalShiftRef.current = roundedShift;
      setHorizontalShiftPx(roundedShift);
    };

    adjustPosition();
    window.addEventListener('resize', adjustPosition);
    return () => window.removeEventListener('resize', adjustPosition);
  }, [isOpen]);

  // Dismiss on outside pointerdown or Escape key (restoring focus to trigger on Escape)
  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        clearHoverTimer();
        onOpenChange(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        clearHoverTimer();
        onOpenChange(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onOpenChange]);

  const handleMouseEnter = () => {
    if (typeof window !== 'undefined' && window.matchMedia('(hover: hover)').matches) {
      clearHoverTimer();
      // Never downgrade an already pinned dropdown to hover mode
      if (!isOpen) {
        onOpenChange(true, 'hover');
      }
    }
  };

  const handleMouseLeave = () => {
    if (typeof window !== 'undefined' && window.matchMedia('(hover: hover)').matches) {
      // Click-opened and keyboard-opened menus stay open until explicit dismissal
      if (isPinned) return;
      clearHoverTimer();
      hoverTimerRef.current = window.setTimeout(() => {
        onOpenChange(false);
      }, 160);
    }
  };

  const handleTriggerClick = () => {
    clearHoverTimer();
    if (!isOpen) {
      onOpenChange(true, 'pinned');
      return;
    }
    // If pointer hover opened the panel just before the click fired, promote to pinned instead of closing it
    if (openMode === 'hover') {
      onOpenChange(true, 'pinned');
      return;
    }
    onOpenChange(false);
  };

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      clearHoverTimer();
      if (!isOpen || openMode !== 'pinned') {
        onOpenChange(true, 'pinned');
      }
      requestAnimationFrame(() => {
        const firstLink = panelRef.current?.querySelector<HTMLAnchorElement>('a[data-nav-item="true"]');
        firstLink?.focus();
      });
    }
  };

  const handlePanelKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const links = Array.from(panelRef.current?.querySelectorAll<HTMLAnchorElement>('a[data-nav-item="true"]') ?? []);
    if (links.length === 0) return;
    const currentIndex = links.indexOf(document.activeElement as HTMLAnchorElement);

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      links[(currentIndex + 1) % links.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      links[(currentIndex - 1 + links.length) % links.length]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      links[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      links[links.length - 1]?.focus();
    }
  };

  const handleDestinationClick = (event: React.MouseEvent<HTMLAnchorElement>, dest: NavigationDestination) => {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) {
      event.preventDefault();
      clearHoverTimer();
      onOpenChange(false);
      onSelectDestination(dest);
    }
  };

  const renderDestinationLink = (dest: NavigationDestination) => {
    const active = isDestinationActive(dest, activeState);
    return (
      <a
        key={dest.id}
        href={dest.href}
        data-nav-item="true"
        data-testid={`nav-item-${dest.id}`}
        aria-current={active ? 'page' : undefined}
        onClick={(event) => handleDestinationClick(event, dest)}
        className={`group flex flex-col justify-center min-h-[44px] px-3.5 py-2.5 rounded-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7] ${
          active
            ? 'bg-[#00C2C7]/12 text-[#00C2C7]'
            : 'text-slate-200 hover:bg-slate-800/80 hover:text-white'
        }`}
      >
        <span className="flex items-center justify-between gap-2 text-[13.5px] font-semibold leading-snug">
          <span>{dest.label}</span>
          {active && (
            <span className="text-[10px] font-mono uppercase tracking-wider text-[#00C2C7] shrink-0">
              Current
            </span>
          )}
        </span>
        {dest.description && (
          <span className="mt-0.5 text-[12px] text-slate-400 group-hover:text-slate-300 leading-snug">
            {dest.description}
          </span>
        )}
      </a>
    );
  };

  return (
    <div
      ref={containerRef}
      className="relative"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <button
        ref={triggerRef}
        type="button"
        data-testid={`nav-trigger-${item.id}`}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-controls={menuId}
        onClick={handleTriggerClick}
        onKeyDown={handleTriggerKeyDown}
        className={`inline-flex items-center gap-1.5 min-h-[40px] px-2.5 py-2 text-[13.5px] font-medium rounded-md transition-colors duration-150 whitespace-nowrap cursor-pointer relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7] ${
          isCategoryActive || isOpen
            ? 'text-[#00C2C7] font-semibold'
            : 'text-slate-200 hover:text-white'
        }`}
      >
        <span>{item.label}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 transition-transform duration-150 shrink-0 ${
            isOpen ? 'rotate-180 text-[#00C2C7]' : 'text-slate-400'
          }`}
          aria-hidden="true"
        />
        {isCategoryActive && (
          <span
            aria-hidden="true"
            className="absolute bottom-0.5 left-2.5 right-2.5 h-[2px] bg-[#00C2C7] rounded-full"
          />
        )}
      </button>

      {isOpen && (
        /* Invisible pt-2 hover bridge prevents mouse-leave gaps between trigger and panel */
        <div
          className={`absolute top-full pt-2 z-[60] ${
            item.kind === 'megamenu' ? 'left-1/2 -translate-x-1/2' : 'left-0'
          }`}
          style={
            horizontalShiftPx !== 0
              ? {
                  transform:
                    item.kind === 'megamenu'
                      ? `translateX(calc(-50% + ${horizontalShiftPx}px))`
                      : `translateX(${horizontalShiftPx}px)`,
                }
              : undefined
          }
        >
          <div
            ref={panelRef}
            id={menuId}
            role="region"
            aria-label={`${item.label} navigation menu`}
            data-testid={`nav-panel-${item.id}`}
            onKeyDown={handlePanelKeyDown}
            className={`bg-[#0E1627] border border-slate-700/90 rounded-xl shadow-2xl shadow-black/50 p-2.5 max-w-[calc(100vw-2rem)] max-h-[calc(100vh-140px)] overflow-y-auto nav-dropdown-enter ${
              item.kind === 'megamenu'
                ? 'w-[min(740px,calc(100vw-2rem))] p-4'
                : item.panelWidthClass || 'w-[300px]'
            }`}
          >
            {item.kind === 'megamenu' && item.groups ? (
              <div className="space-y-3">
                {item.overviewDestination && (
                  <div className="pb-2.5 border-b border-slate-800">
                    <a
                      href={item.overviewDestination.href}
                      data-nav-item="true"
                      data-testid={`nav-item-${item.overviewDestination.id}`}
                      aria-current={isDestinationActive(item.overviewDestination, activeState) ? 'page' : undefined}
                      onClick={(event) => handleDestinationClick(event, item.overviewDestination!)}
                      className="flex items-center justify-between gap-3 min-h-[44px] px-3.5 py-2.5 rounded-lg bg-[#111b2e] hover:bg-[#162238] border border-slate-800 hover:border-[#00C2C7]/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7]"
                    >
                      <div className="min-w-0">
                        <span className="block text-[13.5px] font-semibold text-white">
                          {item.overviewDestination.label}
                        </span>
                        {item.overviewDestination.description && (
                          <span className="block text-[12px] text-slate-400 mt-0.5">
                            {item.overviewDestination.description}
                          </span>
                        )}
                      </div>
                      <ArrowUpRight className="w-4 h-4 text-[#00C2C7] shrink-0" aria-hidden="true" />
                    </a>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {item.groups.map((group) => (
                    <div key={group.id} className="space-y-1">
                      <div className="px-3.5 py-1 text-[11px] font-semibold tracking-wide text-[#00C2C7] border-b border-slate-800/80">
                        {group.title}
                      </div>
                      <div className="space-y-0.5 pt-1">
                        {group.items.map((dest) => renderDestinationLink(dest))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-0.5">
                {(item.items ?? []).map((dest) => renderDestinationLink(dest))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
