import { createServer } from 'node:http';

const referenceCaptions = '1\n00:00:00,000 --> 00:00:01,000\nStudio reference caption.\n';

createServer((req, res) => {
  if (req.url === '/healthz') {
    res.end('ready');
    return;
  }

  if (req.method === 'GET' && /^\/storage\/v1\/object\/(?:authenticated\/)?studio-assets\/studio\/e2e\/reference\.srt$/.test(req.url)) {
    res.setHeader('Content-Type', 'application/x-subrip');
    res.end(referenceCaptions);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ message: 'Fixture object not found' }));
}).listen(3099, '127.0.0.1');
