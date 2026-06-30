export function normalizeAnswer(value) {
  return String(value).trim().toUpperCase();
}

const A = 'A'.charCodeAt(0);

export function encodeCaesar(input, shift) {
  const s = normalizeAnswer(input);
  const sh = ((shift % 26) + 26) % 26;
  let out = '';
  for (const ch of s) {
    const code = ch.charCodeAt(0);
    if (code >= A && code < A + 26) {
      out += String.fromCharCode(A + ((code - A + sh) % 26));
    } else {
      out += ch;
    }
  }
  return out;
}

export function encodeAtbash(input) {
  const s = normalizeAnswer(input);
  let out = '';
  for (const ch of s) {
    const code = ch.charCodeAt(0);
    if (code >= A && code < A + 26) {
      out += String.fromCharCode(A + (25 - (code - A)));
    } else {
      out += ch;
    }
  }
  return out;
}

export function encodeVigenere(input, key) {
  const s = normalizeAnswer(input);
  const keyShifts = [...normalizeAnswer(key)]
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= A && code < A + 26;
    })
    .map((ch) => ch.charCodeAt(0) - A);

  if (keyShifts.length === 0) return s;

  let out = '';
  let keyIndex = 0;
  for (let i = 0; i < s.length; i++) {
    const p = s.charCodeAt(i);
    if (p >= A && p < A + 26) {
      const shift = keyShifts[keyIndex % keyShifts.length];
      out += String.fromCharCode(A + ((p - A + shift) % 26));
      keyIndex++;
    } else {
      out += s[i];
    }
  }
  return out;
}
