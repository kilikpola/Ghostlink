/**
 * A6 (docs/ROADMAP.md): self-destruct is a request the other app carries out.
 * The recipient's own app arms the timer (index.html, "Arm the sender's expiry
 * on this copy too"), so a modified app — or a screenshot — keeps the message.
 * Every place that offers the feature says so, and nothing claims features
 * that do not exist.
 *
 * Run with: node test/self-destruct-claims.test.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

let failures = 0;
const tests = [];
function test(name, fn) { tests.push([name, fn]); }

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');

const OLD_TIP = /multi-device sync are built-in/;

test('onboarding no longer claims multi-device sync is built in', () => {
  assert.ok(!OLD_TIP.test(html));
  assert.ok(OLD_TIP.test('Self-destructing messages and multi-device sync are built-in for maximum stealth.'),
    'control: pattern matches the old tip');
  assert.ok(/"Multi-device sync via P2P"/.test(html), 'it is still listed as planned');
});

test('the receiving app really is what deletes it (the premise of the copy)', () => {
  assert.ok(/Arm the sender's expiry on this copy too/.test(html));
  assert.ok(/if \(block\.meta\?\.selfDestruct\) \{\s*scheduleSelfDestruct\(block\.hash, block\.meta\.selfDestruct, block\.ts\);/.test(html));
});

test('composer: with a timer set, the limit is stated next to the field', () => {
  assert.ok(/selfDestruct > 0 && html`<div id="self-destruct-note"/.test(html), 'caption shown while a timer is set');
  assert.ok(/a modified app or a screenshot can keep it/.test(html));
  assert.ok(/aria-describedby=\$\{selfDestruct > 0 \? "self-destruct-note" : undefined\}/.test(html),
    'the message field is described by the caption');
});

test('onboarding tip states the limit', () => {
  assert.ok(/tip: "Self-destruct deletes a message from both devices after a timer[^"]*can keep a copy/.test(html));
});

test('README states the limit', () => {
  assert.ok(/Self-destruct messages \(30s \/ 60s \/ 5min\)[^\n]*modified app or a screenshot can keep a copy/.test(readme));
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); }
  }
  console.log(failures ? `\n${failures} failed` : '\nall passed');
  process.exit(failures ? 1 : 0);
})();
