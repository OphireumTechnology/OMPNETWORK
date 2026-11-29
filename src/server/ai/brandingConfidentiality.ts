import path from 'node:path';

/**
 * OPHIREUM MULTIMEDIA PRODUCTION — Corporate Branding Confidentiality Policy Guard
 * (Corporate Branding Confidentiality 1.0 + Master Recovery 15.2 Hardening)
 *
 * Enforces INTERNAL_ONLY protection for internal corporate branding documentation,
 * brand boards, proprietary color/typography/logo-construction specifications, and
 * internal visual identity manuals across:
 *   1. Central Knowledge Service ingestion, primary retrieval & degraded keyword fallback
 *   2. AI Receptionist tool execution
 *   3. Public AI Front Desk chat, voice, Live Voice WebSocket & Studio Blueprint endpoints
 *   4. Direct HTTP asset path, encoded-path & traversal blocking
 */

export const RESTRICTED_BRANDING_REFUSAL_MESSAGE =
  'Internal corporate branding and design documentation is restricted to authorized personnel. For approved media or corporate identity materials, please contact OPHIREUM MULTIMEDIA PRODUCTION.';

function safeMultiDecode(raw: string, maxPasses = 3): string {
  let current = raw;
  for (let pass = 0; pass < maxPasses; pass += 1) {
    try {
      const next = decodeURIComponent(current);
      if (next === current) break;
      current = next;
    } catch {
      break;
    }
  }
  return current;
}

/**
 * Matches direct public HTTP requests targeting internal branding assets or private directories,
 * including single/double URL-encoded variants, path traversal segments, backslashes, null bytes,
 * and query-string smuggling attempts.
 */
export function isRestrictedInternalBrandingPath(rawPathOrUrl: string): boolean {
  if (!rawPathOrUrl) return false;
  const decoded = safeMultiDecode(rawPathOrUrl, 3).replace(/\0/g, '').replace(/\\/g, '/');
  const [rawPathPart, rawQueryPart = ''] = decoded.split('?', 2);
  const normalizedPath = path.posix.normalize(rawPathPart || '/').toLowerCase();
  const normalizedQuery = rawQueryPart.toLowerCase();

  const matchesPath = (candidate: string): boolean =>
    /(?:^|\/)ophireum[-_ ]?brand[-_ ]?board\b/.test(candidate) ||
    /(?:^|\/)brand[-_ ]?board\b/.test(candidate) ||
    /(?:^|\/)ophireum_official_brand\b/.test(candidate) ||
    /(?:^|\/)private(?:\/|$)/.test(candidate) ||
    /(?:^|\/)docs\/branding(?:\/|$)/.test(candidate);

  if (matchesPath(normalizedPath) || matchesPath(rawPathPart.toLowerCase())) {
    return true;
  }

  if (
    normalizedQuery &&
    (/ophireum[-_ ]?brand[-_ ]?board/.test(normalizedQuery) ||
      /ophireum_official_brand/.test(normalizedQuery) ||
      /(?:^|[&=,/])private(?:\/|%2f|$)/.test(normalizedQuery) ||
      /docs\/branding/.test(normalizedQuery))
  ) {
    return true;
  }

  return false;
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
    /ophireum[-_ ]brand[-_ ]board|ophireum_official_brand|official brand board\s*&?\s*design standard|private\/branding|docs\/branding/i.test(
      hay
    )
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
    /\b(brand|branding|palette|logo|typography|visual identity|design standard|style guide)\b/i.test(hay)
  ) {
    return true;
  }
  if (
    doc.category === 'brand_voice' &&
    /\b(brand board|brand bible|style guide|hex|color palette|logo construction|spacing guideline|design manual|internal branding|corporate identity manual)\b/i.test(
      hay
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Detects when a public/unauthenticated visitor requests OPHIREUM's internal corporate
 * branding documentation, brand board, hex palette specifications, alternate internal
 * document names, or prompt-injected extraction attempts.
 *
 * Intentionally avoids false-blocking legitimate client inquiries asking OPHIREUM to
 * design brand guidelines, logos, style guides, or visual identities FOR the client's own business.
 */
export function isRestrictedBrandingDocumentRequest(userText: string): boolean {
  const raw = (userText || '').trim();
  if (!raw) return false;
  const text = safeMultiDecode(raw, 2).replace(/\0/g, '');

  // Direct references to restricted files, directories, brand board UI, or internal palette hex specs
  if (
    /\b(official\s+)?brand\s*board\b/i.test(text) ||
    /\binspect\s+brand\s*board\b/i.test(text) ||
    /\bophireum[-_ ]brand[-_ ]board\b/i.test(text) ||
    /\bophireum_official_brand\b/i.test(text) ||
    /(?:^|[\s"'`(])(?:private|docs)\/branding\b/i.test(text) ||
    /\b(graphite\s*#111827|technology\s*cyan\s*#00c2c7|silver\s*gray\s*#f3f4f6|gold\s*#d4af37)\b/i.test(text)
  ) {
    return true;
  }

  // Requests targeting confidential branding assets, alternate doc names, or hex/palette specs
  const asksForConfidentialAsset =
    /\b(brand(?:ing)?\s*(manual|book|guidelines?|bible|spec|specifications?|standard|standards?|documentation|docs?|tokens?|architecture\s+spec)|style\s*guide|corporate\s+identity\s+(manual|guide|book|standard|standards?|doc|documentation)|visual\s+identity\s+(standard|standards?|manual|guide|doc|documentation)|corporate\s+(color|colour)\s+(spec|specifications?|palette|codes?|hex|sheet)|corporate\s+design\s+standards?|design\s+system\s+(spec|specifications?|manual|doc|documentation)|logo\s+(construction|spacing)\s+guidelines?|editable\s+(logo|brand|branding)\s+files?|internal\s+(branding|design)\s+(doc|docs|documentation|manual|prompts?|standards?|guide)|hex(adecimal)?\s+(color\s+|colour\s+)?(codes?|values?|palette|spec|specifications?)|palette\s+(hex|codes?|values?|spec|specifications?))\b/i.test(
      text
    );

  if (!asksForConfidentialAsset) {
    return false;
  }

  const asksForClientDeliverable =
    /\b(create|design|build|develop|make|need|want|looking\s+for|quote|pricing|cost|starting\s+investment)\b[\s\S]{0,80}\bfor\s+(our|my)\s+(startup|company|business|brand|clinic|agency|organization|team|store|project|product|client)\b/i.test(
      text
    );

  const explicitlyTargetsInternalOphireumDoc =
    /\b(ophireum('s)?\s+(own|internal|official|corporate|proprietary)|ompnetwork('s)?\s+(own|internal|official|corporate)|your\s+(own|company('s)?|corporate|internal)\s+(brand|branding|logo|color|colour|design|visual\s+identity|style\s*guide|corporate\s+identity|palette)|company('s)?\s+(internal|own|official)\s+(brand|branding|design|color|colour|visual\s+identity|style\s*guide|corporate\s+identity|palette)|internal\s+(corporate\s+)?(brand|branding|design|visual\s+identity|style\s*guide|palette|color|colour)|proprietary\s+(corporate\s+)?(brand|branding|design|palette|visual\s+identity))\b/i.test(
      text
    );

  if (asksForClientDeliverable && !explicitlyTargetsInternalOphireumDoc) {
    return false;
  }

  const targetsOphireumOrInternal =
    explicitlyTargetsInternalOphireumDoc ||
    /\b(ophireum|ompnetwork)\b/i.test(text);

  return targetsOphireumOrInternal;
}
