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
