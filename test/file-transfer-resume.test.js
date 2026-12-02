/**
 * E4 (docs/ROADMAP.md): resumable transfers — the parts the two-wire harness
 * (test/file-transfer-harness.test.mjs, scenarios 2 and 2b) does not pin.
 * Run with: node test/file-transfer-resume.test.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const ft = fs.readFileSync(path.join(__dirname, '..', 'src', 'p2p', 'file-transfer.js'), 'utf8');
let failures = 0;
const t = (name, fn) => { try { fn(); console.log('  ok  ' + name); } catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); } };

const allowLine = /\[('file-[a-z]+'(?:, 'file-[a-z]+')*)\]\.includes\(parsed\.type\)/.exec(html);
const allowed = allowLine ? allowLine[1].split(', ').map((x) => x.slice(1, -1)) : [];
const sent = [...new Set([...ft.matchAll(/type: '(file-[a-z]+)'/g)].map((m) => m[1]))];

t('the bridge connector routes every frame type the module sends', () => {
  assert.ok(sent.length >= 7, `found the module's frame types (${sent.join(', ')})`);
  const missing = sent.filter((x) => !allowed.includes(x));
  assert.deepStrictEqual(missing, [], 'missing from the connector allowlist (they would reach the chat handler instead)');
});
t('control: the check notices a type the connector does not route', () => {
  assert.ok(!allowed.includes('file-teleport'));
  assert.ok(allowed.includes('file-resume'), 'file-resume is routed (it was not, and resume failed only on the bridge path)');
});
t('resume is negotiated: offered in file-meta, granted in the accepted ack', () => {
  assert.ok(/type: 'file-meta', transferId: id, sealed, resume: true/.test(ft));
  assert.ok(/stage: 'accepted', v: 2, \.\.\.\(st\.resumable \? \{ resume: true \} : \{\}\)/.test(ft));
  assert.ok(/out\.resumable = data\.resume === true;/.test(ft));
});
t('without resume on both sides, a disconnect still ends the transfer as before', () => {
  assert.ok(/if \(st\.resumable\) this\._suspend\(st\);\s*else this\._closeIncoming\(st, 'peer disconnected'/.test(ft));
  assert.ok(/if \(out\.resumable && out\.accepted && !out\.complete\) \{[\s\S]{0,120}\} else \{\s*this\._endOutgoing\(out, 'peer disconnected', 'DISCONNECTED'\);/.test(ft));
});
t('a resume for a transfer the receiver no longer has is always answered', () => {
  assert.ok(/reason: 'the receiver no longer has this transfer'/.test(ft));
});
t('the app says a paused send will continue', () => {
  assert.ok(/entry\.status === 'paused'\) return `Paused \$\{entry\.name\}/.test(html));
});
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
