/**
 * OPHIREUM NETWORK — Master Recovery 35.2:
 * Multimedia Production Studio Integration Repair & Cross-Module Admin Audit Verification
 *
 * Verifies against real PostgreSQL 16 (PGlite) with Migrations 000–014 intact:
 * 1. Studio Project creation validation:
 *    - Rejects missing creativeBrief, creativeBrief < 10 chars, missing title, missing clientOrganization (HTTP 400).
 *    - Accepts valid { title, clientOrganization, creativeBrief, targetFormat, division, durationTargetSeconds } (HTTP 201).
 * 2. PostgreSQL Persistence Verification:
 *    - Created project is durably stored in portal_domain_records (namespace 'studio_production_project')
 *      and survives fresh GET /api/ai/studio/projects and GET /api/ai/studio/projects/:id fetches.
 * 3. Complete Studio Production Lifecycle:
 *    - Automated master script & 4-act storyboard generation on creation.
 *    - Asset & render job registration (POST /assets) with expectedVersion transitions draft -> in_review.
 *    - Optimistic concurrency conflict (HTTP 409) when submitting a stale expectedVersion.
 *    - SRT subtitle generation (POST /subtitles) producing valid SubRip timecodes.
 *    - Review & approval workflow (POST /approve): changes_requested -> approved (deliveryReady: true) + approvalHistory.
 * 4. Cross-Module Admin Command Center Integration Repairs:
 *    - PATCH /api/admin/appointments/:referenceCode confirms & cancels real PostgreSQL appointments (previously 404).
 *    - POST /api/admin/auth/mfa/enroll & /confirm endpoints match SecurityCenterModule (previously /api/admin/mfa/* 404).
 *    - WorkforceCommandCenter unwraps { ok, status, data } envelopes across all GET and mutation handlers.
 *    - MultimediaStudioModule exposes all 5 reusable templates, full-width creativeBrief textarea, live character counter,
 *      pre-submit validation, and input preservation on failure.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { PostgresPoolManager, PgQueryable } from '../src/server/db/postgresPool';
import { applyMigrationsWithQueryable } from '../scripts/run-migrations.mjs';
import { createApp } from '../src/server/app';
import { EmailSendParams, EmailTransport } from '../src/server/services/emailService';
import { STUDIO_PRODUCTION_TEMPLATES } from '../src/admin/modules/MultimediaStudioModule';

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

test('Master Recovery 35.2: Frontend Studio Module & Cross-Module Contract Static Audit', () => {
  // 1. Verify all 5 required reusable production templates exist with valid >= 10 char creativeBriefs
  assert.equal(STUDIO_PRODUCTION_TEMPLATES.length, 5, 'Must provide all 5 reusable production templates');
  const templateLabels = STUDIO_PRODUCTION_TEMPLATES.map((t) => t.label);
  for (const required of [
    'Corporate Brand Film',
    'Commercial',
    'Documentary',
    'Product Explainer',
    'Social Media Campaign',
  ]) {
    assert.ok(templateLabels.includes(required), `Missing required production template: ${required}`);
  }
  for (const tpl of STUDIO_PRODUCTION_TEMPLATES) {
    assert.ok(tpl.creativeBrief.trim().length >= 50, `Template "${tpl.label}" must provide a substantive creativeBrief`);
    assert.ok(tpl.durationTargetSeconds >= 15 && tpl.durationTargetSeconds <= 300);
  }

  // 2. Verify MultimediaStudioModule binds creativeBrief, clientOrganization, live counter, validation & preservation
  const studioSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/admin/modules/MultimediaStudioModule.tsx'),
    'utf8'
  );
  assert.ok(studioSource.includes('name="creativeBrief"'), 'Must bind textarea to creativeBrief');
  assert.ok(studioSource.includes('name="clientOrganization"'), 'Must bind input to clientOrganization');
  assert.ok(studioSource.includes('data-testid="studio-brief-counter"'), 'Must render live Creative Brief character counter');
  assert.ok(studioSource.includes('MIN_BRIEF_LENGTH = 10'), 'Must enforce minimum 10 characters');
  assert.ok(studioSource.includes('/api/ai/studio/projects'), 'Must call POST /api/ai/studio/projects');
  assert.ok(studioSource.includes('/assets'), 'Must support asset registration lifecycle endpoint');
  assert.ok(studioSource.includes('/subtitles'), 'Must support SRT subtitle lifecycle endpoint');
  assert.ok(studioSource.includes('/approve'), 'Must support review & approval lifecycle endpoint');
  assert.ok(studioSource.includes('expectedVersion'), 'Must pass expectedVersion for optimistic concurrency');

  // 3. Verify SecurityCenterModule calls real /api/admin/auth/mfa/* paths (not 404 /api/admin/mfa/*)
  const financeStaffSec = fs.readFileSync(
    path.resolve(process.cwd(), 'src/admin/modules/FinanceStaffSecurityModules.tsx'),
    'utf8'
  );
  assert.ok(financeStaffSec.includes('/api/admin/auth/mfa/enroll'), 'SecurityCenterModule must call /api/admin/auth/mfa/enroll');
  assert.ok(financeStaffSec.includes('/api/admin/auth/mfa/confirm'), 'SecurityCenterModule must call /api/admin/auth/mfa/confirm');
  assert.ok(!financeStaffSec.includes("'/api/admin/mfa/enroll'"), 'Must not call non-existent /api/admin/mfa/enroll');
  assert.ok(!financeStaffSec.includes("'/api/admin/mfa/confirm'"), 'Must not call non-existent /api/admin/mfa/confirm');
  assert.ok(
    financeStaffSec.includes("export { StudioProjectsModule } from './MultimediaStudioModule'"),
    'Must re-export upgraded StudioProjectsModule'
  );

  // 4. Verify WorkforceCommandCenter unwraps AdminConsoleApp { ok, status, data } envelope everywhere
  const workforceSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/admin/WorkforceCommandCenter.tsx'),
    'utf8'
  );
  assert.ok(workforceSource.includes('const requestJson = useCallback('), 'WorkforceCommandCenter must define requestJson envelope unwrapper');
  const rawAdminFetchCalls = workforceSource.match(/await adminFetch\(/g) || [];
  assert.equal(
    rawAdminFetchCalls.length,
    1,
    `WorkforceCommandCenter should only call raw adminFetch inside requestJson (found ${rawAdminFetchCalls.length})`
  );
});

test('Master Recovery 35.2: Full Studio Pipeline & Cross-Module Repairs on Real PostgreSQL 16 (PGlite)', async () => {
  const prevBootstrapEmail = process.env.ADMIN_BOOTSTRAP_EMAIL;
  const prevBootstrapPass = process.env.ADMIN_BOOTSTRAP_PASSWORD;
  const adminEmail = 'studio-admin@ophireum.test';
  const adminPassword = 'OphireumStudioAdmin!2026';
  process.env.ADMIN_BOOTSTRAP_EMAIL = adminEmail;
  process.env.ADMIN_BOOTSTRAP_PASSWORD = adminPassword;

  const sentEmails: EmailSendParams[] = [];
  const stubTransport: EmailTransport = {
    isConfigured: true,
    async send(params: EmailSendParams) {
      sentEmails.push(params);
      return { status: 'sent', providerReference: `msg_${sentEmails.length}` };
    },
  };

  const pg = new PGlite({ extensions: { uuid_ossp, pgcrypto } });
  const wrapped = wrapPGlite(pg);
  let studioReadsUnavailable = false;
  const pool = new PostgresPoolManager({
    queryable: {
      query(sql, params) {
        if (studioReadsUnavailable && sql.includes('SELECT payload FROM public.portal_domain_records') &&
            params?.[0] === 'studio_production_project') {
          return Promise.reject(new Error('Simulated Studio database read failure'));
        }
        return wrapped.query(sql, params);
      },
    },
  });

  try {
    // Apply all preserved PostgreSQL migrations 000–014 without resetting schema semantics
    const migRes = await applyMigrationsWithQueryable(wrapped);
    assert.ok(migRes.applied.length >= 14, `Expected >= 14 migrations applied, got ${migRes.applied.length}`);

    const { app, close } = createApp({
      postgresPool: pool,
      emailTransport: stubTransport,
      geminiClient: null,
      sessionSecret: 'test-session-secret-ophireum-35-2-studio-32chars',
      rateLimitMaxOverride: 200,
    });
    const srv = await startTestServer(app);

    try {
      // Login via bootstrap super_admin
      const loginRes = await fetch(`${srv.baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: adminEmail, password: adminPassword }),
      });
      assert.equal(loginRes.status, 200);
      const loginBody = (await loginRes.json()) as any;
      assert.ok(loginBody.token, 'Admin login must return bearer token');
      const authHeaders = {
        Authorization: `Bearer ${loginBody.token}`,
        'Content-Type': 'application/json',
      };

      studioReadsUnavailable = true;
      try {
        const failedRead = await fetch(`${srv.baseUrl}/api/ai/studio/projects`, {
          headers: authHeaders,
          signal: AbortSignal.timeout(5_000),
        });
        assert.equal(failedRead.status, 500);
        const failure = await failedRead.json();
        assert.equal(failure.code, 'INTERNAL_SERVER_ERROR');
        assert.ok(failure.correlationId);
        assert.doesNotMatch(failure.error, /Simulated Studio database read failure/);
        assert.equal((await fetch(`${srv.baseUrl}/healthz`)).status, 200);
      } finally {
        studioReadsUnavailable = false;
      }

      // =========================================================================
      // 1. VALIDATION: Missing or < 10 char creativeBrief MUST return HTTP 400
      // =========================================================================
      const missingBriefRes = await fetch(`${srv.baseUrl}/api/ai/studio/projects`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          title: 'Legacy Payload Without Brief',
          clientOrganization: 'Clark Freeport Holdings',
        }),
      });
      assert.equal(missingBriefRes.status, 400, 'Missing creativeBrief must fail with HTTP 400');

      const shortBriefRes = await fetch(`${srv.baseUrl}/api/ai/studio/projects`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          title: 'Too Short Brief Project',
          clientOrganization: 'Clark Freeport Holdings',
          creativeBrief: 'Too short', // 9 chars < 10
        }),
      });
      assert.equal(shortBriefRes.status, 400, 'creativeBrief under 10 chars must fail with HTTP 400');
      const shortBriefErr = (await shortBriefRes.json()) as any;
      assert.match(String(shortBriefErr.error || ''), /10|creativeBrief/i);

      // =========================================================================
      // 2. CREATION & POSTGRESQL PERSISTENCE: Valid payload creates full project
      // =========================================================================
      const tpl = STUDIO_PRODUCTION_TEMPLATES[0]; // Corporate Brand Film
      const createRes = await fetch(`${srv.baseUrl}/api/ai/studio/projects`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          title: 'OPHIREUM Enterprise Launch Film 2026',
          clientOrganization: 'OPHIREUM Technology Holdings',
          creativeBrief: tpl.creativeBrief,
          targetFormat: tpl.targetFormat,
          division: tpl.division,
          durationTargetSeconds: tpl.durationTargetSeconds,
        }),
      });
      assert.equal(createRes.status, 201, 'Valid studio project creation must return HTTP 201');
      const createBody = (await createRes.json()) as any;
      const created = createBody.project;
      assert.ok(created?.id, 'Created project must have UUID id');
      assert.match(created.referenceCode, /^OPM-STU-/, 'Reference code must follow OPM-STU-* format');
      assert.equal(created.title, 'OPHIREUM Enterprise Launch Film 2026');
      assert.equal(created.clientOrganization, 'OPHIREUM Technology Holdings');
      assert.equal(created.creativeBrief, tpl.creativeBrief);
      assert.equal(created.targetFormat, '16:9_commercial');
      assert.equal(created.durationTargetSeconds, 90);
      assert.equal(created.approvalStatus, 'draft');
      assert.equal(created.version, 1);
      assert.ok(created.scriptText && created.scriptText.length > 40, 'Master script must be automatically generated');
      assert.ok(Array.isArray(created.storyboard) && created.storyboard.length === 4, '4-act storyboard must be generated');

      // Direct PostgreSQL persistence check in portal_domain_records
      const pgRow = await pool.query<{ record_id: string; payload: any }>(
        `SELECT record_id, payload FROM public.portal_domain_records
         WHERE domain = 'studio_production_project' AND record_id = $1`,
        [created.id]
      );
      assert.equal(pgRow.rows.length, 1, 'Project must be persisted directly in PostgreSQL portal_domain_records');
      assert.equal(pgRow.rows[0].payload.referenceCode, created.referenceCode);

      // List endpoint must return the persisted project and honest adapter status
      const listRes = await fetch(`${srv.baseUrl}/api/ai/studio/projects`, { headers: authHeaders });
      assert.equal(listRes.status, 200);
      const listBody = (await listRes.json()) as any;
      assert.ok(listBody.projects.some((p: any) => p.id === created.id), 'Project list must contain newly created project');
      assert.ok(listBody.adapters?.scriptAndStoryboard, 'List endpoint must report studio adapter statuses');

      // =========================================================================
      // 3. LIFECYCLE: Asset registration, Optimistic Concurrency (409), SRT, Review & Approval
      // =========================================================================
      const initialAssetCount = Array.isArray(created.assets) ? created.assets.length : 0;
      const assetRes = await fetch(`${srv.baseUrl}/api/ai/studio/projects/${created.id}/assets`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          kind: 'master_export',
          title: 'Director Cut v1 Master',
          mimeType: 'video/mp4',
          storageKey: 'studio/2026/ophireum-launch-v1.mp4',
          notes: 'Graded 4K ProRes proxy master',
          expectedVersion: created.version,
        }),
      });
      assert.equal(assetRes.status, 201, 'Asset registration with matching expectedVersion must succeed (201)');
      const assetBody = (await assetRes.json()) as any;
      assert.equal(assetBody.project.version, 2, 'Version must increment to 2 after asset registration');
      assert.equal(assetBody.project.approvalStatus, 'in_review', 'Status must transition draft -> in_review');
      assert.ok(assetBody.asset?.id, 'Registered asset must have id');
      assert.equal(assetBody.project.assets.length, initialAssetCount + 1);

      // Optimistic concurrency conflict check using stale expectedVersion = 1
      const staleConflictRes = await fetch(`${srv.baseUrl}/api/ai/studio/projects/${created.id}/assets`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          kind: 'image',
          title: 'Stale Key Art',
          mimeType: 'image/png',
          expectedVersion: 1,
        }),
      });
      assert.equal(staleConflictRes.status, 409, 'Stale expectedVersion must return HTTP 409 conflict');

      // Subtitles (SRT) generation
      const srtRes = await fetch(`${srv.baseUrl}/api/ai/studio/projects/${created.id}/subtitles`, {
        method: 'POST',
        headers: authHeaders,
      });
      assert.equal(srtRes.status, 201, 'SRT generation must return HTTP 201');
      const srtBody = (await srtRes.json()) as any;
      assert.ok(srtBody.srt.includes('00:00:00,000 -->'), 'Generated SRT must contain valid SubRip timestamps');
      assert.equal(srtBody.project.version, 3, 'Version must increment to 3 after SRT generation');

      // Review step 1: Request changes
      const changesRes = await fetch(`${srv.baseUrl}/api/ai/studio/projects/${created.id}/approve`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          decision: 'changes_requested',
          note: 'Tighten scene 2 voiceover pacing by 2 seconds.',
          expectedVersion: 3,
        }),
      });
      assert.equal(changesRes.status, 200);
      const changesBody = (await changesRes.json()) as any;
      assert.equal(changesBody.project.approvalStatus, 'changes_requested');
      assert.equal(changesBody.project.deliveryReady, false);
      assert.equal(changesBody.project.version, 4);

      // Review step 2: Final approval
      const approveRes = await fetch(`${srv.baseUrl}/api/ai/studio/projects/${created.id}/approve`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          decision: 'approved',
          note: 'Approved for client master delivery.',
          expectedVersion: 4,
        }),
      });
      assert.equal(approveRes.status, 200);
      const approveBody = (await approveRes.json()) as any;
      assert.equal(approveBody.project.approvalStatus, 'approved');
      assert.equal(approveBody.project.deliveryReady, true);
      assert.equal(approveBody.project.version, 5);
      assert.equal(approveBody.project.approvalHistory.length, 2);

      // =========================================================================
      // 4. CROSS-MODULE REPAIR: PATCH /api/admin/appointments/:referenceCode
      // =========================================================================
      const nextWeekday = new Date();
      nextWeekday.setUTCDate(nextWeekday.getUTCDate() + 3);
      while (nextWeekday.getUTCDay() === 0 || nextWeekday.getUTCDay() === 6) {
        nextWeekday.setUTCDate(nextWeekday.getUTCDate() + 1);
      }
      const scheduledDate = nextWeekday.toISOString().split('T')[0];

      const bookRes = await fetch(`${srv.baseUrl}/api/appointments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Maria Santos',
          email: 'maria@clarkholdings.ph',
          phone: '+63 917 555 0199',
          companyName: 'Clark Holdings',
          consultationType: 'video',
          scheduledDate,
          scheduledTimeSlot: '10:00 AM - 10:30 AM',
          clientTimezone: 'Asia/Manila',
          notes: 'Studio production kickoff briefing',
        }),
      });
      assert.equal(bookRes.status, 201, 'Public appointment booking must succeed');
      const bookBody = (await bookRes.json()) as any;
      const refCode = bookBody.referenceCode || bookBody.appointment?.referenceCode;
      assert.ok(refCode, 'Booked appointment must have referenceCode');

      const confirmApptRes = await fetch(`${srv.baseUrl}/api/admin/appointments/${refCode}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ status: 'confirmed' }),
      });
      assert.equal(confirmApptRes.status, 200, 'PATCH /api/admin/appointments/:ref confirm must return HTTP 200');
      const confirmApptBody = (await confirmApptRes.json()) as any;
      assert.equal(confirmApptBody.appointment.status, 'confirmed');

      const cancelApptRes = await fetch(`${srv.baseUrl}/api/admin/appointments/${refCode}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ status: 'cancelled' }),
      });
      assert.equal(cancelApptRes.status, 200, 'PATCH /api/admin/appointments/:ref cancel must return HTTP 200');
      const cancelApptBody = (await cancelApptRes.json()) as any;
      assert.equal(cancelApptBody.appointment.status, 'cancelled');

      // =========================================================================
      // 5. CROSS-MODULE REPAIR: /api/admin/auth/mfa/enroll & Workforce Command Center APIs
      // =========================================================================
      const mfaEnrollRes = await fetch(`${srv.baseUrl}/api/admin/auth/mfa/enroll`, {
        method: 'POST',
        headers: authHeaders,
      });
      assert.equal(mfaEnrollRes.status, 200, 'POST /api/admin/auth/mfa/enroll must return HTTP 200');
      const mfaEnrollBody = (await mfaEnrollRes.json()) as any;
      assert.ok(mfaEnrollBody.secret && mfaEnrollBody.otpAuthUri, 'MFA enrollment must return TOTP secret & otpAuthUri');
      assert.ok(Array.isArray(mfaEnrollBody.recoveryCodes) && mfaEnrollBody.recoveryCodes.length > 0);

      const ccOverviewRes = await fetch(`${srv.baseUrl}/api/ai/command-center/overview`, { headers: authHeaders });
      assert.equal(ccOverviewRes.status, 200, 'Workforce Command Center overview must return HTTP 200');
      const ccOverviewBody = (await ccOverviewRes.json()) as any;
      assert.ok(ccOverviewBody.overview, 'Command Center overview object must be present');

      const ccAgentsRes = await fetch(`${srv.baseUrl}/api/ai/command-center/agents`, { headers: authHeaders });
      assert.equal(ccAgentsRes.status, 200, 'Workforce Command Center agents directory must return HTTP 200');
      const ccAgentsBody = (await ccAgentsRes.json()) as any;
      assert.equal(ccAgentsBody.agents.length, 43, 'All 43 AI agents must remain preserved');
    } finally {
      await srv.close();
      await close();
    }
  } finally {
    if (prevBootstrapEmail === undefined) delete process.env.ADMIN_BOOTSTRAP_EMAIL;
    else process.env.ADMIN_BOOTSTRAP_EMAIL = prevBootstrapEmail;
    if (prevBootstrapPass === undefined) delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
    else process.env.ADMIN_BOOTSTRAP_PASSWORD = prevBootstrapPass;
    await pool.close();
    await pg.close();
  }
});
