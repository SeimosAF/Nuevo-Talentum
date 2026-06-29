import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { getStartupOptions } from '../../server.js';

describe('server startup options', () => {
  it('defaults host to 127.0.0.1', () => {
    const opts = getStartupOptions({});
    assert.equal(opts.host, '127.0.0.1');
    assert.equal(opts.port, 3000);
  });

  it('uses HOST env value when provided', () => {
    const opts = getStartupOptions({ HOST: '0.0.0.0' });
    assert.equal(opts.host, '0.0.0.0');
  });

  it('falls back to 3000 on invalid PORT', () => {
    const opts = getStartupOptions({ PORT: 'not-a-number' });
    // Number('not-a-number') is NaN, so fallback should use 3000
    assert.equal(opts.port, 3000);
  });
});
