/**
 * The file-transfer UI shows FT1's statuses and nothing else (task H3):
 * sending (progress from the receiver's acks), sent (after the receiver's
 * complete ack), failed: <reason>. The UI's state function is extracted from
 * index.html and fed by a real FileTransfer pair, the way the app wires it.
 *
 * Run: node test/file-send-status.test.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { webcrypto } = require('crypto');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ✓ ${m}`); } else { fail++; console.error(`  ✗ ${m}`); } };

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function extract(name) {
  const m = new RegExp(`^(?:const|function) ${name}\\b`, 'm').exec(html);
  if (!m) return null;
  const close = html.indexOf('\n}', m.index);
  return html.slice(m.index, close + 2);
}
const reducerSrc = extract('fileSendReducer');
const labelSrc = extract('fileSendLabel');
ok(!!reducerSrc && !!labelSrc, 'index.html declares the UI\'s transfer state (fileSendReducer) and its wording (fileSendLabel)');
const have = !!reducerSrc && !!labelSrc;
const { fileSendReducer, fileSendLabel } = have
  ? new Function(`${reducerSrc}\n${labelSrc}\nreturn { fileSendReducer, fileSendLabel };`)()
  : { fileSendReducer: (s) => s, fileSendLabel: () => '' };

// ── The real module, on a recording wire ──────────────────────────────────
const ci = html.indexOf('  async encryptWithPublicKey(plaintext, pubKeyHex) {');
const cj = html.indexOf('\n};\nwindow.CryptoEngine = CryptoEngine;', ci);
const CryptoEngine = vm.runInNewContext(`({ ${html.slice(ci, cj)} })`, { crypto: webcrypto, TextEncoder, TextDecoder });
global.window = global;
require('../src/p2p/file-transfer.js');
const { FileTransfer } = global;

const hex = (b) => Buffer.from(b).toString('hex');
async function identity() {
  const keyPair = await webcrypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey']);
  return { keyPair, publicKeyHex: hex(await webcrypto.subtle.exportKey('raw', keyPair.publicKey)) };
}
let seq = 0;
async function pair({ drop, receiverLimits, senderLimits } = {}) {
  const wire = [];
  const ends = {};
  const mk = (self) => {
    const listeners = [];
    return {
      on: (ev, fn) => { if (ev === 'file-chunk') listeners.push(fn); },
      sendOnChannel: async (to, ch, obj) => {
        const copy = JSON.parse(JSON.stringify(obj));
        wire.push({ ...copy, from: self, seq: ++seq });
        if (drop && drop(copy, self)) return true;
        ends[to].listeners.forEach((fn) => fn(self, copy));
        return true;
      },
      listeners,
    };
  };
  const a = await identity(), b = await identity();
  ends.A = mk('A'); ends.B = mk('B');
  const quiet = { warn: () => {} };
  const A = new FileTransfer(ends.A, CryptoEngine, { getPeerPublicKey: () => b.publicKeyHex, getPrivateKey: () => a.keyPair.privateKey }, { limits: senderLimits, log: quiet });
  const B = new FileTransfer(ends.B, CryptoEngine, { getPeerPublicKey: () => a.publicKeyHex, getPrivateKey: () => b.keyPair.privateKey }, { limits: receiverLimits, log: quiet });
  // The UI's wiring (index.html, where the app creates its FileTransfer).
  let state = {};
  const history = [];
  const apply = (ev) => { state = fileSendReducer(state, ev); history.push({ seq: ++seq, ev, state }); };
  A.on('status', (s) => apply({ kind: 'status', ...s }));
  A.on('progress', (p) => apply({ kind: 'progress', ...p }));
  // The receiver's progress events for this same transfer (same transferId, as
  // a peer can choose for its own incoming transfers) must not move the entry.
  B.on('progress', (p) => apply({ kind: 'progress', ...p }));
  return { A, B, wire, history, state: () => state };
}
const file = (n, name = 'f.bin') => new File([webcrypto.getRandomValues(new Uint8Array(Math.min(n, 65536))), new Uint8Array(Math.max(0, n - 65536))], name);
const entries = (h) => h.map((x) => Object.values(x.state)[0]).filter(Boolean);

(async () => {
  if (have) await behaviour();
  else console.log('  (no UI transfer state in index.html: behaviour sections not run)');
  await sourceChecks();
  console.log(`\nResults: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

async function behaviour() {
  console.log('\n=== delivered: sending (progress from acks) -> sent after the complete ack ===');
  {
    const p = await pair();
    const id = await p.A.sendFile('B', file(40 * 65536, 'report.pdf'));
    const acks = p.wire.filter((f) => f.from === 'B' && f.type === 'file-ack' && f.stage === 'progress').map((f) => f.received);
    const total = 40;
    const allowed = new Set([0, ...acks.map((n) => (n / total) * 100)]);
    const sending = entries(p.history).filter((e) => e.status === 'sending');
    ok(sending.length > 0 && sending[0].progress === 0, `control: the entry starts as sending at 0% (${sending.length} sending states)`);
    ok(sending.every((e) => allowed.has(e.progress)), `every sending percentage is a receiver ack (${[...new Set(sending.map((e) => Math.round(e.progress)))].join(', ')} from acks of ${acks.join(', ')} of ${total})`);
    const completeSeq = p.wire.find((f) => f.from === 'B' && f.type === 'file-ack' && f.stage === 'complete').seq;
    const sentAt = p.history.find((x) => x.state[id] && x.state[id].status === 'sent');
    ok(!!sentAt && sentAt.seq > completeSeq, `"sent" appears after the receiver's complete ack (ack #${completeSeq}, sent #${sentAt && sentAt.seq})`);
    ok(/recipient confirmed/i.test(fileSendLabel(p.state()[id])), `label: "${fileSendLabel(p.state()[id])}"`);
  }

  console.log('\n=== chunks handed off but no progress ack: the bar does not move ===');
  {
    const p = await pair({ drop: (f, from) => from === 'B' && f.type === 'file-ack' && f.stage === 'progress' });
    const id = await p.A.sendFile('B', file(300 * 1024));
    const handed = p.wire.filter((f) => f.from === 'A' && f.type === 'file-chunk').length;
    const sending = entries(p.history).filter((e) => e.status === 'sending');
    ok(handed === 5, `control: all ${handed} chunks were handed to the channel`);
    ok(sending.every((e) => e.progress === 0), `progress stayed at 0% while nothing was acknowledged (${[...new Set(sending.map((e) => e.progress))].join(', ')})`);
    ok(p.state()[id].status === 'sent', 'and "sent" still came, from the complete ack');
  }

  console.log('\n=== an incoming transfer reusing our transferId does not move the bar ===');
  {
    let st = fileSendReducer({}, { kind: 'status', direction: 'send', transferId: 'tx-1', peerId: 'B', status: 'sending', name: 'a' });
    st = fileSendReducer(st, { kind: 'progress', direction: 'receive', transferId: 'tx-1', peerId: 'B', progress: 90 });
    ok(st['tx-1'].progress === 0, `progress from an incoming transfer with the same id is ignored (${st['tx-1'].progress}%)`);
    st = fileSendReducer(st, { kind: 'progress', direction: 'send', transferId: 'tx-1', peerId: 'B', progress: 40 });
    ok(st['tx-1'].progress === 40, 'control: progress from the receiver\'s acks moves it');
  }

  console.log('\n=== acks lost: failed with a reason, never sent ===');
  {
    const p = await pair({ senderLimits: { ackTimeoutMs: 300 }, drop: (f, from) => from === 'B' && f.type === 'file-ack' });
    try { await p.A.sendFile('B', file(10 * 1024, 'lost.bin')); } catch { /* expected */ }
    const states = entries(p.history).map((e) => e.status);
    const last = Object.values(p.state())[0];
    ok(!states.includes('sent'), `no "sent" state (${[...new Set(states)].join(' -> ')})`);
    ok(last.status === 'failed' && !!last.reason, `failed: ${last.reason}`);
    ok(/^Failed: /.test(fileSendLabel(last)) && fileSendLabel(last).includes(last.reason), `label: "${fileSendLabel(last)}"`);
  }

  console.log('\n=== refused by the receiver: the receiver\'s reason is shown ===');
  {
    const p = await pair({ receiverLimits: { maxFileBytes: 100 * 1024, maxIncomingBytesPerPeer: 100 * 1024 } });
    try { await p.A.sendFile('B', file(200 * 1024, 'big.bin')); } catch { /* expected */ }
    const last = Object.values(p.state())[0];
    ok(last.status === 'failed' && /refused by the receiver/.test(last.reason) && /too large/.test(last.reason), `failed: ${last.reason}`);
  }

}

async function sourceChecks() {
  console.log('\n=== the UI sets no transfer state of its own ===');
  {
    const calls = [...html.matchAll(/setFileSends\(([^;]*)/g)].map((m) => m[1]);
    ok(calls.length > 0 && calls.every((c) => c.includes('fileSendReducer')), `every setFileSends call goes through fileSendReducer (${calls.length} calls)`);
    ok(!/setUploadProgress|Encrypting & sending/.test(html), 'the old "Encrypting & sending" bubble, set when the send call started, is gone');
    const sendFileSrc = html.slice(html.indexOf('const sendFile = async'), html.indexOf('const sendImage = async'));
    ok(sendFileSrc.length > 0 && !/setFileSends|setUploadProgress|status: 'sent'|status: "sent"/.test(sendFileSrc), 'sendFile itself sets no sending/sent status');
  }
}
