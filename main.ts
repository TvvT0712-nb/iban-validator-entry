import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

function main() {
// Bulk IBAN checksum validation, one pass over the raw bytes.
// No strings, no regex, no BigInt anywhere in the hot loop.
// - Byte tables classify each byte once: digit 0-9, letter (either
//   case) 10-35, space neutral, anything else invalid.
// - The body is eaten two bytes at a time via a packed pair table
//   holding (multiplier mod 97, added value mod 97, char count);
//   three pairs per block, one mod-97 reduction per block, and the
//   accumulator never leaves small-integer range.
// - The first four characters are deferred: they expand to exactly
//   6 digits and 10^6 mod 97 = 27, so the body remainder must hit a
//   per-line target from a 97-entry table (27 inverse mod 97 is 18).
// - No newline search per line: the pair loop runs into the LF
//   itself (pair entry 0 there) and finishes the line; only invalid
//   or over-long lines bail to Buffer.indexOf to skip the junk.
// - Plain Uint8Array views beat Buffer indexing in V8; the pair
//   table is Uint16 with 0 as the bad-pair sentinel.

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir)[0];
const inputFile = readFileSync(inDir + '/' + name);
const bytes = new Uint8Array(inputFile.buffer, inputFile.byteOffset,
  inputFile.length);
const n = bytes.length;

// VALUE: byte -> digit/letter value, else -1; space via VALUE_SPACE.
const VALUE = new Int8Array(256).fill(-1);
for (let c = 48; c <= 57; c++) VALUE[c] = c - 48;
for (let c = 0; c < 26; c++) {
  VALUE[65 + c] = 10 + c;
  VALUE[97 + c] = 10 + c;
}
const VALUE_SPACE = new Int8Array(VALUE);
VALUE_SPACE[32] = 0; // a space contributes nothing
const MULT = new Uint8Array(256); // digit 10, letter 100, space 1
const COUNT = new Uint8Array(256); // alnum 1, space 0
for (let c = 0; c < 256; c++) {
  if (VALUE[c] >= 10) { MULT[c] = 100; COUNT[c] = 1; }
  else if (VALUE[c] >= 0) { MULT[c] = 10; COUNT[c] = 1; }
}
MULT[32] = 1;

// PAIR[a*256+b] packs (mult mod 97)<<9 | (add mod 97)<<2 | count.
const PAIR = new Uint16Array(65536);
{
  const POWMOD = [1, 10, 3, 30, 9];
  const validBytes = [32];
  for (let c = 0; c < 256; c++) if (VALUE[c] >= 0) validBytes.push(c);
  for (const a of validBytes) {
    const ea = a === 32 ? 0 : VALUE[a] >= 10 ? 2 : 1;
    const va = VALUE_SPACE[a], pa = COUNT[a], base = a * 256;
    const va10 = (va * 10) % 97, va100 = (va * 100) % 97;
    for (const b of validBytes) {
      const eb = b === 32 ? 0 : VALUE[b] >= 10 ? 2 : 1;
      let add = (eb === 0 ? va : eb === 1 ? va10 : va100)
        + VALUE_SPACE[b];
      if (add >= 97) add -= 97;
      PAIR[base + b] = (POWMOD[ea + eb] << 9) | (add << 2)
        | (pa + COUNT[b]);
    }
  }
}

const TARGET = new Uint8Array(97);
for (let x = 0; x < 97; x++) TARGET[x] = ((1 - x + 97) * 18) % 97;
let out = new Uint8Array(((n >> 1) + 65540) & ~3);
let out32 = new Uint32Array(out.buffer);
let o = 0;
let i = 0;

