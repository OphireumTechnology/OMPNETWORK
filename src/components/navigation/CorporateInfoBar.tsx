import React from 'react';
import { ArrowLeft, MapPin, Phone } from 'lucide-react';
import { COMPANY_CONFIG } from '../../data/companyConfig';

interface CorporateInfoBarProps {
  /** 'main' displays executive contact details; 'innovation' includes the Main Website return link */
  variant: 'main' | 'innovation';
  onReturnToMainWebsite?: () => void;
}

export const CorporateInfoBar: React.FC<CorporateInfoBarProps> = ({
  variant,
  onReturnToMainWebsite,
}) => {
  if (variant === 'innovation') {
    return (
      <div
        data-testid="innovation-utility-bar"
        className="w-full bg-[#080d18] border-b border-slate-800/80 text-[11px] sm:text-xs text-slate-400"
      >
        <div className="max-w-[1440px] min-[1600px]:max-w-[1760px] mx-auto px-4 sm:px-6 min-h-[32px] py-1 flex items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-3 min-w-0">
            <a
              href="/"
              onClick={(event) => {
                if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) {
                  event.preventDefault();
                  onReturnToMainWebsite?.();
                }
              }}
              data-testid="innovation-main-website-link"
              className="inline-flex items-center gap-1.5 text-slate-200 hover:text-[#00C2C7] font-medium transition-colors whitespace-nowrap shrink-0 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7] rounded"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#00C2C7] shrink-0" aria-hidden="true" />
              <span>Main Website</span>
            </a>
            <span aria-hidden="true" className="hidden md:inline text-slate-700">|</span>
            <span className="hidden md:inline truncate text-slate-400">
              {COMPANY_CONFIG.name} · Clark Freeport Zone, Pampanga
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <a
              href={COMPANY_CONFIG.mobileLink}
              className="inline-flex items-center gap-1.5 text-[#00C2C7] hover:text-[#3be0e5] font-mono font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7] rounded"
            >
              <Phone className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>{COMPANY_CONFIG.mobile}</span>
            </a>
            <span aria-hidden="true" className="hidden lg:inline text-slate-700">|</span>
            <span className="hidden lg:inline font-mono text-slate-400 whitespace-nowrap">
              DTI Reg. No. {COMPANY_CONFIG.dti.registrationNo}
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="corporate-info-bar"
      className="w-full bg-[#080d18] border-b border-slate-800/80 text-[11px] sm:text-xs text-slate-400"
    >
      <div className="max-w-[1440px] min-[1600px]:max-w-[1760px] mx-auto px-4 sm:px-6 min-h-[30px] sm:min-h-[34px] py-1 flex items-center justify-between gap-3 min-w-0">
        {/* Left: Founder & CEO + Office Location */}
        <div className="flex items-center gap-3 min-w-0">
          <span className="hidden md:inline-flex items-center gap-1.5 text-slate-300 shrink-0 whitespace-nowrap">
            <span className="font-semibold text-white">Founder &amp; CEO:</span>
            <span>{COMPANY_CONFIG.founderCeo}</span>
          </span>
          <span aria-hidden="true" className="hidden lg:inline text-slate-700">|</span>
          <a
            href={COMPANY_CONFIG.address.mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 hover:text-[#00C2C7] transition-colors min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7] rounded"
            title={`${COMPANY_CONFIG.address.line1}, ${COMPANY_CONFIG.address.zone}`}
          >
            <MapPin className="w-3 h-3 text-[#00C2C7] shrink-0" aria-hidden="true" />
            <span className="truncate hidden sm:inline">
              {COMPANY_CONFIG.address.line1}, {COMPANY_CONFIG.address.zone}
            </span>
            <span className="truncate sm:hidden">Clark Freeport Zone, Pampanga</span>
          </a>
        </div>

        {/* Right: Telephone + Geographic Info */}
        <div className="flex items-center gap-3 shrink-0">
          <a
            href={COMPANY_CONFIG.mobileLink}
            className="inline-flex items-center gap-1.5 text-[#00C2C7] hover:text-[#3be0e5] font-mono font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7] rounded"
          >
            <Phone className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>{COMPANY_CONFIG.mobile}</span>
          </a>
          <span aria-hidden="true" className="hidden xl:inline text-slate-700">|</span>
          <span className="hidden xl:inline font-mono text-slate-400 whitespace-nowrap">
            {COMPANY_CONFIG.address.cityPostal}
          </span>
        </div>
      </div>
    </div>
  );
};
