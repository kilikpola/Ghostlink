/**
 * B2 (docs/ROADMAP.md): Message Details shows only recorded facts.
 * Run with: node test/message-details.test.js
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

let MD = null;
try { require('../src/messaging/message-details.js'); MD = globalThis.GhostLink.MessageDetails; } catch (e) { /* first test */ }

const fmt = (ts) => `T${ts}`;
const rows = (block, ctx = {}) => Object.fromEntries(MD.messageDetails(block, { formatTime: fmt, myName: 'me', ...ctx }).map((r) => [r.label, r.value]));

test('module loads', () => { assert.ok(MD, 'src/messaging/message-details.js must define GhostLink.MessageDetails'); });

test('sent direct: time to the second via formatter, route, cipher, UTF-8 size', () => {
  const r = rows({ sender: 'me', ts: 5, type: 'text', content: 'héllo', sentVia: 'direct' });
  assert.strictEqual(r.Sent, 'T5');
  assert.strictEqual(r['Sent by'], 'Direct connection (WebRTC data channel)');
  assert.match(r['Sealed with'], /ECDH P-256 \(one-time key\) \+ AES-256-GCM/);
  assert.strictEqual(r.Size, '6 bytes', 'é is two bytes in UTF-8');
  assert.ok(!('Mailbox host' in r));
});

test('sent to mailbox: host shown, delivery state in plain words', () => {
  const r = rows({ sender: 'me', ts: 1, type: 'text', content: 'x', sentVia: 'mailbox', mailboxHost: 'ab12', deliveryState: 'delivered' },
    { describeDelivery: (st) => ({ delivered: 'APP WORDING' })[st] });
  assert.strictEqual(r['Sent by'], 'Mailbox: held for the recipient while they were offline');
  assert.strictEqual(r['Mailbox host'], 'ab12');
  assert.strictEqual(r.Delivery, 'APP WORDING', 'uses the app\'s own delivery wording');
});

test('failed send says so and gives the reason', () => {
  const r = rows({ sender: 'me', ts: 1, type: 'text', content: 'x', sendFailed: true, sendFailedReason: 'Not sent: offline' });
  assert.strictEqual(r['Sent by'], 'Not sent');
  assert.strictEqual(r.Delivery, 'Not sent: offline');
});

test('received from a mailbox: arrival and sender hash; no send-side rows', () => {
  const r = rows({ sender: 'ana', isReceived: true, ts: 2, type: 'text', content: 'hi', arrival: 'mailbox', remoteHash: 'ff00' });
  assert.strictEqual(r.Received, 'T2');
  assert.strictEqual(r['Arrived by'], 'From a mailbox: sent while you were offline');
  assert.strictEqual(r['Sender’s block hash'], 'ff00');
  assert.ok(!('Sent by' in r) && !('Delivery' in r));
});

test('older messages say "not recorded" instead of guessing', () => {
  assert.strictEqual(rows({ sender: 'me', ts: 1, type: 'text', content: 'x' })['Sent by'], 'Not recorded (older message)');
  assert.strictEqual(rows({ sender: 'ana', isReceived: true, ts: 1, type: 'text', content: 'x' })['Arrived by'], 'Not recorded (older message)');
  assert.strictEqual(rows({ sender: 'me', ts: 1, type: 'text', content: 'x', sentVia: 'carrier-pigeon' })['Sent by'], 'Not recorded (older message)');
});

test('file: size, file hash and file cipher; self-destruct shown', () => {
  const r = rows({ sender: 'me', ts: 1, type: 'file', content: 'a.pdf', sentVia: 'direct', meta: { fileSize: 2048, hash: 'cafe', selfDestruct: 30 } });
  assert.strictEqual(r.Size, '2.0 KB');
  assert.strictEqual(r['File SHA-256'], 'cafe');
  assert.match(r['Sealed with'], /per chunk/);
  assert.strictEqual(r['Self-destruct'], '30 s after sending');
});

test('default formatter includes seconds', () => {
  const v = MD.messageDetails({ sender: 'me', ts: Date.UTC(2026, 0, 1, 10, 20, 37), type: 'text', content: '' }, { myName: 'me' })[0].value;
  assert.match(v, /37/, `seconds missing from "${v}"`);
});

test('bundle includes the module', () => {
  assert.ok(entry.includes("import './src/messaging/message-details.js';"));
});

test('index.html: route recorded on send (direct/mesh and mailbox with host)', () => {
  assert.ok(/sentVia: viaDirect \? 'direct' : 'mesh'/.test(html), 'direct/mesh recorded');
  assert.ok(/deliveryState: initialState, sentVia: 'mailbox', mailboxHost: conn\.storageStatus\?\.host \|\| null/.test(html), 'mailbox recorded');
});

test('index.html: arrival recorded on receive from the transport, before shadowing', () => {
  assert.ok(/conn\.on\('message', async \(peerId, msg, meta\) => \{\s*const transportVia = meta\?\.via;/.test(html));
  assert.ok(/block\.arrival = msg\.type === 'queued-message' \? 'mailbox' : transportVia === 'datachannel' \? 'direct' : 'mesh';/.test(html));
});

test('index.html: details sheet renders the module rows', () => {
  assert.ok(/MessageDetails\.messageDetails\(showBlockInfo, \{ myName: identity\?\.name, describeDelivery: \(st\) => SF_STATE_TITLES\[st\] \}\)/.test(html));
  assert.ok(/>Message Details</.test(html));
  assert.ok(/label: "Details", action: \(\) => \{setShowBlockInfo\(msgContext\)/.test(html), 'menu item named Details');
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); }
  }
  console.log(failures ? `\n${failures} failed` : '\nall passed');
  process.exit(failures ? 1 : 0);
})();
