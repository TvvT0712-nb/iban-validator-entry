// Fastest Bulk IBAN Checksum Validator (Node, program/v1).
//
// One pass over the input bytes, no strings, no regex, no BigInt.
// - Byte tables classify each byte once: digit -> 0-9, letter (either
//   case) -> 10-35, space -> neutral, anything else -> invalid.
// - The body is consumed two bytes at a time through a packed pair
//   table (multiplier, added value, character count in one Int32), so
//   the mod-97 accumulator updates once per pair and is reduced only
//   when it nears the exact-integer limit (8e11 * 10000 < 2^53).
// - The first four characters are deferred: they expand to exactly 6
//   digits, and 10^6 mod 97 = 27, so the rearranged number's remainder
//   is (bodyRemainder * 27 + headValue) mod 97. The rearranged number
//   is never materialised.
// - Invalid lines bail at the first bad byte; the next line is found
//   with Buffer.indexOf (native memchr), so junk is skipped natively.
//   Lines shorter than 15 bytes cannot be valid and skip the body scan.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir)[0];
const buf = readFileSync(inDir + '/' + name);
const n = buf.length;

// T: byte -> value (digit 0-9, letter 10-35, else -1); space handled via TS.
const T = new Int8Array(256).fill(-1);
for (let c = 48; c <= 57; c++) T[c] = c - 48;
for (let c = 0; c < 26; c++) { T[65 + c] = 10 + c; T[97 + c] = 10 + c; }
const TS = new Int8Array(T); TS[32] = 0; // space contributes nothing
const M = new Uint8Array(256); // multiplier: digit 10, letter 100, space 1
const P = new Uint8Array(256); // character count: alnum 1, space 0
for (let c = 0; c < 256; c++) {
  if (T[c] >= 10) { M[c] = 100; P[c] = 1; }
  else if (T[c] >= 0) { M[c] = 10; P[c] = 1; }
}
M[32] = 1;

// PAIR[a*256+b] = mult<<14 | add<<2 | posAdd, or -1 if either byte is bad.
const PAIR = new Int32Array(65536).fill(-1);
{
  const validBytes = [32];
  for (let c = 0; c < 256; c++) if (T[c] >= 0) validBytes.push(c);
  for (const a of validBytes) {
    const ma = M[a], va = TS[a], pa = P[a], base = a * 256;
    for (const b of validBytes) {
      PAIR[base + b] = (ma * M[b] << 14) | ((va * M[b] + TS[b]) << 2) | (pa + P[b]);
    }
  }
}

let out = Buffer.allocUnsafe(n + 65536);
let o = 0;
let i = 0;

while (i < n) {
  let end = buf.indexOf(10, i);
  if (end < 0) end = n;
  let j = i;
  let cc1 = 88, cc2 = 88; // 'X','X'
  let valid = false;

  line: {
    let head;
    const b0 = buf[i], b1 = buf[i + 1], b2 = buf[i + 2], b3 = buf[i + 3];
    const v0 = T[b0], v1 = T[b1], v2 = T[b2], v3 = T[b3];
    if (end - i >= 4 && v0 >= 10 && v1 >= 10 && v2 >= 0 && v2 <= 9 && v3 >= 0 && v3 <= 9) {
      cc1 = b0 & 223;
      cc2 = b1 & 223;
      head = (v0 * 100 + v1) * 100 + v2 * 10 + v3;
      j = i + 4;
    } else {
      while (j < end && buf[j] === 32) j++;
      if (j >= end) break line;
      const h1 = T[buf[j]];
      if (h1 < 10) break line;
      cc1 = buf[j] & 223;
      j++;
      while (j < end && buf[j] === 32) j++;
      if (j >= end) { cc1 = 88; break line; }
      const h2 = T[buf[j]];
      if (h2 < 10) { cc1 = 88; break line; }
      cc2 = buf[j] & 223;
      j++;
      while (j < end && buf[j] === 32) j++;
      if (j >= end) break line;
      const d1 = T[buf[j]];
      if (d1 < 0 || d1 > 9) break line;
      j++;
      while (j < end && buf[j] === 32) j++;
      if (j >= end) break line;
      const d2 = T[buf[j]];
      if (d2 < 0 || d2 > 9) break line;
      j++;
      head = (h1 * 100 + h2) * 100 + d1 * 10 + d2;
    }

    if (end - i < 15) break line; // too short to be valid; CC already set
    let acc = 0;
    let pos = 4;
    const pairEnd = end - 1;
    for (; j < pairEnd; j += 2) {
      const pk = PAIR[buf[j] * 256 + buf[j + 1]];
      if (pk < 0) break line;
      pos += pk & 3;
      if (pos > 34) break line;
      acc = acc * (pk >> 14) + ((pk >> 2) & 4095);
      if (acc > 800000000000) acc %= 97;
    }
    if (j < end) {
      const c = buf[j];
      const v = TS[c];
      if (v < 0) break line;
      pos += P[c];
      if (pos > 34) break line;
      acc = acc * M[c] + v;
    }
    valid = pos >= 15 && ((acc % 97) * 27 + head) % 97 === 1;
  }

  if (o + 11 > out.length) {
    const bigger = Buffer.allocUnsafe(out.length * 2 + 65536);
    out.copy(bigger, 0, 0, o);
    out = bigger;
  }
  out[o++] = cc1;
  out[o++] = cc2;
  if (valid) {
    out[o++] = 32; out[o++] = 86; out[o++] = 65; out[o++] = 76;
    out[o++] = 73; out[o++] = 68; out[o++] = 10;
  } else {
    out[o++] = 32; out[o++] = 73; out[o++] = 78; out[o++] = 86;
    out[o++] = 65; out[o++] = 76; out[o++] = 73; out[o++] = 68;
    out[o++] = 10;
  }
  i = end + 1;
}

writeFileSync(outDir + '/' + (name.endsWith('.in') ? name.slice(0, -3) + '.out' : name + '.out'),
  out.subarray(0, o));
