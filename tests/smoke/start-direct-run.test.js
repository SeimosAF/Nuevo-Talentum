import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { startDirectlyFromEnv } from '../../server.js';

describe('direct run wiring', () => {
  it('maps PORT and HOST into start function', async () => {
    let received;
    const stub = async opts => {
      received = opts;
      return { port: opts.port };
    };

    await startDirectlyFromEnv({ PORT: '4567', HOST: '0.0.0.0' }, stub);

    assert.equal(received.port, 4567);
    assert.equal(received.host, '0.0.0.0');
  });

  it('maps ADMIN_KEY into start function and defaults it when missing', async () => {
    let received;
    const stub = async opts => {
      received = opts;
      return { port: opts.port };
    };

    await startDirectlyFromEnv({ PORT: '4567', HOST: '0.0.0.0', ADMIN_KEY: 'super-secret' }, stub);

    assert.equal(received.adminAuthKey, 'super-secret');

    await startDirectlyFromEnv({ PORT: '4567', HOST: '0.0.0.0' }, stub);

    assert.equal(received.adminAuthKey, 'dev-admin');
  });
});
