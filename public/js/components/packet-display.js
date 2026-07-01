function hashSeed(text = '') {
  return [...String(text)].reduce((total, char, index) => total + (char.charCodeAt(0) * (index + 13)), 0);
}

function ipForSeed(seed) {
  const octets = [
    10 + (seed % 20),
    20 + (seed % 30),
    30 + (seed % 40),
    40 + (seed % 50),
  ];
  return octets.map(value => value % 255).join('.');
}

function hintForPacket(packet) {
  if (!packet) {
    return 'CIPHER: pending';
  }

  if (packet.cipher_type === 'caesar') {
    return `CIPHER: CAESAR | SHIFT: +${packet.cipher_key ?? '0'}`;
  }

  if (packet.cipher_type === 'vigenere') {
    return `CIPHER: VIGENERE | KEY: ${packet.cipher_key ?? 'UNKNOWN'}`;
  }

  return 'CIPHER: ATBASH | MIRROR GRID';
}

export function createPacketDisplay(container) {
  function render(packet, { revealed = false } = {}) {
    if (!container) {
      return;
    }

    if (!packet) {
      container.dataset.component = 'packet-display';
      container.textContent = 'Packet display\nAwaiting spectrum lock and packet assignment.';
      return;
    }

    const seed = hashSeed(packet.id ?? packet.ciphertext ?? '');
    const sourceIp = ipForSeed(seed);
    const destinationIp = ipForSeed(seed + 41);
    const payload = revealed ? packet.ciphertext : 'SIGNAL LOCK REQUIRED';

    container.dataset.component = 'packet-display';
    container.dataset.revealed = revealed ? 'true' : 'false';
    container.textContent = [
      'Packet display',
      `SRC ${sourceIp}:${4000 + (seed % 1000)} -> DST ${destinationIp}:${5000 + (seed % 1000)}`,
      'PROTO TCP FLAGS SYN,ACK',
      `PAYLOAD ${payload}`,
      hintForPacket(packet),
    ].join('\n');
  }

  render(null);

  return {
    render,
  };
}
