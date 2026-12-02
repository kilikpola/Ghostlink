/**
 * Ghost Mode (docs/ROADMAP.md A1 + A2).
 *
 *   A1: typing is opt-in, sent while composing (throttled), never as a side
 *       effect of sending, and no settings toggle changes nothing.
 *   A2: every frame to a peer passes one checkpoint in GMPBridgeConnector
 *       (_outboundAllowed); Ghost Mode refuses all activity signals there,
 *       whichever send method a call site uses; bypass() lets a deliberate
 *       action through.
 *
 * Run with: node test/ghost-mode.test.js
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

let GhostMode = null;
try {
  require('../src/privacy/ghost-mode.js');
  GhostMode = globalThis.GhostLink && globalThis.GhostLink.GhostMode;
} catch (e) { /* reported by the first test */ }

// ── The connector's real send methods, lifted out of index.html ────────────
function extractMethod(name) {
  const cls = html.indexOf('class GMPBridgeConnector {');
  const start = html.indexOf(`\n  ${name}(`, cls);
  if (cls === -1 || start === -1) throw new Error(`GMPBridgeConnector.${name} not found`);
  const end = html.indexOf('\n  }\n', start);
  return html.slice(start, end + 4);
}
function makeConnector() {
  const body = ['setActivitySettings', '_outboundAllowed', 'sendMessage', 'sendStored', 'sendOnChannel', 'sendPresence']
    .map(extractMethod).join('\n');
  // eslint-disable-next-line no-new-func
  const Klass = new Function('window', `return class {${body}\n}`)({ GhostLink: globalThis.GhostLink });
  const conn = new Klass();
  const wire = [];
  const dc = { readyState: 'open', send: (d) => wire.push(['dc', JSON.parse(d)]) };
  Object.assign(conn, {
    _blocked: new Set(), wsOpen: true, storageStatus: null,
    dcs: { P: { messages: dc, presence: dc, files: dc } },
    ws: { send: (d) => wire.push(['ws', JSON.parse(d)]) },
  });
  return { conn, wire };
}
const ALL_SENDS = [
  ['sendPresence', (c, f) => c.sendPresence('P', f)],
  ['sendOnChannel(messages)', (c, f) => c.sendOnChannel('P', 'messages', f)],
  ['sendMessage', (c, f) => c.sendMessage('P', f)],
  ['sendStored', (c, f) => c.sendStored('P', 'local1', f)],
];

// ── Policy ─────────────────────────────────────────────────────────────────
test('module loads; Ghost Mode and typing both off by default', () => {
  assert.ok(GhostMode, 'src/privacy/ghost-mode.js must define GhostLink.GhostMode');
  assert.strictEqual(GhostMode.DEFAULTS.ghostMode, false);
  assert.strictEqual(GhostMode.DEFAULTS.sendTyping, false);
});

test('policy: typing needs sendTyping === true and Ghost Mode off', () => {
  const t = { type: 'typing' };
  assert.strictEqual(GhostMode.allowOutbound(t, 'presence', { sendTyping: true }), true, 'control: allowed case');
  assert.strictEqual(GhostMode.allowOutbound(t, 'presence', { sendTyping: true, ghostMode: true }), false);
  for (const v of [false, undefined, 1, 'true']) {
    assert.strictEqual(GhostMode.allowOutbound(t, 'presence', { sendTyping: v }), false, `sendTyping=${v}`);
  }
  assert.strictEqual(GhostMode.allowOutbound(t, 'presence', null), false, 'no settings: refused');
});

test('policy: read receipts have no switch yet, so are refused', () => {
  assert.strictEqual(GhostMode.allowOutbound({ type: 'read' }, 'messages', { sendTyping: true }), false);
});

test('policy: content is not decided by Ghost Mode', () => {
  const ghost = { ghostMode: true };
  for (const type of ['chat', 'queued-message', 'reaction', 'key-announce', 'voice']) {
    assert.strictEqual(GhostMode.allowOutbound({ type }, 'messages', ghost), true, type);
  }
});

test('policy: unknown frames on the presence channel are refused', () => {
  assert.strictEqual(GhostMode.allowOutbound({ type: 'online' }, 'presence', { sendTyping: true }), false);
  assert.strictEqual(GhostMode.allowOutbound(null, 'presence', { sendTyping: true }), false);
});

test('policy: bypass() lets one deliberate frame through Ghost Mode, and only that one', () => {
  const chosen = GhostMode.bypass({ type: 'read' });
  assert.strictEqual(GhostMode.allowOutbound(chosen, 'messages', { ghostMode: true }), true);
  assert.strictEqual(GhostMode.allowOutbound({ type: 'read' }, 'messages', { ghostMode: true }), false,
    'an equal but unmarked frame is still refused');
});

