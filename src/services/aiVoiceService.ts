/**
 * OPHIREUM AI Solutions Consultant — Native Realtime Voice & Fallback Engine (Phase 22)
 *
 * Primary Mode:
 * - Backend-mediated WebSocket gateway (/api/voice/live) bridging to Gemini 3.8 Live API
 * - AudioWorkletNode 16kHz 16-bit PCM capture (with ScriptProcessorNode fallback)
 * - Dedicated 24kHz AudioContext gapless PCM playback queue (`nextStartTime`)
 * - Natural barge-in interruption (instant playback flush + server interrupt signal)
 * - Audio input device enumeration & switching (`enumerateDevices()`)
 * - Automatic session continuity via shared `sessionId` + `sessionToken` + reconnect
 *
 * Preserved Fallback Modes (when Gemini Live is unavailable or browser restricts WebSockets/Worklets):
 * - Web Speech API (SpeechRecognition) + MediaRecorder (/api/voice/transcribe)
 * - Backend Gemini WAV TTS (/api/voice/speak) + Browser SpeechSynthesis
 * - Full text consultation continuity
 */

import { ConsultationAppointment } from './supabaseService';
import { apiUrl } from '../lib/apiClient';

export type VoiceState =
  | 'disconnected'
  | 'connecting'
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'error';

export type VoiceLifecycleState =
  | 'IDLE'
  | 'REQUESTING_PERMISSION'
  | 'INITIALIZING'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'LISTENING'
  | 'PROCESSING'
  | 'SPEAKING'
  | 'MUTED'
  | 'RECONNECTING'
  | 'ENDING'
  | 'ENDED'
  | 'CANCELLED'
  | 'ERROR';

export type VoiceLanguage = 'en-US' | 'fil-PH';
export type VoiceTransportKind = 'gemini_live_ws' | 'fallback_http';

export interface AudioInputDeviceOption {
  deviceId: string;
  label: string;
}

