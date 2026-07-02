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
   return 'CIFRADO: pendiente';
  }

  if (packet.cipher_type === 'caesar') {
   return 'CIFRADO: CÉSAR | DESPLAZAMIENTO: OCULTO';
  }

  if (packet.cipher_type === 'vigenere') {
   return `CIFRADO: VIGENÈRE | CLAVE: ${packet.cipher_key ?? 'DESCONOCIDA'}`;
  }

  return 'CIFRADO: ATBASH | REJILLA ESPEJO';
}

export function createPacketDisplay(container) {
  function render(packet, { revealed = false } = {}) {
    if (!container) {
      return;
    }

    if (!packet) {
      container.dataset.component = 'packet-display';
      container.textContent = 'Vista de paquete\nEsperando sintonía y asignación de paquete.';
      return;
    }

    const seed = hashSeed(packet.id ?? packet.ciphertext ?? '');
    const sourceIp = ipForSeed(seed);
    const destinationIp = ipForSeed(seed + 41);
    const payload = revealed ? packet.ciphertext : 'CARGA BLOQUEADA HASTA SINTONÍA';

    container.dataset.component = 'packet-display';
    container.dataset.revealed = revealed ? 'true' : 'false';
    container.textContent = [
      'Vista de paquete',
      `SRC ${sourceIp}:${4000 + (seed % 1000)} -> DST ${destinationIp}:${5000 + (seed % 1000)}`,
      'PROTO TCP FLAGS SYN,ACK',
      `CARGA ${payload}`,
      hintForPacket(packet),
    ].join('\n');
  }

  render(null);

  return {
    render,
  };
}
