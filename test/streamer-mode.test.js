/**
 * B7 (docs/ROADMAP.md): Streamer Mode hides everything on screen that
 * identifies you or restores your identity.
 * Run with: node test/streamer-mode.test.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

let failures = 0;
const tests = [];
function test(name, fn) { tests.push([name, fn]); }

const html = fs.readFileSync(process.env.GL_INDEX || path.join(__dirname, '..', 'index.html'), 'utf8');

test('setting exists, off by default, with a switch and a header indicator', () => {
  assert.ok(/streamerMode: false,/.test(html), 'default off');
  assert.ok(/const hideSensitive = settings\.streamerMode === true;/.test(html));
  assert.ok(/\{ label: "Streamer Mode", key: "streamerMode"/.test(html), 'Preferences switch');
  assert.ok(/\$\{hideSensitive && html`<button onClick=\$\{\(\) => setSettings\(\(s\) => \(\{ \.\.\.s, streamerMode: false \}\)\)\}/.test(html), 'header pill turns it off');
});

// Every place one of these values is drawn must sit behind hideSensitive.
const GATED = [
  ['fingerprint (list header)', /\$\{identity \? hideSensitive \? STREAMER_HIDDEN : `\$\{identity\.fingerprint\.slice\(0, 12\)\}\.\.\.` : ""\}/],
  ['fingerprint (peers header)', /\$\{identity \? hideSensitive \? STREAMER_HIDDEN : `\$\{identity\.fingerprint\.slice\(0, 8\)\}\.\.\.` : ""\}/],
  ['fingerprint (sidebar, settings)', /\$\{hideSensitive \? STREAMER_HIDDEN : identity\?\.fingerprint \|\| "\.\.\."\}/],
  ['fingerprint (identity page)', /Fingerprint<span className="gls-sub gls-mono">\$\{hideSensitive \? STREAMER_HIDDEN : identity\?\.fingerprint\}/],
  ['fingerprint (settings header card)', /\$\{hideSensitive \? STREAMER_HIDDEN : identity\?\.fingerprint \? `FP \$\{identity\.fingerprint\}` : ''\}/],
  ['invite code', /\$\{hideSensitive \? STREAMER_HIDDEN : inviteCode\}/],
  ['invite QR', /\$\{hideSensitive \? streamerNotice\('Your invite QR code'\) : qrSvgMarkup \?/],
  ['Ghost Address', /\$\{hideSensitive \? STREAMER_HIDDEN : ghostAddress\}/],
  ['NodeID', /NodeID \$\{hideSensitive \? STREAMER_HIDDEN : `\$\{meshNodeId\.slice\(0, 24\)\}…`\}/],
  ['recovery phrase at setup', /\$\{hideSensitive \? streamerNotice\('Your recovery phrase'\) : \(pendingSeed \|\| \[\]\)\.map/],
  ['recovery phrase in Recovery', /\$\{hideSensitive \? streamerNotice\('Your recovery phrase'\) : \(seedPhrase \|\| \[\]\)\.map/],
  ['recovery fragments', /\$\{hideSensitive \? streamerNotice\('Your recovery fragments'\) : shamirFragments\.map/],
  ['public key', /Public key<span className="gls-sub gls-mono"[^>]*>\$\{hideSensitive \? STREAMER_HIDDEN : `\$\{identity\?\.publicKeyHex\?\.slice\(0, 48\)\}\.\.\.`\}/],
  ['Ghost Address in restore confirmation', /\$\{hideSensitive \? STREAMER_HIDDEN : restorePending\.ghostAddress\}/],
];
for (const [what, re] of GATED) {
  test(`gated: ${what}`, () => assert.ok(re.test(html)));
}

test('no ungated render of these values remains', () => {
  // Template expressions that draw the value directly, without the gate.
  const raw = [
    /\$\{identity\?\.fingerprint\b/g, /\$\{identity\.fingerprint\b/g, /\$\{inviteCode\}/g, /\$\{ghostAddress\}/g,
    /NodeID \$\{meshNodeId/g, /\$\{\(seedPhrase \|\| \[\]\)\.map/g, /\$\{\(pendingSeed \|\| \[\]\)\.map/g,
    /\$\{shamirFragments\.map/g, /\$\{restorePending\.ghostAddress\}/g, /PUB: \$\{identity/g,
  ];
  // Remove the gated forms first; whatever still matches is drawn ungated.
  const rest = GATED.reduce((src, [, re]) => src.replace(new RegExp(re.source, 'g'), ''), html);
  const left = raw.flatMap((re) => rest.match(re) || []);
  assert.deepStrictEqual(left, []);
});

test('control: the leftover scan catches an ungated render', () => {
  assert.ok(/\$\{ghostAddress\}/.test('<span>${ghostAddress}</span>'));
});

test('typing a phrase or fragment is masked on screen', () => {
  const masked = html.match(/WebkitTextSecurity: hideSensitive \? "disc" : "none"/g) || [];
  assert.strictEqual(masked.length, 3, 'restore phrase, verify words, fragment inputs');
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message.split('\n').slice(0, 4).join('\n       ')); }
  }
  console.log(failures ? `\n${failures} failed` : '\nall passed');
  process.exit(failures ? 1 : 0);
})();
