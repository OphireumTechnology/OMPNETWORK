import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import WebSocket, { WebSocketServer } from 'ws';
import { createApp } from '../src/server/app';
import { InMemoryAiConversationStore } from '../src/server/ai/conversationService';
import { OpenAIFrontDesk, OPENAI_TEXT_MODEL } from '../src/server/ai/openaiFrontDesk';
import { LocalPortalRepository } from '../src/server/portal/localPortalRepository';

test('Responses sends structured requests without storing provider copies of the conversation', async t => {
  const original = globalThis.fetch;
  const provider = new OpenAIFrontDesk('test-server-credential');
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(new Headers(options?.headers).get('authorization'), 'Bearer test-server-credential');
    const body = JSON.parse(String(options?.body));
    assert.equal(body.store, false);
    assert.equal(body.model, OPENAI_TEXT_MODEL);
    assert.equal(body.input[0].role, 'assistant');
    assert.equal(body.text.format.type, 'json_schema');
    return Response.json({ output: [{ type: 'message', content: [{ type: 'output_text', text: 'Hello.' }] }] });
  };
  assert.equal(await provider.respond('Help the customer.', [
    { role: 'model', parts: [{ text: 'Welcome.' }] },
  ], { type: 'object' }), 'Hello.');
});

test('Realtime negotiates 24 kHz audio, handles speech, and prevents a replayed booking tool from executing', async t => {
  const upstream = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(upstream, 'listening');
  t.after(() => { for (const socket of upstream.clients) socket.terminate(); upstream.close(); });
  const address = upstream.address();
  assert.ok(typeof address === 'object' && address);
  const upstreamPort = address.port;
  let negotiation: any;
  const rejected: any[] = [];
  upstream.on('connection', socket => {
    socket.on('message', raw => {
      const event = JSON.parse(raw.toString());
      if (event.type === 'session.update') {
        negotiation = event.session;
        socket.send(JSON.stringify({ type: 'session.updated' }));
      }
      if (event.type === 'input_audio_buffer.append') {
        socket.send(JSON.stringify({ type: 'input_audio_buffer.speech_started' }));
        socket.send(JSON.stringify({ type: 'response.output_audio.delta', delta: event.audio }));
        const tool = { type: 'response.done', response: { output: [
          { type: 'function_call', name: 'book_consultation', call_id: 'replay', arguments: '{"userConfirmed":true}' },
        ] } };
        socket.send(JSON.stringify(tool));
        socket.send(JSON.stringify(tool));
      }
      if (event.type === 'conversation.item.create' && event.item.type === 'function_call_output') {
        rejected.push(event.item);
      }
    });
  });
  class MockProvider extends OpenAIFrontDesk {
    override openRealtime() { return new WebSocket(`ws://127.0.0.1:${upstreamPort}`); }
  }
  const provider = new MockProvider('test-server-credential');
  const app = createApp({
    geminiClient: null,
    openaiFrontDesk: provider,
    portalRepo: new LocalPortalRepository({ persistDir: null }),
    conversationStore: new InMemoryAiConversationStore(),
  });
  const server = app.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const voice = app.attachLiveVoice(server);
  t.after(async () => { await voice.close(); await new Promise<void>(resolve => server.close(() => resolve())); await app.close(); });
  const httpAddress = server.address();
  assert.ok(typeof httpAddress === 'object' && httpAddress);
  const url = `127.0.0.1:${httpAddress.port}`;
  const response = await fetch(`http://${url}/api/voice/session`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
  });
  assert.equal(response.status, 200);
  const { sessionId, sessionToken, voiceLease } = await response.json();
  assert.ok(provider.verifyVoiceLease(sessionId, voiceLease));
  assert.equal(provider.verifyVoiceLease('another-session', voiceLease), false);
  assert.equal(provider.verifyVoiceLease(sessionId, '0000000000000.' + 'A'.repeat(43)), false);
  const client = new WebSocket(`ws://${url}/api/voice/live`);
  t.after(() => { client.terminate(); });
  await once(client, 'open');
  const events: string[] = [];
  let complete: () => void;
  const receivedAudio = new Promise<void>(resolve => { complete = resolve; });
  client.on('message', data => {
    const event = JSON.parse(data.toString());
    events.push(event.type);
    if (event.type === 'session_ready') client.send(JSON.stringify({ type: 'audio_chunk', data: 'AAAA' }));
    if (event.type === 'audio_output') complete();
  });
  client.send(JSON.stringify({ type: 'start', sessionId, sessionToken, voiceLease }));
  await Promise.race([receivedAudio, new Promise<never>((_, reject) => {
    const timeout = setTimeout(() => reject(new Error('No mocked audio arrived')), 3500);
    timeout.unref();
  })]);
  for (let attempt = 0; !rejected.length && attempt < 25; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(negotiation.audio.input.format.rate, 24000);
  assert.equal(negotiation.tools.some((tool: { name: string }) => tool.name === 'book_consultation'), false);
  assert.ok(events.includes('interrupted'));
  assert.equal(rejected.length, 1);
  assert.match(rejected[0].output, /authorized portal/);
});
