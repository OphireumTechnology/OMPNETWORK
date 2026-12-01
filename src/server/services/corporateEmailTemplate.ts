import { COMPANY_CONFIG } from '../../data/companyConfig';
import { BRAND_ASSETS, CANONICAL_BRAND_ORIGIN } from '../../data/brandAssets';
import { escapeHtml } from '../validation';

const identity = 'Corporate Administration Office';
const email = 'admin@ophireummultimedia.com';
const notice = 'This correspondence may contain confidential information intended solely for the designated recipient. If received in error, please notify the sender and delete the message.';

export function renderCorporateEmail(subject: string, message: string): { html: string; text: string } {
  const year = new Date().getUTCFullYear();
  const body = escapeHtml(message).replace(/\r\n|\r|\n/g, '<br/>');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;background:#F3F4F6;font-family:Arial,Helvetica,sans-serif;color:#111827;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F3F4F6;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#ffffff;">
<tr><td align="center" style="background:#111827;padding:28px 20px;border-bottom:4px solid #00C2C7;">
<img src="${escapeHtml(BRAND_ASSETS.hostedPrimaryLogoUrl)}" alt="${escapeHtml(BRAND_ASSETS.altText)}" width="96" height="96" style="display:block;margin:0 auto 16px;border:0;">
<div style="color:#ffffff;font-size:19px;font-weight:bold;">${escapeHtml(COMPANY_CONFIG.name)}</div>
<div style="color:#00C2C7;font-size:13px;margin-top:8px;">${escapeHtml(COMPANY_CONFIG.platformName)}</div></td></tr>
<tr><td style="padding:28px 24px;font-size:15px;line-height:1.65;overflow-wrap:anywhere;">
<h1 style="font-size:21px;line-height:1.35;margin:0 0 20px;">${escapeHtml(subject)}</h1>
<div>${body}</div>
<p style="margin-top:28px;">Best regards,<br/><strong>${identity}</strong><br/>${escapeHtml(COMPANY_CONFIG.name)}</p>
<p><a href="${CANONICAL_BRAND_ORIGIN}/" style="display:inline-block;background:#111827;color:#ffffff;padding:12px 20px;text-decoration:none;">Visit our official website</a></p>
</td></tr><tr><td style="background:#F3F4F6;padding:24px;font-size:12px;line-height:1.6;color:#374151;">
<strong>${escapeHtml(COMPANY_CONFIG.name)}</strong><br/>DTI-registered business · Republic of the Philippines<br/>${escapeHtml(COMPANY_CONFIG.address.fullFormatted)}<br/>
<a href="mailto:${email}" style="color:#005F63;">${email}</a><br/><a href="${CANONICAL_BRAND_ORIGIN}/" style="color:#005F63;">${CANONICAL_BRAND_ORIGIN}</a>
<p>${notice}</p><p>© ${year} ${escapeHtml(COMPANY_CONFIG.name)}</p></td></tr>
</table></td></tr></table></body></html>`;
  return { html, text: [message, '', 'Best regards,', identity, COMPANY_CONFIG.name, COMPANY_CONFIG.platformName, COMPANY_CONFIG.address.fullFormatted, email, CANONICAL_BRAND_ORIGIN, 'DTI-registered business · Republic of the Philippines', notice, `© ${year} ${COMPANY_CONFIG.name}`].join('\n') };
}
