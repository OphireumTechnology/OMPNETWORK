import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { scanSqlDirectory, stripSqlCommentsPreservingLines } from '../scripts/check-sql-security.mjs';
import { AIVoiceService } from '../src/services/aiVoiceService';
import { AI_WORKFORCE_AGENTS } from '../src/server/ai/workforceService';
import { INNOVATION_AI_AGENTS } from '../src/server/innovation/innovationAgents';
import { INNOVATION_NAV_LINKS } from '../src/innovation/InnovationLayout';

const ROOT = process.cwd();

test('Recovery 15.0 — SQL security gate strips comments accurately and rejects executable permissive policies', () => {
  const realScan = scanSqlDirectory(path.join(ROOT, 'supabase'));
  assert.ok(realScan.filesScanned >= 10, `Expected >= 10 SQL migration files, scanned ${realScan.filesScanned}`);
  assert.equal(realScan.violations.length, 0, `Unexpected SQL violations: ${JSON.stringify(realScan.violations)}`);

  // Migration 009 must also contain zero literal USING (true) even in comments
  const mig009 = fs.readFileSync(path.join(ROOT, 'supabase/migrations/009_ai_innovation_network_v2.sql'), 'utf8');
  assert.equal(/USING\s*\(\s*true\s*\)/i.test(mig009), false);

  // Comment stripper must remove -- and nested /* */ comments while preserving SQL strings
  const sampleSql = [
    '-- comment with USING (true) and live_payments_enabled = true',
    '/* block comment /* nested USING (true) */ still comment WITH CHECK (true) */',
    "SELECT 'safe literal text';",
  ].join('\n');
  const stripped = stripSqlCommentsPreservingLines(sampleSql);
  assert.equal(/USING\s*\(\s*true\s*\)/i.test(stripped), false);
  assert.equal(/WITH\s+CHECK\s*\(\s*true\s*\)/i.test(stripped), false);
  assert.ok(stripped.includes("SELECT 'safe literal text';"));

  // Synthetic negative tests in an isolated temp directory
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ophireum-sql-gate-'));
  try {
    // 1) Comments-only mention MUST pass
    const commentOnlyFile = path.join(tmpDir, '01_comment_only.sql');
    fs.writeFileSync(
      commentOnlyFile,
      '-- Documenting why USING (true) is prohibited.\nCREATE TABLE t_safe (id INT);\n',
      'utf8'
    );
    const commentScan = scanSqlDirectory(commentOnlyFile);
    assert.equal(commentScan.violations.length, 0);

    // 2) Executable USING (true), WITH CHECK (true), and live_payments_enabled = true MUST fail
    const badFile = path.join(tmpDir, '02_bad_policies.sql');
    fs.writeFileSync(
      badFile,
      [
        'CREATE POLICY p_bad_select ON public.demo FOR SELECT USING (true);',
        'CREATE POLICY p_bad_insert ON public.demo FOR INSERT WITH CHECK (true);',
        'ALTER TABLE public.settings ADD COLUMN live_payments_enabled BOOLEAN NOT NULL DEFAULT true;',
      ].join('\n'),
      'utf8'
    );
    const badScan = scanSqlDirectory(badFile);
    assert.equal(badScan.violations.length, 3);
    assert.deepEqual(
      badScan.violations.map((v: { ruleId: string }) => v.ruleId),
      ['RLS_PERMISSIVE_USING_TRUE', 'RLS_PERMISSIVE_WITH_CHECK_TRUE', 'LIVE_PAYMENTS_ENABLED_TRUE']
    );

    // CLI runner MUST exit non-zero on badFile
    let failedAsExpected = false;
    try {
      execFileSync(process.execPath, [path.join(ROOT, 'scripts/check-sql-security.mjs'), badFile], {
        stdio: 'pipe',
      });
    } catch {
      failedAsExpected = true;
    }
    assert.equal(failedAsExpected, true, 'SQL security CLI must exit non-zero on executable violations');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Recovery 15.0 — Footer removes internal palette hex spec while preserving corporate & legal records', () => {
  const footerSrc = fs.readFileSync(path.join(ROOT, 'src/components/Footer.tsx'), 'utf8');
  assert.equal(footerSrc.includes('Graphite #111827 · Cyan #00C2C7 · Gold #D4AF37'), false);
  assert.ok(footerSrc.includes('Privacy Policy'));
  assert.ok(footerSrc.includes('Terms of Service'));
  assert.ok(footerSrc.includes('AI Innovation Network Overview'));
  assert.ok(footerSrc.includes('COMPANY_CONFIG.name'));
  assert.ok(footerSrc.includes('COMPANY_CONFIG.founderCeo'));
});

test('Recovery 15.0 — AIVoiceService recovers cleanly from WebKit hanging AudioWorklet.addModule and repeats 3x start/mute/stop cycles', async () => {
  const origWindow = (globalThis as Record<string, unknown>).window;
  const origNavigator = (globalThis as Record<string, unknown>).navigator;
  const origFetch = globalThis.fetch;
  const origAudioWorkletNode = (globalThis as Record<string, unknown>).AudioWorkletNode;
  const origRaf = (globalThis as Record<string, unknown>).requestAnimationFrame;
  const origCaf = (globalThis as Record<string, unknown>).cancelAnimationFrame;

  let closedContexts = 0;
  const createdTracks: Array<{ enabled: boolean; readyState: string; stopped: boolean }> = [];

  class HangingWebKitAudioContext {
    public state = 'suspended';
    public sampleRate = 48000;
    public currentTime = 0;
    public destination = {};
    public onstatechange: (() => void) | null = null;
    public audioWorklet = {
      // Simulates headless Linux WebKit where addModule() hangs indefinitely without resolving
      addModule: () => new Promise<void>(() => {}),
    };
    public async resume() {
      this.state = 'running';
    }
    public createMediaStreamSource() {
      return { connect() {}, disconnect() {} };
    }
    public createAnalyser() {
      return {
        fftSize: 64,
        frequencyBinCount: 32,
        getByteFrequencyData() {},
        disconnect() {},
      };
    }
    public createGain() {
      return { gain: { value: 1 }, connect() {}, disconnect() {} };
    }
    public createScriptProcessor() {
      return { onaudioprocess: null, connect() {}, disconnect() {} };
    }
    public async close() {
      if (this.state !== 'closed') {
        this.state = 'closed';
        closedContexts += 1;
      }
    }
  }

  class MockAudioWorkletNode {
    public port = { onmessage: null };
    public disconnect() {}
  }

  try {
    (globalThis as Record<string, unknown>).AudioWorkletNode = MockAudioWorkletNode;
    (globalThis as Record<string, unknown>).requestAnimationFrame = () => 1;
    (globalThis as Record<string, unknown>).cancelAnimationFrame = () => {};
    (globalThis as Record<string, unknown>).window = {
      isSecureContext: true,
      location: { hostname: 'localhost', protocol: 'http:', host: '127.0.0.1:3000' },
      AudioContext: HangingWebKitAudioContext,
      speechSynthesis: {
        getVoices: () => [],
        speak: () => {},
        cancel: () => {},
      },
    };
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        mediaDevices: {
          getUserMedia: async () => {
            const track = {
              id: `trk-${createdTracks.length + 1}`,
              kind: 'audio',
              enabled: true,
              readyState: 'live',
              stopped: false,
              stop() {
                this.readyState = 'ended';
                this.enabled = false;
                this.stopped = true;
              },
              addEventListener() {},
              removeEventListener() {},
            };
            createdTracks.push(track);
            return {
              getAudioTracks: () => [track],
              getTracks: () => [track],
            };
          },
          // Also simulate hanging enumerateDevices() in WebKit
          enumerateDevices: () => new Promise<MediaDeviceInfo[]>(() => {}),
        },
      },
    });
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          sessionId: 'opm-webkit-test',
          sessionToken: 'tok-test',
          serverGeminiAvailable: false,
          degradedNotice: 'Catalog fallback active',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const svc = new AIVoiceService();

    // Run 3 consecutive stability cycles (matching CI 3x WebKit/iPad gate)
    for (let cycle = 1; cycle <= 3; cycle += 1) {
      const t0 = Date.now();
      const started = await svc.startSession('opm-webkit-test');
      const elapsedMs = Date.now() - t0;

      assert.equal(started, true, `Cycle ${cycle} must succeed despite hanging AudioWorklet.addModule`);
      assert.ok(elapsedMs < 2500, `Cycle ${cycle} took ${elapsedMs}ms (must recover well below 45s timeout)`);
      assert.equal(svc.hasActiveAudioTrack(), true);
      assert.equal(svc.isAudioTrackEnabled(), true);

      // Mute -> Unmute verification
      svc.setMicMuted(true);
      assert.equal(svc.getIsMicMuted(), true);
      assert.equal(svc.isAudioTrackEnabled(), false);
      assert.equal(svc.getLifecycleState(), 'MUTED');

      svc.setMicMuted(false);
      assert.equal(svc.getIsMicMuted(), false);
      assert.equal(svc.isAudioTrackEnabled(), true);

      // Speaker mute/unmute
      svc.setSpeakerMuted(true);
      assert.equal(svc.getIsSpeakerMuted(), true);
      svc.setSpeakerMuted(false);
      assert.equal(svc.getIsSpeakerMuted(), false);

      // Hanging enumerateDevices must resolve quickly to []
      const devices = await svc.listAudioInputDevices(120);
      assert.deepEqual(devices, []);

      // Stop cleanly -> track stopped, status disconnected, lifecycle IDLE
      svc.stopSession();
      assert.equal(svc.getStatus(), 'disconnected');
      assert.equal(svc.getLifecycleState(), 'IDLE');
      assert.equal(svc.hasActiveAudioTrack(), false);
      assert.equal(createdTracks[createdTracks.length - 1].readyState, 'ended');
      assert.equal(createdTracks[createdTracks.length - 1].stopped, true);
    }

    assert.equal(createdTracks.length, 3);
    assert.ok(closedContexts >= 3, `Expected AudioContexts to close on stopSession (closed=${closedContexts})`);
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
    if (origNavigator !== undefined) {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNavigator });
    }
    globalThis.fetch = origFetch;
    if (origAudioWorkletNode === undefined) delete (globalThis as Record<string, unknown>).AudioWorkletNode;
    else (globalThis as Record<string, unknown>).AudioWorkletNode = origAudioWorkletNode;
    if (origRaf === undefined) delete (globalThis as Record<string, unknown>).requestAnimationFrame;
    else (globalThis as Record<string, unknown>).requestAnimationFrame = origRaf;
    if (origCaf === undefined) delete (globalThis as Record<string, unknown>).cancelAnimationFrame;
    else (globalThis as Record<string, unknown>).cancelAnimationFrame = origCaf;
  }
});

