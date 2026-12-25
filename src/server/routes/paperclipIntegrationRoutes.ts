import { Router } from 'express';
import type { AuthenticatedAdminRequest, AdminAuthService } from '../auth';

export interface PaperclipStatus {
  success: true;
  provider: 'paperclip';
  status: 'disabled' | 'unconfigured' | 'configured' | 'unreachable';
  connectionMode: 'read_only';
  reachable: boolean;
  companyIdConfigured: boolean;
  authenticationConfigured: boolean;
}

function configuredHttpsEndpoint(raw: string): URL | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/' || url.port) return null;
    // Outbound requests are restricted to operator-approved public DNS hostnames.
    // Local/private addressing and arbitrary URL paths are rejected to reduce SSRF risk.
    const hostname = url.hostname.toLowerCase();
    if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local') ||
      hostname.endsWith('.internal') || /^[0-9.]+$/.test(hostname) || hostname.includes(':') ||
      !hostname.includes('.')) return null;
    return url;
  } catch {
    return null;
  }
}

/**
 * Read-only integration setup contract. No external request is made by this endpoint:
 * vendor API versions, credentials and transport security must be independently
 * verified before enabling outbound operations.
 */
export function createPaperclipIntegrationRouter(authService: AdminAuthService): Router {
  const router = Router();
  router.get('/status', authService.requirePermission('ai.read'), (_req: AuthenticatedAdminRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const enabled = process.env.PAPERCLIP_ENABLED === 'true';
    const endpoint = configuredHttpsEndpoint((process.env.PAPERCLIP_BASE_URL || '').trim());
    const companyId = Boolean((process.env.PAPERCLIP_COMPANY_ID || '').trim());
    const token = Boolean((process.env.PAPERCLIP_API_TOKEN || '').trim());
    const status: PaperclipStatus = {
      success: true,
      provider: 'paperclip',
      status: !enabled ? 'disabled' : endpoint && companyId && token ? 'configured' : 'unconfigured',
      connectionMode: 'read_only',
      reachable: false,
      companyIdConfigured: companyId,
      authenticationConfigured: token,
    };
    res.status(200).json(status);
  });
  return router;
}
