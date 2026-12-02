/**
 * B5 (docs/ROADMAP.md): edits are new chain blocks; both sides see every
 * version. Run with: node test/edits.test.js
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

let E = null;
try { require('../src/messaging/edits.js'); E = globalThis.GhostLink.Edits; } catch (e) { /* first */ }

// Sender's device: own original h1, own edit h3 naming h1.
const senderSide = [
  { hash: 'h1', type: 'text', content: 'meet at 5', ts: 1 },
  { hash: 'h2', type: 'text', content: 'ok', ts: 2, isReceived: true, remoteHash: 'x2' },
  { hash: 'h3', type: 'edit', content: 'meet at 6', ts: 3, meta: { edits: 'h1' } },
];
// Receiver's device: the same two of ours arrive with remoteHash.
const receiverSide = [
  { hash: 'q1', type: 'text', content: 'meet at 5', ts: 1, isReceived: true, remoteHash: 'h1' },
  { hash: 'q3', type: 'edit', content: 'meet at 6', ts: 3, isReceived: true, remoteHash: 'h3', meta: { edits: 'h1' } },
];

test('module loads', () => assert.ok(E, 'src/messaging/edits.js must define GhostLink.Edits'));

test('sender side: latest text, edit block hidden, all versions kept', () => {
  const out = E.collapse(senderSide);
  assert.deepStrictEqual(out.map((b) => b.content), ['meet at 6', 'ok']);
  assert.strictEqual(out[0].editedAt, 3);
  assert.deepStrictEqual(out[0].versions.map((v) => v.content), ['meet at 5', 'meet at 6']);
});

test('receiver side: the same history from the sender\'s hashes', () => {
  const out = E.collapse(receiverSide);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].content, 'meet at 6');
  assert.deepStrictEqual(out[0].versions.map((v) => v.content), ['meet at 5', 'meet at 6']);
});

test('a peer cannot edit your message', () => {
  const out = E.collapse([
    { hash: 'h1', type: 'text', content: 'mine', ts: 1 },
    { hash: 'q9', type: 'edit', content: 'forged', ts: 2, isReceived: true, remoteHash: 'z', meta: { edits: 'h1' } },
  ]);
  assert.strictEqual(out[0].content, 'mine', 'your message unchanged');
  assert.strictEqual(out[0].versions, undefined);
  assert.strictEqual(out[1].editOrphan, true, 'the stray edit is shown on its own, not applied');
});

test('several edits apply in order; self-destructed originals stay destroyed', () => {
  const out = E.collapse([
    { hash: 'a', type: 'text', content: 'v1', ts: 1 },
    { hash: 'b', type: 'edit', content: 'v2', ts: 2, meta: { edits: 'a' } },
    { hash: 'c', type: 'edit', content: 'v3', ts: 3, meta: { edits: 'a' } },
  ]);
  assert.deepStrictEqual(out[0].versions.map((v) => v.content), ['v1', 'v2', 'v3']);
  const gone = E.collapse([
    { hash: 'a', type: 'text', content: 'v1', ts: 1, destroyed: true },
    { hash: 'b', type: 'edit', content: 'v2', ts: 2, meta: { edits: 'a' } },
  ]);
  assert.strictEqual(gone.length, 1);
  assert.strictEqual(gone[0].destroyed, true);
});

test('canEdit: own sent text only', () => {
  assert.strictEqual(E.canEdit({ type: 'text' }), true);
  assert.strictEqual(E.canEdit({ type: 'text', isReceived: true }), false);
  assert.strictEqual(E.canEdit({ type: 'file' }), false);
  assert.strictEqual(E.canEdit({ type: 'text', destroyed: true }), false);
  assert.strictEqual(E.canEdit({ type: 'text', sendFailed: true }), false);
});

test('bundle includes the module', () => assert.ok(entry.includes("import './src/messaging/edits.js';")));

test('index.html: edits are accepted inbound and sanitised', () => {
  const types = /const INBOUND_MSG_TYPES = \[([^\]]*)\];/.exec(html);
  assert.ok(types && /'edit'/.test(types[1]), 'edit is an accepted inbound type');
  assert.ok(/if \(inboundStr\(m\.edits, 128\) !== undefined\) meta\.edits = inboundStr\(m\.edits, 128\);/.test(html));
});

test('index.html: the chat is drawn collapsed; Edit in the menu; sent as an edit block', () => {
  assert.ok(/window\.GhostLink\.Edits\.collapse\(rawConvoMsgs\)/.test(html));
  assert.ok(/label: "Edit", action: \(\) => \{setEditingMsg\(msgContext\)/.test(html));
  assert.ok(/sendMessage\(msgInput, 'edit', \{ edits: editingMsg\.hash \}\)/.test(html));
  assert.ok(/msg\.editedAt && html`<button/.test(html), '"edited" mark opens the history');
});

test('index.html: an incoming edit raises no sound, notification or unread', () => {
  assert.ok(/&& !filteredOut && msgType !== 'edit' \?/.test(html));
  assert.ok(/if \(!filteredOut && msgType !== 'edit'\) alertIncoming\(convoKey, peerId\);/.test(html));
});

test('Message Details lists every version', () => {
  const md = fs.readFileSync(path.join(__dirname, '..', 'src', 'messaging', 'message-details.js'), 'utf8');
  assert.ok(/block\.versions/.test(md) && /label: i === 0 \? 'Original'/.test(md));
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); }
  }
  console.log(failures ? `\n${failures} failed` : '\nall passed');
  process.exit(failures ? 1 : 0);
})();
