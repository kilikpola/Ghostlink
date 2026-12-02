/**
 * Settings -> Appearance -> Font applies to buttons and form controls too
 * (docs/ROADMAP.md, Phase F loose end: "buttons still use JetBrains Mono
 * whatever the font setting").
 *
 * Two causes: browsers give button / input / select / textarea their own
 * font instead of inheriting it, and the shared Btn (and a few overlays)
 * hard-coded JetBrains Mono. Monospace stays where it means something:
 * recovery-phrase fields, ghost addresses and codes.
 * Run with: node test/font-follow.test.mjs
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(DIR, '..', 'index.html'), 'utf8');

let failures = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

const MONO = "'JetBrains Mono', monospace";
// Where a fixed monospace face is right (identifiers). The crash and
// missing-WebCrypto screens, which run before settings exist, are skipped by
// context in fixedMonoLines().
const ALLOWED = [
  /WebkitTextSecurity/, // recovery-phrase fields
  /ghostAddress/, // a ghost address
  /type <strong/, // the word to type (REPLACE)
  /aria-label="Type REPLACE/, // its input
  /letterSpacing: 1, color: th\.accent, lineHeight: 1\.8/, // a pairing code
  /font: \{ primary: .*mono: /, // the theme's mono token itself
];

function fixedMonoLines() {
  const lines = html.split('\n');
  const out = [];
  lines.forEach((l, i) => {
    if (!l.includes(MONO)) return;
    // The crash fallback is plain React.createElement, outside the app tree.
    const ctx = lines.slice(Math.max(0, i - 14), i + 4).join('\n');
    if (/class ErrorBoundary/.test(ctx) || /GhostLink Error/.test(ctx)) return;
    if (/WebCrypto Required/.test(ctx)) return;
    if (l.includes('fontStack(settings.appFont)')) return; // the fallback when Appearance has not loaded
    if (ALLOWED.some((re) => re.test(l))) return;
    out.push(`${i + 1}: ${l.trim().slice(0, 110)}`);
  });
  return out;
}

test('form controls inherit the chosen font', () => {
  assert.match(html, /:where\(button, input, select, textarea\) \{ font-family: inherit; \}/,
    'globalCSS sets font-family: inherit on button, input, select and textarea (low specificity, so inline styles still win)');
});

test('the shared Btn does not hard-code a font', () => {
  const i = html.indexOf('const Btn = ');
  assert.ok(i > 0, 'Btn found');
  const body = html.slice(i, html.indexOf('</button>`;', i));
  assert.ok(!body.includes(MONO), 'Btn has no fixed JetBrains Mono');
});

test('the call screen follows the setting (it renders outside the main tree)', () => {
  const i = html.indexOf('const callPeerId = callConnectionRef.current?.__peerId;');
  assert.ok(i > 0);
  const screen = html.slice(i, i + 900);
  assert.match(screen, /fontFamily: appFontStack/, 'the call screen uses the chosen font');
});

test('no other fixed monospace outside identifiers', () => {
  const left = fixedMonoLines();
  assert.deepStrictEqual(left, [], 'fixed JetBrains Mono left in interface text:\n' + left.join('\n'));
});

test('control: the scan finds a planted fixed font', () => {
  const planted = html.replace('const Btn = ', `const Planted = html\`<button style=\${{ fontFamily: "${MONO}" }}>x</button>\`;\n  const Btn = `);
  const lines = planted.split('\n').filter((l) => l.includes(MONO) && l.includes('Planted'));
  assert.strictEqual(lines.length, 1);
  assert.ok(!ALLOWED.some((re) => re.test(lines[0])), 'a planted button is not on the allowed list');
});

test('identifiers stay monospace', () => {
  assert.ok(html.split('\n').filter((l) => l.includes(MONO) && /WebkitTextSecurity/.test(l)).length >= 3, 'recovery-phrase fields');
  assert.ok(html.split('\n').some((l) => l.includes(MONO) && /ghostAddress/.test(l)), 'ghost address');
});

for (const [n, f] of tests) {
  try { await f(); console.log('  ok  ' + n); } catch (e) { failures++; console.log('  FAIL ' + n + '\n       ' + (e && e.message)); }
}
if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall passed');
