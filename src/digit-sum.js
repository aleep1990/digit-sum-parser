// Fast streaming digit-sum scanner.
//
// The scanner works directly on raw bytes (Buffer / Uint8Array). It never
// decodes the input to a string: a byte is a decimal digit exactly when it
// lies in the ASCII range 0x30-0x39 ('0'-'9'), so one subtraction and one
// unsigned comparison classify every byte. Every other byte — letters,
// punctuation, whitespace, and every byte of a multi-byte UTF-8 sequence —
// is ignored. That also means non-ASCII digits (Arabic-Indic, Devanagari,
// fullwidth, ...) are NOT counted; only ASCII 0-9 are.
//
// Memory use is constant regardless of input size (the optional per-line
// mode keeps one number per line, which is the output itself).

const ZERO = 48; // '0'
const NEWLINE = 10; // '\n'

export class DigitSumScanner {
  /**
   * @param {{ perLine?: boolean }} [options]
   *   perLine: also collect the digit sum of each line (lines are split on
   *   '\n'; a trailing '\r' is just a non-digit byte and is ignored).
   */
  constructor(options = {}) {
    this.perLine = Boolean(options.perLine);
    this.sum = 0;
    this.count = 0;
    this.histogram = new Array(10).fill(0);
    this.lines = this.perLine ? [] : null;
    this._lineSum = 0;
    this._lineHasBytes = false;
    this._finished = false;
  }

  /**
   * Feed one chunk of input. Chunks may split the input anywhere —
   * including in the middle of a line — the result is the same as
   * scanning the whole input at once.
   * @param {Buffer|Uint8Array} chunk
   */
  push(chunk) {
    if (this._finished) throw new Error('push() after finish()');
    if (!Buffer.isBuffer(chunk) && !(chunk instanceof Uint8Array)) {
      throw new TypeError('chunk must be a Buffer or Uint8Array');
    }
    const hist = this.histogram;
    let sum = this.sum;
    let count = this.count;

    if (this.perLine) {
      let lineSum = this._lineSum;
      let lineHasBytes = this._lineHasBytes;
      for (let i = 0; i < chunk.length; i++) {
        const b = chunk[i];
        const d = b - ZERO;
        if (d >= 0 && d <= 9) {
          sum += d;
          count += 1;
          hist[d] += 1;
          lineSum += d;
          lineHasBytes = true;
        } else if (b === NEWLINE) {
          this.lines.push(lineSum);
          lineSum = 0;
          lineHasBytes = false;
        } else {
          lineHasBytes = true;
        }
      }
      this._lineSum = lineSum;
      this._lineHasBytes = lineHasBytes;
    } else {
      for (let i = 0; i < chunk.length; i++) {
        const d = chunk[i] - ZERO;
        // (d >>> 0) turns negative values into huge unsigned ones, so a
        // single comparison covers both bounds.
        if ((d >>> 0) < 10) {
          sum += d;
          count += 1;
          hist[d] += 1;
        }
      }
    }

    this.sum = sum;
    this.count = count;
    return this;
  }

  /**
   * Finish scanning and return the result:
   *   { sum, count, histogram } plus { lines } in per-line mode.
   * In per-line mode a final line without a trailing newline is included
   * if it contained at least one byte; completely empty input yields no
   * lines.
   */
  finish() {
    if (!this._finished) {
      this._finished = true;
      if (this.perLine && this._lineHasBytes) {
        this.lines.push(this._lineSum);
        this._lineSum = 0;
        this._lineHasBytes = false;
      }
    }
    const result = {
      sum: this.sum,
      count: this.count,
      histogram: this.histogram.slice(),
    };
    if (this.perLine) result.lines = this.lines.slice();
    return result;
  }
}

/** Scan a whole Buffer/Uint8Array in one call. */
export function scanBuffer(buffer, options = {}) {
  return new DigitSumScanner(options).push(buffer).finish();
}

/** Scan a string (encoded as UTF-8 first; only ASCII digits count). */
export function scanString(text, options = {}) {
  return scanBuffer(Buffer.from(text, 'utf8'), options);
}

/**
 * Scan a readable stream (file, stdin, network, ...) chunk by chunk.
 * The stream is consumed as bytes; set its chunk size via the stream's
 * own highWaterMark if you need a specific one.
 */
export async function scanStream(stream, options = {}) {
  const scanner = new DigitSumScanner(options);
  for await (const chunk of stream) {
    scanner.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return scanner.finish();
}