// ── Connector checkpoint (real methods from index.html) ────────────────────
test('connector: Ghost Mode stops typing on every send method', () => {
  for (const [name, send] of ALL_SENDS) {
    const { conn, wire } = makeConnector();
    conn.setActivitySettings(() => ({ ghostMode: true, sendTyping: true }));
    send(conn, { type: 'typing' });
    send(conn, JSON.stringify({ type: 'typing' }));
    assert.deepStrictEqual(wire, [], `${name} leaked a typing frame`);
  }
});

test('connector: with typing allowed, the same frame does go out (control)', () => {
  const { conn, wire } = makeConnector();
  conn.setActivitySettings(() => ({ ghostMode: false, sendTyping: true }));
  conn.sendPresence('P', { type: 'typing' });
  assert.deepStrictEqual(wire, [['dc', { type: 'typing' }]]);
});

test('connector: no settings source means no activity signals', () => {
  const { conn, wire } = makeConnector();
  conn.sendPresence('P', { type: 'typing' });
  assert.deepStrictEqual(wire, []);
});

test('connector: chat still sends in Ghost Mode', () => {
  for (const [name, send] of ALL_SENDS.slice(1)) {
    const { conn, wire } = makeConnector();
    conn.setActivitySettings(() => ({ ghostMode: true }));
    send(conn, { type: 'chat', sealed: 'S' });
    assert.strictEqual(wire.length, 1, `${name} must still send content`);
  }
});

test('connector: settings are read live, per frame', () => {
  const { conn, wire } = makeConnector();
  const live = { ghostMode: false, sendTyping: true };
  conn.setActivitySettings(() => live);
  conn.sendPresence('P', { type: 'typing' });
  live.ghostMode = true;
  conn.sendPresence('P', { type: 'typing' });
  assert.strictEqual(wire.length, 1);
});

// ── A3: per-contact overrides and pins ─────────────────────────────────────
const T = { type: 'typing' };
const ov = (peer, v) => ({ contactOverrides: { [peer]: { typing: v } } });

test('A3 policy: "never" for a contact beats typing on', () => {
  assert.strictEqual(GhostMode.allowOutbound(T, 'presence', { sendTyping: true, ...ov('P', 'never') }, 'P'), false);
  assert.strictEqual(GhostMode.allowOutbound(T, 'presence', { sendTyping: true, ...ov('P', 'never') }, 'Q'), true,
    'control: another contact is unaffected');
});

test('A3 policy: "always" for a contact beats typing off and Ghost Mode', () => {
  assert.strictEqual(GhostMode.allowOutbound(T, 'presence', { sendTyping: false, ...ov('P', 'always') }, 'P'), true);
  assert.strictEqual(GhostMode.allowOutbound(T, 'presence', { ghostMode: true, ...ov('P', 'always') }, 'P'), true);
  assert.strictEqual(GhostMode.allowOutbound(T, 'presence', { ghostMode: true, ...ov('P', 'always') }, 'Q'), false,
    'control: Ghost Mode still holds for everyone else');
});

test('A3 policy: junk override values and inherited keys are ignored', () => {
  for (const v of ['yes', true, 1, null, '', 'ALWAYS']) {
    assert.strictEqual(GhostMode.allowOutbound(T, 'presence', { sendTyping: false, ...ov('P', v) }, 'P'), false, String(v));
  }
  assert.strictEqual(GhostMode.allowOutbound(T, 'presence', { sendTyping: false, contactOverrides: {} }, 'toString'), false);
  assert.strictEqual(GhostMode.allowOutbound(T, 'presence', { sendTyping: false, ...ov('P', 'always') }), false,
    'no peerId: no override');
});

test('A3 policy: a pinned signal is left alone by Ghost Mode', () => {
  const s = { ghostMode: true, sendTyping: true, ghostPinned: ['typing'] };
  assert.strictEqual(GhostMode.allowOutbound(T, 'presence', s), true);
  assert.strictEqual(GhostMode.allowOutbound(T, 'presence', { ...s, sendTyping: false }), false,
    'pinned keeps its own switch: off stays off');
  assert.strictEqual(GhostMode.allowOutbound(T, 'presence', { ...s, ghostPinned: [] }), false, 'control: unpinned');
});

test('A3 policy: bypass still wins over a "never" override', () => {
  assert.strictEqual(GhostMode.allowOutbound(GhostMode.bypass({ type: 'typing' }), 'presence', ov('P', 'never'), 'P'), true);
});

test('A3 helpers: set, clear, pin, unpin without mutating', () => {
  const s0 = { sendTyping: false };
  const s1 = GhostMode.withContactOverride(s0, 'P', 'typing', 'always');
  assert.deepStrictEqual(s1.contactOverrides, { P: { typing: 'always' } });
  assert.deepStrictEqual(s0, { sendTyping: false }, 'input not mutated');
  assert.deepStrictEqual(GhostMode.withContactOverride(s1, 'P', 'typing', 'default').contactOverrides, {},
    'default removes the entry');
  const p1 = GhostMode.withPinned(s0, 'typing', true);
  assert.deepStrictEqual(GhostMode.withPinned(p1, 'typing', true).ghostPinned, ['typing'], 'no duplicates');
  assert.deepStrictEqual(GhostMode.withPinned(p1, 'typing', false).ghostPinned, []);
});