while (i < n) {
  let country1 = 88, country2 = 88;
  let valid = false;
  let end = -1;
  let j = i;
  let head = 0;
  let target = -1;
  let headReady = false;

  const b0 = bytes[i], b1 = bytes[i + 1];
  const b2 = bytes[i + 2], b3 = bytes[i + 3];
  const v0 = VALUE[b0], v1 = VALUE[b1];
  const v2 = VALUE[b2], v3 = VALUE[b3];
  if (v0 >= 10 && v1 >= 10 && v2 >= 0 && v2 <= 9
      && v3 >= 0 && v3 <= 9) {
    country1 = b0 & 223;
    country2 = b1 & 223;
    head = (v0 * 100 + v1) * 100 + v2 * 10 + v3;
    target = TARGET[head % 97];
    j = i + 4;
    headReady = true;
  } else if (bytes[i] === 10) {
    end = i;
  } else if (bytes[i] !== 32 && VALUE[bytes[i]] < 10) {
    // First non-space byte is no letter: country XX, skip the line.
    end = inputFile.indexOf(10, i);
    if (end < 0) end = n;
  } else if (bytes[i] !== 32 && bytes[i + 1] !== 32
      && VALUE[bytes[i + 1]] < 10) {
    // Letter then non-letter: under two leading letters, XX.
    end = inputFile.indexOf(10, i);
    if (end < 0) end = n;
  } else {
    // Slow head: spaces may sit between the first four characters.
    let stage = 0;
    let h1 = 0, h2 = 0, d1 = 0;
    while (j < n) {
      const c = bytes[j];
      if (c === 10) break;
      if (c === 32) { j++; continue; }
      const v = VALUE[c];
      if (stage === 0) {
        if (v < 10) break;
        country1 = c & 223; h1 = v; stage = 1; j++;
      } else if (stage === 1) {
        if (v < 10) { country1 = 88; break; }
        country2 = c & 223; h2 = v; stage = 2; j++;
      } else if (stage === 2) {
        if (v < 0 || v > 9) break;
        d1 = v; stage = 3; j++;
      } else {
        if (v < 0 || v > 9) break;
        head = (h1 * 100 + h2) * 100 + d1 * 10 + v;
        target = TARGET[head % 97];
        j++;
        headReady = true;
        break;
      }
    }
    if (!headReady) {
      if (stage < 2) { country1 = 88; country2 = 88; }
      end = inputFile.indexOf(10, j);
      if (end < 0) end = n;
    }
  }

  if (headReady) {
    let accum = 0;
    let seenCount = 4;
    for (;;) {
      if (j + 5 >= n) {
        while (j < n && bytes[j] !== 10) {
          const c = bytes[j];
          const v = VALUE_SPACE[c];
          if (v < 0) {
            end = inputFile.indexOf(10, j);
            if (end < 0) end = n;
            j = -1;
            break;
          }
          seenCount += COUNT[c];
          accum = accum * MULT[c] + v;
          if (accum > 800000000000) accum %= 97;
          j++;
        }
        if (j >= 0) {
          end = j;
          valid = seenCount >= 15 && seenCount <= 34
            && accum % 97 === target;
        }
        break;
      }
      const pair0 = PAIR[(bytes[j] << 8) | bytes[j + 1]];
      if (pair0 === 0) {
        if (bytes[j] === 10) {
          end = j;
          valid = seenCount >= 15 && seenCount <= 34
            && accum % 97 === target;
        } else if (bytes[j + 1] === 10) {
          const c = bytes[j];
          const v = VALUE_SPACE[c];
          if (v >= 0) {
            seenCount += COUNT[c];
            accum = accum * MULT[c] + v;
            valid = seenCount >= 15 && seenCount <= 34
              && accum % 97 === target;
          }
          end = j + 1;
        } else {
          end = inputFile.indexOf(10, j);
          if (end < 0) end = n;
        }
        break;
      }
      seenCount += pair0 & 3;
      accum = accum * (pair0 >> 9) + ((pair0 >> 2) & 127);
      j += 2;
      const pair1 = PAIR[(bytes[j] << 8) | bytes[j + 1]];
      if (pair1 === 0) {
        if (bytes[j] === 10) {
          end = j;
          valid = seenCount >= 15 && seenCount <= 34
            && accum % 97 === target;
        } else if (bytes[j + 1] === 10) {
          const c = bytes[j];
          const v = VALUE_SPACE[c];
          if (v >= 0) {
            seenCount += COUNT[c];
            accum = accum * MULT[c] + v;
            valid = seenCount >= 15 && seenCount <= 34
              && accum % 97 === target;
          }
          end = j + 1;
        } else {
          end = inputFile.indexOf(10, j);
          if (end < 0) end = n;
        }
        break;
      }
      seenCount += pair1 & 3;
      accum = accum * (pair1 >> 9) + ((pair1 >> 2) & 127);
      j += 2;
      const pair2 = PAIR[(bytes[j] << 8) | bytes[j + 1]];
      if (pair2 === 0) {
        if (bytes[j] === 10) {
          end = j;
          valid = seenCount >= 15 && seenCount <= 34
            && accum % 97 === target;
        } else if (bytes[j + 1] === 10) {
          const c = bytes[j];
          const v = VALUE_SPACE[c];
          if (v >= 0) {
            seenCount += COUNT[c];
            accum = accum * MULT[c] + v;
            valid = seenCount >= 15 && seenCount <= 34
              && accum % 97 === target;
          }
          end = j + 1;
        } else {
          end = inputFile.indexOf(10, j);
          if (end < 0) end = n;
        }
        break;
      }
      seenCount += pair2 & 3;
      accum = accum * (pair2 >> 9) + ((pair2 >> 2) & 127);
      j += 2;
      accum %= 97;
      if (seenCount > 34) {
        end = inputFile.indexOf(10, j);
        if (end < 0) end = n;
        break;
      }
    }
  }

  if (o + 12 > out.length) {
    const bigger = new Uint8Array((out.length * 2 + 65540) & ~3);
    bigger.set(out.subarray(0, o));
    out = bigger;
    out32 = new Uint32Array(out.buffer);
  }
  // Fixed 12-byte records align to 4 bytes: three Uint32 stores.
  const q = o >> 2;
  if (valid) {
    out32[q] = 1444937728 | country1 | (country2 << 8);
    out32[q + 1] = 1145654337;
    out32[q + 2] = 169877536;
  } else {
    out32[q] = 1226833920 | country1 | (country2 << 8);
    out32[q + 1] = 1279350350;
    out32[q + 2] = 169886793;
  }
  o += 12;
  i = end + 1;
}

writeFileSync(
  outDir + '/' + (name.endsWith('.in')
    ? name.slice(0, -3) + '.out' : name + '.out'),
  out.subarray(0, o));

process.exit(0);
}
main();
