/**
 * C3 (docs/ROADMAP.md): received files kept in memory under a cap.
 * Run with: node test/attachment-store.test.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const entry = fs.readFileSync(path.join(__dirname, '..', 'index-entry.js'), 'utf8');
let AS = null;
try { require('../src/data/attachment-store.js'); AS = globalThis.GhostLink.AttachmentStore; } catch (e) { /* first */ }
let failures = 0;
const t = (name, fn) => { try { fn(); console.log('  ok  ' + name); } catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); } };
const store = (cap) => { const revoked = []; return { s: AS.createStore({ capBytes: cap, revoke: (u) => revoked.push(u) }), revoked }; };

t('module loads', () => assert.ok(AS));
t('under the cap nothing is released', () => {
  const { s, revoked } = store(100);
  assert.deepStrictEqual(s.add({ id: 'a', size: 40, url: 'u:a' }), []);
  assert.deepStrictEqual(s.add({ id: 'b', size: 60, url: 'u:b' }), []);
  assert.deepStrictEqual(revoked, []);
  assert.deepStrictEqual(s.usage(), { bytes: 100, count: 2, cap: 100 });
});
t('over the cap the oldest go first, and their URLs are revoked', () => {
  const { s, revoked } = store(100);
  s.add({ id: 'a', size: 40, url: 'u:a' });
  s.add({ id: 'b', size: 40, url: 'u:b' });
  assert.deepStrictEqual(s.add({ id: 'c', size: 50, url: 'u:c' }), ['a']);
  assert.deepStrictEqual(revoked, ['u:a']);
  assert.strictEqual(s.usage().bytes, 90);
});
t('the newest file is kept even if it alone is over the cap', () => {
  const { s } = store(100);
  s.add({ id: 'a', size: 10, url: 'u:a' });
  assert.deepStrictEqual(s.add({ id: 'big', size: 500, url: 'u:big' }), ['a']);
  assert.deepStrictEqual(s.usage(), { bytes: 500, count: 1, cap: 100 });
});
t('lowering the cap releases; remove revokes', () => {
  const { s, revoked } = store(1000);
  s.add({ id: 'a', size: 300, url: 'u:a' });
  s.add({ id: 'b', size: 300, url: 'u:b' });
  assert.deepStrictEqual(s.setCap(400), ['a']);
  assert.strictEqual(s.remove('b'), true);
  assert.deepStrictEqual(revoked, ['u:a', 'u:b']);
});
t('cap from settings: listed choices only, default 250 MB', () => {
  assert.strictEqual(AS.capBytes({}), 250 * AS.MB);
  assert.strictEqual(AS.capBytes({ attachmentCapMB: 100 }), 100 * AS.MB);
  assert.strictEqual(AS.capBytes({ attachmentCapMB: 1000 }), 250 * AS.MB, 'over-large values fall back');
  assert.strictEqual(AS.capBytes({ attachmentCapMB: 7 }), 250 * AS.MB);
});
t('bundle includes the module', () => assert.ok(entry.includes("import './src/data/attachment-store.js';")));
t('index.html: received files go through the store; released ones say so', () => {
  assert.ok(/const released = getAttachmentStore\(\)\?\.add\(\{ id: fileId, size: file\.size, url: file\.url \}\) \|\| \[\];/.test(html));
  assert.ok(/released\.includes\(f\.id\) \? \{ \.\.\.f, url: null, packBlob: null, released: true \} : f/.test(html), 'a released file loses its URL, and a sticker pack its Blob');
  assert.ok(/removed to stay under the \$\{/.test(html));
});
t('index.html: downloading no longer kills the link; no "undefined chunks"', () => {
  assert.ok(!/download=\$\{f\.name\} onClick=\$\{\(e\) => \{e\.stopPropagation\(\);setTimeout\(\(\) => URL\.revokeObjectURL\(f\.url\), 1000\);\}\}/.test(html));
  assert.ok(!/\$\{f\.from\} · \$\{f\.chunks\} chunks/.test(html));
});
t('index.html: cap setting with live usage', () => {
  assert.ok(/attachmentCapMB: 250,/.test(html));
  assert.ok(/aria-labelledby="received-files-heading"/.test(html));
});
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
