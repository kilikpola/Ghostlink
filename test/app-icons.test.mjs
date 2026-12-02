/**
 * App icon variants (docs/ROADMAP.md Phase F loose end). Desktop only: the
 * main process owns the list (electron/src/app-icons.js), applies the choice
 * to the window, tray and macOS dock, and keeps it in its own config store.
 * Run with: node test/app-icons.test.mjs
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(DIR, '..');
const require = createRequire(import.meta.url);
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const html = read('index.html');
const main = read('electron/src/main.js');
const preload = read('electron/src/preload.js');
const tray = read('electron/src/tray.js');
let A = null;
try { A = require('../electron/src/app-icons.js'); } catch { /* first */ }

let failures = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

test('module loads', () => assert.ok(A, 'electron/src/app-icons.js'));

test('variants: unique ids, labels, colours; classic first and is the default', () => {
  assert.ok(A.VARIANTS.length >= 4);
  assert.strictEqual(A.VARIANTS[0].id, 'classic');
  assert.strictEqual(A.DEFAULT, 'classic');
  assert.strictEqual(new Set(A.VARIANTS.map((v) => v.id)).size, A.VARIANTS.length);
  for (const v of A.VARIANTS) {
    assert.match(v.id, /^[a-z]+$/);
    assert.ok(v.label && v.label.length <= 16, v.id + ' label');
    assert.match(v.tile, /^#[0-9A-Fa-f]{6}$/);
    assert.match(v.mark, /^#[0-9A-Fa-f]{6}$/);
  }
});

test('the mark stands out from its tile (contrast at least 3:1)', () => {
  const lum = (hex) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  for (const v of A.VARIANTS) {
    const [a, b] = [lum(v.tile), lum(v.mark)].sort((x, y) => y - x);
    assert.ok((a + 0.05) / (b + 0.05) >= 3, `${v.id}: ${((a + 0.05) / (b + 0.05)).toFixed(2)}:1`);
  }
});

test('isVariant accepts listed ids only', () => {
  for (const v of A.VARIANTS) assert.strictEqual(A.isVariant(v.id), true);
  for (const bad of ['', 'Classic', '../icon', '__proto__', 'constructor', 'toString', null, undefined, 7, {}, ['classic']]) assert.strictEqual(A.isVariant(bad), false, String(bad));
});

test('svg() draws the tile and mark colours; the discreet icon has no ghost', () => {
  for (const v of A.VARIANTS) {
    const svg = A.svg(v.id);
    assert.ok(svg.startsWith('<svg') && svg.includes(v.tile) && svg.includes(v.mark), v.id);
  }
  const discreet = A.VARIANTS.find((v) => v.discreet);
  assert.ok(discreet, 'there is a discreet variant');
  assert.ok(!A.svg(discreet.id).includes('243Q160 269'), 'the discreet icon does not draw the ghost body');
  assert.throws(() => A.svg('nope'));
});

test('every variant ships a PNG at every size, with the right dimensions', () => {
  for (const v of A.VARIANTS) {
    for (const size of A.SIZES) {
      const f = A.file(v.id, size, path.join(ROOT, 'electron', 'src'));
      assert.ok(fs.existsSync(f), 'missing ' + path.relative(ROOT, f));
      const b = fs.readFileSync(f);
      assert.ok(b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), f + ' is a PNG');
      assert.deepStrictEqual([b.readUInt32BE(16), b.readUInt32BE(20)], [size, size], f + ' size');
    }
  }
});

test('main process: stored choice, validated IPC, applied to window, tray and dock', () => {
  assert.match(main, /require\('\.\/app-icons'\)/);
  assert.match(main, /appIcon: AppIcons\.DEFAULT/, 'store default');
  assert.match(main, /ipcMain\.handle\('app-icon-get'/);
  assert.match(main, /ipcMain\.handle\('app-icon-set', \(_e, id\) => \{\s*if \(!AppIcons\.isVariant\(id\)\)/, 'set refuses anything not listed, before anything else');
  assert.match(main, /mainWindow\.setIcon\(/, 'window');
  assert.match(main, /app\.dock\?\.setIcon\(/, 'macOS dock');
  assert.match(main, /setTrayIcon\(/, 'tray');
  assert.match(tray, /function setTrayIcon\(/);
  assert.match(tray, /setTrayIcon,/, 'tray exports it');
});

test('preload: appIcon.get / set over allow-listed channels only', () => {
  const inv = preload.slice(preload.indexOf('const INVOKE_CHANNELS'), preload.indexOf('];', preload.indexOf('const INVOKE_CHANNELS')));
  assert.ok(inv.includes("'app-icon-get'") && inv.includes("'app-icon-set'"));
  assert.match(preload, /appIcon: \{\s*get: \(\) => secureInvoke\('app-icon-get'\),\s*set: \(id\) => secureInvoke\('app-icon-set', id\),/);
});

test('settings: an App icon choice, shown only in the desktop app', () => {
  assert.match(html, /role="radiogroup" aria-label="App icon"/);
  assert.match(html, /window\.ghostlink\?\.appIcon/, 'gated on the desktop bridge');
  assert.match(html, /ghostlink\.appIcon\.set\(/);
});

for (const [n, f] of tests) {
  try { await f(); console.log('  ok  ' + n); } catch (e) { failures++; console.log('  FAIL ' + n + '\n       ' + (e && e.message)); }
}
if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall passed');
