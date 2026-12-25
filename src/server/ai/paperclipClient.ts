import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIPv4 } from 'node:net';

export const PAPERCLIP_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type PaperclipConfig = {
  origin: URL;
  companyId: string;
  token: string;
  agentIds: Record<string, string>;
  writesEnabled: boolean;
};
export type RemoteAgent = { id: string; name: string; status: string };
export type PaperclipDirectory = { company: { id: string; name: string }; agents: RemoteAgent[] };
export type PaperclipIssue = { id: string; companyId: string; assigneeAgentId: string | null; status: string; title: string };
export type PaperclipTransport = (config: PaperclipConfig, method: 'GET' | 'POST', path: string, body?: object) => Promise<unknown>;

const denied = new BlockList();
for (const [net, mask] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) denied.addSubnet(net, mask, 'ipv4');

export function isPublicPaperclipAddress(ip: string): boolean {
  return isIPv4(ip) && !denied.check(ip, 'ipv4');
}

export function readPaperclipConfig(env: NodeJS.ProcessEnv): PaperclipConfig | null {
  try {
    if (env.PAPERCLIP_ENABLED !== 'true') return null;
    const origin = new URL(env.PAPERCLIP_BASE_URL || '');
    if (origin.protocol !== 'https:' || origin.username || origin.password || origin.port ||
        origin.pathname !== '/' || origin.search || origin.hash ||
        !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(origin.hostname) ||
        /^\d+(?:\.\d+)+$/.test(origin.hostname) ||
        /\.(localhost|local|internal|test|invalid|example|onion)$/i.test(origin.hostname)) return null;
    const companyId = (env.PAPERCLIP_COMPANY_ID || '').trim().toLowerCase();
    const token = (env.PAPERCLIP_API_TOKEN || '').trim();
    if (!PAPERCLIP_UUID.test(companyId) || !token || token.length > 8192 || /\s/.test(token)) return null;
    const raw: unknown = JSON.parse(env.PAPERCLIP_AGENT_MAP_JSON || '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const entries = Object.entries(raw);
    if (entries.length > 43 || entries.some(([code, id]) =>
      !/^(A(?:[01]\d|2[0-4])|I(?:0[1-9]|1[0-8]))$/.test(code) ||
      typeof id !== 'string' || !PAPERCLIP_UUID.test(id))) return null;
    const agentIds = Object.fromEntries(entries.map(([code, id]) => [code, String(id).toLowerCase()]));
    if (new Set(Object.values(agentIds)).size !== entries.length) return null;
    return { origin, companyId, token, agentIds, writesEnabled: env.PAPERCLIP_TASK_WRITES_ENABLED === 'true' };
  } catch { return null; }
}

/** Server-only, fixed host and route paths; never follow redirects or forward headers from callers. */
export const httpsPaperclipTransport: PaperclipTransport = async (config, method, path, body) => {
  const target = new URL(path, config.origin);
  if (!path.startsWith('/api/') || target.origin !== config.origin.origin) throw new Error('Paperclip route denied');
  const signal = AbortSignal.timeout(7000);
  const records = await new Promise<{ address: string; family: number }[]>((resolve, reject) => {
    const abort = () => reject(new Error('Paperclip DNS timeout'));
    signal.addEventListener('abort', abort, { once: true });
    lookup(config.origin.hostname, { all: true, family: 4 }).then(
      addresses => { signal.removeEventListener('abort', abort); resolve(addresses); },
      error => { signal.removeEventListener('abort', abort); reject(error); },
    );
  });
  if (!records.length || records.some(a => !isPublicPaperclipAddress(a.address))) throw new Error('Paperclip DNS denied');
  const address = records[0].address;
  const payload = body ? JSON.stringify(body) : undefined;
  return new Promise((resolve, reject) => {
    // Pin the validated IPv4 address, preserving original hostname for TLS certificate validation and Host.
    const req = request(target, {
      method, signal, family: 4, agent: false, rejectUnauthorized: true,
      lookup: (_host, _options, callback) => callback(null, address, 4),
      headers: {
        Authorization: 'Bearer ' + config.token,
        Accept: 'application/json',
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
      },
    }, res => {
      if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300 ||
          !/^application\/(?:[^;]+\+)?json\b/i.test(String(res.headers['content-type'] || ''))) {
        res.destroy(); reject(new Error('Paperclip API rejected')); return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 1024 * 1024) { res.destroy(); reject(new Error('Paperclip response too large')); }
        else chunks.push(chunk);
      });
      res.on('error', reject);
      res.on('aborted', () => reject(new Error('Paperclip response aborted')));
      res.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch { reject(new Error('Paperclip invalid JSON')); }
      });
    });
    req.on('error', reject);
    req.end(payload);
  });
};

