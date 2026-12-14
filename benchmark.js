// Benchmark: byte-scanning scanner vs the naive string implementations.
//
// Generates a deterministic 64 MiB buffer of log-like text (letters,
// spaces, newlines and plenty of digits), then times each implementation
// over the same bytes. The naive versions start from the raw buffer too,
// so their UTF-8 decoding cost is included — that is what a real
// read-file-as-text pipeline would pay.

import { performance } from 'node:perf_hooks';
import { scanBuffer } from './src/digit-sum.js';
import { naiveDigitSumLoop, naiveDigitSumRegex } from './src/naive.js';

const SIZE = 64 * 1024 * 1024; // 64 MiB
const RUNS = 3;

// Deterministic PRNG (mulberry32) so the input is identical every run.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generate(size) {
  const rand = mulberry32(0xc0ffee);
  const buf = Buffer.alloc(size);
  // Alphabet weighted so roughly a third of the bytes are digits, like
  // timestamps / ids / amounts in a log file.
  const alphabet =
    '012345678901234567890123456789' +
    'abcdefghijklmnopqrstuvwxyz ' +
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ-_:./\n';
  for (let i = 0; i < size; i++) {
    buf[i] = alphabet.charCodeAt(Math.floor(rand() * alphabet.length));
  }
  return buf;
}

function timeBest(fn) {
  fn(); // warm up the JIT
  let best = Infinity;
  let result;
  for (let i = 0; i < RUNS; i++) {
    const start = performance.now();
    result = fn();
    best = Math.min(best, performance.now() - start);
  }
  return { ms: best, result };
}

const buffer = generate(SIZE);
const mib = SIZE / (1024 * 1024);

const methods = [
  ['byte scan (this package)', () => scanBuffer(buffer)],
  ['naive char loop', () => naiveDigitSumLoop(buffer.toString('utf8'))],
  ['naive regex match', () => naiveDigitSumRegex(buffer.toString('utf8'))],
];

console.log(`input: ${mib.toFixed(0)} MiB deterministic log-like text, best of ${RUNS} runs\n`);
console.log('method                      time      throughput   sum');
let reference = null;
for (const [name, fn] of methods) {
  const { ms, result } = timeBest(fn);
  if (reference === null) reference = result;
  const agree =
    result.sum === reference.sum && result.count === reference.count
      ? ''
      : '  <-- MISMATCH';
  console.log(
    `${name.padEnd(28)}${ms.toFixed(1).padStart(7)} ms  ` +
      `${(mib / (ms / 1000)).toFixed(1).padStart(8)} MiB/s  ${result.sum}${agree}`,
  );
}
console.log(`\ndigits found: ${reference.count}`);
