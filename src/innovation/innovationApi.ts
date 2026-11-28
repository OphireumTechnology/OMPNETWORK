import { apiUrl } from '../lib/apiClient';
import { getPortalToken } from '../portal/portalApi';

export async function innovationFetch<T = any>(
  path: string,
  options?: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    includePortalAuth?: boolean;
  }
): Promise<{ ok: boolean; status: number; data: T & { success?: boolean; error?: string } }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'fetch',
  };
  if (options?.includePortalAuth) {
    const token = getPortalToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const res = await fetch(apiUrl(`/api/innovation${cleanPath}`), {
    method: options?.method || 'GET',
    credentials: 'include',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { success?: boolean; error?: string };
  return { ok: res.ok, status: res.status, data };
}
