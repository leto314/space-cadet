// Runs every tests/*.test.js file and prints a plain ASCII report
// (no special characters, readable in any terminal), ending with a summary:
//   ALL 25 TESTS PASSED
//   23 TESTS PASSED, 2 TESTS FAILED   (followed by the failed tests and why)
//
// Usage: node tests/run.js                 all the tests (or: npm test)
//        node tests/run.js environment     only tests/environment.test.js
//        node tests/run.js generation      only tests/generation.test.js
// Exit code: 0 if everything passed, 1 otherwise.
//
// The files run side by side (one process each), their results are printed
// file by file once all are done. The game's code imports three.js as
// 'three': run.js starts itself again with platform/node.js, which finds it
// (as the browser's import map does); the test files inherit it.

import { run } from 'node:test';
import { readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// (As a file URL: on Windows a plain path starting with "C:" is refused by --import.)
const hook = new URL('../platform/node.js', import.meta.url).href;
if (!process.execArgv.includes(hook)) {
  const again = spawnSync(process.execPath, [...process.execArgv, '--import', hook, ...process.argv.slice(1)], { stdio: 'inherit' });
  process.exit(again.status ?? 1);
}

const testsDir = fileURLToPath(new URL('.', import.meta.url));
const only = process.argv[2];
const files = readdirSync(testsDir)
  .filter((f) => f.endsWith('.test.js') && (!only || f.startsWith(only)))
  .sort()
  .map((f) => join(testsDir, f));
if (files.length === 0) {
  console.log(`No test file matches "${only}". Try: environment, game, generation, platform or progression`);
  process.exit(1);
}

// Keeps only printable ASCII, so no terminal shows garbage.
const ascii = (text) => String(text).replace(/[^\x20-\x7e\n]/g, '?');

// First useful line of an error, e.g. "seed 12: island only 200px wide".
function describe(error) {
  const cause = error?.cause ?? error;
  const message = ascii(cause?.message ?? cause ?? 'unknown error');
  const lines = message.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
  // "The expression evaluated to a falsy value:" is followed by the expression itself.
  let line = lines[0] ?? 'unknown error';
  if (line.endsWith(':') && lines[1]) line = `${line} ${lines[1]}`;
  return line.length > 200 ? `${line.slice(0, 197)}...` : line;
}

const passed = [];
const failed = [];
// What each file printed, shown file by file at the end (they run side by side).
const report = new Map(files.map((f) => [basename(f), []]));
// What each test file printed on stderr: when a whole file fails (for example a
// syntax error or a missing import), the reason is only there.
const stderr = new Map();

console.log(`Running ${files.length} test file${files.length > 1 ? 's' : ''} side by side...`);
const stream = run({ files, concurrency: true });
for await (const event of stream) {
  const { type, data } = event;
  if (type === 'test:stderr' && data.file) stderr.set(data.file, (stderr.get(data.file) ?? '') + data.message);
  if (type !== 'test:pass' && type !== 'test:fail') continue;
  // Count real tests only (not the suites or files around them).
  if (data.details?.type === 'suite') continue;
  const file = data.file ? basename(data.file) : '?';
  if (!report.has(file)) report.set(file, []);
  const lines = report.get(file);
  const name = ascii(data.name);
  if (type === 'test:pass') {
    passed.push(name);
    lines.push(`  PASS  ${name}`);
  } else {
    let reason = describe(data.details?.error);
    if (reason === 'test failed' && stderr.has(data.file)) {
      const line = ascii(stderr.get(data.file)).split('\n').map((l) => l.trim()).find((l) => /error/i.test(l));
      if (line) reason = line.length > 200 ? `${line.slice(0, 197)}...` : line;
    }
    failed.push({ file, name, reason });
    lines.push(`  FAIL  ${name}`, `        -> ${reason}`);
  }
}
for (const [file, lines] of report) {
  if (!lines.length) continue;
  console.log(`\n[${file}]`);
  for (const line of lines) console.log(line);
}

const total = passed.length + failed.length;
console.log('\n' + '='.repeat(60));
if (total === 0) {
  console.log('NO TESTS FOUND');
  process.exitCode = 1;
} else if (failed.length === 0) {
  console.log(`ALL ${total} TESTS PASSED`);
} else {
  console.log(`${passed.length} TESTS PASSED, ${failed.length} TESTS FAILED`);
  console.log('\nFailed tests:');
  for (const f of failed) console.log(`  - [${f.file}] ${f.name}\n      ${f.reason}`);
  process.exitCode = 1;
}
console.log('='.repeat(60));
