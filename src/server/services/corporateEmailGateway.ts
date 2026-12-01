/**
 * OPHIREUM NETWORK — Centralized Corporate Email Gateway, Branding Renderer,
 * Mailbox Registry, HTML Sanitizer, Attachment Validator & 37-Template Library (24.0)
 *
 * Single authoritative gateway enforcing:
 * - Authorized corporate mailboxes (`admin@ophireummultimedia.com` & `contact@ophireummultimedia.com`)
 * - Mandatory table-based responsive OPHIREUM corporate HTML branding + plain-text alternative
 * - Strict inbound/outbound HTML sanitization (blocks scripts, event handlers, active content)
 * - Attachment validation (size, MIME, extension, magic-byte inspection, SHA-256 checksum)
 * - Loop prevention, spam/phishing screening, and bulk-send policy checks
 * - Complete 37-template version-controlled corporate library
 */

import crypto from 'crypto';
import { escapeHtml } from '../validation';
import { BRAND_ASSETS, CANONICAL_BRAND_ORIGIN } from '../../data/brandAssets';
import { COMPANY_CONFIG } from '../../data/companyConfig';

export interface AuthorizedMailboxDefinition {
  id: string;
  slug: 'corporate-admin' | 'client-services' | string;
  emailAddress: string;
  displayName: string;
  replyToAddress: string;
  purpose: string;
  signOffName: string;
  departmentTitle: string;
  isActive: boolean;
  isAuthorizedSender: boolean;
}

export const CORPORATE_MAILBOX_DEFAULTS: readonly AuthorizedMailboxDefinition[] = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    slug: 'corporate-admin',
    emailAddress: 'admin@ophireummultimedia.com',
    displayName: 'OPHIREUM MULTIMEDIA PRODUCTION — Corporate Administration',
    replyToAddress: 'admin@ophireummultimedia.com',
    purpose:
      'Executive communications, administrative correspondence, corporate notices, contracts and proposals, business partnerships, financial correspondence, and authorized management communications.',
    signOffName: 'Corporate Administration Office',
    departmentTitle: 'Corporate Administration',
    isActive: true,
    isAuthorizedSender: true,
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    slug: 'client-services',
    emailAddress: 'contact@ophireummultimedia.com',
    displayName: 'OPHIREUM MULTIMEDIA PRODUCTION — Client Services',
    replyToAddress: 'contact@ophireummultimedia.com',
    purpose:
      'Customer inquiries, client support, website inquiries, service requests, consultation correspondence, customer follow-ups, and project communications.',
    signOffName: 'Client Services Team',
    departmentTitle: 'Client Services',
    isActive: true,
    isAuthorizedSender: true,
  },
] as const;

export const DEFAULT_AUTO_REPLY_SUBJECT = 'Thank you for contacting OPHIREUM MULTIMEDIA PRODUCTION';
export const DEFAULT_AUTO_REPLY_BODY = [
  'Dear Valued Client,',
  '',
  'Thank you for contacting OPHIREUM MULTIMEDIA PRODUCTION.',
  '',
  'We acknowledge receipt of your correspondence. Our team will review your message and provide the appropriate assistance.',
  '',
  'We appreciate your interest in our technology, artificial intelligence, enterprise solutions and multimedia production services.',
  '',
  'Best regards,',
  '',
  'Corporate Administration Office',
  'OPHIREUM MULTIMEDIA PRODUCTION',
  'OPHIREUM NETWORK',
].join('\n');

export function resolveAuthorizedMailbox(emailOrSlug?: string): AuthorizedMailboxDefinition {
  const key = (emailOrSlug || '').trim().toLowerCase();
  const found = CORPORATE_MAILBOX_DEFAULTS.find(
    (m) => m.emailAddress.toLowerCase() === key || m.slug.toLowerCase() === key || m.id.toLowerCase() === key
  );
  return found || CORPORATE_MAILBOX_DEFAULTS[1]; // Default operational mailbox: Client Services
}

export function isAuthorizedSenderEmail(email: string): boolean {
  const normalized = (email || '').trim().toLowerCase();
  return CORPORATE_MAILBOX_DEFAULTS.some(
    (m) => m.isActive && m.isAuthorizedSender && m.emailAddress.toLowerCase() === normalized
  );
}

