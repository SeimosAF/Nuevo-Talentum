import test from 'node:test';
import assert from 'node:assert/strict';

import { createServer } from '../../server.js';

const routes = ['/', '/field-agent', '/captain', '/admin'];

test('shell routes return 200', async () => {
  const { appServer, port } = await createServer({ port: 0, inMemoryDb: true });
  try {
    for (const route of routes) {
      const res = await fetch(`http://127.0.0.1:${port}${route}`);
      assert.strictEqual(res.status, 200, route);
    }
  } finally {
    await appServer.close();
  }
});

test('static css assets are served', async () => {
  const { appServer, port } = await createServer({ port: 0, inMemoryDb: true });
  try {
    const res = await fetch(`http://127.0.0.1:${port}/css/base.css`);
    assert.strictEqual(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/css/);
  } finally {
    await appServer.close();
  }
});
