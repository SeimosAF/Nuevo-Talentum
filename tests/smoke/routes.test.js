import test from 'node:test';
import assert from 'node:assert/strict';

import { createServer } from '../../server.js';

const routes = ['/', '/field-agent', '/captain', '/admin'];
const routeMarkers = {
  '/': 'Mobile game shells',
  '/field-agent': 'Mission console',
  '/captain': 'Squad control',
  '/admin': 'Operations panel'
};

test('shell routes return 200 and include route-specific markers', async () => {
  const { appServer, port } = await createServer({ port: 0, inMemoryDb: true });
  try {
    for (const route of routes) {
      const res = await fetch(`http://127.0.0.1:${port}${route}`);
      assert.strictEqual(res.status, 200, route);
      const text = await res.text();
      assert.match(text, new RegExp(routeMarkers[route]), `expected ${route} to include marker`);
    }
  } finally {
    await appServer.close();
  }
});

test('static css assets are served', async () => {
  const { appServer, port } = await createServer({ port: 0, inMemoryDb: true });
  try {
    const cssFiles = ['/css/base.css', '/css/field-agent.css', '/css/captain.css', '/css/admin.css'];
    for (const path of cssFiles) {
      const res = await fetch(`http://127.0.0.1:${port}${path}`);
      assert.strictEqual(res.status, 200, path);
      assert.match(res.headers.get('content-type') ?? '', /text\/css/, `${path} should be served as CSS`);
    }
  } finally {
    await appServer.close();
  }
});
