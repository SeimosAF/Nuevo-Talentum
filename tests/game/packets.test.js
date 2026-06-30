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
