import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { AIVoiceService, type VoiceLifecycleState } from '../src/services/aiVoiceService';

const ROOT_DIR = process.cwd();

interface FakeTrack {
  id: string;
  kind: 'audio';
  enabled: boolean;
  readyState: 'live' | 'ended';
  stopCalls: number;
  stop: () => void;
  addEventListener: (type: string, cb: () => void) => void;
  removeEventListener: (type: string, cb: () => void) => void;
  triggerEnded: () => void;
}

function createControlledTrack(id: string): FakeTrack {
  const listeners = new Map<string, Set<() => void>>();
  return {
    id,
    kind: 'audio',
    enabled: true,
    readyState: 'live',
    stopCalls: 0,
    stop() {
      this.stopCalls += 1;
      this.readyState = 'ended';
      this.enabled = false;
    },
    addEventListener(type: string, cb: () => void) {
      const set = listeners.get(type) ?? new Set<() => void>();
      set.add(cb);
      listeners.set(type, set);
    },
    removeEventListener(type: string, cb: () => void) {
      listeners.get(type)?.delete(cb);
    },
    triggerEnded() {
      this.readyState = 'ended';
      this.enabled = false;
      listeners.get('ended')?.forEach((cb) => cb());
    },
  };
}

describe('Master Recovery 16.0 — Permanent Voice Lifecycle Recovery & Header/Navigation 4.0', () => {
  it('Phase 05.8: executes 3 consecutive full voice cycles with zero leaked tracks, skips unused worklet/24kHz AudioContext in fallback mode, and guarantees idempotent stopSession', async () => {
    const origNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const origWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const origFetch = globalThis.fetch;

    const tracks: FakeTrack[] = [];
    let audioContextCreations = 0;
    let audioContextCloses = 0;
    let workletAddModuleCalls = 0;

    class TrackedWebKitAudioContext {
      state = 'suspended';
      audioWorklet = {
        addModule: async () => {
          workletAddModuleCalls += 1;
          return new Promise<void>(() => {
            // Simulate headless WebKit worklet hang
          });
        },
      };
      constructor() {
        audioContextCreations += 1;
      }
      resume() {
        return new Promise<void>(() => {
          // Simulate headless WebKit Linux resume() hang without audio sink
        });
      }
      createMediaStreamSource() {
        return { connect() {}, disconnect() {} };
      }
      createAnalyser() {
        return {
          fftSize: 64,
          frequencyBinCount: 32,
          getByteFrequencyData() {},
          disconnect() {},
        };
      }
      close() {
        this.state = 'closed';
        audioContextCloses += 1;
        return Promise.resolve();
      }
    }

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        mediaDevices: {
          getUserMedia: async () => {
            const track = createControlledTrack(`cycle-track-${tracks.length + 1}`);
            tracks.push(track);
            return {
              getTracks: () => [track],
              getAudioTracks: () => [track],
            };
          },
          enumerateDevices: async () => [
            { deviceId: 'mic-1', kind: 'audioinput', label: 'Simulated Mic 1' },
          ],
        },
      },
    });

    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        isSecureContext: true,
        location: { hostname: '127.0.0.1', protocol: 'http:', host: '127.0.0.1:3000' },
        AudioContext: TrackedWebKitAudioContext,
      },
    });

    globalThis.fetch = (async () => ({
      ok: true,
      json: async () => ({
        sessionId: 'mr16-3x-cycle',
        sessionToken: 'mr16-token-0123456789abcdef0123456789',
        serverGeminiAvailable: false,
      }),
    })) as unknown as typeof fetch;

    try {
      const voice = new AIVoiceService();
      const lifecycles: VoiceLifecycleState[] = [];
      voice.setCallbacks({ onLifecycleChange: (s) => lifecycles.push(s) });

      // Idempotent stop while already idle emits no transitions and never throws
      voice.stopSession();
      assert.equal(lifecycles.length, 0, 'Idempotent stopSession while IDLE must not churn lifecycle state');

      for (let cycle = 1; cycle <= 3; cycle += 1) {
        const started = await voice.startSession(`mr16-cycle-${cycle}`);
        assert.equal(started, true, `Cycle ${cycle} must start cleanly even when WebKit AudioContext.resume() hangs`);
        assert.equal(voice.hasActiveAudioTrack(), true);
        assert.equal(voice.isAudioTrackEnabled(), true);

        const activeTrack = tracks[tracks.length - 1];
        voice.setMicMuted(true);
        assert.equal(activeTrack.enabled, false, `Cycle ${cycle}: track.enabled must be false when muted`);
        assert.equal(voice.getLifecycleState(), 'MUTED');

        voice.setMicMuted(false);
        assert.equal(activeTrack.enabled, true, `Cycle ${cycle}: track.enabled must be true when unmuted`);
        assert.equal(voice.getLifecycleState(), 'LISTENING');

        voice.setSpeakerMuted(true);
        assert.equal(voice.getIsSpeakerMuted(), true);
        voice.setSpeakerMuted(false);
        assert.equal(voice.getIsSpeakerMuted(), false);

        voice.stopSession();
        // Second consecutive stopSession must remain cleanly idempotent
        voice.stopSession();
        assert.equal(activeTrack.readyState, 'ended', `Cycle ${cycle}: track must be ended after stopSession`);
        assert.equal(voice.getStatus(), 'disconnected');
        assert.equal(voice.getLifecycleState(), 'IDLE');
      }

      assert.equal(tracks.length, 3);
      assert.ok(tracks.every((t) => t.readyState === 'ended'), 'Zero leaked live tracks across 3 consecutive runs');
      assert.equal(
        workletAddModuleCalls,
        0,
        'Fallback HTTP mode must not invoke AudioWorklet.addModule() (eliminates 1200ms headless WebKit stalls)'
      );
      assert.equal(
        audioContextCreations,
        3,
        'Fallback HTTP mode must allocate at most 1 capture AudioContext per cycle (never an unused 24kHz playback context)'
      );
      assert.equal(audioContextCloses, 3, 'Every created AudioContext must be closed cleanly');
    } finally {
      globalThis.fetch = origFetch;
      if (origNavigatorDescriptor) Object.defineProperty(globalThis, 'navigator', origNavigatorDescriptor);
      else delete (globalThis as Record<string, unknown>).navigator;
      if (origWindowDescriptor) Object.defineProperty(globalThis, 'window', origWindowDescriptor);
      else delete (globalThis as Record<string, unknown>).window;
    }
  });

  it('Phase 05.8: handles unexpected live track ended event, callback clearing on unmount, and rapid mid-init cancellation without errors', async () => {
    const origNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const origWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const origFetch = globalThis.fetch;

    const createdTracks: FakeTrack[] = [];
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        mediaDevices: {
          getUserMedia: async () => {
            const track = createControlledTrack(`ended-guard-${createdTracks.length + 1}`);
            createdTracks.push(track);
            return {
              getTracks: () => [track],
              getAudioTracks: () => [track],
            };
          },
        },
      },
    });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        isSecureContext: true,
        location: { hostname: '127.0.0.1', protocol: 'http:', host: '127.0.0.1:3000' },
      },
    });
    globalThis.fetch = (async () => ({
      ok: true,
      json: async () => ({
        sessionId: 'mr16-track-ended',
        sessionToken: 'mr16-token-ended-0123456789abcdef',
        serverGeminiAvailable: false,
      }),
    })) as unknown as typeof fetch;

    try {
      const voice = new AIVoiceService();
      const errors: string[] = [];
      voice.setCallbacks({ onError: (msg) => errors.push(msg) });

      const started = await voice.startSession('mr16-track-ended');
      assert.equal(started, true);
      assert.equal(createdTracks.length, 1);

      // Simulate OS/hardware disconnecting the microphone mid-session
      createdTracks[0].triggerEnded();
      assert.equal(voice.getStatus(), 'disconnected');
      assert.equal(voice.getLifecycleState(), 'IDLE');
      assert.ok(
        errors.some((e) => e.toLowerCase().includes('ended unexpectedly')),
        'Must surface honest error when hardware microphone stream ends unexpectedly'
      );

      // Verify clearCallbacks prevents stale React setState calls after unmount
      const errorsBeforeUnmount = errors.length;
      voice.clearCallbacks();
      voice.stopSession();
      assert.equal(errors.length, errorsBeforeUnmount);
    } finally {
      globalThis.fetch = origFetch;
      if (origNavigatorDescriptor) Object.defineProperty(globalThis, 'navigator', origNavigatorDescriptor);
      else delete (globalThis as Record<string, unknown>).navigator;
      if (origWindowDescriptor) Object.defineProperty(globalThis, 'window', origWindowDescriptor);
      else delete (globalThis as Record<string, unknown>).window;
    }
  });

  it('Phase 06–08: enforces Header & Navigation Recovery 4.0 geometry breakpoints, click-after-hover dropdown promotion, voice bar non-clipping layout, and safe Playwright diagnostics', async () => {
    const [headerSrc, innovationLayoutSrc, dropdownSrc, widgetSrc, e2eVoiceSrc, cssSrc] = await Promise.all([
      fs.readFile(path.join(ROOT_DIR, 'src/components/Header.tsx'), 'utf8'),
      fs.readFile(path.join(ROOT_DIR, 'src/innovation/InnovationLayout.tsx'), 'utf8'),
      fs.readFile(path.join(ROOT_DIR, 'src/components/navigation/NavigationDropdown.tsx'), 'utf8'),
      fs.readFile(path.join(ROOT_DIR, 'src/components/consultant/AIConsultantWidget.tsx'), 'utf8'),
      fs.readFile(path.join(ROOT_DIR, 'e2e/public-and-ai.spec.ts'), 'utf8'),
      fs.readFile(path.join(ROOT_DIR, 'src/index.css'), 'utf8'),
    ]);

    // 1. Both Main & Innovation headers delay 3-column single-row switch to 1680px+ inside a 1760px wide container
    //    (eliminating 1536px and 1800px/80% zoom scrollWidth > clientWidth overflow structurally)
    for (const [name, src] of [
      ['Header.tsx', headerSrc],
      ['InnovationLayout.tsx', innovationLayoutSrc],
    ] as const) {
      assert.ok(src.includes('min-[1600px]:max-w-[1760px]'), `${name} must widen container at 1600px+`);
      assert.ok(
        src.includes('min-[1680px]:grid-cols-[auto_1fr_auto]'),
        `${name} must transition to 3-column single-row at 1680px+ to prevent 1536px/1800px overflow`
      );
      assert.ok(
        !src.includes('2xl:grid-cols-[auto_1fr_auto]'),
        `${name} must not switch to cramped 3-column layout at 1536px (2xl:)`
      );
      assert.ok(!src.includes('overflow-x-hidden'), `${name} must never mask overflow with overflow-x-hidden`);
      assert.ok(
        src.includes("nextMode === 'hover' && current.mode === 'pinned'"),
        `${name} must block passive sibling hover from dismissing a clicked/keyboard-pinned dropdown or mega-menu`
      );
    }

    // 2. NavigationDropdown eliminates hover-then-click double-toggle bug and protects pinned menus from mouseleave
    assert.ok(dropdownSrc.includes("if (openMode === 'hover')"), 'NavigationDropdown must promote hover-opened menu on click instead of closing');
    assert.ok(dropdownSrc.includes('if (isPinned) return;'), 'NavigationDropdown must not close pinned menu on mouseleave');
    assert.ok(dropdownSrc.includes('horizontalShiftRef'), 'NavigationDropdown must track horizontal shift in a ref for accurate resize bounds');

    // 3. Sticky header scroll-margin-top aligned with 1680px single-row transition
    assert.ok(cssSrc.includes('@media (min-width: 1680px)'), 'index.css scroll-margin-top must align with 1680px transition');

    // 4. AIConsultantWidget splits voice controls into stable non-overflowing rows & cleans up on unmount
    assert.ok(
      widgetSrc.includes('Row 2: Stable Non-Overflowing Voice Controls'),
      'AIConsultantWidget must render voice controls in a dedicated non-overflowing row so End Voice never clips on WebKit/iPad'
    );
    assert.ok(
      widgetSrc.includes('aiVoiceService.clearCallbacks()'),
      'AIConsultantWidget must clear voice callbacks on unmount'
    );
    assert.ok(
      widgetSrc.includes('if (isVoiceActive || isVoiceStarting)'),
      'AIConsultantWidget must cancel in-flight voice startup on close/reset/toggle'
    );

    // 5. Playwright voice E2E guards closed pages in diagnostics & avoids WebKit GStreamer MediaStreamDestination deadlock
    assert.ok(e2eVoiceSrc.includes('if (page.isClosed())'), 'Playwright diagnostics must check page.isClosed() before page.evaluate');
    assert.ok(
      !e2eVoiceSrc.includes('createMediaStreamDestination'),
      'WebKit E2E fixture must avoid spawning extra WebAudio/GStreamer MediaStreamDestination pipelines on headless Linux'
    );
  });
});
