import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Readable } from 'node:stream';
import {
  DigitSumScanner,
  scanBuffer,
  scanStream,
  scanString,
} from '../src/digit-sum.js';
import {
  naiveDigitSumLoop,
  naiveDigitSumRegex,
  naivePerLine,
} from '../src/naive.js';

const execFileAsync = promisify(execFile);
const CLI = new URL('../src/cli.js', import.meta.url).pathname;

function runCli(args, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      process.execPath,
      [CLI, ...args],
      (err, stdout, stderr) => {
        if (err && typeof err.code !== 'number') reject(err);
        else resolve({ code: err ? err.code : 0, stdout, stderr });
      },
    );
    child.stdin.end(input);
  });
}

// Deterministic pseudo-random text for cross-checking against the naive
// implementations.
function randomText(length, seed = 42) {
  let a = seed >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const alphabet = '0123456789abcXYZ \n\t-.,:;';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[Math.floor(rand() * alphabet.length)];
  }
  return out;
}

test('empty input', () => {
  assert.deepEqual(scanString(''), {
    sum: 0,
    count: 0,
    histogram: new Array(10).fill(0),
  });
  assert.deepEqual(scanString('', { perLine: true }).lines, []);
});

test('no digits', () => {
  const r = scanString('hello world!\nno numbers here\n');
  assert.equal(r.sum, 0);
  assert.equal(r.count, 0);
});

test('all digits', () => {
  const r = scanString('0123456789');
  assert.equal(r.sum, 45);
  assert.equal(r.count, 10);
  assert.deepEqual(r.histogram, new Array(10).fill(1));
});

test('mixed text ignores non-digits', () => {
  const r = scanString('order #1234 total: 56.78 (paid 90%)');
  assert.equal(r.sum, 1 + 2 + 3 + 4 + 5 + 6 + 7 + 8 + 9 + 0);
  assert.equal(r.count, 10);
});

test('non-ASCII digits are not counted', () => {
  // Arabic-Indic ١٢٣, Devanagari १२३, fullwidth １２３, superscript ².
  const r = scanString('١٢٣ १२३ １２３ ² and ascii 42');
  assert.equal(r.sum, 6);
  assert.equal(r.count, 2);
});

test('per-line sums', () => {
  const r = scanString('a1b2\n345\nno digits\n7', { perLine: true });
  assert.deepEqual(r.lines, [3, 12, 0, 7]);
  assert.equal(r.sum, 22);
});

test('per-line edge cases: trailing newline, blank lines, CRLF', () => {
  assert.deepEqual(scanString('1\n', { perLine: true }).lines, [1]);
  assert.deepEqual(scanString('1\n\n', { perLine: true }).lines, [1, 0]);
  assert.deepEqual(scanString('\n', { perLine: true }).lines, [0]);
  assert.deepEqual(scanString('12\r\n34\r\n', { perLine: true }).lines, [3, 7]);
  assert.deepEqual(scanString('no newline 9', { perLine: true }).lines, [9]);
});

test('histogram matches naive on random data', () => {
  const text = randomText(200_000);
  const fast = scanString(text);
  assert.deepEqual(fast, naiveDigitSumLoop(text));
  assert.deepEqual(fast, naiveDigitSumRegex(text));
});

test('per-line matches naive on random data', () => {
  const text = randomText(50_000, 7);
  assert.deepEqual(scanString(text, { perLine: true }).lines, naivePerLine(text));
});

test('chunk boundaries do not change the result', () => {
  const text = randomText(10_000, 99);
  const buffer = Buffer.from(text, 'utf8');
  const whole = scanBuffer(buffer, { perLine: true });
  for (const chunkSize of [1, 2, 3, 7, 64, 999]) {
    const scanner = new DigitSumScanner({ perLine: true });
    for (let i = 0; i < buffer.length; i += chunkSize) {
      scanner.push(buffer.subarray(i, i + chunkSize));
    }
    assert.deepEqual(scanner.finish(), whole, `chunk size ${chunkSize}`);
  }
});

test('scanStream over a readable', async () => {
  const stream = Readable.from([Buffer.from('ab12'), Buffer.from('3\n4'), Buffer.from('5')]);
  const r = await scanStream(stream, { perLine: true });
  assert.equal(r.sum, 15);
  assert.deepEqual(r.lines, [6, 9]);
});

test('push after finish throws', () => {
  const scanner = new DigitSumScanner();
  scanner.push(Buffer.from('1'));
  scanner.finish();
  assert.throws(() => scanner.push(Buffer.from('2')), /after finish/);
});

test('CLI: stdin, plain sum', async () => {
  const { code, stdout } = await runCli([], 'a1b2c3');
  assert.equal(code, 0);
  assert.equal(stdout.trim(), '6');
});

test('CLI: --count and --histogram', async () => {
  const { code, stdout } = await runCli(['--count', '--histogram'], '112233');
  assert.equal(code, 0);
  assert.match(stdout, /sum: 12/);
  assert.match(stdout, /count: 6/);
  assert.match(stdout, /histogram: 0:0 1:2 2:2 3:2 4:0/);
});

test('CLI: --per-line', async () => {
  const { code, stdout } = await runCli(['--per-line'], '12\n34\n');
  assert.equal(code, 0);
  assert.deepEqual(stdout.trim().split('\n'), ['3', '7']);
});

test('CLI: --json', async () => {
  const { code, stdout } = await runCli(
    ['--json', '--count', '--histogram', '--per-line'],
    '12\n3',
  );
  assert.equal(code, 0);
  const obj = JSON.parse(stdout);
  assert.equal(obj.sum, 6);
  assert.equal(obj.count, 3);
  assert.deepEqual(obj.lines, [3, 3]);
  assert.equal(obj.histogram[1], 1);
});

test('CLI: file input and tiny chunk size', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'digit-sum-'));
  const file = join(dir, 'input.txt');
  await writeFile(file, 'x'.repeat(1000) + '9876543210' + 'y'.repeat(1000));
  const { code, stdout } = await runCli(['--chunk-size', '3', file]);
  assert.equal(code, 0);
  assert.equal(stdout.trim(), '45');
});

test('CLI: missing file exits 2', async () => {
  const { code, stderr } = await runCli(['/nonexistent/definitely-not-here.txt']);
  assert.equal(code, 2);
  assert.match(stderr, /definitely-not-here/);
});

test('CLI: unknown option exits 2', async () => {
  const { code, stderr } = await runCli(['--bogus'], '');
  assert.equal(code, 2);
  assert.match(stderr, /unknown option/);
});
