/**
 * A1b (docs/ROADMAP.md): the Notifications and Sounds switches control
 * something, and the system notification never carries the sender or text.
 *
 * Run with: node test/incoming-alert.test.js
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

let IncomingAlert = null;
try {
  require('../src/notifications/incoming-alert.js');
  IncomingAlert = globalThis.GhostLink && globalThis.GhostLink.IncomingAlert;
} catch (e) { /* reported by the first test */ }

const on = { notifications: true, sounds: true };
const base = { settings: on, permissionGranted: true, documentHidden: true, isActiveConvo: false };
const decide = (over) => IncomingAlert.decideIncomingAlert({ ...base, ...over });

test('module loads', () => {
  assert.ok(IncomingAlert, 'src/notifications/incoming-alert.js must define GhostLink.IncomingAlert');
});

test('both on, app hidden: sound and notification', () => {
  assert.deepStrictEqual(decide({}), { sound: true, notify: true });
});

test('Sounds off silences, and only silences', () => {
  assert.deepStrictEqual(decide({ settings: { ...on, sounds: false } }), { sound: false, notify: true });
});

test('Notifications off stops the notification, and only that', () => {
  assert.deepStrictEqual(decide({ settings: { ...on, notifications: false } }), { sound: true, notify: false });
});

test('switches must be exactly true', () => {
  for (const v of [undefined, null, 1, 'true']) {
    assert.deepStrictEqual(decide({ settings: { notifications: v, sounds: v } }), { sound: false, notify: false });
  }
});

test('no notification without OS permission', () => {
  assert.strictEqual(decide({ permissionGranted: false }).notify, false);
});

test('reading the open chat: no sound, no notification', () => {
  assert.deepStrictEqual(decide({ documentHidden: false, isActiveConvo: true }), { sound: false, notify: false });
});

test('app visible, message for another chat: sound only', () => {
  assert.deepStrictEqual(decide({ documentHidden: false, isActiveConvo: false }), { sound: true, notify: false });
});

test('bundle includes the module', () => {
  assert.ok(entry.includes("import './src/notifications/incoming-alert.js';"));
});

test('index.html: no system notification shows sender or text', () => {
  // The old effect did new Notification('GhostLink - New Message',
  // { body: `${lastMsg.sender}: ${lastMsg.content...}` }).
  const raw = html.match(/new Notification\(/g) || [];
  assert.deepStrictEqual(raw, [], 'notifications go through NotificationManager.notifyMessage only');
  assert.ok(/new Notification\(/.test("new Notification('GhostLink - New Message', {"), 'control: the pattern matches the old call');
});

test('index.html: incoming messages go through the decision, reading both switches', () => {
  assert.ok(/decideIncomingAlert\(\{\s*settings: settingsRef\.current/.test(html), 'decision reads live settings');
  assert.ok(/notifyMessage\(\{\s*peerId/.test(html), 'notification via the privacy-preserving manager');
  assert.ok(/soundGeneratorRef\.current\?\.play\('message'\)/.test(html), 'sound via the generator');
});

test('index.html: one Notifications switch, no dead toggles', () => {
  assert.ok(!/\{ label: "Notifications", key: "notifications" \}/.test(html), 'Preferences no longer lists a second Notifications toggle');
  assert.ok(!/>Push Notifications</.test(html), 'the separate Push switch is merged into the one switch');
  assert.ok(/toggleNotifications/.test(html), 'the Notifications switch has a handler that also asks the OS');
  assert.ok(/\{ label: "Sounds", key: "sounds"/.test(html), 'Sounds remains, now wired');
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); }
  }
  console.log(failures ? `\n${failures} failed` : '\nall passed');
  process.exit(failures ? 1 : 0);
})();
