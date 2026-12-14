// Straightforward string-based implementations, kept as a correctness
// reference and as the baseline in benchmark.js. These decode the whole
// input to a string first, so memory grows with input size.

/** Regex version: collect every digit character, then add them up. */
export function naiveDigitSumRegex(text) {
  const digits = text.match(/[0-9]/g) ?? [];
  let sum = 0;
  const histogram = new Array(10).fill(0);
  for (const ch of digits) {
    const d = ch.charCodeAt(0) - 48;
    sum += d;
    histogram[d] += 1;
  }
  return { sum, count: digits.length, histogram };
}

/** Character-loop version: walk the string one character at a time. */
export function naiveDigitSumLoop(text) {
  let sum = 0;
  let count = 0;
  const histogram = new Array(10).fill(0);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      const d = code - 48;
      sum += d;
      count += 1;
      histogram[d] += 1;
    }
  }
  return { sum, count, histogram };
}

/** Per-line digit sums, the obvious split-and-map way. */
export function naivePerLine(text) {
  if (text === '') return [];
  const parts = text.split('\n');
  // A trailing newline terminates the last line instead of starting a
  // new empty one.
  if (parts[parts.length - 1] === '') parts.pop();
  return parts.map((line) => naiveDigitSumLoop(line).sum);
}
