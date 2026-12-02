/**
 * B6 (docs/ROADMAP.md): scheduled and delayed sending.
 * Run with: node test/scheduler.test.js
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

let SCH = null;
try { require('../src/messaging/scheduler.js'); SCH = globalThis.GhostLink.Scheduler; } catch (e) { /* first */ }

/** A clock and timers that only move when told to. */
function fakeTime() {
  let t = 1000;
  let timers = [];
  return {
    now: () => t,
    setTimer: (fn, ms) => { const h = { fn, at: t + ms }; timers.push(h); return h; },
    clearTimer: (h) => { timers = timers.filter((x) => x !== h); },
    advance(ms) {
      t += ms;
      let due;
      while ((due = timers.filter((x) => x.at <= t)).length) {
        timers = timers.filter((x) => !due.includes(x));
        due.forEach((x) => x.fn());
      }
    },
    pending: () => timers.length,
  };
}
function queue() {
  const time = fakeTime();
  const fired = [];
  let changes = 0;
  const q = SCH.createQueue({ ...time, onDue: (it) => fired.push(it.content), onChange: () => changes++ });
  return { q, time, fired, changes: () => changes };
}

test('module loads', () => assert.ok(SCH, 'src/messaging/scheduler.js must define GhostLink.Scheduler'));

test('delayFor: off by default; 5–20 s when on', () => {
  assert.strictEqual(SCH.delayFor({}, () => 0.5), 0);
  assert.strictEqual(SCH.delayFor({ sendDelay: 1 }, () => 0.5), 0, 'exactly true only');
  assert.strictEqual(SCH.delayFor({ sendDelay: true }, () => 0), 5000);
  assert.strictEqual(SCH.delayFor({ sendDelay: true }, () => 0.9999999), 20000);
});

test('fires at its time, not before, in order', () => {
  const { q, time, fired } = queue();
  q.add({ content: 'b', dueAt: 1000 + 200 });
  q.add({ content: 'a', dueAt: 1000 + 100 });
  time.advance(99);
  assert.deepStrictEqual(fired, []);
  time.advance(1);
  assert.deepStrictEqual(fired, ['a']);
  time.advance(100);
  assert.deepStrictEqual(fired, ['a', 'b']);
  assert.strictEqual(q.list().length, 0);
});

test('cancel stops it; send now fires it once', () => {
  const { q, time, fired } = queue();
  const a = q.add({ content: 'a', dueAt: 2000 });
  const b = q.add({ content: 'b', dueAt: 3000 });
  assert.strictEqual(q.cancel(a.id), true);
  assert.strictEqual(q.sendNow(b.id), true);
  assert.deepStrictEqual(fired, ['b']);
  time.advance(10000);
  assert.deepStrictEqual(fired, ['b'], 'neither fires again');
  assert.strictEqual(time.pending(), 0, 'no timers left behind');
  assert.strictEqual(q.cancel(a.id), false);
});

test('refuses the past and more than 30 days ahead', () => {
  const { q } = queue();
  assert.strictEqual(q.add({ content: 'x', dueAt: 999 }), null);
  assert.strictEqual(q.add({ content: 'x', dueAt: 1000 + SCH.MAX_AHEAD_MS + 1 }), null);
  assert.strictEqual(q.add({ content: 'x' }), null);
});

test('waits longer than setTimeout\'s ceiling arrive in chunks, on time', () => {
  const { q, time, fired } = queue();
  q.add({ content: 'far', dueAt: 1000 + 26 * 24 * 3600 * 1000 });
  time.advance(2147483647);
  assert.deepStrictEqual(fired, [], 'not early at the first chunk');
  time.advance(26 * 24 * 3600 * 1000 - 2147483647);
  assert.deepStrictEqual(fired, ['far']);
});

test('list by chat', () => {
  const { q } = queue();
  q.add({ content: 'a', convoKey: 'c1', dueAt: 2000 });
  q.add({ content: 'b', convoKey: 'c2', dueAt: 2000 });
  assert.deepStrictEqual(q.list('c1').map((x) => x.content), ['a']);
});

test('bundle includes the module', () => assert.ok(entry.includes("import './src/messaging/scheduler.js';")));

test('index.html: a queued send keeps the reply and timer it was written with', () => {
  assert.ok(/if \(replyTo && !target\?\.exactMeta\) meta\.replyTo =/.test(html));
  assert.ok(/if \(selfDestruct > 0 && !target\?\.exactMeta\) meta\.selfDestruct = selfDestruct;/.test(html));
  assert.ok(/sendMessage\(item\.content, 'text', \{ \.\.\.item\.meta \}, \{ peerId: item\.peerId, convoKey: item\.convoKey, exactMeta: true \}\)/.test(html));
});

test('index.html: delay setting, send-later dialog, pending row with Cancel and Send now', () => {
  assert.ok(/sendDelay: false,/.test(html));
  assert.ok(/\{ label: "Delay Sending", key: "sendDelay"/.test(html));
  assert.ok(/const delay = window\.GhostLink\?\.Scheduler\?\.delayFor\(settingsRef\.current\) \|\| 0;/.test(html));
  assert.ok(/<dialog ref=\$\{sendLaterDlgRef\} aria-labelledby="send-later-title"/.test(html));
  assert.ok(/type="datetime-local"/.test(html));
  assert.ok(/sendQueueRef\.current\.cancel\(it\.id\)/.test(html) && /sendQueueRef\.current\.sendNow\(it\.id\)/.test(html));
  assert.ok(/only while GhostLink is open/.test(html), 'the in-memory limit is stated');
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); }
  }
  console.log(failures ? `\n${failures} failed` : '\nall passed');
  process.exit(failures ? 1 : 0);
})();
