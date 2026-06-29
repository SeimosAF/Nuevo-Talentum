import express from 'express';
import http from 'node:http';
import { pathToFileURL } from 'node:url';

export async function createServer({ port = 3000, host = '127.0.0.1', inMemoryDb = false } = {}) {
  const app = express();

  app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  const server = http.createServer(app);

  await new Promise((resolve, reject) => {
    server.listen(port, host);
    server.once('listening', resolve);
    server.once('error', reject);
  });

  const addr = server.address();
  const resolvedPort = addr && typeof addr === 'object' ? addr.port : port;

  return {
    appServer: {
      close: () => new Promise((resolve, reject) => server.close(err => (err ? reject(err) : resolve())))
    },
    port: resolvedPort
  };
}

// Auto-start only when executed directly
if (import.meta && typeof import.meta.url === 'string') {
  const startedDirectly = (() => {
    try {
      const entry = process.argv[1];
      if (!entry) return false;
      return import.meta.url === pathToFileURL(entry).href;
    } catch {
      return false;
    }
  })();

  if (startedDirectly) {
    createServer({
      port: process.env.PORT ? Number(process.env.PORT) : 3000,
      host: process.env.HOST ? process.env.HOST : '127.0.0.1'
    })
      .then(({ port }) => {
        // eslint-disable-next-line no-console
        console.log(`Server listening on port ${port}`);
      })
      .catch(err => {
        // eslint-disable-next-line no-console
        console.error('Failed to start server', err);
        process.exit(1);
      });
  }
}