test('A3 connector: the recipient\'s override is applied on every send method', () => {
  for (const [name, send] of ALL_SENDS) {
    const { conn, wire } = makeConnector();
    conn.setActivitySettings(() => ({ ghostMode: true, ...ov('P', 'always') }));
    send(conn, { type: 'typing' });
    assert.strictEqual(wire.length, 1, `${name}: "always" for P should send`);
  }
  const { conn, wire } = makeConnector();
  conn.setActivitySettings(() => ({ sendTyping: true, ...ov('P', 'never') }));
  for (const [, send] of ALL_SENDS) send(conn, { type: 'typing' });
  assert.deepStrictEqual(wire, [], '"never" for P holds on every method');
});

test('A3 index.html: per-contact control and pin control exist', () => {
  assert.ok(/withContactOverride\(s, peerKey, 'typing', /.test(html), 'contact panel sets the override');
  assert.ok(/withPinned\(s, 'typing', /.test(html), 'typing row can be pinned');
  assert.ok(/can still see that you are connected/.test(html), 'Ghost Mode copy states the connection is visible');
});

// ── Typing notifier (throttle only) ────────────────────────────────────────
function notifier(clock) {
  const sent = [];
  const n = GhostMode.createTypingNotifier({ send: (p, f) => sent.push([p, f]), now: () => clock.t });
  return { n, sent };
}

test('notifier: frame carries no name or text', () => {
  const { n, sent } = notifier({ t: 0 });
  n.update('peer', 'secret draft');
  assert.deepStrictEqual(sent, [['peer', { type: 'typing' }]]);
});

test('notifier: empty or whitespace drafts send nothing', () => {
  const { n, sent } = notifier({ t: 0 });
  n.update('peer', '');
  n.update('peer', '   \n');
  assert.deepStrictEqual(sent, []);
  n.update('peer', 'x');
  assert.strictEqual(sent.length, 1, 'control');
});

test('notifier: one frame per interval per peer; reset reopens', () => {
  const clock = { t: 1000 };
  const { n, sent } = notifier(clock);
  n.update('a', 'h');
  clock.t += 2999; n.update('a', 'he');
  assert.strictEqual(sent.length, 1);
  n.update('b', 'x');
  assert.strictEqual(sent.length, 2, 'a different peer has its own interval');
  clock.t += 1; n.update('a', 'hel');
  assert.strictEqual(sent.length, 3);
  n.reset('a'); n.update('a', 'hell');
  assert.strictEqual(sent.length, 4);
});

// ── index.html wiring ──────────────────────────────────────────────────────
test('bundle includes the module', () => {
  assert.ok(entry.includes("import './src/privacy/ghost-mode.js';"));
});

test('index.html: all three send methods ask the checkpoint first', () => {
  for (const [name, channel] of [['sendMessage', "'messages'"], ['sendStored', "'stored'"], ['sendOnChannel', 'channelName']]) {
    assert.ok(extractMethod(name).includes(`if (!this._outboundAllowed(${channel}, dataObj, peerId)) return false;`), name);
  }
});

test('index.html: the connector reads live settings', () => {
  assert.ok(/bridgeConn\.setActivitySettings\(\(\) => settingsRef\.current\);/.test(html));
});

test('index.html: no typing frame is sent outside the notifier', () => {
  const sends = html.match(/sendPresence\([^)]*type:\s*['"]typing['"]/g) || [];
  assert.deepStrictEqual(sends, []);
  assert.ok(/sendPresence\([^)]*type:\s*['"]typing['"]/.test(
    "conn.sendPresence(peerId, { type: 'typing', sender: identity.name });"), 'control: pattern matches the old line');
});

test('index.html: composer feeds the notifier and leaves the decision to the connector', () => {
  assert.ok(/getTypingNotifier\(\)\?\.update\(typingPeer\.fingerprint \|\| String\(activeConvo\), e\.target\.value\);/.test(html));
});

test('index.html: defaults and switches', () => {
  assert.ok(/ghostMode:\s*false,/.test(html), 'ghostMode defaults to false');
  assert.ok(/sendTyping:\s*false/.test(html), 'sendTyping defaults to false');
  assert.ok(/\{ label: "Ghost Mode", key: "ghostMode"/.test(html), 'Ghost Mode switch exists');
  assert.ok(!/key:\s*"readReceipts"/.test(html), 'dead Read Receipts toggle stays gone');
  assert.ok(/settings\.ghostMode === true && html`<button/.test(html), 'Ghost Mode status shows in the list header');
});

test('index.html: typing indicator shows only in the chat it came from', () => {
  assert.ok(/typingFrom === activeConvo/.test(html));
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); }
  }
  console.log(failures ? `\n${failures} failed` : '\nall passed');
  process.exit(failures ? 1 : 0);
})();
