/**
 * OPHIREUM MULTIMEDIA PRODUCTION — Corporate Branding Confidentiality Policy Guard
 *
 * Enforces INTERNAL_ONLY protection for internal corporate branding documentation,
 * brand boards, proprietary color/typography/logo-construction specifications, and
 * internal visual identity manuals across:
 *   1. Central Knowledge Service ingestion & retrieval
 *   2. AI Receptionist tool execution
 *   3. Public AI Front Desk chat & voice endpoints
 *   4. Direct HTTP asset path blocking
 */

export const RESTRICTED_BRANDING_REFUSAL_MESSAGE =
  'Internal corporate branding and design documentation is restricted to authorized personnel. For approved media or corporate identity materials, please contact OPHIREUM MULTIMEDIA PRODUCTION.';

/**
 * Matches direct public HTTP requests targeting internal branding assets or private directories.
 */
export function isRestrictedInternalBrandingPath(rawPath: string): boolean {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    decoded = rawPath;
  }
  const normalized = decoded.replace(/\\/g, '/').toLowerCase();
  return (
    /(?:^|\/)ophireum-brand-board\b/.test(normalized) ||
    /(?:^|\/)brand[-_ ]?board\b/.test(normalized) ||
    /(?:^|\/)ophireum_official_brand\b/.test(normalized) ||
    /(?:^|\/)private(?:\/|$)/.test(normalized) ||
    /(?:^|\/)docs\/branding(?:\/|$)/.test(normalized)
  );
}

/**
 * Identifies knowledge documents containing OPHIREUM's internal branding documentation
 * so they are strictly classified as INTERNAL_ONLY (never publicly retrievable).
 */
export function isRestrictedBrandingDocument(doc: {
  title?: string;
  sourceRef?: string;
  category?: string;
  content?: string;
}): boolean {
  const hay = `${doc.title || ''} ${doc.sourceRef || ''} ${doc.content || ''}`;
  if (
    /ophireum[-_ ]brand[-_ ]board|ophireum_official_brand|official brand board\s*&?\s*design standard/i.test(hay)
  ) {
    return true;
  }
  if (
    /graphite\s*#111827/i.test(hay) ||
    /technology\s*cyan\s*#00c2c7/i.test(hay) ||
    /silver\s*gray\s*#f3f4f6/i.test(hay) ||
    /gold\s*#d4af37/i.test(hay)
  ) {
    return true;
  }
  if (
    /\bINTERNAL_ONLY\b/i.test(hay) &&
    /\b(brand|branding|palette|logo|typography|visual identity|design standard)\b/i.test(hay)
  ) {
    return true;
  }
  if (
    doc.category === 'brand_voice' &&
    /\b(brand board|hex|color palette|logo construction|spacing guideline|design manual|internal branding)\b/i.test(hay)
  ) {
    return true;
  }
  return false;
}

/**
 * Detects when a public/unauthenticated visitor requests OPHIREUM's internal corporate
 * branding documentation, brand board, hex palette specifications, or design standards.
 *
 * Intentionally avoids false-blocking legitimate client inquiries asking OPHIREUM to
 * design brand guidelines or visual identities FOR the client's own business.
 */
export function isRestrictedBrandingDocumentRequest(userText: string): boolean {
  const text = (userText || '').trim();
  if (!text) return false;

  // Explicit references to internal brand board or OPHIREUM internal palette hex specs
  if (
    /\b(official\s+)?brand\s*board\b/i.test(text) ||
    /\binspect\s+brand\s*board\b/i.test(text) ||
    /\bophireum[-_ ]brand[-_ ]board\b/i.test(text) ||
    /\bophireum_official_brand\b/i.test(text) ||
    /\b(graphite\s*#111827|technology\s*cyan\s*#00c2c7|silver\s*gray\s*#f3f4f6|gold\s*#d4af37)\b/i.test(text)
  ) {
    return true;
  }

  // Requests explicitly targeting OPHIREUM's own/internal branding documentation or design standards
  const asksForConfidentialAsset =
    /\b(brand(?:ing)?\s*(manual|book|guidelines?|bible|spec|specifications?|standard|standards?|documentation|docs?)|visual\s+identity\s+(standard|standards?|manual|doc|documentation)|corporate\s+(color|colour)\s+(spec|specifications?|palette|codes?|hex)|corporate\s+design\s+standards?|logo\s+(construction|spacing)\s+guidelines?|editable\s+(logo|brand|branding)\s+files?|internal\s+(branding|design)\s+(doc|docs|documentation|manual|prompts?|standards?)|hex(adecimal)?\s+(color\s+)?(codes?|spec|specifications?))\b/i.test(
      text
    );

  if (!asksForConfidentialAsset) {
    return false;
  }

  const targetsOphireumOrInternal =
    /\b(ophireum|ompnetwork|your\s+(own\s+|company\s+|corporate\s+|internal\s+)?(brand|branding|logo|color|colour|design|visual\s+identity)|company('s)?\s+(internal\s+)?(brand|branding|design|color|colour|visual\s+identity)|internal\s+(corporate\s+)?(brand|branding|design|visual\s+identity)|proprietary\s+(corporate\s+)?(brand|branding|design))\b/i.test(
      text
    );

  return targetsOphireumOrInternal;
}