export interface VoiceEventCallbacks {
  onStatusChange?: (status: VoiceState) => void;
  onLifecycleChange?: (lifecycle: VoiceLifecycleState) => void;
  onTransportChange?: (transport: VoiceTransportKind) => void;
  onTranscript?: (text: string, isFinal: boolean) => void;
  onAiResponse?: (text: string, intent?: any) => void;
  onVolumeChange?: (volume: number) => void;
  onAppointmentBooked?: (appointment: ConsultationAppointment) => void;
  onBookingRequested?: () => void;
  onDegradedNotice?: (notice: string | null) => void;
  onSessionId?: (sessionId: string, sessionToken?: string) => void;
  onError?: (errorMessage: string) => void;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToInt16Array(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

function buildLiveWsUrl(): string {
  const httpPath = apiUrl('/api/voice/live');
  if (httpPath.startsWith('https://')) return `wss://${httpPath.slice(8)}`;
  if (httpPath.startsWith('http://')) return `ws://${httpPath.slice(7)}`;
  if (typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}${httpPath.startsWith('/') ? '' : '/'}${httpPath}`;
  }
  return 'ws://127.0.0.1:3000/api/voice/live';
}

export class AIVoiceService {
  private status: VoiceState = 'disconnected';
  private lifecycleState: VoiceLifecycleState = 'IDLE';
  private transport: VoiceTransportKind = 'fallback_http';
  private language: VoiceLanguage = 'en-US';
  private callbacks: VoiceEventCallbacks = {};

  private captureAudioContext: AudioContext | null = null;
  private playbackAudioContext: AudioContext | null = null;
  private mediaStreamSource: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptProcessor: ScriptProcessorNode | null = null;
  private mediaStream: MediaStream | null = null;
  private animationFrameId: number | null = null;

  private activePlaybackSources = new Set<AudioBufferSourceNode>();
  private nextPlaybackTime = 0;

  private liveWs: WebSocket | null = null;
  private liveWsActive = false;
  private wsReconnectAttempts = 0;
  private wsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private intentionalStop = false;
  private sessionGeneration = 0;
  private isStarting = false;
  private trackEndedCleanup: (() => void) | null = null;

  private recognition: any = null;
  private isRecognitionRunning = false;
  private recognitionRestartTimeout: any = null;
  private recognitionReconnectAttempts = 0;

  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private isRecordingClip = false;

  private currentAudio: HTMLAudioElement | null = null;
  private currentAudioUrl: string | null = null;
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private speakAbortController: AbortController | null = null;
  private sessionAbortController: AbortController | null = null;
  private speechSafetyTimer: ReturnType<typeof setTimeout> | null = null;

  private isSpeakerMuted = false;
  private isMicMuted = false;
  private serverGeminiAvailable = true;
  private selectedDeviceId = '';

  private sessionId = '';
  private sessionToken = '';
  private conversationHistory: Array<{ sender: 'user' | 'ai'; text: string }> = [];

  constructor() {
    this.sessionId = `opm-session-${Date.now()}`;
  }

  public setCallbacks(callbacks: VoiceEventCallbacks) {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  public clearCallbacks() {
    this.callbacks = {};
  }

  public getSessionId(): string {
    return this.sessionId;
  }

  public getSessionToken(): string {
    return this.sessionToken;
  }

  public setSessionId(sessionId: string, sessionToken?: string) {
    if (sessionId && sessionId.trim()) {
      this.sessionId = sessionId.trim().slice(0, 80);
    }
    if (sessionToken && sessionToken.trim()) {
      this.sessionToken = sessionToken.trim();
    }
  }

  public getStatus(): VoiceState {
    return this.status;
  }

  public getLifecycleState(): VoiceLifecycleState {
    return this.lifecycleState;
  }

  public getTransport(): VoiceTransportKind {
    return this.transport;
  }

  public getLanguage(): VoiceLanguage {
    return this.language;
  }

  public getSelectedDeviceId(): string {
    return this.selectedDeviceId;
  }

  public async listAudioInputDevices(timeoutMs = 1500): Promise<AudioInputDeviceOption[]> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return [];
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const devices = await Promise.race<MediaDeviceInfo[]>([
        navigator.mediaDevices.enumerateDevices(),
        new Promise<MediaDeviceInfo[]>((resolve) => {
          timer = setTimeout(() => resolve([]), timeoutMs);
        }),
      ]);
      return devices
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Microphone ${idx + 1}`,
        }));
    } catch {
      return [];
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  public async setAudioInputDevice(deviceId: string): Promise<void> {
    this.selectedDeviceId = deviceId;
    if (this.status !== 'disconnected' && this.status !== 'error') {
      const currentSid = this.sessionId;
      const currentTok = this.sessionToken;
      this.stopSession();
      await this.startSession(currentSid, currentTok);
    }
  }

  public supportsNativeSpeechRecognition(): boolean {
    if (typeof window === 'undefined') return false;
    return Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  }

  public isPushToTalkRecording(): boolean {
    return this.isRecordingClip;
  }

  public setLanguage(lang: VoiceLanguage) {
    this.language = lang;
    if (this.recognition) {
      this.recognition.lang = lang;
    }
  }

  public setMicMuted(muted: boolean) {
    this.isMicMuted = muted;
    if (this.mediaStream) {
      this.mediaStream.getAudioTracks().forEach((track) => {
        track.enabled = !muted;
      });
    }
    if (this.liveWs && this.liveWs.readyState === WebSocket.OPEN) {
      this.liveWs.send(JSON.stringify({ type: 'mute', muted }));
    }
    if (muted) {
      if (this.status === 'listening') {
        this.setStatus('idle');
      }
      if (this.status !== 'disconnected' && this.status !== 'error') {
        this.setLifecycleState('MUTED');
      }
    } else if (this.status !== 'disconnected' && this.status !== 'error') {
      if (this.status === 'idle') {
        this.setStatus('listening');
      } else {
        this.setLifecycleState('LISTENING');
      }
    }
  }

  public setSpeakerMuted(muted: boolean) {
    this.isSpeakerMuted = muted;
    if (muted) {
      this.cancelSpeech();
      if (this.status === 'speaking') {
        this.setStatus(this.isMicMuted ? 'idle' : 'listening');
      }
    }
  }

  public getIsMicMuted(): boolean {
    return this.isMicMuted;
  }

  public getIsSpeakerMuted(): boolean {
    return this.isSpeakerMuted;
  }

  public hasActiveAudioTrack(): boolean {
    if (!this.mediaStream || typeof this.mediaStream.getAudioTracks !== 'function') {
      return false;
    }
    const tracks = this.mediaStream.getAudioTracks();
    return tracks.some((t) => t.readyState !== 'ended');
  }

  public isAudioTrackEnabled(): boolean {
    if (!this.mediaStream || typeof this.mediaStream.getAudioTracks !== 'function') {
      return false;
    }
    const tracks = this.mediaStream.getAudioTracks();
    return tracks.length > 0 && tracks.every((t) => t.enabled);
  }

  private isStaleSession(gen: number): boolean {
    return this.intentionalStop || gen !== this.sessionGeneration;
  }

  public async startSession(
    sharedSessionId?: string,
    sharedSessionToken?: string,
    options?: { micTimeoutMs?: number }
  ): Promise<boolean> {
    if (sharedSessionId) {
      this.setSessionId(sharedSessionId, sharedSessionToken);
    }
    if (this.isStarting || (this.status !== 'disconnected' && this.status !== 'error')) {
      return true;
    }

    this.isStarting = true;
    this.sessionGeneration += 1;
    const gen = this.sessionGeneration;
    this.intentionalStop = false;
    this.isMicMuted = false;
    this.setLifecycleState('REQUESTING_PERMISSION');
    this.setStatus('connecting');
    this.recognitionReconnectAttempts = 0;
    this.wsReconnectAttempts = 0;

    try {
      if (typeof window !== 'undefined' && window.isSecureContext === false && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
        const err = new Error('Voice consultation requires a secure HTTPS connection.');
        err.name = 'SecurityError';
        throw err;
      }
      if (typeof navigator === 'undefined' || !navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        const err = new Error('Microphone capture API is not supported in this browser.');
        err.name = 'NotSupportedError';
        throw err;
      }

      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
        ...(this.selectedDeviceId ? { deviceId: { exact: this.selectedDeviceId } } : {}),
      };

      // Pre-warm AudioContext synchronously within the user-gesture turn (preserves Safari/iOS/iPadOS activation)
      const AudioContextClass =
        typeof window !== 'undefined'
          ? window.AudioContext || (window as any).webkitAudioContext
          : undefined;
      let prewarmedCtx: AudioContext | null = null;
      if (AudioContextClass) {
        try {
          prewarmedCtx = new AudioContextClass();
          const ctxState = prewarmedCtx.state as string;
          if (ctxState === 'suspended' || ctxState === 'interrupted') {
            void this.resumeAudioContextSafely(prewarmedCtx, 250);
          }
        } catch {
          prewarmedCtx = null;
        }
      }

      let stream: MediaStream;
      let gumTimer: ReturnType<typeof setTimeout> | null = null;
      let gumTimedOut = false;
      try {
        const gumPromise = navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
        // Ensure late-resolving tracks after a timeout or stopSession are immediately released
        void gumPromise.then(
          (lateStream) => {
            if (gumTimedOut || this.isStaleSession(gen)) {
              lateStream?.getTracks?.().forEach((track) => track.stop());
            }
          },
          () => {
            // handled by await below
          }
        );
        const micTimeoutMs = Math.max(25, options?.micTimeoutMs ?? 8000);
        stream = await Promise.race([
          gumPromise,
          new Promise<never>((_, reject) => {
            gumTimer = setTimeout(() => {
              gumTimedOut = true;
              const timeoutErr = new Error('Microphone acquisition timed out.');
              timeoutErr.name = 'TimeoutError';
              reject(timeoutErr);
            }, micTimeoutMs);
          }),
        ]);
      } catch (micErr) {
        if (prewarmedCtx && prewarmedCtx.state !== 'closed') {
          try {
            void prewarmedCtx.close();
          } catch {
            // ignore
          }
        }
        throw micErr;
      } finally {
        if (gumTimer) clearTimeout(gumTimer);
      }

      if (this.isStaleSession(gen)) {
        stream?.getTracks?.().forEach((track) => track.stop());
        if (prewarmedCtx && prewarmedCtx.state !== 'closed') {
          try {
            void prewarmedCtx.close();
          } catch {
            // ignore
          }
        }
        return false;
      }

      const audioTracks = typeof stream?.getAudioTracks === 'function' ? stream.getAudioTracks() : [];
      const liveAudioTracks = audioTracks.filter((track) => track.readyState !== 'ended');
      if (!stream || liveAudioTracks.length === 0) {
        stream?.getTracks?.().forEach((track) => track.stop());
        if (prewarmedCtx && prewarmedCtx.state !== 'closed') {
          try {
            void prewarmedCtx.close();
          } catch {
            // ignore
          }
        }
        const err = new Error('No active microphone audio track was returned by the browser.');
        err.name = 'NotFoundError';
        throw err;
      }

      // Apply current mute preference immediately in case user toggled mute while permission resolved
      liveAudioTracks.forEach((track) => {
        track.enabled = !this.isMicMuted;
      });
      this.mediaStream = stream;
      this.attachTrackEndedGuard(liveAudioTracks[0], gen);
      this.setLifecycleState('INITIALIZING');

      // Web Audio visualizer & PCM capture pipeline are non-fatal enhancements once a real live MediaStream
      // audio track has been acquired — WebKit/Safari audio-graph or suspended/interrupted states must not
      // terminate an authorized active microphone session.
      if (AudioContextClass) {
        try {
          const captureCtx =
            prewarmedCtx && prewarmedCtx.state !== 'closed' ? prewarmedCtx : new AudioContextClass();
          this.captureAudioContext = captureCtx;

          // Recover gracefully when Safari/iPadOS transitions AudioContext to 'interrupted' or 'suspended'
          try {
            captureCtx.onstatechange = () => {
              if (this.isStaleSession(gen) || this.captureAudioContext !== captureCtx) return;
              const nextState = captureCtx.state as string;
              if (nextState === 'interrupted' || nextState === 'suspended') {
                void this.resumeAudioContextSafely(captureCtx, 300);
              }
            };
          } catch {
            // ignore readonly onstatechange in custom environments
          }

          const initialState = captureCtx.state as string;
          if (initialState === 'suspended' || initialState === 'interrupted') {
            await this.resumeAudioContextSafely(captureCtx, 400);
          }
          if (this.isStaleSession(gen)) return false;

          if ((captureCtx.state as string) !== 'closed') {
            const source = captureCtx.createMediaStreamSource(stream);
            this.mediaStreamSource = source;

            // Isolate optional waveform visualizer failures from essential session operation
            try {
              this.analyser = captureCtx.createAnalyser();
              this.analyser.fftSize = 64;
              source.connect(this.analyser);
              this.startVolumeMonitoring(gen);
            } catch {
              this.analyser = null;
            }
          }
        } catch {
          if (this.isStaleSession(gen)) return false;
          // Clean up partial AudioContext resources while preserving the authorized MediaStream
          this.cleanupAudioContextNodesOnly();
        }
      }

      if (this.isStaleSession(gen)) return false;
      this.setLifecycleState('CONNECTING');

      // Negotiate voice session & continuity metadata over HTTP first
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (this.sessionToken) {
        headers['X-Session-Token'] = this.sessionToken;
      }

      let sessionTimer: ReturnType<typeof setTimeout> | null = null;
      const sessionController = new AbortController();
      this.sessionAbortController = sessionController;
      try {
        sessionTimer = setTimeout(() => {
          try {
            sessionController.abort();
          } catch {
            // ignore
          }
        }, 4000);

        const res = await fetch(apiUrl('/api/voice/session'), {
          method: 'POST',
          headers,
          body: JSON.stringify({ language: this.language, sessionId: this.sessionId }),
          signal: sessionController.signal,
        });
        if (this.isStaleSession(gen)) {
          return false;
        }
        if (res.ok) {
          const data = await res.json();
          if (this.isStaleSession(gen)) {
            return false;
          }
          if (data.sessionId) {
            this.sessionId = data.sessionId;
          }
          if (data.sessionToken) {
            this.sessionToken = data.sessionToken;
          }
          this.callbacks.onSessionId?.(this.sessionId, this.sessionToken || undefined);
          this.serverGeminiAvailable = Boolean(data.serverGeminiAvailable);
          if (!data.serverGeminiAvailable) {
            this.callbacks.onDegradedNotice?.(
              data.degradedNotice ||
                'Live Gemini audio synthesis is in catalog-grounded fallback mode; browser speech and text chat remain active.'
            );
          } else {
            this.callbacks.onDegradedNotice?.(null);
          }
        }
      } catch {
        if (this.isStaleSession(gen)) {
          return false;
        }
        this.serverGeminiAvailable = false;
        this.callbacks.onDegradedNotice?.(
          'Voice backend connection degraded. Using local fallback mode; text chat remains available.'
        );
      } finally {
        if (sessionTimer) clearTimeout(sessionTimer);
        if (this.sessionAbortController === sessionController) {
          this.sessionAbortController = null;
        }
      }

      // Only allocate 16kHz PCM capture worklet & 24kHz playback AudioContext when live Gemini WebSocket is enabled.
      // Avoids unnecessary AudioWorklet timeouts & extra WebAudio pipelines in fallback mode (especially on WebKit/iPad).
      if (typeof WebSocket !== 'undefined' && this.serverGeminiAvailable && !this.isStaleSession(gen)) {
        if (this.mediaStreamSource && this.captureAudioContext && (this.captureAudioContext.state as string) !== 'closed') {
          try {
            await this.setupPcmCapturePipeline(this.mediaStreamSource, gen);
          } catch {
            // Fallback HTTP voice capture & text consultation remain fully operational
          }
          if (this.isStaleSession(gen)) {
            return false;
          }
        }

        if (AudioContextClass && !this.playbackAudioContext) {
          try {
            this.playbackAudioContext = new AudioContextClass({ sampleRate: 24000 });
          } catch {
            try {
              this.playbackAudioContext = new AudioContextClass();
            } catch {
              this.playbackAudioContext = null;
            }
          }
        }
      }

      // Attempt native bidirectional WebSocket (/api/voice/live) when browser supports WebSocket & Gemini is configured
      const connectedLive =
        typeof WebSocket !== 'undefined' && this.serverGeminiAvailable
          ? await this.connectLiveWebSocket(gen)
          : false;

      if (this.isStaleSession(gen)) {
        return false;
      }

      if (connectedLive) {
        this.transport = 'gemini_live_ws';
        this.callbacks.onTransportChange?.('gemini_live_ws');
        this.setLifecycleState('CONNECTED');
        this.setStatus(this.isMicMuted ? 'idle' : 'listening');
        if (this.isMicMuted) {
          this.setLifecycleState('MUTED');
        }
        return true;
      }

      // Fallback Mode: Web Speech API + MediaRecorder + Gemini WAV TTS / Browser SpeechSynthesis
      this.transport = 'fallback_http';
      this.callbacks.onTransportChange?.('fallback_http');

      const SpeechRecognitionClass =
        typeof window !== 'undefined'
          ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
          : undefined;
      if (SpeechRecognitionClass) {
        this.setupRecognition(SpeechRecognitionClass, gen);
      }

      this.setLifecycleState('CONNECTED');
      this.setStatus(this.isMicMuted ? 'idle' : 'listening');
      if (this.isMicMuted) {
        this.setLifecycleState('MUTED');
      }
      const greeting = this.language.startsWith('fil')
        ? 'Magandang araw po. Ako ang inyong OPHIREUM AI Solutions Consultant. Paano ko po matutulungan ang inyong multimedia o software development project ngayon?'
        : 'Welcome to OPHIREUM MULTIMEDIA PRODUCTION. I am your AI Solutions Consultant. How can I assist with your creative media, AI, or enterprise software project today?';

      void this.speakText(greeting, true);
      return true;
    } catch (err: any) {
      if (this.isStaleSession(gen)) {
        return false;
      }
      this.setLifecycleState('ERROR');
      this.setStatus('error');
      const errName = String(err?.name || '');
      const msg =
        errName === 'NotAllowedError' || errName === 'PermissionDeniedError'
          ? 'Microphone permission denied. Please allow microphone access in your browser settings to activate voice communication.'
          : errName === 'NotFoundError' || errName === 'DevicesNotFoundError'
            ? 'No microphone device was detected. Text consultation remains fully active.'
            : errName === 'NotReadableError' || errName === 'TrackStartError'
              ? 'Microphone is currently in use by another application. Please close it and retry, or continue in text chat.'
              : errName === 'SecurityError'
                ? 'Voice consultation requires a secure HTTPS connection. Text consultation remains active.'
                : errName === 'NotSupportedError'
                  ? 'Real-time microphone capture is not supported in this browser. Text consultation remains active.'
                  : errName === 'TimeoutError'
                    ? 'Microphone initialization timed out. Please retry or continue with text consultation.'
                    : 'Could not initialize audio input. Returning to text chat.';
      this.callbacks.onError?.(msg);
      this.stopSession();
      return false;
    } finally {
      if (gen === this.sessionGeneration) {
        this.isStarting = false;
      }
    }
  }

  private attachTrackEndedGuard(track: MediaStreamTrack, gen: number): void {
    this.detachTrackEndedGuard();
    if (!track || typeof track.addEventListener !== 'function') return;
    const onEnded = () => {
      if (this.isStaleSession(gen) || this.status === 'disconnected') return;
      this.callbacks.onError?.('Microphone input stream ended unexpectedly. Text consultation remains active.');
      this.stopSession();
    };
    try {
      track.addEventListener('ended', onEnded, { once: true });
      this.trackEndedCleanup = () => {
        try {
          track.removeEventListener('ended', onEnded);
        } catch {
          // ignore
        }
      };
    } catch {
      this.trackEndedCleanup = null;
    }
  }

  private detachTrackEndedGuard(): void {
    if (this.trackEndedCleanup) {
      this.trackEndedCleanup();
      this.trackEndedCleanup = null;
    }
  }

  private async resumeAudioContextSafely(ctx: AudioContext, timeoutMs: number): Promise<void> {
    const state = ctx.state as string;
    if (state === 'running' || state === 'closed') return;
    if (typeof ctx.resume !== 'function') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        ctx.resume(),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, timeoutMs);
        }),
      ]);
    } catch {
      // Non-fatal: WebKit may keep AudioContext suspended/interrupted when no hardware audio sink exists
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private cleanupAudioContextNodesOnly(): void {
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    if (this.mediaStreamSource) {
      try {
        this.mediaStreamSource.disconnect();
      } catch {
        // ignore
      }
      this.mediaStreamSource = null;
    }
    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        // ignore
      }
      this.analyser = null;
    }
    if (this.workletNode) {
      try {
        if (this.workletNode.port) {
          this.workletNode.port.onmessage = null;
        }
        this.workletNode.disconnect();
      } catch {
        // ignore
      }
      this.workletNode = null;
    }
    if (this.scriptProcessor) {
      try {
        this.scriptProcessor.onaudioprocess = null;
        this.scriptProcessor.disconnect();
      } catch {
        // ignore
      }
      this.scriptProcessor = null;
    }
    if (this.captureAudioContext && this.captureAudioContext.state !== 'closed') {
      try {
        this.captureAudioContext.onstatechange = null;
        void this.captureAudioContext.close();
      } catch {
        // ignore
      }
      this.captureAudioContext = null;
    }
    if (this.playbackAudioContext && this.playbackAudioContext.state !== 'closed') {
      try {
        void this.playbackAudioContext.close();
      } catch {
        // ignore
      }
      this.playbackAudioContext = null;
    }
  }

  private async setupPcmCapturePipeline(source: MediaStreamAudioSourceNode, gen: number): Promise<void> {
    if (!this.captureAudioContext || this.isStaleSession(gen)) return;
    const ctx = this.captureAudioContext;

    // Prefer AudioWorkletNode for low-latency off-main-thread 16kHz PCM framing.
    // Bounded with a 1200ms timeout because headless WebKit / suspended Safari audio threads
    // can otherwise stall addModule() indefinitely without resolving or rejecting.
    if (ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      let workletTimer: ReturnType<typeof setTimeout> | null = null;
      try {
        const addModulePromise = ctx.audioWorklet.addModule('/audio/pcm-capture-worklet.js');
        void addModulePromise.catch(() => {
          // prevent unhandled rejection if timeout settles first
        });
        await Promise.race([
          addModulePromise,
          new Promise<never>((_, reject) => {
            workletTimer = setTimeout(() => reject(new Error('AudioWorklet addModule timeout')), 1200);
          }),
        ]);
        if (this.isStaleSession(gen) || this.captureAudioContext !== ctx) return;
        const worklet = new AudioWorkletNode(ctx, 'ophireum-pcm-capture', {
          processorOptions: { targetSampleRate: 16000 },
        });
        worklet.port.onmessage = (ev: MessageEvent) => {
          if (this.isStaleSession(gen)) return;
          const msg = ev.data;
          if (!msg || msg.type !== 'pcm16') return;
          if (this.isMicMuted) return;
          if (typeof msg.rms === 'number' && msg.rms > 0.045 && this.status === 'speaking' && this.liveWsActive) {
            this.interrupt();
          }
          if (this.liveWsActive && this.liveWs && this.liveWs.readyState === WebSocket.OPEN) {
            this.liveWs.send(
              JSON.stringify({
                type: 'audio_chunk',
                data: arrayBufferToBase64(msg.buffer as ArrayBuffer),
                mimeType: 'audio/pcm;rate=16000',
              })
            );
          }
        };
        source.connect(worklet);
        this.workletNode = worklet;
        return;
      } catch {
        // Fall through cleanly to ScriptProcessorNode fallback
      } finally {
        if (workletTimer) clearTimeout(workletTimer);
      }
    }

    // Guard ScriptProcessorNode fallback against stale sessions or replaced AudioContext after AudioWorklet addModule timeout/error
    if (this.isStaleSession(gen) || this.captureAudioContext !== ctx || (ctx.state as string) === 'closed') {
      return;
    }

    // Legacy ScriptProcessorNode fallback for older browsers or stalled AudioWorklet threads
    if (typeof ctx.createScriptProcessor === 'function') {
      try {
        const processor = ctx.createScriptProcessor(4096, 1, 1);
        const ratio = ctx.sampleRate / 16000;
        processor.onaudioprocess = (ev) => {
          if (
            this.isStaleSession(gen) ||
            this.isMicMuted ||
            !this.liveWsActive ||
            !this.liveWs ||
            this.liveWs.readyState !== WebSocket.OPEN
          ) {
            return;
          }
          const input = ev.inputBuffer.getChannelData(0);
          const outLen = Math.max(1, Math.floor(input.length / ratio));
          const pcm = new Int16Array(outLen);
          for (let i = 0; i < outLen; i += 1) {
            const s = Math.max(-1, Math.min(1, input[Math.min(input.length - 1, Math.floor(i * ratio))]));
            pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
          }
          this.liveWs.send(
            JSON.stringify({
              type: 'audio_chunk',
              data: arrayBufferToBase64(pcm.buffer),
              mimeType: 'audio/pcm;rate=16000',
            })
          );
        };
        source.connect(processor);
        if (typeof ctx.createGain === 'function') {
          const silentSink = ctx.createGain();
          silentSink.gain.value = 0;
          processor.connect(silentSink);
          silentSink.connect(ctx.destination);
        } else {
          processor.connect(ctx.destination);
        }
        this.scriptProcessor = processor;
      } catch {
        // Non-fatal: HTTP fallback & live mic track remain active
      }
    }
  }

  private connectLiveWebSocket(gen: number): Promise<boolean> {
    return new Promise((resolve) => {
      if (this.isStaleSession(gen)) {
        resolve(false);
        return;
      }
      let settled = false;
      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      }, 4500);

      try {
        const ws = new WebSocket(buildLiveWsUrl());
        this.liveWs = ws;

        ws.onopen = () => {
          if (this.isStaleSession(gen)) {
            try {
              ws.close();
            } catch {
              // ignore
            }
            return;
          }
          ws.send(
            JSON.stringify({
              type: 'start',
              sessionId: this.sessionId,
              sessionToken: this.sessionToken || undefined,
              language: this.language,
            })
          );
        };

        ws.onmessage = (event) => {
          if (this.isStaleSession(gen)) return;
          try {
            const msg = JSON.parse(String(event.data));
            if (msg.type === 'session_ready') {
              if (msg.sessionId) this.sessionId = msg.sessionId;
              if (msg.sessionToken) this.sessionToken = msg.sessionToken;
              this.callbacks.onSessionId?.(this.sessionId, this.sessionToken || undefined);
              this.liveWsActive = Boolean(msg.geminiLiveActive);
              if (msg.degradedNotice) {
                this.callbacks.onDegradedNotice?.(msg.degradedNotice);
              }
              if (!settled) {
                settled = true;
                clearTimeout(timeout);
                resolve(this.liveWsActive);
              }
              return;
            }

            if (msg.type === 'audio_output' && msg.data && !this.isSpeakerMuted) {
              this.setStatus('speaking');
              this.schedulePcm24kPlayback(String(msg.data));
              return;
            }

            if (msg.type === 'interrupted') {
              this.flushPcmPlaybackQueue();
              if (this.status === 'speaking') this.setStatus('listening');
              return;
            }

            if (msg.type === 'transcript') {
              if (msg.sender === 'user') {
                this.callbacks.onTranscript?.(String(msg.text || ''), Boolean(msg.isFinal));
                if (!msg.isFinal) this.setStatus('listening');
              } else if (msg.sender === 'assistant' && msg.isFinal) {
                this.callbacks.onAiResponse?.(String(msg.text || ''));
              }
              return;
            }

            if (msg.type === 'tool_result') {
              if (msg.toolName === 'book_consultation' && msg.requiresConfirmation) {
                this.callbacks.onBookingRequested?.();
              }
              return;
            }

            if (msg.type === 'turn_complete') {
              if (this.status !== 'disconnected') {
                this.setStatus('idle');
              }
              return;
            }

            if (msg.type === 'upstream_closed' && !this.isStaleSession(gen)) {
              this.scheduleLiveReconnect(gen);
            }
          } catch {
            // ignore malformed frame
          }
        };

        ws.onerror = () => {
          if (this.liveWs === ws) this.liveWsActive = false;
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            resolve(false);
          }
        };

        ws.onclose = () => {
          if (this.liveWs === ws) this.liveWsActive = false;
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            resolve(false);
          } else if (!this.isStaleSession(gen) && this.status !== 'disconnected') {
            this.scheduleLiveReconnect(gen);
          }
        };
      } catch {
        clearTimeout(timeout);
        resolve(false);
      }
    });
  }

  private scheduleLiveReconnect(gen: number) {
    if (this.isStaleSession(gen)) return;
    if (this.wsReconnectAttempts >= 3) {
      this.transport = 'fallback_http';
      this.callbacks.onTransportChange?.('fallback_http');
      this.callbacks.onDegradedNotice?.(
        'Realtime audio socket disconnected. Switched cleanly to fallback voice & text mode.'
      );
      if (this.status !== 'disconnected' && this.status !== 'error') {
        if (this.isMicMuted) {
          this.setStatus('idle');
          this.setLifecycleState('MUTED');
        } else {
          this.setStatus('listening');
        }
      }
      return;
    }
    this.wsReconnectAttempts += 1;
    this.setLifecycleState('RECONNECTING');
    const delayMs = 800 * this.wsReconnectAttempts;
    this.wsReconnectTimer = setTimeout(() => {
      if (this.isStaleSession(gen)) return;
      void this.connectLiveWebSocket(gen).then((reconnected) => {
        if (this.isStaleSession(gen)) return;
        if (reconnected) {
          this.wsReconnectAttempts = 0;
          this.transport = 'gemini_live_ws';
          this.callbacks.onTransportChange?.('gemini_live_ws');
          this.setLifecycleState('CONNECTED');
          if (this.isMicMuted) {
            this.setStatus('idle');
            this.setLifecycleState('MUTED');
          } else {
            this.setStatus('listening');
          }
        } else {
          this.scheduleLiveReconnect(gen);
        }
      });
    }, delayMs);
  }

  private schedulePcm24kPlayback(base64Pcm: string) {
    if (!this.playbackAudioContext) return;
    const ctx = this.playbackAudioContext;
    const ctxState = ctx.state as string;
    if (ctxState === 'closed') return;
    if (ctxState === 'suspended' || ctxState === 'interrupted') {
      void this.resumeAudioContextSafely(ctx, 250);
    }

    const int16 = base64ToInt16Array(base64Pcm);
    if (int16.length === 0) return;

    const audioBuffer = ctx.createBuffer(1, int16.length, 24000);
    const channelData = audioBuffer.getChannelData(0);
    for (let i = 0; i < int16.length; i += 1) {
      channelData[i] = int16[i] / 32768;
    }

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const startTime = Math.max(ctx.currentTime, this.nextPlaybackTime);
    this.nextPlaybackTime = startTime + audioBuffer.duration;
    this.activePlaybackSources.add(source);

    source.onended = () => {
      this.activePlaybackSources.delete(source);
      if (this.activePlaybackSources.size === 0 && this.status === 'speaking') {
        this.setStatus('idle');
      }
    };
    source.start(startTime);
  }

  private flushPcmPlaybackQueue() {
    for (const source of this.activePlaybackSources) {
      try {
        source.stop();
      } catch {
        // ignore
      }
    }
    this.activePlaybackSources.clear();
    if (this.playbackAudioContext) {
      this.nextPlaybackTime = this.playbackAudioContext.currentTime;
    } else {
      this.nextPlaybackTime = 0;
    }
  }

  public startPushToTalkCapture(): boolean {
    if (!this.mediaStream || typeof MediaRecorder === 'undefined' || this.isRecordingClip) {
      return false;
    }
    try {
      this.interrupt();
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : 'audio/ogg';
      this.recordedChunks = [];
      this.mediaRecorder = new MediaRecorder(this.mediaStream, { mimeType: preferredMime });
      this.mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) this.recordedChunks.push(ev.data);
      };
      this.mediaRecorder.onstop = () => {
        this.isRecordingClip = false;
        void this.transcribeRecordedClip(preferredMime);
      };
      this.mediaRecorder.start();
      this.isRecordingClip = true;
      this.setStatus('listening');
      return true;
    } catch {
      this.callbacks.onError?.('Audio clip recording is not supported in this browser; please use text chat.');
      return false;
    }
  }

  public stopPushToTalkCapture() {
    if (this.mediaRecorder && this.isRecordingClip) {
      try {
        this.mediaRecorder.stop();
      } catch {
        // ignore
      }
    }
  }

  private async transcribeRecordedClip(mimeType: string) {
    if (this.recordedChunks.length === 0) {
      this.setStatus('idle');
      return;
    }
    this.setStatus('thinking');
    try {
      const blob = new Blob(this.recordedChunks, { type: mimeType });
      const arrayBuf = await blob.arrayBuffer();
      const audioBase64 = arrayBufferToBase64(arrayBuf);
      const res = await fetch(apiUrl('/api/voice/transcribe'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64, mimeType }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.transcript && typeof data.transcript === 'string' && data.transcript.trim()) {
          await this.handleUserSpeech(data.transcript.trim());
          return;
        }
      }
      this.callbacks.onError?.('Server speech transcription is currently unavailable. Please type your message below.');
      this.setStatus('idle');
    } catch {
      this.callbacks.onError?.('Could not transcribe audio clip. Please continue with text chat.');
      this.setStatus('idle');
    }
  }

  public stopSession() {
    const hadActiveResources =
      this.isStarting ||
      this.status !== 'disconnected' ||
      this.mediaStream !== null ||
      this.liveWs !== null ||
      this.captureAudioContext !== null ||
      this.playbackAudioContext !== null ||
      this.sessionAbortController !== null ||
      this.wsReconnectTimer !== null ||
      this.recognition !== null;

    this.sessionGeneration += 1;
    this.intentionalStop = true;
    this.isStarting = false;
    if (!hadActiveResources && this.lifecycleState === 'IDLE') {
      return;
    }
    this.setLifecycleState('ENDING');
    this.cancelSpeech();

    if (this.sessionAbortController) {
      try {
        this.sessionAbortController.abort();
      } catch {
        // ignore
      }
      this.sessionAbortController = null;
    }

    if (this.wsReconnectTimer) {
      clearTimeout(this.wsReconnectTimer);
      this.wsReconnectTimer = null;
    }

    if (this.liveWs) {
      try {
        if (this.liveWs.readyState === WebSocket.OPEN) {
          this.liveWs.send(JSON.stringify({ type: 'stop' }));
        }
        this.liveWs.close();
      } catch {
        // ignore
      }
      this.liveWs = null;
      this.liveWsActive = false;
    }

    if (this.mediaStreamSource) {
      try {
        this.mediaStreamSource.disconnect();
      } catch {
        // ignore
      }
      this.mediaStreamSource = null;
    }

    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        // ignore
      }
      this.analyser = null;
    }

    if (this.workletNode) {
      try {
        if (this.workletNode.port) {
          this.workletNode.port.onmessage = null;
        }
        this.workletNode.disconnect();
      } catch {
        // ignore
      }
      this.workletNode = null;
    }

    if (this.scriptProcessor) {
      try {
        this.scriptProcessor.onaudioprocess = null;
        this.scriptProcessor.disconnect();
      } catch {
        // ignore
      }
      this.scriptProcessor = null;
    }

    if (this.mediaRecorder && this.isRecordingClip) {
      try {
        this.mediaRecorder.stop();
      } catch {
        // ignore
      }
      this.isRecordingClip = false;
    }
    this.mediaRecorder = null;

    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        // ignore
      }
      this.recognition = null;
      this.isRecognitionRunning = false;
    }

    if (this.recognitionRestartTimeout) {
      clearTimeout(this.recognitionRestartTimeout);
      this.recognitionRestartTimeout = null;
    }

    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }

    this.detachTrackEndedGuard();

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }

    if (this.captureAudioContext && this.captureAudioContext.state !== 'closed') {
      try {
        this.captureAudioContext.onstatechange = null;
        void this.captureAudioContext.close();
      } catch {
        // ignore
      }
      this.captureAudioContext = null;
    }

    if (this.playbackAudioContext && this.playbackAudioContext.state !== 'closed') {
      try {
        void this.playbackAudioContext.close();
      } catch {
        // ignore
      }
      this.playbackAudioContext = null;
    }

    this.isMicMuted = false;
    this.setStatus('disconnected');
    this.setLifecycleState('ENDED');
    this.setLifecycleState('IDLE');
    this.callbacks.onVolumeChange?.(0);
  }

  public interrupt() {
    this.cancelSpeech();
    if (this.liveWs && this.liveWs.readyState === WebSocket.OPEN) {
      this.liveWs.send(JSON.stringify({ type: 'interrupt' }));
    }
    if (this.status === 'speaking') {
      this.setStatus('idle');
      if (!this.liveWsActive) {
        this.startRecognitionSafe();
      }
    }
  }

  public async handleUserSpeech(transcript: string) {
    const cleanTranscript = transcript.trim().slice(0, 2000);
    if (!cleanTranscript) return;

    if (this.liveWsActive && this.liveWs && this.liveWs.readyState === WebSocket.OPEN) {
      this.liveWs.send(
        JSON.stringify({
          type: 'text_input',
          text: cleanTranscript,
          clientMessageId: `ws-txt-${Date.now()}`,
        })
      );
      this.setStatus('thinking');
      return;
    }

    this.conversationHistory = [
      ...this.conversationHistory.slice(-7),
      { sender: 'user', text: cleanTranscript },
    ];
    this.callbacks.onTranscript?.(cleanTranscript, true);
    this.setStatus('thinking');

    if (/schedule|appointment|book|meeting|slot|calendar/i.test(cleanTranscript)) {
      const isFilipino = this.language.startsWith('fil');
      const reply = isFilipino
        ? 'Handa po akong tulungan kayong mag-schedule ng consultation. Binubuksan ko na ang verified appointment form upang mapili ninyo ang tamang petsa, oras, at mailagay ang inyong contact details.'
        : 'I can help arrange your consultation request. I am opening the verified scheduling form now so you can select your preferred slot and enter your contact details cleanly.';

      this.conversationHistory.push({ sender: 'ai', text: reply });
      this.callbacks.onAiResponse?.(reply, { isBookingIntent: true });
      this.callbacks.onBookingRequested?.();
      void this.speakText(reply);
      return;
    }

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (this.sessionToken) headers['X-Session-Token'] = this.sessionToken;

      const response = await fetch(apiUrl('/api/voice/process'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sessionId: this.sessionId,
          userMessage: cleanTranscript,
          language: this.language,
          conversationHistory: this.conversationHistory.slice(-6),
        }),
      });

      if (response.ok) {
        const data = await response.json();
        if (data.sessionToken) {
          this.sessionToken = data.sessionToken;
          this.callbacks.onSessionId?.(this.sessionId, this.sessionToken);
        }
        if (typeof data.serverGeminiAvailable === 'boolean') {
          this.serverGeminiAvailable = data.serverGeminiAvailable;
        }
        const replyText =
          data.replyText ||
          "I've analyzed your project parameters. How else can we tailor our services for you?";

        this.conversationHistory = [
          ...this.conversationHistory.slice(-7),
          { sender: 'ai', text: replyText },
        ];
        this.callbacks.onAiResponse?.(replyText, data.detectedIntent);
        void this.speakText(replyText);
        return;
      }
    } catch {
      // Safe deterministic local voice reply below
    }

    const localReply = this.generateLocalConsultantResponse(cleanTranscript);
    this.conversationHistory = [
      ...this.conversationHistory.slice(-7),
      { sender: 'ai', text: localReply },
    ];
    this.callbacks.onAiResponse?.(localReply);
    void this.speakText(localReply);
  }

  public async speakText(text: string, restartRecognitionAfter = true) {
    const gen = this.sessionGeneration;
    if (this.isStaleSession(gen) || this.status === 'disconnected') {
      return;
    }
    if (this.isSpeakerMuted) {
      this.setStatus(this.isMicMuted ? 'idle' : 'listening');
      if (this.isMicMuted) this.setLifecycleState('MUTED');
      return;
    }

    this.cancelSpeech();
    this.setStatus('speaking');

    if (this.recognition && this.isRecognitionRunning) {
      try {
        this.recognition.stop();
      } catch {
        // ignore
      }
      this.isRecognitionRunning = false;
    }

    const cleanText = text
      .replace(/[*#_`~>]/g, '')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/OPM-[A-Z]+-\d+-[A-Z0-9]+/g, (match) => match.split('-').join(' '))
      .trim();

    const finishSpeaking = () => {
      if (this.isStaleSession(gen) || this.status === 'disconnected') {
        return;
      }
      if (this.isMicMuted) {
        this.setStatus('idle');
        this.setLifecycleState('MUTED');
      } else {
        this.setStatus('listening');
      }
      if (
        restartRecognitionAfter &&
        this.recognition &&
        !this.isMicMuted &&
        !this.isStaleSession(gen) &&
        this.getStatus() !== 'disconnected'
      ) {
        this.startRecognitionSafe();
      }
    };

    if (this.serverGeminiAvailable && typeof window !== 'undefined' && typeof Audio !== 'undefined') {
      let speakFetchTimer: ReturnType<typeof setTimeout> | null = null;
      const speakController = new AbortController();
      this.speakAbortController = speakController;
      try {
        speakFetchTimer = setTimeout(() => {
          try {
            speakController.abort();
          } catch {
            // ignore
          }
        }, 6000);
        const res = await fetch(apiUrl('/api/voice/speak'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: cleanText.slice(0, 600), language: this.language }),
          signal: speakController.signal,
        });
        if (this.isStaleSession(gen)) return;
        if (res.ok) {
          const ct = res.headers.get('content-type') || '';
          let audioBlob: Blob | null = null;
          if (ct.includes('audio/')) {
            audioBlob = await res.blob();
          } else {
            const payload = await res.json();
            if (payload?.audioBase64) {
              const binary = atob(payload.audioBase64);
              const bytes = new Uint8Array(binary.length);
              for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
              audioBlob = new Blob([bytes], { type: payload.mimeType || 'audio/wav' });
            }
          }
          if (this.isStaleSession(gen)) return;
          if (audioBlob) {
            const objectUrl = URL.createObjectURL(audioBlob);
            this.currentAudioUrl = objectUrl;
            const audio = new Audio(objectUrl);
            this.currentAudio = audio;
            audio.onended = () => {
              this.cleanupCurrentAudio();
              finishSpeaking();
            };
            audio.onerror = () => {
              this.cleanupCurrentAudio();
              if (!this.isStaleSession(gen)) {
                this.speakWithBrowserSynthesis(cleanText, finishSpeaking, gen);
              }
            };
            let playTimer: ReturnType<typeof setTimeout> | null = null;
            try {
              await Promise.race([
                audio.play(),
                new Promise<never>((_, reject) => {
                  playTimer = setTimeout(() => reject(new Error('Audio playback start timeout')), 2000);
                }),
              ]);
              return;
            } catch {
              this.cleanupCurrentAudio();
            } finally {
              if (playTimer) clearTimeout(playTimer);
            }
          }
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' || this.isStaleSession(gen)) return;
      } finally {
        if (speakFetchTimer) clearTimeout(speakFetchTimer);
        if (this.speakAbortController === speakController) {
          this.speakAbortController = null;
        }
      }
    }

    if (this.isStaleSession(gen)) return;
    this.speakWithBrowserSynthesis(cleanText, finishSpeaking, gen);
  }

  private speakWithBrowserSynthesis(cleanText: string, onDone: () => void, gen: number) {
    if (
      this.isStaleSession(gen) ||
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      onDone();
      return;
    }

    let settled = false;
    const finishOnce = () => {
      if (settled) return;
      settled = true;
      if (this.speechSafetyTimer) {
        clearTimeout(this.speechSafetyTimer);
        this.speechSafetyTimer = null;
      }
      this.currentUtterance = null;
      if (!this.isStaleSession(gen)) onDone();
    };

    try {
      const utterance = new SpeechSynthesisUtterance(cleanText);
      this.currentUtterance = utterance;

      const voices = window.speechSynthesis.getVoices?.() || [];
      if (this.language.startsWith('fil')) {
        const filVoice = voices.find(
          (v) => v.lang.includes('fil') || v.lang.includes('tl') || v.name.includes('Filipino')
        );
        if (filVoice) utterance.voice = filVoice;
      } else {
        const enVoice = voices.find(
          (v) =>
            (v.lang.includes('en-US') || v.lang.includes('en-GB') || v.lang.includes('en')) &&
            (v.name.includes('Natural') || v.name.includes('Google') || v.name.includes('Samantha'))
        );
        if (enVoice) utterance.voice = enVoice;
      }

      utterance.onend = finishOnce;
      utterance.onerror = finishOnce;

      // Safety timer: headless WebKit / Safari may silently drop utterance onend/onerror callbacks
      const estimatedMs = Math.min(18_000, Math.max(3500, cleanText.length * 75));
      this.speechSafetyTimer = setTimeout(() => {
        finishOnce();
      }, estimatedMs);

      window.speechSynthesis.speak(utterance);
    } catch {
      finishOnce();
    }
  }

  private cleanupCurrentAudio() {
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.src = '';
      } catch {
        // ignore
      }
      this.currentAudio = null;
    }
    if (this.currentAudioUrl) {
      URL.revokeObjectURL(this.currentAudioUrl);
      this.currentAudioUrl = null;
    }
  }

  public cancelSpeech() {
    this.flushPcmPlaybackQueue();
    if (this.speechSafetyTimer) {
      clearTimeout(this.speechSafetyTimer);
      this.speechSafetyTimer = null;
    }
    if (this.speakAbortController) {
      try {
        this.speakAbortController.abort();
      } catch {
        // ignore
      }
      this.speakAbortController = null;
    }
    this.cleanupCurrentAudio();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
      this.currentUtterance = null;
    }
  }

  private setLifecycleState(next: VoiceLifecycleState) {
    this.lifecycleState = next;
    this.callbacks.onLifecycleChange?.(next);
  }

  private setStatus(newStatus: VoiceState) {
    this.status = newStatus;
    if (newStatus === 'listening') this.setLifecycleState('LISTENING');
    else if (newStatus === 'thinking') this.setLifecycleState('PROCESSING');
    else if (newStatus === 'speaking') this.setLifecycleState('SPEAKING');
    else if (newStatus === 'error') this.setLifecycleState('ERROR');
    this.callbacks.onStatusChange?.(newStatus);
  }

  private setupRecognition(SpeechRecognitionClass: any, gen: number) {
    try {
      this.recognition = new SpeechRecognitionClass();
      this.recognition.continuous = true;
      this.recognition.interimResults = true;
      this.recognition.lang = this.language;

      this.recognition.onstart = () => {
        if (this.isStaleSession(gen)) return;
        this.isRecognitionRunning = true;
        this.recognitionReconnectAttempts = 0;
      };

      this.recognition.onerror = (event: any) => {
        if (this.isStaleSession(gen)) return;
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          this.callbacks.onError?.('Speech recognition permission denied. Text fallback remains active.');
        }
      };

      this.recognition.onresult = (event: any) => {
        if (this.isStaleSession(gen)) return;
        let interimTranscript = '';
        let finalTranscript = '';

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const item = event.results[i];
          if (item.isFinal) {
            finalTranscript += item[0].transcript;
          } else {
            interimTranscript += item[0].transcript;
          }
        }

        if (interimTranscript.trim() && this.status === 'speaking') {
          this.interrupt();
        }

        if (interimTranscript) {
          this.setStatus('listening');
          this.callbacks.onTranscript?.(interimTranscript, false);
        }

        if (finalTranscript.trim()) {
          void this.handleUserSpeech(finalTranscript.trim());
        }
      };

      this.recognition.onend = () => {
        this.isRecognitionRunning = false;
        if (
          !this.isStaleSession(gen) &&
          this.status !== 'disconnected' &&
          this.status !== 'speaking' &&
          !this.isMicMuted &&
          !this.liveWsActive &&
          this.recognitionReconnectAttempts < 8
        ) {
          this.recognitionReconnectAttempts += 1;
          const delayMs = Math.min(2500, 350 * this.recognitionReconnectAttempts);
          this.recognitionRestartTimeout = setTimeout(() => {
            if (this.isStaleSession(gen)) return;
            this.startRecognitionSafe();
          }, delayMs);
        }
      };

      this.startRecognitionSafe();
    } catch {
      // Unsupported browser fallback (push-to-talk MediaRecorder or text chat remains active)
    }
  }

  private startRecognitionSafe() {
    if (
      this.intentionalStop ||
      !this.recognition ||
      this.isRecognitionRunning ||
      this.isMicMuted ||
      this.liveWsActive ||
      this.status === 'disconnected'
    ) {
      return;
    }
    try {
      this.recognition.lang = this.language;
      this.recognition.start();
      this.isRecognitionRunning = true;
      if (this.status !== 'speaking' && this.status !== 'thinking') {
        this.setStatus('idle');
      }
    } catch {
      // ignore invalid state error
    }
  }

  private startVolumeMonitoring(gen: number) {
    if (typeof requestAnimationFrame === 'undefined') return;
    const dataArray = new Uint8Array(this.analyser?.frequencyBinCount || 32);
    let lastEmitAt = 0;
    let lastEmittedVolume = -1;

    const emitVolumeThrottled = (nextVolume: number, now: number) => {
      const elapsed = now - lastEmitAt;
      if (elapsed < 100 && !(nextVolume === 0 && lastEmittedVolume !== 0)) {
        return;
      }
      if (Math.abs(nextVolume - lastEmittedVolume) < 2 && !(nextVolume === 0 && lastEmittedVolume !== 0)) {
        return;
      }
      lastEmitAt = now;
      lastEmittedVolume = nextVolume;
      this.callbacks.onVolumeChange?.(nextVolume);
    };

    const checkVolume = () => {
      if (this.isStaleSession(gen) || this.status === 'disconnected') return;
      const now = Date.now();

      if (this.status === 'speaking') {
        const simulated = Math.min(
          100,
          Math.floor(40 + Math.sin(now / 80) * 35 + Math.random() * 20)
        );
        emitVolumeThrottled(simulated, now);
      } else if (this.analyser && !this.isMicMuted) {
        this.analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i += 1) {
          sum += dataArray[i];
        }
        const avg = sum / dataArray.length;
        const normalized = Math.min(100, Math.round((avg / 255) * 100 * 2.2));
        if (normalized > 18 && this.status === 'idle') {
          this.setStatus('listening');
        }
        emitVolumeThrottled(normalized, now);
      } else {
        emitVolumeThrottled(0, now);
      }

      this.animationFrameId = requestAnimationFrame(checkVolume);
    };

    this.animationFrameId = requestAnimationFrame(checkVolume);
  }

  private generateLocalConsultantResponse(input: string): string {
    const isFilipino = this.language.startsWith('fil');
    const lower = input.toLowerCase();

    if (
      /\b(official\s+)?brand\s*board\b|\binspect\s+brand\s*board\b|\bophireum[-_ ]brand[-_ ]board\b/i.test(input) ||
      (/\b(brand(?:ing)?\s*(manual|guidelines?|standards?|documentation)|visual\s+identity\s+standards?|corporate\s+(color|design)\s+(spec|specifications?|standards?)|hex(adecimal)?\s+(color\s+)?(codes?|spec|specifications?))\b/i.test(
        input
      ) &&
        /\b(ophireum|ompnetwork|your\s+(own|company|corporate|internal)|internal\s+(corporate\s+)?(brand|branding|design))\b/i.test(
          input
        ))
    ) {
      return 'Internal corporate branding and design documentation is restricted to authorized personnel. For approved media or corporate identity materials, please contact OPHIREUM MULTIMEDIA PRODUCTION.';
    }

    if (lower.includes('price') || lower.includes('cost') || lower.includes('budget')) {
      return isFilipino
        ? 'Ang budget ay nakadepende sa saklaw ng architecture at integrations. Maaari tayong magbukas ng scheduling request upang makapag-usap kasama ang aming team.'
        : 'All advertised figures represent starting investments only. I recommend submitting a Project Brief or scheduling a formal consultation for an itemized proposal.';
    }

    return isFilipino
      ? 'Naintindihan ko po ang inyong pangangailangan. Nais po ba ninyong gumawa tayo ng preliminary Project Brief o magbukas ng consultation schedule form?'
      : 'I understand your project requirements. Would you like to inspect a preliminary Project Brief or open the verified consultation scheduling form?';
  }
}

export const aiVoiceService = new AIVoiceService();
