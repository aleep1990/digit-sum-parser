#!/usr/bin/env node
// digit-sum-parser CLI: sum the decimal digits in files or stdin.
//
// Only ASCII digits 0-9 count; every other byte is ignored. Input is
// streamed in chunks, so arbitrarily large files use constant memory.

import { createReadStream } from 'node:fs';
import { scanStream } from './digit-sum.js';

const USAGE = `Usage: digit-sum-parser [options] [file ...]

Sum the decimal digits (ASCII 0-9) in each file, or in stdin when no
file is given (use - for stdin explicitly). Non-digit bytes are ignored.
Input is streamed, so large files use constant memory.

Options:
  --per-line          print the digit sum of each line instead of the total
  --count             also print how many digits were found
  --histogram         also print how many times each digit 0-9 occurred
  --json              print results as JSON
  --chunk-size <n>    read input in chunks of n bytes (default 65536)
  -h, --help          show this help

Exit codes: 0 success, 2 usage or file error.`;

function parseArgs(argv) {
  const opts = {
    perLine: false,
    count: false,
    histogram: false,
    json: false,
    chunkSize: 65536,
    files: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '--per-line':
        opts.perLine = true;
        break;
      case '--count':
        opts.count = true;
        break;
      case '--histogram':
        opts.histogram = true;
        break;
      case '--json':
        opts.json = true;
        break;
      case '--chunk-size': {
        const value = Number(argv[++i]);
        if (!Number.isInteger(value) || value <= 0) {
          throw new Error('--chunk-size needs a positive integer');
        }
        opts.chunkSize = value;
        break;
      }
      case '-h':
      case '--help':
        opts.help = true;
        break;
      case '-':
        opts.files.push('-');
        break;
      default:
        if (arg.startsWith('-')) throw new Error(`unknown option: ${arg}`);
        opts.files.push(arg);
    }
  }
  return opts;
}

function formatText(name, result, opts, showName) {
  const lines = [];
  if (showName) lines.push(`${name}:`);
  if (opts.perLine) {
    for (const lineSum of result.lines) lines.push(String(lineSum));
  }
  if (!opts.perLine || opts.count || opts.histogram) {
    if (opts.count || opts.histogram) {
      lines.push(`sum: ${result.sum}`);
    } else if (!opts.perLine) {
      lines.push(String(result.sum));
    }
    if (opts.count) lines.push(`count: ${result.count}`);
    if (opts.histogram) {
      const parts = result.histogram.map((n, d) => `${d}:${n}`);
      lines.push(`histogram: ${parts.join(' ')}`);
    }
  }
  return lines.join('\n');
}

function formatJson(name, result, opts, includeName) {
  const obj = {};
  if (includeName) obj.file = name;
  obj.sum = result.sum;
  if (opts.count) obj.count = result.count;
  if (opts.histogram) obj.histogram = result.histogram;
  if (opts.perLine) obj.lines = result.lines;
  return obj;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`digit-sum-parser: ${err.message}\n\n${USAGE}`);
    process.exitCode = 2;
    return;
  }
  if (opts.help) {
    console.log(USAGE);
    return;
  }

  const files = opts.files.length > 0 ? opts.files : ['-'];
  const results = [];
  for (const file of files) {
    const stream =
      file === '-'
        ? process.stdin
        : createReadStream(file, { highWaterMark: opts.chunkSize });
    try {
      const result = await scanStream(stream, { perLine: opts.perLine });
      results.push({ file, result });
    } catch (err) {
      console.error(`digit-sum-parser: ${file}: ${err.message}`);
      process.exitCode = 2;
      return;
    }
  }

  if (opts.json) {
    const objs = results.map(({ file, result }) =>
      formatJson(file, result, opts, files.length > 1),
    );
    console.log(JSON.stringify(files.length > 1 ? objs : objs[0], null, 2));
  } else {
    const blocks = results.map(({ file, result }) =>
      formatText(file, result, opts, files.length > 1),
    );
    console.log(blocks.join('\n'));
  }
}

main();
