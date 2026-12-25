import { createHash } from 'node:crypto';
import type { PgQueryable, PostgresPoolManager } from '../db/postgresPool';
import type { PaperclipConfig } from './paperclipClient';

export const PAPERCLIP_TEMPLATES = {
  public_site_review: { title: 'Review OMP public website', description: 'Review already public content at https://ophireummultimedia.com/. Return a written accessibility, clarity and usability assessment. Do not log in, modify systems, collect personal data, contact anyone or perform purchases.' },
  content_plan: { title: 'Draft a content strategy', description: 'Create an internal draft content plan for Ophireum Multimedia Production using public information only. Do not publish, send messages, use customer records or make commitments.' },
  engineering_plan: { title: 'Draft an engineering improvement plan', description: 'Produce an internal advisory plan for improving OMP website reliability and accessibility. Use public information only. Do not access private repositories, change code, deploy or run security scans.' },
} as const;
export type TemplateKey = keyof typeof PAPERCLIP_TEMPLATES;
export function isPaperclipTemplate(value: unknown): value is TemplateKey {
  return typeof value === 'string' && Object.hasOwn(PAPERCLIP_TEMPLATES, value);
}
export type TaskState = 'pending' | 'rejected' | 'submitting' | 'submitted' | 'uncertain';
export interface TaskRow {
  id: string; agent_code: string; remote_agent_id: string; template_key: string;
  requested_by: string; reviewed_by: string | null; state: TaskState;
  created_at: Date; reviewed_at: Date | null; updated_at: Date; remote_issue_id: string | null;
}
export function paperclipScope(config: PaperclipConfig): string {
  return createHash('sha256').update(config.origin.origin + '\n' + config.companyId).digest('hex');
}
const TABLE = 'omp_paperclip.task_requests';
const COLUMNS = 'id, agent_code, remote_agent_id, template_key, requested_by, reviewed_by, state, created_at, reviewed_at, updated_at, remote_issue_id';
export class PaperclipTaskStore {
  private pool: PostgresPoolManager;
  constructor(pool: PostgresPoolManager) { this.pool = pool; }
  async available(): Promise<boolean> {
    try { await this.pool.query('SELECT id FROM ' + TABLE + ' LIMIT 0'); return true; }
    catch { return false; }
  }
  async list(scope: string): Promise<TaskRow[]> {
    return (await this.pool.query<TaskRow>('SELECT ' + COLUMNS + ' FROM ' + TABLE + ' WHERE scope_key=$1 ORDER BY created_at DESC LIMIT 100', [scope])).rows;
  }
  async find(scope: string, id: string): Promise<TaskRow | undefined> {
    return (await this.pool.query<TaskRow>('SELECT ' + COLUMNS + ' FROM ' + TABLE + ' WHERE scope_key=$1 AND id=$2', [scope, id])).rows[0];
  }
  async propose(scope: string, id: string, code: string, agentId: string, template: TemplateKey, actor: string): Promise<TaskRow | undefined> {
    return this.pool.withTransaction(async tx => {
      // Serialize proposal/dispatch count limits per configured company, across replicas.
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [scope]);
      const existing = (await tx.query<TaskRow>('SELECT ' + COLUMNS + ' FROM ' + TABLE + ' WHERE id=$1 AND scope_key=$2', [id, scope])).rows[0];
      if (existing) return existing.requested_by === actor && existing.agent_code === code && existing.template_key === template && existing.remote_agent_id === agentId ? existing : undefined;
      const pending = await tx.query<{ count: string }>("SELECT count(*)::text AS count FROM " + TABLE + " WHERE scope_key=$1 AND state='pending' AND created_at > now()-interval '24 hours'", [scope]);
      if (Number(pending.rows[0]?.count) >= 30) return undefined;
      return (await tx.query<TaskRow>('INSERT INTO ' + TABLE + ' (id,scope_key,agent_code,remote_agent_id,template_key,requested_by) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING RETURNING ' + COLUMNS, [id,scope,code,agentId,template,actor])).rows[0];
    });
  }
  async reject(scope: string, id: string, actor: string): Promise<TaskRow | undefined> {
    return (await this.pool.query<TaskRow>("UPDATE " + TABLE + " SET state='rejected',reviewed_by=$3,reviewed_at=now(),updated_at=now() WHERE scope_key=$1 AND id=$2 AND state='pending' AND requested_by<>$3 RETURNING " + COLUMNS, [scope,id,actor])).rows[0];
  }
  async claim(scope: string, id: string, actor: string): Promise<TaskRow | undefined> {
    return this.pool.withTransaction(async (tx: PgQueryable) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [scope]);
      // Stop new dispatches if an operator must reconcile a possibly submitted task.
      const limit = await tx.query<{ count: string }>("SELECT count(*)::text AS count FROM " + TABLE + " WHERE scope_key=$1 AND (state IN ('submitting','uncertain') OR (state='submitted' AND reviewed_at > now()-interval '24 hours'))", [scope]);
      const unresolved = await tx.query<{ count: string }>("SELECT count(*)::text AS count FROM " + TABLE + " WHERE scope_key=$1 AND state IN ('submitting','uncertain')", [scope]);
      if (Number(limit.rows[0]?.count) >= 10 || Number(unresolved.rows[0]?.count) > 0) return undefined;
      return (await tx.query<TaskRow>("UPDATE " + TABLE + " SET state='submitting',reviewed_by=$3,reviewed_at=now(),updated_at=now() WHERE scope_key=$1 AND id=$2 AND state='pending' AND requested_by<>$3 AND created_at > now()-interval '24 hours' RETURNING " + COLUMNS, [scope,id,actor])).rows[0];
    });
  }
  async finish(scope: string, id: string, remoteId: string, reconciledBy?: string): Promise<TaskRow | undefined> {
    return (await this.pool.query<TaskRow>("UPDATE " + TABLE + " SET state='submitted',remote_issue_id=$3,updated_at=now(),reconciled_by=$4,reconciled_at=CASE WHEN $4::text IS NOT NULL THEN now() ELSE NULL END WHERE scope_key=$1 AND id=$2 AND state IN ('submitting','uncertain') RETURNING " + COLUMNS, [scope,id,remoteId,reconciledBy ?? null])).rows[0];
  }
  async uncertain(scope: string, id: string): Promise<void> {
    await this.pool.query("UPDATE " + TABLE + " SET state='uncertain',updated_at=now() WHERE scope_key=$1 AND id=$2 AND state='submitting'", [scope,id]);
  }
}