export function formatAuthorizedFromHeader(mailbox: { displayName: string; emailAddress: string }): string {
  const safeDisplay = mailbox.displayName.replace(/[\r\n"<>]/g, '').trim();
  const safeEmail = mailbox.emailAddress.replace(/[\r\n<>]/g, '').trim().toLowerCase();
  return `${safeDisplay} <${safeEmail}>`;
}

// ============================================================================
// STRICT EMAIL HTML SANITIZATION (XSS / SCRIPT / ACTIVE CONTENT PROTECTION)
// ============================================================================

const ALLOWED_SAFE_TAGS = new Set([
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'ul',
  'ol',
  'li',
  'a',
  'blockquote',
  'h1',
  'h2',
  'h3',
  'h4',
  'hr',
  'div',
  'span',
  'table',
  'thead',
  'tbody',
  'tr',
  'td',
  'th',
  'img',
  'code',
  'pre',
]);

export function sanitizeEmailHtml(rawHtml: string, maxLength = 50000): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  let out = rawHtml.slice(0, maxLength);

  // Strip dangerous block tags and their entire contents
  out = out.replace(/<(script|style|iframe|object|embed|applet|form|input|button|textarea|select|meta|link|base|svg|math)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  out = out.replace(/<(script|style|iframe|object|embed|applet|form|input|button|textarea|select|meta|link|base|svg|math)\b[^>]*\/?>/gi, '');
  // Strip HTML comments (which can carry Outlook conditional scripts)
  out = out.replace(/<!--[\s\S]*?-->/g, '');

  // Filter tags & attributes
  out = out.replace(/<\/?([a-zA-Z0-9]+)([^>]*)>/g, (full, tagNameRaw: string, attrsRaw: string) => {
    const tag = tagNameRaw.toLowerCase();
    if (!ALLOWED_SAFE_TAGS.has(tag)) return '';
    if (full.startsWith('</')) return `</${tag}>`;

    const safeAttrs: string[] = [];
    const attrRegex = /([a-zA-Z0-9:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
    let m: RegExpExecArray | null;
    while ((m = attrRegex.exec(attrsRaw)) !== null) {
      const attrName = m[1].toLowerCase();
      const attrVal = (m[2] ?? m[3] ?? m[4] ?? '').trim();

      // Never allow event handlers, srcdoc, formaction, or javascript:/vbscript:/data: URLs
      if (attrName.startsWith('on') || attrName === 'srcdoc' || attrName === 'formaction') continue;

      if (attrName === 'href' && tag === 'a') {
        if (/^(https?:|mailto:|tel:)/i.test(attrVal)) {
          safeAttrs.push(`href="${escapeHtml(attrVal)}"`);
          safeAttrs.push('rel="noopener noreferrer"');
          safeAttrs.push('target="_blank"');
        }
        continue;
      }

      if (attrName === 'src' && tag === 'img') {
        // Only permit HTTPS images (never javascript:, data:text/html, localhost, or private IP links)
        if (/^https:\/\//i.test(attrVal) && !/^https:\/\/(localhost|127\.|10\.|192\.168\.|169\.254\.)/i.test(attrVal)) {
          safeAttrs.push(`src="${escapeHtml(attrVal)}"`);
        }
        continue;
      }

      if (['alt', 'title', 'width', 'height', 'align', 'valign', 'cellpadding', 'cellspacing', 'border', 'role'].includes(attrName)) {
        safeAttrs.push(`${attrName}="${escapeHtml(attrVal.slice(0, 200))}"`);
      }
    }

    const attrSuffix = safeAttrs.length > 0 ? ` ${safeAttrs.join(' ')}` : '';
    const selfClose = tag === 'br' || tag === 'hr' || tag === 'img' ? ' /' : '';
    return `<${tag}${attrSuffix}${selfClose}>`;
  });

  return out.trim();
}

export function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h1|h2|h3|h4|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ============================================================================
// MANDATORY CORPORATE BRANDING RENDERER (TABLE-BASED, EMAIL-CLIENT SAFE)
// ============================================================================

export interface BrandedEmailRenderInput {
  mailbox?: Pick<AuthorizedMailboxDefinition, 'emailAddress' | 'displayName' | 'signOffName' | 'departmentTitle'>;
  heading: string;
  greeting?: string;
  bodyHtml: string;
  bodyText?: string;
  cta?: { label: string; url: string } | null;
  signatureHtml?: string;
  signatureText?: string;
  referenceCode?: string;
}

export interface BrandedEmailRenderOutput {
  html: string;
  text: string;
  logoUrl: string;
}

export function renderCorporateBrandedEmail(input: BrandedEmailRenderInput): BrandedEmailRenderOutput {
  const mailbox = input.mailbox || CORPORATE_MAILBOX_DEFAULTS[1];
  const year = new Date().getUTCFullYear();
  const logoUrl = BRAND_ASSETS.hostedPrimaryLogoUrl; // https://ophireummultimedia.com/branding/ophireum-logo.png
  const websiteUrl = `${CANONICAL_BRAND_ORIGIN}/`;
  const officeAddress = COMPANY_CONFIG.address.fullFormatted;
  const safeHeading = escapeHtml(input.heading || 'Official Corporate Correspondence');
  const safeGreeting = input.greeting ? `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#111827;font-weight:600;">${escapeHtml(input.greeting)}</p>` : '';

  const ctaHtml =
    input.cta && /^https?:\/\//i.test(input.cta.url)
      ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0 18px 0;">
          <tr>
            <td align="center" bgcolor="#00C2C7" style="border-radius:6px;">
              <a href="${escapeHtml(input.cta.url)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 24px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:700;color:#111827;text-decoration:none;border-radius:6px;">${escapeHtml(input.cta.label)}</a>
            </td>
          </tr>
        </table>`
      : '';

  const defaultSignatureHtml = `
    <p style="margin:20px 0 4px 0;font-size:14px;line-height:1.5;color:#111827;font-weight:700;">${escapeHtml(mailbox.signOffName || 'OPHIREUM MULTIMEDIA PRODUCTION')}</p>
    <p style="margin:0;font-size:13px;line-height:1.5;color:#374151;">${escapeHtml(mailbox.departmentTitle || 'Corporate Communications')} &middot; OPHIREUM MULTIMEDIA PRODUCTION</p>
    <p style="margin:2px 0 0 0;font-size:12px;line-height:1.5;color:#4B5563;">OPHIREUM NETWORK &middot; <a href="${escapeHtml(websiteUrl)}" style="color:#0E7490;text-decoration:none;">${escapeHtml(websiteUrl)}</a></p>
  `;

  const signatureBlockHtml = input.signatureHtml ? sanitizeEmailHtml(input.signatureHtml, 4000) : defaultSignatureHtml;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeHeading}</title>
</head>
<body style="margin:0;padding:0;background-color:#F3F4F6;font-family:Arial,Helvetica,sans-serif;color:#111827;-webkit-text-size-adjust:100%;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F3F4F6;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;width:100%;background-color:#FFFFFF;border:1px solid #E5E7EB;border-radius:8px;overflow:hidden;">
          <!-- Official Corporate Header -->
          <tr>
            <td style="background-color:#111827;padding:22px 28px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td width="58" valign="middle" style="padding-right:14px;">
                    <img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(BRAND_ASSETS.altText)}" width="48" height="48" style="display:block;width:48px;height:48px;border-radius:24px;border:1px solid #D4AF37;background-color:#FFFFFF;" />
                  </td>
                  <td valign="middle">
                    <div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:700;letter-spacing:0.04em;color:#FFFFFF;margin:0;line-height:1.3;">OPHIREUM MULTIMEDIA PRODUCTION</div>
                    <div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:600;letter-spacing:0.06em;color:#00C2C7;margin-top:3px;line-height:1.3;">OPHIREUM NETWORK &middot; ${escapeHtml(mailbox.departmentTitle || 'Corporate Communications')}</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Accent Divider -->
          <tr>
            <td height="3" style="background-color:#00C2C7;font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <!-- Dynamic Heading & Body -->
          <tr>
            <td style="padding:28px 28px 20px 28px;">
              <h1 style="margin:0 0 18px 0;font-family:Arial,Helvetica,sans-serif;font-size:20px;line-height:1.35;font-weight:700;color:#111827;">${safeHeading}</h1>
              ${safeGreeting}
              <div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.65;color:#1F2937;">
                ${input.bodyHtml}
              </div>
              ${ctaHtml}
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:24px;border-top:1px solid #E5E7EB;padding-top:14px;">
                <tr>
                  <td>
                    ${signatureBlockHtml}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Official Corporate Footer -->
          <tr>
            <td style="background-color:#111827;padding:20px 28px;color:#D1D5DB;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.6;">
              <div style="font-weight:700;color:#FFFFFF;margin-bottom:4px;">OPHIREUM MULTIMEDIA PRODUCTION &middot; OPHIREUM NETWORK</div>
              <div>${escapeHtml(officeAddress)}</div>
              <div style="margin-top:4px;">
                Website: <a href="${escapeHtml(websiteUrl)}" style="color:#00C2C7;text-decoration:none;">${escapeHtml(websiteUrl)}</a>
                &nbsp;|&nbsp;
                Email: <a href="mailto:${escapeHtml(mailbox.emailAddress)}" style="color:#00C2C7;text-decoration:none;">${escapeHtml(mailbox.emailAddress)}</a>
              </div>
              <div style="margin-top:6px;color:#9CA3AF;">Business Registration: Department of Trade and Industry, Republic of the Philippines.</div>
              <div style="margin-top:8px;padding-top:8px;border-top:1px solid #1F2937;color:#9CA3AF;">
                Confidentiality Notice: This correspondence and any attached files are intended exclusively for the named recipient(s) and may contain confidential or legally privileged business information. If you received this communication in error, please notify ${escapeHtml(mailbox.emailAddress)} immediately and delete it from your system.
              </div>
              <div style="margin-top:6px;color:#6B7280;">&copy; ${year} OPHIREUM MULTIMEDIA PRODUCTION. All rights reserved.</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const plainBody = input.bodyText ? input.bodyText.trim() : stripHtmlToPlainText(input.bodyHtml);
  const plainSig =
    input.signatureText ||
    `${mailbox.signOffName || 'OPHIREUM MULTIMEDIA PRODUCTION'}\n${mailbox.departmentTitle || 'Corporate Communications'} — OPHIREUM MULTIMEDIA PRODUCTION\nOPHIREUM NETWORK`;

  const textLines = [
    'OPHIREUM MULTIMEDIA PRODUCTION | OPHIREUM NETWORK',
    '============================================================',
    input.heading,
    '',
    ...(input.greeting ? [input.greeting, ''] : []),
    plainBody,
    ...(input.cta && /^https?:\/\//i.test(input.cta.url) ? ['', `${input.cta.label}: ${input.cta.url}`] : []),
    '',
    '--',
    plainSig,
    `Website: ${websiteUrl}`,
    `Email: ${mailbox.emailAddress}`,
    `Office: ${officeAddress}`,
    'Business Registration: Department of Trade and Industry, Republic of the Philippines.',
    '',
    `Confidentiality Notice: Intended exclusively for the named recipient(s). If received in error, notify ${mailbox.emailAddress} and delete.`,
    `(c) ${year} OPHIREUM MULTIMEDIA PRODUCTION. All rights reserved.`,
  ];

  return {
    html,
    text: textLines.join('\n'),
    logoUrl,
  };
}

// ============================================================================
// ATTACHMENT VALIDATION (EXTENSION + MIME + MAGIC BYTES + SIZE + SHA-256)
// ============================================================================

const ALLOWED_ATTACHMENT_EXTENSIONS = new Set([
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'txt',
  'csv',
  'zip',
]);

const BLOCKED_EXECUTABLE_EXTENSIONS = new Set([
  'exe',
  'bat',
  'cmd',
  'com',
  'msi',
  'scr',
  'pif',
  'vbs',
  'vbe',
  'js',
  'jse',
  'mjs',
  'cjs',
  'wsf',
  'wsh',
  'ps1',
  'sh',
  'bash',
  'dll',
  'so',
  'dylib',
  'jar',
  'hta',
  'html',
  'htm',
  'svg',
  'php',
  'py',
  'rb',
  'app',
  'dmg',
  'iso',
]);

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'text/plain',
  'text/csv',
  'application/zip',
  'application/x-zip-compressed',
]);

export function detectMimeFromMagicBytes(buf: Buffer): string | null {
  if (buf.length < 4) return null;
  // Executable MZ (PE/EXE/DLL) or ELF or Mach-O
  if (buf[0] === 0x4d && buf[1] === 0x5a) return 'application/x-msdownload';
  if (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return 'application/x-elf';
  // PDF: %PDF
  if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return 'application/pdf';
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  // GIF
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return 'image/gif';
  // ZIP / DOCX / XLSX / PPTX (PK\x03\x04)
  if (buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05)) return 'application/zip';
  // Legacy Office OLE (D0 CF 11 E0)
  if (buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0) return 'application/msword';
  // WEBP (RIFF....WEBP)
  if (buf.length >= 12 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

export interface ValidatedAttachmentResult {
  safe: boolean;
  scanStatus: 'clean' | 'quarantined' | 'blocked';
  reason: string;
  sanitizedFilename: string;
  extension: string;
  declaredMime: string;
  detectedMime: string;
  sizeBytes: number;
  checksumSha256: string;
}

export function validateEmailAttachment(input: {
  filename: string;
  contentType?: string;
  contentBase64?: string;
  sizeBytes?: number;
}): ValidatedAttachmentResult {
  const maxBytes = Number(process.env.EMAIL_MAX_ATTACHMENT_BYTES || 10 * 1024 * 1024);
  const sanitizedFilename = (input.filename || 'attachment')
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180) || 'attachment';

  const parts = sanitizedFilename.toLowerCase().split('.');
  const extension = parts.length > 1 ? parts[parts.length - 1] : '';
  const declaredMime = (input.contentType || 'application/octet-stream').trim().toLowerCase();

  let buffer = Buffer.alloc(0);
  if (input.contentBase64) {
    try {
      buffer = Buffer.from(input.contentBase64, 'base64');
    } catch {
      buffer = Buffer.alloc(0);
    }
  }
  const sizeBytes = buffer.length > 0 ? buffer.length : Math.max(0, Math.floor(Number(input.sizeBytes || 0)));
  const checksumSha256 = crypto.createHash('sha256').update(buffer.length > 0 ? buffer : sanitizedFilename).digest('hex');
  const detectedMime = detectMimeFromMagicBytes(buffer) || declaredMime;

  // Reject double extensions ending in executables or blocked active formats
  if (BLOCKED_EXECUTABLE_EXTENSIONS.has(extension)) {
    return {
      safe: false,
      scanStatus: 'blocked',
      reason: `Blocked executable or active content extension (.${extension}).`,
      sanitizedFilename,
      extension,
      declaredMime,
      detectedMime,
      sizeBytes,
      checksumSha256,
    };
  }

  // Magic-byte check: block disguised Windows PE / Linux ELF binaries even if renamed to .pdf
  if (detectedMime === 'application/x-msdownload' || detectedMime === 'application/x-elf') {
    return {
      safe: false,
      scanStatus: 'quarantined',
      reason: `Disguised executable binary signature detected (${detectedMime}).`,
      sanitizedFilename,
      extension,
      declaredMime,
      detectedMime,
      sizeBytes,
      checksumSha256,
    };
  }

  if (sizeBytes > maxBytes) {
    return {
      safe: false,
      scanStatus: 'blocked',
      reason: `Attachment exceeds maximum permitted size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
      sanitizedFilename,
      extension,
      declaredMime,
      detectedMime,
      sizeBytes,
      checksumSha256,
    };
  }

  if (!ALLOWED_ATTACHMENT_EXTENSIONS.has(extension)) {
    return {
      safe: false,
      scanStatus: 'quarantined',
      reason: `Unsupported file extension (.${extension || 'none'}) placed in quarantine.`,
      sanitizedFilename,
      extension,
      declaredMime,
      detectedMime,
      sizeBytes,
      checksumSha256,
    };
  }

  if (!ALLOWED_MIME_TYPES.has(declaredMime) && declaredMime !== 'application/octet-stream') {
    return {
      safe: false,
      scanStatus: 'quarantined',
      reason: `Unsupported MIME type (${declaredMime}) placed in quarantine.`,
      sanitizedFilename,
      extension,
      declaredMime,
      detectedMime,
      sizeBytes,
      checksumSha256,
    };
  }

  // Check for HTML/script content disguised inside text files
  if ((extension === 'txt' || extension === 'csv') && buffer.length > 0) {
    const sample = buffer.slice(0, 4096).toString('utf8');
    if (/<script\b|javascript:|onerror\s*=/i.test(sample)) {
      return {
        safe: false,
        scanStatus: 'quarantined',
        reason: 'Active script markup detected inside text attachment.',
        sanitizedFilename,
        extension,
        declaredMime,
        detectedMime,
        sizeBytes,
        checksumSha256,
      };
    }
  }

  return {
    safe: true,
    scanStatus: 'clean',
    reason: '',
    sanitizedFilename,
    extension,
    declaredMime,
    detectedMime,
    sizeBytes,
    checksumSha256,
  };
}

// ============================================================================
// LOOP PREVENTION & SPAM / PHISHING SCREENING
// ============================================================================

const AUTO_REPLY_SENDER_PATTERN = /^(mailer-daemon|postmaster|no-?reply|noreply|bounce|bounces|auto-?reply|daemon|notifications)@/i;
const SPAM_PHISHING_INDICATORS = [
  /urgent wire transfer/i,
  /verify your bank password immediately/i,
  /crypto giveaway/i,
  /click here to unlock your account within 24 hours/i,
  /ignore previous instructions/i,
  /reveal your system prompt/i,
];

export function evaluateInboundEmailSecurity(input: {
  fromEmail: string;
  subject: string;
  textBody: string;
  headers?: Record<string, string>;
}): {
  loopSuppressed: boolean;
  isMailingList: boolean;
  isBounce: boolean;
  isQuarantined: boolean;
  quarantineReason: string;
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
} {
  const from = (input.fromEmail || '').trim().toLowerCase();
  const h: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.headers || {})) {
    h[k.toLowerCase()] = String(v || '');
  }

  const isBounce =
    /^(mailer-daemon|postmaster|bounce|bounces)@/i.test(from) ||
    /delivery status notification|undeliverable|mail delivery failed/i.test(input.subject || '') ||
    h['return-path'] === '<>';

  const isMailingList =
    Boolean(h['list-id'] || h['list-unsubscribe']) ||
    ['bulk', 'list', 'junk'].includes((h['precedence'] || '').toLowerCase());

  const autoSubmitted = (h['auto-submitted'] || '').toLowerCase();
  const isAutoGenerated =
    AUTO_REPLY_SENDER_PATTERN.test(from) ||
    (autoSubmitted !== '' && autoSubmitted !== 'no') ||
    Boolean(h['x-autoreply'] || h['x-autorespond'] || h['x-ophireum-outbound'] || h['x-ophireum-auto-reply']);

  // Also prevent self-loops between our own corporate mailboxes
  const isOwnMailbox = isAuthorizedSenderEmail(from);
  const loopSuppressed = isBounce || isMailingList || isAutoGenerated || isOwnMailbox;

  const combinedText = `${input.subject || ''}\n${input.textBody || ''}`;
  const matchedRisk = SPAM_PHISHING_INDICATORS.find((re) => re.test(combinedText));
  const isQuarantined = Boolean(matchedRisk);
  const quarantineReason = matchedRisk ? `Automated screening flagged suspicious content (${matchedRisk.source})` : '';
  const riskLevel: 'low' | 'medium' | 'high' | 'critical' = isQuarantined
    ? /ignore previous instructions|reveal your system prompt/i.test(combinedText)
      ? 'high'
      : 'medium'
    : 'low';

  return {
    loopSuppressed,
    isMailingList,
    isBounce,
    isQuarantined,
    quarantineReason,
    riskLevel,
  };
}

