/**
 * Phase F (docs/ROADMAP.md): appearance and message gestures.
 * Run with: node test/appearance.test.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const entry = fs.readFileSync(path.join(__dirname, '..', 'index-entry.js'), 'utf8');
const backup = fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'backup.js'), 'utf8');
let A = null;
try { require('../src/ui/appearance.js'); A = globalThis.GhostLink.Appearance; } catch (e) { /* first */ }
let failures = 0;
const t = (name, fn) => { try { fn(); console.log('  ok  ' + name); } catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); } };

function lum(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

t('module loads', () => assert.ok(A));
t('fonts: every choice is a bundled family or the system stack; unknown falls back', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'vendor', 'fonts', 'fonts.css'), 'utf8');
  for (const [k, f] of Object.entries(A.FONTS)) {
    const fam = /^'([^']+)'/.exec(f.stack);
    if (fam) assert.ok(css.includes(`font-family: '${fam[1]}'`), `${k}: ${fam[1]} is vendored`);
  }
  assert.strictEqual(A.fontStack('comic-sans'), A.FONTS.mono.stack);
});
t('bubble radius is clamped, the tail corner stays small', () => {
  assert.strictEqual(A.bubbleRadius(true, 14), '14px 14px 4px 14px');
  assert.strictEqual(A.bubbleRadius(false, 14), '14px 14px 14px 4px');
  assert.strictEqual(A.bubbleRadius(true, 99), '22px 22px 4px 22px');
  assert.strictEqual(A.bubbleRadius(true, 1), '4px 4px 4px 4px');
  assert.strictEqual(A.bubbleRadius(true, 'x'), '14px 14px 4px 14px');
});
t('density, double-tap and accents normalise unknown values', () => {
  assert.strictEqual(A.density('compact').avatar, 30);
  assert.strictEqual(A.density('huge'), A.DENSITY.comfortable);
  assert.strictEqual(A.doubleTapAction('delete'), 'none');
  assert.strictEqual(A.doubleTapAction('reply'), 'reply');
  assert.strictEqual(A.chatAccent({ c1: 'sky' }, 'c1'), '#5AB8FF');
  assert.strictEqual(A.chatAccent({ c1: '#000' }, 'c1'), null, 'only listed accents');
  assert.strictEqual(A.chatAccent({}, 'toString'), null);
  assert.deepStrictEqual(A.withChatAccent({ chatAccents: { c1: 'sky' } }, 'c1', 'default').chatAccents, {});
});
t('every accent is at least 3:1 on the dark surfaces', () => {
  for (const [name, hex] of Object.entries(A.ACCENTS)) {
    if (!hex) continue;
    for (const bg of ['#0B0F17', '#151B26', '#1F2733']) assert.ok(ratio(hex, bg) >= 3, `${name} on ${bg}: ${ratio(hex, bg).toFixed(2)}`);
  }
});
t('a reply swipe is a leftward, mostly horizontal drag past the threshold', () => {
  assert.strictEqual(A.isReplySwipe(-80, 10), true);
  assert.strictEqual(A.isReplySwipe(-40, 0), false, 'too short');
  assert.strictEqual(A.isReplySwipe(-80, 70), false, 'that is a scroll');
  assert.strictEqual(A.isReplySwipe(80, 0), false, 'wrong direction');
});
t('bundle includes the module; backups carry the new preferences', () => {
  assert.ok(entry.includes("import './src/ui/appearance.js';"));
  for (const k of ['appFont', 'bubbleRadius', 'listDensity', 'doubleTapAction', 'swipeToReply', 'chatAccents']) assert.ok(backup.includes(`'${k}'`), k);
});
t('index.html: font, radius, density and accents come from the settings', () => {
  assert.ok(/const appFontStack = window\.GhostLink\?\.Appearance \? window\.GhostLink\.Appearance\.fontStack\(settings\.appFont\)/.test(html) && /height: \"100vh\", background: th\.bg, color: th\.text, fontFamily: appFontStack/.test(html), 'the root takes the font from the setting');
  assert.ok((html.match(/Appearance\.bubbleRadius\(/g) || []).length >= 2, 'text and voice bubbles');
  assert.ok(/Appearance\.density\(settings\.listDensity\)/.test(html));
  assert.ok(/Appearance\.chatAccent\(settings\.chatAccents, activeConvo\)/.test(html));
  assert.ok(!/borderRadius: isMe \? "14px 14px 4px 14px"/.test(html), 'no fixed bubble radius left');
});
t('index.html: double-click action and swipe to reply', () => {
  assert.ok(/onDoubleClick=\$\{\(e\) => onMessageDoubleTap\(e, msg\)\}/.test(html));
  assert.ok(/Appearance\.isReplySwipe\(/.test(html));
  assert.ok(/aria-labelledby="appearance-heading"/.test(html), 'an Appearance settings section');
});
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
