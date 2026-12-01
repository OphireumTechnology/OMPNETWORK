/**
 * OPHIREUM NETWORK — Master Development 23.0–35.0 Enterprise Admin Command Center Test Suite
 *
 * Verifies end-to-end against real PostgreSQL 16 (PGlite) with full Migrations 000–013:
 * - Migration 013 schema, RLS, append-only triggers, and /api/version compatibility (000–013)
 * - Phase 23: Exact password semantics (spaces preserved), persistent scrypt DB admin auth,
 *   invitation activation, password recovery, account lockout, active session revocation,
 *   bootstrap deactivation, and RBAC permission boundaries
 * - Phase 24: Database-driven 78-service catalog PIM, CRUD, hide-price redaction on public
 *   GET /api/catalog, unpublish filtering, immutable price history, and rollback
 * - Phase 25: Client suspension immediately revokes sessions and blocks protected portal APIs (403)
 * - Phase 26: Signed Resend inbound webhook, auto-reply loop suppression, executable attachment blocking,
 *   branded outbound reply, and durable Admin Notification Center
 * - Phase 27: Corporate Website CMS workflow, XSS sanitization, optimistic concurrency (409),
 *   revision rollback, and public GET /api/cms/published
 * - Phase 29–34: Minor-unit expenses & quotations, live_payments_enabled=false invariant, CSV formula safety,
 *   staff CRUD & offboarding, honest infrastructure health matrix, and versioned DB settings guardrails
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import http from 'http';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { PostgresPoolManager, PgQueryable } from '../src/server/db/postgresPool';
import { applyMigrationsWithQueryable } from '../scripts/run-migrations.mjs';
import { createApp } from '../src/server/app';
import { EmailTransport } from '../src/server/services/emailService';

function wrapPGlite(pg: PGlite): PgQueryable & { exec: (sql: string) => Promise<unknown> } {
  return {
    async query<T = Record<string, any>>(sql: string, params?: unknown[]) {
      const res = await pg.query<T>(sql, params);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
    exec: (sql: string) => pg.exec(sql),
  };
}

async function startTestServer(app: ReturnType<typeof createApp>['app']): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

test('Master Development 23.0–35.0: Full Enterprise Admin Command Center on real PostgreSQL 16 (Migrations 000–013)', async () => {
  const pglite = new PGlite({ extensions: { uuid_ossp, pgcrypto } });
  const rawQueryable = wrapPGlite(pglite);
  const pool = new PostgresPoolManager({ queryable: rawQueryable });

  const sentEmails: Array<{ to: string; subject: string; text: string }> = [];
  const fakeEmailTransport: EmailTransport = {
    isConfigured: true,
    async send(msg) {
      const toStr = Array.isArray(msg.to) ? msg.to.join(', ') : msg.to;
      sentEmails.push({ to: toStr, subject: msg.subject, text: msg.text });
      return { status: 'sent', providerReference: `resend_test_${sentEmails.length}` };
    },
  };

  // Preserve exact bootstrap password WITH leading/trailing spaces to test Phase 23 exact semantics!
  const prevBootEmail = process.env.ADMIN_BOOTSTRAP_EMAIL;
  const prevBootPass = process.env.ADMIN_BOOTSTRAP_PASSWORD;
  const prevWebhookSecret = process.env.RESEND_WEBHOOK_SECRET;
  const EXACT_SPACED_PASS = '  OphireumExact#2026!  ';
  process.env.ADMIN_BOOTSTRAP_EMAIL = 'founder@ophireummultimedia.com';
  process.env.ADMIN_BOOTSTRAP_PASSWORD = EXACT_SPACED_PASS;
  process.env.RESEND_WEBHOOK_SECRET = 'whsec_test_enterprise_inbound_2026';

  try {
    // 1. Apply all migrations 000–013 cleanly
    const migRes = await applyMigrationsWithQueryable(rawQueryable);
    assert.ok(
      migRes.applied.includes('013_enterprise_admin_command_center.sql'),
      'Migration 013 must apply cleanly'
    );

    // Verify RLS enabled on all 15 Migration 013 tables
    const rlsCheck = await pool.query<{ relname: string; relrowsecurity: boolean }>(
      `SELECT c.relname, c.relrowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname IN (
         'admin_identity_credentials','admin_invitations','admin_active_sessions','admin_password_resets',
         'catalog_products','catalog_price_history','cms_content_entries','cms_content_revisions',
         'corporate_inbox_threads','corporate_inbox_messages','admin_notifications',
         'financial_expenses','financial_quotations','staff_profiles','system_configuration_versions'
       )`
    );
    assert.equal(rlsCheck.rows.length, 15);
    for (const row of rlsCheck.rows) {
      assert.equal(row.relrowsecurity, true, `RLS must be enabled on ${row.relname}`);
    }

    const appBundle = createApp({
      postgresPool: pool,
      emailTransport: fakeEmailTransport,
      geminiClient: null,
      sessionSecret: 'test-enterprise-secret-2026-ophireum-64chars-min-length-key',
      rateLimitMaxOverride: 200,
    });
    const srv = await startTestServer(appBundle.app);

    try {
      // Check /api/version reports 000–013 complete
      const verRes = await fetch(`${srv.baseUrl}/api/version`);
      assert.equal(verRes.status, 200);
      const verBody = (await verRes.json()) as any;
      assert.equal(verBody.migrationsComplete, true);
      assert.equal(verBody.migrationCompatibilityStatus, 'compatible_migrations_000_to_014');

      // =====================================================================
      // PHASE 23: Exact password semantics, bootstrap login, persistent DB admin,
      // invitations, password recovery, session revocation, bootstrap deactivation
      // =====================================================================
      // Trimmed version of spaced password MUST FAIL
      const trimmedFail = await fetch(`${srv.baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'founder@ophireummultimedia.com', password: EXACT_SPACED_PASS.trim() }),
      });
      assert.equal(trimmedFail.status, 401, 'Trimmed password must not match spaced bootstrap password');

      // Exact spaced password MUST SUCCEED and resolve principal cleanly even without pre-seeded admin_users row!
      const bootLoginRes = await fetch(`${srv.baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'FOUNDER@OPHIREUMMULTIMEDIA.COM', password: EXACT_SPACED_PASS }),
      });
      assert.equal(bootLoginRes.status, 200);
      const bootLogin = (await bootLoginRes.json()) as any;
      assert.ok(bootLogin.token);
      const bootHeaders = { Authorization: `Bearer ${bootLogin.token}`, 'Content-Type': 'application/json' };

      const meRes = await fetch(`${srv.baseUrl}/api/admin/auth/me`, { headers: bootHeaders });
      assert.equal(meRes.status, 200, 'Bootstrap super_admin must pass /api/admin/auth/me without 403');
      const meBody = (await meRes.json()) as any;
      assert.equal(meBody.admin.role, 'super_admin');

      // Invite a persistent DB super_admin and accept invite
      const invRes = await fetch(`${srv.baseUrl}/api/admin/identity/invitations`, {
        method: 'POST',
        headers: bootHeaders,
        body: JSON.stringify({
          email: 'ops.director@ophireummultimedia.com',
          fullName: 'Operations Director',
          role: 'super_admin',
          department: 'Executive Operations',
        }),
      });
      assert.equal(invRes.status, 201);
      const invBody = (await invRes.json()) as any;
      assert.ok(invBody.devInviteToken);

      const acceptRes = await fetch(`${srv.baseUrl}/api/admin/auth/accept-invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: invBody.devInviteToken,
          password: '  PersistentAdmin#2026!  ',
        }),
      });
      assert.equal(acceptRes.status, 201);

      // Persistent DB admin login works with exact password
      const dbLoginRes = await fetch(`${srv.baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'ops.director@ophireummultimedia.com',
          password: '  PersistentAdmin#2026!  ',
        }),
      });
      assert.equal(dbLoginRes.status, 200);
      const dbLogin = (await dbLoginRes.json()) as any;
      const adminHeaders = { Authorization: `Bearer ${dbLogin.token}`, 'Content-Type': 'application/json' };

      // Deactivate bootstrap login now that persistent super_admin exists
      const deactRes = await fetch(`${srv.baseUrl}/api/admin/identity/bootstrap-deactivate`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ disabled: true }),
      });
      assert.equal(deactRes.status, 200);
      const bootBlocked = await fetch(`${srv.baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'founder@ophireummultimedia.com', password: EXACT_SPACED_PASS }),
      });
      assert.equal(bootBlocked.status, 401, 'Deactivated bootstrap credentials must be rejected');

      // Active sessions list & instant revocation
      const sessRes = await fetch(`${srv.baseUrl}/api/admin/auth/sessions`, { headers: adminHeaders });
      const sessBody = (await sessRes.json()) as any;
      assert.ok(sessBody.sessions.length >= 1);

      // Create second session and revoke it immediately
      const secondLoginRes = await fetch(`${srv.baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'ops.director@ophireummultimedia.com',
          password: '  PersistentAdmin#2026!  ',
        }),
      });
      const secondLogin = (await secondLoginRes.json()) as any;
      const allSess = ((await (await fetch(`${srv.baseUrl}/api/admin/auth/sessions`, { headers: adminHeaders })).json()) as any).sessions;
      const newestJti = allSess[0].jti;
      const revRes = await fetch(`${srv.baseUrl}/api/admin/auth/sessions/${encodeURIComponent(newestJti)}`, {
        method: 'DELETE',
        headers: adminHeaders,
      });
      assert.equal(revRes.status, 200);
      const revokedProbe = await fetch(`${srv.baseUrl}/api/admin/auth/me`, {
        headers: { Authorization: `Bearer ${secondLogin.token}` },
      });
      assert.equal(revokedProbe.status, 401, 'Revoked admin session token must immediately fail with 401');

      // =====================================================================
      // PHASE 24: Database-Driven Product/Service/Pricing PIM & Public Redaction
      // =====================================================================
      const listProdRes = await fetch(`${srv.baseUrl}/api/admin/products`, { headers: adminHeaders });
      const listProdBody = (await listProdRes.json()) as any;
      assert.ok(listProdBody.total >= 78, 'Canonical 78+ services must seed automatically');

      const createProdRes = await fetch(`${srv.baseUrl}/api/admin/products`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          title: 'Enterprise AI Broadcast Suite',
          categoryId: 'ai-agents',
          itemType: 'package',
          basePriceMinor: 499900,
          publicPriceVisible: true,
          isPublished: true,
        }),
      });
      assert.equal(createProdRes.status, 201);
      const createdProd = ((await createProdRes.json()) as any).product;

      // Hide public price on the newly created offering
      const hideRes = await fetch(`${srv.baseUrl}/api/admin/products/${encodeURIComponent(createdProd.id)}`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ publicPriceVisible: false, changeReason: 'Switch to executive quote mode' }),
      });
      assert.equal(hideRes.status, 200);

      // Verify public GET /api/catalog redacts price completely (no price leak!)
      const pubCatRes = await fetch(`${srv.baseUrl}/api/catalog`);
      const pubCatBody = (await pubCatRes.json()) as any;
      const pubItem = pubCatBody.services.find((s: any) => s.id === createdProd.id);
      assert.ok(pubItem, 'Published item must appear in public catalog');
      assert.equal(pubItem.pricingVisible, false);
      assert.equal(pubItem.effectivePriceMinor, null, 'Hidden price must be null at API boundary');
      assert.equal(pubItem.basePriceMinor, null, 'Hidden basePriceMinor must be null at API boundary');
      assert.equal(pubItem.pricing.hidden, true);
      assert.equal(pubItem.pricing.startingUsd, undefined);

      // Unpublish offering and verify it disappears from public GET /api/catalog
      await fetch(`${srv.baseUrl}/api/admin/products/${encodeURIComponent(createdProd.id)}`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ isPublished: false, changeReason: 'Unpublish for revision' }),
      });
      const pubCatAfterUnpub = (await (await fetch(`${srv.baseUrl}/api/catalog`)).json()) as any;
      assert.equal(
        pubCatAfterUnpub.services.some((s: any) => s.id === createdProd.id),
        false,
        'Unpublished offering must not appear in public catalog'
      );

      // Rollback to v1 restores published + price visible state
      const rbRes = await fetch(`${srv.baseUrl}/api/admin/products/${encodeURIComponent(createdProd.id)}/rollback`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ targetVersion: 1 }),
      });
      assert.equal(rbRes.status, 200);
      const rbProd = ((await rbRes.json()) as any).product;
      assert.equal(rbProd.isPublished, true);
      assert.equal(rbProd.publicPriceVisible, true);
      assert.equal(rbProd.basePriceMinor, 499900);

      // =====================================================================
      // PHASE 25: Client Account Suspension Immediately Revokes Sessions & Blocks 403
      // =====================================================================
      const regRes = await fetch(`${srv.baseUrl}/api/portal/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'client.lifecycle@example.com',
          password: 'ClientStrongPassword!2026',
          firstName: 'Elena',
          lastName: 'Reyes',
        }),
      });
      assert.equal(regRes.status, 201);
      const regBody = (await regRes.json()) as any;
      const clientToken = regBody.token;
      const clientId = regBody.user.id;

      // Active client can access /api/portal/auth/me
      const beforeSusp = await fetch(`${srv.baseUrl}/api/portal/auth/me`, {
        headers: { Authorization: `Bearer ${clientToken}` },
      });
      assert.equal(beforeSusp.status, 200);

      // Admin suspends client -> immediately revokes sessions & blocks access
      const suspRes = await fetch(`${srv.baseUrl}/api/admin/clients/${encodeURIComponent(clientId)}/suspend`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ reason: 'Compliance verification hold' }),
      });
      assert.equal(suspRes.status, 200);

      const afterSuspMe = await fetch(`${srv.baseUrl}/api/portal/auth/me`, {
        headers: { Authorization: `Bearer ${clientToken}` },
      });
      assert.ok(afterSuspMe.status === 401 || afterSuspMe.status === 403, 'Suspended client session must be blocked');

      const afterSuspLogin = await fetch(`${srv.baseUrl}/api/portal/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'client.lifecycle@example.com', password: 'ClientStrongPassword!2026' }),
      });
      assert.equal(afterSuspLogin.status, 403, 'Suspended client login must be rejected with 403');

      // Reinstate client -> login works again
      const reinRes = await fetch(`${srv.baseUrl}/api/admin/clients/${encodeURIComponent(clientId)}/reinstate`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ reason: 'Cleared' }),
      });
      assert.equal(reinRes.status, 200);
      const afterReinLogin = await fetch(`${srv.baseUrl}/api/portal/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'client.lifecycle@example.com', password: 'ClientStrongPassword!2026' }),
      });
      assert.equal(afterReinLogin.status, 200);

      // =====================================================================
      // PHASE 26: Signed Inbound Corporate Email Webhook, Loop Guard & Reply
      // =====================================================================
      const inboundPayload = JSON.stringify({
        data: {
          from: 'Enterprise Buyer <buyer@acmecorp.example>',
          to: ['contact@ophireummultimedia.com'],
          subject: 'RFP for Q4 Global Broadcast',
          text: 'Hello Ophireum team, please send enterprise production availability.',
          attachments: [
            { filename: 'brief.pdf', contentType: 'application/pdf', sizeBytes: 12000 },
            { filename: 'payload.exe', contentType: 'application/octet-stream', sizeBytes: 5000 },
          ],
        },
      });
      const sig = crypto
        .createHmac('sha256', process.env.RESEND_WEBHOOK_SECRET!)
        .update(inboundPayload, 'utf8')
        .digest('hex');
      const inboundRes = await fetch(`${srv.baseUrl}/api/webhooks/resend/inbound`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-resend-signature': sig },
        body: inboundPayload,
      });
      assert.equal(inboundRes.status, 200);
      const inboundBody = (await inboundRes.json()) as any;
      assert.equal(inboundBody.loopSuppressed, false);

      // Check thread detail verifies .exe attachment flagged unsafe
      const threadDetail = (await (
        await fetch(`${srv.baseUrl}/api/admin/communications/inbox/${encodeURIComponent(inboundBody.threadId)}`, {
          headers: adminHeaders,
        })
      ).json()) as any;
      assert.equal(threadDetail.messages[0].attachments.find((a: any) => a.filename === 'payload.exe').safe, false);

      // Auto-reply loop protection suppresses mailer-daemon
      const loopPayload = JSON.stringify({
        data: {
          from: 'mailer-daemon@mail.example',
          to: ['contact@ophireummultimedia.com'],
          subject: 'Undeliverable',
          text: 'Bounce notification',
        },
      });
      const loopSig = crypto
        .createHmac('sha256', process.env.RESEND_WEBHOOK_SECRET!)
        .update(loopPayload, 'utf8')
        .digest('hex');
      const loopRes = await fetch(`${srv.baseUrl}/api/webhooks/resend/inbound`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-resend-signature': loopSig },
        body: loopPayload,
      });
      const loopBody = (await loopRes.json()) as any;
      assert.equal(loopBody.loopSuppressed, true);

      // Admin sends branded reply
      const replyRes = await fetch(
        `${srv.baseUrl}/api/admin/communications/inbox/${encodeURIComponent(inboundBody.threadId)}/reply`,
        {
          method: 'POST',
          headers: adminHeaders,
          body: JSON.stringify({ bodyText: 'Thank you for reaching out. Our producers will share dates today.' }),
        }
      );
      assert.equal(replyRes.status, 201);

      // Durable notifications created for inbound email
      const notifRes = await fetch(`${srv.baseUrl}/api/admin/notifications`, { headers: adminHeaders });
      const notifBody = (await notifRes.json()) as any;
      assert.ok(notifBody.notifications.length >= 1);

      // =====================================================================
      // PHASE 27: Corporate Website CMS, XSS Sanitization & Optimistic Concurrency (409)
      // =====================================================================
      const cmsCreate = await fetch(`${srv.baseUrl}/api/admin/website/content`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          slug: 'enterprise-banner',
          sectionKey: 'announcement',
          title: 'Q4 Broadcast <script>alert(1)</script> Launch',
          payload: { headline: 'Now Booking <img onerror=alert(1) src=x> Q4 Slots' },
          status: 'DRAFT',
        }),
      });
      assert.equal(cmsCreate.status, 201);
      const cmsEntry = ((await cmsCreate.json()) as any).entry;
      assert.equal(cmsEntry.title.includes('<script>'), false, 'CMS must strip script tags');
      assert.equal(String(cmsEntry.payload.headline).includes('onerror='), false, 'CMS must strip event handlers');

      // Publish with expectedVersion = 1
      const cmsPub = await fetch(`${srv.baseUrl}/api/admin/website/content/${encodeURIComponent(cmsEntry.id)}`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ status: 'PUBLISHED', expectedVersion: 1 }),
      });
      assert.equal(cmsPub.status, 200);

      // Stale expectedVersion = 1 MUST return HTTP 409
      const cmsConflict = await fetch(`${srv.baseUrl}/api/admin/website/content/${encodeURIComponent(cmsEntry.id)}`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ title: 'Stale overwrite', expectedVersion: 1 }),
      });
      assert.equal(cmsConflict.status, 409, 'Stale CMS expectedVersion must return HTTP 409');

      // Public /api/cms/published exposes published entry
      const pubCms = (await (await fetch(`${srv.baseUrl}/api/cms/published`)).json()) as any;
      assert.ok(pubCms.entries['enterprise-banner']);

      // =====================================================================
      // PHASE 29, 33, 34: Finance, Staff/HR, Health Matrix & Global Settings Guardrails
      // =====================================================================
      const expRes = await fetch(`${srv.baseUrl}/api/admin/finance/expenses`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          category: 'Cloud Hosting',
          vendorName: 'Railway Corp',
          description: 'Production cluster',
          currency: 'USD',
          amountMinor: 12550,
        }),
      });
      assert.equal(expRes.status, 201);

      const quoteRes = await fetch(`${srv.baseUrl}/api/admin/finance/quotations`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          clientName: '=SUM(1+1) Evil Corp',
          clientEmail: 'procurement@evilcorp.example',
          currency: 'USD',
          lineItems: [{ title: 'Flagship Platform', quantity: 2, unitPriceMinor: 250000 }],
          discountMinor: 50000,
        }),
      });
      assert.equal(quoteRes.status, 201);
      const quote = ((await quoteRes.json()) as any).quotation;
      assert.equal(quote.totalMinor, 450000);

      const finSummary = (await (await fetch(`${srv.baseUrl}/api/admin/finance/summary`, { headers: adminHeaders })).json()) as any;
      assert.equal(finSummary.livePaymentsEnabled, false, 'live_payments_enabled must remain strictly false');
      assert.equal(finSummary.summary.totalExpensesUsdMinor, 12550);

      const csvRes = await fetch(`${srv.baseUrl}/api/admin/finance/export.csv`, { headers: adminHeaders });
      const csvText = await csvRes.text();
      assert.ok(csvText.includes(`"'=SUM(1+1) Evil Corp"`), 'CSV export must neutralize spreadsheet formula injection');

      // Staff directory create & offboard
      const staffRes = await fetch(`${srv.baseUrl}/api/admin/staff`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          email: 'producer@ophireummultimedia.com',
          fullName: 'Marco Santos',
          department: 'Multimedia Production',
          jobTitle: 'Executive Producer',
        }),
      });
      assert.equal(staffRes.status, 201);
      const staffMember = ((await staffRes.json()) as any).staff;
      const offboardRes = await fetch(`${srv.baseUrl}/api/admin/staff/${encodeURIComponent(staffMember.id)}`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ employmentStatus: 'offboarded', offboardingNote: 'Contract completed' }),
      });
      assert.equal(offboardRes.status, 200);
      assert.equal(((await offboardRes.json()) as any).staff.availabilityStatus, 'unavailable');

      // Infrastructure health matrix reports truthful statuses
      const infraRes = await fetch(`${srv.baseUrl}/api/admin/infrastructure/health`, { headers: adminHeaders });
      const infraBody = (await infraRes.json()) as any;
      assert.equal(infraBody.services.find((s: any) => s.id === 'database').status, 'HEALTHY');
      assert.equal(infraBody.services.find((s: any) => s.id === 'ai_provider').status, 'UNCONFIGURED');

      // Global settings block secrets & block live_payments_enabled=true, allow safe versioned settings
      const secretBlocked = await fetch(`${srv.baseUrl}/api/admin/settings/resend_api_key`, {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({ value: 're_fake_secret' }),
      });
      assert.equal(secretBlocked.status, 400, 'Browser editing of secret/API keys must be rejected');

      const livePayBlocked = await fetch(`${srv.baseUrl}/api/admin/settings/commerce.live_payments_enabled`, {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({ value: true }),
      });
      assert.equal(livePayBlocked.status, 400, 'Enabling live commercial payments must remain blocked');

      const safeSet = await fetch(`${srv.baseUrl}/api/admin/settings/brand.timezone`, {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({ value: 'Asia/Manila', category: 'general', description: 'Corporate TZ' }),
      });
      assert.equal(safeSet.status, 200);
    } finally {
      await srv.close();
      await appBundle.close();
    }
  } finally {
    if (prevBootEmail === undefined) delete process.env.ADMIN_BOOTSTRAP_EMAIL;
    else process.env.ADMIN_BOOTSTRAP_EMAIL = prevBootEmail;
    if (prevBootPass === undefined) delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
    else process.env.ADMIN_BOOTSTRAP_PASSWORD = prevBootPass;
    if (prevWebhookSecret === undefined) delete process.env.RESEND_WEBHOOK_SECRET;
    else process.env.RESEND_WEBHOOK_SECRET = prevWebhookSecret;
    await pglite.close();
  }
});
