import crypto from 'crypto';
import { encodeAtbash, encodeCaesar, encodeVigenere } from './cipher.js';

const DEFAULT_KEYS = {
  caesar: 5,
  vigenere: 'SOLS',
  atbash: null,
};

function getCipherConfig(cipherType) {
  if (cipherType === 'caesar') {
    return {
      // emit cipher_key as string to satisfy text contract while using numeric key for encryption
      cipher_key: String(DEFAULT_KEYS.caesar),
      encrypt: (plaintext) => encodeCaesar(plaintext, DEFAULT_KEYS.caesar),
    };
  }

  if (cipherType === 'vigenere') {
    return {
      cipher_key: DEFAULT_KEYS.vigenere,
      encrypt: (plaintext) => encodeVigenere(plaintext, DEFAULT_KEYS.vigenere),
    };
  }

  if (cipherType === 'atbash') {
    return {
      cipher_key: DEFAULT_KEYS.atbash,
      encrypt: (plaintext) => encodeAtbash(plaintext),
    };
  }

  throw new Error(`Unsupported cipher type: ${cipherType}`);
}

export function getActivePacket(state, packetId) {
  return state?.activePackets?.get(packetId) ?? null;
}

export function registerActivePacket(state, packet) {
  if (!state.activePackets) {
    state.activePackets = new Map();
  }

  state.activePackets.set(packet.id, packet);
  return packet;
}

export function removeActivePacket(state, packetId) {
  return state?.activePackets?.delete(packetId) ?? false;
}

export function createPacketFactory({ words = [] } = {}) {
  const queuesByTeam = new Map();

  function getQueue(team) {
    if (!queuesByTeam.has(team)) {
      queuesByTeam.set(team, [...words]);
    }

    return queuesByTeam.get(team);
  }

  return {
    nextPacket({ team, playerId, cipherType }) {
      if (!team) throw new Error('team is required');
      if (!playerId) throw new Error('playerId is required');

      const queue = getQueue(team);

      // validate cipherType/config before consuming the queue so an invalid cipher does not drop a word
      const { cipher_key, encrypt } = getCipherConfig(cipherType);

      // if the queue is empty, return null without attempting to consume
      if (queue.length === 0) {
        return null;
      }

      const plaintext = queue.shift();

      return {
        id: crypto.randomUUID(),
        team,
        playerId,
        cipher_type: cipherType,
        plaintext,
        ciphertext: encrypt(plaintext),
        cipher_key,
        status: 'active',
      };
    },
  };
}
