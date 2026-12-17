// Local tests: run main.ts against /input + /output if writable, else skip note.
// The authoritative checks are the kit examples (grade-local) and fuzz.mjs logic parity.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import assert from 'node:assert';

const cases = [
  ['GB82 WEST 1234 5698 7654 32', 'GB VALID'],
  ['DE89 3704 0044 0532 0130 01', 'DE INVALID'],
  ['12345', 'XX INVALID'],
  ['', 'XX INVALID'],
  ['   ', 'XX INVALID'],
  ['gb82west12345698765432', 'GB VALID'],
  ['Gb82 wEsT 1234 5698 7654 32', 'GB VALID'],
  ['GB82WEST12345698765433', 'GB INVALID'], // checksum off
  ['NO71Q1223811277', 'NO VALID'], // 15 chars
  ['PL228327O90T70N1Z5C468B5YQ3484B8X4', 'PL VALID'], // 34 chars
  ['AZ17206969X829', 'AZ INVALID'], // 14 chars, checksum passes
  ['AL273010411261D26162815820287B11031', 'AL INVALID'], // 35 chars
  ['VA005729125735O2340', 'VA VALID'], // check digits 00
  ['RS01W904999B58R535IJ490L756', 'RS VALID'], // 01
  ['IL9997128536H0L0OD3097218XA133605', 'IL VALID'], // 99
  ['XX831234567890123456', 'XX VALID'],
  ['A', 'XX INVALID'],
  ['AB', 'AB INVALID'],
  ['G1', 'XX INVALID'],
  ['1GB82WEST12345698765432', 'XX INVALID'],
  ['GB8A WEST 1234 5698 7654 32', 'GB INVALID'], // letter in check digits
  ['GB82-WEST-1234-5698-7654-32', 'GB INVALID'], // punctuation
  ['G[B82WEST12345698765432', 'XX INVALID'], // '[' is not a letter
  ['g{b82west12345698765432', 'XX INVALID'], // '{' upper-cases to '['
  ['`GB82WEST12345698765432', 'XX INVALID'],
  ['GB82WEST1234569876543@', 'GB INVALID'],
  ['ÉB363604407884533003', 'XX INVALID'], // non-ASCII first
  ['GÉ82540050944221304033634906526', 'XX INVALID'], // non-ASCII second
  ['GI811427MÜ393U9019L7W', 'GI INVALID'], // non-ASCII inside
  ['  GB82  WEST 1234 5698 7654 32  ', 'GB VALID'],
  ['G B 8 2 W E S T 1 2 3 4 5 6 9 8 7 6 5 4 3 2', 'GB VALID'],
];

try {
  mkdirSync('/input', { recursive: true });
  mkdirSync('/output', { recursive: true });
  for (const f of readdirSync('/input')) rmSync('/input/' + f);
  for (const f of readdirSync('/output')) rmSync('/output/' + f);
  writeFileSync('/input/t.in', cases.map((c) => c[0]).join('\n') + '\n');
  execFileSync('node', ['main.ts'], { cwd: new URL('.', import.meta.url).pathname });
  const got = readFileSync('/output/t.out', 'utf8').trimEnd().split('\n');
  assert.deepEqual(got, cases.map((c) => c[1]));
  console.log(`test.mjs: ${cases.length}/${cases.length} passed`);
} catch (e) {
  if (e.code === 'EACCES' || e.code === 'EPERM') {
    console.log('test.mjs: /input not writable here; use kit grade-local + fuzz parity');
  } else throw e;
}
