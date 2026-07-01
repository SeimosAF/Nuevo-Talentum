import express from 'express';
import http from 'node:http';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Server as SocketIOServer } from 'socket.io';
import { fileURLToPath } from 'node:url';

import { createGameState } from './game/state.js';
import { registerGameEvents } from './game/events.js';
import { createLogger } from './utils/logger.js';
import { detectLanIp, joinUrl } from './utils/qr.js';

export async function createServer({
  port = 3000,
  host = '127.0.0.1',
  inMemoryDb = false,
  adminAuthKey = 'dev-admin',
  logger = createLogger(),
} = {}) {
  const app = express();
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = dirname(__filename);
  const publicDir = join(__dirname, 'public');
  let resolvedPort = port;

  function buildRuntimeSnapshot() {
    return {
      lanIp: detectLanIp(),
      joinUrl: joinUrl(resolvedPort),
      log: [...(logger?.entries ?? [])],
    };
  }

  app.use(express.static(publicDir));

  app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/runtime', (req, res) => {
    if (req.headers['x-admin-key'] !== adminAuthKey) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    res.json(buildRuntimeSnapshot());
  });

  const shellRoutes = new Map([
    ['/', 'index.html'],
    ['/field-agent', 'field-agent.html'],
    ['/captain', 'captain.html'],
    ['/admin', 'admin.html'],
  ]);

  for (const [route, file] of shellRoutes) {
    app.get(route, (req, res) => {
      res.sendFile(join(publicDir, file));
    });
  }

  const server = http.createServer(app);
  const io = new SocketIOServer(server);
  const state = createGameState();
  const playersByToken = new Map();

  registerGameEvents(io, {
    state,
    playersByToken,
    adminAuthKey,
    logger,
    getRuntimeInfo: buildRuntimeSnapshot,
  });

  await new Promise((resolve, reject) => {
    server.listen(port, host);
    server.once('listening', resolve);
    server.once('error', reject);
  });

  const addr = server.address();
  resolvedPort = addr && typeof addr === 'object' ? addr.port : port;
  logger?.info?.('server.started', { host, port: resolvedPort, inMemoryDb });

  return {
    appServer: {
      close: () => new Promise((resolve, reject) => {
        io.close(error => {
          if (error) {
            reject(error);
            return;
          }

          server.close(closeError => {
            if (closeError) {
              if (closeError.code === 'ERR_SERVER_NOT_RUNNING') {
                resolve();
                return;
              }
              reject(closeError);
              return;
            }

            resolve();
          });
        });
      }),
    },
    port: resolvedPort,
  };
}

export function getStartupOptions(env = process.env) {
  const p = env.PORT ? Number(env.PORT) : NaN;
  const port = Number.isFinite(p) ? p : 3000;
  const host = env.HOST ? env.HOST : '127.0.0.1';
  return { port, host };
}

export function getAdminAuthKey(env = process.env) {
  const key = env.ADMIN_KEY;
  return typeof key === 'string' && key.trim() ? key.trim() : 'dev-admin';
}

export function startDirectlyFromEnv(env = process.env, startFn = createServer) {
  const { port, host } = getStartupOptions(env);
  return startFn({ port, host, adminAuthKey: getAdminAuthKey(env) });
}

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
    startDirectlyFromEnv()
      .then(({ port: listeningPort }) => {
        console.log(`Server listening on port ${listeningPort} (${joinUrl(listeningPort)})`);
      })
      .catch(err => {
        console.error('Failed to start server', err);
        process.exit(1);
      });
  }
}
