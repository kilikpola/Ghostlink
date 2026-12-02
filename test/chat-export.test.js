/**
 * C2 (docs/ROADMAP.md): readable HTML export of ONE chat.
 * Run with: node test/chat-export.test.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const entry = fs.readFileSync(path.join(__dirname, '..', 'index-entry.js'), 'utf8');
let CE = null;
try { require('../src/data/chat-export.js'); CE = globalThis.GhostLink.ChatExport; } catch (e) { /* first */ }
let failures = 0;
const t = (name, fn) => { try { fn(); console.log('  ok  ' + name); } catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); } };

const blocks = [
  { sender: 'Ana', isReceived: true, ts: 1, content: '<script>alert(1)</script> & "quotes"', hash: 'HASHAAAA' },
  { sender: 'me', ts: 2, content: 'v2 text', editedAt: 3, versions: [{ content: 'v1 <b>', ts: 2 }, { content: 'v2 text', ts: 3 }], hash: 'HASHBBBB' },
  { sender: 'me', ts: 4, destroyed: true, content: '' },
  { sender: 'me', ts: 5, type: 'file', content: 'plan.pdf', meta: { fileSize: 2048 } },
];
const page = () => CE.toHtml({ title: 'Ana <x>', myName: 'me', blocks, exportedAt: 9, formatTime: (ts) => 'T' + ts });

t('module loads', () => assert.ok(CE));
t('all text escaped: nothing can become markup', () => {
  const h = page();
  assert.ok(!h.includes('<script>alert(1)</script>'));
  assert.ok(h.includes('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;quotes&quot;'));
  assert.ok(h.includes('Ana &lt;x&gt;') && !h.includes('Ana <x>'));
  assert.ok(h.includes('v1 &lt;b&gt;'));
});
t('a CSP with no script source, no referrer', () => {
  const h = page();
  assert.ok(h.includes(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`));
  assert.ok(!/<script\b/i.test(h), 'no script element at all');
});
t('edits, self-destruct, files, and the not-encrypted notice', () => {
  const h = page();
  assert.ok(h.includes('Edit history (2 versions)') && h.includes('Original') && h.includes('edited'));
  assert.ok(h.includes('Self-destructed'));
  assert.ok(h.includes('File: plan.pdf (2.0 KB)'));
  assert.ok(/not encrypted/.test(h));
  assert.ok(!h.includes('HASHAAAA'), 'hashes are not part of the readable export');
});
t('bundle includes the module', () => assert.ok(entry.includes("import './src/data/chat-export.js';")));
t('index.html: exports the open chat only, as HTML', () => {
  const i = html.indexOf('  const exportChat = () => {');
  const body = html.slice(i, html.indexOf('\n  };', i));
  assert.ok(/ChatExport\.toHtml\(\{ title: chatTitle, myName: identity\?\.name, blocks: exportBlocks/.test(body));
  assert.ok(/getChatBlocksForExport\(\)/.test(body));
  assert.ok(!/JSON\.stringify\(blocksToExport/.test(body), 'the all-chats JSON dump is gone');
  assert.ok(/JSON\.stringify\(blocksToExport/.test('const data = JSON.stringify(blocksToExport, null, 2);'), 'control');
});
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