function obj(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Paperclip response shape mismatch');
  return value as Record<string, unknown>;
}
function id(value: unknown): string {
  if (typeof value !== 'string' || !PAPERCLIP_UUID.test(value)) throw new Error('Paperclip response ID mismatch');
  return value.toLowerCase();
}
function label(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 256) throw new Error('Paperclip response label mismatch');
  return value;
}
export function canAssignPaperclipAgent(agent: RemoteAgent | undefined): boolean {
  return Boolean(agent && ['active', 'idle'].includes(agent.status));
}

export class PaperclipClient {
  private config: PaperclipConfig;
  private transport: PaperclipTransport;
  constructor(config: PaperclipConfig, transport: PaperclipTransport = httpsPaperclipTransport) {
    this.config = config; this.transport = transport;
  }
  async directory(): Promise<PaperclipDirectory> {
    const root = '/api/companies/' + this.config.companyId;
    const company = obj(await this.transport(this.config, 'GET', root));
    if (id(company.id) !== this.config.companyId) throw new Error('Paperclip company mismatch');
    const value = await this.transport(this.config, 'GET', root + '/agents');
    if (!Array.isArray(value) || value.length > 1000) throw new Error('Paperclip agent list mismatch');
    const agents = value.map(raw => {
      const agent = obj(raw);
      if (id(agent.companyId) !== this.config.companyId) throw new Error('Paperclip agent company mismatch');
      return { id: id(agent.id), name: label(agent.name), status: label(agent.status) };
    });
    if (new Set(agents.map(a => a.id)).size !== agents.length) throw new Error('Paperclip duplicate agent');
    return { company: { id: this.config.companyId, name: label(company.name) }, agents };
  }
  async issue(issueId: string): Promise<PaperclipIssue> {
    const issue = this.parseIssue(await this.transport(this.config, 'GET', '/api/issues/' + id(issueId)));
    if (issue.id !== id(issueId)) throw new Error('Paperclip issue ID mismatch');
    return issue;
  }
  async createIssue(agentId: string, requestId: string, title: string, description: string): Promise<PaperclipIssue> {
    if (!this.config.writesEnabled || !Object.values(this.config.agentIds).includes(agentId)) throw new Error('Paperclip writes denied');
    const issue = this.parseIssue(await this.transport(this.config, 'POST', '/api/companies/' + this.config.companyId + '/issues', {
      title: '[OMP ' + id(requestId) + '] ' + title,
      description,
      assigneeAgentId: id(agentId),
      status: 'todo', priority: 'medium',
    }));
    if (issue.assigneeAgentId !== agentId || issue.title !== '[OMP ' + id(requestId) + '] ' + title) throw new Error('Paperclip issue assignee mismatch');
    return issue;
  }
  private parseIssue(value: unknown): PaperclipIssue {
    const issue = obj(value);
    if (id(issue.companyId) !== this.config.companyId) throw new Error('Paperclip issue company mismatch');
    return { id: id(issue.id), companyId: this.config.companyId,
      assigneeAgentId: issue.assigneeAgentId == null ? null : id(issue.assigneeAgentId),
      status: label(issue.status), title: label(issue.title) };
  }
}
