/**
 * B4 (docs/ROADMAP.md): local mute in multi-person (workspace) chats.
 * Run with: node test/local-mute.test.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

let failures = 0;
const tests = [];
function test(name, fn) { tests.push([name, fn]); }

const html = fs.readFileSync(process.env.GL_INDEX || path.join(__dirname, '..', 'index.html'), 'utf8');
const entry = fs.readFileSync(path.join(__dirname, '..', 'index-entry.js'), 'utf8');

let LM = null;
try { require('../src/messaging/local-mute.js'); LM = globalThis.GhostLink.LocalMute; } catch (e) { /* first test */ }

const muted = { BAD: { name: 'Mallory' } };
const msgs = [
  { senderId: 'ME', content: 'mine' },
  { senderId: 'BAD', content: 'spam' },
  { senderId: 'OK', content: 'hello' },
  { senderId: 'BAD', content: 'spam 2' },
  { content: 'older message without senderId' },
];

test('module loads', () => assert.ok(LM, 'src/messaging/local-mute.js must define GhostLink.LocalMute'));

test('muted sender is hidden and counted; everyone else shown in order', () => {
  const r = LM.partition(msgs, muted, 'ME');
  assert.strictEqual(r.hidden, 2);
  assert.deepStrictEqual(r.shown.map((m) => m.content), ['mine', 'hello', 'older message without senderId']);
});

test('control: with nobody muted nothing is hidden', () => {
  assert.strictEqual(LM.partition(msgs, {}, 'ME').hidden, 0);
});

test('never hides your own messages, even if your id is in the list', () => {
  assert.strictEqual(LM.isMuted({ senderId: 'ME' }, { ME: {} }, 'ME'), false);
});

test('keyed by id, not name; inherited keys ignored', () => {
  assert.strictEqual(LM.isMuted({ senderId: 'X', sender: 'Mallory' }, muted, 'ME'), false, 'same name, other id');
  assert.strictEqual(LM.isMuted({ senderId: 'toString' }, {}, 'ME'), false);
});

test('withMuted: mute and unmute without mutating', () => {
  const s0 = { other: 1 };
  const s1 = LM.withMuted(s0, 'BAD', 'Mallory', true);
  assert.strictEqual(s1.mutedPeople.BAD.name, 'Mallory');
  assert.deepStrictEqual(s0, { other: 1 });
  assert.deepStrictEqual(LM.withMuted(s1, 'BAD', '', false).mutedPeople, {});
});

test('bundle includes the module', () => assert.ok(entry.includes("import './src/messaging/local-mute.js';")));

test('index.html: workspace list drawn through the partition, hidden count shown', () => {
  assert.ok(/LocalMute\.partition\(filteredMsgs, settings\.mutedPeople, identity\?\.fingerprint\)/.test(html));
  assert.ok(/listMsgs\.map\(\(msg, i\) => \{/.test(html), 'the list maps the partitioned messages');
  assert.ok(/muteView\.hidden > 0 && html`<div role="status"/.test(html), 'a visible hidden-count row');
});

test('index.html: Mute / Unmute in the message menu for other people\'s workspace messages', () => {
  assert.ok(/LocalMute\.withMuted\(s, msgContext\.senderId, msgContext\.sender, !mutedNow\)/.test(html));
});

test('index.html: a muted sender raises no toast or unread count', () => {
  assert.ok(/const senderMuted = window\.GhostLink\?\.LocalMute\?\.isMuted\(newMsg, settingsRef\.current\.mutedPeople, \(identityRef\.current \|\| identity\)\?\.fingerprint\);/.test(html));
  assert.ok(/if \(activeConvoRef\.current !== wsId && !senderMuted\) \{/.test(html));
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); }
  }
  console.log(failures ? `\n${failures} failed` : '\nall passed');
  process.exit(failures ? 1 : 0);
})();
