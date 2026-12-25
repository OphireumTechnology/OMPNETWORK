import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createPaperclipIntegrationRouter } from '../src/server/routes/paperclipIntegrationRoutes';

test('Paperclip integration status remains protected and disabled by default', async () => {
  const prior = process.env.PAPERCLIP_ENABLED;
  delete process.env.PAPERCLIP_ENABLED;
  const app = express();
  app.use('/api/ai/integrations/paperclip', createPaperclipIntegrationRouter({
    requirePermission: () => (_req: any, res: any) => res.status(403).json({ error: 'Forbidden' }),
  } as any));
  const server = app.listen(0, '127.0.0.1');
  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Missing port');
    const result = await fetch(`http://127.0.0.1:${addr.port}/api/ai/integrations/paperclip/status`);
    assert.equal(result.status, 403);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    if (prior === undefined) delete process.env.PAPERCLIP_ENABLED;
    else process.env.PAPERCLIP_ENABLED = prior;
  }
});
