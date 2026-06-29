import express from 'express';
import http from 'node:http';

export async function createServer({ port = 3000 } = {}) {
  const app = express();

  app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  const server = http.createServer(app);

  await new Promise((resolve, reject) => {
    server.listen(port, '127.0.0.1');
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

// Auto-start unless in test
if (process.env.NODE_ENV !== 'test') {
  createServer({ port: process.env.PORT ? Number(process.env.PORT) : 3000 })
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
