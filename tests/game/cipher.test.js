import test from 'node:test';
import assert from 'node:assert';
import {
  normalizeAnswer,
  encodeCaesar,
  encodeAtbash,
  encodeVigenere
} from '../../game/cipher.js';

test('normalizeAnswer trims and uppercases', () => {
  assert.strictEqual(normalizeAnswer(' hola '), 'HOLA');
});

test('encodeCaesar shifts letters correctly', () => {
  assert.strictEqual(encodeCaesar('HOLA', 3), 'KROD');
});

test('encodeAtbash produces expected output', () => {
  assert.strictEqual(encodeAtbash('TREN'), 'GIVM');
});

test('encodeVigenere with key SOLS', () => {
  assert.strictEqual(encodeVigenere('CASA', 'SOLS'), 'UODS');
});

test('encodeVigenere matches a classic vector', () => {
  assert.strictEqual(encodeVigenere('ATTACKATDAWN', 'LEMON'), 'LXFOPVEFRNHR');
});
