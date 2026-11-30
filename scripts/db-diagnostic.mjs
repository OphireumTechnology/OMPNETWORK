#!/usr/bin/env node
/**
 * Read-only PostgreSQL diagnostic. Run inside the Railway private network:
 *   DATABASE_URL is read from the environment; it is never printed.
 * Runs in a READ ONLY transaction with a statement timeout. Emits only schema
 * metadata and aggregate counts as JSON, then exits.
 */
import { Client } from 'pg';

const url = (process.env.DATABASE_URL || '').trim();
if (!url) { console.error('DATABASE_URL required'); process.exit(1); }
const ssl = process.env.DATABASE_SSL === 'false' || /railway\.internal|localhost|127\.0\.0\.1/i.test(url) ? false : { rejectUnauthorized: false };
const c = new Client({ connectionString: url, ssl, statement_timeout: 10000, connectionTimeoutMillis: 10000 });
const q = async (sql) => (await c.query(sql)).rows;
const ident = (s) => '"' + String(s).replace(/"/g, '""') + '"';
const out = {};
const hard = setTimeout(() => { console.error('diagnostic timeout'); process.exit(2); }, 90000);

try {
  await c.connect();
  await c.query('BEGIN READ ONLY');
  await c.query("SET LOCAL statement_timeout = '10s'");
  out.version = (await q('SHOW server_version'))[0].server_version;
  out.database = (await q('SELECT current_database() AS name, pg_database_size(current_database()) AS bytes'))[0];
  out.schemas = (await q("SELECT nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema' ORDER BY 1")).map((r) => r.nspname);
  const tables = await q("SELECT n.nspname s, c.relname t, c.relrowsecurity rls FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p') AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_' ORDER BY 1,2");
  out.tableCount = tables.length;
  out.tables = tables.map((t) => `${t.s}.${t.t}${t.rls ? ' [rls]' : ''}`);
  out.extensionsInstalled = (await q('SELECT extname, extversion FROM pg_extension ORDER BY 1'));
  out.extensionsRequiredAvailable = (await q("SELECT name, default_version FROM pg_available_extensions WHERE name IN ('pgcrypto','uuid-ossp','vector') ORDER BY 1"));
  out.indexCount = (await q("SELECT count(*)::int n FROM pg_indexes WHERE schemaname NOT IN ('pg_catalog','information_schema')"))[0].n;
  out.constraintCounts = await q("SELECT contype, count(*)::int n FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') GROUP BY 1 ORDER BY 1");
  out.functions = (await q("SELECT n.nspname||'.'||p.proname AS f FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_' AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid=p.oid AND d.deptype='e') ORDER BY 1")).map((r) => r.f);
  out.triggerCount = (await q("SELECT count(*)::int n FROM pg_trigger WHERE NOT tgisinternal"))[0].n;
  out.policyCount = (await q('SELECT count(*)::int n FROM pg_policies'))[0].n;
  out.policiesByTable = await q('SELECT schemaname||\'.\'||tablename AS t, count(*)::int n FROM pg_policies GROUP BY 1 ORDER BY 1');
  const ledger = (await q("SELECT to_regclass('public.schema_migrations') r"))[0].r;
  out.migrationLedger = ledger ? (await q('SELECT version, filename, left(sha256_checksum,12) AS sha12, applied_at FROM public.schema_migrations ORDER BY version')) : null;

  // Exact aggregate counts for every user table (counts only, no contents).
  out.rowCounts = {};
  for (const t of tables) {
    await c.query('SAVEPOINT diagnostic_count');
    try {
      out.rowCounts[`${t.s}.${t.t}`] = Number((await q(`SELECT count(*) AS n FROM ${ident(t.s)}.${ident(t.t)}`))[0].n);
    } catch (e) {
      await c.query('ROLLBACK TO SAVEPOINT diagnostic_count');
      out.rowCounts[`${t.s}.${t.t}`] = `error:${e.code || 'unknown'}`;
    } finally {
      await c.query('RELEASE SAVEPOINT diagnostic_count');
    }
  }
  const sum = (re) => Object.entries(out.rowCounts).filter(([k, v]) => re.test(k) && typeof v === 'number').reduce((a, [, v]) => a + v, 0);
  out.countsComplete = Object.values(out.rowCounts).every((v) => typeof v === 'number');
  out.categories = {
    admin: sum(/admin_/), client: sum(/client_|\.profiles$/), mfa: sum(/mfa/), aiConversation: sum(/ai_conversation/),
    crm: sum(/crm_|lead|contact/), studio: sum(/studio/), innovation: sum(/innovation/),
    financial: sum(/order|payment|invoice|credit_|subscription/), audit: sum(/audit/),
  };
  await c.query('ROLLBACK');
  console.log(JSON.stringify(out, null, 1));
} catch (e) {
  await c.query('ROLLBACK').catch(() => {});
  console.error('diagnostic failed:', e.code || e.message?.replace(/postgres(ql)?:\/\/\S+/g, '[redacted]'));
  process.exitCode = 1;
} finally {
  clearTimeout(hard);
  await c.end().catch(() => {});
}
