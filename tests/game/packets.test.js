import assert from 'node:assert/strict';
import test from 'node:test';

import { createPacketFactory } from '../../game/packets.js';

test('two Alpha agents get different packets from the team queue', () => {
  const factory = createPacketFactory({ words: ['alpha', 'beta'] });

  const first = factory.nextPacket({ team: 'Alpha', playerId: 'p1', cipherType: 'caesar' });
  const second = factory.nextPacket({ team: 'Alpha', playerId: 'p2', cipherType: 'caesar' });

  assert.ok(first);
  assert.ok(second);
  assert.notEqual(first.id, second.id);
  assert.notEqual(first.plaintext, second.plaintext);
  assert.equal(first.cipher_type, 'caesar');
  assert.equal(first.cipher_key, '5');
  assert.equal(first.ciphertext, 'FQUMF');
  assert.equal(second.ciphertext, 'GJYF');
});

test('generated packet ids are valid UUIDs', () => {
  const factory = createPacketFactory({ words: ['one'] });
  const packet = factory.nextPacket({ team: 'Beta', playerId: 'p1', cipherType: 'atbash' });
  assert.ok(packet);
  // simple UUID v4 validation regex from RFC 4122 (lower/upper allowed)
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  assert.match(packet.id, uuidRegex);
});