test('Recovery 15.0 — Public asset hygiene, CI/CD release protection gates, and 43-agent / 15-page preservation', () => {
  // Public directory must not contain internal AI Studio workspace artifacts
  assert.equal(fs.existsSync(path.join(ROOT, 'public/assets/aistudio')), false);

  const ciYml = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  assert.ok(ciYml.includes('node scripts/check-sql-security.mjs'));
  assert.ok(ciYml.includes('run: npm test'));
  assert.equal(ciYml.includes('grep -rnE "USING \\(true\\)"'), false);

  const deployYml = fs.readFileSync(path.join(ROOT, '.github/workflows/deploy-pages.yml'), 'utf8');
  assert.ok(deployYml.includes('node scripts/check-sql-security.mjs'));
  assert.ok(deployYml.includes('postgres-live-integration:'));
  assert.ok(deployYml.includes('playwright-e2e:'));
  assert.ok(deployYml.includes('needs: [verify, postgres-live-integration, playwright-e2e]'));
  assert.ok(deployYml.includes('needs: [verify, postgres-live-integration, playwright-e2e, build]'));
  assert.ok(deployYml.includes('--project=webkit-desktop --project=tablet --retries=0'));
  const pagesBuildJob = deployYml.split('\n  build:\n')[1]?.split('\n  deploy:\n')[0] || '';
  assert.match(pagesBuildJob, /npm exec -- vite build/, 'Pages must compile only the public frontend');

  // Non-destructive preservation of all 43 AI agents (25 Enterprise A00-A24 + 18 Innovation I01-I18) and 15 Innovation pages
  assert.equal(AI_WORKFORCE_AGENTS.length, 25);
  assert.equal(INNOVATION_AI_AGENTS.length, 18);
  assert.equal(AI_WORKFORCE_AGENTS.length + INNOVATION_AI_AGENTS.length, 43);
  assert.equal(INNOVATION_NAV_LINKS.length, 15);
});
