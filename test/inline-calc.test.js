/**
 * B9 (docs/ROADMAP.md): inline calculator in the composer.
 * Run with: node test/inline-calc.test.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const entry = fs.readFileSync(path.join(__dirname, '..', 'index-entry.js'), 'utf8');
const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'messaging', 'inline-calc.js'), 'utf8');
let C = null;
try { require('../src/messaging/inline-calc.js'); C = globalThis.GhostLink.InlineCalc; } catch (e) { /* first */ }
let failures = 0;
const t = (name, fn) => { try { fn(); console.log('  ok  ' + name); } catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); } };

t('module loads', () => assert.ok(C));
t('arithmetic, precedence, powers, parentheses', () => {
  for (const [e, v] of [['12*3', 36], ['2+3*4', 14], ['(2+3)*4', 20], ['2^3^2', 512], ['-3+5', 2], ['7/2', 3.5], ['3 × 4', 12], ['9 ÷ 3', 3]]) {
    assert.strictEqual(C.evaluate(e), v, e);
  }
});
t('percentages and k', () => {
  assert.strictEqual(C.evaluate('200+10%'), 220);
  assert.strictEqual(C.evaluate('200-10%'), 180);
  assert.strictEqual(C.evaluate('10%*50'), 5);
  assert.strictEqual(C.evaluate('2.5k'), 2500);
});
t('rejects what is not arithmetic, without eval', () => {
  for (const e of ['', 'abc', '2+', '(1+2', '1/0', 'alert(1)', '2**3', '1e3', 'x'.repeat(200)]) assert.strictEqual(C.evaluate(e), null, e);
  assert.ok(!/\beval\s*\(|new Function/.test(src), 'no eval or Function in the calculator');
});
t('suggest: only after "=", only for a real expression, reads the arithmetic tail', () => {
  assert.strictEqual(C.suggest('12*3='), '36');
  assert.strictEqual(C.suggest('total is 12*3='), '36');
  assert.strictEqual(C.suggest('1/3='), '0.333333333333');
  for (const d of ['12*3', '5=', 'a=b=', 'hello =', '-5=', '(2)=']) assert.strictEqual(C.suggest(d), null, d);
});
t('bundle includes the module', () => assert.ok(entry.includes("import './src/messaging/inline-calc.js';")));
t('index.html: hint shown politely, Tab inserts it', () => {
  assert.ok(/const calcHint = window\.GhostLink\?\.InlineCalc\?\.suggest\(msgInput\) \|\| null;/.test(html));
  assert.ok(/if \(e\.key === "Tab" && calcHint\) \{e\.preventDefault\(\);setMsgInput\(msgInput \+ calcHint\);return;\}/.test(html));
  assert.ok(/id="calc-hint" aria-live="polite"/.test(html));
});
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
