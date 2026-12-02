/**
 * B8 (docs/ROADMAP.md): Message Shot draws only message text, redacted by
 * default. Run with: node test/message-shot.test.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const entry = fs.readFileSync(path.join(__dirname, '..', 'index-entry.js'), 'utf8');
let MS = null;
try { require('../src/messaging/message-shot.js'); MS = globalThis.GhostLink.MessageShot; } catch (e) { /* first */ }
let failures = 0;
const t = (name, fn) => { try { fn(); console.log('  ok  ' + name); } catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); } };

const blocks = [
  { sender: 'Ana', isReceived: true, remoteHash: 'deadbeefcafe', hash: 'aa11', content: 'see you at 6', ts: 1700000000000, type: 'text' },
  { sender: 'me', hash: 'bb22', prevHash: 'aa11', content: 'ok!', ts: 1700000060000, type: 'text', meta: { selfDestruct: 30 }, editedAt: 5 },
  { sender: 'me', hash: 'cc33', content: 'gone', type: 'text', destroyed: true },
];
const measure = (s) => s.length * 8;
/** A canvas context that records every string it is asked to draw. */
function recorder() { const drawn = []; return { drawn, ctx: { fillRect() {}, beginPath() {}, roundRect() {}, fill() {}, fillText: (s) => drawn.push(s) } }; }
const theme = { bg: '#000', mine: '#111', theirs: '#222', text: '#fff', mineText: '#000', muted: '#888', font: 'sans-serif' };
const render = (opts) => { const r = recorder(); MS.draw(r.ctx, MS.layout(MS.prepare(blocks, { myName: 'me', ...opts }), 400, measure), theme); return r.drawn; };

t('module loads', () => assert.ok(MS));
t('default is redacted: You / Them, no times, text only', () => {
  const drawn = render({});
  assert.deepStrictEqual(drawn, ['Them', 'see you at 6', 'You', 'ok!', 'edited']);
});
t('names and times only when chosen', () => {
  const drawn = render({ showNames: true, showTimes: true, formatTime: (ts) => 'T' + ts });
  assert.ok(drawn.includes('Ana') && drawn.includes('me') && drawn.includes('T1700000000000'));
});
t('never draws hashes or other block fields', () => {
  const all = render({ showNames: true, showTimes: true }).join('\n');
  for (const s of ['deadbeefcafe', 'aa11', 'bb22', 'cc33', 'gone', 'selfDestruct']) assert.ok(!all.includes(s), s);
  assert.ok(render({}).join('').includes('see you'), 'control: the scan sees drawn text');
});
t('long lines wrap inside the bubble', () => {
  const lines = MS.wrap('word '.repeat(40).trim(), 100, measure);
  assert.ok(lines.length > 1 && lines.every((l) => measure(l) <= 100));
  assert.deepStrictEqual(MS.wrap('x'.repeat(30), 80, measure), ['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(10)]);
});
t('bundle includes the module', () => assert.ok(entry.includes("import './src/messaging/message-shot.js';")));
t('index.html: menu item, redaction toggles off by default, copy and save', () => {
  assert.ok(/label: "Message Shot", action: \(\) => \{openShot\(msgContext\)/.test(html));
  assert.ok(/const \[shotOpts, setShotOpts\] = useState\(\{ count: 0, showNames: false, showTimes: false \}\);/.test(html));
  assert.ok(/new ClipboardItem\(\{ 'image\/png': blob \}\)/.test(html));
  assert.ok(/a\.download = 'ghostlink-message\.png';/.test(html));
  assert.ok(/<dialog ref=\$\{shotDlgRef\} aria-labelledby="shot-title"/.test(html));
});
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
