#!/usr/bin/env node
/* Zero-dependency test harness. Loads the engine core (plain browser scripts)
   into a vm sandbox, then runs the suites. Usage: node test/run-tests.js [--full] */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const sandbox = { console };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const ENGINE_FILES = ['globals.js', 'zobrist.js', 'board.js', 'movegen.js', 'notation.js', 'evaluate.js', 'search.js', 'game.js'];
for (const f of ENGINE_FILES) {
  const file = path.join(__dirname, '..', 'js', f);
  if (!fs.existsSync(file)) continue; // allow running mid-build
  vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: f });
}

const GM = sandbox.GM;
const FULL = process.argv.includes('--full');

let pass = 0, fail = 0;
const failures = [];
function assertEq(actual, expected, label) {
  if (actual === expected) { pass++; return; }
  fail++;
  failures.push(`${label}: expected ${expected}, got ${actual}`);
}
function assert(cond, label) { assertEq(!!cond, true, label); }

const TESTS = [];
function test(name, fn) { TESTS.push({ name, fn }); }

// Expose the suite API in this module scope and load suites.
global.GM = GM;
global.assertEq = assertEq;
global.assert = assert;
global.test = test;
global.FULL = FULL;

require('./perft.test.js');
require('./rules.test.js');

for (const t of TESTS) {
  const start = Date.now();
  const before = fail;
  try {
    t.fn();
  } catch (e) {
    fail++;
    failures.push(`${t.name}: threw ${e.stack || e}`);
  }
  const status = fail > before ? 'FAIL' : 'ok';
  console.log(`${status.padEnd(4)} ${t.name} (${Date.now() - start}ms)`);
}

console.log(`\n${pass} passed, ${fail} failed${FULL ? ' (full suite)' : ''}`);
for (const f of failures) console.log('  ✗ ' + f);
process.exit(fail ? 1 : 0);
