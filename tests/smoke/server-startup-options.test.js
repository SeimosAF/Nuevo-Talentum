import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { getStartupOptions } from '../../server.js';
import { createLogger } from '../../utils/logger.js';
import { detectLanIp, joinUrl } from '../../utils/qr.js';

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

  it('detects LAN IPs and falls back to loopback', () => {
    const interfaces = {
      lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
      eth0: [{ family: 'IPv4', address: '192.168.1.24', internal: false }],
    };

    assert.equal(detectLanIp(interfaces), '192.168.1.24');
    assert.equal(joinUrl(4567, interfaces), 'http://192.168.1.24:4567');
  });

  it('falls back to 127.0.0.1 when no external IPv4 interface exists', () => {
    const interfaces = {
      lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
    };

    assert.equal(detectLanIp(interfaces), '127.0.0.1');
  });

  it('creates timestamped structured log entries', () => {
    const logger = createLogger({ maxEntries: 2 });

    const first = logger.info('game.started', { status: 'active' });
    const second = logger.warn('game.ended', { winnerTeam: 'Alpha' });
    logger.error('game.reset', { by: 'admin' });

    assert.match(first.timestamp, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(second.level, 'warn');
    assert.equal(logger.entries.length, 2);
    assert.equal(logger.entries[0].event, 'game.ended');
    assert.equal(logger.entries[1].event, 'game.reset');
  });
});
