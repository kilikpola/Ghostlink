/**
 * B1 (docs/ROADMAP.md): opt-in confirmations before a voice note or file is
 * sent. Run with: node test/send-confirm.test.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

let failures = 0;
const tests = [];
function test(name, fn) { tests.push([name, fn]); }

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const entry = fs.readFileSync(path.join(__dirname, '..', 'index-entry.js'), 'utf8');

let SC = null;
try { require('../src/messaging/send-confirm.js'); SC = globalThis.GhostLink.SendConfirm; } catch (e) { /* first test */ }

test('module loads; both confirmations off by default', () => {
  assert.ok(SC, 'src/messaging/send-confirm.js must define GhostLink.SendConfirm');
  assert.deepStrictEqual({ ...SC.DEFAULTS }, { confirmVoice: false, confirmFiles: false });
});

test('needsConfirm: each switch covers its own kind, exactly true only', () => {
  assert.strictEqual(SC.needsConfirm('voice', { confirmVoice: true }), true);
  assert.strictEqual(SC.needsConfirm('file', { confirmFiles: true }), true);
  assert.strictEqual(SC.needsConfirm('voice', { confirmFiles: true }), false);
  assert.strictEqual(SC.needsConfirm('file', { confirmVoice: true }), false);
  for (const v of [false, 1, 'true', undefined]) assert.strictEqual(SC.needsConfirm('voice', { confirmVoice: v }), false);
  assert.strictEqual(SC.needsConfirm('toString', { toString: true }), false, 'unknown kind');
  assert.strictEqual(SC.needsConfirm('voice', null), false);
});

test('resolve: only an explicit "send" sends (Esc / Cancel / stale value do not)', () => {
  assert.strictEqual(SC.resolve('send'), true);
  for (const v of ['', 'cancel', undefined, null, 'SEND']) assert.strictEqual(SC.resolve(v), false, String(v));
});

test('describe: says what and to whom', () => {
  assert.deepStrictEqual(SC.describe({ kind: 'voice', duration: 12, peerName: 'Ana' }),
    { title: 'Send voice message?', detail: '12 s to Ana' });
  assert.deepStrictEqual(SC.describe({ kind: 'file', files: [{ name: 'a.pdf', size: 2048 }], peerName: 'Ana' }),
    { title: 'Send file?', detail: 'a.pdf · 2.0 KB to Ana' });
  assert.deepStrictEqual(SC.describe({ kind: 'file', files: [{ name: 'a', size: 1048576 }, { name: 'b', size: 1048576 }] }),
    { title: 'Send 2 files?', detail: '2.0 MB in total' });
});

test('bundle includes the module', () => {
  assert.ok(entry.includes("import './src/messaging/send-confirm.js';"));
});

test('index.html: file picker and drop go through the confirmation step', () => {
  assert.ok(/onChange=\$\{\(e\) => \{if \(e\.target\.files\?\.length\) \{requestFileSend\(Array\.from\(e\.target\.files\)\);/.test(html), 'file input');
  assert.ok(/if \(f\?\.length\) requestFileSend\(Array\.from\(f\)\);/.test(html), 'drop');
  const direct = html.match(/forEach\(\(file\) => sendFile\(file\.name, file\.size, file\)\)/g) || [];
  assert.deepStrictEqual(direct, [], 'no direct send from the drop handler');
});

test('index.html: a finished recording goes through the confirmation step', () => {
  const onstop = html.slice(html.indexOf('recorder.onstop = async () => {'), html.indexOf('recorder.start(100);'));
  assert.ok(onstop.includes('queueOrSend({ kind: \'voice\''), 'recording is queued, not sent inline');
  assert.ok(!onstop.includes('conn.sendMessage('), 'no direct send inside onstop');
});

test('index.html: native modal dialog, named, form buttons, returnValue reset', () => {
  assert.ok(/<dialog ref=\$\{attachSendConfirm\} aria-labelledby="send-confirm-title"/.test(html));
  assert.ok(/<form method="dialog"/.test(html));
  assert.ok(/<button value="cancel"/.test(html) && /<button value="send"/.test(html));
  assert.ok(/dlg\.showModal\(\);\s*\/\/[^\n]*\n[^\n]*\n\s*dlg\.querySelector\('button\[value="send"\]'\)\?\.focus\(\);/.test(html),
    'Send is focused right after showModal (verified in Electron: lowercase autofocus is dropped by React)');
  assert.ok(/\.showModal\(\)/.test(html), 'opened with showModal()');
  assert.ok(/dlg\.returnValue = '';/.test(html), 'returnValue reset after reading');
  assert.ok(!/<dialog[^>]*role="dialog"/.test(html) && !/<dialog[^>]*aria-modal/.test(html), 'no redundant ARIA');
});

test('index.html: settings switches exist', () => {
  assert.ok(/\{ label: "Confirm Voice Messages", key: "confirmVoice"/.test(html));
  assert.ok(/\{ label: "Confirm Files", key: "confirmFiles"/.test(html));
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); }
  }
  console.log(failures ? `\n${failures} failed` : '\nall passed');
  process.exit(failures ? 1 : 0);
})();
