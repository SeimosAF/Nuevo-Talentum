import crypto from 'crypto';
import { encodeAtbash, encodeCaesar, encodeVigenere } from './cipher.js';

const DEFAULT_KEYS = {
  vigenere: 'SOLS',
  atbash: null,
};

function hashSeed(text = '') {
  return [...String(text)].reduce((total, char, index) => total + (char.charCodeAt(0) * (index + 1)), 0);
}

function isSupportedCipherType(cipherType) {
  return cipherType === 'caesar' || cipherType === 'vigenere' || cipherType === 'atbash';
}

function getCipherConfig(cipherType, { caesarShift = 0 } = {}) {
  if (cipherType === 'caesar') {
    const normalizedShift = ((Number(caesarShift) || 0) % 26 + 26) % 26;
    return {
      // emit cipher_key as string to satisfy text contract while using numeric key for encryption
      cipher_key: String(normalizedShift),
      encrypt: (plaintext) => encodeCaesar(plaintext, normalizedShift),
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
  const packetCountsByTeam = new Map();
  const lastCaesarShiftByTeam = new Map();

  function getQueue(team) {
    if (!queuesByTeam.has(team)) {
      queuesByTeam.set(team, [...words]);
    }

    return queuesByTeam.get(team);
  }

  function nextTeamPacketCount(team) {
    const next = (packetCountsByTeam.get(team) ?? 0) + 1;
    packetCountsByTeam.set(team, next);
    return next;
  }

  function deriveCaesarShift({ team, playerId, plaintext, packetCount }) {
    const seed = hashSeed(`${team}:${playerId}:${plaintext}:${packetCount}`);
    const previousShift = lastCaesarShiftByTeam.get(team);
    let shift = seed % 26;

    if (previousShift != null && shift === previousShift) {
      shift = (shift + 1) % 26;
    }

    lastCaesarShiftByTeam.set(team, shift);
    return shift;
  }

  return {
    nextPacket({ team, playerId, cipherType }) {
      if (!team) throw new Error('team is required');
      if (!playerId) throw new Error('playerId is required');

      const queue = getQueue(team);

      // validate cipherType/config before consuming the queue so an invalid cipher does not drop a word
      if (!isSupportedCipherType(cipherType)) {
        throw new Error(`Unsupported cipher type: ${cipherType}`);
      }

      // if the queue is empty, return null without attempting to consume
      if (queue.length === 0) {
        return null;
      }

      const packetCount = nextTeamPacketCount(team);
      const plaintext = queue.shift();
      const { cipher_key, encrypt } = getCipherConfig(cipherType, {
        caesarShift: cipherType === 'caesar'
          ? deriveCaesarShift({ team, playerId, plaintext, packetCount })
          : 0,
      });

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