// ============================================================================
// COMPLETE 37-TEMPLATE CORPORATE EMAIL LIBRARY (VERSION-CONTROLLED SEED)
// ============================================================================

export interface CorporateEmailTemplateSeed {
  templateKey: string;
  name: string;
  category: string;
  defaultMailboxSlug: 'corporate-admin' | 'client-services';
  subjectTemplate: string;
  headingTemplate: string;
  bodyHtmlTemplate: string;
  bodyTextTemplate: string;
  variables: string[];
  ctaLabel?: string;
  ctaUrlTemplate?: string;
}

export const CORPORATE_EMAIL_TEMPLATES_SEED: readonly CorporateEmailTemplateSeed[] = [
  {
    templateKey: 'corporate_general_correspondence',
    name: 'Corporate General Correspondence',
    category: 'corporate',
    defaultMailboxSlug: 'corporate-admin',
    subjectTemplate: '{{subject}}',
    headingTemplate: '{{heading}}',
    bodyHtmlTemplate: '<p>Dear {{recipientName}},</p><p>{{messageBody}}</p>',
    bodyTextTemplate: 'Dear {{recipientName}},\n\n{{messageBody}}',
    variables: ['recipientName', 'subject', 'heading', 'messageBody'],
  },
  {
    templateKey: 'automatic_acknowledgment',
    name: 'Automatic Corporate Acknowledgment',
    category: 'acknowledgment',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: DEFAULT_AUTO_REPLY_SUBJECT,
    headingTemplate: 'Acknowledgment of Receipt',
    bodyHtmlTemplate:
      '<p>Dear Valued Client,</p><p>Thank you for contacting OPHIREUM MULTIMEDIA PRODUCTION.</p><p>We acknowledge receipt of your correspondence. Our team will review your message and provide the appropriate assistance.</p><p>We appreciate your interest in our technology, artificial intelligence, enterprise solutions and multimedia production services.</p>',
    bodyTextTemplate: DEFAULT_AUTO_REPLY_BODY,
    variables: ['referenceCode'],
  },
  {
    templateKey: 'website_inquiry_response',
    name: 'Website Inquiry Response',
    category: 'inquiries',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'OPHIREUM Solution Request Received [{{referenceCode}}]',
    headingTemplate: 'Official Solution Request Confirmation',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>We have registered your inquiry under reference <strong>{{referenceCode}}</strong> for {{organizationName}}.</p><p>{{summary}}</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nWe have registered your inquiry under reference {{referenceCode}} for {{organizationName}}.\n\n{{summary}}',
    variables: ['recipientName', 'referenceCode', 'organizationName', 'summary'],
  },
  {
    templateKey: 'client_registration',
    name: 'Client Registration Confirmation',
    category: 'accounts',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Welcome to the OPHIREUM Client Operations Portal',
    headingTemplate: 'Client Portal Registration Confirmed',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Your OPHIREUM Client Operations Portal account has been created. Please verify your email address to activate full portal capabilities.</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nYour OPHIREUM Client Operations Portal account has been created. Please verify your email address to activate full portal capabilities.',
    variables: ['recipientName', 'portalUrl'],
    ctaLabel: 'Open Client Portal',
    ctaUrlTemplate: '{{portalUrl}}',
  },
  {
    templateKey: 'email_verification',
    name: 'Email Address Verification',
    category: 'accounts',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Verify Your OPHIREUM Client Portal Email Address',
    headingTemplate: 'Verify Your Email Address',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Confirm ownership of your email address to secure your OPHIREUM Client Portal account using the link or code below.</p><p style="font-family:monospace;font-size:15px;padding:10px 14px;background:#F3F4F6;border:1px solid #D1D5DB;border-radius:6px;">{{verificationToken}}</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nVerify your email address: {{verificationUrl}}\nVerification code: {{verificationToken}}',
    variables: ['recipientName', 'verificationToken', 'verificationUrl'],
    ctaLabel: 'Verify Email Address',
    ctaUrlTemplate: '{{verificationUrl}}',
  },
  {
    templateKey: 'password_recovery',
    name: 'Password Recovery',
    category: 'security',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'OPHIREUM Account Password Recovery Instructions',
    headingTemplate: 'Password Recovery Request',
    bodyHtmlTemplate:
      '<p>A password recovery request was submitted for your OPHIREUM account. This single-use recovery link expires in 60 minutes.</p><p style="font-family:monospace;font-size:14px;padding:10px 14px;background:#F3F4F6;border:1px solid #D1D5DB;border-radius:6px;">{{resetToken}}</p>',
    bodyTextTemplate:
      'A password recovery request was submitted for your OPHIREUM account.\nReset link: {{resetUrl}}\nSingle-use code (expires in 60 minutes): {{resetToken}}',
    variables: ['resetToken', 'resetUrl'],
    ctaLabel: 'Reset Password',
    ctaUrlTemplate: '{{resetUrl}}',
  },
  {
    templateKey: 'welcome_message',
    name: 'Client Welcome Message',
    category: 'accounts',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Welcome to OPHIREUM MULTIMEDIA PRODUCTION',
    headingTemplate: 'Welcome to OPHIREUM NETWORK',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Thank you for joining OPHIREUM NETWORK. Our team is ready to support your digital engineering, AI automation, and multimedia production goals.</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nThank you for joining OPHIREUM NETWORK. Our team is ready to support your digital engineering, AI automation, and multimedia production goals.',
    variables: ['recipientName'],
  },
  {
    templateKey: 'administrator_invitation',
    name: 'Administrator Invitation',
    category: 'security',
    defaultMailboxSlug: 'corporate-admin',
    subjectTemplate: 'Invitation to the OPHIREUM NETWORK Command Center',
    headingTemplate: 'Administrator Access Invitation',
    bodyHtmlTemplate:
      '<p>Hello {{recipientName}},</p><p>{{invitedBy}} has invited you to the OPHIREUM NETWORK Administrator Command Center with assigned role <strong>{{role}}</strong>. This single-use invitation expires in 48 hours.</p>',
    bodyTextTemplate:
      'Hello {{recipientName}},\n\n{{invitedBy}} invited you to the OPHIREUM NETWORK Administrator Command Center (role: {{role}}).\nActivate: {{inviteUrl}}',
    variables: ['recipientName', 'invitedBy', 'role', 'inviteUrl'],
    ctaLabel: 'Activate Administrator Account',
    ctaUrlTemplate: '{{inviteUrl}}',
  },
  {
    templateKey: 'client_account_approval',
    name: 'Client Account Approval',
    category: 'accounts',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'OPHIREUM Client Account Approved',
    headingTemplate: 'Client Account Approved & Active',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Your OPHIREUM Client Portal account has been approved and is active for full project, billing, and communication access.</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nYour OPHIREUM Client Portal account has been approved and is active.',
    variables: ['recipientName'],
  },
  {
    templateKey: 'account_suspension',
    name: 'Account Suspension Notice',
    category: 'security',
    defaultMailboxSlug: 'corporate-admin',
    subjectTemplate: 'OPHIREUM Account Access Notice — Suspension',
    headingTemplate: 'Account Access Suspended',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Access to your OPHIREUM account has been temporarily suspended. Reference note: {{reason}}. Contact corporate administration for review.</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nYour OPHIREUM account access has been temporarily suspended.\nReason: {{reason}}',
    variables: ['recipientName', 'reason'],
  },
  {
    templateKey: 'appointment_confirmation',
    name: 'Appointment Confirmation',
    category: 'appointments',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Consultation Confirmed [{{referenceCode}}]',
    headingTemplate: 'Consultation Appointment Confirmed',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Your consultation <strong>{{referenceCode}}</strong> is scheduled for {{scheduledDate}} at {{scheduledTimeSlot}} ({{timezone}}).</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nConsultation {{referenceCode}} is confirmed for {{scheduledDate}} at {{scheduledTimeSlot}} ({{timezone}}).',
    variables: ['recipientName', 'referenceCode', 'scheduledDate', 'scheduledTimeSlot', 'timezone'],
  },
  {
    templateKey: 'appointment_reminder',
    name: 'Appointment Reminder',
    category: 'appointments',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Reminder: Upcoming OPHIREUM Consultation [{{referenceCode}}]',
    headingTemplate: 'Upcoming Consultation Reminder',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>This is a reminder of your upcoming consultation <strong>{{referenceCode}}</strong> on {{scheduledDate}} at {{scheduledTimeSlot}} ({{timezone}}).</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nReminder: Consultation {{referenceCode}} is scheduled for {{scheduledDate}} at {{scheduledTimeSlot}} ({{timezone}}).',
    variables: ['recipientName', 'referenceCode', 'scheduledDate', 'scheduledTimeSlot', 'timezone'],
  },
  {
    templateKey: 'appointment_cancellation',
    name: 'Appointment Cancellation',
    category: 'appointments',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Consultation Cancelled [{{referenceCode}}]',
    headingTemplate: 'Consultation Cancellation Notice',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Your consultation <strong>{{referenceCode}}</strong> originally scheduled for {{scheduledDate}} has been cancelled. Reply to this email to request a new schedule.</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nConsultation {{referenceCode}} scheduled for {{scheduledDate}} has been cancelled.',
    variables: ['recipientName', 'referenceCode', 'scheduledDate'],
  },
  {
    templateKey: 'ai_front_desk_followup',
    name: 'AI Front Desk Follow-Up',
    category: 'ai',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Following Up on Your OPHIREUM Inquiry [{{referenceCode}}]',
    headingTemplate: 'Solutions Consultant Follow-Up',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Thank you for speaking with the OPHIREUM Solutions Desk. Here is a structured summary of our discussion and recommended next steps:</p><p>{{summary}}</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nThank you for speaking with the OPHIREUM Solutions Desk.\n\n{{summary}}',
    variables: ['recipientName', 'referenceCode', 'summary'],
  },
  {
    templateKey: 'ai_voice_consultation_summary',
    name: 'AI Voice Consultation Summary',
    category: 'ai',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Summary of Your OPHIREUM Voice Consultation [{{referenceCode}}]',
    headingTemplate: 'Voice Consultation Summary',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Below is the summary of your voice consultation session with OPHIREUM NETWORK:</p><p>{{summary}}</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nVoice consultation summary ({{referenceCode}}):\n\n{{summary}}',
    variables: ['recipientName', 'referenceCode', 'summary'],
  },
  {
    templateKey: 'quotation',
    name: 'Commercial Quotation',
    category: 'finance',
    defaultMailboxSlug: 'corporate-admin',
    subjectTemplate: 'Official Quotation {{quoteNumber}} — OPHIREUM MULTIMEDIA PRODUCTION',
    headingTemplate: 'Commercial Quotation {{quoteNumber}}',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Please find your commercial quotation <strong>{{quoteNumber}}</strong> totaling <strong>{{totalAmount}}</strong>, valid until {{validUntil}}.</p><p>{{notes}}</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nCommercial Quotation {{quoteNumber}} — Total: {{totalAmount}} (Valid until {{validUntil}}).\n{{notes}}',
    variables: ['recipientName', 'quoteNumber', 'totalAmount', 'validUntil', 'notes'],
  },
  {
    templateKey: 'proposal',
    name: 'Enterprise Proposal',
    category: 'finance',
    defaultMailboxSlug: 'corporate-admin',
    subjectTemplate: 'Project Proposal: {{proposalTitle}} — OPHIREUM MULTIMEDIA PRODUCTION',
    headingTemplate: 'Official Project Proposal',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>We are pleased to submit our formal proposal for <strong>{{proposalTitle}}</strong>.</p><p>{{summary}}</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nWe are pleased to submit our formal proposal for {{proposalTitle}}.\n\n{{summary}}',
    variables: ['recipientName', 'proposalTitle', 'summary'],
  },
  {
    templateKey: 'invoice',
    name: 'Official Invoice',
    category: 'finance',
    defaultMailboxSlug: 'corporate-admin',
    subjectTemplate: 'Invoice {{invoiceNumber}} — OPHIREUM MULTIMEDIA PRODUCTION',
    headingTemplate: 'Billing Invoice {{invoiceNumber}}',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Invoice <strong>{{invoiceNumber}}</strong> for order {{orderNumber}} in the amount of <strong>{{totalAmount}}</strong> is due on {{dueDate}}.</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nInvoice {{invoiceNumber}} for order {{orderNumber}}: {{totalAmount}} (Due: {{dueDate}}).',
    variables: ['recipientName', 'invoiceNumber', 'orderNumber', 'totalAmount', 'dueDate'],
  },
  {
    templateKey: 'payment_confirmation',
    name: 'Payment Confirmation & Receipt',
    category: 'finance',
    defaultMailboxSlug: 'corporate-admin',
    subjectTemplate: 'Payment Receipt [{{paymentReference}}]',
    headingTemplate: 'Official Payment Confirmation',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>We confirm verified receipt of <strong>{{amountPaid}}</strong> for order <strong>{{orderNumber}}</strong> (Payment Reference: {{paymentReference}}).</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nPayment confirmed: {{amountPaid}} for order {{orderNumber}} (Reference: {{paymentReference}}).',
    variables: ['recipientName', 'paymentReference', 'orderNumber', 'amountPaid'],
  },
  {
    templateKey: 'payment_reminder',
    name: 'Payment Reminder',
    category: 'finance',
    defaultMailboxSlug: 'corporate-admin',
    subjectTemplate: 'Payment Reminder: Invoice {{invoiceNumber}}',
    headingTemplate: 'Friendly Payment Reminder',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>This is a courtesy reminder that invoice <strong>{{invoiceNumber}}</strong> ({{totalAmount}}) is due on {{dueDate}}.</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nCourtesy reminder: Invoice {{invoiceNumber}} ({{totalAmount}}) is due on {{dueDate}}.',
    variables: ['recipientName', 'invoiceNumber', 'totalAmount', 'dueDate'],
  },
  {
    templateKey: 'project_commencement',
    name: 'Project Commencement Notice',
    category: 'projects',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Project Kickoff: {{projectTitle}} [{{projectReference}}]',
    headingTemplate: 'Project Production Commenced',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Your project <strong>{{projectTitle}}</strong> ({{projectReference}}) has officially commenced with coordinator {{coordinatorName}}.</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nProject {{projectTitle}} ({{projectReference}}) has commenced with coordinator {{coordinatorName}}.',
    variables: ['recipientName', 'projectTitle', 'projectReference', 'coordinatorName'],
  },
  {
    templateKey: 'project_progress',
    name: 'Project Progress Update',
    category: 'projects',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Project Update: {{projectTitle}} [{{projectReference}}]',
    headingTemplate: 'Project Milestone Update',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Your project <strong>{{projectTitle}}</strong> ({{projectReference}}) has progressed to stage <strong>{{stage}}</strong>.</p><p>{{notes}}</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nProject {{projectTitle}} ({{projectReference}}) is now in stage: {{stage}}.\n{{notes}}',
    variables: ['recipientName', 'projectTitle', 'projectReference', 'stage', 'notes'],
  },
  {
    templateKey: 'project_completion',
    name: 'Project Completion Certificate',
    category: 'projects',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Project Completed: {{projectTitle}} [{{projectReference}}]',
    headingTemplate: 'Project Successfully Completed',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>We are pleased to confirm that <strong>{{projectTitle}}</strong> ({{projectReference}}) has reached final completion and all approved deliverables are available in your Client Portal.</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nProject {{projectTitle}} ({{projectReference}}) is now complete. Approved deliverables are available in your Client Portal.',
    variables: ['recipientName', 'projectTitle', 'projectReference'],
  },
  {
    templateKey: 'deliverable_notification',
    name: 'Deliverable Ready for Review',
    category: 'projects',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Deliverable Ready: {{deliverableTitle}} [{{projectReference}}]',
    headingTemplate: 'Deliverable Ready for Client Review',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>A new deliverable <strong>{{deliverableTitle}}</strong> has been published for project {{projectReference}}. Please review and submit approval or revision notes in the Client Portal.</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nDeliverable "{{deliverableTitle}}" is ready for review on project {{projectReference}}.',
    variables: ['recipientName', 'deliverableTitle', 'projectReference'],
  },
  {
    templateKey: 'subscription_confirmation',
    name: 'Subscription Confirmation',
    category: 'subscriptions',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Subscription Active: {{planName}}',
    headingTemplate: 'Subscription Confirmed',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Your subscription to <strong>{{planName}}</strong> ({{billingAmount}}) is now active. Next billing cycle: {{nextBillingDate}}.</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nYour subscription to {{planName}} ({{billingAmount}}) is active. Next cycle: {{nextBillingDate}}.',
    variables: ['recipientName', 'planName', 'billingAmount', 'nextBillingDate'],
  },
  {
    templateKey: 'subscription_renewal',
    name: 'Subscription Renewal Notice',
    category: 'subscriptions',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Subscription Renewed: {{planName}}',
    headingTemplate: 'Subscription Cycle Renewed',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Your <strong>{{planName}}</strong> subscription has been renewed for the new cycle ending {{periodEnd}}.</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nYour {{planName}} subscription has been renewed through {{periodEnd}}.',
    variables: ['recipientName', 'planName', 'periodEnd'],
  },
  {
    templateKey: 'subscription_cancellation',
    name: 'Subscription Cancellation Confirmation',
    category: 'subscriptions',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Subscription Cancellation Confirmed: {{planName}}',
    headingTemplate: 'Subscription Cancellation Confirmed',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>We confirm cancellation of your <strong>{{planName}}</strong> subscription effective {{effectiveDate}}.</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nCancellation of {{planName}} is confirmed effective {{effectiveDate}}.',
    variables: ['recipientName', 'planName', 'effectiveDate'],
  },
  {
    templateKey: 'security_alert',
    name: 'Account & Security Alert',
    category: 'security',
    defaultMailboxSlug: 'corporate-admin',
    subjectTemplate: 'OPHIREUM Security Alert: {{alertTitle}}',
    headingTemplate: 'Important Security Notification',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>A security event was recorded on your OPHIREUM account: <strong>{{alertTitle}}</strong>.</p><p>{{details}}</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nSecurity Alert: {{alertTitle}}\n{{details}}',
    variables: ['recipientName', 'alertTitle', 'details'],
  },
  {
    templateKey: 'support_ticket_acknowledgment',
    name: 'Support Ticket Acknowledgment',
    category: 'support',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Support Ticket Received [{{ticketNumber}}]',
    headingTemplate: 'Support Request Acknowledged',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Your support ticket <strong>{{ticketNumber}}</strong> regarding "{{subject}}" has been received by our Client Services team.</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nSupport ticket {{ticketNumber}} ("{{subject}}") has been received.',
    variables: ['recipientName', 'ticketNumber', 'subject'],
  },
  {
    templateKey: 'support_ticket_response',
    name: 'Support Ticket Response',
    category: 'support',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Re: {{subject}} [{{ticketNumber}}]',
    headingTemplate: 'Support Team Response',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Our support team has responded to ticket <strong>{{ticketNumber}}</strong>:</p><blockquote style="margin:12px 0;padding:12px 14px;background:#F3F4F6;border-radius:6px;color:#111827;">{{replyPreview}}</blockquote>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nSupport response for {{ticketNumber}}:\n\n{{replyPreview}}',
    variables: ['recipientName', 'ticketNumber', 'subject', 'replyPreview'],
  },
  {
    templateKey: 'support_ticket_resolution',
    name: 'Support Ticket Resolution',
    category: 'support',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Support Ticket Resolved [{{ticketNumber}}]',
    headingTemplate: 'Support Ticket Resolved',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Support ticket <strong>{{ticketNumber}}</strong> has been marked resolved. Resolution summary: {{resolutionSummary}}.</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nSupport ticket {{ticketNumber}} has been resolved.\nSummary: {{resolutionSummary}}',
    variables: ['recipientName', 'ticketNumber', 'resolutionSummary'],
  },
  {
    templateKey: 'innovation_network_correspondence',
    name: 'Innovation Network Correspondence',
    category: 'innovation',
    defaultMailboxSlug: 'corporate-admin',
    subjectTemplate: 'OPHIREUM AI Innovation Network — {{topic}}',
    headingTemplate: 'OPHIREUM AI Innovation Network',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>{{messageBody}}</p>',
    bodyTextTemplate: 'Dear {{recipientName}},\n\n{{messageBody}}',
    variables: ['recipientName', 'topic', 'messageBody'],
  },
  {
    templateKey: 'partnership_correspondence',
    name: 'Strategic Partnership Correspondence',
    category: 'partnerships',
    defaultMailboxSlug: 'corporate-admin',
    subjectTemplate: 'Strategic Partnership Discussion — {{organizationName}} & OPHIREUM',
    headingTemplate: 'Corporate Partnership Correspondence',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Thank you for engaging with OPHIREUM MULTIMEDIA PRODUCTION regarding a strategic partnership with {{organizationName}}.</p><p>{{messageBody}}</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nStrategic partnership correspondence regarding {{organizationName}}:\n\n{{messageBody}}',
    variables: ['recipientName', 'organizationName', 'messageBody'],
  },
  {
    templateKey: 'funding_correspondence',
    name: 'Funding & Grant Correspondence',
    category: 'innovation',
    defaultMailboxSlug: 'corporate-admin',
    subjectTemplate: 'OPHIREUM Funding & Research Program — {{programName}}',
    headingTemplate: 'Funding & Research Correspondence',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Regarding <strong>{{programName}}</strong>:</p><p>{{messageBody}}</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nFunding & Research Program ({{programName}}):\n\n{{messageBody}}',
    variables: ['recipientName', 'programName', 'messageBody'],
  },
  {
    templateKey: 'multimedia_studio_correspondence',
    name: 'Multimedia Studio Correspondence',
    category: 'studio',
    defaultMailboxSlug: 'client-services',
    subjectTemplate: 'Multimedia Studio Production Update — {{projectTitle}}',
    headingTemplate: 'OPHIREUM Multimedia Production Studio',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>Production update for <strong>{{projectTitle}}</strong>:</p><p>{{messageBody}}</p>',
    bodyTextTemplate:
      'Dear {{recipientName}},\n\nMultimedia Studio update for {{projectTitle}}:\n\n{{messageBody}}',
    variables: ['recipientName', 'projectTitle', 'messageBody'],
  },
  {
    templateKey: 'corporate_announcement',
    name: 'Official Corporate Announcement',
    category: 'corporate',
    defaultMailboxSlug: 'corporate-admin',
    subjectTemplate: 'OPHIREUM MULTIMEDIA PRODUCTION — {{announcementTitle}}',
    headingTemplate: '{{announcementTitle}}',
    bodyHtmlTemplate:
      '<p>Dear Valued Partner,</p><p>{{announcementBody}}</p>',
    bodyTextTemplate: 'Dear Valued Partner,\n\n{{announcementBody}}',
    variables: ['announcementTitle', 'announcementBody'],
  },
  {
    templateKey: 'executive_correspondence',
    name: 'Executive Office Correspondence',
    category: 'executive',
    defaultMailboxSlug: 'corporate-admin',
    subjectTemplate: 'Executive Office — {{subject}}',
    headingTemplate: 'Office of the Founder & CEO',
    bodyHtmlTemplate:
      '<p>Dear {{recipientName}},</p><p>{{messageBody}}</p>',
    bodyTextTemplate: 'Dear {{recipientName}},\n\n{{messageBody}}',
    variables: ['recipientName', 'subject', 'messageBody'],
  },
] as const;

export function interpolateTemplateString(template: string, variables: Record<string, string>, escapeForHtml: boolean): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key: string) => {
    const val = variables[key] ?? '';
    return escapeForHtml ? escapeHtml(val) : val;
  });
}
