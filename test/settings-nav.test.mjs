/**
 * Settings laid out like AyuGram / exteraGram (BasePreferencesActivity +
 * MainPreferencesActivity, docs/research/messenger-teardown.md): a main page
 * with a header card, search, and category rows in groups; each category is
 * its own page with a back button. Every settings block belongs to exactly
 * one page, and search finds a setting by the words on screen.
 * Run with: node test/settings-nav.test.mjs
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const html = fs.readFileSync(path.join(DIR, '..', 'index.html'), 'utf8');
const entry = fs.readFileSync(path.join(DIR, '..', 'index-entry.js'), 'utf8');
let N = null;
try { require('../src/ui/settings-nav.js'); N = globalThis.GhostLink.SettingsNav; } catch { /* first */ }

let failures = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

test('module loads and is in the bundle', () => {
  assert.ok(N, 'src/ui/settings-nav.js exports GhostLink.SettingsNav');
  assert.ok(entry.includes('./src/ui/settings-nav.js'));
});

test('pages: unique ids, a known group, an icon the app has, a title and a hint', () => {
  const iconStart = html.indexOf('const I = ');
  const icons = new Set([...html.slice(iconStart, iconStart + 15000).matchAll(/^ {4}([a-zA-Z0-9]+): html`<svg/gm)].map((m) => m[1]));
  assert.ok(icons.size > 20, 'icon table found');
  assert.strictEqual(new Set(N.PAGES.map((p) => p.id)).size, N.PAGES.length);
  for (const p of N.PAGES) {
    assert.ok(N.GROUPS.includes(p.group), p.id + ' group');
    assert.ok(icons.has(p.icon), `${p.id}: icon "${p.icon}" exists`);
    assert.ok(p.title && p.hint, p.id);
  }
  for (const g of N.GROUPS) assert.ok(N.PAGES.some((p) => p.group === g), 'group ' + g + ' has pages');
});

test('search terms are words that are really on screen', () => {
  for (const p of N.PAGES) for (const t of p.terms) assert.ok(html.toLowerCase().includes(t.toLowerCase()), `${p.id}: "${t}" is in index.html`);
});

test('search finds a setting by its words, best match first', () => {
  const first = (q) => N.search(q)[0] && N.search(q)[0].page;
  assert.strictEqual(first('typing'), 'privacy');
  assert.strictEqual(first('read receipts'), 'privacy');
  assert.strictEqual(first('TURN'), 'network');
  assert.strictEqual(first('wipe'), 'data');
  assert.strictEqual(first('font'), 'appearance');
  assert.strictEqual(first('whisper'), 'transcription');
  assert.strictEqual(first('pro'), 'license', 'a page title beats a word inside another page');
  assert.deepStrictEqual(N.search(''), []);
  assert.deepStrictEqual(N.search('   '), []);
  assert.deepStrictEqual(N.search('zzzqqq'), []);
  assert.doesNotThrow(() => N.search('(['));
  assert.ok(N.search('a').length <= N.MAX_RESULTS, 'results are capped');
  const r = N.search('backup');
  assert.ok(r.every((x) => typeof x.label === 'string' && N.PAGES.some((p) => p.id === x.page)), 'results name a page and the matched words');
});

// The settings modal, from its header to the version footer.
const start = html.indexOf("?.title || 'Settings'}</h1>");
const end = html.indexOf('GhostLink v0.0.2 · End-to-end encrypted', start);
const modal = html.slice(start, end);

test('every top-level settings block is on exactly one page', () => {
  assert.ok(start > 0 && end > start, 'settings modal found');
  const lines = modal.split('\n');
  const tops = [];
  lines.forEach((l, i) => {
    if (/^ {18}<(div|section)[ >]/.test(l)) tops.push(lines.slice(i, i + 3).join('\n')); // a style can start two lines down
  });
  assert.ok(tops.length >= 15, 'found the blocks (' + tops.length + ')');
  const ungated = tops.filter((t) => !/pageStyle\('[a-z]+'/.test(t) && !/aria-label="Back to settings"|role="search"|data-settings-main/.test(t));
  assert.deepStrictEqual(ungated.map((t) => t.split('\n')[0].trim().slice(0, 80)), [], 'blocks with no page');
  const used = new Set([...modal.matchAll(/pageStyle\('([a-z]+)'/g)].map((m) => m[1]));
  for (const p of N.PAGES) assert.ok(used.has(p.id), `page ${p.id} shows at least one block`);
  for (const id of used) assert.ok(N.PAGES.some((p) => p.id === id), `pageStyle('${id}') is a listed page`);
});

test('main page: header card, search, grouped category rows; pages have a back button', () => {
  assert.match(modal, /aria-label="Search settings"/);
  assert.match(modal, /data-settings-main/);
  assert.match(modal, /SettingsNav\.PAGES\.filter\(\(p\) => p\.group === g\)/, 'rows are drawn from the registry, by group');
  assert.match(html.slice(start - 1500, end), /aria-label="Back to settings"/, "the page header has a back button");
  assert.match(html.slice(start - 1500, end), /setSettingsPage\(null\)/);
});

test('opening Settings starts on the main page; "Renew License" opens the license page', () => {
  assert.match(html, /useEffect\(\(\) => \{\s*if \(showSettings\) \{ ?setSettingsPage\(settingsOpenTo\.current\);/, 'open resets to the requested page (main by default)');
  assert.match(html, /settingsOpenTo\.current = 'license';setShowExpiryModal\(false\);setShowSettings\(true\);/);
});

test('Escape on a page goes back to the main page first', () => {
  assert.match(html, /if \(settingsPageRef\.current\) \{ ?setSettingsPage\(null\);/, "the keydown handler is long-lived, so it reads a ref");
});

for (const [n, f] of tests) {
  try { await f(); console.log('  ok  ' + n); } catch (e) { failures++; console.log('  FAIL ' + n + '\n       ' + (e && e.message).slice(0, 600)); }
}
if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall passed');
