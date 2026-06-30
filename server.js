import express from 'express';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { Server as SocketIOServer } from 'socket.io';

import { createGameState } from './game/state.js';
import { registerGameEvents } from './game/events.js';

export async function createServer({ port = 3000, host = '127.0.0.1', inMemoryDb = false } = {}) {
  const app = express();

  app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  const server = http.createServer(app);
  const io = new SocketIOServer(server);
  const state = createGameState();
  const playersByToken = new Map();

  registerGameEvents(io, { state, playersByToken });

  await new Promise((resolve, reject) => {
    server.listen(port, host);
    server.once('listening', resolve);
    server.once('error', reject);
  });

  const addr = server.address();
  const resolvedPort = addr && typeof addr === 'object' ? addr.port : port;

  return {
    appServer: {
      close: () => new Promise((resolve, reject) => io.close(err => (err ? reject(err) : resolve())))
    },
    port: resolvedPort
  };
}

export function getStartupOptions(env = process.env) {
  const p = env.PORT ? Number(env.PORT) : NaN;
  const port = Number.isFinite(p) ? p : 3000;
  const host = env.HOST ? env.HOST : '127.0.0.1';
  return { port, host };
}

// Export helper to start using env mapping (useful for testing)
export function startDirectlyFromEnv(env = process.env, startFn = createServer) {
  const { port, host } = getStartupOptions(env);
  return startFn({ port, host });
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
    // use exported helper so wiring is testable
    startDirectlyFromEnv()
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
