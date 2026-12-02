/**
 * A4 (docs/ROADMAP.md): opt-in read receipts and "read on interact".
 * Run with: node test/read-receipts.test.js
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

let RR = null;
let GM = null;
try {
  require('../src/messaging/read-receipts.js'); RR = globalThis.GhostLink.ReadReceipts;
  require('../src/privacy/ghost-mode.js'); GM = globalThis.GhostLink.GhostMode;
} catch (e) { /* first test */ }

const convo = [
  { hash: 'm1' }, { hash: 'm2' },
  { hash: 'l1', isReceived: true, remoteHash: 'r1' },
  { hash: 'm3' },
  { hash: 'l2', isReceived: true, remoteHash: 'r2' },
];

test('modules load', () => assert.ok(RR && GM));

test('newestReadable: the newest received message, by the sender\'s hash', () => {
  assert.strictEqual(RR.newestReadable(convo), 'r2');
  assert.strictEqual(RR.newestReadable([{ hash: 'm1' }]), null, 'nothing received');
  assert.strictEqual(RR.newestReadable([{ isReceived: true, remoteHash: 'x', destroyed: true }]), null, 'self-destructed is not acknowledged');
});

test('applyReceipt: marks our messages up to the hash, not later ones, not theirs', () => {
  const out = RR.applyReceipt(convo, 'm2', 1000);
  assert.deepStrictEqual(out.map((b) => b.readAt), [1000, 1000, undefined, undefined, undefined]);
});

test('applyReceipt: unknown, their-own or repeated hashes change nothing', () => {
  assert.strictEqual(RR.applyReceipt(convo, 'nope', 1), convo);
  assert.strictEqual(RR.applyReceipt(convo, 'l1', 1), convo, 'a hash of a received message is not ours');
  const once = RR.applyReceipt(convo, 'm3', 5);
  assert.strictEqual(RR.applyReceipt(once, 'm3', 9), once, 'second receipt keeps the first time');
  assert.strictEqual(once[0].readAt, 5);
});

test('policy: read frames need the switch, Ghost Mode stops them, bypass passes', () => {
  const f = { type: 'read', sealed: 'S' };
  assert.strictEqual(GM.allowOutbound(f, 'messages', { sendReadReceipts: false }), false, 'off by default');
  assert.strictEqual(GM.allowOutbound(f, 'messages', { sendReadReceipts: true }), true);
  assert.strictEqual(GM.allowOutbound(f, 'messages', { sendReadReceipts: true, ghostMode: true }), false);
  assert.strictEqual(GM.allowOutbound(GM.bypass({ type: 'read', sealed: 'S' }), 'messages', { ghostMode: true }), true, 'read on interact');
});

test('bundle includes the module', () => assert.ok(entry.includes("import './src/messaging/read-receipts.js';")));

test('index.html: settings default off, with switches', () => {
  assert.ok(/sendReadReceipts: false,/.test(html) && /readOnInteract: false,/.test(html));
  assert.ok(/\{ label: "Send Read Receipts", key: "sendReadReceipts"/.test(html));
  assert.ok(/\{ label: "Read on Interact", key: "readOnInteract"/.test(html));
});

test('index.html: the read frame is sealed and goes through the connector', () => {
  assert.ok(/const frame = \{ type: 'read', sealed: await sealPayload\(\{ type: 'read', upTo \}, pub\) \};/.test(html));
  assert.ok(/if \(deliberate\) window\.GhostLink\.GhostMode\.bypass\(frame\);/.test(html));
  assert.ok(/if \(conn\.sendMessage\(peerId, frame\)\) lastReadSentRef\.current\[convoKey\] = upTo;/.test(html));
});

test('index.html: sent when a chat is looked at, and on interact when that is on', () => {
  assert.ok(/sendReadUpTo\(peerKeyFor\(activeConvo\), activeConvo, false\)/.test(html), 'viewing');
  assert.ok(/if \(settingsRef\.current\.readOnInteract === true\) sendReadUpTo\(peerId, convoKey, true\);/.test(html), 'after a send');
  assert.ok(/if \(settingsRef\.current\.readOnInteract === true\) sendReadUpTo\(peerId, activeConvo, true\);/.test(html), 'after a reaction');
});

test('index.html: receipts are unsealed and applied; unsealed ones refused', () => {
  assert.ok(/if \(msg\.type === 'read'\) \{/.test(html));
  assert.ok(/ReadReceipts\.applyReceipt\(prev\[rk\] \|\| \[\], upTo, Date\.now\(\)\)/.test(html));
  assert.ok(/if \(!msg\.sealed\) return;/.test(html));
});

test('index.html: a read mark in the bubble and in Message Details', () => {
  assert.ok(/typeof msg\.readAt === 'number' && html`<span/.test(html));
  const md = fs.readFileSync(path.join(__dirname, '..', 'src', 'messaging', 'message-details.js'), 'utf8');
  assert.ok(/label: 'Read', value: fmt\(block\.readAt\)/.test(md));
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); }
  }
  console.log(failures ? `\n${failures} failed` : '\nall passed');
  process.exit(failures ? 1 : 0);
})();
