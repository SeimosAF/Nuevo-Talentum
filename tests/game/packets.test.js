import assert from 'node:assert/strict';
import test from 'node:test';

import { createPacketFactory } from '../../game/packets.js';
import { encodeAtbash, encodeCaesar, encodeVigenere } from '../../game/cipher.js';
import { WORD_DICTIONARY_GAMEPLAY_WORDS, WORD_DICTIONARY_TERMS } from '../../db/seed.js';

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

test('packet contract and atbash cipher', () => {
  const factory = createPacketFactory({ words: ['TREN'] });
  const packet = factory.nextPacket({ team: 'Gamma', playerId: 'p1', cipherType: 'atbash' });

  assert.ok(packet);
  assert.match(packet.id, uuidRegex);
  assert.equal(packet.team, 'Gamma');
  assert.equal(packet.playerId, 'p1');
  assert.equal(packet.cipher_type, 'atbash');
  assert.equal(packet.plaintext, 'TREN');
  assert.equal(packet.cipher_key, null);
  assert.equal(packet.ciphertext, encodeAtbash('TREN'));
  assert.equal(packet.status, 'active');
});

test('packet contract and vigenere cipher', () => {
  const factory = createPacketFactory({ words: ['CASA'] });
  const packet = factory.nextPacket({ team: 'Delta', playerId: 'p2', cipherType: 'vigenere' });

  assert.ok(packet);
  assert.equal(packet.cipher_type, 'vigenere');
  assert.equal(packet.cipher_key, 'SOLS');
  assert.equal(packet.ciphertext, encodeVigenere('CASA', 'SOLS'));
});

test('packet contract and caesar cipher', () => {
  const factory = createPacketFactory({ words: ['HOLA'] });
  const packet = factory.nextPacket({ team: 'Alpha', playerId: 'p3', cipherType: 'caesar' });

  assert.ok(packet);
  assert.equal(packet.cipher_type, 'caesar');
  assert.match(packet.cipher_key, /^(?:[0-9]|1[0-9]|2[0-5])$/);
  assert.equal(packet.ciphertext, encodeCaesar('HOLA', Number(packet.cipher_key)));
});

test('caesar shifts vary across sequential packets', () => {
  const factory = createPacketFactory({ words: ['UNO', 'DOS', 'TRES'] });
  const first = factory.nextPacket({ team: 'Alpha', playerId: 'p3', cipherType: 'caesar' });
  const second = factory.nextPacket({ team: 'Alpha', playerId: 'p3', cipherType: 'caesar' });

  assert.ok(first);
  assert.ok(second);
  assert.notEqual(first.cipher_key, second.cipher_key);
});

test('invalid cipherType throws and does not consume queue', () => {
  const factory = createPacketFactory({ words: ['first', 'second'] });
  const remainingBefore = factory.getRemainingWords();

  assert.throws(() => factory.nextPacket({ team: 'Z', playerId: 'p1', cipherType: 'invalid' }), /Unsupported cipher type/);
  assert.equal(factory.getRemainingWords(), remainingBefore);

  const next = factory.nextPacket({ team: 'Z', playerId: 'p2', cipherType: 'caesar' });
  assert.ok(next);
  assert.ok(['first', 'second'].includes(next.plaintext));
});

test('dictionary includes telecom and ciber terms in spanish-friendly format', () => {
  const telecomWords = WORD_DICTIONARY_TERMS.filter(term => term.category === 'telecom');
  const ciberWords = WORD_DICTIONARY_TERMS.filter(term => term.category === 'ciber');
  assert.ok(telecomWords.length > 0);
  assert.ok(ciberWords.length > 0);
  assert.ok(WORD_DICTIONARY_TERMS.length >= 100);
});

test('gameplay dictionary uses every telecom/ciber term without category filtering', () => {
  const fullWordSet = new Set(WORD_DICTIONARY_TERMS.map(term => term.word));
  assert.equal(WORD_DICTIONARY_GAMEPLAY_WORDS.length, WORD_DICTIONARY_TERMS.length);
  assert.ok(WORD_DICTIONARY_GAMEPLAY_WORDS.every(word => fullWordSet.has(word)));
});

test('global deck does not repeat words before exhaustion', () => {
  const words = ['uno', 'dos', 'tres', 'cuatro'];
  const factory = createPacketFactory({ words });

  const dealt = words.map((_, index) => factory.nextPacket({
    team: index % 2 === 0 ? 'Alpha' : 'Omega',
    playerId: `p-${index}`,
    cipherType: 'caesar',
  }));

  assert.equal(new Set(dealt.map(packet => packet.plaintext)).size, words.length);
  assert.equal(factory.nextPacket({ team: 'Alpha', playerId: 'p-extra', cipherType: 'caesar' }), null);
});
