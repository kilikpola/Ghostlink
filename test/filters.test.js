/**
 * B3 (docs/ROADMAP.md): local message filters.
 * Run with: node test/filters.test.js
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

let F = null;
try { require('../src/messaging/filters.js'); F = globalThis.GhostLink.Filters; } catch (e) { /* first test */ }

const kw = (pattern, extra = {}) => ({ id: pattern, pattern, scope: 'all', ...extra });

test('module loads', () => assert.ok(F, 'src/messaging/filters.js must define GhostLink.Filters'));

test('keyword: literal, case-sensitive unless asked', () => {
  assert.strictEqual(F.hidesText('buy CRYPTO now', [kw('CRYPTO')]), true);
  assert.strictEqual(F.hidesText('buy crypto now', [kw('CRYPTO')]), false, 'case-sensitive by default');
  assert.strictEqual(F.hidesText('buy crypto now', [kw('CRYPTO', { caseInsensitive: true })]), true);
  assert.strictEqual(F.hidesText('a.b', [kw('.')]), true, 'keyword dot is literal...');
  assert.strictEqual(F.hidesText('ab', [kw('.')]), false, '...not "any character"');
});

test('regex and reversed', () => {
  assert.strictEqual(F.hidesText('call 555-1234', [kw('\\d{3}-\\d{4}', { regex: true })]), true);
  assert.strictEqual(F.hidesText('hello', [kw('urgent', { reversed: true })]), true, 'reversed hides non-matching');
  assert.strictEqual(F.hidesText('urgent: hi', [kw('urgent', { reversed: true })]), false);
});

test('scope, enabled, and invalid patterns', () => {
  assert.strictEqual(F.hidesText('spam', [kw('spam', { scope: 'chatA' })], 'chatA'), true);
  assert.strictEqual(F.hidesText('spam', [kw('spam', { scope: 'chatA' })], 'chatB'), false, 'other chat unaffected');
  assert.strictEqual(F.hidesText('spam', [kw('spam', { enabled: false })]), false);
  assert.ok(F.compile(kw('(', { regex: true })).error, 'broken regex reported');
  assert.strictEqual(F.hidesText('(', [kw('(', { regex: true })]), false, 'broken regex hides nothing');
  assert.ok(F.compile(kw('x'.repeat(F.MAX_PATTERN + 1))).error, 'over-long pattern refused');
});

test('only the first MAX_TEXT characters are tested', () => {
  const late = 'a'.repeat(F.MAX_TEXT) + 'needle';
  assert.strictEqual(F.hidesText(late, [kw('needle')]), false);
  assert.strictEqual(F.hidesText('needle' + late, [kw('needle')]), true, 'control');
});

test('blocks: own messages and non-text never hidden; count kept', () => {
  const blocks = [
    { sender: 'me', type: 'text', content: 'spam' },
    { sender: 'x', type: 'text', content: 'spam' },
    { sender: 'x', type: 'file', content: 'spam.zip' },
    { sender: 'x', type: 'text', content: 'fine' },
  ];
  const r = F.partition(blocks, [kw('spam')], 'c', 'me');
  assert.strictEqual(r.hidden, 1);
  assert.deepStrictEqual(r.shown.map((b) => b.content), ['spam', 'spam.zip', 'fine']);
});

test('export / import round-trip, validation, diff', () => {
  const list = [kw('a'), kw('b', { regex: true, scope: 'c1' })];
  const back = F.importFilters(F.exportFilters(list));
  assert.deepStrictEqual(back.errors, []);
  assert.deepStrictEqual(back.filters.map((f) => [f.id, f.regex, f.scope]), [['a', false, 'all'], ['b', true, 'c1']]);
  const bad = F.importFilters(JSON.stringify({ ghostlinkFilters: 1, filters: [{ id: 'x', pattern: '(', regex: true }, { pattern: 'no id' }, kw('ok'), kw('ok')] }));
  assert.strictEqual(bad.filters.length, 1);
  assert.strictEqual(bad.errors.length, 3);
  assert.deepStrictEqual(F.importFilters('nope').errors, ['Not valid JSON']);
  assert.deepStrictEqual(F.importFilters('{"filters":[]}').errors, ['Not a GhostLink filter export']);
  assert.deepStrictEqual(F.diff([kw('a'), kw('b')], [kw('a', { caseInsensitive: true }), kw('c')]), { added: 1, removed: 1, updated: 1 });
});

test('bundle includes the module', () => assert.ok(entry.includes("import './src/messaging/filters.js';")));

test('index.html: message list goes through the filters, with a visible count', () => {
  assert.ok(/Filters\.partition\(muteView\.shown, settings\.messageFilters, activeConvo, identity\?\.name\)/.test(html));
  assert.ok(/filterView\.hidden > 0 && html`<div role="status"/.test(html));
});

test('index.html: filtered incoming messages raise no sound, notification or unread', () => {
  assert.ok(/const filteredOut = msgType === 'text' && window\.GhostLink\?\.Filters\?\.hidesText\(content, settingsRef\.current\.messageFilters, convoKey\) === true;/.test(html));
  assert.ok(/if \(!filteredOut && msgType !== 'edit'\) alertIncoming\(convoKey, peerId\);/.test(html), 'B5 also silences edits');
});

test('index.html: settings section to add, remove, import and export', () => {
  assert.ok(/aria-labelledby="filters-heading"/.test(html));
  assert.ok(/Filters\.exportFilters\(settings\.messageFilters\)/.test(html));
  assert.ok(/Filters\.importFilters\(filterImportText\)/.test(html));
  assert.ok(/Filters\.diff\(settings\.messageFilters, /.test(html), 'import shows what changes before applying');
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); }
  }
  console.log(failures ? `\n${failures} failed` : '\nall passed');
  process.exit(failures ? 1 : 0);
})();
