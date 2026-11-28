import WebSocket from 'ws';
import { createHmac, timingSafeEqual } from 'node:crypto';

export const OPENAI_REALTIME_MODEL = process.env.OPENAI_REALTIME_MODEL || 'gpt-realtime-2.1';
export const OPENAI_REALTIME_VOICE = process.env.OPENAI_REALTIME_VOICE || 'marin';
export const OPENAI_TEXT_MODEL = process.env.OPENAI_FRONT_DESK_TEXT_MODEL || 'gpt-5.5';
export const OPENAI_AUDIO_RATE = 24_000;

type Turn = { role: 'user' | 'model'; parts: Array<{ text: string }> };

export class OpenAIFrontDesk {
  private httpStatus: 'untested' | 'available' | 'unavailable' = 'untested';
  private realtimeStatus: 'untested' | 'available' | 'unavailable' = 'untested';

  constructor(private readonly apiKey: string) {}

  health() {
    return { http: this.httpStatus, realtime: this.realtimeStatus };
  }

  reportRealtimeAvailability(available: boolean) {
    this.realtimeStatus = available ? 'available' : 'unavailable';
  }

  private leaseSignature(sessionId: string, expires: number) {
    return createHmac('sha256', this.apiKey).update(JSON.stringify(['front-desk', sessionId, expires])).digest();
  }

  issueVoiceLease(sessionId: string) {
    const expires = Date.now() + 120_000;
    return `${expires}.${this.leaseSignature(sessionId, expires).toString('base64url')}`;
  }

  verifyVoiceLease(sessionId: string, lease: string) {
    const match = /^(\d{13})\.([\w-]{43})$/u.exec(lease);
    if (!match) return false;
    const expires = Number(match[1]);
    if (expires <= Date.now()) return false;
    return timingSafeEqual(this.leaseSignature(sessionId, expires), Buffer.from(match[2], 'base64url'));
  }

  private async post(path: string, body: Record<string, unknown> | FormData, timeout: number) {
    const multipart = body instanceof FormData;
    const response = await fetch(`https://api.openai.com/v1/${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        ...(multipart ? {} : { 'Content-Type': 'application/json' }),
      },
      body: multipart ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    }).catch((error: unknown) => {
      this.httpStatus = 'unavailable';
      throw error;
    });
    this.httpStatus = response.ok ? 'available' : 'unavailable';
    if (!response.ok) throw new Error(`OpenAI ${path} failed with HTTP ${response.status}`);
    return response;
  }

  async respond(instructions: string, turns: Turn[], schema?: Record<string, unknown>) {
    const response = await this.post('responses', {
      model: OPENAI_TEXT_MODEL,
      instructions,
      input: turns.map(({ role, parts }) => ({
        role: role === 'model' ? 'assistant' : 'user',
        content: parts.map(({ text }) => text).join('\n'),
      })),
      store: false,
      max_output_tokens: 1000,
      reasoning: { effort: 'none' },
      ...(schema ? { text: { format: { type: 'json_schema', name: 'front_desk_reply', strict: true, schema } } } : {}),
    }, 9000);
    const result = await response.json() as {
      output?: Array<{ type: string; content?: Array<{ type: string; text?: string }> }>;
    };
    return (result.output || []).flatMap(item => item.type === 'message' ? item.content || [] : [])
      .filter(part => part.type === 'output_text').map(part => part.text || '').join('').trim();
  }

  async transcribe(audio: Buffer, mimeType: string, filename: string) {
    const form = new FormData();
    form.append('model', process.env.OPENAI_TRANSCRIPTION_MODEL || 'gpt-transcribe');
    form.append('file', new Blob([new Uint8Array(audio)], { type: mimeType }), filename);
    const response = await this.post('audio/transcriptions', form, 20_000);
    const result = await response.json() as { text?: string };
    return result.text?.trim() || '';
  }

  async speak(text: string) {
    const response = await this.post('audio/speech', {
      model: process.env.OPENAI_SPEECH_MODEL || 'gpt-4o-mini-tts',
      voice: process.env.OPENAI_SPEECH_VOICE || 'coral',
      input: text,
      instructions: 'Speak warmly and professionally in the language of the supplied text.',
      response_format: 'wav',
    }, 20_000);
    return Buffer.from(await response.arrayBuffer()).toString('base64');
  }

  openRealtime(model: string) {
    return new WebSocket(`wss://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}`, {
      headers: { Authorization: `Bearer ${this.apiKey}` },
      handshakeTimeout: 8000,
      maxPayload: 512 * 1024,
    });
  }
}
