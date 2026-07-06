import * as os from 'node:os';

function isExternalIpv4(details) {
  if (!details) {
    return false;
  }

  const family = details.family === 4 ? 'IPv4' : details.family;
  return family === 'IPv4' && details.internal === false && typeof details.address === 'string' && details.address.length > 0;
}

export function detectLanIp(interfaces = os.networkInterfaces()) {

  for (const addresses of Object.values(interfaces)) {
    for (const details of addresses ?? []) {
      if (isExternalIpv4(details)) {
        return details.address;
      }
    }
  }

  return '127.0.0.1';
}

export function joinUrl(port, interfaces = os.networkInterfaces()) {
  const normalizedPort = Number(port) || 3000;
  return `http://${detectLanIp(interfaces)}:${normalizedPort}`;
}
