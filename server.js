import express from 'express';
import compression from 'compression';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.disable('x-powered-by');
app.use(compression());

const publicDir = path.join(__dirname, 'public');

// Cache static media assets aggressively for flaky mobile commute connections
app.use(
  '/assets',
  express.static(path.join(publicDir, 'assets'), {
    maxAge: '7d',
    immutable: false,
    etag: true,
    acceptRanges: true,
  })
);

app.use(
  express.static(publicDir, {
    maxAge: 0,
    etag: true,
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.html') || filePath.endsWith('.js') || filePath.endsWith('.css')) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
    },
  })
);

app.get('/healthz', (_req, res) => {
  res.json({ status: 'ok' });
});

app.get('/{*splat}', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`Commute Attack listening on http://localhost:${PORT}`);
});
