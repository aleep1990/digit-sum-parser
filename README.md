# digit-sum-parser

A fast streaming digit-sum parser for Node 22+ (standard library only,
zero dependencies). It sums the decimal digits in files or stdin —
optionally per line, with a digit count and a 0-9 histogram — while
streaming the input in chunks, so arbitrarily large inputs use
constant memory.

Only ASCII digits `0`-`9` count. Every other byte is ignored: letters,
punctuation, whitespace, and every byte of a multi-byte UTF-8 sequence.
Non-ASCII digits (Arabic-Indic, Devanagari, fullwidth, superscripts,
...) are deliberately **not** counted.

## Usage

```console
$ echo 'order #1234, total 56.78' | digit-sum-parser
28

$ echo '112233' | digit-sum-parser --count --histogram
sum: 12
count: 6
histogram: 0:0 1:2 2:2 3:2 4:0 5:0 6:0 7:0 8:0 9:0

$ printf '12\n34\n' | digit-sum-parser --per-line
3
7

$ printf '12\n3' | digit-sum-parser --json --count --per-line
{
  "sum": 6,
  "count": 3,
  "lines": [
    3,
    3
  ]
}
```

Options:

- `--per-line` — print the digit sum of each line (lines split on
  `\n`; a final line without a trailing newline still counts if it has
  any bytes; empty input prints nothing).
- `--count` — also print how many digits were found.
- `--histogram` — also print how many times each digit 0-9 occurred.
- `--json` — print results as JSON (an array when several files are
  given, with a `file` field on each entry).
- `--chunk-size <n>` — read input in chunks of `n` bytes (default
  65536). The result is identical for every chunk size, including 1.

With no file argument (or `-`) input comes from stdin. Exit code is 0
on success and 2 on a usage or file error.

## Library

```js
import { DigitSumScanner, scanBuffer, scanStream, scanString } from 'digit-sum-parser';
import { createReadStream } from 'node:fs';

scanString('a1b2c3');
// { sum: 6, count: 3, histogram: [0, 1, 1, 1, 0, 0, 0, 0, 0, 0] }

await scanStream(createReadStream('big.log'), { perLine: true });
// { sum, count, histogram, lines: [...] }

// Or feed chunks yourself; boundaries may fall anywhere:
const scanner = new DigitSumScanner({ perLine: true });
scanner.push(chunk1).push(chunk2);
const result = scanner.finish();
```

## Design

The scanner works directly on raw bytes (`Buffer` / `Uint8Array`) and
never decodes the input to a string. A byte is a decimal digit exactly
when it lies in the ASCII range `0x30`-`0x39`, so the hot loop is one
subtraction and one unsigned comparison per byte:

```js
const d = chunk[i] - 48;          // 48 is '0'
if ((d >>> 0) < 10) {             // negative d wraps to a huge unsigned
  sum += d; count += 1; histogram[d] += 1;
}
```

No regular expressions, no per-character strings, no allocations in
the loop, and no decoding pass. Streaming keeps memory constant: the
only state is the running sum, count, a 10-entry histogram, and (in
per-line mode) one number per line, which is the output itself.

`src/naive.js` keeps two straightforward string-based implementations
(a regex version and a character loop). They serve as the correctness
reference in the tests and as the baseline in the benchmark.

## Benchmark

`node benchmark.js` generates a deterministic 64 MiB buffer of
log-like text (about a third of the bytes are digits) and times each
implementation over the same bytes, best of 3 runs. The naive versions
start from the raw buffer too, so their UTF-8 decoding cost is
included — that is what a read-file-as-text pipeline would pay.
Measured on a small shared-CPU VM (Node 24), so treat the absolute
numbers as machine-specific:

| method | time | throughput |
| --- | ---: | ---: |
| byte scan (this package) | 559.8 ms | 114.3 MiB/s |
| naive char loop | 716.2 ms | 89.4 MiB/s |
| naive regex match | 1838.1 ms | 34.8 MiB/s |

All three agree on the result (sum 101,795,704 over 22,619,659
digits). The byte scan is about **1.3x** the character loop and
**3.3x** the regex version on this input, and unlike both it streams
in constant memory instead of holding the decoded text (plus, for the
regex version, an array of every digit character).

## Honest limits

- ASCII digits only, by design (see above). If you need Unicode
  decimal digits, decode the text and use a Unicode-aware approach.
- The sum and count are plain JavaScript numbers; they stay exact up
  to 2^53, which no realistic input reaches.
- Per-line mode stores one number per line, so a file with hundreds
  of millions of lines produces a correspondingly large array. The
  plain total/count/histogram mode is constant-memory.
- This is a single-threaded byte loop in JavaScript. It will not beat
  a SIMD or native implementation; the win here is avoiding string
  decoding and allocations, not raw hardware throughput.

## Tests

```console
$ npm test        # node --test, 19 tests
$ npm run benchmark
```

Tests cover empty input, no digits, all digits, mixed text, non-ASCII
digits, per-line edge cases (trailing newline, blank lines, CRLF),
histogram and per-line agreement with the naive implementations on
random data, chunk-boundary invariance down to 1-byte chunks, stream
scanning, and the CLI (stdin, file, `--per-line`, `--count`,
`--histogram`, `--json`, `--chunk-size`, error exit codes).

## License

MIT
