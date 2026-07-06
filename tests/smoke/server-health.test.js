import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../../server.js';

test('GET /health returns ok', async () => {
  const { appServer, port } = await createServer({ port: 0, inMemoryDb: true });
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.deepStrictEqual(body, { status: 'ok' });
  } finally {
    await appServer.close();
  }
});

test('GET /api/runtime returns join information and recent log entries', async () => {
  const { appServer, port } = await createServer({ port: 0, inMemoryDb: true, adminAuthKey: 'runtime-key' });
  try {
    const unauthorized = await fetch(`http://127.0.0.1:${port}/api/runtime`);
    assert.strictEqual(unauthorized.status, 401);

    const wrongKey = await fetch(`http://127.0.0.1:${port}/api/runtime`, {
      headers: {
        'x-admin-key': 'wrong-key',
      },
    });
    assert.strictEqual(wrongKey.status, 401);

    const res = await fetch(`http://127.0.0.1:${port}/api/runtime`, {
      headers: {
        'x-admin-key': 'runtime-key',
      },
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.equal(typeof body.lanIp, 'string');
    assert.match(body.joinUrl, /^http:\/\//);
    assert.ok(Array.isArray(body.log));
  } finally {
    await appServer.close();
  }
});
