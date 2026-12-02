/**
 * A5 (docs/ROADMAP.md): the mailbox receipt says what it proves. The
 * recipient's app deposits the receipt automatically at its next mailbox poll
 * (gmp-core/src/storage/store-forward.ts), so it proves pickup, not reading.
 * Run with: node test/mailbox-wording.test.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const sfDoc = fs.readFileSync(path.join(__dirname, '..', 'gmp-core', 'src', 'storage', 'store-forward.ts'), 'utf8');
const one = (name) => { const m = new RegExp(`^const ${name} = \\{[\\s\\S]*?^\\};`, 'm').exec(html); assert.ok(m, name); return new Function(`return ${m[0].replace(/^const \w+ = /, '').replace(/;$/, '')}`)(); };

let failures = 0;
const t = (name, fn) => { try { fn(); console.log('  ok  ' + name); } catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); } };

t('premise: the receipt is deposited at the next poll, not on reading', () => {
  assert.ok(/the recipient deposits a sealed receipt[\s\S]{0,80}\(at its next poll\)/.test(sfDoc));
});
t('label says picked up', () => assert.strictEqual(one('SF_STATE_LABELS').delivered, 'picked up'));
t('explanation says it is not a read receipt', () => {
  const title = one('SF_STATE_TITLES').delivered;
  assert.ok(!/opened it/.test(title), title);
  assert.ok(/doesn.t mean they.ve read it/.test(title), title);
  assert.ok(/opened it/.test('The recipient opened it and its sealed receipt came back.'), 'control');
});
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
